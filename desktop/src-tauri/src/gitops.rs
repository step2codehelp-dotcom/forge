//! Built-in Git safety (plan sections 9.4 and 10, task 45). No Git install needed (libgit2).
//!
//! * `ensure_repo` runs `git init` when the folder has no history (with a safe `.gitignore`).
//! * `checkpoint` commits everything as `forge: before step N` before every AI change.
//! * `undo` brings the files back to the last checkpoint that differs from now. It first saves
//!   the current state as a snapshot commit (so the undo itself can be undone), restores
//!   changed and deleted files, and moves files the AI created to the Recycle Bin. Nothing is
//!   lost and history is never rewritten.
//!
//! A project folder inside a bigger repository (a monorepo subfolder) uses that repository, and
//! every commit and undo is limited to the project's subfolder.

use std::path::{Path, PathBuf};

use git2::{
    build::CheckoutBuilder, Delta, DiffOptions, IndexAddOption, Oid, Repository,
    RepositoryInitOptions, Signature, Sort, Tree,
};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::paths;

pub const CHECKPOINT_PREFIX: &str = "forge: before step ";
pub const SNAPSHOT_PREFIX: &str = "forge: snapshot before undo";
pub const UNDO_PREFIX: &str = "forge: undo to ";
const RESTORED_TO: &str = "Restored-to: ";

fn restored_to_of(c: &git2::Commit<'_>) -> Option<Oid> {
    let msg = c.message().ok()?;
    msg.lines().find_map(|l| l.strip_prefix(RESTORED_TO)).and_then(|id| Oid::from_str(id.trim()).ok())
}

const DEFAULT_GITIGNORE: &str = "# Added by Forge when it started Git history for this folder.
node_modules/
.venv/
venv/
__pycache__/
*.pyc
dist/
build/
.env
.env.*
!.env.example
*.log
.DS_Store
Thumbs.db
";

/// How a file is removed during undo. Production moves it to the Recycle Bin; tests delete it.
pub type Remover<'a> = &'a dyn Fn(&Path) -> Result<()>;

pub fn recycle(path: &Path) -> Result<()> {
    trash::delete(path).map_err(|e| Error::new("io", format!("Couldn't move {} to the Recycle Bin: {e}", path.display())))
}

struct Repo {
    repo: Repository,
    workdir: PathBuf,
    /// The project folder inside the repository: "" or "sub/dir/" (with `/`).
    prefix: String,
}

impl Repo {
    fn in_scope(&self, rel: &Path) -> bool {
        self.prefix.is_empty() || rel.to_string_lossy().replace('\\', "/").starts_with(&self.prefix)
    }
    fn in_scope_str(&self, rel: &str) -> bool {
        self.prefix.is_empty() || rel.starts_with(&self.prefix)
    }
    /// The id of the project's part of a tree (the whole tree when the repo is the project).
    fn scoped_id(&self, tree: &Tree<'_>) -> Option<Oid> {
        if self.prefix.is_empty() {
            return Some(tree.id());
        }
        tree.get_path(Path::new(self.prefix.trim_end_matches('/'))).ok().map(|e| e.id())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    /// True when Forge just ran `git init`.
    pub created: bool,
    pub workdir: String,
    /// The project's folder inside the repository ("" when the repo is the project).
    pub prefix: String,
    pub branch: Option<String>,
    pub head: Option<String>,
}

fn open(root: &Path, init: bool) -> Result<(Repo, bool)> {
    let mut created = false;
    let found = Repository::discover(root).ok().filter(|r| {
        let Some(wd) = r.workdir() else { return false };
        let (Ok(wd), Ok(rc)) = (std::fs::canonicalize(wd), std::fs::canonicalize(root)) else { return false };
        // Use a parent repository only when it is a real project folder, not the home folder.
        wd == rc || paths::check_project_root_allowed(&wd, None).is_ok()
    });
    let repo = match found {
        Some(r) => r,
        None if init => {
            let mut opts = RepositoryInitOptions::new();
            opts.initial_head("main");
            let r = Repository::init_opts(root, &opts)?;
            // Keep files byte for byte: without this, Git for Windows' system-wide
            // core.autocrlf=true turns LF into CRLF when Undo writes files back.
            {
                let mut cfg = r.config()?;
                cfg.set_bool("core.autocrlf", false)?;
                cfg.set_str("core.eol", "native")?;
            }
            let gi = root.join(".gitignore");
            if !gi.exists() {
                std::fs::write(&gi, DEFAULT_GITIGNORE)?;
            }
            created = true;
            r
        }
        None => return Err(Error::not_found("This project has no Git history yet.")),
    };
    let workdir = repo.workdir().ok_or_else(|| Error::invalid("Bare repositories aren't supported."))?.to_path_buf();
    let wd_c = std::fs::canonicalize(&workdir)?;
    let root_c = std::fs::canonicalize(root)?;
    let prefix = match root_c.strip_prefix(&wd_c) {
        Ok(rel) if rel.as_os_str().is_empty() => String::new(),
        Ok(rel) => format!("{}/", rel.to_string_lossy().replace('\\', "/")),
        Err(_) => return Err(Error::forbidden("The Git repository doesn't contain this project.")),
    };
    Ok((Repo { repo, workdir, prefix }, created))
}

fn signature(repo: &Repository) -> Result<Signature<'static>> {
    Ok(repo.signature().or_else(|_| Signature::now("Forge", "forge@localhost"))?)
}

