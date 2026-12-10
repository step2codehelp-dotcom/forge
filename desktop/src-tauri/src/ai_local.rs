//! Local AI called from Rust (plan 7.1 and 7.3, task 37). The webview never calls Ollama
//! itself, so there is no CORS problem and no need for OLLAMA_ORIGINS.
//!
//! Two kinds of server:
//! * `ollama` - Ollama's own API (`/api/chat`, `/api/tags`), default http://127.0.0.1:11434.
//! * `openai` - any OpenAI-compatible server (LM Studio, vLLM, llama.cpp, an internal gateway):
//!   `/chat/completions` and `/models` under the base URL. An optional key is read from Windows
//!   Credential Manager (`provider:<name>`) and never passes through the webview.
//!   The same path calls cloud providers' OpenAI-compatible APIs for "My keys" kept on this PC
//!   (task 38); `source` then names the provider in labels and messages.
//!
//! Events use the same shapes as the backend's /api/ai/stream, and errors use the gateway's
//! codes (plan 7.2), so the agent engine can pause and resume the same way in every mode.

use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::State;

use crate::error::{Error, Result};
use crate::keychain;
use crate::state::AppState;

pub const DEFAULT_OLLAMA: &str = "http://127.0.0.1:11434";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AiEvent {
    Start { label: String },
    Delta { text: String },
    Done { stop_reason: String, usage: Usage },
    Error { code: String, message: String },
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Usage {
    #[serde(rename = "in")]
    pub input: u64,
    #[serde(rename = "out")]
    pub output: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalChatIn {
    /// Lets `local_ai_cancel` stop this stream.
    pub stream_id: String,
    /// "ollama" (default) or "openai".
    #[serde(default)]
    pub kind: Option<String>,
    pub base_url: Option<String>,
    pub model: String,
    pub messages: Vec<ChatMessage>,
    /// Ollama options (num_ctx, temperature ...) or extra OpenAI body fields.
    #[serde(default)]
    pub options: Option<Value>,
    /// Name of a key in Credential Manager, e.g. "provider:lmstudio".
    pub key_name: Option<String>,
    pub max_tokens: Option<u32>,
    /// Who is called, for the label and error messages, e.g. "OpenAI" for a key kept on this PC.
    /// Without it: "Ollama", or "Your server" / "The local server".
    #[serde(default)]
    pub source: Option<String>,
}

/// Check and tidy a base URL. Only http and https.
pub fn clean_base(url: Option<&str>, kind: &str) -> Result<String> {
    let raw = url.map(str::trim).filter(|u| !u.is_empty()).unwrap_or(if kind == "ollama" { DEFAULT_OLLAMA } else { "" });
    if raw.is_empty() {
        return Err(Error::invalid("Enter the server's URL, for example http://127.0.0.1:1234/v1."));
    }
    let parsed = reqwest::Url::parse(raw).map_err(|_| Error::invalid(format!("Not a valid URL: {raw}")))?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(Error::invalid("The URL must start with http:// or https://."));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(Error::invalid("Don't put a user name or password in the URL; save a key instead."));
    }
    Ok(raw.trim_end_matches('/').to_string())
}

fn is_local(base: &str) -> bool {
    reqwest::Url::parse(base)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_string()))
        .map(|h| h == "localhost" || h == "127.0.0.1" || h == "[::1]" || h == "::1" || h.ends_with(".localhost"))
        .unwrap_or(false)
}

fn client(base: &str, timeout: Option<Duration>) -> Result<reqwest::Client> {
    let mut b = reqwest::Client::builder().connect_timeout(Duration::from_secs(10));
    if let Some(t) = timeout {
        b = b.timeout(t);
    }
    if is_local(base) {
        b = b.no_proxy();
    }
    b.build().map_err(|e| Error::internal(e.to_string()))
}

fn kind_of(k: Option<&str>) -> Result<&'static str> {
    match k.unwrap_or("ollama") {
        "ollama" => Ok("ollama"),
        "openai" => Ok("openai"),
        _ => Err(Error::invalid("kind must be ollama or openai.")),
    }
}

