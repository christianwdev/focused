use super::*;
use chrono::Utc;
use focused::domain::ipc::AgentApiAction::*;
use focused::domain::state::default_state;
use std::io::{Read, Write};
use std::net::TcpStream;

fn fixture() -> State {
    Arc::new(Mutex::new(default_state(Utc::now(), "2026-01-01")))
}

fn enable(api: &mut AgentApi, state: &State) -> (String, String) {
    let result = api.control(Enable, state);
    assert!(result.get("token").is_none());
    let host = api.session.as_ref().unwrap().host.clone();
    assert!(host.starts_with("127.0.0.1:"));
    assert_eq!(result["endpoint"], format!("http://{host}/v1/tasks"));
    let token = api.control(Reveal, state)["token"]
        .as_str()
        .unwrap()
        .to_owned();
    (host, token)
}

fn request(host: &str, line: &str, headers: &str, code: u16) -> Value {
    let mut stream = TcpStream::connect(host).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    write!(stream, "{line} HTTP/1.1\r\n{headers}\r\n\r\n").unwrap();
    let mut raw = String::new();
    stream.read_to_string(&mut raw).unwrap();
    let (head, body) = raw.split_once("\r\n\r\n").unwrap();
    assert!(head.starts_with(&format!("HTTP/1.1 {code} ")), "{head}");
    assert!(head
        .to_ascii_lowercase()
        .contains("cache-control: no-store"));
    assert!(!head
        .to_ascii_lowercase()
        .contains("access-control-allow-origin"));
    let data: Value = serde_json::from_str(body).unwrap();
    if code != 200 {
        assert_eq!(
            data,
            json!({"error": StatusCode::from_u16(code).unwrap().canonical_reason()})
        );
    }
    data
}

fn get(host: &str, key: &str, path: &str, code: u16) -> Value {
    request(
        host,
        &format!("GET {path}"),
        &format!("Host: {host}\r\nAuthorization: Bearer {key}"),
        code,
    )
}

#[test]
fn only_authenticated_non_browser_reads_are_allowed() {
    let state = fixture();
    let mut api = AgentApi::new(0, |_| {});
    let (host, key) = enable(&mut api, &state);
    let auth = format!("Authorization: Bearer {key}");
    let headers = format!("Host: {host}\r\n{auth}");
    let line = "GET /v1/tasks";
    request(&host, line, &format!("Host: {host}"), 401);
    request(
        &host,
        &format!("{line}?token={key}"),
        &format!("Host: {host}"),
        401,
    );
    get(&host, "invalid", "/v1/tasks", 401);
    request(&host, line, &format!("{headers}\r\n{auth}"), 401);
    request(&host, line, &format!("Host: other.test\r\n{auth}"), 403);
    for browser in [
        "Origin: null",
        "Origin: https://other.test",
        "Sec-Fetch-Site: same-origin",
    ] {
        request(&host, line, &format!("{headers}\r\n{browser}"), 403);
    }
    for method in ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] {
        request(&host, &format!("{method} /v1/tasks"), &headers, 405);
    }
    for path in [
        "/v1/state",
        "/v1/settings",
        "/v1/guard",
        "/v1/tasks/missing",
    ] {
        get(&host, &key, path, 404);
    }
    get(&host, &key, "/v1/tasks?status=invalid", 400);
}