fn summary_of(c: &git2::Commit<'_>) -> String {
    c.summary().ok().flatten().unwrap_or("").to_string()
}

fn head_commit(repo: &Repository) -> Option<git2::Commit<'_>> {
    repo.head().ok().and_then(|h| h.peel_to_commit().ok())
}

/// Stage every change inside the project (respecting .gitignore) and return the tree id.
fn stage_all(r: &Repo) -> Result<Oid> {
    let mut index = r.repo.index()?;
    let mut cb = |path: &Path, _spec: &[u8]| -> i32 { if r.in_scope(path) { 0 } else { 1 } };
    index.add_all(["*"].iter(), IndexAddOption::DEFAULT, Some(&mut cb))?;
    let mut cb2 = |path: &Path, _spec: &[u8]| -> i32 { if r.in_scope(path) { 0 } else { 1 } };
    index.update_all(["*"].iter(), Some(&mut cb2))?;
    index.write()?;
    Ok(index.write_tree()?)
}

fn commit_tree(r: &Repo, tree_id: Oid, message: &str) -> Result<Oid> {
    let tree = r.repo.find_tree(tree_id)?;
    let sig = signature(&r.repo)?;
    let parent = head_commit(&r.repo);
    let parents: Vec<&git2::Commit<'_>> = parent.iter().collect();
    Ok(r.repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parents)?)
}

pub fn ensure_repo(root: &Path) -> Result<RepoInfo> {
    let (r, created) = open(root, true)?;
    info(&r, created)
}

