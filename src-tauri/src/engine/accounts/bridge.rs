// The game's way back to the launcher's account list: a loopback HTTP server that lives as long as one game does.
// The mod lists accounts, switches to another one, asks for the sign-in screen or removes an account through it.
//
// Safety: only 127.0.0.1, a random key per launch (header X-Millida-Key), a request with an Origin header
// (a web page) or a foreign Host (DNS rebinding) is refused, and no token ever leaves: the list carries nick,
// kind and uuid only. A Microsoft session is renewed here before the game is closed, so an expired one
// is told to the player instead of costing them a running game.
use super::session::{is_known_player, mc_token, ms_forget, ms_session_refresh, session_presence};
use super::store;
use crate::engine::{last_launch, relaunch_as, AuthArgs};
use serde_json::{json, Value};
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::AppHandle;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

pub const API_ENV: &str = "MILLIDA_LAUNCHER_API";
pub const KEY_ENV: &str = "MILLIDA_LAUNCHER_KEY";
pub const KIND_ENV: &str = "MILLIDA_ACCOUNT_KIND";

const KEY_BYTES: usize = 32;
const MAX_HEAD: usize = 8 * 1024;
const MAX_BODY: usize = 4 * 1024;
const READ_LIMIT: Duration = Duration::from_secs(5);
const REFRESH_LIMIT: Duration = Duration::from_secs(20);

/// What goes into the game's environment (plan::game_env). No Debug: the key must not reach a log by accident.
#[derive(Clone)]
pub struct AccountLink {
    api: String,
    key: String,
    kind: String,
}

impl AccountLink {
    pub fn env(&self) -> Vec<(&'static str, String)> {
        vec![(API_ENV, self.api.clone()), (KEY_ENV, self.key.clone()), (KIND_ENV, self.kind.clone())]
    }
}

/// The server of one running game. Dropping it (the game exited) closes the port and with it the key.
pub struct AccountBridge {
    link: AccountLink,
    task: tauri::async_runtime::JoinHandle<()>,
}

impl AccountBridge {
    /// `kind` and `account_id` name the account the game starts as.
    pub fn start(app: &AppHandle, profile: &str, kind: &str, account_id: &str) -> Option<AccountBridge> {
        let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
        listener.set_nonblocking(true).ok()?;
        let port = listener.local_addr().ok()?.port();
        let key = new_key();
        let shared = Arc::new(Shared { app: app.clone(), profile: profile.to_string(), current: account_id.to_string(), port, key: key.clone() });
        let task = tauri::async_runtime::spawn(serve(listener, shared));
        let kind = if matches!(kind, "microsoft" | "millida" | "offline") { kind } else { "offline" };
        Some(AccountBridge { link: AccountLink { api: format!("http://127.0.0.1:{port}"), key, kind: kind.to_string() }, task })
    }

    pub fn link(&self) -> &AccountLink {
        &self.link
    }
}

impl Drop for AccountBridge {
    fn drop(&mut self) {
        self.task.abort();
    }
}

struct Shared {
    app: AppHandle,
    profile: String,
    /// Id of the account the game was started as; empty when the launch named none.
    current: String,
    port: u16,
    key: String,
}

