//! What the model needs to draft FORGE.md for an imported project (plan 8.5 and 10, task 44).
//! The drafting itself happens in the agent engine: it sends `prompt` to the chosen model, shows
//! the draft, and writes FORGE.md only after the user confirms it.

use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;

use crate::{codemap, importer};

const MANIFESTS: &[&str] = &[
    "package.json", "requirements.txt", "requirements-dev.txt", "pyproject.toml", "setup.py", "setup.cfg",
    "Pipfile", "Cargo.toml", "go.mod", "pom.xml", "build.gradle", "composer.json", "Gemfile",
    "docker-compose.yml", "docker-compose.yaml", "compose.yaml", "compose.yml", "Dockerfile", "Makefile",
    "tsconfig.json", "vite.config.js", "vite.config.ts", "next.config.js", "next.config.mjs", "angular.json",
    "manage.py", "alembic.ini", ".env.example", ".env.sample", ".nvmrc", ".python-version", "Procfile",
    "render.yaml", "vercel.json", "netlify.toml",
];
const MAX_MANIFEST_CHARS: usize = 3_000;
const MAX_MANIFESTS: usize = 14;
const README_CHARS: usize = 4_000;
const CODEMAP_CHARS: usize = 12_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub path: String,
    pub content: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeMdContext {
    pub project_name: String,
    /// FORGE.md already in the folder, if any (then the model should update, not replace it).
    pub existing: Option<String>,
    pub file_count: usize,
    pub line_count: usize,
    /// File counts by language, largest first.
    pub languages: Vec<(String, usize)>,
    /// The folder layout, two levels deep.
    pub layout: String,
    pub manifests: Vec<Manifest>,
    /// Scripts from every package.json: "client/package.json: dev" -> "vite".
    pub scripts: BTreeMap<String, String>,
    /// Variable names from .env.example (never values from .env).
    pub env_vars: Vec<String>,
    pub readme: Option<String>,
    pub code_map: String,
    pub warning: Option<String>,
    /// A ready prompt for the model.
    pub prompt: String,
}

fn lang_of(path: &str) -> &'static str {
    let ext = path.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "js" | "mjs" | "cjs" | "jsx" => "JavaScript",
        "ts" | "tsx" | "mts" | "cts" => "TypeScript",
        "py" => "Python",
        "html" | "htm" => "HTML",
        "css" | "scss" | "sass" | "less" => "CSS",
        "vue" => "Vue",
        "svelte" => "Svelte",
        "go" => "Go",
        "rs" => "Rust",
        "java" | "kt" => "Java/Kotlin",
        "cs" => "C#",
        "php" => "PHP",
        "rb" => "Ruby",
        "sql" => "SQL",
        "md" => "Markdown",
        "json" | "yaml" | "yml" | "toml" => "Config",
        _ => "Other",
    }
}

fn truncate(s: &str, n: usize) -> (String, bool) {
    if s.chars().count() > n {
        (s.chars().take(n).collect::<String>() + "\n…", true)
    } else {
        (s.to_string(), false)
    }
}

fn layout(paths: &[String]) -> String {
    // Folders two levels deep with file counts, plus top-level files.
    let mut dirs: BTreeMap<String, usize> = BTreeMap::new();
    let mut top_files = Vec::new();
    for p in paths {
        let parts: Vec<&str> = p.split('/').collect();
        match parts.len() {
            1 => top_files.push(p.clone()),
            2 => *dirs.entry(format!("{}/", parts[0])).or_default() += 1,
            _ => {
                *dirs.entry(format!("{}/", parts[0])).or_default() += 1;
                *dirs.entry(format!("{}/{}/", parts[0], parts[1])).or_default() += 1;
            }
        }
    }
    let mut out = String::new();
    for (d, n) in dirs.iter().take(80) {
        let depth = d.matches('/').count() - 1;
        out.push_str(&format!("{}{} ({} files)\n", "  ".repeat(depth), d, n));
    }
    if !top_files.is_empty() {
        out.push_str(&format!("(top level) {}\n", top_files.iter().take(40).cloned().collect::<Vec<_>>().join(", ")));
    }
    out
}

