//! Local SQLite store (plan section 13, task 39) for offline use and for people with no account.
//!
//! The tables and JSON shapes mirror the backend (`forge/backend/app/models.py` and the routers),
//! so `desktop.db.*` in the frontend can stand in for `api.*` with the same arguments and results.
//! A few desktop-only tables sit beside them: project folders on disk, command decisions,
//! settings, and the names of secrets kept in Windows Credential Manager.

use std::path::{Path, PathBuf};

use chrono::SecondsFormat;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use crate::error::{Error, Result};
use crate::paths;
use crate::policy::Stored;

// Same limits as the backend (plan section 15), so a local project can later be synced up.
pub const MAX_FILE_BYTES: usize = 500_000;
pub const MAX_PROJECT_BYTES: usize = 5_000_000;
pub const MAX_PROJECT_FILES: usize = 500;
pub const MAX_MESSAGE_BYTES: usize = 600_000;
pub const VERSIONS_KEPT: i64 = 10;
pub const MAX_STEPS: usize = 30;
pub const LOCAL_USER: &str = "local";

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  template TEXT,
  source TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_projects_user_updated ON projects(user_id, updated_at);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'New chat',
  mode TEXT NOT NULL DEFAULT 'agent',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_chats_user_updated ON chats(user_id, updated_at);

CREATE TABLE IF NOT EXISTS file_blobs (
  sha256 TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  size INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
  goal TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'planning',
  paused_reason TEXT,
  resets_at TEXT,
  current_step INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_agent_runs_user_updated ON agent_runs(user_id, updated_at);

CREATE TABLE IF NOT EXISTS project_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_no INTEGER NOT NULL,
  run_id TEXT REFERENCES agent_runs(id) ON DELETE SET NULL,
  message_id TEXT,
  file_count INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(project_id, version_no)
);

CREATE TABLE IF NOT EXISTS version_files (
  version_id TEXT NOT NULL REFERENCES project_versions(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL REFERENCES file_blobs(sha256),
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (version_id, path)
);
CREATE INDEX IF NOT EXISTS ix_version_files_sha ON version_files(sha256);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  model TEXT,
  version_ref TEXT REFERENCES project_versions(id) ON DELETE SET NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_messages_chat_seq ON messages(chat_id, seq);

CREATE TABLE IF NOT EXISTS run_steps (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo',
  provider TEXT,
  model TEXT,
  files_changed TEXT NOT NULL DEFAULT '[]',
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT,
  finished_at TEXT,
  UNIQUE(run_id, idx)
);

CREATE TABLE IF NOT EXISTS usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_usage_user_created ON usage(user_id, created_at);

-- Desktop only -------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_folders (
  project_id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL,
  opened_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS command_grants (
  project_id TEXT NOT NULL,
  command TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('always', 'deny')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, command)
);

CREATE TABLE IF NOT EXISTS command_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  command TEXT NOT NULL,
  kind TEXT NOT NULL,
  decision TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_command_log_project ON command_log(project_id, id);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS secret_names (
  name TEXT PRIMARY KEY,
  last4 TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO meta(key, value) VALUES ('schema_version', '1');
"#;

pub fn open(path: &Path) -> Result<Connection> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let conn = Connection::open(path)?;
    init(&conn)?;
    Ok(conn)
}

pub fn open_in_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    init(&conn)?;
    Ok(conn)
}

fn init(conn: &Connection) -> Result<()> {
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    let _: String = conn.query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))?;
    conn.execute_batch("PRAGMA foreign_keys=ON;")?;
    conn.execute_batch(SCHEMA)?;
    Ok(())
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(SecondsFormat::Micros, true)
}

/// Accept the client's id (a UUID, like the backend) or make a new one.
fn id_or_new(id: Option<&str>) -> Result<String> {
    match id {
        Some(s) => uuid::Uuid::parse_str(s.trim())
            .map(|u| u.hyphenated().to_string())
            .map_err(|_| Error::invalid("Ids must be UUIDs.")),
        None => Ok(uuid::Uuid::new_v4().hyphenated().to_string()),
    }
}

fn check_id(id: &str) -> Result<String> {
    id_or_new(Some(id))
}

fn limit_len(s: &str, max: usize, what: &str) -> Result<()> {
    if s.chars().count() > max {
        Err(Error::invalid(format!("{what} is longer than {max} characters.")))
    } else {
        Ok(())
    }
}

fn json_text(v: &Value) -> String {
    serde_json::to_string(v).unwrap_or_else(|_| "null".into())
}

fn parse_json(s: &str) -> Value {
    serde_json::from_str(s).unwrap_or(Value::Null)
}

// ------------------------------------------------------------------------------------- chats