fn new_key() -> String {
    use aes_gcm::aead::rand_core::RngCore;
    let mut bytes = [0u8; KEY_BYTES];
    aes_gcm::aead::OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

// ── HTTP, as much of it as the mod needs ────────────────────────────────────────────────────

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Parse {
    More,
    Done(Request),
    Bad(u16),
}

fn head_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

pub(crate) fn parse(buf: &[u8]) -> Parse {
    let Some(end) = head_end(buf) else {
        return if buf.len() > MAX_HEAD { Parse::Bad(431) } else { Parse::More };
    };
    if end > MAX_HEAD {
        return Parse::Bad(431);
    }
    let Ok(head) = std::str::from_utf8(&buf[..end]) else { return Parse::Bad(400) };
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or_default().split(' ');
    let (Some(method), Some(target), Some(version)) = (first.next(), first.next(), first.next()) else { return Parse::Bad(400) };
    if !version.starts_with("HTTP/1.") || method.is_empty() || !target.starts_with('/') {
        return Parse::Bad(400);
    }
    let mut headers = Vec::new();
    for line in lines {
        let Some((k, v)) = line.split_once(':') else { return Parse::Bad(400) };
        headers.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
    }
    if headers.iter().any(|(k, _)| k == "transfer-encoding") {
        return Parse::Bad(411);
    }
    let len = match headers.iter().find(|(k, _)| k == "content-length") {
        None => 0,
        Some((_, v)) => match v.parse::<usize>() {
            Ok(n) if n <= MAX_BODY => n,
            Ok(_) => return Parse::Bad(413),
            Err(_) => return Parse::Bad(400),
        },
    };
    let body_at = end + 4;
    if buf.len() < body_at + len {
        return Parse::More;
    }
    let path = target.split('?').next().unwrap_or(target).to_string();
    Parse::Done(Request { method: method.to_string(), path, headers, body: buf[body_at..body_at + len].to_vec() })
}

fn same_bytes(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// 403: a browser page or a rebound host name; 401: no key or somebody else's.
pub(crate) fn authorize(req: &Request, port: u16, key: &str) -> Result<(), u16> {
    if req.header("origin").is_some() {
        return Err(403);
    }
    let host = req.header("host").unwrap_or_default();
    if host != format!("127.0.0.1:{port}") && host != format!("localhost:{port}") {
        return Err(403);
    }
    match req.header("x-millida-key") {
        Some(given) if same_bytes(given.as_bytes(), key.as_bytes()) => Ok(()),
        _ => Err(401),
    }
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        202 => "Accepted",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        409 => "Conflict",
        411 => "Length Required",
        413 => "Payload Too Large",
        431 => "Request Header Fields Too Large",
        _ => "Error",
    }
}

fn response(status: u16, body: &Value) -> Vec<u8> {
    let body = body.to_string();
    format!(
        "HTTP/1.1 {status} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        reason(status),
        body.len()
    )
    .into_bytes()
}

async fn read_request(stream: &mut TcpStream) -> Result<Request, u16> {
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        match parse(&buf) {
            Parse::Done(req) => return Ok(req),
            Parse::Bad(code) => return Err(code),
            Parse::More => {}
        }
        let n = stream.read(&mut chunk).await.map_err(|_| 400u16)?;
        if n == 0 || buf.len() + n > MAX_HEAD + MAX_BODY + 4 {
            return Err(400);
        }
        buf.extend_from_slice(&chunk[..n]);
    }
}

async fn serve(listener: std::net::TcpListener, shared: Arc<Shared>) {
    let Ok(listener) = TcpListener::from_std(listener) else { return };
    loop {
        let (stream, peer) = match listener.accept().await {
            Ok(accepted) => accepted,
            Err(_) => {
                tokio::time::sleep(Duration::from_millis(50)).await;
                continue;
            }
        };
        if !matches!(peer, SocketAddr::V4(a) if a.ip().is_loopback()) {
            continue;
        }
        tokio::spawn(connection(stream, shared.clone()));
    }
}

async fn connection(mut stream: TcpStream, shared: Arc<Shared>) {
    let asked = match tokio::time::timeout(READ_LIMIT, read_request(&mut stream)).await {
        Ok(r) => r,
        Err(_) => Err(400),
    };
    let (status, body) = match asked {
        Ok(req) => route(&shared, req).await,
        Err(code) => (code, json!({ "error": "request" })),
    };
    let _ = stream.write_all(&response(status, &body)).await;
    let _ = stream.shutdown().await;
}

// ── Routes ──────────────────────────────────────────────────────────────────────────────────

async fn route(sh: &Shared, req: Request) -> (u16, Value) {
    if let Err(code) = authorize(&req, sh.port, &sh.key) {
        return (code, json!({ "error": if code == 401 { "key" } else { "origin" } }));
    }
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/v1/accounts") => list(sh),
        ("POST", "/v1/accounts/switch") => switch(sh, &req.body).await,
        ("POST", "/v1/accounts/add") => add(sh),
        ("POST", "/v1/accounts/remove") => remove(sh, &req.body),
        (_, "/v1/accounts" | "/v1/accounts/switch" | "/v1/accounts/add" | "/v1/accounts/remove") => (405, json!({ "error": "method" })),
        _ => (404, json!({ "error": "path" })),
    }
}

