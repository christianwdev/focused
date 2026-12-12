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
    let mut api = AgentApi::new(0);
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
        "/",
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
    let mut api = AgentApi::new(0);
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
    let mut api = AgentApi::new(0);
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
    let mut api = AgentApi::new(busy.local_addr().unwrap().port());
    let result = api.control(Enable, &state);
    assert!(result["error"].is_string());
    assert_eq!(api.control(Reveal, &state), json!({"endpoint":null}));
    drop(busy);
    enable(&mut api, &state);
}
