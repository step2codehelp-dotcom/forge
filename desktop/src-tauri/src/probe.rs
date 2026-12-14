//! One GET to the user's app on this computer, for the agent's run-the-app check: the agent starts the
//! app, then asks whether its page and API routes answer, and with which status. Only local addresses.

use std::time::{Duration, Instant};

use serde::Serialize;

use crate::error::{Error, Result};

const MAX_BODY: usize = 4000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    /// None when nothing answered (not started yet, crashed, wrong port).
    pub status: Option<u16>,
    pub content_type: Option<String>,
    /// The start of the answer.
    pub body: String,
    pub error: Option<String>,
    pub ms: u64,
}

/// http(s) on localhost, 127.0.0.1 or [::1] only: the agent never probes other machines.
pub fn is_local_url(url: &str) -> bool {
    let Ok(u) = reqwest::Url::parse(url) else { return false };
    if u.scheme() != "http" && u.scheme() != "https" {
        return false;
    }
    if !u.username().is_empty() || u.password().is_some() {
        return false;
    }
    matches!(u.host_str(), Some("localhost") | Some("127.0.0.1") | Some("[::1]") | Some("::1"))
}

fn cut(s: &str, n: usize) -> String {
    if s.len() <= n {
        return s.to_string();
    }
    let mut end = n;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    s[..end].to_string()
}

#[tauri::command]
pub async fn app_probe(url: String, timeout_ms: Option<u64>) -> Result<Probe> {
    if !is_local_url(&url) {
        return Err(Error::invalid("Forge only checks addresses on this computer (http://localhost)."));
    }
    let t = Duration::from_millis(timeout_ms.unwrap_or(5000).clamp(300, 30_000));
    let client = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(t)
        .timeout(t)
        .redirect(reqwest::redirect::Policy::limited(3))
        .build()
        .map_err(|e| Error::internal(e.to_string()))?;
    let start = Instant::now();
    let res = client.get(&url).header("Accept", "text/html,application/json;q=0.9,*/*;q=0.8").send().await;
    let ms = start.elapsed().as_millis() as u64;
    Ok(match res {
        Ok(r) => {
            let status = r.status().as_u16();
            let content_type = r.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).map(str::to_string);
            let body = r.text().await.unwrap_or_default();
            Probe { status: Some(status), content_type, body: cut(&body, MAX_BODY), error: None, ms }
        }
        Err(e) => Probe { status: None, content_type: None, body: String::new(), error: Some(e.to_string()), ms },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_addresses() {
        for ok in ["http://localhost:5173/", "http://127.0.0.1:8000/api/items", "http://[::1]:3000", "https://localhost:8443/x"] {
            assert!(is_local_url(ok), "{ok}");
        }
        for bad in [
            "http://example.com/",
            "http://192.168.1.5:8000/",
            "http://localhost.evil.com/",
            "file:///C:/x",
            "ftp://localhost/",
            "http://user:pw@localhost:8000/",
            "localhost:8000",
            "",
        ] {
            assert!(!is_local_url(bad), "{bad}");
        }
    }

    #[test]
    fn cut_keeps_whole_characters() {
        assert_eq!(cut("abc", 10), "abc");
        assert_eq!(cut("ééé", 3), "é");
    }

    #[tokio::test]
    async fn answers_and_silence() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let _ = s.read(&mut buf);
            let body = "{\"detail\":\"boom\"}";
            let msg = format!("HTTP/1.1 500 Internal Server Error\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            let _ = s.write_all(msg.as_bytes());
        });
        let p = app_probe(format!("http://127.0.0.1:{port}/api/items"), Some(3000)).await.unwrap();
        assert_eq!(p.status, Some(500));
        assert_eq!(p.body, "{\"detail\":\"boom\"}");
        assert!(p.content_type.unwrap().starts_with("application/json"));
        // Nothing listens on this port now.
        let free = { let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); l.local_addr().unwrap().port() };
        let q = app_probe(format!("http://127.0.0.1:{free}/"), Some(1000)).await.unwrap();
        assert_eq!(q.status, None);
        assert!(q.error.is_some());
        assert!(app_probe("http://example.com/".into(), None).await.is_err());
    }
}
