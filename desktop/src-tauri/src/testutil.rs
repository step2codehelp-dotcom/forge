//! Test helpers. Temporary folders don't go under %TEMP%: %TEMP% sits inside AppData, which Forge
//! refuses as a project folder on purpose.

use std::path::{Path, PathBuf};

pub fn tmpdir() -> tempfile::TempDir {
    let base = test_base();
    std::fs::create_dir_all(&base).unwrap();
    tempfile::Builder::new().prefix("t").tempdir_in(base).unwrap()
}

/// Where test folders go. They must not sit inside a Git checkout: gitops uses a parent
/// repository when it finds one, so test projects inside a checkout of Forge would all share
/// Forge's own repository. When the sources are in a checkout, use a folder next to it
/// (`forge-test-tmp` beside `forge`); otherwise `target/test-tmp`.
fn test_base() -> PathBuf {
    // Plain paths only: a canonical \\?\C:\ path wouldn't compare equal to the C:\ paths gitops gets.
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    match manifest.ancestors().find(|a| a.join(".git").exists()) {
        Some(checkout) => {
            let name = checkout.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            checkout.parent().unwrap_or(checkout).join(format!("{name}-test-tmp"))
        }
        None => manifest.join("target").join("test-tmp"),
    }
}

pub fn write(root: &Path, rel: &str, content: &str) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, content).unwrap();
}