fn id_of(body: &[u8]) -> Option<String> {
    let v: Value = serde_json::from_slice(body).ok()?;
    v["id"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn list(sh: &Shared) -> (u16, Value) {
    let book = store::load().unwrap_or_default();
    (200, store::public_list(&book, &sh.current))
}

/// The window hears the new list (the launcher's own screens follow the game's changes).
fn announce(app: &AppHandle, book: &store::Book) {
    crate::background::emit_main(app, "accounts:changed", json!({ "accounts": book.accounts, "active": book.active }));
}

fn add(sh: &Shared) -> (u16, Value) {
    crate::tray::show_main(&sh.app);
    crate::background::emit_main(&sh.app, "accounts:add", json!({}));
    (202, json!({ "ok": true }))
}

fn remove(sh: &Shared, body: &[u8]) -> (u16, Value) {
    let Some(id) = id_of(body) else { return (400, json!({ "error": "id" })) };
    let mut refused = None;
    let changed = store::change(|b| {
        let current = if sh.current.is_empty() { b.active.clone() } else { sh.current.clone() };
        match store::remove_row(b, &id, &current) {
            Ok(()) => true,
            Err(e) => {
                refused = Some(e);
                false
            }
        }
    });
    match (refused, changed) {
        (Some(store::RemoveError::Unknown), _) => (404, json!({ "error": "unknown" })),
        (Some(store::RemoveError::Current), _) => (409, json!({ "error": "current" })),
        (None, Err(e)) => (500, json!({ "error": e })),
        (None, Ok(book)) => {
            // Its tokens go with it (acc:/msr:); a vault that will not let go is not worth failing the removal for.
            if let Err(e) = ms_forget(&id) {
                eprintln!("[accounts] tokens of a removed account were not deleted: {e}");
            }
            announce(&sh.app, &book);
            (200, json!({ "ok": true }))
        }
    }
}

/// One switch at a time: the build is closed and started again, a second request in between would race it.
static SWITCHING: AtomicBool = AtomicBool::new(false);

struct SwitchSlot;

impl SwitchSlot {
    fn take() -> Option<SwitchSlot> {
        (!SWITCHING.swap(true, Ordering::SeqCst)).then_some(SwitchSlot)
    }
}

impl Drop for SwitchSlot {
    fn drop(&mut self) {
        SWITCHING.store(false, Ordering::SeqCst);
    }
}

/// The kind the launch pipeline knows the account by (the webview's launchAuthKind). `own` — the offline nick of the
/// player signed in to Millida: the game starts on the Millida session.
fn launch_kind(kind: &str, own: bool) -> &'static str {
    match kind {
        "microsoft" => "microsoft",
        "offline" if own => "millida",
        "millida" | "tg" => "millida",
        _ => "offline",
    }
}

fn expires_at(secs: Option<u64>) -> u64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    now + secs.unwrap_or(86_400).max(60) * 1000
}

/// True when the account can start a game right now. A Microsoft session is renewed first (the launcher
/// does the same at every start); a refusal that says "sign in again" is the only thing that stops a switch,
/// a network failure leaves the stored token to try.
async fn session_ready(app: &AppHandle, id: &str, kind: &str) -> bool {
    match kind {
        "microsoft" => match tokio::time::timeout(REFRESH_LIMIT, ms_session_refresh(id)).await {
            Ok(Ok(v)) => match v["status"].as_str() {
                Some("ok") => {
                    let exp = json!(expires_at(v["expires_in"].as_u64()));
                    let patch = [("exp", exp), ("nick", v["nick"].clone()), ("uuid", v["uuid"].clone()), ("xuid", v["xuid"].clone())];
                    if let Ok(book) = store::change(|b| {
                        store::patch_row(b, id, &patch);
                        true
                    }) {
                        announce(app, &book);
                    }
                    true
                }
                Some("relogin") | Some("none") => {
                    if let Ok(book) = store::change(|b| {
                        store::patch_row(b, id, &[("exp", json!(0))]);
                        true
                    }) {
                        announce(app, &book);
                    }
                    false
                }
                _ => mc_token(id).is_some(),
            },
            _ => mc_token(id).is_some(),
        },
        "millida" | "tg" => session_presence(&[]).map(|(millida, _)| millida).unwrap_or(false),
        _ => true,
    }
}

