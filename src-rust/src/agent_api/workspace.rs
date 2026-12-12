//! Small, explicit set of workspace operations. Never deserialize user input as an IPC command.
use super::{
    json, oneshot, reads::card, AgentApi, Answer, AppState, Method, Problem, State, StatusCode,
    Uuid, Value,
};
use chrono::Utc;
use focused::domain::commands::{add_project_task, create_project, rename_project};
use focused::domain::ipc::{
    dispatch_domain_command, AddTaskArgs, IpcCommand, TaskPatch, UpdateTaskArgs,
};
use serde::Deserialize;
use std::fmt;

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Fields {
    title: Option<String>,
    tag: Option<String>,
    notes: Option<String>,
    append_note: Option<String>,
    pinned: Option<bool>,
    completed: Option<bool>,
    daily: Option<bool>,
    repeat_days: Option<u8>,
    project_id: Option<String>,
}
#[derive(PartialEq)]
pub(super) enum Operation {
    Project(Option<String>, String),
    Task(Option<String>, Fields),
}

pub struct Pending {
    pub(super) grant: Uuid,
    pub(super) operation: Operation,
    pub(super) idempotency: Option<String>,
    pub(super) reply: oneshot::Sender<Answer>,
}

// No credentials or user content in event-loop diagnostics.
impl fmt::Debug for Pending {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Agent write")
    }
}

pub(super) struct Receipt(String, Operation, Value);

const INVALID: StatusCode = StatusCode::UNPROCESSABLE_ENTITY;
const CONFLICT: StatusCode = StatusCode::CONFLICT;

impl Operation {
    pub(super) fn parse(method: &Method, path: &str, data: &[u8]) -> Result<Self, Problem> {
        let (kind, id) = match (method, path) {
            (&Method::POST, "/v1/projects") => ("projects", None),
            (&Method::POST, "/v1/tasks") => ("tasks", None),
            (&Method::PATCH, _) => {
                let (kind, id) = path
                    .strip_prefix("/v1/")
                    .and_then(|s| s.split_once('/'))
                    .filter(|(kind, id)| {
                        matches!(*kind, "tasks" | "projects") && !id.is_empty() && !id.contains('/')
                    })
                    .ok_or(StatusCode::NOT_FOUND)?;
                (kind, Some(id.to_owned()))
            }
            _ => return Err(StatusCode::NOT_FOUND.into()),
        };
        let body: Value = serde_json::from_slice(data)
            .map_err(|_| Problem(StatusCode::BAD_REQUEST, "Expected JSON"))?;
        let obj = body
            .as_object()
            .filter(|o| !o.is_empty() && !o.values().any(Value::is_null))
            .ok_or(Problem(
                INVALID,
                "Expected a non-empty object without null fields",
            ))?;
        if kind == "projects" {
            let name = obj
                .get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| obj.len() == 1 && !s.is_empty() && s.chars().count() <= 64)
                .ok_or(Problem(INVALID, "Supply only name (1-64 characters)"))?;
            return Ok(Self::Project(id, name.to_owned()));
        }
        let fields: Fields = serde_json::from_value(body).map_err(|_| {
            Problem(
                INVALID,
                "Unknown task field or wrong type. GET /v1 for fields.",
            )
        })?;
        if id.is_none()
            && (fields.title.is_none()
                || fields.append_note.is_some()
                || fields.completed.is_some())
        {
            return Err(Problem(
                INVALID,
                "Creation requires title. Use PATCH for completed or appendNote.",
            ));
        }
        if fields
            .title
            .as_ref()
            .is_some_and(|s| s.trim().is_empty() || s.chars().count() > 240)
            || fields.tag.as_ref().is_some_and(|s| {
                s.chars().count() > 24 || s.trim().eq_ignore_ascii_case("Unsorted")
            })
        {
            return Err(Problem(
                INVALID,
                "Use a title of 1-240 characters and a tag up to 24. Empty tag means Unsorted.",
            ));
        }
        if fields
            .append_note
            .as_ref()
            .is_some_and(|s| s.trim().is_empty() || fields.notes.is_some())
        {
            return Err(Problem(
                INVALID,
                "Use notes or a non-empty appendNote, not both",
            ));
        }
        if fields
            .repeat_days
            .is_some_and(|n| n > 127 || fields.daily.is_some())
        {
            return Err(Problem(INVALID, "Use daily or repeatDays (0-127)"));
        }
        Ok(Self::Task(id, fields))
    }

    fn execute(&self, s: &mut AppState, editing: Option<&str>) -> Answer {
        let now = Utc::now();
        let today = crate::store::today_key();
        match self {
            Self::Project(id, name) => {
                let duplicate = Problem(CONFLICT, "Project name already in use");
                let id = if let Some(id) = id {
                    if !s.projects.iter().any(|p| p.id == *id) {
                        return Err(StatusCode::NOT_FOUND.into());
                    }
                    if !rename_project(s, id, name) {
                        return Err(duplicate);
                    }
                    id.clone()
                } else {
                    create_project(s, name).ok_or(duplicate)?
                };
                let project = s
                    .projects
                    .iter()
                    .find(|p| p.id == id)
                    .ok_or(StatusCode::NOT_FOUND)?;
                Ok(json!({"project":{"id":project.id,"name":project.name,"lists":project.lists}}))
            }
            Self::Task(id, f) => {
                if f.project_id
                    .as_ref()
                    .is_some_and(|id| !s.projects.iter().any(|p| &p.id == id))
                {
                    return Err(Problem(StatusCode::NOT_FOUND, "Project not found"));
                }
                let mut notes = f.notes.clone();
                let id = if let Some(id) = id {
                    if editing == Some(id.as_str()) {
                        return Err(Problem(
                            CONFLICT,
                            "Task open in editor. Retry after it closes.",
                        ));
                    }
                    let task = s
                        .tasks
                        .iter_mut()
                        .find(|t| t.id == *id)
                        .ok_or(StatusCode::NOT_FOUND)?;
                    if let Some(extra) = &f.append_note {
                        let mut text = task.notes.clone();
                        if !text.is_empty() && !text.ends_with('\n') {
                            text.push('\n');
                        }
                        text.push_str(extra.trim());
                        notes = Some(text);
                    }
                    if let Some(project) = &f.project_id {
                        if project != &task.project_id {
                            task.project_id.clone_from(project);
                            task.tag.clear();
                        }
                    }
                    id.clone()
                } else {
                    let args = AddTaskArgs {
                        title: f.title.clone().unwrap_or_default(),
                        ..Default::default()
                    };
                    add_project_task(s, f.project_id.clone().unwrap_or_default(), args, now)
                        .ok_or(INVALID)?
                };
                if notes
                    .as_ref()
                    .is_some_and(|text| text.chars().count() > 4000)
                {
                    return Err(Problem(INVALID, "Notes would exceed 4000 characters"));
                }
                let patch = TaskPatch {
                    title: f.title.clone(),
                    tag: f.tag.clone(),
                    notes,
                    pinned: f.pinned,
                    completed: f.completed,
                    daily: f.daily,
                    repeat_days: f.repeat_days,
                };
                dispatch_domain_command(
                    s,
                    IpcCommand::TasksUpdate(UpdateTaskArgs {
                        id: id.clone(),
                        patch,
                    }),
                    now,
                    &today,
                );
                let task = s
                    .tasks
                    .iter()
                    .find(|t| t.id == id)
                    .ok_or(StatusCode::NOT_FOUND)?;
                Ok(json!({"task":card(task,true,true)}))
            }
        }
    }
}