fn info(r: &Repo, created: bool) -> Result<RepoInfo> {
    let head = r.repo.head().ok();
    Ok(RepoInfo {
        created,
        workdir: r.workdir.to_string_lossy().into_owned(),
        prefix: r.prefix.clone(),
        branch: head.as_ref().and_then(|h| h.shorthand().ok().map(str::to_string)),
        head: head.and_then(|h| h.target()).map(|o| o.to_string()),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkpoint {
    pub commit: String,
    pub message: String,
    pub step: u32,
    /// How many files changed since the previous commit (0 is fine: the checkpoint still marks
    /// where step N started).
    pub files_changed: usize,
}

/// Commit everything as `forge: before step N`. Runs `git init` first if needed.
pub fn checkpoint(root: &Path, step: u32, note: Option<&str>) -> Result<Checkpoint> {
    let (r, _) = open(root, true)?;
    let tree_id = stage_all(&r)?;
    let files_changed = match head_commit(&r.repo) {
        Some(h) => {
            let old = h.tree()?;
            let new = r.repo.find_tree(tree_id)?;
            r.repo.diff_tree_to_tree(Some(&old), Some(&new), None)?.deltas().count()
        }
        None => r.repo.find_tree(tree_id)?.len(),
    };
    let mut message = format!("{CHECKPOINT_PREFIX}{step}");
    if let Some(n) = note.map(str::trim).filter(|n| !n.is_empty()) {
        message.push_str("\n\n");
        message.push_str(&n.chars().take(2000).collect::<String>());
    }
    let oid = commit_tree(&r, tree_id, &message)?;
    Ok(Checkpoint { commit: oid.to_string(), message, step, files_changed })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoResult {
    /// The checkpoint the files now match.
    pub restored_to: String,
    pub restored_to_message: String,
    /// Files written back (changed or deleted since the checkpoint), relative to the project.
    pub restored: Vec<String>,
    /// Files created since the checkpoint, now in the Recycle Bin.
    pub removed: Vec<String>,
    /// The commit that saved the state before the undo (to undo the undo), if there were changes.
    pub snapshot: Option<String>,
    /// The commit recording the undo.
    pub commit: Option<String>,
}

/// Restore the project's files to a checkpoint. `to` = a commit id; None = the most recent
/// `forge: before step N` checkpoint whose files differ from now (so clicking Undo again keeps
/// going back).
pub fn undo(root: &Path, to: Option<&str>, remove: Remover<'_>) -> Result<UndoResult> {
    let (r, _) = open(root, false).map_err(|_| Error::not_found("Nothing to undo: this project has no Git history yet."))?;
    let head = head_commit(&r.repo).ok_or_else(|| Error::not_found("Nothing to undo yet."))?;

    // 1. Save the current state first (only if something changed).
    let current_tree_id = stage_all(&r)?;
    let snapshot = if current_tree_id != head.tree_id() {
        Some(commit_tree(&r, current_tree_id, SNAPSHOT_PREFIX)?)
    } else {
        None
    };
    let current = r.repo.find_tree(current_tree_id)?;
    let current_scoped = r.scoped_id(&current);

    // 2. Pick the target.
    let target = match to {
        Some(id) => {
            let oid = Oid::from_str(id.trim()).map_err(|_| Error::invalid("Not a commit id."))?;
            let c = r.repo.find_commit(oid).map_err(|_| Error::not_found("That checkpoint no longer exists."))?;
            let tip = head_commit(&r.repo).map(|c| c.id()).unwrap_or(head.id());
            if c.id() != tip && !r.repo.graph_descendant_of(tip, c.id())? {
                return Err(Error::invalid("That commit isn't in this project's history."));
            }
            c
        }
        None => {
            let mut walk = r.repo.revwalk()?;
            walk.push_head()?;
            walk.simplify_first_parent()?;
            walk.set_sorting(Sort::TOPOLOGICAL)?;
            // After an undo, keep going back: skip everything down to (and including) the
            // checkpoint the most recent undo restored, so Undo never jumps forward again.
            let mut found = None;
            let mut floor: Option<Oid> = None;
            let mut floor_used = false;
            for oid in walk.take(1000) {
                let c = r.repo.find_commit(oid?)?;
                let summary = summary_of(&c);
                if let Some(f) = floor {
                    if c.id() == f {
                        floor = None;
                    }
                    continue;
                }
                if !floor_used && summary.starts_with(UNDO_PREFIX) {
                    floor_used = true;
                    floor = restored_to_of(&c);
                    continue;
                }
                if summary.starts_with(CHECKPOINT_PREFIX) && r.scoped_id(&c.tree()?) != current_scoped {
                    found = Some(c);
                    break;
                }
            }
            found.ok_or_else(|| Error::not_found("Nothing to undo: no earlier Forge checkpoint has different files."))?
        }
    };
    let target_tree = target.tree()?;
    let target_summary = summary_of(&target);

    // 3. What differs between the target and now, inside the project.
    // Filtered by folder below rather than with a pathspec, which would treat [ ] * as patterns.
    let diff = r.repo.diff_tree_to_tree(Some(&target_tree), Some(&current), None)?;
    let mut restore: Vec<String> = Vec::new();
    let mut created: Vec<String> = Vec::new();
    for d in diff.deltas() {
        let old = d.old_file().path().map(|p| p.to_string_lossy().replace('\\', "/"));
        let new = d.new_file().path().map(|p| p.to_string_lossy().replace('\\', "/"));
        match d.status() {
            Delta::Added | Delta::Untracked => {
                if let Some(p) = new.filter(|p| r.in_scope_str(p)) {
                    created.push(p);
                }
            }
            _ => {
                if let Some(p) = old.filter(|p| r.in_scope_str(p)) {
                    restore.push(p);
                }
            }
        }
    }

    // 4. Move created files to the Recycle Bin, then write the old versions back.
    let mut removed = Vec::new();
    for p in &created {
        let abs = workdir_path(&r.workdir, p);
        if abs.exists() {
            paths::ensure_inside(root, &abs)?;
            remove(&abs)?;
            remove_empty_parents(&abs, root);
        }
        removed.push(strip_prefix(&r.prefix, p));
    }
    if !restore.is_empty() {
        let mut co = CheckoutBuilder::new();
        co.force().disable_pathspec_match(true);
        for p in &restore {
            co.path(p.as_str());
        }
        r.repo.checkout_tree(target_tree.as_object(), Some(&mut co))?;
    }

    // 5. Record the undo as a new commit (history is never rewritten).
    let after = stage_all(&r)?;
    let commit = if after != head_commit(&r.repo).map(|c| c.tree_id()).unwrap_or(after) {
        let step = target_summary.strip_prefix(CHECKPOINT_PREFIX).unwrap_or("").trim();
        let what = if step.is_empty() { format!("{}", &target.id().to_string()[..7]) } else { format!("before step {step}") };
        let msg = format!("{UNDO_PREFIX}{what}

{RESTORED_TO}{}", target.id());
        Some(commit_tree(&r, after, &msg)?.to_string())
    } else {
        None
    };

    Ok(UndoResult {
        restored_to: target.id().to_string(),
        restored_to_message: target_summary,
        restored: restore.iter().map(|p| strip_prefix(&r.prefix, p)).collect(),
        removed,
        snapshot: snapshot.map(|o| o.to_string()),
        commit,
    })
}

fn workdir_path(workdir: &Path, rel: &str) -> PathBuf {
    let mut p = workdir.to_path_buf();
    for part in rel.split('/') {
        p.push(part);
    }
    p
}

fn strip_prefix(prefix: &str, p: &str) -> String {
    p.strip_prefix(prefix).unwrap_or(p).to_string()
}

fn remove_empty_parents(file: &Path, root: &Path) {
    let mut dir = file.parent().map(Path::to_path_buf);
    while let Some(d) = dir {
        if d == root || !d.starts_with(root) {
            break;
        }
        if std::fs::remove_dir(&d).is_err() {
            break; // not empty
        }
        dir = d.parent().map(Path::to_path_buf);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitInfo {
    pub commit: String,
    pub short: String,
    pub summary: String,
    pub time: String,
    /// "checkpoint", "snapshot", "undo" or "other".
    pub kind: &'static str,
    pub step: Option<u32>,
}

/// Recent commits on the current branch (newest first).
pub fn history(root: &Path, limit: usize) -> Result<Vec<CommitInfo>> {
    let Ok((r, _)) = open(root, false) else { return Ok(Vec::new()) };
    if head_commit(&r.repo).is_none() {
        return Ok(Vec::new());
    }
    let mut walk = r.repo.revwalk()?;
    walk.push_head()?;
    walk.simplify_first_parent()?;
    let mut out = Vec::new();
    for oid in walk.take(limit.clamp(1, 500)) {
        let c = r.repo.find_commit(oid?)?;
        let summary = summary_of(&c);
        let (kind, step) = if let Some(n) = summary.strip_prefix(CHECKPOINT_PREFIX) {
            ("checkpoint", n.trim().parse().ok())
        } else if summary.starts_with(SNAPSHOT_PREFIX) {
            ("snapshot", None)
        } else if summary.starts_with(UNDO_PREFIX) {
            ("undo", None)
        } else {
            ("other", None)
        };
        let time = chrono::DateTime::from_timestamp(c.time().seconds(), 0)
            .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
            .unwrap_or_default();
        let id = c.id().to_string();
        out.push(CommitInfo { short: id[..7].to_string(), commit: id, summary, time, kind, step });
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub path: String,
    /// "added", "modified", "deleted", "renamed" or "typechange".
    pub status: &'static str,
}

/// Files that differ between a commit (default: HEAD) and the folder now, inside the project.
/// Shows what Undo would change, or what is not yet in a checkpoint.
pub fn changes(root: &Path, since: Option<&str>) -> Result<Vec<Change>> {
    let Ok((r, _)) = open(root, false) else { return Ok(Vec::new()) };
    let base = match since {
        Some(id) => Some(r.repo.find_commit(Oid::from_str(id).map_err(|_| Error::invalid("Not a commit id."))?)?),
        None => head_commit(&r.repo),
    };
    let base_tree = match &base {
        Some(c) => Some(c.tree()?),
        None => None,
    };
    let mut opts = DiffOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let diff = r.repo.diff_tree_to_workdir_with_index(base_tree.as_ref(), Some(&mut opts))?;
    let mut out = Vec::new();
    for d in diff.deltas() {
        let p = d.new_file().path().or_else(|| d.old_file().path()).map(|p| p.to_string_lossy().replace('\\', "/"));
        let Some(p) = p.filter(|p| r.in_scope_str(p)) else { continue };
        let status = match d.status() {
            Delta::Added | Delta::Untracked => "added",
            Delta::Deleted => "deleted",
            Delta::Renamed => "renamed",
            Delta::Typechange => "typechange",
            _ => "modified",
        };
        out.push(Change { path: strip_prefix(&r.prefix, &p), status });
    }
    Ok(out)
}

pub fn status(root: &Path) -> Result<serde_json::Value> {
    match open(root, false) {
        Ok((r, _)) => {
            let i = info(&r, false)?;
            Ok(serde_json::json!({ "isRepo": true, "info": i, "changes": changes(root, None)? }))
        }
        Err(_) => Ok(serde_json::json!({ "isRepo": false })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::{tmpdir, write};

    fn rm(p: &Path) -> Result<()> {
        std::fs::remove_file(p).map_err(Error::from)
    }
    fn read(root: &Path, rel: &str) -> Option<String> {
        std::fs::read_to_string(root.join(rel)).ok()
    }

    #[test]
    fn init_adds_gitignore_and_checkpoint_commits() {
        let d = tmpdir();
        let root = d.path();
        write(root, "src/app.js", "v1");
        let info = ensure_repo(root).unwrap();
        assert!(info.created);
        assert_eq!(info.prefix, "");
        assert!(read(root, ".gitignore").unwrap().contains("node_modules/"));
        // A second call finds the same repo.
        assert!(!ensure_repo(root).unwrap().created);

        let cp = checkpoint(root, 1, Some("Create the schema")).unwrap();
        assert!(cp.message.starts_with("forge: before step 1"));
        assert!(cp.files_changed >= 2);
        let h = history(root, 10).unwrap();
        assert_eq!(h[0].kind, "checkpoint");
        assert_eq!(h[0].step, Some(1));
        assert_eq!(h[0].summary, "forge: before step 1");
        // Nothing changed: still a checkpoint marker, with no file changes.
        let cp2 = checkpoint(root, 2, None).unwrap();
        assert_eq!(cp2.files_changed, 0);
    }

    #[test]
    fn undo_restores_changed_deleted_and_removes_created_files() {
        let d = tmpdir();
        let root = d.path();
        write(root, "src/app.js", "original app");
        write(root, "src/keep.js", "untouched");
        write(root, "README.md", "readme");
        checkpoint(root, 1, None).unwrap();

        // The "AI" changes things.
        write(root, "src/app.js", "broken app");
        std::fs::remove_file(root.join("README.md")).unwrap();
        write(root, "src/new/helper.js", "new file");
        write(root, "node_modules/x/index.js", "ignored, must survive");

        let preview = changes(root, None).unwrap();
        assert!(preview.iter().any(|c| c.path == "src/app.js" && c.status == "modified"));
        assert!(preview.iter().any(|c| c.path == "README.md" && c.status == "deleted"));
        assert!(preview.iter().any(|c| c.path == "src/new/helper.js" && c.status == "added"));

        let res = undo(root, None, &rm).unwrap();
        assert_eq!(read(root, "src/app.js").unwrap(), "original app");
        assert_eq!(read(root, "README.md").unwrap(), "readme");
        assert_eq!(read(root, "src/keep.js").unwrap(), "untouched");
        assert!(!root.join("src/new/helper.js").exists());
        assert!(!root.join("src/new").exists(), "empty folder left behind");
        assert!(root.join("node_modules/x/index.js").exists(), "ignored files are never touched");
        assert!(res.restored.contains(&"src/app.js".to_string()));
        assert!(res.restored.contains(&"README.md".to_string()));
        assert_eq!(res.removed, vec!["src/new/helper.js".to_string()]);
        assert!(res.snapshot.is_some());
        assert!(res.commit.is_some());

        // The undo can itself be undone by restoring the snapshot.
        undo(root, res.snapshot.as_deref(), &rm).unwrap();
        assert_eq!(read(root, "src/app.js").unwrap(), "broken app");
        assert!(root.join("src/new/helper.js").exists());
        assert!(!root.join("README.md").exists());
    }

    #[test]
    fn undo_restores_exact_bytes_and_line_endings() {
        let d = tmpdir();
        let root = d.path();
        write(root, "lf.js", "a\nb\n");
        write(root, "crlf.txt", "a\r\nb\r\n");
        checkpoint(root, 1, None).unwrap();
        write(root, "lf.js", "changed\n");
        write(root, "crlf.txt", "changed\n");
        undo(root, None, &rm).unwrap();
        assert_eq!(std::fs::read(root.join("lf.js")).unwrap(), b"a\nb\n");
        assert_eq!(std::fs::read(root.join("crlf.txt")).unwrap(), b"a\r\nb\r\n");
    }

    #[test]
    fn repeated_undo_walks_back_through_steps() {
        let d = tmpdir();
        let root = d.path();
        write(root, "a.txt", "0");
        checkpoint(root, 1, None).unwrap();
        write(root, "a.txt", "1");
        checkpoint(root, 2, None).unwrap();
        write(root, "a.txt", "2");

        let r1 = undo(root, None, &rm).unwrap();
        assert_eq!(read(root, "a.txt").unwrap(), "1");
        assert_eq!(r1.restored_to_message, "forge: before step 2");
        let r2 = undo(root, None, &rm).unwrap();
        assert_eq!(read(root, "a.txt").unwrap(), "0");
        assert_eq!(r2.restored_to_message, "forge: before step 1");
        assert!(r2.snapshot.is_none(), "nothing changed since the last undo");
        assert_eq!(undo(root, None, &rm).unwrap_err().code, "not_found");

        let kinds: Vec<&str> = history(root, 20).unwrap().iter().map(|c| c.kind).collect();
        assert!(kinds.contains(&"undo") && kinds.contains(&"snapshot") && kinds.contains(&"checkpoint"));
    }

    #[test]
    fn undo_without_history_says_so() {
        let d = tmpdir();
        write(d.path(), "a.txt", "x");
        assert_eq!(undo(d.path(), None, &rm).unwrap_err().code, "not_found");
        assert!(history(d.path(), 5).unwrap().is_empty());
        assert_eq!(status(d.path()).unwrap()["isRepo"], false);
    }

    #[test]
    fn subfolder_of_a_bigger_repo_stays_in_its_folder() {
        let d = tmpdir();
        let repo_root = d.path();
        write(repo_root, "other/service.js", "other v1");
        write(repo_root, "apps/web/index.js", "web v1");
        Repository::init(repo_root).unwrap();
        let project = repo_root.join("apps").join("web");

        let info = ensure_repo(&project).unwrap();
        assert!(!info.created, "must reuse the parent repository");
        assert_eq!(info.prefix, "apps/web/");

        checkpoint(&project, 1, None).unwrap();
        let repo = Repository::open(repo_root).unwrap();
        let tree = repo.head().unwrap().peel_to_commit().unwrap().tree().unwrap();
        assert!(tree.get_path(Path::new("apps/web/index.js")).is_ok());
        assert!(tree.get_path(Path::new("other/service.js")).is_err(), "files outside the project are not committed");

        write(repo_root, "other/service.js", "other v2 (user's own work)");
        write(&project, "index.js", "web v2");
        write(&project, "extra.js", "new");
        let res = undo(&project, None, &rm).unwrap();
        assert_eq!(read(&project, "index.js").unwrap(), "web v1");
        assert!(!project.join("extra.js").exists());
        assert_eq!(res.removed, vec!["extra.js".to_string()]);
        assert_eq!(read(repo_root, "other/service.js").unwrap(), "other v2 (user's own work)");
    }

    #[test]
    fn explicit_target_must_be_in_history() {
        let d = tmpdir();
        write(d.path(), "a.txt", "x");
        checkpoint(d.path(), 1, None).unwrap();
        assert_eq!(undo(d.path(), Some("not-a-sha"), &rm).unwrap_err().code, "invalid");
        assert_eq!(
            undo(d.path(), Some("0123456789abcdef0123456789abcdef01234567"), &rm).unwrap_err().code,
            "not_found"
        );
    }
}
