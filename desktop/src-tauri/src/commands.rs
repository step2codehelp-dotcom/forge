//! The Tauri commands the frontend calls (through `forge/frontend/src/desktop.js`).
//! Logic lives in the other modules; these functions check arguments, find the project folder
//! and move slow work off the main thread.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

use crate::error::{Error, Result};
use crate::state::AppState;
use crate::{codemap, db, forgemd, gitops, importer, keychain, paths, tools};

/// Largest file the editor may write through Forge.
const MAX_WRITE_BYTES: usize = 5_000_000;

/// Project-relative path with `/` separators.
fn rel(root: &Path, abs: &Path) -> String {
    paths::rel_string(root, abs).unwrap_or_default()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| Error::internal(e.to_string()))?
}

// ------------------------------------------------------------------------------------- app

#[tauri::command]
pub fn app_info(app: AppHandle, state: State<'_, AppState>) -> Value {
    let pkg = app.package_info();
    json!({
        "name": pkg.name,
        "version": pkg.version.to_string(),
        "tauri": tauri::VERSION,
        "platform": std::env::consts::OS,
        "projectsRoot": state.projects_root.to_string_lossy(),
        "dataDir": state.data_dir.to_string_lossy(),
        "user": state.user(),
        "updaterConfigured": updater_configured(&app),
    })
}

/// Which account the local database is for: a signed-in user's id, or null for "local"
/// (no account). Chats, projects and runs are kept apart per account.
#[tauri::command]
pub fn account_use(state: State<'_, AppState>, user_id: Option<String>) -> String {
    state.set_user(user_id);
    state.user()
}

/// Open an http(s) link in the default browser.
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<()> {
    let ok = url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:");
    if !ok || url.len() > 4000 {
        return Err(Error::invalid("Only http, https and mailto links can be opened."));
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| Error::internal(e.to_string()))
}

// --------------------------------------------------------------------------------- updates

fn updater_configured(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(Value::as_str)
        .map(|k| !k.trim().is_empty() && !k.starts_with("REPLACE"))
        .unwrap_or(false)
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Value> {
    let current = app.package_info().version.to_string();
    if !updater_configured(&app) {
        return Ok(json!({ "configured": false, "available": false, "currentVersion": current }));
    }
    let updater = app.updater().map_err(|e| Error::new("update", e.to_string()))?;
    match updater.check().await {
        Ok(Some(u)) => Ok(json!({
            "configured": true, "available": true, "currentVersion": current,
            "version": u.version, "notes": u.body, "date": u.date.map(|d| d.to_string()),
        })),
        Ok(None) => Ok(json!({ "configured": true, "available": false, "currentVersion": current })),
        Err(e) => Err(Error::new("update", format!("Couldn't check for updates: {e}"))),
    }
}

/// Download and install the update (signature checked by the updater), then restart.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<()> {
    if !updater_configured(&app) {
        return Err(Error::new("update", "Updates are not set up in this build."));
    }
    let updater = app.updater().map_err(|e| Error::new("update", e.to_string()))?;
    let update = updater
        .check()
        .await
        .map_err(|e| Error::new("update", e.to_string()))?
        .ok_or_else(|| Error::not_found("Forge is up to date."))?;
    crate::runner::stop_all(&app.state::<AppState>());
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| Error::new("update", format!("The update failed: {e}")))?;
    app.restart();
}

// -------------------------------------------------------------------------------- projects

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectWithFolder {
    pub project: db::ProjectOut,
    pub folder: db::FolderOut,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scan: Option<importer::ImportScan>,
}

#[tauri::command]
pub fn projects_root(state: State<'_, AppState>) -> String {
    state.projects_root.to_string_lossy().into_owned()
}

/// Make `Documents\Forge Projects\<name>` for a new project (or reuse the folder this id has).
#[tauri::command]
pub fn project_create(
    state: State<'_, AppState>,
    name: String,
    id: Option<String>,
    template: Option<String>,
) -> Result<ProjectWithFolder> {
    let mut conn = state.db();
    let user = state.user();
    let project = db::upsert_project(
        &mut conn,
        &user,
        db::ProjectIn { id, name: Some(name.clone()), template, source: Some("new".into()) },
    )?;
    if let Ok(f) = db::folder(&conn, &project.id) {
        if f.exists {
            return Ok(ProjectWithFolder { project, folder: f, scan: None });
        }
    }
    let base = paths::safe_folder_name(&name);
    let mut dir = state.projects_root.join(&base);
    let mut n = 2;
    while dir.exists() && (std::fs::read_dir(&dir).map(|mut d| d.next().is_some()).unwrap_or(true) || db::folder_by_path(&conn, &dir)?.is_some()) {
        dir = state.projects_root.join(format!("{base} ({n})"));
        n += 1;
        if n > 500 {
            return Err(Error::invalid("Too many folders with this name."));
        }
    }
    std::fs::create_dir_all(&dir)?;
    let folder = db::register_folder(&conn, &project.id, &dir, "new")?;
    Ok(ProjectWithFolder { project, folder, scan: None })
}

