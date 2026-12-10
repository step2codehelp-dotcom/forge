//! Test helpers. Temporary folders go under `target/test-tmp`, not %TEMP%: %TEMP% sits inside
//! AppData, which Forge refuses as a project folder on purpose.

use std::path::{Path, PathBuf};

pub fn tmpdir() -> tempfile::TempDir {
    let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join("test-tmp");
    std::fs::create_dir_all(&base).unwrap();
    tempfile::Builder::new().prefix("t").tempdir_in(base).unwrap()
}

pub fn write(root: &Path, rel: &str, content: &str) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, content).unwrap();
}
