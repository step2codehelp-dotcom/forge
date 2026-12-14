//! Forge for Windows: the Tauri shell around the shared web frontend, plus the local
//! powers the web app can't have (project folders, running commands, local AI, git undo,
//! Windows Credential Manager, an offline SQLite copy of the backend's data).

pub mod ai_local;
pub mod codemap;
pub mod commands;
pub mod db;
pub mod error;
pub mod forgemd;
pub mod gitops;
pub mod importer;
pub mod keychain;
pub mod paths;
pub mod policy;
pub mod probe;
pub mod runner;
pub mod state;
pub mod tools;
#[cfg(test)]
mod testutil;

use tauri::Manager;

use crate::state::AppState;

/// Registers the commands and keeps their names in [`COMMANDS`], so a test can check that
/// `forge/frontend/src/desktop.js` lists every one.
macro_rules! forge_commands {
    ($($module:ident :: $name:ident),* $(,)?) => {
        /// Every command the frontend can call, by name.
        pub const COMMANDS: &[&str] = &[$(stringify!($name)),*];
        fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
            tauri::generate_handler![$($module::$name),*]
        }
    };
}

forge_commands![
    // app
    commands::app_info,
    commands::account_use,
    commands::open_external,
    commands::update_check,
    commands::update_install,
    // projects (task 35, 41)
    commands::projects_root,
    commands::project_create,
    commands::project_open_folder,
    commands::project_folders,
    commands::project_folder,
    commands::project_forget,
    commands::project_scan,
    commands::project_reveal,
    // files
    commands::fs_read_text,
    commands::fs_write_text,
    commands::fs_write_files,
    commands::fs_delete,
    commands::fs_rename,
    commands::fs_snapshot,
    // agent tools, code map, FORGE.md (tasks 42-44)
    commands::tool_search,
    commands::tool_read_file,
    commands::tool_list_files,
    commands::codemap_build,
    commands::forgemd_context,
    // git checkpoints and undo (task 45)
    commands::git_ensure,
    commands::git_checkpoint,
    commands::git_undo,
    commands::git_history,
    commands::git_changes,
    commands::git_status,
    // running commands and the command policy (tasks 36, 46)
    runner::run_preview,
    runner::run_start,
    runner::run_stop,
    runner::run_status,
    runner::run_list,
    runner::policy_decide,
    runner::policy_list,
    runner::policy_forget,
    // local AI (task 37)
    ai_local::local_ai_status,
    ai_local::local_ai_chat,
    probe::app_probe,
    ai_local::local_ai_cancel,
    // keys (task 38)
    commands::secret_set,
    commands::secret_get,
    commands::secret_delete,
    commands::secret_list,
    // local database (task 39)
    commands::db_list_chats,
    commands::db_upsert_chat,
    commands::db_patch_chat,
    commands::db_delete_chat,
    commands::db_list_messages,
    commands::db_save_message,
    commands::db_list_projects,
    commands::db_get_project,
    commands::db_upsert_project,
    commands::db_patch_project,
    commands::db_delete_project,
    commands::db_get_files,
    commands::db_save_version,
    commands::db_list_versions,
    commands::db_restore,
    commands::db_create_run,
    commands::db_list_runs,
    commands::db_get_run,
    commands::db_patch_run,
    commands::db_patch_step,
    commands::db_add_usage,
    commands::settings_get,
    commands::settings_set,
    commands::settings_all,
];

/// Pages that belong to Forge: the bundled frontend (`http://tauri.localhost` on Windows,
/// `tauri://localhost` elsewhere) or, in `tauri dev` only, the dev server. Only these may be
/// shown in the window, because every page in it can call Forge's commands.
pub fn is_app_url(url: &tauri::Url, dev_url: Option<&tauri::Url>) -> bool {
    let host = url.host_str().unwrap_or("");
    let bundled = (url.scheme() == "http" && host == "tauri.localhost") || (url.scheme() == "tauri" && host == "localhost");
    bundled || dev_url.map(|d| d.origin() == url.origin() && d.scheme() == url.scheme()).unwrap_or(false)
}