/// Let the user pick an existing folder, scan it with the import rules and register it.
/// Returns null when the picker is cancelled. Only folders the user picks can be opened.
#[tauri::command]
pub async fn project_open_folder(app: AppHandle, state: State<'_, AppState>) -> Result<Option<ProjectWithFolder>> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().set_title("Open a project folder").pick_folder(move |p| {
        let _ = tx.send(p);
    });
    let Some(picked) = rx.await.map_err(|e| Error::internal(e.to_string()))? else { return Ok(None) };
    let path = picked.into_path().map_err(|e| Error::invalid(e.to_string()))?;
    let path = std::fs::canonicalize(&path).map(strip_verbatim)?;
    paths::check_project_root_allowed(&path, Some(&state.projects_root))?;
    let scan_path = path.clone();
    let scan = blocking(move || importer::scan(&scan_path)).await?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "Project".into());
    let mut conn = state.db();
    let user = state.user();
    let existing = db::folder_by_path(&conn, &path)?;
    let project = db::upsert_project(
        &mut conn,
        &user,
        db::ProjectIn { id: existing, name: Some(name), template: None, source: Some("imported".into()) },
    )?;
    let folder = db::register_folder(&conn, &project.id, &path, "imported")?;
    Ok(Some(ProjectWithFolder { project, folder, scan: Some(scan) }))
}

/// `\\?\C:\x` -> `C:\x` (what canonicalize returns on Windows is awkward for people and tools).
fn strip_verbatim(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        p
    }
}

#[tauri::command]
pub fn project_folders(state: State<'_, AppState>) -> Result<Vec<db::FolderOut>> {
    db::list_folders(&state.db())
}

#[tauri::command]
pub fn project_folder(state: State<'_, AppState>, project_id: String) -> Result<db::FolderOut> {
    let conn = state.db();
    db::touch_folder(&conn, &project_id)?;
    db::folder(&conn, &project_id)
}

/// Unlink a folder from Forge. The files stay where they are.
#[tauri::command]
pub fn project_forget(state: State<'_, AppState>, project_id: String) -> Result<()> {
    db::forget_folder(&state.db(), &project_id)
}

#[tauri::command]
pub async fn project_scan(state: State<'_, AppState>, project_id: String) -> Result<importer::ImportScan> {
    let root = state.project_root(&project_id)?;
    blocking(move || importer::scan(&root)).await
}

/// Show the project folder (or one file in it) in File Explorer.
#[tauri::command]
pub fn project_reveal(app: AppHandle, state: State<'_, AppState>, project_id: String, path: Option<String>) -> Result<()> {
    let root = state.project_root(&project_id)?;
    let target = paths::resolve_or_root(&root, path.as_deref())?;
    app.opener().reveal_item_in_dir(target).map_err(|e| Error::internal(e.to_string()))
}

// -------------------------------------------------------------------------------------- fs

fn refuse_git_dir(rel: &str) -> Result<()> {
    let first = rel.trim().trim_start_matches(['/', '\\', '.']).split(['/', '\\']).next().unwrap_or("");
    let first_raw = rel.trim().split(['/', '\\']).find(|p| !p.is_empty() && *p != ".").unwrap_or("");
    if first.eq_ignore_ascii_case("git") && first_raw.eq_ignore_ascii_case(".git") {
        return Err(Error::forbidden("Forge doesn't change files inside .git."));
    }
    Ok(())
}