#[test]
fn task_snapshots_are_live_filtered_and_limited_to_the_public_fields() {
    let state = fixture();
    let mut api = AgentApi::new(0, |_| {});
    let (host, key) = enable(&mut api, &state);
    let all = get(&host, &key, "/v1/tasks", 200);
    assert_eq!(all.as_object().unwrap().len(), 1);
    assert_eq!(all["tasks"].as_array().unwrap().len(), 3);
    let expected = {
        let mut current = state.lock().unwrap();
        let task = &mut current.tasks[0];
        task.completed = true;
        task.notes = "line one\n\"two\"".into();
        task.repeat_days = 31;
        task.today_seconds = 42;
        task.project_id = "private-project".into();
        let mut expected = serde_json::to_value(task).unwrap();
        // Board membership is internal. The v1 task response must stay unchanged.
        expected.as_object_mut().unwrap().remove("projectId");
        expected
    };
    let completed = get(&host, &key, "/v1/tasks?status=completed", 200);
    assert_eq!(completed, json!({"tasks":[expected]}));
    let open = get(&host, &key, "/v1/tasks?status=open", 200);
    assert_eq!(open["tasks"].as_array().unwrap().len(), 2);
    let path = format!("/v1/tasks/{}", expected["id"].as_str().unwrap());
    assert_eq!(get(&host, &key, &path, 200), json!({"task":expected}));
    let _guard = state.lock().unwrap();
    get(&host, &key, "/v1/tasks", 503);
}

#[test]
fn opt_in_rotation_and_shutdown_revoke_access_even_with_pending_clients() {
    let state = fixture();
    let mut api = AgentApi::new(0, |_| {});
    for action in [Status, Rotate, Reveal, Disable] {
        assert_eq!(api.control(action, &state), json!({"endpoint":null}));
        assert!(api.session.is_none());
    }
    let (host, first) = enable(&mut api, &state);
    let mut slow = TcpStream::connect(&host).unwrap();
    slow.write_all(b"GET /v1/tasks HTTP/1.1\r\n").unwrap();
    assert!(api.control(Status, &state).get("token").is_none());
    assert!(api.control(Rotate, &state).get("token").is_none());
    let (_, second) = enable(&mut api, &state);
    get(&host, &first, "/v1/tasks", 401);
    get(&host, &second, "/v1/tasks", 200);
    assert_eq!(api.control(Disable, &state), json!({"endpoint":null}));
    api.port = host.parse::<std::net::SocketAddr>().unwrap().port();
    let (new_host, _) = enable(&mut api, &state);
    assert_eq!(new_host, host);
    get(&new_host, &second, "/v1/tasks", 401);
    drop(api);
    assert!(std::net::TcpListener::bind(new_host).is_ok());
}

#[test]
fn occupied_port_fails_closed_and_can_be_retried() {
    let state = fixture();
    let busy = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let mut api = AgentApi::new(busy.local_addr().unwrap().port(), |_| {});
    let result = api.control(Enable, &state);
    assert!(result["error"].is_string());
    assert_eq!(api.control(Reveal, &state), json!({"endpoint":null}));
    drop(busy);
    enable(&mut api, &state);
}

pub(crate) fn send_json(
    host: &str,
    key: &str,
    line: &str,
    body: &Value,
    retry: &str,
) -> (u16, Value) {
    let mut stream = TcpStream::connect(host).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let bytes = serde_json::to_vec(body).unwrap();
    write!(stream,"{line} HTTP/1.1\r\nHost: {host}\r\nAuthorization: Bearer {key}\r\nContent-Type: application/json; charset=utf-8\r\nIdempotency-Key: {retry}\r\nContent-Length: {}\r\n\r\n",bytes.len()).unwrap();
    stream.write_all(&bytes).unwrap();
    let mut raw = String::new();
    stream.read_to_string(&mut raw).unwrap();
    let (head, body) = raw.split_once("\r\n\r\n").unwrap();
    let code = head.split_whitespace().nth(1).unwrap().parse().unwrap();
    (code, serde_json::from_str(body).unwrap())
}

struct Client {
    host: String,
    key: String,
    state: State,
    api: AgentApi,
    rx: std::sync::mpsc::Receiver<Box<Pending>>,
    saves: usize,
    updates: usize,
}

impl Client {
    fn new() -> Self {
        let (tx, rx) = std::sync::mpsc::channel();
        let mut api = AgentApi::new(0, move |req| tx.send(req).unwrap());
        let state = fixture();
        let (host, _) = enable(&mut api, &state);
        let status = api.control(EnableWrite, &state);
        assert!(status["writeToken"].is_null() && status["writeEnabled"] == true);
        let key = api.control(RevealWrite, &state)["writeToken"]
            .as_str()
            .unwrap()
            .to_owned();
        Self {
            host,
            key,
            state,
            api,
            rx,
            saves: 0,
            updates: 0,
        }
    }