async fn switch(sh: &Shared, body: &[u8]) -> (u16, Value) {
    let Some(id) = id_of(body) else { return (400, json!({ "error": "id" })) };
    let Some(book) = store::load() else { return (404, json!({ "error": "unknown" })) };
    let Some(row) = store::find(&book, &id).cloned() else { return (404, json!({ "error": "unknown" })) };
    let current = if sh.current.is_empty() { book.active.as_str() } else { sh.current.as_str() };
    if id == current {
        return (200, json!({ "ok": true, "same": true }));
    }
    let Some(last) = last_launch(&sh.profile) else { return (409, json!({ "error": "no-launch" })) };
    let Some(slot) = SwitchSlot::take() else { return (409, json!({ "error": "busy" })) };
    let kind = row["kind"].as_str().unwrap_or_default().to_string();
    if !session_ready(&sh.app, &id, &kind).await {
        return (409, json!({ "error": "expired" }));
    }
    match store::change(|b| {
        let moved = b.active != id;
        b.active = id.clone();
        moved
    }) {
        Ok(book) => announce(&sh.app, &book),
        Err(e) => return (500, json!({ "error": e })),
    }
    let app = sh.app.clone();
    let profile = sh.profile.clone();
    let nick = row["nick"].as_str().unwrap_or_default().to_string();
    let own = is_known_player(&nick, row["uuid"].as_str()) && session_presence(&[]).map(|(millida, _)| millida).unwrap_or(false);
    let auth = AuthArgs {
        kind: Some(launch_kind(&kind, own).to_string()),
        account_id: Some(id.clone()),
        uuid: row["uuid"].as_str().map(str::to_string),
        xuid: row["xuid"].as_str().map(str::to_string),
    };
    tauri::async_runtime::spawn(async move {
        let _slot = slot;
        match relaunch_as(app.clone(), profile.clone(), last, nick, auth).await {
            Ok(_) => crate::background::emit_main(&app, "accounts:switched", json!({ "profile": profile, "id": id })),
            Err(e) => crate::background::emit_main(&app, "accounts:switch-failed", json!({ "profile": profile, "error": e })),
        }
    });
    (202, json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(method: &str, path: &str, headers: &[(&str, &str)], body: &str) -> Vec<u8> {
        let mut s = format!("{method} {path} HTTP/1.1\r\n");
        for (k, v) in headers {
            s.push_str(&format!("{k}: {v}\r\n"));
        }
        if !body.is_empty() {
            s.push_str(&format!("Content-Length: {}\r\n", body.len()));
        }
        s.push_str("\r\n");
        s.push_str(body);
        s.into_bytes()
    }

    fn request(headers: &[(&str, &str)]) -> Request {
        match parse(&raw("GET", "/v1/accounts", headers, "")) {
            Parse::Done(r) => r,
            other => panic!("{other:?}"),
        }
    }

    const KEY: &str = "k3y";

    #[test]
    fn the_right_key_on_the_right_host_gets_in() {
        let r = request(&[("Host", "127.0.0.1:5000"), ("X-Millida-Key", KEY)]);
        assert_eq!(authorize(&r, 5000, KEY), Ok(()));
        let r = request(&[("host", "localhost:5000"), ("x-millida-key", KEY)]);
        assert_eq!(authorize(&r, 5000, KEY), Ok(()));
    }

    #[test]
    fn no_key_or_a_foreign_key_is_401() {
        assert_eq!(authorize(&request(&[("Host", "127.0.0.1:5000")]), 5000, KEY), Err(401));
        assert_eq!(authorize(&request(&[("Host", "127.0.0.1:5000"), ("X-Millida-Key", "other")]), 5000, KEY), Err(401));
        assert_eq!(authorize(&request(&[("Host", "127.0.0.1:5000"), ("X-Millida-Key", "k3y ")]), 5000, KEY), Ok(()), "header values are trimmed, not extended");
        assert_eq!(authorize(&request(&[("Host", "127.0.0.1:5000"), ("X-Millida-Key", "k3")]), 5000, KEY), Err(401), "a prefix of the key is not the key");
    }

    #[test]
    fn a_web_page_or_a_rebound_host_is_403_even_with_the_key() {
        let page = request(&[("Host", "127.0.0.1:5000"), ("X-Millida-Key", KEY), ("Origin", "https://evil.example")]);
        assert_eq!(authorize(&page, 5000, KEY), Err(403));
        let rebound = request(&[("Host", "evil.example:5000"), ("X-Millida-Key", KEY)]);
        assert_eq!(authorize(&rebound, 5000, KEY), Err(403));
        let other_port = request(&[("Host", "127.0.0.1:5001"), ("X-Millida-Key", KEY)]);
        assert_eq!(authorize(&other_port, 5000, KEY), Err(403));
    }

    #[test]
    fn a_request_is_read_once_it_is_whole() {
        let whole = raw("POST", "/v1/accounts/switch", &[("Host", "h")], r#"{"id":"a1"}"#);
        assert_eq!(parse(&whole[..10]), Parse::More);
        assert_eq!(parse(&whole[..whole.len() - 3]), Parse::More, "the body is not here yet");
        match parse(&whole) {
            Parse::Done(r) => {
                assert_eq!(r.method, "POST");
                assert_eq!(r.path, "/v1/accounts/switch");
                assert_eq!(id_of(&r.body).as_deref(), Some("a1"));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn nonsense_is_refused_not_waited_for() {
        assert_eq!(parse(b"NOT HTTP\r\n\r\n"), Parse::Bad(400));
        assert_eq!(parse(&raw("POST", "/x", &[("Content-Length", "99999")], "")), Parse::Bad(413));
        assert_eq!(parse(&raw("POST", "/x", &[("Transfer-Encoding", "chunked")], "")), Parse::Bad(411));
        assert_eq!(parse("a".repeat(MAX_HEAD + 1).as_bytes()), Parse::Bad(431));
        assert_eq!(id_of(b"{}"), None);
        assert_eq!(id_of(b"not json"), None);
    }

    #[test]
    fn the_query_string_is_not_part_of_the_route() {
        match parse(&raw("GET", "/v1/accounts?x=1", &[], "")) {
            Parse::Done(r) => assert_eq!(r.path, "/v1/accounts"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn every_launch_gets_its_own_long_key() {
        let (a, b) = (new_key(), new_key());
        assert_eq!(a.len(), KEY_BYTES * 2);
        assert_ne!(a, b);
        assert!(a.bytes().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn the_game_hears_the_address_the_key_and_the_kind_only() {
        let link = AccountLink { api: "http://127.0.0.1:1".into(), key: "k".into(), kind: "microsoft".into() };
        let names: Vec<&str> = link.env().iter().map(|(k, _)| *k).collect();
        assert_eq!(names, vec![API_ENV, KEY_ENV, KIND_ENV]);
    }

    #[test]
    fn an_account_is_launched_by_the_kind_the_pipeline_knows() {
        assert_eq!(launch_kind("tg", false), "millida");
        assert_eq!(launch_kind("millida", false), "millida");
        assert_eq!(launch_kind("microsoft", true), "microsoft");
        assert_eq!(launch_kind("elyby", false), "offline");
        assert_eq!(launch_kind("offline", false), "offline");
        assert_eq!(launch_kind("offline", true), "millida", "the player's own nick keeps the skin and the servers that ask for the Millida session");
    }

    #[test]
    fn the_answer_is_json_with_an_honest_length() {
        let text = String::from_utf8(response(401, &json!({ "error": "key" }))).unwrap();
        assert!(text.starts_with("HTTP/1.1 401 Unauthorized\r\n"));
        assert!(text.ends_with(r#"{"error":"key"}"#));
        assert!(text.contains("Content-Length: 15\r\n"));
    }
}
