//! Import rules for existing codebases (plan section 10, task 41).
//!
//! Skips `node_modules`, `.git`, `dist`, `build`, `.venv` (and a few other build or cache
//! folders), anything in `.gitignore`, binary files, files over 1 MB, and secret files such as
//! `.env` (so they are never sent to a model). The same walk feeds search, list_files, the code
//! map and the FORGE.md context, so every tool sees the same files.

use std::io::Read;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::Result;
use crate::paths;

pub const MAX_FILE_BYTES: u64 = 1_000_000;
pub const WARN_FILES: usize = 300;
pub const WARN_LINES: usize = 50_000;
pub const LARGE_WARNING: &str = "Results may be poor; use a strong cloud model.";

/// Folders never imported. The first five come from the plan; the rest are caches and build
/// output that are just as useless to a model.
pub const SKIP_DIRS: &[&str] = &[
    "node_modules", ".git", "dist", "build", ".venv", "venv", "__pycache__", ".pytest_cache",
    ".mypy_cache", ".ruff_cache", ".tox", ".next", ".nuxt", ".svelte-kit", ".turbo", ".parcel-cache",
    ".cache", "coverage", ".gradle", "target", ".idea", ".vs",
];

const BINARY_EXT: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "bmp", "ico", "webp", "avif", "tif", "tiff", "psd", "pdf", "zip",
    "gz", "tgz", "bz2", "xz", "7z", "rar", "tar", "exe", "dll", "so", "dylib", "bin", "obj", "o",
    "a", "lib", "class", "jar", "war", "pyc", "pyo", "pyd", "whl", "woff", "woff2", "ttf", "otf",
    "eot", "mp3", "mp4", "m4a", "wav", "ogg", "flac", "mov", "avi", "mkv", "webm", "sqlite",
    "sqlite3", "db", "mdb", "accdb", "xlsx", "xls", "docx", "doc", "pptx", "ppt", "node", "wasm",
    "pdb", "ilk", "exp", "msi", "dmg", "iso", "img", "heic",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Skip {
    TooLarge,
    Binary,
    Secret,
}

/// `.env`, `.env.local`, private keys... but not `.env.example` / `.env.sample` / `.env.template`.
pub fn is_secret_file(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    if n == ".env" || (n.starts_with(".env.") && !n.ends_with(".example") && !n.ends_with(".sample") && !n.ends_with(".template") && !n.ends_with(".dist")) {
        return true;
    }
    let ext = n.rsplit('.').next().unwrap_or("");
    matches!(ext, "pem" | "key" | "p12" | "pfx" | "jks" | "keystore")
        || n == "id_rsa"
        || n == "id_ed25519"
        || n == ".npmrc"
        || n == ".pypirc"
        || n == "credentials.json"
}

pub fn has_binary_ext(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.rsplit_once('.').map(|(_, e)| BINARY_EXT.contains(&e)).unwrap_or(false)
}

/// Look at the first 8 KB: a NUL byte means binary.
pub fn looks_binary(path: &Path) -> bool {
    let mut buf = [0u8; 8192];
    match std::fs::File::open(path).and_then(|mut f| f.read(&mut buf)) {
        Ok(n) => buf[..n].contains(&0),
        Err(_) => true,
    }
}

/// Should this file be skipped (and why)? `size` is its length in bytes.
pub fn skip_reason(path: &Path, size: u64) -> Option<Skip> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if is_secret_file(&name) {
        return Some(Skip::Secret);
    }
    if size > MAX_FILE_BYTES {
        return Some(Skip::TooLarge);
    }
    if has_binary_ext(&name) || looks_binary(path) {
        return Some(Skip::Binary);
    }
    None
}

fn is_skip_dir(name: &str) -> bool {
    SKIP_DIRS.iter().any(|d| d.eq_ignore_ascii_case(name))
}