    fn edit(&mut self, line: &str, body: Value, retry: &str, code: u16) -> Value {
        let host = &self.host;
        let key = &self.key;
        thread::scope(|scope| {
            let client = scope.spawn(|| send_json(host, key, line, &body, retry));
            let req = self.rx.recv_timeout(Duration::from_secs(3)).unwrap();
            if retry == "revoke" {
                self.api.control(DisableWrite, &self.state);
            }
            self.api.apply(
                *req,
                &self.state,
                |snapshot| {
                    self.saves += 1;
                    retry != "disk-failure" && crate::store::try_save_state(snapshot)
                },
                |_| self.updates += 1,
            );
            let (actual, result) = client.join().unwrap();
            assert_eq!(code, actual, "{result}");
            result
        })
    }
}

#[test]
fn discovery_permissions_and_validation() {
    let mut c = Client::new();
    let host = &c.host;
    let intro = request(host, "GET /", &format!("Host: {host}"), 200);
    assert_eq!(intro["app"], "Focused");
    assert!(intro.get("tasks").is_none());
    request(host, "GET /v1", &format!("Host: {host}"), 401);
    let (_, reader) = enable(&mut c.api, &c.state);
    assert_ne!(reader, c.key);
    assert_eq!(get(host, &reader, "/v1", 200)["access"], "read");
    assert_eq!(get(host, &c.key, "/", 200)["access"], "read-write");
    get(host, &reader, "/v1/projects", 403);
    get(host, &reader, "/v1/tasks?projectId=", 400);
    let before = c.state.lock().unwrap().clone();
    let create = "POST /v1/tasks";
    assert_eq!(
        send_json(host, &reader, create, &json!({"title":"no"}), "a").0,
        405
    );
    let headers = format!("Host: {host}\r\nAuthorization: Bearer {}", c.key);
    request(host, create, &headers, 415);
    request(host, create, &format!("{headers}\r\nOrigin: null"), 403);
    request(host, "DELETE /v1/tasks/x", &headers, 405);
    for bad in [
        json!({}),
        json!({"title":" "}),
        json!({"title":"x","completed":true}),
        json!({"title":"task","repeatDays":128}),
        json!({"title":"task","tag":"a".repeat(25)}),
        json!({"title":"task","method":"guard:start"}),
    ] {
        assert_eq!(send_json(host, &c.key, create, &bad, "a").0, 422);
    }
    assert_eq!(
        send_json(
            host,
            &c.key,
            create,
            &json!({"title":"x","notes":"a".repeat(33000)}),
            "big"
        )
        .0,
        413
    );
    for line in [
        "POST /v1/guard",
        "PATCH /v1/settings",
        "POST /v1/tasks/123/delete",
    ] {
        assert_eq!(
            send_json(host, &c.key, line, &json!({"title":"bad"}), "a").0,
            404
        );
    }
    assert_eq!(before, *c.state.lock().unwrap());
    c.api.control(RotateWrite, &c.state);
    get(host, &c.key, "/v1/tasks", 401);
    get(host, &reader, "/v1/tasks", 200);
    c.api.control(Disable, &c.state);
    assert!(!c.api.control(Enable, &c.state)["writeEnabled"]
        .as_bool()
        .unwrap());
}

