//! Folder scope (plan 9.4, task 35).
//!
//! Every file command takes a project and a path *relative to that project's folder*.
//! `resolve` turns the pair into an absolute path and refuses anything that could reach
//! outside the folder: absolute paths, drive letters, UNC and device paths, `..`, Windows
//! reserved names, alternate data streams, and links or junctions that point elsewhere.

use std::path::{Component, Path, PathBuf};

use crate::error::{Error, Result};

/// Longest relative path accepted (the backend uses the same limit for project files).
pub const MAX_REL_PATH: usize = 300;

const RESERVED: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9", "conin$",
    "conout$",
];

/// `Documents\Forge Projects`. Created when missing.
pub fn default_projects_root() -> Result<PathBuf> {
    let docs = dirs::document_dir()
        .or_else(|| dirs::home_dir().map(|h| h.join("Documents")))
        .ok_or_else(|| Error::internal("Couldn't find the Documents folder."))?;
    let root = docs.join("Forge Projects");
    std::fs::create_dir_all(&root)?;
    Ok(root)
}

/// Turn a project name into a folder name Windows accepts ("My App: v2?" -> "My App v2").
pub fn safe_folder_name(name: &str) -> String {
    let mut out: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c })
        .collect();
    out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out = out.trim_matches(|c: char| c == '.' || c == ' ').to_string();
    if out.chars().count() > 80 {
        out = out.chars().take(80).collect::<String>().trim_end_matches(['.', ' ']).to_string();
    }
    let stem = out.split('.').next().unwrap_or("").to_ascii_lowercase();
    if out.is_empty() || RESERVED.contains(&stem.as_str()) {
        out = format!("Project {}", out).trim().to_string();
    }
    out
}

/// Check one relative path from the frontend or the model and return its parts.
/// Accepts `/` or `\` as separators. Never touches the disk.
pub fn clean_rel(rel: &str) -> Result<Vec<String>> {
    let raw = rel.trim();
    let bad = |why: &str| Err(Error::forbidden(format!("{why}: {:?}", truncate(rel, 80))));
    if raw.is_empty() {
        return bad("Empty path");
    }
    if raw.len() > MAX_REL_PATH {
        return bad("Path is too long");
    }
    if raw.chars().any(|c| c.is_control()) {
        return bad("Path has control characters");
    }
    let unified = raw.replace('\\', "/");
    if unified.starts_with('/') || unified.starts_with("~") {
        return bad("Path must be inside the project folder");
    }
    let mut parts = Vec::new();
    for part in unified.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return bad("Path must not use '..'");
        }
        if part.contains(':') {
            // Drive letters (C:) and alternate data streams (file.txt:stream).
            return bad("Path must be inside the project folder");
        }
        if part.chars().any(|c| "<>\"|?*".contains(c)) {
            return bad("Path has characters Windows does not allow");
        }
        if part.ends_with('.') || part.ends_with(' ') {
            return bad("A file or folder name can't end with a dot or space");
        }
        let stem = part.split('.').next().unwrap_or("").to_ascii_lowercase();
        if RESERVED.contains(&stem.as_str()) {
            return bad("That name is reserved by Windows");
        }
        parts.push(part.to_string());
    }
    if parts.is_empty() {
        return bad("Path names no file");
    }
    Ok(parts)
}

/// Like `clean_rel` but also allows "" or "." for the project folder itself.
pub fn clean_rel_or_root(rel: Option<&str>) -> Result<Vec<String>> {
    match rel.map(str::trim) {
        None | Some("") | Some(".") | Some("/") | Some("./") => Ok(Vec::new()),
        Some(r) => clean_rel(r),
    }
}

/// Resolve a relative path inside `root`. The target may not exist yet; its nearest existing
/// parent is checked so a link or junction inside the project can't lead outside it.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf> {
    let parts = clean_rel(rel)?;
    resolve_parts(root, &parts)
}

pub fn resolve_or_root(root: &Path, rel: Option<&str>) -> Result<PathBuf> {
    let parts = clean_rel_or_root(rel)?;
    if parts.is_empty() {
        return Ok(root.to_path_buf());
    }
    resolve_parts(root, &parts)
}