impl AgentApi {
    /// Serialize with UI actions. A revoked grant or abandoned request cannot edit the workspace.
    pub fn apply(
        &mut self,
        pending: Pending,
        state: &State,
        save: impl FnOnce(&AppState) -> bool,
        notify: impl FnOnce(&AppState),
    ) {
        let Pending {
            grant,
            operation,
            idempotency,
            reply,
        } = pending;
        if reply.is_closed() {
            return;
        }
        let result = (|| -> Answer {
            let session = self
                .session
                .as_mut()
                .filter(|s| {
                    s.key
                        .borrow()
                        .write
                        .as_ref()
                        .is_some_and(|(_, id)| *id == grant)
                })
                .ok_or(StatusCode::UNAUTHORIZED)?;
            if let Some(key) = &idempotency {
                if let Some(Receipt(_, original, value)) =
                    session.receipts.iter().find(|r| &r.0 == key)
                {
                    if original != &operation {
                        return Err(Problem(
                            CONFLICT,
                            "Idempotency-Key already used for another request",
                        ));
                    }
                    return Ok(value.clone());
                }
            }
            let mut current = state.lock().map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
            let mut next = current.clone();
            let value = operation.execute(&mut next, self.editing.as_deref())?;
            if !save(&next) {
                return Err(Problem(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not save changes",
                ));
            }
            *current = next.clone();
            drop(current);
            if let Some(key) = idempotency {
                if session.receipts.len() >= 128 {
                    session.receipts.pop_front();
                }
                session
                    .receipts
                    .push_back(Receipt(key, operation, value.clone()));
            }
            notify(&next);
            Ok(value)
        })();
        let _ = reply.send(result);
    }
}