fn dev_url(app: &tauri::AppHandle) -> Option<tauri::Url> {
    if tauri::is_dev() {
        app.config().build.dev_url.clone()
    } else {
        None
    }
}

/// Links to other sites open in the default browser instead.
fn open_outside(app: &tauri::AppHandle, url: &tauri::Url) {
    use tauri_plugin_opener::OpenerExt;
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

/// The main window, from `tauri.conf.json` (where it has `"create": false`), with a guard that
/// keeps other sites out of it.
fn create_main_window(app: &tauri::App) -> tauri::Result<()> {
    let conf = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
        .ok_or_else(|| tauri::Error::WindowNotFound)?;
    let nav = app.handle().clone();
    let popup = app.handle().clone();
    tauri::WebviewWindowBuilder::from_config(app.handle(), &conf)?
        .on_navigation(move |url| {
            let ok = is_app_url(url, dev_url(&nav).as_ref());
            if std::env::var_os("FORGE_DEBUG_NAV").is_some() {
                eprintln!("[forge] navigation to {url}: {}", if ok { "allowed" } else { "blocked" });
            }
            if !ok {
                open_outside(&nav, url);
            }
            ok
        })
        .on_new_window(move |url, _features| {
            if is_app_url(&url, dev_url(&popup).as_ref()) {
                // Forge's own pages (for example the preview's "Open in new tab"), with no IPC.
                tauri::webview::NewWindowResponse::Allow
            } else {
                open_outside(&popup, &url);
                tauri::webview::NewWindowResponse::Deny
            }
        })
        .build()?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join("forge.db"))?;
            // Runs that were mid-way when Forge last closed are shown as paused, not running.
            db::pause_interrupted_runs(&conn)?;
            let projects_root = paths::default_projects_root()?;
            std::fs::create_dir_all(&projects_root)?;
            app.manage(AppState::new(conn, projects_root, data_dir));
            create_main_window(app)?;
            Ok(())
        })
        .invoke_handler(handler())
        .build(tauri::generate_context!())
        .expect("Forge could not start")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app.try_state::<AppState>() {
                    runner::stop_all(&state);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{is_app_url, COMMANDS};

    #[test]
    fn only_forge_pages_may_load_in_the_window() {
        let u = |s: &str| tauri::Url::parse(s).unwrap();
        let dev = u("http://localhost:5173");
        assert!(is_app_url(&u("http://tauri.localhost/app/index.html"), None));
        assert!(is_app_url(&u("tauri://localhost/app/"), None));
        assert!(is_app_url(&u("http://localhost:5173/app/"), Some(&dev)));
        assert!(!is_app_url(&u("http://localhost:5173/app/"), None), "the dev server only counts in tauri dev");
        for bad in [
            "https://tauri.localhost/",
            "http://tauri.localhost.evil.com/",
            "http://evil.com/?http://tauri.localhost",
            "http://localhost:5174/",
            "https://localhost:5173/",
            "http://127.0.0.1:5173/",
            "file:///C:/Windows/win.ini",
            "about:blank",
            "data:text/html,hi",
        ] {
            assert!(!is_app_url(&u(bad), Some(&dev)), "{bad}");
        }
    }

    /// `forge/frontend/src/desktop.js` must list every command (and nothing that isn't one).
    #[test]
    fn desktop_js_lists_every_command() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../frontend/src/desktop.js");
        let js = std::fs::read_to_string(&path).expect("forge/frontend/src/desktop.js is missing");
        let start = js.find("export const COMMANDS").expect("desktop.js has no COMMANDS list");
        let end = start + js[start..].find("];").expect("COMMANDS list is not closed");
        let listed: Vec<&str> = js[start..end]
            .split(['\'', '"'])
            .skip(1)
            .step_by(2)
            .collect();
        for c in COMMANDS {
            assert!(listed.contains(c), "desktop.js COMMANDS is missing `{c}`");
            assert!(js.matches(&format!("'{c}'")).count() >= 2, "desktop.js never calls `{c}`");
        }
        for c in &listed {
            assert!(COMMANDS.contains(c), "desktop.js lists `{c}`, which isn't a command");
        }
        let mut sorted = COMMANDS.to_vec();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted.len(), COMMANDS.len(), "a command is registered twice");
    }
}