fn resolve_parts(root: &Path, parts: &[String]) -> Result<PathBuf> {
    let mut full = root.to_path_buf();
    for p in parts {
        full.push(p);
    }
    ensure_inside(root, &full)?;
    Ok(full)
}

/// Fail unless `path` (or its nearest existing parent) really lies inside `root` on disk.
pub fn ensure_inside(root: &Path, path: &Path) -> Result<()> {
    let root_c = std::fs::canonicalize(root)
        .map_err(|_| Error::not_found(format!("The project folder {} is missing.", root.display())))?;
    let mut probe = path.to_path_buf();
    loop {
        if probe.exists() || probe.symlink_metadata().is_ok() {
            break;
        }
        if !probe.pop() {
            return Err(Error::forbidden("Path is outside the project folder."));
        }
    }
    let probe_c = std::fs::canonicalize(&probe)
        .map_err(|_| Error::forbidden("A link in this path can't be followed."))?;
    if probe_c.starts_with(&root_c) {
        Ok(())
    } else {
        Err(Error::forbidden("Path is outside the project folder."))
    }
}

/// The relative path of `abs` inside `root`, with `/` separators (the form the frontend uses).
pub fn rel_string(root: &Path, abs: &Path) -> Option<String> {
    let rel = abs.strip_prefix(root).ok()?;
    let parts: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    Some(parts.join("/"))
}

/// Folders that must never become a project: drive roots, Windows, Program Files, the user's
/// whole home or Documents folder, AppData, and the Forge Projects folder itself.
pub fn check_project_root_allowed(path: &Path, projects_root: Option<&Path>) -> Result<()> {
    let canon = std::fs::canonicalize(path)
        .map_err(|_| Error::not_found(format!("Folder not found: {}", path.display())))?;
    if !canon.is_dir() {
        return Err(Error::invalid("Choose a folder, not a file."));
    }
    let deny = |why: &str| Err(Error::forbidden(format!("Forge can't open {}: {why}.", path.display())));
    if canon.parent().is_none() || canon.components().count() <= 2 {
        // C:\ is Prefix + RootDir.
        return deny("a whole drive is too big");
    }
    let same = |other: Option<PathBuf>| {
        other
            .and_then(|o| std::fs::canonicalize(o).ok())
            .map(|o| o == canon)
            .unwrap_or(false)
    };
    let under = |other: Option<PathBuf>| {
        other
            .and_then(|o| std::fs::canonicalize(o).ok())
            .map(|o| canon.starts_with(o))
            .unwrap_or(false)
    };
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    if under(env("SystemRoot")) || under(env("windir")) {
        return deny("it is a Windows system folder");
    }
    if under(env("ProgramFiles")) || under(env("ProgramFiles(x86)")) || under(env("ProgramData")) {
        return deny("it is a system folder");
    }
    if under(dirs::data_dir()) || under(dirs::data_local_dir()) {
        return deny("it is an app data folder");
    }
    if same(dirs::home_dir()) || same(dirs::document_dir()) || same(dirs::desktop_dir()) || same(dirs::download_dir()) {
        return deny("choose a project folder inside it instead");
    }
    if let Some(pr) = projects_root {
        if same(Some(pr.to_path_buf())) {
            return deny("choose one project inside Forge Projects");
        }
    }
    Ok(())
}

