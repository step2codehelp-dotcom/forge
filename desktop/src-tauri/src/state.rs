//! What every command shares: the local database, the current account, the projects folder,
//! running commands and open AI streams.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::Connection;

use crate::db;
use crate::error::Result;
use crate::runner::RunHandle;

pub struct AppState {
    db: Mutex<Connection>,
    /// "local" for no-account use, or the signed-in user's id (set by the frontend).
    user: Mutex<String>,
    pub projects_root: PathBuf,
    pub data_dir: PathBuf,
    pub runs: Mutex<HashMap<String, Arc<RunHandle>>>,
    pub streams: Mutex<HashMap<String, Arc<tokio::sync::Notify>>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl AppState {
    pub fn new(conn: Connection, projects_root: PathBuf, data_dir: PathBuf) -> Self {
        Self {
            db: Mutex::new(conn),
            user: Mutex::new(db::LOCAL_USER.to_string()),
            projects_root,
            data_dir,
            runs: Mutex::new(HashMap::new()),
            streams: Mutex::new(HashMap::new()),
        }
    }

    pub fn db(&self) -> MutexGuard<'_, Connection> {
        lock(&self.db)
    }

    pub fn user(&self) -> String {
        lock(&self.user).clone()
    }

    pub fn set_user(&self, user: Option<String>) {
        *lock(&self.user) = user.filter(|u| !u.trim().is_empty()).unwrap_or_else(|| db::LOCAL_USER.to_string());
    }

    /// The folder of a project registered on this computer.
    pub fn project_root(&self, project_id: &str) -> Result<PathBuf> {
        db::folder_path(&self.db(), project_id)
    }

    pub fn runs(&self) -> MutexGuard<'_, HashMap<String, Arc<RunHandle>>> {
        lock(&self.runs)
    }

    pub fn streams(&self) -> MutexGuard<'_, HashMap<String, Arc<tokio::sync::Notify>>> {
        lock(&self.streams)
    }
}
