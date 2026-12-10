//! Secrets in Windows Credential Manager (plan section 5, task 38), never in files or
//! localStorage.
//!
//! Names have a namespace:
//! * `session:<name>` - the login refresh token and similar. The webview may read these back.
//! * `provider:<id>` - a key for a local or self-hosted AI server (for example an
//!   OpenAI-compatible URL behind a key). Write-only from the webview: only the last 4
//!   characters ever come back, and Rust adds the key to requests itself.
//!
//! Provider keys for Forge Cloud and "My key" still live encrypted on the Forge server (plan 7.1);
//! this store is only for what the desktop app must hold itself.

use crate::error::{Error, Result};

pub const SERVICE: &str = "Forge";
const MAX_SECRET: usize = 8_192;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Space {
    Session,
    Provider,
}

/// Check a name such as `session:refresh` or `provider:lmstudio`.
pub fn parse_name(name: &str) -> Result<Space> {
    let (space, rest) = name.split_once(':').ok_or_else(|| Error::invalid("Secret names look like session:name or provider:name."))?;
    let ok = !rest.is_empty()
        && rest.len() <= 64
        && rest.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
    if !ok {
        return Err(Error::invalid("Use letters, digits, '.', '_' or '-' in secret names (at most 64)."));
    }
    match space {
        "session" => Ok(Space::Session),
        "provider" => Ok(Space::Provider),
        _ => Err(Error::invalid("Secret names start with session: or provider:.")),
    }
}

pub fn last4(secret: &str) -> String {
    let chars: Vec<char> = secret.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

fn entry(name: &str) -> Result<keyring::Entry> {
    Ok(keyring::Entry::new(SERVICE, name)?)
}

pub fn set(name: &str, value: &str) -> Result<String> {
    parse_name(name)?;
    if value.is_empty() {
        return Err(Error::invalid("The secret is empty."));
    }
    if value.len() > MAX_SECRET {
        return Err(Error::too_large("The secret is too long."));
    }
    entry(name)?.set_password(value)?;
    Ok(last4(value))
}

/// Read a secret. Only `session:` names may be read by the webview; Rust code that needs a
/// provider key calls `get_for_rust`.
pub fn get_for_webview(name: &str) -> Result<Option<String>> {
    match parse_name(name)? {
        Space::Session => get_for_rust(name),
        Space::Provider => Err(Error::forbidden("Provider keys never leave Windows Credential Manager.")),
    }
}

pub fn get_for_rust(name: &str) -> Result<Option<String>> {
    parse_name(name)?;
    match entry(name)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn delete(name: &str) -> Result<bool> {
    parse_name(name)?;
    match entry(name)?.delete_credential() {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(e.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_last4() {
        assert_eq!(parse_name("session:refresh").unwrap(), Space::Session);
        assert_eq!(parse_name("provider:lm-studio.local").unwrap(), Space::Provider);
        for bad in ["refresh", "other:x", "session:", "session:a b", "provider:x/y", &format!("session:{}", "a".repeat(65))] {
            assert!(parse_name(bad).is_err(), "{bad}");
        }
        assert_eq!(last4("sk-abcdef1234"), "1234");
        assert_eq!(last4("ab"), "ab");
        assert!(get_for_webview("provider:x").is_err());
    }

    /// Writes to the real Windows Credential Manager, then removes the entry.
    /// Run with: cargo test -- --ignored keychain
    #[test]
    #[ignore]
    fn round_trip_in_credential_manager() {
        let name = format!("session:forge-test-{}", uuid::Uuid::new_v4().simple());
        assert_eq!(get_for_webview(&name).unwrap(), None);
        assert_eq!(set(&name, "token-value-9876").unwrap(), "9876");
        assert_eq!(get_for_webview(&name).unwrap().as_deref(), Some("token-value-9876"));
        assert!(delete(&name).unwrap());
        assert_eq!(get_for_webview(&name).unwrap(), None);
        assert!(!delete(&name).unwrap());
    }
}
