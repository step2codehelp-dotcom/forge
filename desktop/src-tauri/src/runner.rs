//! The Run button and the approve-once run-fix loop (plan 9.4, tasks 36 and 46).
//!
//! `run_preview` shows the exact command, the folder it runs in and the policy verdict first.
//! `run_start` checks the policy again, records the user's answer (Allow once, Always allow or
//! Deny) for this project, then runs the command and streams its output. Forge can read the
//! output back with `run_status` to fix errors itself.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::State;

use crate::db;
use crate::error::{Error, Result};
use crate::paths;
use crate::policy::{self, Approval, Assessment, Kind, Outcome, Stored, Verdict};
use crate::state::AppState;

const MAX_OUTPUT: usize = 200_000;
const MAX_RUNS: usize = 8;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct RunHandle {
    pub id: String,
    pub project_id: String,
    pub command: String,
    pub cwd: PathBuf,
    pub pid: u32,
    pub started: Instant,
    pub started_at: String,
    pub output: Mutex<String>,
    pub exit_code: Mutex<Option<i32>>,
    pub done: AtomicBool,
}

impl RunHandle {
    fn push_output(&self, text: &str) {
        let mut out = self.output.lock().unwrap_or_else(|p| p.into_inner());
        out.push_str(text);
        if out.len() > MAX_OUTPUT {
            let mut cut = out.len() - MAX_OUTPUT;
            while !out.is_char_boundary(cut) {
                cut += 1;
            }
            out.drain(..cut);
        }
    }