fn truncate(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::tmpdir as tmp;

    #[test]
    fn accepts_normal_relative_paths() {
        let d = tmp();
        let p = resolve(d.path(), "src/app.js").unwrap();
        assert_eq!(p, d.path().join("src").join("app.js"));
        let p = resolve(d.path(), "src\\components\\Button.jsx").unwrap();
        assert!(p.ends_with("Button.jsx"));
        let p = resolve(d.path(), "./README.md").unwrap();
        assert_eq!(p, d.path().join("README.md"));
        assert!(resolve(d.path(), ".env.example").is_ok());
        assert!(resolve(d.path(), "a//b/./c.txt").is_ok());
    }

    #[test]
    fn refuses_paths_that_leave_the_folder() {
        let d = tmp();
        for bad in [
            "../secret.txt",
            "src/../../x",
            "..\\..\\Windows\\win.ini",
            "C:\\Windows\\System32\\drivers\\etc\\hosts",
            "c:/Users",
            "C:relative.txt",
            "\\\\server\\share\\x",
            "//server/share/x",
            "\\\\?\\C:\\x",
            "/etc/passwd",
            "\\Windows",
            "~/x",
            "",
            "   ",
            ".",
        ] {
            let r = resolve(d.path(), bad);
            assert!(r.is_err(), "should refuse {bad:?}");
            assert_eq!(r.unwrap_err().code, "forbidden", "{bad:?}");
        }
    }

    #[test]
    fn refuses_windows_tricks() {
        let d = tmp();
        for bad in [
            "CON", "nul.txt", "src/aux.js", "COM1", "lpt9.log", "file.txt:hidden", "a/b.txt::$DATA",
            "trailing.", "dir /x.txt", "dir./x.txt", "a<b", "q?.js", "star*.js", "pipe|x", "tab\there",
        ] {
            assert!(resolve(d.path(), bad).is_err(), "should refuse {bad:?}");
        }
        let long = "a/".repeat(200) + "x";
        assert!(resolve(d.path(), &long).is_err());
    }

    #[test]
    fn root_variants() {
        let d = tmp();
        assert_eq!(resolve_or_root(d.path(), None).unwrap(), d.path());
        assert_eq!(resolve_or_root(d.path(), Some(".")).unwrap(), d.path());
        assert_eq!(resolve_or_root(d.path(), Some("")).unwrap(), d.path());
        assert!(resolve_or_root(d.path(), Some("..")).is_err());
    }

    #[test]
    fn refuses_links_that_point_outside() {
        let outside = tmp();
        let d = tmp();
        let link = d.path().join("escape");
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_dir(outside.path(), &link).is_ok()
            || std::process::Command::new("cmd")
                .args(["/c", "mklink", "/J"])
                .arg(&link)
                .arg(outside.path())
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false);
        #[cfg(not(windows))]
        let made = std::os::unix::fs::symlink(outside.path(), &link).is_ok();
        assert!(made, "could not create a link or junction for the test");
        let r = resolve(d.path(), "escape/file.txt");
        assert!(r.is_err(), "a junction to another folder must be refused");
        assert!(resolve(d.path(), "escape/new/deeper.txt").is_err());
    }

    #[test]
    fn rel_string_uses_forward_slashes() {
        let d = tmp();
        let abs = d.path().join("a").join("b.txt");
        assert_eq!(rel_string(d.path(), &abs).unwrap(), "a/b.txt");
    }

    #[test]
    fn safe_folder_names() {
        assert_eq!(safe_folder_name("My App: v2?"), "My App v2");
        assert_eq!(safe_folder_name("  ..hidden.. "), "hidden");
        assert_eq!(safe_folder_name("con"), "Project con");
        assert_eq!(safe_folder_name(""), "Project");
        assert_eq!(safe_folder_name("a/b\\c"), "a b c");
        assert!(safe_folder_name(&"x".repeat(200)).chars().count() <= 80);
    }

    #[test]
    fn project_root_rules() {
        let d = tmp();
        let inner = d.path().join("myproj");
        std::fs::create_dir_all(&inner).unwrap();
        assert!(check_project_root_allowed(&inner, None).is_ok());
        assert!(check_project_root_allowed(Path::new("C:\\"), None).is_err());
        if let Some(win) = std::env::var_os("SystemRoot") {
            assert!(check_project_root_allowed(Path::new(&win), None).is_err());
        }
        if let Some(home) = dirs::home_dir() {
            assert!(check_project_root_allowed(&home, None).is_err());
        }
        assert!(check_project_root_allowed(&inner, Some(&inner)).is_err());
        assert!(check_project_root_allowed(&d.path().join("missing"), None).is_err());
    }
}
