//! Session-only, read-only task access. Never forward HTTP requests to native IPC.
use focused::domain::ipc::AgentApiAction;
use focused::domain::models::{AppState, TaskItem};
use http_body_util::Full;
use hyper::body::Bytes;
use hyper::header::{AUTHORIZATION, HOST, ORIGIN};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use std::convert::Infallible;
use std::io;
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use subtle::ConstantTimeEq;
use tokio::net::TcpListener;
use tokio::sync::{oneshot, watch};
use tokio::task::JoinSet;
use uuid::Uuid;

type State = Arc<Mutex<AppState>>;

pub struct AgentApi {
    port: u16,
    session: Option<Session>,
}

struct Session {
    host: String,
    key: watch::Sender<String>,
    stop: oneshot::Sender<()>,
    worker: thread::JoinHandle<()>,
}

fn new_key() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

impl AgentApi {
    pub fn new(port: u16) -> Self {
        Self {
            port,
            session: None,
        }
    }

    pub fn control(&mut self, action: AgentApiAction, state: &State) -> Value {
        use AgentApiAction::*;
        if self
            .session
            .as_ref()
            .is_some_and(|s| s.worker.is_finished())
        {
            self.shutdown();
        }
        match action {
            Enable if self.session.is_none() => match Session::start(self.port, state.clone()) {
                Ok(session) => self.session = Some(session),
                Err(err) => {
                    return json!({
                        "endpoint": null,
                        "error": format!("Could not start the local API on port {}. {err}", self.port),
                    })
                }
            },
            Disable => self.shutdown(),
            _ => {}
        }
        let Some(session) = &self.session else {
            return json!({"endpoint": null});
        };
        let mut result = json!({"endpoint": format!("http://{}/v1/tasks", session.host)});
        if action == Rotate {
            session.key.send_replace(new_key());
        }
        if action == Reveal {
            result["token"] = json!(session.key.borrow().as_str());
        }
        result
    }

    fn shutdown(&mut self) {
        if let Some(session) = self.session.take() {
            let _ = session.stop.send(());
            let _ = session.worker.join();
        }
    }
}

impl Drop for AgentApi {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl Session {
    fn start(port: u16, state: State) -> io::Result<Self> {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        let listener = runtime.block_on(TcpListener::bind((Ipv4Addr::LOCALHOST, port)))?;
        let host = listener.local_addr()?.to_string();
        let (key, reader) = watch::channel(new_key());
        let (stop, stopped) = oneshot::channel();
        let server = Server {
            host: host.clone(),
            key: reader,
            state,
        };
        let worker = thread::Builder::new()
            .name("focused-task-api".into())
            .spawn(move || {
                // Dropping this single-thread runtime cancels even half-open connections.
                runtime.spawn(server.serve(listener));
                let _ = runtime.block_on(stopped);
            })?;
        Ok(Self {
            host,
            key,
            stop,
            worker,
        })
    }
}

#[derive(Clone)]
struct Server {
    host: String,
    key: watch::Receiver<String>,
    state: State,
}

impl Server {
    async fn serve(self, listener: TcpListener) {
        let mut clients = JoinSet::new();
        loop {
            while clients.try_join_next().is_some() {}
            if clients.len() >= 8 {
                clients.join_next().await;
            }
            let Ok((socket, _)) = listener.accept().await else {
                tokio::time::sleep(Duration::from_millis(100)).await;
                continue;
            };
            let server = self.clone();
            clients.spawn(async move {
                let service = service_fn(move |req| {
                    std::future::ready(Ok::<_, Infallible>(server.respond(req)))
                });
                let conn = http1::Builder::new()
                    .keep_alive(false)
                    .max_buf_size(16 * 1024)
                    .serve_connection(TokioIo::new(socket), service);
                let _ = tokio::time::timeout(Duration::from_secs(5), conn).await;
            });
        }
    }

    fn respond<B>(&self, req: Request<B>) -> Response<Full<Bytes>> {
        let (status, body) = match self.route(req) {
            Ok(value) => (StatusCode::OK, value),
            Err(status) => (status, json!({"error": status.canonical_reason()})),
        };
        let mut response = Response::builder()
            .status(status)
            .header("Content-Type", "application/json")
            .header("Cache-Control", "no-store")
            .header("X-Content-Type-Options", "nosniff");
        if status == StatusCode::UNAUTHORIZED {
            response = response.header("WWW-Authenticate", "Bearer");
        } else if status == StatusCode::METHOD_NOT_ALLOWED {
            response = response.header("Allow", "GET");
        }
        response
            .body(Full::new(Bytes::from(body.to_string())))
            .unwrap()
    }

    fn route<B>(&self, req: Request<B>) -> Result<Value, StatusCode> {
        let headers = req.headers();
        if headers.get_all(HOST).iter().count() != 1
            || headers[HOST].as_bytes() != self.host.as_bytes()
            || req.uri().authority().is_some()
            || headers.contains_key(ORIGIN)
            || headers.contains_key("sec-fetch-mode")
            || headers.contains_key("sec-fetch-site")
        {
            return Err(StatusCode::FORBIDDEN);
        }
        let mut auth = headers.get_all(AUTHORIZATION).iter();
        let supplied = auth
            .next()
            .and_then(|v| v.as_bytes().strip_prefix(b"Bearer "));
        if auth.next().is_some()
            || !supplied.is_some_and(|s| bool::from(s.ct_eq(self.key.borrow().as_bytes())))
        {
            return Err(StatusCode::UNAUTHORIZED);
        }
        if req.method() != Method::GET {
            return Err(StatusCode::METHOD_NOT_ALLOWED);
        }

        let uri = req.uri();
        let completed = match uri.query() {
            None | Some("status=all") => None,
            Some("status=open") => Some(false),
            Some("status=completed") => Some(true),
            _ => return Err(StatusCode::BAD_REQUEST),
        };
        // Never block the UI on a network client or hold the state lock during JSON encoding.
        let snapshot = |id: Option<&str>| {
            let state = self
                .state
                .try_lock()
                .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
            Ok::<_, StatusCode>(
                state
                    .tasks
                    .iter()
                    .filter(|t| {
                        id.is_none_or(|id| t.id == id) && completed.is_none_or(|c| t.completed == c)
                    })
                    .cloned()
                    .collect::<Vec<_>>(),
            )
        };
        if uri.path() == "/v1/tasks" {
            let tasks = snapshot(None)?;
            return Ok(json!({"tasks": tasks.iter().map(task_json).collect::<Vec<_>>()}));
        }
        let id = uri
            .path()
            .strip_prefix("/v1/tasks/")
            .filter(|id| !id.is_empty() && !id.contains('/') && uri.query().is_none())
            .ok_or(StatusCode::NOT_FOUND)?;
        let tasks = snapshot(Some(id))?;
        let task = tasks.first().ok_or(StatusCode::NOT_FOUND)?;
        Ok(json!({"task": task_json(task)}))
    }
}

// Explicit allowlist so new internal fields don't silently become public.
fn task_json(task: &TaskItem) -> Value {
    json!({
        "id": task.id, "title": task.title, "tag": task.tag, "notes": task.notes,
        "completed": task.completed, "completedAt": task.completed_at, "pinned": task.pinned,
        "daily": task.daily, "repeatDays": task.repeat_days,
        "totalSeconds": task.total_seconds, "todaySeconds": task.today_seconds,
        "createdAt": task.created_at, "order": task.order,
    })
}

#[cfg(test)]
mod tests;