/// Write the whole file at once: to a temporary file first, then renamed over the old one, so a
/// file is never left half-written (plan 8.3).
pub fn write_atomic(path: &Path, content: &[u8]) -> Result<()> {
    if path.is_dir() {
        return Err(Error::invalid("A folder has that name."));
    }
    let dir = path.parent().ok_or_else(|| Error::invalid("No folder."))?;
    std::fs::create_dir_all(dir)?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = dir.join(format!(".{name}.forge-{}.tmp", uuid::Uuid::new_v4().simple()));
    std::fs::write(&tmp, content)?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        Error::from(e)
    })
}

#[tauri::command]
pub async fn fs_read_text(state: State<'_, AppState>, project_id: String, path: String) -> Result<Value> {
    let root = state.project_root(&project_id)?;
    blocking(move || {
        let abs = paths::resolve(&root, &path)?;
        let meta = std::fs::metadata(&abs)?;
        if !meta.is_file() {
            return Err(Error::invalid("Not a file."));
        }
        if meta.len() as usize > MAX_WRITE_BYTES {
            return Err(Error::too_large("The file is larger than 5 MB."));
        }
        if importer::has_binary_ext(&path) || importer::looks_binary(&abs) {
            return Err(Error::invalid("This is a binary file."));
        }
        let content = String::from_utf8_lossy(&std::fs::read(&abs)?).into_owned();
        Ok(json!({ "path": rel(&root, &abs), "content": content, "size": meta.len() }))
    })
    .await
}

#[tauri::command]
pub async fn fs_write_text(state: State<'_, AppState>, project_id: String, path: String, content: String) -> Result<Value> {
    let root = state.project_root(&project_id)?;
    blocking(move || {
        refuse_git_dir(&path)?;
        if content.len() > MAX_WRITE_BYTES {
            return Err(Error::too_large("The file is larger than 5 MB."));
        }
        let abs = paths::resolve(&root, &path)?;
        write_atomic(&abs, content.as_bytes())?;
        Ok(json!({ "path": rel(&root, &abs), "size": content.len() }))
    })
    .await
}

/// Write the files a step produced and move deleted ones to the Recycle Bin, in one call.
/// Every path is checked before anything is written.
#[tauri::command]
pub async fn fs_write_files(
    state: State<'_, AppState>,
    project_id: String,
    files: Map<String, Value>,
    deleted: Option<Vec<String>>,
) -> Result<Value> {
    let root = state.project_root(&project_id)?;
    blocking(move || {
        let mut plan = Vec::new();
        for (p, c) in &files {
            refuse_git_dir(p)?;
            let content = c.as_str().ok_or_else(|| Error::invalid("File contents must be text."))?;
            if content.len() > MAX_WRITE_BYTES {
                return Err(Error::too_large(format!("{p} is larger than 5 MB.")));
            }
            plan.push((paths::resolve(&root, p)?, content));
        }
        let mut gone = Vec::new();
        for p in deleted.unwrap_or_default() {
            refuse_git_dir(&p)?;
            gone.push(paths::resolve(&root, &p)?);
        }
        let mut written = Vec::new();
        for (abs, content) in plan {
            write_atomic(&abs, content.as_bytes())?;
            written.push(rel(&root, &abs));
        }
        let mut removed = Vec::new();
        for abs in gone {
            if abs.exists() {
                gitops::recycle(&abs)?;
                removed.push(rel(&root, &abs));
            }
        }
        Ok(json!({ "written": written, "removed": removed }))
    })
    .await
}

/// Move a file or folder to the Recycle Bin (never a permanent delete).
#[tauri::command]
pub async fn fs_delete(state: State<'_, AppState>, project_id: String, path: String) -> Result<bool> {
    let root = state.project_root(&project_id)?;
    blocking(move || {
        refuse_git_dir(&path)?;
        let abs = paths::resolve(&root, &path)?;
        if !abs.exists() {
            return Ok(false);
        }
        gitops::recycle(&abs)?;
        Ok(true)
    })
    .await
}

#[tauri::command]
pub async fn fs_rename(state: State<'_, AppState>, project_id: String, from: String, to: String) -> Result<Value> {
    let root = state.project_root(&project_id)?;
    blocking(move || {
        refuse_git_dir(&from)?;
        refuse_git_dir(&to)?;
        let a = paths::resolve(&root, &from)?;
        let b = paths::resolve(&root, &to)?;
        if !a.exists() {
            return Err(Error::not_found(format!("{from} doesn't exist.")));
        }
        if b.exists() {
            return Err(Error::invalid(format!("{to} already exists.")));
        }
        if let Some(parent) = b.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::rename(&a, &b)?;
        Ok(json!({ "from": rel(&root, &a), "to": rel(&root, &b) }))
    })
    .await
}