/// Map an HTTP failure to the gateway's error codes, with a message a person can act on.
pub fn classify(status: u16, body: &str, kind: &str, model: &str) -> (String, String) {
    classify_for(status, body, kind, model, None)
}

/// `classify`, naming the provider (`source`, e.g. "OpenAI") instead of "the local server".
pub fn classify_for(status: u16, body: &str, kind: &str, model: &str, source: Option<&str>) -> (String, String) {
    let detail = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| {
            v.get("error")
                .map(|e| e.get("message").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| e.as_str().map(str::to_string).unwrap_or_else(|| e.to_string())))
        })
        .unwrap_or_else(|| body.chars().take(200).collect());
    let who = source.unwrap_or(if kind == "ollama" { "Ollama" } else { "The local server" });
    let lower = detail.to_ascii_lowercase();
    let out_of_credit = lower.contains("quota") || lower.contains("credit") || lower.contains("billing") || lower.contains("balance");
    let (code, msg) = match status {
        404 if kind == "ollama" || lower.contains("model") => (
            "model_not_found",
            if kind == "ollama" { format!("Ollama doesn't have the model \"{model}\". Run: ollama pull {model}") } else { format!("{who} doesn't have the model \"{model}\".") },
        ),
        401 | 403 => ("auth_failed", format!("{who} refused the request. Check the saved key.")),
        402 => ("quota_exceeded", format!("{who} says this account has no credit left.")),
        429 if out_of_credit => ("quota_exceeded", format!("{who} says the quota for this key is used up.")),
        429 => ("rate_limited", format!("{who} is busy. Try again in a moment.")),
        400 | 413 | 500 if lower.contains("context") || lower.contains("too long") || lower.contains("tokens") => {
            ("context_too_long", "The conversation is too long for this model.".to_string())
        }
        _ => ("provider_down", format!("{who} returned {status}.")),
    };
    let msg = if detail.is_empty() || code == "model_not_found" { msg } else { format!("{msg} ({})", detail.chars().take(200).collect::<String>()) };
    (code.to_string(), msg)
}

fn network_error(kind: &str, base: &str, e: &reqwest::Error, source: Option<&str>) -> (String, String) {
    let who = source.unwrap_or(if kind == "ollama" { "Ollama" } else { "the local AI server" });
    if e.is_timeout() {
        ("network".into(), format!("{who} at {base} took too long to answer."))
    } else {
        let hint = if source.is_some() {
            " Check your internet connection."
        } else if kind == "ollama" {
            " Make sure Ollama is installed and running."
        } else {
            " Make sure the server is running."
        };
        ("network".into(), format!("Couldn't reach {who} at {base}.{hint}"))
    }
}

/// Some OpenAI-compatible servers reject `stream_options` (used to get token counts). When the
/// error names it, drop it so the request can be sent once more. Returns true if it was dropped.
pub fn drop_unsupported(body: &mut Value, status: u16, error_text: &str) -> bool {
    if (status == 400 || status == 422) && error_text.contains("stream_options") {
        if let Some(o) = body.as_object_mut() {
            return o.remove("stream_options").is_some();
        }
    }
    false
}

// --------------------------------------------------------------------------------- parsing

/// One line of Ollama's streamed /api/chat answer.
pub fn parse_ollama_line(line: &str) -> Vec<AiEvent> {
    let Ok(v) = serde_json::from_str::<Value>(line.trim()) else { return vec![] };
    if let Some(err) = v.get("error").and_then(Value::as_str) {
        return vec![AiEvent::Error { code: "provider_down".into(), message: format!("Ollama: {err}") }];
    }
    let mut out = Vec::new();
    if let Some(t) = v.pointer("/message/content").and_then(Value::as_str) {
        if !t.is_empty() {
            out.push(AiEvent::Delta { text: t.to_string() });
        }
    }
    if v.get("done").and_then(Value::as_bool) == Some(true) {
        let reason = match v.get("done_reason").and_then(Value::as_str) {
            Some("length") => "length",
            _ => "end",
        };
        out.push(AiEvent::Done {
            stop_reason: reason.into(),
            usage: Usage {
                input: v.get("prompt_eval_count").and_then(Value::as_u64).unwrap_or(0),
                output: v.get("eval_count").and_then(Value::as_u64).unwrap_or(0),
            },
        });
    }
    out
}

