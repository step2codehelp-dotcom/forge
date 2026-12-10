//! Code map (plan section 10, task 42): tree-sitter lists every JavaScript, TypeScript and
//! Python file with its functions, classes and exports. The compact text form is what gets sent
//! with requests; the structured form is there for the UI.

use std::path::Path;

use serde::Serialize;
use tree_sitter::{Language, Node, Parser};

use crate::importer;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClassInfo {
    pub name: String,
    pub methods: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FileMap {
    pub path: String,
    pub language: &'static str,
    pub lines: usize,
    pub exports: Vec<String>,
    /// `name(params)`
    pub functions: Vec<String>,
    pub classes: Vec<ClassInfo>,
    /// TypeScript interfaces, type aliases and enums.
    pub types: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeMap {
    pub files: Vec<FileMap>,
    /// Files the map lists by name only (JSON, CSS, Markdown ...).
    pub other_files: Vec<String>,
    /// The compact text form sent with requests.
    pub text: String,
    pub truncated: bool,
    pub approx_tokens: usize,
}

pub const DEFAULT_MAX_CHARS: usize = 32_000;

pub fn language_for(path: &str) -> Option<(&'static str, Language)> {
    let ext = path.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase())?;
    match ext.as_str() {
        "js" | "mjs" | "cjs" | "jsx" => Some(("javascript", tree_sitter_javascript::LANGUAGE.into())),
        "ts" | "mts" | "cts" => Some(("typescript", tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into())),
        "tsx" => Some(("tsx", tree_sitter_typescript::LANGUAGE_TSX.into())),
        "py" | "pyi" => Some(("python", tree_sitter_python::LANGUAGE.into())),
        _ => None,
    }
}

/// Map one source file. None when the language is not supported.
pub fn map_source(path: &str, src: &str) -> Option<FileMap> {
    let (lang_name, lang) = language_for(path)?;
    let mut parser = Parser::new();
    parser.set_language(&lang).ok()?;
    let tree = parser.parse(src, None)?;
    let mut fm = FileMap {
        path: path.to_string(),
        language: lang_name,
        lines: importer::bytecount_lines(src.as_bytes()),
        ..Default::default()
    };
    let bytes = src.as_bytes();
    let root = tree.root_node();
    let mut cur = root.walk();
    for child in root.named_children(&mut cur) {
        if lang_name == "python" {
            py_item(child, bytes, &mut fm);
        } else {
            js_item(child, bytes, &mut fm, false);
        }
    }
    dedupe(&mut fm.exports);
    Some(fm)
}

fn text<'a>(n: Node<'_>, src: &'a [u8]) -> &'a str {
    n.utf8_text(src).unwrap_or("")
}

fn field_text<'a>(n: Node<'_>, field: &str, src: &'a [u8]) -> Option<&'a str> {
    n.child_by_field_name(field).map(|c| text(c, src))
}

/// Parameters on one line, at most 80 characters.
fn params(n: Node<'_>, src: &[u8]) -> String {
    let raw = n
        .child_by_field_name("parameters")
        .map(|p| text(p, src).to_string())
        .or_else(|| n.child_by_field_name("parameter").map(|p| format!("({})", text(p, src))))
        .unwrap_or_else(|| "()".into());
    let one = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() > 80 {
        format!("{}…)", one.chars().take(78).collect::<String>())
    } else {
        one
    }
}

fn dedupe(v: &mut Vec<String>) {
    let mut seen = std::collections::HashSet::new();
    v.retain(|x| seen.insert(x.clone()));
}

const FN_VALUES: &[&str] = &["arrow_function", "function_expression", "function", "generator_function"];

fn js_item(n: Node<'_>, src: &[u8], fm: &mut FileMap, exported: bool) {
    match n.kind() {
        "function_declaration" | "generator_function_declaration" | "function_signature" => {
            if let Some(name) = field_text(n, "name", src) {
                fm.functions.push(format!("{name}{}", params(n, src)));
                if exported {
                    fm.exports.push(name.to_string());
                }
            }
        }
        "class_declaration" | "abstract_class_declaration" | "class" => {
            let name = field_text(n, "name", src).unwrap_or("(anonymous)").to_string();
            let mut methods = Vec::new();
            if let Some(body) = n.child_by_field_name("body") {
                let mut c = body.walk();
                for m in body.named_children(&mut c) {
                    if matches!(m.kind(), "method_definition" | "method_signature" | "abstract_method_signature") {
                        if let Some(mn) = field_text(m, "name", src) {
                            if mn != "constructor" {
                                methods.push(mn.to_string());
                            }
                        }
                    }
                }
            }
            if exported && name != "(anonymous)" {
                fm.exports.push(name.clone());
            }
            fm.classes.push(ClassInfo { name, methods });
        }
        "lexical_declaration" | "variable_declaration" => {
            let mut c = n.walk();
            for d in n.named_children(&mut c) {
                if d.kind() != "variable_declarator" {
                    continue;
                }
                let Some(name) = field_text(d, "name", src) else { continue };
                match d.child_by_field_name("value") {
                    Some(v) if FN_VALUES.contains(&v.kind()) => {
                        fm.functions.push(format!("{name}{}", params(v, src)));
                    }
                    Some(v) if v.kind() == "class" => {
                        let mut ci = ClassInfo { name: name.to_string(), methods: vec![] };
                        if let Some(body) = v.child_by_field_name("body") {
                            let mut bc = body.walk();
                            for m in body.named_children(&mut bc) {
                                if m.kind() == "method_definition" {
                                    if let Some(mn) = field_text(m, "name", src) {
                                        ci.methods.push(mn.to_string());
                                    }
                                }
                            }
                        }
                        fm.classes.push(ci);
                    }
                    _ => {}
                }
                if exported {
                    fm.exports.push(name.to_string());
                }
            }
        }
        "interface_declaration" | "type_alias_declaration" | "enum_declaration" | "module" | "internal_module" => {
            if let Some(name) = field_text(n, "name", src) {
                fm.types.push(name.to_string());
                if exported {
                    fm.exports.push(name.to_string());
                }
            }
        }
        "ambient_declaration" => {
            let mut c = n.walk();
            for ch in n.named_children(&mut c) {
                js_item(ch, src, fm, exported);
            }
        }
        "export_statement" => {
            let full = text(n, src);
            let is_default = full.trim_start().starts_with("export default");
            if is_default {
                fm.exports.push("default".into());
            }
            if let Some(decl) = n.child_by_field_name("declaration") {
                js_item(decl, src, fm, !is_default);
            }
            if let Some(v) = n.child_by_field_name("value") {
                if v.kind() == "class" || FN_VALUES.contains(&v.kind()) {
                    js_item(v, src, fm, false);
                }
            }
            let mut c = n.walk();
            for ch in n.named_children(&mut c) {
                if ch.kind() == "export_clause" {
                    let mut cc = ch.walk();
                    for spec in ch.named_children(&mut cc) {
                        if spec.kind() == "export_specifier" {
                            let shown = field_text(spec, "alias", src).or_else(|| field_text(spec, "name", src));
                            if let Some(s) = shown {
                                fm.exports.push(s.to_string());
                            }
                        }
                    }
                }
                if ch.kind() == "namespace_export" {
                    fm.exports.push(text(ch, src).to_string());
                }
            }
            if full.contains('*') && n.child_by_field_name("declaration").is_none() && !full.contains(" as ") {
                if let Some(source) = field_text(n, "source", src) {
                    fm.exports.push(format!("* from {source}"));
                }
            }
        }
        "expression_statement" => {
            // CommonJS: module.exports = {...} / exports.name = ...
            let Some(a) = n.named_child(0).filter(|a| a.kind() == "assignment_expression") else { return };
            let left = field_text(a, "left", src).unwrap_or("");
            if left == "module.exports" {
                match a.child_by_field_name("right") {
                    Some(obj) if obj.kind() == "object" => {
                        let mut c = obj.walk();
                        for p in obj.named_children(&mut c) {
                            match p.kind() {
                                "shorthand_property_identifier" => fm.exports.push(text(p, src).to_string()),
                                "pair" | "method_definition" => {
                                    if let Some(k) = field_text(p, "key", src).or_else(|| field_text(p, "name", src)) {
                                        fm.exports.push(k.to_string());
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                    Some(r) => {
                        if FN_VALUES.contains(&r.kind()) {
                            fm.functions.push(format!("module.exports{}", params(r, src)));
                        }
                        fm.exports.push("module.exports".into());
                    }
                    None => {}
                }
            } else if let Some(name) = left.strip_prefix("exports.").or_else(|| left.strip_prefix("module.exports.")) {
                if let Some(r) = a.child_by_field_name("right").filter(|r| FN_VALUES.contains(&r.kind())) {
                    fm.functions.push(format!("{name}{}", params(r, src)));
                }
                fm.exports.push(name.to_string());
            }
        }
        _ => {}
    }
}

fn py_item(n: Node<'_>, src: &[u8], fm: &mut FileMap) {
    match n.kind() {
        "function_definition" => {
            if let Some(name) = field_text(n, "name", src) {
                let is_async = text(n, src).trim_start().starts_with("async");
                fm.functions.push(format!("{}{name}{}", if is_async { "async " } else { "" }, params(n, src)));
            }
        }
        "class_definition" => {
            let name = field_text(n, "name", src).unwrap_or("?").to_string();
            let mut methods = Vec::new();
            if let Some(body) = n.child_by_field_name("body") {
                let mut c = body.walk();
                for m in body.named_children(&mut c) {
                    let def = if m.kind() == "decorated_definition" { m.child_by_field_name("definition") } else { Some(m) };
                    if let Some(d) = def.filter(|d| d.kind() == "function_definition") {
                        if let Some(mn) = field_text(d, "name", src) {
                            methods.push(mn.to_string());
                        }
                    }
                }
            }
            fm.classes.push(ClassInfo { name, methods });
        }
        "decorated_definition" => {
            if let Some(d) = n.child_by_field_name("definition") {
                py_item(d, src, fm);
            }
        }
        "expression_statement" => {
            // __all__ = ["a", "b"]
            let Some(a) = n.named_child(0).filter(|a| a.kind() == "assignment") else { return };
            if field_text(a, "left", src) != Some("__all__") {
                return;
            }
            if let Some(list) = a.child_by_field_name("right") {
                let mut c = list.walk();
                for s in list.named_children(&mut c) {
                    if s.kind() == "string" {
                        let t = text(s, src).trim_matches(|ch| ch == '"' || ch == '\'');
                        fm.exports.push(t.to_string());
                    }
                }
            }
        }
        _ => {}
    }
}

fn cap(v: &[String], n: usize) -> String {
    if v.len() > n {
        format!("{} … (+{} more)", v[..n].join(", "), v.len() - n)
    } else {
        v.join(", ")
    }
}

/// The compact text for one file.
pub fn render(fm: &FileMap) -> String {
    let mut s = format!("{} ({} lines)\n", fm.path, fm.lines);
    if !fm.exports.is_empty() {
        s.push_str(&format!("  exports: {}\n", cap(&fm.exports, 30)));
    }
    if !fm.functions.is_empty() {
        s.push_str(&format!("  functions: {}\n", cap(&fm.functions, 40)));
    }
    for c in fm.classes.iter().take(20) {
        if c.methods.is_empty() {
            s.push_str(&format!("  class {}\n", c.name));
        } else {
            s.push_str(&format!("  class {}: {}\n", c.name, cap(&c.methods, 30)));
        }
    }
    if !fm.types.is_empty() {
        s.push_str(&format!("  types: {}\n", cap(&fm.types, 30)));
    }
    s
}

/// Build the map for a project folder using the import rules.
pub fn build(root: &Path, max_chars: usize) -> CodeMap {
    let (entries, _) = importer::walk_files(root);
    let mut files = Vec::new();
    let mut other = Vec::new();
    for e in entries {
        if language_for(&e.path).is_some() {
            if let Ok(src) = std::fs::read_to_string(importer::abs(root, &e.path)) {
                if let Some(fm) = map_source(&e.path, &src) {
                    files.push(fm);
                    continue;
                }
            }
        }
        other.push(e.path);
    }
    let max_chars = max_chars.clamp(2_000, 400_000);
    let mut text = String::from("# Code map\n");
    let mut truncated = false;
    let mut names_only = Vec::new();
    for fm in &files {
        let block = render(fm);
        if text.len() + block.len() > max_chars {
            truncated = true;
            names_only.push(fm.path.clone());
        } else {
            text.push_str(&block);
        }
    }
    if !names_only.is_empty() {
        text.push_str(&format!("\n# More source files (names only)\n{}\n", names_only.join(", ")));
    }
    if !other.is_empty() {
        let line = format!("\n# Other files\n{}\n", other.join(", "));
        if text.len() + line.len() > max_chars + 4_000 {
            truncated = true;
            text.push_str(&format!("\n# Other files\n{} files (not listed)\n", other.len()));
        } else {
            text.push_str(&line);
        }
    }
    let approx_tokens = text.len() / 4;
    CodeMap { files, other_files: other, text, truncated, approx_tokens }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::{tmpdir, write};

    #[test]
    fn javascript_functions_classes_exports() {
        let src = r#"
import x from './x.js';
export function createApp(config, { port = 3000 } = {}) { return 1; }
function helper(a) {}
export const add = (a, b) => a + b;
const local = function (q) {};
export default class Router {
  constructor() {}
  get(path) {}
  post(path) {}
  #secret() {}
}
class Hidden { run() {} }
export { helper, local as renamed };
export * from './more.js';
export const VERSION = '1.0';
"#;
        let fm = map_source("src/app.js", src).unwrap();
        assert_eq!(fm.language, "javascript");
        let f = fm.functions.join(" | ");
        assert!(f.contains("createApp(config, { port = 3000 } = {})"), "{f}");
        assert!(f.contains("helper(a)") && f.contains("add(a, b)") && f.contains("local(q)"), "{f}");
        let router = fm.classes.iter().find(|c| c.name == "Router").unwrap();
        assert_eq!(router.methods, vec!["get", "post", "#secret"]);
        assert!(fm.classes.iter().any(|c| c.name == "Hidden" && c.methods == vec!["run"]));
        for e in ["createApp", "add", "default", "helper", "renamed", "VERSION"] {
            assert!(fm.exports.contains(&e.to_string()), "missing export {e}: {:?}", fm.exports);
        }
        assert!(fm.exports.iter().any(|e| e.starts_with("* from")), "{:?}", fm.exports);
        assert!(!fm.exports.contains(&"Hidden".to_string()));
    }

    #[test]
    fn commonjs_exports() {
        let src = "function a() {}\nfunction b() {}\nmodule.exports = { a, b, c: 1 };\nexports.d = function (x) {};\n";
        let fm = map_source("lib/index.cjs", src).unwrap();
        for e in ["a", "b", "c", "d"] {
            assert!(fm.exports.contains(&e.to_string()), "{e}: {:?}", fm.exports);
        }
        assert!(fm.functions.iter().any(|f| f == "d(x)"));
    }

    #[test]
    fn typescript_and_tsx() {
        let ts = r#"
export interface User { id: string }
export type Id = string;
export enum Role { Admin, User }
export abstract class Repo<T> { abstract find(id: Id): T; save(x: T): void {} }
export async function load(id: Id): Promise<User> { return {} as User; }
declare function external(x: number): void;
"#;
        let fm = map_source("src/model.ts", ts).unwrap();
        assert_eq!(fm.language, "typescript");
        assert_eq!(fm.types, vec!["User", "Id", "Role"]);
        assert!(fm.functions.iter().any(|f| f.starts_with("load(id: Id)")), "{:?}", fm.functions);
        assert!(fm.functions.iter().any(|f| f.starts_with("external")), "{:?}", fm.functions);
        let repo = fm.classes.iter().find(|c| c.name == "Repo").unwrap();
        assert!(repo.methods.contains(&"find".to_string()) && repo.methods.contains(&"save".to_string()), "{:?}", repo.methods);
        for e in ["User", "Id", "Role", "Repo", "load"] {
            assert!(fm.exports.contains(&e.to_string()), "{e}: {:?}", fm.exports);
        }

        let tsx = "export default function App({ title }: { title: string }) { return <div>{title}</div>; }\nexport const Button = () => <button/>;\n";
        let fm = map_source("src/App.tsx", tsx).unwrap();
        assert_eq!(fm.language, "tsx");
        assert!(fm.functions.iter().any(|f| f.starts_with("App(")), "{:?}", fm.functions);
        assert!(fm.functions.iter().any(|f| f.starts_with("Button(")));
        assert!(fm.exports.contains(&"default".to_string()) && fm.exports.contains(&"Button".to_string()));
    }

    #[test]
    fn python_defs_classes_and_all() {
        let py = r#"
__all__ = ["create_app", "Service"]

def create_app(config=None):
    pass

async def fetch(url: str) -> bytes:
    pass

@dataclass
class Service:
    def __init__(self):
        pass
    @property
    def name(self):
        return "x"
    async def run(self, n: int):
        pass

@app.get("/health")
def health():
    return {"ok": True}
"#;
        let fm = map_source("app/main.py", py).unwrap();
        assert_eq!(fm.language, "python");
        assert!(fm.functions.contains(&"create_app(config=None)".to_string()), "{:?}", fm.functions);
        assert!(fm.functions.iter().any(|f| f.starts_with("async fetch(url: str)")), "{:?}", fm.functions);
        assert!(fm.functions.contains(&"health()".to_string()));
        let s = &fm.classes[0];
        assert_eq!(s.name, "Service");
        assert_eq!(s.methods, vec!["__init__", "name", "run"]);
        assert_eq!(fm.exports, vec!["create_app", "Service"]);
    }

    #[test]
    fn build_map_for_a_folder() {
        let d = tmpdir();
        write(d.path(), "src/a.js", "export function a() {}\n");
        write(d.path(), "server/b.py", "def b():\n    pass\n");
        write(d.path(), "package.json", "{}");
        write(d.path(), "node_modules/x/index.js", "export function hidden() {}");
        let map = build(d.path(), DEFAULT_MAX_CHARS);
        assert_eq!(map.files.len(), 2);
        assert_eq!(map.other_files, vec!["package.json"]);
        assert!(map.text.contains("src/a.js (1 lines)\n  exports: a\n  functions: a()"), "{}", map.text);
        assert!(map.text.contains("server/b.py"));
        assert!(!map.text.contains("hidden"));
        assert!(!map.truncated);
    }

    #[test]
    fn long_maps_are_truncated_to_names() {
        let d = tmpdir();
        for i in 0..200 {
            write(d.path(), &format!("src/f{i:03}.js"), &format!("export function fn{i}(alpha, beta, gamma) {{}}\nexport class C{i} {{ m() {{}} }}\n"));
        }
        let map = build(d.path(), 2_000);
        assert!(map.truncated);
        assert!(map.text.contains("# More source files (names only)"));
        assert!(map.text.len() < 2_000 + 6_000);
    }

    #[test]
    fn unsupported_files_are_skipped() {
        assert!(map_source("style.css", "a{}").is_none());
        assert!(map_source("README", "x").is_none());
    }
}