/// Every importable text file in the folder (import rules, at most 500 files and 5 MB), for
/// loading a desktop project into the editor or saving it as a version.
#[tauri::command]
pub async fn fs_snapshot(state: State<'_, AppState>, project_id: String) -> Result<Value> {
    let root = state.project_root(&project_id)?;
    blocking(move || {
        let (entries, skipped) = importer::walk_files(&root);
        let mut files = Map::new();
        let mut total = 0usize;
        let mut truncated = false;
        for e in entries {
            if files.len() >= db::MAX_PROJECT_FILES || total + e.size as usize > db::MAX_PROJECT_BYTES || e.size as usize > db::MAX_FILE_BYTES {
                truncated = true;
                continue;
            }
            if let Ok(bytes) = std::fs::read(importer::abs(&root, &e.path)) {
                total += bytes.len();
                files.insert(e.path, Value::String(String::from_utf8_lossy(&bytes).into_owned()));
            }
        }
        Ok(json!({ "files": files, "skipped": skipped, "truncated": truncated, "totalBytes": total }))
    })
    .await
}

// ----------------------------------------------------------------------------- agent tools

#[tauri::command]
pub async fn tool_search(
    state: State<'_, AppState>,
    project_id: String,
    query: String,
    options: Option<tools::SearchOptions>,
) -> Result<tools::SearchOut> {
    let root = state.project_root(&project_id)?;
    blocking(move || tools::search(&root, &query, &options.unwrap_or_default())).await
}

#[tauri::command]
pub async fn tool_read_file(
    state: State<'_, AppState>,
    project_id: String,
    path: String,
    start_line: Option<usize>,
    end_line: Option<usize>,
) -> Result<tools::ReadOut> {
    let root = state.project_root(&project_id)?;
    blocking(move || tools::read_file(&root, &path, start_line, end_line)).await
}

#[tauri::command]
pub async fn tool_list_files(
    state: State<'_, AppState>,
    project_id: String,
    folder: Option<String>,
    recursive: Option<bool>,
) -> Result<tools::ListOut> {
    let root = state.project_root(&project_id)?;
    blocking(move || tools::list_files(&root, folder.as_deref(), recursive.unwrap_or(false))).await
}

#[tauri::command]
pub async fn codemap_build(state: State<'_, AppState>, project_id: String, max_chars: Option<usize>) -> Result<codemap::CodeMap> {
    let root = state.project_root(&project_id)?;
    blocking(move || Ok(codemap::build(&root, max_chars.unwrap_or(codemap::DEFAULT_MAX_CHARS)))).await
}