/// One `data:` line of an OpenAI-compatible stream. `usage` collects token counts.
pub fn parse_openai_line(line: &str, usage: &mut Usage, finish: &mut Option<String>) -> Vec<AiEvent> {
    let Some(data) = line.trim().strip_prefix("data:") else { return vec![] };
    let data = data.trim();
    if data == "[DONE]" {
        let reason = match finish.as_deref() {
            Some("length") => "length",
            Some("content_filter") => "refusal",
            _ => "end",
        };
        return vec![AiEvent::Done { stop_reason: reason.into(), usage: usage.clone() }];
    }
    let Ok(v) = serde_json::from_str::<Value>(data) else { return vec![] };
    if let Some(e) = v.get("error") {
        let msg = e.get("message").and_then(Value::as_str).unwrap_or("error").to_string();
        return vec![AiEvent::Error { code: "provider_down".into(), message: msg }];
    }
    if let Some(u) = v.get("usage").filter(|u| u.is_object()) {
        usage.input = u.get("prompt_tokens").and_then(Value::as_u64).unwrap_or(usage.input);
        usage.output = u.get("completion_tokens").and_then(Value::as_u64).unwrap_or(usage.output);
    }
    let mut out = Vec::new();
    if let Some(choice) = v.pointer("/choices/0") {
        if let Some(t) = choice.pointer("/delta/content").and_then(Value::as_str) {
            if !t.is_empty() {
                out.push(AiEvent::Delta { text: t.to_string() });
            }
        }
        if let Some(f) = choice.get("finish_reason").and_then(Value::as_str) {
            *finish = Some(f.to_string());
        }
    }
    out
}