/// A walker over `start` (inside `root`) that applies the folder and `.gitignore` rules.
/// File-level rules (size, binary, secret) are applied by `walk_files`.
pub fn walker(root: &Path, start: &Path, recursive: bool) -> ignore::Walk {
    let mut b = ignore::WalkBuilder::new(start);
    b.hidden(false) // keep .env.example, .gitignore, .github ...
        .git_ignore(true)
        .git_exclude(true)
        .git_global(false)
        .ignore(true)
        .parents(false) // only the project's own .gitignore files count
        .require_git(false) // .gitignore counts even before `git init`
        .follow_links(false)
        .sort_by_file_name(|a, b| a.cmp(b));
    if !recursive {
        b.max_depth(Some(1));
    }
    let root = root.to_path_buf();
    b.filter_entry(move |e| {
        let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_dir && e.depth() > 0 {
            let name = e.file_name().to_string_lossy();
            if is_skip_dir(&name) {
                return false;
            }
        }
        // Never wander out of the project through a link.
        !e.path_is_symlink() || paths::ensure_inside(&root, e.path()).is_ok()
    });
    b.build()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    /// Relative path with `/` separators.
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipCounts {
    pub too_large: usize,
    pub binary: usize,
    pub secret: usize,
}

/// Every importable file under `root`, sorted by path.
pub fn walk_files(root: &Path) -> (Vec<FileEntry>, SkipCounts) {
    let mut files = Vec::new();
    let mut skipped = SkipCounts::default();
    for entry in walker(root, root, true).flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        match skip_reason(entry.path(), size) {
            Some(Skip::TooLarge) => skipped.too_large += 1,
            Some(Skip::Binary) => skipped.binary += 1,
            Some(Skip::Secret) => skipped.secret += 1,
            None => {
                if let Some(rel) = paths::rel_string(root, entry.path()) {
                    files.push(FileEntry { path: rel, size });
                }
            }
        }
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    (files, skipped)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportScan {
    pub root: String,
    pub files: Vec<FileEntry>,
    pub file_count: usize,
    pub line_count: usize,
    pub skipped: SkipCounts,
    /// Set when the project is bigger than about 300 files or 50,000 lines.
    pub warning: Option<String>,
    pub skipped_dirs: Vec<String>,
}

/// Scan an existing folder with the import rules.
pub fn scan(root: &Path) -> Result<ImportScan> {
    let (files, skipped) = walk_files(root);
    let mut lines = 0usize;
    for f in &files {
        if let Ok(text) = std::fs::read(root.join(&f.path)) {
            lines += bytecount_lines(&text);
        }
    }
    let warning = if files.len() > WARN_FILES || lines > WARN_LINES {
        Some(format!(
            "This project has {} files and {} lines. {LARGE_WARNING}",
            files.len(),
            lines
        ))
    } else {
        None
    };
    Ok(ImportScan {
        root: root.to_string_lossy().into_owned(),
        file_count: files.len(),
        line_count: lines,
        files,
        skipped,
        warning,
        skipped_dirs: SKIP_DIRS.iter().map(|s| s.to_string()).collect(),
    })
}

pub fn bytecount_lines(text: &[u8]) -> usize {
    if text.is_empty() {
        return 0;
    }
    let n = text.iter().filter(|&&b| b == b'\n').count();
    if text.last() == Some(&b'\n') { n } else { n + 1 }
}

/// Read a text file the import rules allow. Refuses secrets, binaries and files over 1 MB.
pub fn read_allowed_text(path: &Path) -> Result<String> {
    let meta = std::fs::metadata(path)?;
    if !meta.is_file() {
        return Err(crate::error::Error::invalid("Not a file."));
    }
    match skip_reason(path, meta.len()) {
        Some(Skip::Secret) => Err(crate::error::Error::forbidden(
            "Forge doesn't read secret files such as .env, so they never reach a model.",
        )),
        Some(Skip::TooLarge) => Err(crate::error::Error::too_large("The file is larger than 1 MB.")),
        Some(Skip::Binary) => Err(crate::error::Error::invalid("This is a binary file.")),
        None => Ok(String::from_utf8_lossy(&std::fs::read(path)?).into_owned()),
    }
}

/// Is this path (relative, `/` separators) inside a skipped folder?
pub fn in_skipped_dir(rel: &str) -> bool {
    let parts: Vec<&str> = rel.split('/').collect();
    parts[..parts.len().saturating_sub(1)].iter().any(|p| is_skip_dir(p))
}

pub fn abs(root: &Path, rel: &str) -> PathBuf {
    let mut p = root.to_path_buf();
    for part in rel.split('/') {
        p.push(part);
    }
    p
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::{tmpdir, write};

    fn sample() -> tempfile::TempDir {
        let d = tmpdir();
        let r = d.path();
        write(r, "package.json", r#"{"name":"x","scripts":{"dev":"vite"}}"#);
        write(r, "src/app.js", "export function a() {}\n");
        write(r, "src/util/math.ts", "export const add = (a: number, b: number) => a + b;\n");
        write(r, "server/main.py", "def main():\n    pass\n");
        write(r, ".gitignore", "secret-notes.txt\n*.log\ngenerated/\n");
        write(r, "secret-notes.txt", "ignored by .gitignore");
        write(r, "debug.log", "ignored");
        write(r, "generated/out.js", "ignored folder");
        write(r, "node_modules/react/index.js", "skip");
        write(r, ".git/config", "skip");
        write(r, "dist/bundle.js", "skip");
        write(r, "build/x.js", "skip");
        write(r, ".venv/lib/site.py", "skip");
        write(r, "server/__pycache__/main.cpython-312.pyc", "skip");
        write(r, ".env", "API_KEY=secret");
        write(r, ".env.local", "API_KEY=secret");
        write(r, ".env.example", "API_KEY=");
        std::fs::write(r.join("logo.png"), [0x89u8, 0x50, 0x4e, 0x47, 0, 0, 0]).unwrap();
        std::fs::write(r.join("data.txt"), b"text\0with nul").unwrap();
        std::fs::write(r.join("big.json"), vec![b'a'; (MAX_FILE_BYTES + 1) as usize]).unwrap();
        d
    }

    #[test]
    fn import_rules_from_the_plan() {
        let d = sample();
        let scan = scan(d.path()).unwrap();
        let names: Vec<&str> = scan.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(
            names,
            vec![".env.example", ".gitignore", "package.json", "server/main.py", "src/app.js", "src/util/math.ts"],
            "got {names:?}"
        );
        assert_eq!(scan.skipped.secret, 2);
        assert_eq!(scan.skipped.binary, 2);
        assert_eq!(scan.skipped.too_large, 1);
        assert_eq!(scan.file_count, 6);
        assert!(scan.line_count >= 6);
        assert!(scan.warning.is_none());
    }

    #[test]
    fn warns_about_large_projects() {
        let d = tmpdir();
        for i in 0..(WARN_FILES + 1) {
            write(d.path(), &format!("src/f{i}.js"), "x\n");
        }
        let scan = scan(d.path()).unwrap();
        assert!(scan.warning.unwrap().contains(LARGE_WARNING));
    }

    #[test]
    fn secret_and_binary_names() {
        for s in [".env", ".ENV", ".env.local", ".env.production", "server.key", "cert.pem", "id_rsa", ".npmrc"] {
            assert!(is_secret_file(s), "{s}");
        }
        for s in [".env.example", ".env.sample", ".env.template", "env.js", "keys.ts", "README.md"] {
            assert!(!is_secret_file(s), "{s}");
        }
        assert!(has_binary_ext("a.PNG") && has_binary_ext("x.pyc") && !has_binary_ext("a.js") && !has_binary_ext("Makefile"));
    }

    #[test]
    fn read_allowed_text_refuses_secrets_and_binaries() {
        let d = sample();
        assert!(read_allowed_text(&d.path().join("src/app.js")).is_ok());
        assert_eq!(read_allowed_text(&d.path().join(".env")).unwrap_err().code, "forbidden");
        assert_eq!(read_allowed_text(&d.path().join("logo.png")).unwrap_err().code, "invalid");
        assert_eq!(read_allowed_text(&d.path().join("big.json")).unwrap_err().code, "too_large");
    }

    #[test]
    fn line_counting() {
        assert_eq!(bytecount_lines(b""), 0);
        assert_eq!(bytecount_lines(b"a"), 1);
        assert_eq!(bytecount_lines(b"a\n"), 1);
        assert_eq!(bytecount_lines(b"a\nb"), 2);
        assert!(in_skipped_dir("node_modules/x.js") && in_skipped_dir("a/dist/x.js") && !in_skipped_dir("dist"));
    }
}
