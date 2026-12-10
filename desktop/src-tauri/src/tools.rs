//! Agent tools for existing codebases (plan section 10, task 43): `search(text)`,
//! `read_file(path, lines)` and `list_files(folder)`. They see exactly what the import rules
//! allow: no node_modules, no .gitignore'd files, no binaries, no secrets such as .env.

use std::path::Path;

use regex::RegexBuilder;
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::{importer, paths};

pub const MAX_READ_LINES: usize = 2000;
pub const MAX_READ_BYTES: usize = 200_000;
pub const MAX_LIST: usize = 2000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListEntry {
    pub path: String,
    /// "file" or "dir"
    pub kind: &'static str,
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListOut {
    pub folder: String,
    pub entries: Vec<ListEntry>,
    pub truncated: bool,
}

/// Files (and, when not recursive, sub-folders) in `folder` ("" = the project folder).
pub fn list_files(root: &Path, folder: Option<&str>, recursive: bool) -> Result<ListOut> {
    let start = paths::resolve_or_root(root, folder)?;
    if !start.is_dir() {
        return Err(Error::not_found("No such folder in this project."));
    }
    let folder_rel = paths::rel_string(root, &start).unwrap_or_default();
    if importer::in_skipped_dir(&format!("{folder_rel}/x")) {
        return Err(Error::forbidden("Forge skips this folder (dependencies or build output)."));
    }
    let mut entries = Vec::new();
    let mut truncated = false;
    for e in importer::walker(root, &start, recursive).flatten() {
        if e.depth() == 0 {
            continue;
        }
        let Some(rel) = paths::rel_string(root, e.path()) else { continue };
        let ft = e.file_type();
        if ft.map(|t| t.is_dir()).unwrap_or(false) {
            if !recursive {
                entries.push(ListEntry { path: rel, kind: "dir", size: None });
            }
        } else if ft.map(|t| t.is_file()).unwrap_or(false) {
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            if importer::skip_reason(e.path(), size).is_none() {
                entries.push(ListEntry { path: rel, kind: "file", size: Some(size) });
            }
        }
        if entries.len() >= MAX_LIST {
            truncated = true;
            break;
        }
    }
    entries.sort_by(|a, b| (a.kind != "dir", &a.path).cmp(&(b.kind != "dir", &b.path)));
    Ok(ListOut { folder: folder_rel, entries, truncated })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadOut {
    pub path: String,
    /// First and last line returned (1-based, inclusive). 0 and 0 for an empty file.
    pub start_line: usize,
    pub end_line: usize,
    pub total_lines: usize,
    pub content: String,
    /// True when the file has more lines than were returned.
    pub truncated: bool,
}

/// Read a file, or the lines `start..=end` of it (1-based).
pub fn read_file(root: &Path, path: &str, start: Option<usize>, end: Option<usize>) -> Result<ReadOut> {
    let abs = paths::resolve(root, path)?;
    let rel = paths::rel_string(root, &abs).unwrap_or_else(|| path.to_string());
    if importer::in_skipped_dir(&rel) {
        return Err(Error::forbidden("Forge skips this folder (dependencies or build output)."));
    }
    if !abs.is_file() {
        return Err(Error::not_found(format!("No file {rel} in this project.")));
    }
    let text = importer::read_allowed_text(&abs)?;
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    let total = lines.len();
    if total == 0 {
        return Ok(ReadOut { path: rel, start_line: 0, end_line: 0, total_lines: 0, content: String::new(), truncated: false });
    }
    let s = start.unwrap_or(1).max(1);
    if s > total {
        return Err(Error::invalid(format!("{rel} has only {total} lines.")));
    }
    let mut e = end.unwrap_or(total).clamp(s, total);
    e = e.min(s + MAX_READ_LINES - 1);
    let mut content = String::new();
    let mut last = s - 1;
    for (i, l) in lines[s - 1..e].iter().enumerate() {
        if content.len() + l.len() > MAX_READ_BYTES {
            break;
        }
        content.push_str(l);
        last = s + i;
    }
    if last < s {
        // One enormous line: return its start.
        content = lines[s - 1].chars().take(MAX_READ_BYTES).collect();
        last = s;
    }
    Ok(ReadOut { path: rel, start_line: s, end_line: last, total_lines: total, content, truncated: last < total || start.unwrap_or(1) > 1 })
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchOptions {
    /// Treat the query as a regular expression (default: plain text).
    pub regex: bool,
    pub case_sensitive: bool,
    /// Default 100, at most 1000.
    pub max_results: Option<usize>,
    /// Only search inside this folder.
    pub folder: Option<String>,
    /// Only files whose name ends with one of these, e.g. [".ts", ".tsx"].
    pub extensions: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub path: String,
    pub line: usize,
    pub column: usize,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOut {
    pub matches: Vec<Match>,
    pub files_searched: usize,
    pub truncated: bool,
}

pub fn search(root: &Path, query: &str, opts: &SearchOptions) -> Result<SearchOut> {
    if query.is_empty() {
        return Err(Error::invalid("Type something to search for."));
    }
    if query.len() > 1000 {
        return Err(Error::invalid("The search text is too long."));
    }
    let pattern = if opts.regex { query.to_string() } else { regex::escape(query) };
    let re = RegexBuilder::new(&pattern)
        .case_insensitive(!opts.case_sensitive)
        .size_limit(1 << 20)
        .dfa_size_limit(1 << 22)
        .build()?;
    let max = opts.max_results.unwrap_or(100).clamp(1, 1000);
    let start = paths::resolve_or_root(root, opts.folder.as_deref())?;
    let exts: Vec<String> = opts.extensions.clone().unwrap_or_default().iter().map(|e| e.to_ascii_lowercase()).collect();

    let mut matches = Vec::new();
    let mut files_searched = 0;
    let mut truncated = false;
    'files: for e in importer::walker(root, &start, true).flatten() {
        if !e.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_ascii_lowercase();
        if !exts.is_empty() && !exts.iter().any(|x| name.ends_with(x.as_str())) {
            continue;
        }
        let size = e.metadata().map(|m| m.len()).unwrap_or(0);
        if importer::skip_reason(e.path(), size).is_some() {
            continue;
        }
        let Ok(bytes) = std::fs::read(e.path()) else { continue };
        files_searched += 1;
        let text = String::from_utf8_lossy(&bytes);
        let rel = paths::rel_string(root, e.path()).unwrap_or_default();
        for (i, line) in text.lines().enumerate() {
            if let Some(m) = re.find(line) {
                let col = line[..m.start()].chars().count() + 1;
                let shown: String = line.trim_end().chars().take(300).collect();
                matches.push(Match { path: rel.clone(), line: i + 1, column: col, text: shown });
                if matches.len() >= max {
                    truncated = true;
                    break 'files;
                }
            }
        }
    }
    Ok(SearchOut { matches, files_searched, truncated })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::{tmpdir, write};

    fn project() -> tempfile::TempDir {
        let d = tmpdir();
        let r = d.path();
        write(r, "src/app.js", "import { add } from './math.js';\nconsole.log(add(1, 2));\n// TODO: login\n");
        write(r, "src/math.js", "export function add(a, b) {\n  return a + b;\n}\n");
        write(r, "server/main.py", "def handler():\n    # todo: validate\n    return 1\n");
        write(r, "node_modules/lib/index.js", "TODO in a dependency");
        write(r, ".env", "SECRET_TODO=1");
        write(r, ".gitignore", "logs/\n");
        write(r, "logs/out.log", "TODO in a log");
        d
    }

    #[test]
    fn search_respects_import_rules() {
        let d = project();
        let out = search(d.path(), "todo", &SearchOptions::default()).unwrap();
        let hits: Vec<String> = out.matches.iter().map(|m| format!("{}:{}:{}", m.path, m.line, m.column)).collect();
        assert_eq!(hits, vec!["server/main.py:2:7", "src/app.js:3:4"], "{hits:?}");

        let cs = search(d.path(), "TODO", &SearchOptions { case_sensitive: true, ..Default::default() }).unwrap();
        assert_eq!(cs.matches.len(), 1);

        let re = search(d.path(), r"function\s+\w+\(", &SearchOptions { regex: true, ..Default::default() }).unwrap();
        assert_eq!(re.matches[0].path, "src/math.js");

        // Plain text is not a regex.
        assert!(search(d.path(), "add(1", &SearchOptions::default()).unwrap().matches.len() == 1);
        assert!(search(d.path(), "(", &SearchOptions { regex: true, ..Default::default() }).is_err());

        let only_py = search(d.path(), "todo", &SearchOptions { extensions: Some(vec![".py".into()]), ..Default::default() }).unwrap();
        assert_eq!(only_py.matches.len(), 1);
        let in_src = search(d.path(), "todo", &SearchOptions { folder: Some("src".into()), ..Default::default() }).unwrap();
        assert_eq!(in_src.matches.len(), 1);
        let capped = search(d.path(), "a", &SearchOptions { max_results: Some(2), ..Default::default() }).unwrap();
        assert!(capped.truncated && capped.matches.len() == 2);
        assert!(search(d.path(), "x", &SearchOptions { folder: Some("../".into()), ..Default::default() }).is_err());
    }

    #[test]
    fn read_file_by_lines() {
        let d = project();
        let all = read_file(d.path(), "src/math.js", None, None).unwrap();
        assert_eq!((all.start_line, all.end_line, all.total_lines, all.truncated), (1, 3, 3, false));
        let part = read_file(d.path(), "src\\math.js", Some(2), Some(2)).unwrap();
        assert_eq!(part.content, "  return a + b;\n");
        assert!(part.truncated);
        let clamp = read_file(d.path(), "src/math.js", Some(2), Some(99)).unwrap();
        assert_eq!(clamp.end_line, 3);
        assert_eq!(read_file(d.path(), "src/math.js", Some(9), None).unwrap_err().code, "invalid");
        assert_eq!(read_file(d.path(), ".env", None, None).unwrap_err().code, "forbidden");
        assert_eq!(read_file(d.path(), "node_modules/lib/index.js", None, None).unwrap_err().code, "forbidden");
        assert_eq!(read_file(d.path(), "../outside.txt", None, None).unwrap_err().code, "forbidden");
        assert_eq!(read_file(d.path(), "missing.js", None, None).unwrap_err().code, "not_found");
    }

    #[test]
    fn list_files_flat_and_recursive() {
        let d = project();
        let top = list_files(d.path(), None, false).unwrap();
        let names: Vec<(&str, &str)> = top.entries.iter().map(|e| (e.kind, e.path.as_str())).collect();
        assert_eq!(names, vec![("dir", "server"), ("dir", "src"), ("file", ".gitignore")], "{names:?}");
        let all = list_files(d.path(), None, true).unwrap();
        let files: Vec<&str> = all.entries.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(files, vec![".gitignore", "server/main.py", "src/app.js", "src/math.js"]);
        let src = list_files(d.path(), Some("src"), false).unwrap();
        assert_eq!(src.entries.len(), 2);
        assert_eq!(list_files(d.path(), Some("node_modules"), false).unwrap_err().code, "forbidden");
        assert_eq!(list_files(d.path(), Some("nope"), false).unwrap_err().code, "not_found");
    }
}