    /// Stop the command and everything it started (npm -> node -> ...).
    pub fn kill(&self) {
        if self.done.load(Ordering::SeqCst) {
            return;
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new(system_exe("taskkill.exe"))
                .args(["/PID", &self.pid.to_string(), "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .status();
        }
        #[cfg(not(windows))]
        {
            let _ = Command::new("kill").args(["-TERM", &format!("-{}", self.pid)]).status();
        }
    }
}

#[cfg(windows)]
fn system_exe(name: &str) -> PathBuf {
    let root = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    root.join("System32").join(name)
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum RunEvent {
    #[serde(rename_all = "camelCase")]
    Start { run_id: String, command: String, cwd: String, shell: String },
    Output { stream: &'static str, text: String },
    #[serde(rename_all = "camelCase")]
    Exit { code: Option<i32>, duration_ms: u64 },
    Error { message: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunPreview {
    /// The command exactly as it will run (whitespace tidied).
    pub command: String,
    /// How Windows runs it: `cmd.exe /d /s /c "<command>"`.
    pub shell: String,
    pub display: String,
    /// The folder it runs in.
    pub cwd: String,
    /// "allowlisted", "other" or "blocked".
    pub kind: Kind,
    /// "run" (allowed with no prompt), "ask" or "refuse".
    pub verdict: &'static str,
    /// Offer "Always allow" in the prompt.
    pub allow_always: bool,
    pub reason: String,
    pub rule: Option<String>,
    /// The decision stored for this project, if any.
    pub stored: Option<Stored>,
}

pub const SHELL: &str = "cmd.exe /d /s /c";

fn scripts_for(dir: &Path) -> Vec<String> {
    std::fs::read_to_string(dir.join("package.json")).map(|t| policy::package_scripts(&t)).unwrap_or_default()
}

struct Checked {
    root: PathBuf,
    cwd: PathBuf,
    assessment: Assessment,
    stored: Option<Stored>,
}

fn check(state: &AppState, project_id: &str, command: &str, cwd: Option<&str>) -> Result<Checked> {
    let root = state.project_root(project_id)?;
    let cwd_abs = paths::resolve_or_root(&root, cwd)?;
    if !cwd_abs.is_dir() {
        return Err(Error::not_found("That folder doesn't exist in the project."));
    }
    let assessment = policy::assess(command, &root, &scripts_for(&cwd_abs));
    let stored = db::get_grant(&state.db(), project_id, &assessment.normalized)?;
    Ok(Checked { root, cwd: cwd_abs, assessment, stored })
}

fn preview_of(c: &Checked) -> RunPreview {
    let (verdict, allow_always) = match policy::verdict(&c.assessment, c.stored) {
        Verdict::Run => ("run", true),
        Verdict::Ask { allow_always } => ("ask", allow_always),
        Verdict::Refuse { .. } => ("refuse", false),
    };
    let reason = match policy::verdict(&c.assessment, c.stored) {
        Verdict::Refuse { reason } => reason,
        Verdict::Run => "You chose Always allow for this command in this project.".into(),
        _ => c.assessment.reason.clone(),
    };
    let cwd = c.cwd.to_string_lossy().into_owned();
    RunPreview {
        command: c.assessment.normalized.clone(),
        shell: SHELL.into(),
        display: format!("{SHELL} \"{}\"", c.assessment.normalized),
        cwd,
        kind: c.assessment.kind,
        verdict,
        allow_always,
        reason,
        rule: c.assessment.rule.clone(),
        stored: c.stored,
    }
}

fn kind_name(k: Kind) -> &'static str {
    match k {
        Kind::Blocked => "blocked",
        Kind::Allowlisted => "allowlisted",
        Kind::Other => "other",
    }
}

fn parse_approval(a: Option<&str>) -> Result<Option<Approval>> {
    Ok(match a {
        None | Some("") => None,
        Some("once") => Some(Approval::Once),
        Some("always") => Some(Approval::Always),
        Some("deny") => Some(Approval::Deny),
        Some(_) => return Err(Error::invalid("approval must be once, always or deny.")),
    })
}

/// Record the user's answer and say whether to run. Shared by `run_start` and `policy_decide`.
fn apply(state: &AppState, project_id: &str, c: &Checked, approval: Option<Approval>) -> Result<bool> {
    let outcome = policy::decide(&c.assessment, c.stored, approval);
    let db = state.db();
    let cmd = &c.assessment.normalized;
    let kind = kind_name(c.assessment.kind);
    match outcome {
        Outcome::Run { store, clear_deny } => {
            if clear_deny {
                db::clear_grant(&db, project_id, Some(cmd))?;
            }
            if let Some(s) = store {
                db::set_grant(&db, project_id, cmd, s)?;
            }
            let how = match approval {
                Some(Approval::Always) => "always",
                Some(Approval::Once) => "once",
                _ => "stored-always",
            };
            db::log_command(&db, project_id, cmd, kind, how)?;
            Ok(true)
        }
        Outcome::Refuse { reason, store } => {
            if let Some(s) = store {
                db::set_grant(&db, project_id, cmd, s)?;
            }
            db::log_command(&db, project_id, cmd, kind, if c.assessment.kind == Kind::Blocked { "blocked" } else { "deny" })?;
            Err(Error::blocked(reason))
        }
        Outcome::NeedsApproval { allow_always } => Err(Error::needs_approval(if approval == Some(Approval::Always) {
            "Always allow is only for allowlisted commands. This one needs approval every time."
        } else if allow_always {
            "Approve this command first: Allow once, Always allow or Deny."
        } else {
            "Approve this command first: Allow once or Deny."
        })),
    }
}

// ------------------------------------------------------------------------------- commands

/// Show the exact command, its folder and the policy verdict before running it.
#[tauri::command]
pub fn run_preview(state: State<'_, AppState>, project_id: String, command: String, cwd: Option<String>) -> Result<RunPreview> {
    let c = check(&state, &project_id, &command, cwd.as_deref())?;
    Ok(preview_of(&c))
}

/// Record a decision without running: "Deny", or "Always allow" ahead of time.
#[tauri::command]
pub fn policy_decide(
    state: State<'_, AppState>,
    project_id: String,
    command: String,
    decision: String,
    cwd: Option<String>,
) -> Result<RunPreview> {
    let c = check(&state, &project_id, &command, cwd.as_deref())?;
    let approval = parse_approval(Some(&decision))?.ok_or_else(|| Error::invalid("decision is required."))?;
    match approval {
        Approval::Once => {}
        _ => match apply(&state, &project_id, &c, Some(approval)) {
            Ok(_) => {}
            Err(e) if e.code == "blocked" && approval == Approval::Deny => {}
            Err(e) => return Err(e),
        },
    }
    let c = check(&state, &project_id, &command, cwd.as_deref())?;
    Ok(preview_of(&c))
}

#[tauri::command]
pub fn policy_list(state: State<'_, AppState>, project_id: String) -> Result<serde_json::Value> {
    state.project_root(&project_id).ok();
    let db = state.db();
    Ok(serde_json::json!({
        "grants": db::list_grants(&db, &project_id)?,
        "log": db::command_log(&db, &project_id, 50)?,
    }))
}

/// Forget stored decisions: one command, or all of them for the project.
#[tauri::command]
pub fn policy_forget(state: State<'_, AppState>, project_id: String, command: Option<String>) -> Result<usize> {
    let cmd = command.map(|c| policy::normalize(&c));
    db::clear_grant(&state.db(), &project_id, cmd.as_deref())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    pub run_id: String,
    pub preview: RunPreview,
}

/// Run a command in the project folder and stream its output to `on_event`.
/// `approval` is the user's answer from the prompt: "once", "always" or "deny"; leave it out for
/// commands set to Always allow.
#[tauri::command]
pub fn run_start(
    state: State<'_, AppState>,
    project_id: String,
    command: String,
    cwd: Option<String>,
    approval: Option<String>,
    on_event: Channel<RunEvent>,
) -> Result<Started> {
    let c = check(&state, &project_id, &command, cwd.as_deref())?;
    let approval = parse_approval(approval.as_deref())?;
    apply(&state, &project_id, &c, approval)?;
    {
        let runs = state.runs();
        if runs.values().filter(|r| !r.done.load(Ordering::SeqCst)).count() >= MAX_RUNS {
            return Err(Error::invalid("Too many commands are running. Stop one first."));
        }
    }
    let handle = spawn(&project_id, &c.assessment.normalized, &c.cwd, on_event)?;
    let _ = &c.root;
    let run_id = handle.id.clone();
    state.runs().insert(run_id.clone(), handle);
    // Fresh state for the preview after the decision was recorded.
    let after = check(&state, &project_id, &command, cwd.as_deref())?;
    Ok(Started { run_id, preview: preview_of(&after) })
}

#[tauri::command]
pub fn run_stop(state: State<'_, AppState>, run_id: String) -> Result<bool> {
    let h = state.runs().get(&run_id).cloned().ok_or_else(|| Error::not_found("No such run."))?;
    let was_running = !h.done.load(Ordering::SeqCst);
    h.kill();
    Ok(was_running)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunInfo {
    pub run_id: String,
    pub project_id: String,
    pub command: String,
    pub cwd: String,
    pub running: bool,
    pub exit_code: Option<i32>,
    pub started_at: String,
    /// The last 200 KB of output (only from `run_status`).
    pub output: Option<String>,
}

fn info(h: &RunHandle, with_output: bool) -> RunInfo {
    RunInfo {
        run_id: h.id.clone(),
        project_id: h.project_id.clone(),
        command: h.command.clone(),
        cwd: h.cwd.to_string_lossy().into_owned(),
        running: !h.done.load(Ordering::SeqCst),
        exit_code: *h.exit_code.lock().unwrap_or_else(|p| p.into_inner()),
        started_at: h.started_at.clone(),
        output: with_output.then(|| h.output.lock().unwrap_or_else(|p| p.into_inner()).clone()),
    }
}

/// Status and output of a run, so the agent can read errors and fix them.
#[tauri::command]
pub fn run_status(state: State<'_, AppState>, run_id: String) -> Result<RunInfo> {
    let h = state.runs().get(&run_id).cloned().ok_or_else(|| Error::not_found("No such run."))?;
    Ok(info(&h, true))
}

#[tauri::command]
pub fn run_list(state: State<'_, AppState>, project_id: Option<String>) -> Vec<RunInfo> {
    let mut runs: Vec<RunInfo> = state
        .runs()
        .values()
        .filter(|h| project_id.as_ref().map(|p| *p == h.project_id).unwrap_or(true))
        .map(|h| info(h, false))
        .collect();
    runs.sort_by(|a, b| b.started_at.cmp(&a.started_at));
    runs
}

/// Stop every running command (when the app closes).
pub fn stop_all(state: &AppState) {
    for h in state.runs().values() {
        h.kill();
    }
}

// --------------------------------------------------------------------------------- process

/// Turns byte chunks into text without breaking UTF-8 characters split between reads, and
/// removes terminal colour codes.
struct Decoder {
    carry: Vec<u8>,
}

impl Decoder {
    fn push(&mut self, bytes: &[u8]) -> String {
        self.carry.extend_from_slice(bytes);
        let (text, rest) = match std::str::from_utf8(&self.carry) {
            Ok(s) => (s.to_string(), Vec::new()),
            Err(e) if e.error_len().is_none() => {
                let valid = e.valid_up_to();
                (String::from_utf8_lossy(&self.carry[..valid]).into_owned(), self.carry[valid..].to_vec())
            }
            Err(_) => (String::from_utf8_lossy(&self.carry).into_owned(), Vec::new()),
        };
        self.carry = rest;
        strip_ansi(&text)
    }
}

pub fn strip_ansi(s: &str) -> String {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| regex::Regex::new(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\x1b[=>]").unwrap());
    re.replace_all(s, "").into_owned()
}

fn spawn(project_id: &str, command: &str, cwd: &Path, events: Channel<RunEvent>) -> Result<Arc<RunHandle>> {
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new(system_exe("cmd.exe"));
        // /s with the whole command in quotes: cmd runs the text between them exactly.
        c.raw_arg(format!("/d /s /c \"{command}\"")).creation_flags(CREATE_NO_WINDOW);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = {
        let mut c = Command::new("/bin/sh");
        c.arg("-c").arg(command);
        c
    };
    cmd.current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("FORCE_COLOR", "0")
        .env("NO_COLOR", "1")
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8");
    let mut child = cmd.spawn().map_err(|e| Error::new("spawn", format!("Couldn't start the command: {e}")))?;
    let handle = Arc::new(RunHandle {
        id: uuid::Uuid::new_v4().to_string(),
        project_id: project_id.to_string(),
        command: command.to_string(),
        cwd: cwd.to_path_buf(),
        pid: child.id(),
        started: Instant::now(),
        started_at: db::now(),
        output: Mutex::new(String::new()),
        exit_code: Mutex::new(None),
        done: AtomicBool::new(false),
    });
    let _ = events.send(RunEvent::Start {
        run_id: handle.id.clone(),
        command: command.to_string(),
        cwd: cwd.to_string_lossy().into_owned(),
        shell: SHELL.into(),
    });

    let mut readers = Vec::new();
    for (stream, pipe) in [
        ("stdout", child.stdout.take().map(|p| Box::new(p) as Box<dyn Read + Send>)),
        ("stderr", child.stderr.take().map(|p| Box::new(p) as Box<dyn Read + Send>)),
    ] {
        let Some(mut pipe) = pipe else { continue };
        let h = handle.clone();
        let ev = events.clone();
        readers.push(std::thread::spawn(move || {
            let mut dec = Decoder { carry: Vec::new() };
            let mut buf = [0u8; 8192];
            loop {
                match pipe.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let text = dec.push(&buf[..n]);
                        if !text.is_empty() {
                            h.push_output(&text);
                            let _ = ev.send(RunEvent::Output { stream, text });
                        }
                    }
                }
            }
        }));
    }

    let h = handle.clone();
    std::thread::spawn(move || {
        let status = child.wait();
        for r in readers {
            let _ = r.join();
        }
        let code = status.ok().and_then(|s| s.code());
        *h.exit_code.lock().unwrap_or_else(|p| p.into_inner()) = code;
        h.done.store(true, Ordering::SeqCst);
        let _ = events.send(RunEvent::Exit { code, duration_ms: h.started.elapsed().as_millis() as u64 });
    });
    Ok(handle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decoder_keeps_split_utf8_and_strips_colour() {
        let mut d = Decoder { carry: Vec::new() };
        let bytes = "héllo \u{1b}[32m✓ passed\u{1b}[0m".as_bytes();
        let (a, b) = bytes.split_at(2); // splits the 'é'
        let mut out = d.push(a);
        out.push_str(&d.push(b));
        assert_eq!(out, "héllo ✓ passed");
    }

    fn collecting_channel() -> (Channel<RunEvent>, Arc<Mutex<Vec<serde_json::Value>>>) {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let s = seen.clone();
        let ch = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(j) = body {
                s.lock().unwrap().push(serde_json::from_str(&j).unwrap());
            }
            Ok(())
        });
        (ch, seen)
    }

    fn wait_done(h: &RunHandle, secs: u64) {
        let until = Instant::now() + std::time::Duration::from_secs(secs);
        while !h.done.load(Ordering::SeqCst) {
            assert!(Instant::now() < until, "the command did not finish in {secs}s");
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
    }

    #[cfg(windows)]
    #[test]
    fn runs_through_cmd_and_streams_both_outputs() {
        let d = crate::testutil::tmpdir();
        std::fs::write(d.path().join("marker.txt"), "x").unwrap();
        let (ch, seen) = collecting_channel();
        let h = spawn("p", "echo hello && dir /b && echo oops 1>&2 && exit /b 3", d.path(), ch).unwrap();
        wait_done(&h, 20);
        std::thread::sleep(std::time::Duration::from_millis(100));
        let ev = seen.lock().unwrap().clone();
        assert_eq!(ev.first().unwrap()["type"], "start");
        assert_eq!(ev.last().unwrap()["type"], "exit");
        assert_eq!(ev.last().unwrap()["code"], 3);
        let out = |stream: &str| {
            ev.iter().filter(|e| e["type"] == "output" && e["stream"] == stream).map(|e| e["text"].as_str().unwrap().to_string()).collect::<String>()
        };
        assert!(out("stdout").contains("hello"));
        assert!(out("stdout").contains("marker.txt"), "runs in the project folder");
        assert!(out("stderr").contains("oops"));
        assert_eq!(*h.exit_code.lock().unwrap(), Some(3));
        assert!(h.output.lock().unwrap().contains("hello"));
    }

    #[cfg(windows)]
    #[test]
    fn stop_kills_the_whole_tree() {
        let d = crate::testutil::tmpdir();
        let (ch, _seen) = collecting_channel();
        let h = spawn("p", "ping -n 30 127.0.0.1", d.path(), ch).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(!h.done.load(Ordering::SeqCst));
        h.kill();
        wait_done(&h, 10);
    }

    #[test]
    fn output_buffer_keeps_the_tail() {
        let h = RunHandle {
            id: "x".into(),
            project_id: "p".into(),
            command: "c".into(),
            cwd: PathBuf::new(),
            pid: 0,
            started: Instant::now(),
            started_at: String::new(),
            output: Mutex::new(String::new()),
            exit_code: Mutex::new(None),
            done: AtomicBool::new(true),
        };
        h.push_output(&"a".repeat(MAX_OUTPUT));
        h.push_output("é-end");
        let out = h.output.lock().unwrap();
        assert!(out.len() <= MAX_OUTPUT && out.ends_with("é-end"));
    }
}