#[tauri::command]
pub async fn forgemd_context(state: State<'_, AppState>, project_id: String) -> Result<forgemd::ForgeMdContext> {
    let root = state.project_root(&project_id)?;
    let name = db::get_project(&state.db(), &state.user(), &project_id)
        .map(|p| p.name)
        .unwrap_or_else(|_| root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    blocking(move || Ok(forgemd::collect(&root, &name))).await
}

// ------------------------------------------------------------------------------------- git

#[tauri::command]
pub async fn git_ensure(state: State<'_, AppState>, project_id: String) -> Result<gitops::RepoInfo> {
    let root = state.project_root(&project_id)?;
    blocking(move || gitops::ensure_repo(&root)).await
}

/// Commit `forge: before step N` before an AI change.
#[tauri::command]
pub async fn git_checkpoint(state: State<'_, AppState>, project_id: String, step: u32, note: Option<String>) -> Result<gitops::Checkpoint> {
    let root = state.project_root(&project_id)?;
    blocking(move || gitops::checkpoint(&root, step, note.as_deref())).await
}

/// One-click undo: back to the last checkpoint (or to `to`). Removed files go to the Recycle Bin.
#[tauri::command]
pub async fn git_undo(state: State<'_, AppState>, project_id: String, to: Option<String>) -> Result<gitops::UndoResult> {
    let root = state.project_root(&project_id)?;
    blocking(move || gitops::undo(&root, to.as_deref(), &gitops::recycle)).await
}

#[tauri::command]
pub async fn git_history(state: State<'_, AppState>, project_id: String, limit: Option<usize>) -> Result<Vec<gitops::CommitInfo>> {
    let root = state.project_root(&project_id)?;
    blocking(move || gitops::history(&root, limit.unwrap_or(50))).await
}

#[tauri::command]
pub async fn git_changes(state: State<'_, AppState>, project_id: String, since: Option<String>) -> Result<Vec<gitops::Change>> {
    let root = state.project_root(&project_id)?;
    blocking(move || gitops::changes(&root, since.as_deref())).await
}

#[tauri::command]
pub async fn git_status(state: State<'_, AppState>, project_id: String) -> Result<Value> {
    let root = state.project_root(&project_id)?;
    blocking(move || gitops::status(&root)).await
}

// --------------------------------------------------------------------- local database (api)

#[tauri::command]
pub fn db_list_chats(state: State<'_, AppState>) -> Result<Vec<db::ChatOut>> {
    db::list_chats(&state.db(), &state.user())
}
#[tauri::command]
pub fn db_upsert_chat(state: State<'_, AppState>, chat: db::ChatIn) -> Result<db::ChatOut> {
    db::upsert_chat(&mut state.db(), &state.user(), chat)
}
#[tauri::command]
pub fn db_patch_chat(state: State<'_, AppState>, chat_id: String, patch: db::ChatPatch) -> Result<db::ChatOut> {
    db::patch_chat(&mut state.db(), &state.user(), &chat_id, patch)
}
#[tauri::command]
pub fn db_delete_chat(state: State<'_, AppState>, chat_id: String) -> Result<()> {
    db::delete_chat(&mut state.db(), &state.user(), &chat_id)
}
#[tauri::command]
pub fn db_list_messages(state: State<'_, AppState>, chat_id: String) -> Result<Vec<db::MessageOut>> {
    db::list_messages(&state.db(), &state.user(), &chat_id)
}
#[tauri::command]
pub fn db_save_message(state: State<'_, AppState>, chat_id: String, message: db::MessageIn) -> Result<db::MessageOut> {
    db::save_message(&mut state.db(), &state.user(), &chat_id, message)
}
#[tauri::command]
pub fn db_list_projects(state: State<'_, AppState>) -> Result<Vec<db::ProjectOut>> {
    db::list_projects(&state.db(), &state.user())
}
#[tauri::command]
pub fn db_get_project(state: State<'_, AppState>, project_id: String) -> Result<db::ProjectOut> {
    db::get_project(&state.db(), &state.user(), &project_id)
}
#[tauri::command]
pub fn db_upsert_project(state: State<'_, AppState>, project: db::ProjectIn) -> Result<db::ProjectOut> {
    db::upsert_project(&mut state.db(), &state.user(), project)
}
#[tauri::command]
pub fn db_patch_project(state: State<'_, AppState>, project_id: String, patch: db::ProjectPatch) -> Result<db::ProjectOut> {
    db::patch_project(&mut state.db(), &state.user(), &project_id, patch)
}
#[tauri::command]
pub fn db_delete_project(state: State<'_, AppState>, project_id: String) -> Result<()> {
    db::delete_project(&mut state.db(), &state.user(), &project_id)
}
#[tauri::command]
pub fn db_get_files(state: State<'_, AppState>, project_id: String, version: Option<i64>) -> Result<db::FilesOut> {
    db::get_files(&state.db(), &state.user(), &project_id, version)
}
#[tauri::command]
pub fn db_save_version(state: State<'_, AppState>, project_id: String, body: db::VersionIn) -> Result<db::SaveVersionOut> {
    db::save_version(&mut state.db(), &state.user(), &project_id, body)
}
#[tauri::command]
pub fn db_list_versions(state: State<'_, AppState>, project_id: String) -> Result<Vec<db::VersionOut>> {
    db::list_versions(&state.db(), &state.user(), &project_id)
}
#[tauri::command]
pub fn db_restore(state: State<'_, AppState>, project_id: String, version_no: i64) -> Result<db::SaveVersionOut> {
    db::restore(&mut state.db(), &state.user(), &project_id, version_no)
}
#[tauri::command]
pub fn db_create_run(state: State<'_, AppState>, run: db::RunIn) -> Result<db::RunOut> {
    db::create_run(&mut state.db(), &state.user(), run)
}
#[tauri::command]
pub fn db_list_runs(state: State<'_, AppState>, chat_id: Option<String>, status: Option<String>) -> Result<Vec<db::RunOut>> {
    db::list_runs(&state.db(), &state.user(), chat_id.as_deref(), status.as_deref())
}
#[tauri::command]
pub fn db_get_run(state: State<'_, AppState>, run_id: String) -> Result<db::RunOut> {
    db::get_run(&state.db(), &state.user(), &run_id)
}
#[tauri::command]
pub fn db_patch_run(state: State<'_, AppState>, run_id: String, patch: Map<String, Value>) -> Result<db::RunOut> {
    db::patch_run(&mut state.db(), &state.user(), &run_id, patch)
}
#[tauri::command]
pub fn db_patch_step(state: State<'_, AppState>, run_id: String, idx: i64, patch: Map<String, Value>) -> Result<db::StepOut> {
    db::patch_step(&mut state.db(), &state.user(), &run_id, idx, patch)
}
#[tauri::command]
pub fn db_add_usage(
    state: State<'_, AppState>,
    mode: String,
    provider: String,
    model: String,
    tokens_in: i64,
    tokens_out: i64,
) -> Result<()> {
    db::add_usage(&state.db(), &state.user(), &mode, &provider, &model, tokens_in, tokens_out)
}

// --------------------------------------------------------------------- settings and secrets

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>, key: String) -> Result<Option<Value>> {
    db::setting(&state.db(), &key)
}
#[tauri::command]
pub fn settings_set(state: State<'_, AppState>, key: String, value: Value) -> Result<()> {
    db::set_setting(&state.db(), &key, &value)
}
#[tauri::command]
pub fn settings_all(state: State<'_, AppState>) -> Result<Map<String, Value>> {
    db::all_settings(&state.db())
}