#[test]
fn agent_workflow_is_durable_scoped_and_retryable() {
    let mut c = Client::new();
    let timer = c.state.lock().unwrap().timer.clone();
    let p = c.edit("POST /v1/projects", json!({"name":"Launch"}), "p", 200);
    let id = p["project"]["id"].as_str().unwrap();
    c.edit(
        "POST /v1/projects",
        json!({"name":"laUnch"}),
        "duplicate",
        409,
    );
    c.edit(
        &format!("PATCH /v1/projects/{id}"),
        json!({"name":"Studio"}),
        "rename",
        200,
    );
    let body =
        json!({"title":"Fix","notes":"[ ] Verify","projectId":id,"tag":"In review","pinned":true});
    let added = c.edit("POST /v1/tasks", body.clone(), "create", 200);
    assert_eq!(added, c.edit("POST /v1/tasks", body, "create", 200));
    c.edit(
        "POST /v1/tasks",
        json!({"title":"different"}),
        "create",
        409,
    );
    let tasks = get(
        &c.host,
        &c.key,
        &format!("/v1/tasks?view=brief&projectId={id}&status=open&tag=In%20review"),
        200,
    );
    assert_eq!(tasks["tasks"], json!([added["task"]]));
    assert!(tasks["tasks"][0].get("notes").is_none());
    assert_eq!(
        get(&c.host, &c.key, "/v1/tasks?tag=In+review&view=brief", 200),
        tasks
    );
    assert_eq!(
        get(&c.host, &c.key, "/v1/tasks?tag=Other", 200)["tasks"],
        json!([])
    );
    let project = &get(&c.host, &c.key, "/v1/projects", 200)["projects"][1];
    assert_eq!(project["name"], "Studio");
    assert_eq!(project["lists"], json!(["In review"]));
    let card = added["task"]["id"].as_str().unwrap();
    let path = format!("/v1/tasks/{card}");
    let line = format!("PATCH {path}");
    c.edit(
        &line,
        json!({"appendNote":"x".repeat(4000),"completed":true,"projectId":""}),
        "too-long",
        422,
    );
    assert_eq!(get(&c.host, &c.key, &path, 200)["task"]["projectId"], id);
    let patch =
        json!({"appendNote":"[MR 25](https://example.org/25)","completed":true,"title":"Reviewed"});
    c.api.editing = Some(card.to_string());
    c.edit(&line, patch.clone(), "review", 409);
    c.api.editing = None;
    c.edit(&line, patch.clone(), "review", 200);
    c.edit(&line, patch, "review", 200);
    let task = &get(&c.host, &c.key, &path, 200)["task"];
    assert_eq!(task["notes"], "[ ] Verify\n[MR 25](https://example.org/25)");
    assert_eq!(task["title"], "Reviewed");
    assert_eq!(task["completed"], true);
    assert_eq!(c.saves, 4);
    assert_eq!(c.updates, 4);
    c.edit(
        &line,
        json!({"completed":false,"projectId":"","tag":"Next"}),
        "reopen",
        200,
    );
    let state = c.state.lock().unwrap();
    assert!(state.selected_project_id.is_empty());
    let saved: AppState =
        serde_json::from_slice(&std::fs::read(crate::store::data_file_path()).unwrap()).unwrap();
    assert_eq!(saved, *state);
    assert_eq!(state.timer, timer);
    assert!(!state.tasks[0].completed);
    assert_eq!(state.tasks[0].tag, "Next");
    assert!(state.tasks[0].project_id.is_empty());
    assert_eq!(
        get(&c.host, &c.key, "/v1/focus", 503)["error"],
        "Service Unavailable"
    );
    drop(state);
    assert_eq!(
        get(&c.host, &c.key, "/v1/focus", 200)["task"]["id"],
        json!(timer.active_task_id)
    );
}

#[test]
fn failed_writes_do_not_change_memory_or_notify_views() {
    let mut c = Client::new();
    let before = c.state.lock().unwrap().clone();
    let line = "POST /v1/tasks";
    c.edit(
        line,
        json!({"title":"A","projectId":"missing"}),
        "missing",
        404,
    );
    c.edit(
        line,
        json!({"title":"A","notes":"x".repeat(4001)}),
        "long",
        422,
    );
    c.edit(line, json!({"title":"A"}), "disk-failure", 500);
    c.edit(line, json!({"title":"A"}), "revoke", 401);
    assert_eq!(before, *c.state.lock().unwrap());
    assert_eq!(c.updates, 0);
}
