//! Session-scoped loopback API. Only validated workspace edits reach the desktop event loop.
mod reads;
pub mod workspace;
use focused::domain::ipc::AgentApiAction;
use focused::domain::models::{AppState, TaskItem};
use http_body_util::{BodyExt, Full, Limited};
use hyper::body::Bytes;
use hyper::header::{AUTHORIZATION, HOST, ORIGIN};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use std::collections::VecDeque;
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
use workspace::{Operation, Pending, Receipt};

type State = Arc<Mutex<AppState>>;

type Sink = Arc<dyn Fn(Box<Pending>) + Send + Sync>;
type Answer = Result<Value, Problem>;
#[derive(Debug)]
struct Problem(StatusCode, &'static str);
impl From<StatusCode> for Problem {
    fn from(code: StatusCode) -> Self {
        Self(code, code.canonical_reason().unwrap_or("Request failed"))
    }
}
#[derive(Clone)]
struct Keys {
    read: String,
    write: Option<(String, Uuid)>,
}

pub struct AgentApi {
    pub editing: Option<String>,
    sink: Sink,
    port: u16,
    session: Option<Session>,
}

struct Session {
    host: String,
    key: watch::Sender<Keys>,
    receipts: VecDeque<Receipt>,
    stop: oneshot::Sender<()>,
    worker: thread::JoinHandle<()>,
}

fn new_key() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

impl AgentApi {
    pub fn new(port: u16, sink: impl Fn(Box<Pending>) + Send + Sync + 'static) -> Self {
        Self {
            editing: None,
            sink: Arc::new(sink),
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
            Enable if self.session.is_none() => {
                match Session::start(self.port, state.clone(), self.sink.clone()) {
                    Ok(session) => self.session = Some(session),
                    Err(err) => {
                        return json!({
                            "endpoint": null,
                            "error": format!("Could not start the local API on port {}. {err}", self.port),
                        })
                    }
                }
            }
            Disable => self.shutdown(),
            _ => {}
        }
        let Some(session) = &mut self.session else {
            return json!({"endpoint": null});
        };
        let mut result = json!({"endpoint": format!("http://{}/v1/tasks", session.host)});
        let mut keys = session.key.borrow().clone();
        match action {
            Rotate => keys.read = new_key(),
            EnableWrite if keys.write.is_none() => keys.write = Some((new_key(), Uuid::new_v4())),
            RotateWrite if keys.write.is_some() => keys.write = Some((new_key(), Uuid::new_v4())),
            DisableWrite => keys.write = None,
            Reveal => result["token"] = json!(keys.read),
            RevealWrite => {
                if let Some((token, _)) = &keys.write {
                    result["writeToken"] = json!(token)
                }
            }
            _ => {}
        }
        result["writeEnabled"] = json!(keys.write.is_some());
        if keys.write != session.key.borrow().write {
            session.receipts.clear();
        }
        session.key.send_replace(keys);
        result
    }

    pub fn is_running(&self) -> bool {
        self.session
            .as_ref()
            .is_some_and(|session| !session.worker.is_finished())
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
    fn start(port: u16, state: State, sink: Sink) -> io::Result<Self> {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        let listener = runtime.block_on(TcpListener::bind((Ipv4Addr::LOCALHOST, port)))?;
        let host = listener.local_addr()?.to_string();
        let (key, reader) = watch::channel(Keys {
            read: new_key(),
            write: None,
        });
        let (stop, stopped) = oneshot::channel();
        let server = Server {
            host: host.clone(),
            key: reader,
            sink,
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
            receipts: VecDeque::new(),
            stop,
            worker,
        })
    }
}

#[derive(Clone)]
struct Server {
    host: String,
    key: watch::Receiver<Keys>,
    sink: Sink,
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
                    let server = server.clone();
                    async move { Ok::<_, Infallible>(server.respond(req).await) }
                });
                let conn = http1::Builder::new()
                    .keep_alive(false)
                    .max_buf_size(16 * 1024)
                    .serve_connection(TokioIo::new(socket), service);
                let _ = tokio::time::timeout(Duration::from_secs(5), conn).await;
            });
        }
    }

    async fn respond(&self, req: Request<hyper::body::Incoming>) -> Response<Full<Bytes>> {
        let (status, body) = match self.route(req).await {
            Ok(value) => (StatusCode::OK, value),
            Err(Problem(status, message)) => (status, json!({"error":message})),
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

    async fn route(&self, req: Request<hyper::body::Incoming>) -> Answer {
        let headers = req.headers();
        if headers.get_all(HOST).iter().count() != 1
            || headers[HOST].as_bytes() != self.host.as_bytes()
            || req.uri().authority().is_some()
            || headers.contains_key(ORIGIN)
            || headers.contains_key("sec-fetch-mode")
            || headers.contains_key("sec-fetch-site")
        {
            return Err(StatusCode::FORBIDDEN.into());
        }
        let uri = req.uri();
        if req.method() == Method::GET
            && uri.path() == "/"
            && uri.query().is_none()
            && !headers.contains_key(AUTHORIZATION)
        {
            return Ok(reads::intro());
        }
        let mut auth = headers.get_all(AUTHORIZATION).iter();
        let supplied = auth
            .next()
            .and_then(|v| v.as_bytes().strip_prefix(b"Bearer "))
            .ok_or(StatusCode::UNAUTHORIZED)?;
        if auth.next().is_some() {
            return Err(StatusCode::UNAUTHORIZED.into());
        }
        let grant = {
            let keys = self.key.borrow();
            if bool::from(supplied.ct_eq(keys.read.as_bytes())) {
                None
            } else if let Some((_, id)) = keys
                .write
                .as_ref()
                .filter(|(token, _)| bool::from(supplied.ct_eq(token.as_bytes())))
            {
                Some(*id)
            } else {
                return Err(StatusCode::UNAUTHORIZED.into());
            }
        };
        if req.method() == Method::GET {
            return reads::read(&self.state, uri, grant.is_some());
        }
        let Some(grant) = grant else {
            return Err(StatusCode::METHOD_NOT_ALLOWED.into());
        };
        if req.method() != Method::POST && req.method() != Method::PATCH {
            return Err(StatusCode::METHOD_NOT_ALLOWED.into());
        }
        if uri.query().is_some() {
            return Err(StatusCode::BAD_REQUEST.into());
        }
        if headers.get_all("content-type").iter().count() > 1
            || headers.get_all("idempotency-key").iter().count() > 1
        {
            return Err(StatusCode::BAD_REQUEST.into());
        }
        let content_type = headers
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(';').next());
        if !content_type.is_some_and(|s| s.trim().eq_ignore_ascii_case("application/json"))
            || headers.contains_key("content-encoding")
        {
            return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE.into());
        }
        let idempotency = headers
            .get("idempotency-key")
            .map(|v| {
                v.to_str()
                    .ok()
                    .filter(|s| !s.is_empty() && s.len() <= 128)
                    .map(str::to_owned)
                    .ok_or(StatusCode::BAD_REQUEST)
            })
            .transpose()?;
        let (parts, body) = req.into_parts();
        let data = Limited::new(body, 32768)
            .collect()
            .await
            .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?
            .to_bytes();
        let operation = Operation::parse(&parts.method, parts.uri.path(), &data)?;
        let (reply, rx) = oneshot::channel();
        (self.sink)(Box::new(Pending {
            grant,
            operation,
            idempotency,
            reply,
        }));
        rx.await.map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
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
pub(crate) mod tests;