pub fn collect(root: &Path, project_name: &str) -> ForgeMdContext {
    let (files, _) = importer::walk_files(root);
    let paths: Vec<String> = files.iter().map(|f| f.path.clone()).collect();
    let scan = importer::scan(root).ok();

    let mut langs: BTreeMap<&str, usize> = BTreeMap::new();
    for p in &paths {
        *langs.entry(lang_of(p)).or_default() += 1;
    }
    let mut languages: Vec<(String, usize)> = langs.into_iter().map(|(k, v)| (k.to_string(), v)).collect();
    languages.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));

    // Manifests at the top level and one folder down (client/, server/, backend/ ...).
    let mut manifests = Vec::new();
    let mut scripts = BTreeMap::new();
    let mut env_vars = Vec::new();
    let mut candidates: Vec<&String> = paths
        .iter()
        .filter(|p| {
            let depth = p.matches('/').count();
            let name = p.rsplit('/').next().unwrap_or(p);
            depth <= 1 && MANIFESTS.iter().any(|m| m.eq_ignore_ascii_case(name))
        })
        .collect();
    candidates.sort_by_key(|p| (p.matches('/').count(), (*p).clone()));
    for p in candidates {
        let Ok(text) = std::fs::read_to_string(importer::abs(root, p)) else { continue };
        let name = p.rsplit('/').next().unwrap_or(p);
        if name == "package.json" {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
                if let Some(obj) = v.get("scripts").and_then(|s| s.as_object()) {
                    for (k, cmd) in obj {
                        scripts.insert(format!("{p}: {k}"), cmd.as_str().unwrap_or("").to_string());
                    }
                }
            }
        }
        if name.starts_with(".env.") {
            for line in text.lines() {
                let l = line.trim();
                if l.is_empty() || l.starts_with('#') {
                    continue;
                }
                if let Some((k, _)) = l.split_once('=') {
                    let k = k.trim().trim_start_matches("export ").trim();
                    if !k.is_empty() && !env_vars.contains(&k.to_string()) {
                        env_vars.push(k.to_string());
                    }
                }
            }
        }
        if manifests.len() < MAX_MANIFESTS {
            let (content, truncated) = truncate(&text, MAX_MANIFEST_CHARS);
            manifests.push(Manifest { path: p.clone(), content, truncated });
        }
    }

    let readme = paths
        .iter()
        .find(|p| p.eq_ignore_ascii_case("README.md") || p.eq_ignore_ascii_case("README"))
        .and_then(|p| std::fs::read_to_string(importer::abs(root, p)).ok())
        .map(|t| truncate(&t, README_CHARS).0);
    let existing = std::fs::read_to_string(root.join("FORGE.md")).ok();
    let map = codemap::build(root, CODEMAP_CHARS);
    let layout = layout(&paths);

    let mut ctx = ForgeMdContext {
        project_name: project_name.to_string(),
        existing,
        file_count: scan.as_ref().map(|s| s.file_count).unwrap_or(paths.len()),
        line_count: scan.as_ref().map(|s| s.line_count).unwrap_or(0),
        languages,
        layout,
        manifests,
        scripts,
        env_vars,
        readme,
        code_map: map.text,
        warning: scan.and_then(|s| s.warning),
        prompt: String::new(),
    };
    ctx.prompt = prompt(&ctx);
    ctx
}