/// Save a secret in Windows Credential Manager. Returns its last 4 characters.
#[tauri::command]
pub async fn secret_set(state: State<'_, AppState>, name: String, value: String) -> Result<Value> {
    let n = name.clone();
    let last4 = blocking(move || keychain::set(&n, &value)).await?;
    db::note_secret(&state.db(), &name, &last4)?;
    Ok(json!({ "name": name, "last4": last4 }))
}

/// Read a `session:` secret (for example the login refresh token). Provider keys can't be read.
#[tauri::command]
pub async fn secret_get(name: String) -> Result<Option<String>> {
    blocking(move || keychain::get_for_webview(&name)).await
}

#[tauri::command]
pub async fn secret_delete(state: State<'_, AppState>, name: String) -> Result<bool> {
    let n = name.clone();
    let existed = blocking(move || keychain::delete(&n)).await?;
    db::forget_secret(&state.db(), &name)?;
    Ok(existed)
}

/// Saved secret names with their last 4 characters (never the values).
#[tauri::command]
pub fn secret_list(state: State<'_, AppState>) -> Result<Vec<Value>> {
    Ok(db::secret_names(&state.db())?
        .into_iter()
        .map(|(name, last4, updated)| json!({ "name": name, "last4": last4, "updatedAt": updated }))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::tmpdir;

    #[test]
    fn git_folder_is_off_limits() {
        for p in [".git/config", ".GIT/hooks/pre-commit", "./.git/x", "\\.git\\x"] {
            assert!(refuse_git_dir(p).is_err(), "{p}");
        }
        for p in [".gitignore", "src/.git-keep", "git/x", ".github/workflows/ci.yml"] {
            assert!(refuse_git_dir(p).is_ok(), "{p}");
        }
    }

    #[test]
    fn atomic_write_replaces_whole_file() {
        let d = tmpdir();
        let p = d.path().join("a").join("b.txt");
        write_atomic(&p, b"one").unwrap();
        write_atomic(&p, b"two").unwrap();
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "two");
        let leftovers: Vec<_> = std::fs::read_dir(p.parent().unwrap()).unwrap().flatten().collect();
        assert_eq!(leftovers.len(), 1, "no temporary files left behind");
        std::fs::create_dir_all(d.path().join("dir")).unwrap();
        assert!(write_atomic(&d.path().join("dir"), b"x").is_err());
    }

    #[test]
    fn verbatim_prefix_is_removed() {
        assert_eq!(strip_verbatim(PathBuf::from(r"\\?\C:\Users\x")), PathBuf::from(r"C:\Users\x"));
        assert_eq!(strip_verbatim(PathBuf::from(r"\\?\UNC\server\share")), PathBuf::from(r"\\server\share"));
        assert_eq!(strip_verbatim(PathBuf::from(r"C:\x")), PathBuf::from(r"C:\x"));
    }
}