#[derive(Debug, Deserialize, Default)]
pub struct ChatIn {
    pub id: Option<String>,
    pub title: Option<String>,
    pub mode: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
pub struct ChatPatch {
    pub title: Option<String>,
    pub mode: Option<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct ChatOut {
    pub id: String,
    pub title: String,
    pub mode: String,
    pub project_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

fn chat_row(r: &Row<'_>) -> rusqlite::Result<ChatOut> {
    Ok(ChatOut {
        id: r.get(0)?,
        title: r.get(1)?,
        mode: r.get(2)?,
        project_id: r.get(3)?,
        created_at: r.get(4)?,
        updated_at: r.get(5)?,
    })
}

const CHAT_COLS: &str = "id, title, mode, project_id, created_at, updated_at";

fn check_mode(m: &str) -> Result<()> {
    if m == "agent" || m == "code" {
        Ok(())
    } else {
        Err(Error::invalid("mode must be agent or code."))
    }
}

pub fn list_chats(c: &Connection, user: &str) -> Result<Vec<ChatOut>> {
    let mut st = c.prepare(&format!("SELECT {CHAT_COLS} FROM chats WHERE user_id=?1 ORDER BY updated_at DESC"))?;
    let rows = st.query_map([user], chat_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

fn own_chat(c: &Connection, user: &str, id: &str) -> Result<ChatOut> {
    c.query_row(&format!("SELECT {CHAT_COLS} FROM chats WHERE id=?1 AND user_id=?2"), params![id, user], chat_row)
        .optional()?
        .ok_or_else(|| Error::not_found("Chat not found."))
}

pub fn get_chat(c: &Connection, user: &str, id: &str) -> Result<ChatOut> {
    own_chat(c, user, &check_id(id)?)
}

fn rename_project_after_chat(c: &Connection, chat: &ChatOut) -> Result<()> {
    if let Some(pid) = &chat.project_id {
        c.execute(
            "UPDATE projects SET name=?1, updated_at=?2 WHERE id=?3 AND name<>?1",
            params![chat.title, now(), pid],
        )?;
    }
    Ok(())
}

/// Create a chat (and its project), or update it when the id exists (like POST /api/chats).
pub fn upsert_chat(c: &mut Connection, user: &str, body: ChatIn) -> Result<ChatOut> {
    let title = body.title.unwrap_or_else(|| "New chat".into());
    let mode = body.mode.unwrap_or_else(|| "agent".into());
    limit_len(&title, 200, "The title")?;
    check_mode(&mode)?;
    let tx = c.transaction()?;
    if let Some(id) = body.id.as_deref() {
        let id = check_id(id)?;
        let owner: Option<String> = tx.query_row("SELECT user_id FROM chats WHERE id=?1", [&id], |r| r.get(0)).optional()?;
        if let Some(owner) = owner {
            if owner != user {
                return Err(Error::not_found("Chat not found."));
            }
            tx.execute("UPDATE chats SET title=?1, mode=?2, updated_at=?3 WHERE id=?4", params![title, mode, now(), id])?;
            let chat = own_chat(&tx, user, &id)?;
            rename_project_after_chat(&tx, &chat)?;
            tx.commit()?;
            return Ok(chat);
        }
    }
    let id = id_or_new(body.id.as_deref())?;
    let t = now();
    let project_id = match body.project_id.as_deref() {
        Some(pid) => {
            let pid = check_id(pid)?;
            let owner: Option<String> = tx.query_row("SELECT user_id FROM projects WHERE id=?1", [&pid], |r| r.get(0)).optional()?;
            match owner {
                Some(o) if o != user => return Err(Error::not_found("Project not found.")),
                Some(_) => {}
                // The desktop may know a project only by its folder: create its row here.
                None => {
                    tx.execute(
                        "INSERT INTO projects(id, user_id, name, source, created_at, updated_at) VALUES (?1, ?2, ?3, 'new', ?4, ?4)",
                        params![pid, user, title, t],
                    )?;
                }
            }
            pid
        }
        None => {
            let pid = uuid::Uuid::new_v4().hyphenated().to_string();
            tx.execute(
                "INSERT INTO projects(id, user_id, name, source, created_at, updated_at) VALUES (?1, ?2, ?3, 'new', ?4, ?4)",
                params![pid, user, title, t],
            )?;
            pid
        }
    };
    tx.execute(
        "INSERT INTO chats(id, user_id, project_id, title, mode, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![id, user, project_id, title, mode, t],
    )?;
    let chat = own_chat(&tx, user, &id)?;
    tx.commit()?;
    Ok(chat)
}

pub fn patch_chat(c: &mut Connection, user: &str, id: &str, patch: ChatPatch) -> Result<ChatOut> {
    let id = check_id(id)?;
    let tx = c.transaction()?;
    own_chat(&tx, user, &id)?;
    if let Some(t) = &patch.title {
        limit_len(t, 200, "The title")?;
        tx.execute("UPDATE chats SET title=?1 WHERE id=?2", params![t, id])?;
    }
    if let Some(m) = &patch.mode {
        check_mode(m)?;
        tx.execute("UPDATE chats SET mode=?1 WHERE id=?2", params![m, id])?;
    }
    tx.execute("UPDATE chats SET updated_at=?1 WHERE id=?2", params![now(), id])?;
    let chat = own_chat(&tx, user, &id)?;
    rename_project_after_chat(&tx, &chat)?;
    tx.commit()?;
    Ok(chat)
}

/// Delete a chat; its project goes too when no other chat uses it (like the backend). The
/// project's folder on disk is never touched.
pub fn delete_chat(c: &mut Connection, user: &str, id: &str) -> Result<()> {
    let id = check_id(id)?;
    let tx = c.transaction()?;
    let chat = own_chat(&tx, user, &id)?;
    tx.execute("DELETE FROM chats WHERE id=?1", [&id])?;
    if let Some(pid) = chat.project_id {
        let others: Option<String> = tx.query_row("SELECT id FROM chats WHERE project_id=?1 LIMIT 1", [&pid], |r| r.get(0)).optional()?;
        if others.is_none() {
            remove_project(&tx, &pid)?;
        }
    }
    tx.commit()?;
    Ok(())
}

// ---------------------------------------------------------------------------------- messages

#[derive(Debug, Deserialize)]
pub struct MessageIn {
    pub id: Option<String>,
    #[serde(default)]
    pub seq: i64,
    pub role: String,
    #[serde(default)]
    pub content: String,
    pub model: Option<String>,
    pub version_ref: Option<String>,
    #[serde(default)]
    pub meta: Option<Value>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct MessageOut {
    pub id: String,
    pub chat_id: String,
    pub seq: i64,
    pub role: String,
    pub content: String,
    pub model: Option<String>,
    pub version_ref: Option<String>,
    pub meta: Value,
    pub created_at: String,
    pub updated_at: String,
}

const MSG_COLS: &str = "id, chat_id, seq, role, content, model, version_ref, meta, created_at, updated_at";

fn msg_row(r: &Row<'_>) -> rusqlite::Result<MessageOut> {
    let meta: String = r.get(7)?;
    Ok(MessageOut {
        id: r.get(0)?,
        chat_id: r.get(1)?,
        seq: r.get(2)?,
        role: r.get(3)?,
        content: r.get(4)?,
        model: r.get(5)?,
        version_ref: r.get(6)?,
        meta: parse_json(&meta),
        created_at: r.get(8)?,
        updated_at: r.get(9)?,
    })
}

pub fn list_messages(c: &Connection, user: &str, chat_id: &str) -> Result<Vec<MessageOut>> {
    let chat = get_chat(c, user, chat_id)?;
    let mut st = c.prepare(&format!("SELECT {MSG_COLS} FROM messages WHERE chat_id=?1 ORDER BY seq, created_at"))?;
    let rows = st.query_map([&chat.id], msg_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Add a message, or update it if this id was saved before (like POST /api/chats/{id}/messages).
pub fn save_message(c: &mut Connection, user: &str, chat_id: &str, body: MessageIn) -> Result<MessageOut> {
    let chat = get_chat(c, user, chat_id)?;
    if !["user", "ai", "assistant", "system"].contains(&body.role.as_str()) {
        return Err(Error::invalid("role must be user, ai, assistant or system."));
    }
    if !(0..=1_000_000).contains(&body.seq) {
        return Err(Error::invalid("seq is out of range."));
    }
    let meta = body.meta.unwrap_or_else(|| Value::Object(Map::new()));
    if !meta.is_object() {
        return Err(Error::invalid("meta must be an object."));
    }
    let meta_s = json_text(&meta);
    if body.content.len() + meta_s.len() > MAX_MESSAGE_BYTES {
        return Err(Error::too_large("This message is too large to save."));
    }
    if let Some(m) = &body.model {
        limit_len(m, 128, "The model name")?;
    }
    let version_ref = match body.version_ref.as_deref() {
        Some(v) => {
            let v = check_id(v)?;
            let pid: Option<String> = c.query_row("SELECT project_id FROM project_versions WHERE id=?1", [&v], |r| r.get(0)).optional()?;
            if pid.is_none() || pid != chat.project_id {
                return Err(Error::invalid("version_ref is not a version of this chat's project."));
            }
            Some(v)
        }
        None => None,
    };
    let tx = c.transaction()?;
    let t = now();
    let existing: Option<String> = match body.id.as_deref() {
        Some(id) => tx.query_row("SELECT chat_id FROM messages WHERE id=?1", [check_id(id)?], |r| r.get(0)).optional()?,
        None => None,
    };
    let id = id_or_new(body.id.as_deref())?;
    match existing {
        Some(cid) if cid != chat.id => return Err(Error::not_found("Message not found.")),
        Some(_) => {
            tx.execute(
                "UPDATE messages SET seq=?1, role=?2, content=?3, model=?4, version_ref=?5, meta=?6, updated_at=?7 WHERE id=?8",
                params![body.seq, body.role, body.content, body.model, version_ref, meta_s, t, id],
            )?;
        }
        None => {
            tx.execute(
                "INSERT INTO messages(id, chat_id, seq, role, content, model, version_ref, meta, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)",
                params![id, chat.id, body.seq, body.role, body.content, body.model, version_ref, meta_s, t],
            )?;
        }
    }
    tx.execute("UPDATE chats SET updated_at=?1 WHERE id=?2", params![t, chat.id])?;
    let out = tx.query_row(&format!("SELECT {MSG_COLS} FROM messages WHERE id=?1"), [&id], msg_row)?;
    tx.commit()?;
    Ok(out)
}

// ---------------------------------------------------------------------------------- projects

#[derive(Debug, Deserialize, Default)]
pub struct ProjectIn {
    pub id: Option<String>,
    pub name: Option<String>,
    pub template: Option<String>,
    pub source: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
pub struct ProjectPatch {
    pub name: Option<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct ProjectOut {
    pub id: String,
    pub name: String,
    pub template: Option<String>,
    pub source: String,
    pub created_at: String,
    pub updated_at: String,
}

const PROJECT_COLS: &str = "id, name, template, source, created_at, updated_at";

fn project_row(r: &Row<'_>) -> rusqlite::Result<ProjectOut> {
    Ok(ProjectOut {
        id: r.get(0)?,
        name: r.get(1)?,
        template: r.get(2)?,
        source: r.get(3)?,
        created_at: r.get(4)?,
        updated_at: r.get(5)?,
    })
}

pub fn list_projects(c: &Connection, user: &str) -> Result<Vec<ProjectOut>> {
    let mut st = c.prepare(&format!("SELECT {PROJECT_COLS} FROM projects WHERE user_id=?1 ORDER BY updated_at DESC"))?;
    let rows = st.query_map([user], project_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn get_project(c: &Connection, user: &str, id: &str) -> Result<ProjectOut> {
    let id = check_id(id)?;
    c.query_row(&format!("SELECT {PROJECT_COLS} FROM projects WHERE id=?1 AND user_id=?2"), params![id, user], project_row)
        .optional()?
        .ok_or_else(|| Error::not_found("Project not found."))
}

/// Create a project, or return it unchanged when the id exists (like POST /api/projects).
pub fn upsert_project(c: &mut Connection, user: &str, body: ProjectIn) -> Result<ProjectOut> {
    if let Some(id) = body.id.as_deref() {
        let id = check_id(id)?;
        let owner: Option<String> = c.query_row("SELECT user_id FROM projects WHERE id=?1", [&id], |r| r.get(0)).optional()?;
        if let Some(o) = owner {
            return if o == user { get_project(c, user, &id) } else { Err(Error::not_found("Project not found.")) };
        }
    }
    let name = body.name.unwrap_or_else(|| "Untitled project".into());
    limit_len(&name, 200, "The name")?;
    if let Some(t) = &body.template {
        limit_len(t, 64, "The template")?;
    }
    let source = body.source.unwrap_or_else(|| "new".into());
    if source != "new" && source != "imported" {
        return Err(Error::invalid("source must be new or imported."));
    }
    let id = id_or_new(body.id.as_deref())?;
    let t = now();
    c.execute(
        "INSERT INTO projects(id, user_id, name, template, source, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)",
        params![id, user, name, body.template, source, t],
    )?;
    get_project(c, user, &id)
}

pub fn patch_project(c: &mut Connection, user: &str, id: &str, patch: ProjectPatch) -> Result<ProjectOut> {
    let p = get_project(c, user, id)?;
    if let Some(n) = patch.name {
        limit_len(&n, 200, "The name")?;
        c.execute("UPDATE projects SET name=?1, updated_at=?2 WHERE id=?3", params![n, now(), p.id])?;
    }
    get_project(c, user, &p.id)
}

pub fn delete_project(c: &mut Connection, user: &str, id: &str) -> Result<()> {
    let p = get_project(c, user, id)?;
    let tx = c.transaction()?;
    remove_project(&tx, &p.id)?;
    tx.commit()?;
    Ok(())
}

fn remove_project(c: &Connection, project_id: &str) -> Result<()> {
    let shas = shas_of_versions(c, "SELECT vf.sha256 FROM version_files vf JOIN project_versions v ON v.id=vf.version_id WHERE v.project_id=?1", project_id)?;
    c.execute("DELETE FROM version_files WHERE version_id IN (SELECT id FROM project_versions WHERE project_id=?1)", [project_id])?;
    c.execute("DELETE FROM project_versions WHERE project_id=?1", [project_id])?;
    c.execute("DELETE FROM projects WHERE id=?1", [project_id])?;
    gc_blobs(c, &shas)?;
    Ok(())
}

fn shas_of_versions(c: &Connection, sql: &str, arg: &str) -> Result<Vec<String>> {
    let mut st = c.prepare(sql)?;
    let v = st.query_map([arg], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

fn gc_blobs(c: &Connection, candidates: &[String]) -> Result<()> {
    for sha in candidates {
        c.execute(
            "DELETE FROM file_blobs WHERE sha256=?1 AND NOT EXISTS (SELECT 1 FROM version_files WHERE sha256=?1)",
            [sha],
        )?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------------- versions

#[derive(Debug, Deserialize, Default)]
pub struct VersionIn {
    /// Changed or new files: path -> content (order is kept).
    #[serde(default)]
    pub files: Map<String, Value>,
    #[serde(default)]
    pub deleted: Vec<String>,
    /// True: these files are the whole project.
    #[serde(default)]
    pub replace: bool,
    pub message_id: Option<String>,
    pub run_id: Option<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct VersionOut {
    pub id: String,
    pub version_no: i64,
    pub file_count: i64,
    pub size: i64,
    pub message_id: Option<String>,
    pub run_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct SaveVersionOut {
    pub created: bool,
    pub version: Option<VersionOut>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct FilesOut {
    pub version_no: i64,
    pub files: Map<String, Value>,
}

const VERSION_COLS: &str = "id, version_no, file_count, size, message_id, run_id, created_at";

fn version_row(r: &Row<'_>) -> rusqlite::Result<VersionOut> {
    Ok(VersionOut {
        id: r.get(0)?,
        version_no: r.get(1)?,
        file_count: r.get(2)?,
        size: r.get(3)?,
        message_id: r.get(4)?,
        run_id: r.get(5)?,
        created_at: r.get(6)?,
    })
}

/// The same path rules as the backend's clean_path, plus Windows' own rules.
fn clean_file_path(raw: &str) -> Result<String> {
    let parts = paths::clean_rel(raw).map_err(|_| Error::invalid(format!("Not a valid file path: {:?}", raw.chars().take(80).collect::<String>())))?;
    Ok(parts.join("/"))
}

fn latest_version(c: &Connection, project_id: &str) -> Result<Option<VersionOut>> {
    Ok(c.query_row(
        &format!("SELECT {VERSION_COLS} FROM project_versions WHERE project_id=?1 ORDER BY version_no DESC LIMIT 1"),
        [project_id],
        version_row,
    )
    .optional()?)
}

fn version_by_no(c: &Connection, project_id: &str, no: i64) -> Result<Option<VersionOut>> {
    Ok(c.query_row(
        &format!("SELECT {VERSION_COLS} FROM project_versions WHERE project_id=?1 AND version_no=?2"),
        params![project_id, no],
        version_row,
    )
    .optional()?)
}

fn manifest(c: &Connection, version_id: &str) -> Result<Vec<(String, String)>> {
    let mut st = c.prepare("SELECT path, sha256 FROM version_files WHERE version_id=?1 ORDER BY position")?;
    let v = st.query_map([version_id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

fn contents(c: &Connection, version_id: &str) -> Result<Map<String, Value>> {
    let mut st = c.prepare(
        "SELECT vf.path, b.content FROM version_files vf JOIN file_blobs b ON b.sha256=vf.sha256 WHERE vf.version_id=?1 ORDER BY vf.position",
    )?;
    let mut out = Map::new();
    for row in st.query_map([version_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (p, content) = row?;
        out.insert(p, Value::String(content));
    }
    Ok(out)
}

pub fn get_files(c: &Connection, user: &str, project_id: &str, version: Option<i64>) -> Result<FilesOut> {
    let p = get_project(c, user, project_id)?;
    let v = match version {
        Some(n) => Some(version_by_no(c, &p.id, n)?.ok_or_else(|| Error::not_found("That version no longer exists."))?),
        None => latest_version(c, &p.id)?,
    };
    Ok(match v {
        Some(v) => FilesOut { version_no: v.version_no, files: contents(c, &v.id)? },
        None => FilesOut { version_no: 0, files: Map::new() },
    })
}

pub fn list_versions(c: &Connection, user: &str, project_id: &str) -> Result<Vec<VersionOut>> {
    let p = get_project(c, user, project_id)?;
    let mut st = c.prepare(&format!("SELECT {VERSION_COLS} FROM project_versions WHERE project_id=?1 ORDER BY version_no DESC"))?;
    let v = st.query_map([&p.id], version_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

/// Save a new version with only the changed files (like POST /api/projects/{id}/versions).
pub fn save_version(c: &mut Connection, user: &str, project_id: &str, body: VersionIn) -> Result<SaveVersionOut> {
    let p = get_project(c, user, project_id)?;
    let mut files: Vec<(String, String)> = Vec::with_capacity(body.files.len());
    for (path, content) in &body.files {
        let content = content.as_str().ok_or_else(|| Error::invalid("File contents must be text."))?;
        if content.len() > MAX_FILE_BYTES {
            return Err(Error::too_large(format!("{path} is larger than {} KB.", MAX_FILE_BYTES / 1000)));
        }
        files.push((clean_file_path(path)?, content.to_string()));
    }
    let deleted: Vec<String> = body.deleted.iter().map(|d| clean_file_path(d)).collect::<Result<_>>()?;
    let message_id = body.message_id.as_deref().map(check_id).transpose()?;
    let run_id = body.run_id.as_deref().map(check_id).transpose()?;
    let tx = c.transaction()?;
    let out = save_version_tx(&tx, &p.id, files, &deleted, body.replace, message_id, run_id)?;
    tx.commit()?;
    Ok(out)
}

fn save_version_tx(
    tx: &Connection,
    project_id: &str,
    files: Vec<(String, String)>,
    deleted: &[String],
    replace: bool,
    message_id: Option<String>,
    run_id: Option<String>,
) -> Result<SaveVersionOut> {
    let base = latest_version(tx, project_id)?;
    let current = match &base {
        Some(b) => manifest(tx, &b.id)?,
        None => Vec::new(),
    };
    let mut new_map: Vec<(String, String)> = if replace { Vec::new() } else { current.clone() };
    new_map.retain(|(p, _)| !deleted.contains(p));
    for (path, content) in files {
        let sha = hex::encode(Sha256::digest(content.as_bytes()));
        tx.execute(
            "INSERT OR IGNORE INTO file_blobs(sha256, content, size) VALUES (?1, ?2, ?3)",
            params![sha, content, content.len() as i64],
        )?;
        match new_map.iter_mut().find(|(p, _)| *p == path) {
            Some(entry) => entry.1 = sha,
            None => new_map.push((path, sha)),
        }
    }
    if base.is_some() && new_map == current {
        return Ok(SaveVersionOut { created: false, version: base });
    }
    if new_map.len() > MAX_PROJECT_FILES {
        return Err(Error::too_large(format!("A project can have at most {MAX_PROJECT_FILES} files.")));
    }
    let mut total: i64 = 0;
    for (_, sha) in &new_map {
        total += tx.query_row("SELECT size FROM file_blobs WHERE sha256=?1", [sha], |r| r.get::<_, i64>(0))?;
    }
    if total as usize > MAX_PROJECT_BYTES {
        return Err(Error::too_large(format!("A project can be at most {} MB.", MAX_PROJECT_BYTES / 1_000_000)));
    }
    let vid = uuid::Uuid::new_v4().hyphenated().to_string();
    let no = base.as_ref().map(|b| b.version_no).unwrap_or(0) + 1;
    let t = now();
    tx.execute(
        "INSERT INTO project_versions(id, project_id, version_no, run_id, message_id, file_count, size, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        params![vid, project_id, no, run_id, message_id, new_map.len() as i64, total, t],
    )?;
    for (i, (path, sha)) in new_map.iter().enumerate() {
        tx.execute(
            "INSERT INTO version_files(version_id, path, sha256, position) VALUES (?1,?2,?3,?4)",
            params![vid, path, sha, i as i64],
        )?;
    }
    tx.execute("UPDATE projects SET updated_at=?1 WHERE id=?2", params![t, project_id])?;
    // Keep the last 10 versions; drop blobs nothing uses any more.
    let old: Vec<String> = {
        let mut st = tx.prepare("SELECT id FROM project_versions WHERE project_id=?1 ORDER BY version_no DESC LIMIT -1 OFFSET ?2")?;
        let v = st.query_map(params![project_id, VERSIONS_KEPT], |r| r.get(0))?.collect::<rusqlite::Result<Vec<String>>>()?;
        v
    };
    let mut candidates: Vec<String> = current.iter().map(|(_, s)| s.clone()).collect();
    for vid_old in &old {
        candidates.extend(manifest(tx, vid_old)?.into_iter().map(|(_, s)| s));
        tx.execute("DELETE FROM version_files WHERE version_id=?1", [vid_old])?;
        tx.execute("DELETE FROM project_versions WHERE id=?1", [vid_old])?;
    }
    candidates.sort();
    candidates.dedup();
    gc_blobs(tx, &candidates)?;
    let v = tx.query_row(&format!("SELECT {VERSION_COLS} FROM project_versions WHERE id=?1"), [&vid], version_row)?;
    Ok(SaveVersionOut { created: true, version: Some(v) })
}

/// Go back to a version by saving its files as a new version.
pub fn restore(c: &mut Connection, user: &str, project_id: &str, version_no: i64) -> Result<SaveVersionOut> {
    let p = get_project(c, user, project_id)?;
    let old = version_by_no(c, &p.id, version_no)?.ok_or_else(|| Error::not_found("That version no longer exists."))?;
    let files: Vec<(String, String)> = contents(c, &old.id)?
        .into_iter()
        .map(|(k, v)| (k, v.as_str().unwrap_or("").to_string()))
        .collect();
    let tx = c.transaction()?;
    let out = save_version_tx(&tx, &p.id, files, &[], true, None, None)?;
    tx.commit()?;
    Ok(out)
}

// -------------------------------------------------------------------------------------- runs

const RUN_STATUS: &[&str] = &["planning", "running", "paused", "done", "failed", "cancelled"];
const STEP_STATUS: &[&str] = &["todo", "running", "done", "failed", "skipped"];

#[derive(Debug, Deserialize, Default)]
pub struct RunIn {
    pub id: Option<String>,
    pub chat_id: Option<String>,
    pub project_id: Option<String>,
    #[serde(default)]
    pub goal: String,
    #[serde(default)]
    pub plan: Vec<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct StepOut {
    pub idx: i64,
    pub title: String,
    pub status: String,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub files_changed: Value,
    pub tokens_in: i64,
    pub tokens_out: i64,
    pub error: Option<String>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct RunOut {
    pub id: String,
    pub chat_id: Option<String>,
    pub project_id: Option<String>,
    pub goal: String,
    pub status: String,
    pub paused_reason: Option<String>,
    pub resets_at: Option<String>,
    pub current_step: i64,
    pub created_at: String,
    pub updated_at: String,
    pub steps: Vec<StepOut>,
}

fn step_title(t: &str) -> String {
    let s = t.split_whitespace().collect::<Vec<_>>().join(" ");
    let s: String = s.chars().take(300).collect();
    if s.is_empty() { "Step".into() } else { s }
}

fn run_out(c: &Connection, user: &str, id: &str) -> Result<RunOut> {
    let mut run = c
        .query_row(
            "SELECT id, chat_id, project_id, goal, status, paused_reason, resets_at, current_step, created_at, updated_at FROM agent_runs WHERE id=?1 AND user_id=?2",
            params![id, user],
            |r| {
                Ok(RunOut {
                    id: r.get(0)?,
                    chat_id: r.get(1)?,
                    project_id: r.get(2)?,
                    goal: r.get(3)?,
                    status: r.get(4)?,
                    paused_reason: r.get(5)?,
                    resets_at: r.get(6)?,
                    current_step: r.get(7)?,
                    created_at: r.get(8)?,
                    updated_at: r.get(9)?,
                    steps: vec![],
                })
            },
        )
        .optional()?
        .ok_or_else(|| Error::not_found("Run not found."))?;
    let mut st = c.prepare(
        "SELECT idx, title, status, provider, model, files_changed, tokens_in, tokens_out, error, started_at, finished_at FROM run_steps WHERE run_id=?1 ORDER BY idx",
    )?;
    run.steps = st.query_map([&run.id], step_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(run)
}

fn step_row(r: &Row<'_>) -> rusqlite::Result<StepOut> {
    let fc: String = r.get(5)?;
    Ok(StepOut {
        idx: r.get(0)?,
        title: r.get(1)?,
        status: r.get(2)?,
        provider: r.get(3)?,
        model: r.get(4)?,
        files_changed: parse_json(&fc),
        tokens_in: r.get(6)?,
        tokens_out: r.get(7)?,
        error: r.get(8)?,
        started_at: r.get(9)?,
        finished_at: r.get(10)?,
    })
}

fn set_plan(c: &Connection, run_id: &str, plan: &[String]) -> Result<()> {
    if plan.len() > MAX_STEPS {
        return Err(Error::invalid(format!("A plan can have at most {MAX_STEPS} steps.")));
    }
    c.execute("DELETE FROM run_steps WHERE run_id=?1", [run_id])?;
    let titles: Vec<String> = plan.iter().map(|t| step_title(t)).collect();
    c.execute("UPDATE agent_runs SET plan=?1 WHERE id=?2", params![json_text(&serde_json::json!(titles)), run_id])?;
    for (i, t) in titles.iter().enumerate() {
        c.execute(
            "INSERT INTO run_steps(id, run_id, idx, title) VALUES (?1,?2,?3,?4)",
            params![uuid::Uuid::new_v4().hyphenated().to_string(), run_id, i as i64, t],
        )?;
    }
    Ok(())
}

pub fn create_run(c: &mut Connection, user: &str, body: RunIn) -> Result<RunOut> {
    if let Some(id) = body.id.as_deref() {
        let id = check_id(id)?;
        let owner: Option<String> = c.query_row("SELECT user_id FROM agent_runs WHERE id=?1", [&id], |r| r.get(0)).optional()?;
        if let Some(o) = owner {
            return if o == user { run_out(c, user, &id) } else { Err(Error::not_found("Run not found.")) };
        }
    }
    limit_len(&body.goal, 20_000, "The goal")?;
    let chat_id = body.chat_id.as_deref().map(check_id).transpose()?;
    let project_id = body.project_id.as_deref().map(check_id).transpose()?;
    if let Some(cid) = &chat_id {
        own_chat(c, user, cid).map_err(|_| Error::not_found("Chat not found."))?;
    }
    if let Some(pid) = &project_id {
        get_project(c, user, pid)?;
    }
    let id = id_or_new(body.id.as_deref())?;
    let tx = c.transaction()?;
    let t = now();
    tx.execute(
        "INSERT INTO agent_runs(id, user_id, project_id, chat_id, goal, status, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,'planning',?6,?6)",
        params![id, user, project_id, chat_id, body.goal, t],
    )?;
    set_plan(&tx, &id, &body.plan)?;
    let out = run_out(&tx, user, &id)?;
    tx.commit()?;
    Ok(out)
}

pub fn list_runs(c: &Connection, user: &str, chat_id: Option<&str>, status: Option<&str>) -> Result<Vec<RunOut>> {
    let chat_id = chat_id.map(check_id).transpose()?;
    let mut st = c.prepare(
        "SELECT id FROM agent_runs WHERE user_id=?1 AND (?2 IS NULL OR chat_id=?2) AND (?3 IS NULL OR status=?3) ORDER BY updated_at DESC LIMIT 50",
    )?;
    let ids = st.query_map(params![user, chat_id, status], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    ids.iter().map(|id| run_out(c, user, id)).collect()
}

pub fn get_run(c: &Connection, user: &str, id: &str) -> Result<RunOut> {
    run_out(c, user, &check_id(id)?)
}

/// PATCH /api/runs/{id}: status, paused_reason, resets_at, current_step, plan (only while planning).
pub fn patch_run(c: &mut Connection, user: &str, id: &str, patch: Map<String, Value>) -> Result<RunOut> {
    let id = check_id(id)?;
    let tx = c.transaction()?;
    let run = run_out(&tx, user, &id)?;
    if let Some(plan) = patch.get("plan").filter(|v| !v.is_null()) {
        if run.status != "planning" {
            return Err(Error::new("conflict", "The plan can only change before the run starts."));
        }
        let plan: Vec<String> = serde_json::from_value(plan.clone())?;
        set_plan(&tx, &id, &plan)?;
    }
    let status = patch.get("status").and_then(Value::as_str);
    if let Some(s) = status {
        if !RUN_STATUS.contains(&s) {
            return Err(Error::invalid("Not a valid run status."));
        }
        tx.execute("UPDATE agent_runs SET status=?1 WHERE id=?2", params![s, id])?;
        if s != "paused" {
            tx.execute("UPDATE agent_runs SET paused_reason=NULL, resets_at=NULL WHERE id=?1", [&id])?;
        }
    }
    let paused = status == Some("paused") || (status.is_none() && run.status == "paused");
    if paused {
        if let Some(r) = patch.get("paused_reason").and_then(Value::as_str) {
            limit_len(r, 64, "paused_reason")?;
            tx.execute("UPDATE agent_runs SET paused_reason=?1 WHERE id=?2", params![r, id])?;
        }
        if let Some(r) = patch.get("resets_at").and_then(Value::as_str) {
            let parsed = chrono::DateTime::parse_from_rfc3339(r).map_err(|_| Error::invalid("resets_at must be an ISO date and time."))?;
            tx.execute(
                "UPDATE agent_runs SET resets_at=?1 WHERE id=?2",
                params![parsed.with_timezone(&chrono::Utc).to_rfc3339_opts(SecondsFormat::Secs, true), id],
            )?;
        }
    }
    if let Some(n) = patch.get("current_step").and_then(Value::as_i64) {
        if !(0..=MAX_STEPS as i64).contains(&n) {
            return Err(Error::invalid("current_step is out of range."));
        }
        tx.execute("UPDATE agent_runs SET current_step=?1 WHERE id=?2", params![n, id])?;
    }
    tx.execute("UPDATE agent_runs SET updated_at=?1 WHERE id=?2", params![now(), id])?;
    let out = run_out(&tx, user, &id)?;
    tx.commit()?;
    Ok(out)
}

/// PATCH /api/runs/{id}/steps/{idx}. Only the fields present are changed (null clears).
pub fn patch_step(c: &mut Connection, user: &str, run_id: &str, idx: i64, patch: Map<String, Value>) -> Result<StepOut> {
    let run_id = check_id(run_id)?;
    let tx = c.transaction()?;
    run_out(&tx, user, &run_id)?;
    let exists: Option<String> = tx.query_row("SELECT id FROM run_steps WHERE run_id=?1 AND idx=?2", params![run_id, idx], |r| r.get(0)).optional()?;
    let step_id = exists.ok_or_else(|| Error::not_found("Step not found."))?;
    for (k, v) in &patch {
        match k.as_str() {
            "status" => {
                let s = v.as_str().ok_or_else(|| Error::invalid("status must be text."))?;
                if !STEP_STATUS.contains(&s) {
                    return Err(Error::invalid("Not a valid step status."));
                }
                tx.execute("UPDATE run_steps SET status=?1 WHERE id=?2", params![s, step_id])?;
            }
            "provider" | "model" | "error" => {
                let max = match k.as_str() { "provider" => 64, "model" => 128, _ => 4000 };
                let s = v.as_str();
                if let Some(s) = s {
                    limit_len(s, max, k)?;
                }
                tx.execute(&format!("UPDATE run_steps SET {k}=?1 WHERE id=?2"), params![s, step_id])?;
            }
            "files_changed" => {
                let list: Vec<String> = if v.is_null() { vec![] } else { serde_json::from_value(v.clone())? };
                if list.len() > 500 {
                    return Err(Error::invalid("Too many files."));
                }
                tx.execute("UPDATE run_steps SET files_changed=?1 WHERE id=?2", params![json_text(&serde_json::json!(list)), step_id])?;
            }
            "tokens_in" | "tokens_out" => {
                let n = v.as_i64().filter(|n| *n >= 0).ok_or_else(|| Error::invalid(format!("{k} must be a number of 0 or more.")))?;
                tx.execute(&format!("UPDATE run_steps SET {k}=?1 WHERE id=?2"), params![n, step_id])?;
            }
            _ => {}
        }
    }
    let t = now();
    match patch.get("status").and_then(Value::as_str) {
        Some("running") => {
            let err = patch.get("error").and_then(Value::as_str);
            tx.execute("UPDATE run_steps SET started_at=?1, finished_at=NULL, error=?2 WHERE id=?3", params![t, err, step_id])?;
        }
        Some("done") | Some("failed") | Some("skipped") => {
            tx.execute("UPDATE run_steps SET finished_at=?1 WHERE id=?2", params![t, step_id])?;
        }
        Some("todo") => {
            tx.execute("UPDATE run_steps SET started_at=NULL, finished_at=NULL WHERE id=?1", [&step_id])?;
        }
        _ => {}
    }
    tx.execute("UPDATE agent_runs SET updated_at=?1 WHERE id=?2", params![t, run_id])?;
    let out = tx.query_row(
        "SELECT idx, title, status, provider, model, files_changed, tokens_in, tokens_out, error, started_at, finished_at FROM run_steps WHERE id=?1",
        [&step_id],
        step_row,
    )?;
    tx.commit()?;
    Ok(out)
}

/// When the app starts, a run still marked "running" becomes "Paused (interrupted)" (plan 8.4).
pub fn pause_interrupted_runs(c: &Connection) -> Result<usize> {
    let t = now();
    let n = c.execute(
        "UPDATE agent_runs SET status='paused', paused_reason='interrupted', updated_at=?1 WHERE status='running'",
        [&t],
    )?;
    c.execute("UPDATE run_steps SET status='todo', started_at=NULL WHERE status='running'", [])?;
    Ok(n)
}

pub fn add_usage(c: &Connection, user: &str, mode: &str, provider: &str, model: &str, tokens_in: i64, tokens_out: i64) -> Result<()> {
    c.execute(
        "INSERT INTO usage(id, user_id, mode, provider, model, tokens_in, tokens_out, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        params![uuid::Uuid::new_v4().hyphenated().to_string(), user, mode, provider, model, tokens_in.max(0), tokens_out.max(0), now()],
    )?;
    Ok(())
}

// ------------------------------------------------------------------------- desktop: folders

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderOut {
    pub project_id: String,
    pub path: String,
    pub source: String,
    pub exists: bool,
    pub created_at: String,
    pub opened_at: String,
}

fn folder_row(r: &Row<'_>) -> rusqlite::Result<FolderOut> {
    let path: String = r.get(1)?;
    Ok(FolderOut {
        project_id: r.get(0)?,
        exists: Path::new(&path).is_dir(),
        path,
        source: r.get(2)?,
        created_at: r.get(3)?,
        opened_at: r.get(4)?,
    })
}

pub fn register_folder(c: &Connection, project_id: &str, path: &Path, source: &str) -> Result<FolderOut> {
    let pid = check_id(project_id)?;
    let p = path.to_string_lossy().into_owned();
    let t = now();
    // One folder belongs to one project: a re-import of the same folder replaces the old link.
    c.execute("DELETE FROM project_folders WHERE path=?1 AND project_id<>?2", params![p, pid])?;
    c.execute(
        "INSERT INTO project_folders(project_id, path, source, created_at, opened_at) VALUES (?1,?2,?3,?4,?4)
         ON CONFLICT(project_id) DO UPDATE SET path=excluded.path, source=excluded.source, opened_at=excluded.opened_at",
        params![pid, p, source, t],
    )?;
    folder(c, &pid)
}

pub fn folder(c: &Connection, project_id: &str) -> Result<FolderOut> {
    let pid = check_id(project_id)?;
    c.query_row("SELECT project_id, path, source, created_at, opened_at FROM project_folders WHERE project_id=?1", [&pid], folder_row)
        .optional()?
        .ok_or_else(|| Error::not_found("This project has no folder on this computer."))
}

pub fn folder_path(c: &Connection, project_id: &str) -> Result<PathBuf> {
    let f = folder(c, project_id)?;
    if !f.exists {
        return Err(Error::not_found(format!("The project folder is missing: {}", f.path)));
    }
    Ok(PathBuf::from(f.path))
}

pub fn folder_by_path(c: &Connection, path: &Path) -> Result<Option<String>> {
    Ok(c.query_row("SELECT project_id FROM project_folders WHERE path=?1", [path.to_string_lossy()], |r| r.get(0)).optional()?)
}

pub fn list_folders(c: &Connection) -> Result<Vec<FolderOut>> {
    let mut st = c.prepare("SELECT project_id, path, source, created_at, opened_at FROM project_folders ORDER BY opened_at DESC")?;
    let v = st.query_map([], folder_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

pub fn touch_folder(c: &Connection, project_id: &str) -> Result<()> {
    c.execute("UPDATE project_folders SET opened_at=?1 WHERE project_id=?2", params![now(), check_id(project_id)?])?;
    Ok(())
}

pub fn forget_folder(c: &Connection, project_id: &str) -> Result<()> {
    let pid = check_id(project_id)?;
    c.execute("DELETE FROM project_folders WHERE project_id=?1", [&pid])?;
    c.execute("DELETE FROM command_grants WHERE project_id=?1", [&pid])?;
    Ok(())
}

// ------------------------------------------------------------------- desktop: command grants

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GrantOut {
    pub command: String,
    pub decision: Stored,
    pub created_at: String,
}

pub fn get_grant(c: &Connection, project_id: &str, command: &str) -> Result<Option<Stored>> {
    let d: Option<String> = c
        .query_row("SELECT decision FROM command_grants WHERE project_id=?1 AND command=?2", params![project_id, command], |r| r.get(0))
        .optional()?;
    Ok(match d.as_deref() {
        Some("always") => Some(Stored::Always),
        Some("deny") => Some(Stored::Deny),
        _ => None,
    })
}

pub fn set_grant(c: &Connection, project_id: &str, command: &str, decision: Stored) -> Result<()> {
    let d = match decision { Stored::Always => "always", Stored::Deny => "deny" };
    c.execute(
        "INSERT INTO command_grants(project_id, command, decision, created_at) VALUES (?1,?2,?3,?4)
         ON CONFLICT(project_id, command) DO UPDATE SET decision=excluded.decision, created_at=excluded.created_at",
        params![project_id, command, d, now()],
    )?;
    Ok(())
}

pub fn clear_grant(c: &Connection, project_id: &str, command: Option<&str>) -> Result<usize> {
    Ok(match command {
        Some(cmd) => c.execute("DELETE FROM command_grants WHERE project_id=?1 AND command=?2", params![project_id, cmd])?,
        None => c.execute("DELETE FROM command_grants WHERE project_id=?1", [project_id])?,
    })
}

pub fn list_grants(c: &Connection, project_id: &str) -> Result<Vec<GrantOut>> {
    let mut st = c.prepare("SELECT command, decision, created_at FROM command_grants WHERE project_id=?1 ORDER BY command")?;
    let v = st
        .query_map([project_id], |r| {
            let d: String = r.get(1)?;
            Ok(GrantOut {
                command: r.get(0)?,
                decision: if d == "always" { Stored::Always } else { Stored::Deny },
                created_at: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

pub fn log_command(c: &Connection, project_id: &str, command: &str, kind: &str, decision: &str) -> Result<()> {
    c.execute(
        "INSERT INTO command_log(project_id, command, kind, decision, at) VALUES (?1,?2,?3,?4,?5)",
        params![project_id, command, kind, decision, now()],
    )?;
    // Keep the log small.
    c.execute(
        "DELETE FROM command_log WHERE project_id=?1 AND id NOT IN (SELECT id FROM command_log WHERE project_id=?1 ORDER BY id DESC LIMIT 500)",
        [project_id],
    )?;
    Ok(())
}

pub fn command_log(c: &Connection, project_id: &str, limit: i64) -> Result<Vec<Value>> {
    let mut st = c.prepare("SELECT command, kind, decision, at FROM command_log WHERE project_id=?1 ORDER BY id DESC LIMIT ?2")?;
    let v = st
        .query_map(params![project_id, limit.clamp(1, 500)], |r| {
            Ok(serde_json::json!({ "command": r.get::<_, String>(0)?, "kind": r.get::<_, String>(1)?, "decision": r.get::<_, String>(2)?, "at": r.get::<_, String>(3)? }))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

// ------------------------------------------------------------------ desktop: settings, secrets

pub fn setting(c: &Connection, key: &str) -> Result<Option<Value>> {
    let v: Option<String> = c.query_row("SELECT value FROM settings WHERE key=?1", [key], |r| r.get(0)).optional()?;
    Ok(v.map(|s| parse_json(&s)))
}

pub fn set_setting(c: &Connection, key: &str, value: &Value) -> Result<()> {
    limit_len(key, 100, "The setting name")?;
    let text = json_text(value);
    if text.len() > 100_000 {
        return Err(Error::too_large("That setting is too large."));
    }
    if value.is_null() {
        c.execute("DELETE FROM settings WHERE key=?1", [key])?;
    } else {
        c.execute(
            "INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![key, text],
        )?;
    }
    Ok(())
}

pub fn all_settings(c: &Connection) -> Result<Map<String, Value>> {
    let mut st = c.prepare("SELECT key, value FROM settings ORDER BY key")?;
    let mut out = Map::new();
    for row in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (k, v) = row?;
        out.insert(k, parse_json(&v));
    }
    Ok(out)
}

pub fn note_secret(c: &Connection, name: &str, last4: &str) -> Result<()> {
    c.execute(
        "INSERT INTO secret_names(name, last4, updated_at) VALUES (?1,?2,?3) ON CONFLICT(name) DO UPDATE SET last4=excluded.last4, updated_at=excluded.updated_at",
        params![name, last4, now()],
    )?;
    Ok(())
}

pub fn forget_secret(c: &Connection, name: &str) -> Result<()> {
    c.execute("DELETE FROM secret_names WHERE name=?1", [name])?;
    Ok(())
}

pub fn secret_names(c: &Connection) -> Result<Vec<(String, String, String)>> {
    let mut st = c.prepare("SELECT name, last4, updated_at FROM secret_names ORDER BY name")?;
    let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn db() -> Connection {
        open_in_memory().unwrap()
    }
    fn files(pairs: &[(&str, &str)]) -> Map<String, Value> {
        pairs.iter().map(|(k, v)| (k.to_string(), Value::String(v.to_string()))).collect()
    }

    #[test]
    fn chats_create_their_project_and_rename_it() {
        let mut c = db();
        let chat = upsert_chat(&mut c, LOCAL_USER, ChatIn { title: Some("Todo app".into()), mode: Some("code".into()), ..Default::default() }).unwrap();
        assert_eq!(chat.mode, "code");
        let pid = chat.project_id.clone().unwrap();
        assert_eq!(get_project(&c, LOCAL_USER, &pid).unwrap().name, "Todo app");

        // Same id again updates (and renames the project), like the backend.
        let again = upsert_chat(&mut c, LOCAL_USER, ChatIn { id: Some(chat.id.clone()), title: Some("Task app".into()), ..Default::default() }).unwrap();
        assert_eq!(again.id, chat.id);
        assert_eq!(get_project(&c, LOCAL_USER, &pid).unwrap().name, "Task app");
        assert_eq!(list_chats(&c, LOCAL_USER).unwrap().len(), 1);

        // Another user can't see or touch it.
        assert!(list_chats(&c, "someone-else").unwrap().is_empty());
        assert_eq!(get_chat(&c, "someone-else", &chat.id).unwrap_err().code, "not_found");
        let r = upsert_chat(&mut c, "someone-else", ChatIn { id: Some(chat.id.clone()), ..Default::default() });
        assert_eq!(r.unwrap_err().code, "not_found");

        let p = patch_chat(&mut c, LOCAL_USER, &chat.id, ChatPatch { title: Some("Renamed".into()), mode: None }).unwrap();
        assert_eq!(p.title, "Renamed");
        assert!(patch_chat(&mut c, LOCAL_USER, &chat.id, ChatPatch { mode: Some("bad".into()), title: None }).is_err());

        delete_chat(&mut c, LOCAL_USER, &chat.id).unwrap();
        assert!(get_project(&c, LOCAL_USER, &pid).is_err(), "project goes with its last chat");
        assert!(upsert_chat(&mut c, LOCAL_USER, ChatIn { id: Some("not-a-uuid".into()), ..Default::default() }).is_err());
    }

    #[test]
    fn messages_upsert_by_id() {
        let mut c = db();
        let chat = upsert_chat(&mut c, LOCAL_USER, ChatIn::default()).unwrap();
        let m = save_message(&mut c, LOCAL_USER, &chat.id, MessageIn {
            id: None, seq: 1, role: "user".into(), content: "hi".into(), model: None, version_ref: None, meta: Some(json!({"a": 1})),
        }).unwrap();
        assert_eq!(m.meta, json!({"a": 1}));
        let m2 = save_message(&mut c, LOCAL_USER, &chat.id, MessageIn {
            id: Some(m.id.clone()), seq: 1, role: "user".into(), content: "hello".into(), model: Some("m".into()), version_ref: None, meta: None,
        }).unwrap();
        assert_eq!(m2.id, m.id);
        assert_eq!(m2.content, "hello");
        save_message(&mut c, LOCAL_USER, &chat.id, MessageIn {
            id: None, seq: 0, role: "ai".into(), content: "first".into(), model: None, version_ref: None, meta: None,
        }).unwrap();
        let list = list_messages(&c, LOCAL_USER, &chat.id).unwrap();
        assert_eq!(list.iter().map(|m| m.content.as_str()).collect::<Vec<_>>(), vec!["first", "hello"]);
        let bad = save_message(&mut c, LOCAL_USER, &chat.id, MessageIn {
            id: None, seq: 0, role: "robot".into(), content: "".into(), model: None, version_ref: None, meta: None,
        });
        assert!(bad.is_err());
        let big = save_message(&mut c, LOCAL_USER, &chat.id, MessageIn {
            id: None, seq: 0, role: "ai".into(), content: "x".repeat(MAX_MESSAGE_BYTES + 1), model: None, version_ref: None, meta: None,
        });
        assert_eq!(big.unwrap_err().code, "too_large");
    }

    #[test]
    fn versions_dedupe_trim_and_restore() {
        let mut c = db();
        let p = upsert_project(&mut c, LOCAL_USER, ProjectIn { name: Some("Shop".into()), ..Default::default() }).unwrap();
        let v1 = save_version(&mut c, LOCAL_USER, &p.id, VersionIn { files: files(&[("a.js", "1"), ("b.js", "b")]), ..Default::default() }).unwrap();
        assert!(v1.created);
        assert_eq!(v1.version.as_ref().unwrap().version_no, 1);
        // No change: no new version.
        let same = save_version(&mut c, LOCAL_USER, &p.id, VersionIn { files: files(&[("a.js", "1")]), ..Default::default() }).unwrap();
        assert!(!same.created);
        // Change one file and delete another.
        save_version(&mut c, LOCAL_USER, &p.id, VersionIn { files: files(&[("a.js", "2")]), deleted: vec!["b.js".into()], ..Default::default() }).unwrap();
        let f = get_files(&c, LOCAL_USER, &p.id, None).unwrap();
        assert_eq!(f.version_no, 2);
        assert_eq!(f.files, files(&[("a.js", "2")]));
        assert_eq!(get_files(&c, LOCAL_USER, &p.id, Some(1)).unwrap().files, files(&[("a.js", "1"), ("b.js", "b")]));

        let r = restore(&mut c, LOCAL_USER, &p.id, 1).unwrap();
        assert_eq!(r.version.unwrap().version_no, 3);
        assert_eq!(get_files(&c, LOCAL_USER, &p.id, None).unwrap().files, files(&[("a.js", "1"), ("b.js", "b")]));

        for i in 0..15 {
            save_version(&mut c, LOCAL_USER, &p.id, VersionIn { files: files(&[("a.js", &format!("v{i}"))]), ..Default::default() }).unwrap();
        }
        let vs = list_versions(&c, LOCAL_USER, &p.id).unwrap();
        assert_eq!(vs.len(), VERSIONS_KEPT as usize);
        assert_eq!(vs[0].version_no, 18);
        assert_eq!(get_files(&c, LOCAL_USER, &p.id, Some(1)).unwrap_err().code, "not_found");
        // Old blobs are cleaned up: only the kept versions' contents remain.
        let blobs: i64 = c.query_row("SELECT COUNT(*) FROM file_blobs", [], |r| r.get(0)).unwrap();
        assert!(blobs <= 12, "blobs = {blobs}");

        // Path rules and limits.
        for bad in ["../x", "C:/x", "/abs", "a/../b"] {
            assert!(save_version(&mut c, LOCAL_USER, &p.id, VersionIn { files: files(&[(bad, "x")]), ..Default::default() }).is_err(), "{bad}");
        }
        let big = "x".repeat(MAX_FILE_BYTES + 1);
        assert_eq!(save_version(&mut c, LOCAL_USER, &p.id, VersionIn { files: files(&[("big.txt", &big)]), ..Default::default() }).unwrap_err().code, "too_large");

        delete_project(&mut c, LOCAL_USER, &p.id).unwrap();
        let blobs: i64 = c.query_row("SELECT COUNT(*) FROM file_blobs", [], |r| r.get(0)).unwrap();
        assert_eq!(blobs, 0);
    }

    #[test]
    fn runs_and_steps() {
        let mut c = db();
        let chat = upsert_chat(&mut c, LOCAL_USER, ChatIn::default()).unwrap();
        let run = create_run(&mut c, LOCAL_USER, RunIn {
            chat_id: Some(chat.id.clone()), project_id: chat.project_id.clone(), goal: "Build a todo app".into(),
            plan: vec!["Create the  database schema".into(), "Backend: login API".into(), "".into()], ..Default::default()
        }).unwrap();
        assert_eq!(run.status, "planning");
        assert_eq!(run.steps.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(), vec!["Create the database schema", "Backend: login API", "Step"]);

        let mut p = Map::new();
        p.insert("plan".into(), json!(["One", "Two"]));
        let run = patch_run(&mut c, LOCAL_USER, &run.id, p).unwrap();
        assert_eq!(run.steps.len(), 2);

        let mut p = Map::new();
        p.insert("status".into(), json!("running"));
        patch_run(&mut c, LOCAL_USER, &run.id, p).unwrap();
        let mut p = Map::new();
        p.insert("plan".into(), json!(["late"]));
        assert_eq!(patch_run(&mut c, LOCAL_USER, &run.id, p).unwrap_err().code, "conflict");

        let mut s = Map::new();
        s.insert("status".into(), json!("running"));
        s.insert("model".into(), json!("qwen2.5-coder:14b"));
        let st = patch_step(&mut c, LOCAL_USER, &run.id, 0, s).unwrap();
        assert!(st.started_at.is_some());
        let mut s = Map::new();
        s.insert("status".into(), json!("done"));
        s.insert("files_changed".into(), json!(["db/schema.sql"]));
        s.insert("tokens_in".into(), json!(1200));
        s.insert("tokens_out".into(), json!(3400));
        let st = patch_step(&mut c, LOCAL_USER, &run.id, 0, s).unwrap();
        assert_eq!(st.files_changed, json!(["db/schema.sql"]));
        assert!(st.finished_at.is_some());
        assert_eq!(st.tokens_out, 3400);

        let mut p = Map::new();
        p.insert("status".into(), json!("paused"));
        p.insert("paused_reason".into(), json!("quota_exceeded"));
        p.insert("resets_at".into(), json!("2026-12-10T00:00:00Z"));
        p.insert("current_step".into(), json!(1));
        let r = patch_run(&mut c, LOCAL_USER, &run.id, p).unwrap();
        assert_eq!(r.paused_reason.as_deref(), Some("quota_exceeded"));
        assert_eq!(r.resets_at.as_deref(), Some("2026-12-10T00:00:00Z"));
        assert_eq!(r.current_step, 1);

        let mut p = Map::new();
        p.insert("status".into(), json!("running"));
        let r = patch_run(&mut c, LOCAL_USER, &run.id, p).unwrap();
        assert!(r.paused_reason.is_none() && r.resets_at.is_none());

        // The app closed mid-step: on the next start the run shows as Paused (interrupted).
        let mut s = Map::new();
        s.insert("status".into(), json!("running"));
        patch_step(&mut c, LOCAL_USER, &run.id, 1, s).unwrap();
        assert_eq!(pause_interrupted_runs(&c).unwrap(), 1);
        let r = get_run(&c, LOCAL_USER, &run.id).unwrap();
        assert_eq!((r.status.as_str(), r.paused_reason.as_deref()), ("paused", Some("interrupted")));
        assert_eq!(r.steps[1].status, "todo");

        assert_eq!(list_runs(&c, LOCAL_USER, Some(&chat.id), Some("paused")).unwrap().len(), 1);
        assert!(list_runs(&c, LOCAL_USER, None, Some("done")).unwrap().is_empty());
        assert_eq!(get_run(&c, "other", &run.id).unwrap_err().code, "not_found");
        let mut bad = Map::new();
        bad.insert("status".into(), json!("exploded"));
        assert!(patch_step(&mut c, LOCAL_USER, &run.id, 0, bad).is_err());
    }

    #[test]
    fn folders_grants_settings() {
        let c = db();
        let pid = uuid::Uuid::new_v4().to_string();
        let f = register_folder(&c, &pid, Path::new("C:\\nowhere\\x"), "imported").unwrap();
        assert!(!f.exists);
        assert_eq!(folder_path(&c, &pid).unwrap_err().code, "not_found");
        assert_eq!(folder_by_path(&c, Path::new("C:\\nowhere\\x")).unwrap(), Some(pid.clone()));

        assert_eq!(get_grant(&c, &pid, "npm test").unwrap(), None);
        set_grant(&c, &pid, "npm test", Stored::Always).unwrap();
        set_grant(&c, &pid, "node x.js", Stored::Deny).unwrap();
        assert_eq!(get_grant(&c, &pid, "npm test").unwrap(), Some(Stored::Always));
        assert_eq!(list_grants(&c, &pid).unwrap().len(), 2);
        clear_grant(&c, &pid, Some("npm test")).unwrap();
        assert_eq!(get_grant(&c, &pid, "npm test").unwrap(), None);
        log_command(&c, &pid, "npm test", "allowlisted", "once").unwrap();
        assert_eq!(command_log(&c, &pid, 10).unwrap().len(), 1);
        forget_folder(&c, &pid).unwrap();
        assert!(list_grants(&c, &pid).unwrap().is_empty());

        set_setting(&c, "ollamaUrl", &json!("http://127.0.0.1:11434")).unwrap();
        assert_eq!(setting(&c, "ollamaUrl").unwrap(), Some(json!("http://127.0.0.1:11434")));
        set_setting(&c, "ollamaUrl", &Value::Null).unwrap();
        assert_eq!(setting(&c, "ollamaUrl").unwrap(), None);
    }
}