/// The instruction plus the facts, as one user message.
pub fn prompt(c: &ForgeMdContext) -> String {
    let mut s = String::new();
    s.push_str(&format!(
        "Draft FORGE.md, the project rules file for the existing project \"{}\". Forge sends FORGE.md with every request, \
so keep it short and factual (under 120 lines). Use only facts from the material below; write \"unknown\" instead of guessing.\n\n\
Use exactly these sections:\n\
# FORGE.md\n\
## Stack\n(languages, frameworks, database, package manager, with versions where the manifests show them)\n\
## How to run\n(exact commands for Windows and for Mac/Linux: install, start, test; take them from the scripts and README)\n\
## Folder layout\n(one line per important folder)\n\
## Naming rules\n(file names, component and function naming, code style you can see in the code map)\n\
## Environment variables\n(each name from .env.example with a short meaning; never invent values)\n\n",
        c.project_name
    ));
    if let Some(e) = &c.existing {
        s.push_str("A FORGE.md already exists. Update it and keep anything still true:\n```markdown\n");
        s.push_str(&truncate(e, 6_000).0);
        s.push_str("\n```\n\n");
    }
    s.push_str(&format!("Size: {} files, {} lines.\n", c.file_count, c.line_count));
    if !c.languages.is_empty() {
        let l: Vec<String> = c.languages.iter().map(|(k, v)| format!("{k} {v}")).collect();
        s.push_str(&format!("Files by language: {}\n", l.join(", ")));
    }
    s.push_str("\nFolder layout:\n```\n");
    s.push_str(&c.layout);
    s.push_str("```\n");
    if !c.scripts.is_empty() {
        s.push_str("\nScripts:\n");
        for (k, v) in &c.scripts {
            s.push_str(&format!("- {k} = {v}\n"));
        }
    }
    if !c.env_vars.is_empty() {
        s.push_str(&format!("\nEnvironment variables (from .env.example): {}\n", c.env_vars.join(", ")));
    }
    for m in &c.manifests {
        s.push_str(&format!("\n{}:\n```\n{}\n```\n", m.path, m.content));
    }
    if let Some(r) = &c.readme {
        s.push_str(&format!("\nREADME (start):\n```markdown\n{r}\n```\n"));
    }
    s.push_str(&format!("\n{}\n", c.code_map));
    s.push_str("\nReply with the complete FORGE.md only, in one FILE block:\n<<<FILE path=\"FORGE.md\">>>\n...\n<<<END FILE>>>\n");
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::{tmpdir, write};

    #[test]
    fn collects_stack_scripts_env_and_map() {
        let d = tmpdir();
        let r = d.path();
        write(r, "package.json", r#"{"name":"shop","scripts":{"dev":"concurrently \"npm:dev:*\"","test":"vitest"}}"#);
        write(r, "client/package.json", r#"{"scripts":{"dev":"vite"},"dependencies":{"react":"18.3.1"}}"#);
        write(r, "server/requirements.txt", "fastapi==0.115.0\n");
        write(r, ".env.example", "# Settings\nDATABASE_URL=\nexport JWT_SECRET=change-me\nPORT=3000\n");
        write(r, ".env", "JWT_SECRET=real-secret-value\n");
        write(r, "README.md", "# Shop\nRun npm run dev.\n");
        write(r, "client/src/App.jsx", "export default function App() { return null; }\n");
        write(r, "server/main.py", "def create_app():\n    pass\n");

        let c = collect(r, "Shop");
        assert_eq!(c.project_name, "Shop");
        assert!(c.existing.is_none());
        assert_eq!(c.env_vars, vec!["DATABASE_URL", "JWT_SECRET", "PORT"]);
        assert_eq!(c.scripts.get("client/package.json: dev").map(String::as_str), Some("vite"));
        assert_eq!(c.scripts.get("package.json: test").map(String::as_str), Some("vitest"));
        let mpaths: Vec<&str> = c.manifests.iter().map(|m| m.path.as_str()).collect();
        assert_eq!(mpaths[..2], [".env.example", "package.json"]);
        assert!(mpaths.contains(&"server/requirements.txt"));
        assert!(c.readme.unwrap().contains("npm run dev"));
        assert!(c.code_map.contains("client/src/App.jsx"));
        assert!(c.layout.contains("client/ (2 files)"));
        assert!(c.prompt.contains("## How to run") && c.prompt.contains("<<<FILE path=\"FORGE.md\">>>"));
        assert!(!c.prompt.contains("real-secret-value"), "never send .env values");
        assert!(c.languages.iter().any(|(l, _)| l == "JavaScript"));
    }

    #[test]
    fn mentions_existing_forge_md() {
        let d = tmpdir();
        write(d.path(), "FORGE.md", "# FORGE.md\n## Stack\nOld\n");
        let c = collect(d.path(), "x");
        assert!(c.existing.is_some());
        assert!(c.prompt.contains("A FORGE.md already exists"));
    }
}