// -------------------------------------------------------------------------------- commands

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel {
    pub name: String,
    pub size: Option<u64>,
    pub family: Option<String>,
    pub parameters: Option<String>,
    pub quantization: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalStatus {
    pub ok: bool,
    pub base_url: String,
    pub version: Option<String>,
    pub models: Vec<LocalModel>,
    pub error: Option<String>,
}

async fn auth_header(key_name: Option<&str>) -> Result<Option<String>> {
    match key_name {
        Some(name) => {
            let name = name.to_string();
            let key = tauri::async_runtime::spawn_blocking(move || keychain::get_for_rust(&name))
                .await
                .map_err(|e| Error::internal(e.to_string()))??;
            Ok(key.map(|k| format!("Bearer {k}")))
        }
        None => Ok(None),
    }
}

/// Is the local server running, and which models does it have?
#[tauri::command]
pub async fn local_ai_status(kind: Option<String>, base_url: Option<String>, key_name: Option<String>) -> Result<LocalStatus> {
    let kind = kind_of(kind.as_deref())?;
    let base = clean_base(base_url.as_deref(), kind)?;
    let http = client(&base, Some(Duration::from_secs(8)))?;
    let auth = auth_header(key_name.as_deref()).await?;
    let mut st = LocalStatus { ok: false, base_url: base.clone(), version: None, models: vec![], error: None };
    let fail = |st: &mut LocalStatus, e: &reqwest::Error| st.error = Some(network_error(kind, &base, e, None).1);
    if kind == "ollama" {
        match http.get(format!("{base}/api/version")).send().await {
            Ok(r) => st.version = r.json::<Value>().await.ok().and_then(|v| v.get("version").and_then(Value::as_str).map(str::to_string)),
            Err(e) => {
                fail(&mut st, &e);
                return Ok(st);
            }
        }
        match http.get(format!("{base}/api/tags")).send().await {
            Ok(r) if r.status().is_success() => {
                let v: Value = r.json().await.unwrap_or(Value::Null);
                for m in v.get("models").and_then(Value::as_array).cloned().unwrap_or_default() {
                    st.models.push(LocalModel {
                        name: m.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
                        size: m.get("size").and_then(Value::as_u64),
                        family: m.pointer("/details/family").and_then(Value::as_str).map(str::to_string),
                        parameters: m.pointer("/details/parameter_size").and_then(Value::as_str).map(str::to_string),
                        quantization: m.pointer("/details/quantization_level").and_then(Value::as_str).map(str::to_string),
                    });
                }
                st.ok = true;
            }
            Ok(r) => st.error = Some(format!("Ollama returned {}.", r.status())),
            Err(e) => fail(&mut st, &e),
        }
    } else {
        let mut req = http.get(format!("{base}/models"));
        if let Some(a) = &auth {
            req = req.header("Authorization", a);
        }
        match req.send().await {
            Ok(r) if r.status().is_success() => {
                let v: Value = r.json().await.unwrap_or(Value::Null);
                for m in v.get("data").and_then(Value::as_array).cloned().unwrap_or_default() {
                    if let Some(id) = m.get("id").and_then(Value::as_str) {
                        st.models.push(LocalModel { name: id.to_string(), size: None, family: None, parameters: None, quantization: None });
                    }
                }
                st.ok = true;
            }
            Ok(r) => {
                let code = r.status().as_u16();
                st.error = Some(classify(code, &r.text().await.unwrap_or_default(), kind, "").1);
            }
            Err(e) => fail(&mut st, &e),
        }
    }
    Ok(st)
}

/// Stream a chat answer from the local server to `on_event`. Resolves when the answer ends;
/// errors arrive as an `error` event (never as a crash), like the gateway.
#[tauri::command]
pub async fn local_ai_chat(state: State<'_, AppState>, req: LocalChatIn, on_event: Channel<AiEvent>) -> Result<()> {
    if req.stream_id.is_empty() || req.stream_id.len() > 100 {
        return Err(Error::invalid("stream_id is required."));
    }
    if req.messages.is_empty() || req.messages.len() > 400 {
        return Err(Error::invalid("Send between 1 and 400 messages."));
    }
    if req.model.trim().is_empty() || req.model.len() > 200 {
        return Err(Error::invalid("Choose a model."));
    }
    for m in &req.messages {
        if !["system", "user", "assistant"].contains(&m.role.as_str()) {
            return Err(Error::invalid("Message roles must be system, user or assistant."));
        }
    }
    let kind = kind_of(req.kind.as_deref())?;
    let base = clean_base(req.base_url.as_deref(), kind)?;
    let cancel = Arc::new(tokio::sync::Notify::new());
    state.streams().insert(req.stream_id.clone(), cancel.clone());
    let result = stream_chat(kind, &base, &req, &on_event, cancel).await;
    state.streams().remove(&req.stream_id);
    if let Err((code, message)) = result {
        let _ = on_event.send(AiEvent::Error { code, message });
    }
    Ok(())
}

#[tauri::command]
pub fn local_ai_cancel(state: State<'_, AppState>, stream_id: String) -> bool {
    match state.streams().get(&stream_id) {
        Some(n) => {
            n.notify_one();
            true
        }
        None => false,
    }
}

async fn stream_chat(
    kind: &str,
    base: &str,
    req: &LocalChatIn,
    events: &Channel<AiEvent>,
    cancel: Arc<tokio::sync::Notify>,
) -> std::result::Result<(), (String, String)> {
    let source = req.source.as_deref().map(str::trim).filter(|s| !s.is_empty() && s.len() <= 60);
    let http = client(base, None).map_err(|e| ("network".to_string(), e.message))?;
    let auth = auth_header(req.key_name.as_deref()).await.map_err(|e| ("auth_failed".to_string(), e.message))?;
    let (url, mut body) = if kind == "ollama" {
        let mut b = json!({ "model": req.model, "messages": req.messages, "stream": true });
        let mut opts = req.options.clone().filter(Value::is_object).unwrap_or_else(|| json!({}));
        if let Some(n) = req.max_tokens {
            opts["num_predict"] = json!(n);
        }
        if opts.as_object().map(|o| !o.is_empty()).unwrap_or(false) {
            b["options"] = opts;
        }
        (format!("{base}/api/chat"), b)
    } else {
        let mut b = json!({ "model": req.model, "messages": req.messages, "stream": true, "stream_options": { "include_usage": true } });
        if let Some(n) = req.max_tokens {
            b["max_tokens"] = json!(n);
        }
        (format!("{base}/chat/completions"), b)
    };
    if kind == "openai" {
        if let Some(extra) = req.options.as_ref().and_then(Value::as_object) {
            for (k, v) in extra {
                if ["model", "messages", "stream"].contains(&k.as_str()) {
                    continue;
                }
                // null removes a field Forge sends by default, for servers that reject it.
                if v.is_null() {
                    if let Some(o) = body.as_object_mut() {
                        o.remove(k);
                    }
                } else {
                    body[k] = v.clone();
                }
            }
        }
    }
    let mut retried = false;
    let resp = loop {
        let mut rq = http.post(&url).json(&body);
        if let Some(a) = &auth {
            rq = rq.header("Authorization", a);
        }
        let resp = tokio::select! {
            r = rq.send() => r.map_err(|e| network_error(kind, base, &e, source))?,
            _ = cancel.notified() => return Ok(()),
        };
        if resp.status().is_success() {
            break resp;
        }
        let status = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        if !retried && drop_unsupported(&mut body, status, &text) {
            retried = true;
            continue;
        }
        return Err(classify_for(status, &text, kind, &req.model, source));
    };
    let label = match source {
        Some(s) => format!("{s} · {}", req.model),
        None if kind == "ollama" => format!("Ollama · {}", req.model),
        None => format!("Your server · {}", req.model),
    };
    let _ = events.send(AiEvent::Start { label });

    let mut stream = resp.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    let mut usage = Usage::default();
    let mut finish = None;
    let mut done = false;
    loop {
        let chunk = tokio::select! {
            c = stream.next() => c,
            _ = cancel.notified() => {
                let _ = events.send(AiEvent::Done { stop_reason: "cancelled".into(), usage: usage.clone() });
                return Ok(());
            }
        };
        let Some(chunk) = chunk else { break };
        let chunk = chunk.map_err(|e| network_error(kind, base, &e, source))?;
        buf.extend_from_slice(&chunk);
        while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&line);
            let evs = if kind == "ollama" { parse_ollama_line(&line) } else { parse_openai_line(&line, &mut usage, &mut finish) };
            for ev in evs {
                if let AiEvent::Error { code, message } = ev {
                    return Err((code, message));
                }
                if matches!(ev, AiEvent::Done { .. }) {
                    done = true;
                }
                let _ = events.send(ev);
            }
        }
    }
    if !buf.is_empty() {
        let line = String::from_utf8_lossy(&buf).into_owned();
        let evs = if kind == "ollama" { parse_ollama_line(&line) } else { parse_openai_line(&line, &mut usage, &mut finish) };
        for ev in evs {
            if matches!(ev, AiEvent::Done { .. }) {
                done = true;
            }
            let _ = events.send(ev);
        }
    }
    if !done {
        let reason = if finish.as_deref() == Some("length") { "length" } else { "end" };
        let _ = events.send(AiEvent::Done { stop_reason: reason.into(), usage });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ollama_lines() {
        assert_eq!(parse_ollama_line(r#"{"message":{"role":"assistant","content":"Hel"},"done":false}"#), vec![AiEvent::Delta { text: "Hel".into() }]);
        let end = parse_ollama_line(r#"{"message":{"content":""},"done":true,"done_reason":"length","prompt_eval_count":12,"eval_count":34}"#);
        assert_eq!(end, vec![AiEvent::Done { stop_reason: "length".into(), usage: Usage { input: 12, output: 34 } }]);
        assert!(matches!(&parse_ollama_line(r#"{"error":"model crashed"}"#)[0], AiEvent::Error { code, .. } if code == "provider_down"));
        assert!(parse_ollama_line("not json").is_empty());
    }

    #[test]
    fn openai_lines() {
        let mut u = Usage::default();
        let mut f = None;
        assert_eq!(parse_openai_line(r#"data: {"choices":[{"delta":{"content":"Hi"}}]}"#, &mut u, &mut f), vec![AiEvent::Delta { text: "Hi".into() }]);
        parse_openai_line(r#"data: {"choices":[{"delta":{},"finish_reason":"length"}]}"#, &mut u, &mut f);
        parse_openai_line(r#"data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":7}}"#, &mut u, &mut f);
        assert_eq!(parse_openai_line("data: [DONE]", &mut u, &mut f), vec![AiEvent::Done { stop_reason: "length".into(), usage: Usage { input: 5, output: 7 } }]);
        assert!(parse_openai_line(": keep-alive", &mut u, &mut f).is_empty());
    }

    #[test]
    fn error_codes_match_the_gateway() {
        assert_eq!(classify(404, r#"{"error":"model 'x' not found"}"#, "ollama", "x").0, "model_not_found");
        assert!(classify(404, "", "ollama", "qwen2.5-coder:14b").1.contains("ollama pull qwen2.5-coder:14b"));
        assert_eq!(classify(401, "", "openai", "m").0, "auth_failed");
        assert_eq!(classify(429, "", "openai", "m").0, "rate_limited");
        assert_eq!(classify(400, r#"{"error":{"message":"context length exceeded"}}"#, "openai", "m").0, "context_too_long");
        assert_eq!(classify(502, "bad gateway", "ollama", "m").0, "provider_down");
        // Keys kept on this PC name the provider, and running out of credit is its own code.
        let (code, msg) = classify_for(401, r#"{"error":{"message":"Incorrect API key"}}"#, "openai", "gpt-5", Some("OpenAI"));
        assert_eq!(code, "auth_failed");
        assert!(msg.starts_with("OpenAI refused the request"));
        assert_eq!(classify_for(402, "", "openai", "m", Some("OpenRouter")).0, "quota_exceeded");
        assert_eq!(classify_for(429, r#"{"error":{"message":"You exceeded your current quota"}}"#, "openai", "m", Some("OpenAI")).0, "quota_exceeded");
        assert_eq!(classify_for(429, r#"{"error":{"message":"Rate limit reached"}}"#, "openai", "m", Some("Groq")).0, "rate_limited");
        assert!(classify_for(404, r#"{"error":{"message":"The model `x` does not exist"}}"#, "openai", "x", Some("OpenAI")).1.starts_with("OpenAI doesn't have the model"));
    }

    #[test]
    fn unsupported_stream_options_are_dropped_once() {
        let mut body = json!({ "model": "m", "stream": true, "stream_options": { "include_usage": true } });
        assert!(!drop_unsupported(&mut body, 401, "stream_options"));
        assert!(!drop_unsupported(&mut body, 400, "max_tokens is too large"));
        assert!(drop_unsupported(&mut body, 422, r#"{"detail":"Extra inputs are not permitted: stream_options"}"#));
        assert!(body.get("stream_options").is_none());
        assert!(!drop_unsupported(&mut body, 422, "stream_options"));
    }

    #[test]
    fn base_urls() {
        assert_eq!(clean_base(None, "ollama").unwrap(), DEFAULT_OLLAMA);
        assert_eq!(clean_base(Some("http://localhost:11434/"), "ollama").unwrap(), "http://localhost:11434");
        assert_eq!(clean_base(Some("http://127.0.0.1:1234/v1"), "openai").unwrap(), "http://127.0.0.1:1234/v1");
        assert!(clean_base(None, "openai").is_err());
        assert!(clean_base(Some("file:///etc/passwd"), "ollama").is_err());
        assert!(clean_base(Some("http://user:pw@host"), "openai").is_err());
        assert!(is_local("http://localhost:11434") && is_local("http://127.0.0.1:1") && !is_local("https://gpu.example.com"));
    }

    #[test]
    fn events_have_the_gateway_shape() {
        let v = serde_json::to_value(AiEvent::Done { stop_reason: "end".into(), usage: Usage { input: 1, output: 2 } }).unwrap();
        assert_eq!(v, json!({"type": "done", "stop_reason": "end", "usage": {"in": 1, "out": 2}}));
        let v = serde_json::to_value(AiEvent::Delta { text: "x".into() }).unwrap();
        assert_eq!(v, json!({"type": "delta", "text": "x"}));
    }
}
