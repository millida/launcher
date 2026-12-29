//! The core's own connection to the realtime server (Centrifugo).
//!
//! Two cases, both outside the page's socket:
//! - a launcher without a Millida account connects anonymously, with its install id in the connect
//!   data. The server counts it online by the `ll:<shard>` presence, so the launcher beat goes out only
//!   when the state changes, as the RPC `launcher:beat`. The page's WebView socket cannot do this: the
//!   server takes anonymous connections only from the launcher's own User-Agent;
//! - a signed-in launcher whose window is unloaded under the game keeps the account online in `lp:*`
//!   the same way the page did, with the presence beat as the RPC `launcher:presence` on a change.
//!   The same socket rings incoming calls while there is no page (call_ring.rs).
//!
//! Any refusal, a server that does not know any of this yet, or no connection at all answers
//! `Outcome::Http`: the caller sends the same body over HTTP, exactly as before.
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, Role, WebSocketConfig};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::WebSocketStream;

pub const BEAT_METHOD: &str = "launcher:beat";
pub const PRESENCE_METHOD: &str = "launcher:presence";
const SOCKET_URL: &str = "https://api.millida.net/v2/realtime/connection/websocket";
const SOCKET_HOST: &str = "api.millida.net";
const CLIENT_NAME: &str = "launcher";
const GUEST_CHANNEL: &str = "ll:";
const ACCOUNT_CHANNEL: &str = "lp:";
const PERSONAL_CHANNEL: &str = "personal:#";
/// Malformed connect data: the server will refuse it again, so the guest socket stays off for this run.
const BAD_DATA: [u64; 2] = [1400, 4400];
const TOKEN_EXPIRED: u64 = 109;
const RPC_BUDGET: Duration = Duration::from_secs(5);
const OPEN_BUDGET: Duration = Duration::from_secs(20);
const LOOK_EVERY: Duration = Duration::from_secs(5);
/// A reconnect usually takes seconds; the HTTP beat comes back only when the socket stays away longer.
const GRACE: Duration = Duration::from_secs(10);
const GRACE_SPREAD: Duration = Duration::from_secs(10);
/// A connection that held this long starts the next reconnect from the shortest pause again.
const STEADY: Duration = Duration::from_secs(60);
const SOON_FLOOR: Duration = Duration::from_secs(2);
/// A single launcher with a fresh token.
const SOON: Duration = Duration::from_secs(15);
/// The first try after a drop. One drop often takes everybody, 38 thousand on 27.12.2026: at 620 connects a second the
/// API answered in 4 s instead of 0.2, so the wave is drawn over a minute and a half to stay about there.
const FIRST_WAVE: Duration = Duration::from_secs(90);
/// The next tries: a minute or two apart, after five of them rarer.
const AGAIN: Duration = Duration::from_secs(120);
const AGAIN_TRIES: u32 = 5;
const AGAIN_CAP: Duration = Duration::from_secs(300);
/// The server let this launcher in a moment ago: so many unexplained refusals in a row are its trouble, not a ban.
const HELD_TRIES: u32 = 3;
const REFUSED_FIRST: Duration = Duration::from_secs(600);
const REFUSED_CAP: Duration = Duration::from_secs(3600);
const START_SPREAD: Duration = Duration::from_secs(5);
const DEFAULT_PING_S: u64 = 25;
const PING_SLACK: Duration = Duration::from_secs(20);
/// Refresh the token this long before it ends, plus a spread so renewals do not line up.
const RENEW_AHEAD: Duration = Duration::from_secs(30);
const RENEW_SPREAD: Duration = Duration::from_secs(60);
const MAX_FRAME: usize = 64 * 1024;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode {
    Guest,
    Account,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Outcome {
    /// Delivered over the socket.
    Sent,
    /// The server already has this state from this connection.
    Same,
    /// Send it over HTTP as before.
    Http,
}

impl Outcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Outcome::Sent => "sent",
            Outcome::Same => "same",
            Outcome::Http => "http",
        }
    }
}

struct Call {
    method: &'static str,
    data: Value,
    reply: oneshot::Sender<Result<Value, u64>>,
}

struct State {
    mode: Option<Mode>,
    tracked: bool,
    conn: u64,
    lost_at: Option<Instant>,
    grace: Duration,
    calls: Option<mpsc::Sender<Call>>,
    sent: Vec<(&'static str, u64, String)>,
}

pub struct Link {
    state: Mutex<State>,
}

static LINK: Link = Link::new();

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Link {
    const fn new() -> Link {
        Link {
            state: Mutex::new(State { mode: None, tracked: false, conn: 0, lost_at: None, grace: GRACE, calls: None, sent: Vec::new() }),
        }
    }

    fn covered(s: &State, now: Instant) -> bool {
        s.tracked || s.lost_at.is_some_and(|at| now.saturating_duration_since(at) < s.grace)
    }

    #[cfg(test)]
    fn tracked(&self) -> bool {
        Self::covered(&lock(&self.state), Instant::now())
    }

    fn opened(&self, mode: Mode, calls: mpsc::Sender<Call>) -> u64 {
        let mut s = lock(&self.state);
        s.conn += 1;
        s.mode = Some(mode);
        s.calls = Some(calls);
        s.conn
    }

    fn track(&self, conn: u64, on: bool) {
        let mut s = lock(&self.state);
        if s.conn != conn {
            return;
        }
        if s.tracked && !on {
            s.lost_at = Some(Instant::now());
            s.grace = GRACE + GRACE_SPREAD.mul_f64(crate::engine::jitter_unit());
        }
        if on {
            s.lost_at = None;
        }
        s.tracked = on;
    }

    fn closed(&self, conn: u64) {
        self.track(conn, false);
        let mut s = lock(&self.state);
        if s.conn == conn {
            s.calls = None;
        }
    }

    pub async fn beat(&self, method: &'static str, body: &Value) -> Outcome {
        let key = body.to_string();
        let (calls, conn) = {
            let s = lock(&self.state);
            if !Self::covered(&s, Instant::now()) {
                return Outcome::Http;
            }
            // A signed-in socket is counted online by the account's presence sweep, launcher beat included.
            if s.mode == Some(Mode::Account) && method == BEAT_METHOD {
                return Outcome::Same;
            }
            if s.sent.iter().any(|(m, c, k)| *m == method && *c == s.conn && *k == key) {
                return Outcome::Same;
            }
            match (&s.calls, s.tracked) {
                (Some(calls), true) => (calls.clone(), s.conn),
                _ => return Outcome::Http,
            }
        };
        let (reply, answer) = oneshot::channel();
        if calls.send(Call { method, data: body.clone(), reply }).await.is_err() {
            return Outcome::Http;
        }
        match tokio::time::timeout(RPC_BUDGET, answer).await {
            Ok(Ok(Ok(_))) => {
                let mut s = lock(&self.state);
                let current = s.conn;
                s.sent.retain(|(m, c, _)| *m != method && *c == current);
                if s.conn == conn {
                    s.sent.push((method, conn, key));
                }
                Outcome::Sent
            }
            _ => Outcome::Http,
        }
    }
}

pub async fn beat(method: &'static str, body: &Value) -> Outcome {
    LINK.beat(method, body).await
}

/// Which connection the core should hold now. A signed-in page holds its own socket while it lives.
fn want_for(signed_in: bool, window_gone: bool, telemetry: bool, install: bool, guest_off: bool) -> Option<Mode> {
    if signed_in {
        return window_gone.then_some(Mode::Account);
    }
    (telemetry && install && !guest_off).then_some(Mode::Guest)
}

fn wanted(guest_off: bool) -> Option<Mode> {
    if crate::exiting() {
        return None;
    }
    want_for(
        crate::engine::millida_token().is_some(),
        crate::background::unloaded() || crate::background::page_asleep(),
        crate::engine::game_telemetry_enabled(),
        install_id().is_some(),
        guest_off,
    )
}

fn install_id() -> Option<String> {
    crate::engine::stored_install_id_value().filter(|i| install_ok(i))
}

fn install_ok(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn os_name() -> &'static str {
    match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "macos",
        _ => "linux",
    }
}

fn guest_hello(install: &str, version: &str, os: &str) -> Value {
    json!({ "id": 1, "connect": { "data": { "k": "launcher", "i": install, "v": version, "o": os }, "name": CLIENT_NAME, "version": version } })
}

fn account_hello(token: &str, version: &str) -> Value {
    json!({ "id": 1, "connect": { "token": token, "name": CLIENT_NAME, "version": version } })
}

#[derive(Debug, PartialEq, Eq)]
enum End {
    /// The server answered and said no: wait long before asking again.
    Refused(u64),
    /// Something else than a socket answered the upgrade (HTTP status): the shield, a proxy, an old server.
    Shut(u16),
    /// The answer says «not now»: come back within a minute, with a spread.
    Unwell,
    /// The road broke (network, restart of the server): come back soon, with a spread.
    Dropped,
    /// The token ran out: reconnect with a fresh one.
    Expired,
    /// Nobody wants this connection any more.
    Stopped,
}

/// Centrifugo's terminal disconnect codes: the client must not reconnect on its own.
fn terminal(code: u64) -> bool {
    (3500..4000).contains(&code) || (4500..5000).contains(&code)
}

fn close_end(frame: Option<CloseFrame>) -> End {
    let code = frame.map(|f| u64::from(u16::from(f.code))).unwrap_or(0);
    if terminal(code) {
        End::Refused(code)
    } else {
        End::Dropped
    }
}

fn between(from: Duration, to: Duration, unit: f64) -> Duration {
    from + to.saturating_sub(from).mul_f64(unit.clamp(0.0, 1.0))
}

/// Never sooner than half of the window: with tries drawn from zero half the crowd lands in its first seconds.
fn again_pause(tries: u32, unit: f64) -> Duration {
    let window = AGAIN.saturating_mul(1u32 << (tries + 1).saturating_sub(AGAIN_TRIES).min(8)).min(AGAIN_CAP);
    between(window / 2, window, unit)
}

/// A status of a server that is down or overloaded for a moment, not of one that says no.
fn passing(status: u16) -> bool {
    matches!(status, 408 | 425 | 429 | 500..=599)
}

/// Failures in a row.
#[derive(Default)]
struct Tries {
    fails: u32,
    refusals: u32,
    /// This run already had a connection that held.
    held: bool,
}

impl Tries {
    fn pause(&mut self, end: &End, lived: Duration, unit: f64) -> Duration {
        if lived >= STEADY {
            *self = Tries { held: true, ..Tries::default() };
        }
        match end {
            End::Stopped => Duration::ZERO,
            End::Expired => between(SOON_FLOOR, SOON, unit),
            End::Dropped if self.fails == 0 => {
                self.fails = 1;
                between(SOON_FLOOR, FIRST_WAVE, unit)
            }
            // 27.12.2026: the shield answered 20 thousand launchers instead of the server for a minute, each took it
            // for a refusal and stayed away for 5–10 minutes, without incoming calls under the game.
            End::Dropped | End::Unwell => self.again(unit),
            End::Shut(_) if self.held && self.fails <= HELD_TRIES => self.again(unit),
            End::Shut(_) | End::Refused(_) => {
                self.refusals = self.refusals.saturating_add(1);
                refused_pause(self.refusals - 1, unit)
            }
        }
    }

    fn again(&mut self, unit: f64) -> Duration {
        self.fails = self.fails.saturating_add(1);
        again_pause(self.fails.saturating_sub(2), unit)
    }
}

fn refused_pause(refusals: u32, unit: f64) -> Duration {
    let ceiling = REFUSED_FIRST.saturating_mul(1u32 << refusals.min(8)).min(REFUSED_CAP);
    ceiling / 2 + (ceiling / 2).mul_f64(unit.clamp(0.0, 1.0))
}

fn subscribed_to(result: &Value, prefix: &str) -> bool {
    result.get("subs").and_then(Value::as_object).is_some_and(|subs| subs.keys().any(|c| c.starts_with(prefix)))
}

/// The server turned socket presence off for this launcher (the same message the page reacts to).
fn presence_rollback(channel: &str, data: &Value) -> bool {
    channel.starts_with(ACCOUNT_CHANNEL)
        && data.get("t").and_then(Value::as_str) == Some("realtime")
        && data.get("presence").and_then(Value::as_bool) == Some(false)
}

type Renew = Box<dyn Fn() -> futures::future::BoxFuture<'static, Option<String>> + Send + Sync>;

struct Session<'a> {
    link: &'a Link,
    mode: Mode,
    /// For an account: the grant allowed socket presence.
    presence: bool,
    hello: Value,
    renew: Option<Renew>,
    still: &'a (dyn Fn() -> bool + Send + Sync),
}

fn far() -> Instant {
    Instant::now() + Duration::from_secs(365 * 24 * 3600)
}

async fn drive<S>(session: Session<'_>, mut ws: WebSocketStream<S>) -> End
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    let (tx, mut calls) = mpsc::channel::<Call>(8);
    let conn = session.link.opened(session.mode, tx);
    let end = exchange(&session, conn, &mut ws, &mut calls).await;
    session.link.closed(conn);
    if end == End::Stopped {
        let _ = ws.close(Some(CloseFrame { code: CloseCode::Normal, reason: "".into() })).await;
    }
    end
}

async fn exchange<S>(session: &Session<'_>, conn: u64, ws: &mut WebSocketStream<S>, calls: &mut mpsc::Receiver<Call>) -> End
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    let channel = if session.mode == Mode::Guest { GUEST_CHANNEL } else { ACCOUNT_CHANNEL };
    let mut pending: Vec<(u64, oneshot::Sender<Result<Value, u64>>)> = Vec::new();
    let mut next_id: u64 = 2;
    let mut refresh_id: Option<u64> = None;
    let mut connected = false;
    let mut pong = false;
    let mut silence = Duration::from_secs(DEFAULT_PING_S) + PING_SLACK;
    let mut deadline = tokio::time::Instant::now() + OPEN_BUDGET;
    let mut renew_at = far();
    let mut look = tokio::time::interval(LOOK_EVERY);
    if ws.send(Message::text(session.hello.to_string())).await.is_err() {
        return End::Dropped;
    }
    loop {
        tokio::select! {
            _ = look.tick() => {
                if !(session.still)() {
                    return End::Stopped;
                }
            }
            _ = tokio::time::sleep_until(deadline) => return End::Dropped,
            _ = tokio::time::sleep_until(renew_at.into()), if connected => {
                renew_at = far();
                let Some(renew) = session.renew.as_ref() else { return End::Expired };
                let Some(token) = renew().await else { return End::Expired };
                let id = next_id;
                next_id += 1;
                refresh_id = Some(id);
                if ws.send(Message::text(json!({ "id": id, "refresh": { "token": token } }).to_string())).await.is_err() {
                    return End::Dropped;
                }
            }
            call = calls.recv(), if connected => {
                let Some(call) = call else { return End::Stopped };
                let id = next_id;
                next_id += 1;
                let command = json!({ "id": id, "rpc": { "method": call.method, "data": call.data } });
                if ws.send(Message::text(command.to_string())).await.is_err() {
                    return End::Dropped;
                }
                pending.push((id, call.reply));
            }
            frame = ws.next() => {
                let text = match frame {
                    None | Some(Err(_)) => return End::Dropped,
                    Some(Ok(Message::Close(frame))) => return close_end(frame),
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(_)) => continue,
                };
                deadline = tokio::time::Instant::now() + silence;
                for line in text.as_str().lines().map(str::trim).filter(|l| !l.is_empty()) {
                    let Ok(message) = serde_json::from_str::<Value>(line) else { return End::Dropped };
                    if message.as_object().is_some_and(|o| o.is_empty()) {
                        if pong && ws.send(Message::text("{}")).await.is_err() {
                            return End::Dropped;
                        }
                        continue;
                    }
                    let id = message.get("id").and_then(Value::as_u64).unwrap_or(0);
                    let error = message.get("error").and_then(|e| e.get("code")).and_then(Value::as_u64);
                    if id == 1 {
                        if let Some(code) = error {
                            let temporary = message["error"]["temporary"].as_bool() == Some(true);
                            return match code {
                                TOKEN_EXPIRED => End::Expired,
                                _ if temporary => End::Unwell,
                                _ => End::Refused(code),
                            };
                        }
                        let result = message.get("connect").cloned().unwrap_or(Value::Null);
                        connected = true;
                        pong = result.get("pong").and_then(Value::as_bool).unwrap_or(false);
                        let ping = result.get("ping").and_then(Value::as_u64).filter(|p| *p > 0).unwrap_or(DEFAULT_PING_S);
                        silence = Duration::from_secs(ping) + PING_SLACK;
                        deadline = tokio::time::Instant::now() + silence;
                        renew_at = renew_time(&result);
                        let allowed = session.mode == Mode::Guest || session.presence;
                        session.link.track(conn, allowed && subscribed_to(&result, channel));
                        if session.mode == Mode::Account {
                            crate::call_ring::catch_up();
                        }
                        continue;
                    }
                    if id > 0 && Some(id) == refresh_id {
                        refresh_id = None;
                        if error.is_some() {
                            return End::Expired;
                        }
                        renew_at = renew_time(message.get("refresh").unwrap_or(&Value::Null));
                        continue;
                    }
                    if id > 0 {
                        if let Some(at) = pending.iter().position(|(p, _)| *p == id) {
                            let (_, reply) = pending.swap_remove(at);
                            let answer = match error {
                                Some(code) => Err(code),
                                None => Ok(message.get("rpc").and_then(|r| r.get("data")).cloned().unwrap_or(Value::Null)),
                            };
                            let _ = reply.send(answer);
                        }
                        continue;
                    }
                    if let Some(end) = push(session, conn, channel, message.get("push").unwrap_or(&Value::Null)) {
                        return end;
                    }
                }
            }
        }
    }
}

fn renew_time(result: &Value) -> Instant {
    if result.get("expires").and_then(Value::as_bool) != Some(true) {
        return far();
    }
    let ttl = Duration::from_secs(result.get("ttl").and_then(Value::as_u64).unwrap_or(0));
    let ahead = RENEW_AHEAD + RENEW_SPREAD.mul_f64(crate::engine::jitter_unit());
    Instant::now() + ttl.saturating_sub(ahead).max(Duration::from_secs(5))
}

fn push(session: &Session<'_>, conn: u64, channel: &str, push: &Value) -> Option<End> {
    if let Some(disconnect) = push.get("disconnect") {
        let code = disconnect.get("code").and_then(Value::as_u64).unwrap_or(0);
        return Some(if terminal(code) { End::Refused(code) } else { End::Dropped });
    }
    let on = push.get("channel").and_then(Value::as_str).unwrap_or_default();
    if session.mode == Mode::Account && on.starts_with(PERSONAL_CHANNEL) {
        if let Some(data) = push.get("pub").and_then(|p| p.get("data")) {
            crate::call_ring::pushed(data);
        }
        return None;
    }
    if !on.starts_with(channel) {
        return None;
    }
    if push.get("unsubscribe").is_some() {
        session.link.track(conn, false);
    } else if push.get("subscribe").is_some() {
        session.link.track(conn, session.mode == Mode::Guest || session.presence);
    } else if let Some(data) = push.get("pub").and_then(|p| p.get("data")) {
        if presence_rollback(on, data) {
            session.link.track(conn, false);
        }
    }
    None
}

fn socket_key() -> String {
    use base64::Engine as _;
    let mut bytes = [0u8; 16];
    for (i, b) in bytes.iter_mut().enumerate() {
        *b = (crate::engine::jitter_unit() * 256.0) as u8 ^ (i as u8);
    }
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

enum Opened {
    Socket(Box<WebSocketStream<reqwest::Upgraded>>),
    Shut(u16),
    Unreachable,
}

/// The upgrade goes through reqwest so the socket takes the same road as the API calls
/// (DNS fallback, system proxy) and carries the launcher's User-Agent.
async fn open_socket() -> Opened {
    let Ok(client) = crate::engine::upgrade_client() else { return Opened::Unreachable };
    let request = client
        .get(SOCKET_URL)
        .header(reqwest::header::CONNECTION, "Upgrade")
        .header(reqwest::header::UPGRADE, "websocket")
        .header(reqwest::header::SEC_WEBSOCKET_VERSION, "13")
        .header(reqwest::header::SEC_WEBSOCKET_KEY, socket_key())
        .send();
    let response = match tokio::time::timeout(OPEN_BUDGET, request).await {
        Ok(Ok(response)) => response,
        _ => return Opened::Unreachable,
    };
    if response.status() != reqwest::StatusCode::SWITCHING_PROTOCOLS {
        return Opened::Shut(response.status().as_u16());
    }
    let Ok(upgraded) = response.upgrade().await else { return Opened::Unreachable };
    let config = WebSocketConfig::default().max_message_size(Some(MAX_FRAME)).max_frame_size(Some(MAX_FRAME));
    Opened::Socket(Box::new(WebSocketStream::from_raw_socket(upgraded, Role::Client, Some(config)).await))
}

struct Grant {
    token: String,
    presence: bool,
}

/// The page asks the same endpoint for its socket; the core does so only while the page is gone.
async fn account_grant() -> Result<Grant, End> {
    let mut path = format!("/realtime/token?v={}&os={}", env!("MILLIDA_VERSION"), os_name());
    if crate::engine::game_telemetry_enabled() {
        if let Some(id) = install_id() {
            path.push_str("&installId=");
            path.push_str(&id);
        }
    }
    let answer = crate::engine::millida_api_auth_within(&path, "GET", None, OPEN_BUDGET).await.map_err(|e| no_grant(e.status))?;
    read_grant(&answer).ok_or(End::Refused(0))
}

/// No answer at all or an unwell server is asked again soon; a session that is over or an old server is not.
fn no_grant(status: Option<u16>) -> End {
    if status.is_none_or(passing) {
        End::Unwell
    } else {
        End::Refused(0)
    }
}

fn read_grant(answer: &Value) -> Option<Grant> {
    if answer.get("enabled").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    let token = answer.get("token").and_then(Value::as_str).filter(|t| !t.is_empty())?;
    let url = reqwest::Url::parse(answer.get("url").and_then(Value::as_str)?).ok()?;
    // The grant names the socket; the token goes only to our own host over TLS.
    let ours = url.scheme() == "wss" && url.host_str() == Some(SOCKET_HOST) && url.port().is_none() && url.username().is_empty() && url.password().is_none();
    ours.then(|| Grant { token: token.to_owned(), presence: answer.get("presence").and_then(Value::as_bool) == Some(true) })
}

fn renewer() -> Renew {
    Box::new(|| Box::pin(async { account_grant().await.ok().map(|g| g.token) }))
}

async fn session(link: &Link, mode: Mode, guest_off: bool) -> End {
    let version = env!("MILLIDA_VERSION");
    let (hello, presence, renew) = match mode {
        Mode::Guest => {
            let Some(id) = install_id() else { return End::Stopped };
            (guest_hello(&id, version, os_name()), false, None)
        }
        Mode::Account => {
            // Without socket presence the connection is still held: incoming calls ring through it (call_ring.rs).
            let grant = match account_grant().await {
                Ok(grant) => grant,
                Err(end) => return end,
            };
            (account_hello(&grant.token, version), grant.presence, Some(renewer()))
        }
    };
    let ws = match open_socket().await {
        Opened::Socket(ws) => ws,
        Opened::Shut(status) => return if passing(status) { End::Unwell } else { End::Shut(status) },
        Opened::Unreachable => return End::Dropped,
    };
    let still = move || wanted(guest_off) == Some(mode);
    drive(Session { link, mode, presence, hello, renew, still: &still }, *ws).await
}

/// Started once with the app: opens, keeps and closes the core's connection as the wanted mode changes.
pub fn start() {
    tauri::async_runtime::spawn(async {
        let mut guest_off = false;
        let mut tries = Tries::default();
        let mut next_try = Instant::now() + START_SPREAD.mul_f64(crate::engine::jitter_unit());
        loop {
            if crate::exiting() {
                return;
            }
            let now = Instant::now();
            let Some(mode) = wanted(guest_off).filter(|_| now >= next_try) else {
                let wait = next_try.saturating_duration_since(now).clamp(Duration::from_millis(500), LOOK_EVERY);
                tokio::time::sleep(wait).await;
                continue;
            };
            let began = Instant::now();
            let end = session(&LINK, mode, guest_off).await;
            if mode == Mode::Guest && matches!(end, End::Refused(code) if BAD_DATA.contains(&code)) {
                guest_off = true;
            }
            next_try = Instant::now() + tries.pause(&end, began.elapsed(), crate::engine::jitter_unit());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn pair() -> (WebSocketStream<tokio::io::DuplexStream>, WebSocketStream<tokio::io::DuplexStream>) {
        let (a, b) = tokio::io::duplex(64 * 1024);
        (WebSocketStream::from_raw_socket(a, Role::Client, None).await, WebSocketStream::from_raw_socket(b, Role::Server, None).await)
    }

    async fn read(server: &mut WebSocketStream<tokio::io::DuplexStream>) -> Value {
        loop {
            match server.next().await {
                Some(Ok(Message::Text(t))) => return serde_json::from_str(t.as_str()).unwrap(),
                Some(Ok(_)) => continue,
                other => panic!("no command: {other:?}"),
            }
        }
    }

    async fn say(server: &mut WebSocketStream<tokio::io::DuplexStream>, v: Value) {
        server.send(Message::text(v.to_string())).await.unwrap();
    }

    fn always() -> bool {
        true
    }

    fn guest(link: &'static Link) -> Session<'static> {
        Session { link, mode: Mode::Guest, presence: false, hello: guest_hello("inst-0001", "2.0.0", "windows"), renew: None, still: &always }
    }

    #[test]
    fn the_core_holds_a_connection_only_where_the_page_cannot() {
        assert_eq!(want_for(false, false, true, true, false), Some(Mode::Guest), "a guest launcher is online by its socket");
        assert_eq!(want_for(false, true, true, true, false), Some(Mode::Guest), "with or without a window");
        assert_eq!(want_for(false, false, false, true, false), None, "telemetry off: no install id leaves the PC");
        assert_eq!(want_for(false, false, true, true, true), None, "connect data refused once: HTTP for the rest of the run");
        assert_eq!(want_for(true, false, true, true, false), None, "a signed-in page holds its own socket");
        assert_eq!(want_for(true, true, false, false, false), Some(Mode::Account), "the core takes over while the window is gone");
    }

    #[test]
    fn the_guest_connect_carries_the_install_in_the_data_and_no_token() {
        let hello = guest_hello("inst-0001", "2.0.0", "windows");
        assert_eq!(hello["connect"]["data"], json!({ "k": "launcher", "i": "inst-0001", "v": "2.0.0", "o": "windows" }));
        assert!(hello["connect"].get("token").is_none());
        assert!(install_ok("abcDEF_-12") && !install_ok("short") && !install_ok("has space1"));
    }

    #[test]
    fn reconnects_spread_and_back_off() {
        let quick = Duration::from_secs(5);
        let first = |unit| Tries::default().pause(&End::Dropped, STEADY, unit);
        assert_eq!((first(0.0), first(1.0)), (SOON_FLOOR, FIRST_WAVE), "after a restart of the server everyone comes back across 2..90 s");
        let mut tries = Tries::default();
        tries.pause(&End::Dropped, STEADY, 1.0);
        let most: Vec<u64> = (0..7).map(|_| tries.pause(&End::Dropped, quick, 1.0).as_secs()).collect();
        assert_eq!(most, [120, 120, 120, 120, 120, 240, 300], "a long outage does not turn into a flood");
        assert_eq!(again_pause(0, 0.0).as_secs(), 60, "a second try never lands in the first seconds");
        assert!(tries.pause(&End::Dropped, STEADY, 1.0) <= FIRST_WAVE, "a connection that held starts the count again");
        assert_eq!(refused_pause(0, 0.0), REFUSED_FIRST / 2, "a server that refuses is asked again only after minutes");
        assert_eq!(refused_pause(40, 1.0), REFUSED_CAP);
    }

    #[test]
    fn an_unwell_server_is_asked_again_within_two_minutes() {
        for status in [429, 500, 502, 503, 504, 520, 522] {
            assert!(passing(status), "{status}");
        }
        let mut tries = Tries::default();
        for _ in 0..AGAIN_TRIES {
            assert!(tries.pause(&End::Unwell, Duration::ZERO, 1.0) <= AGAIN);
        }
        assert!(again_pause(0, 0.2) != again_pause(0, 0.8), "launchers come back spread out");
    }

    #[test]
    fn a_refusal_keeps_a_launcher_away_only_when_it_is_meant() {
        let quick = Duration::from_secs(5);
        let mut stranger = Tries::default();
        assert!(!passing(403) && !passing(404) && !passing(200));
        assert!(stranger.pause(&End::Shut(403), quick, 0.0) >= REFUSED_FIRST / 2, "never let in: ask again only after minutes");
        let mut known = Tries::default();
        known.pause(&End::Dropped, STEADY, 0.0);
        for _ in 0..HELD_TRIES {
            assert!(known.pause(&End::Shut(403), quick, 1.0) <= AGAIN, "let in a moment ago");
        }
        assert!(known.pause(&End::Shut(403), quick, 0.0) >= REFUSED_FIRST / 2, "and now it is meant");
        assert!(known.pause(&End::Refused(3501), quick, 0.0) >= REFUSED_FIRST / 2, "the server's own no is always meant");
        assert_eq!(no_grant(None), End::Unwell);
        assert_eq!(no_grant(Some(503)), End::Unwell);
        assert_eq!(no_grant(Some(401)), End::Refused(0));
    }

    #[test]
    fn the_grant_names_only_our_own_socket() {
        let ok = json!({ "enabled": true, "token": "t", "presence": true, "url": "wss://api.millida.net/v2/realtime/connection/websocket" });
        assert!(read_grant(&ok).is_some_and(|g| g.presence && g.token == "t"));
        for url in ["ws://api.millida.net/x", "wss://evil.example/x", "wss://api.millida.net:444/x"] {
            let mut bad = ok.clone();
            bad["url"] = json!(url);
            assert!(read_grant(&bad).is_none(), "{url}");
        }
        assert!(read_grant(&json!({ "enabled": false })).is_none());
    }

    #[tokio::test]
    async fn without_a_socket_every_beat_goes_over_http_as_before() {
        static LINK: Link = Link::new();
        assert_eq!(LINK.beat(BEAT_METHOD, &json!({ "status": "idle" })).await, Outcome::Http);
    }

    #[tokio::test]
    async fn a_server_that_does_not_know_guests_leaves_the_http_beat_in_place() {
        static LINK: Link = Link::new();
        let (client, mut server) = pair().await;
        let task = tokio::spawn(drive(guest(&LINK), client));
        let hello = read(&mut server).await;
        assert!(hello["connect"]["data"]["i"] == "inst-0001");
        say(&mut server, json!({ "id": 1, "error": { "code": 3500, "message": "invalid token" } })).await;
        assert_eq!(task.await.unwrap(), End::Refused(3500));
        assert!(!LINK.tracked());
        assert_eq!(LINK.beat(BEAT_METHOD, &json!({ "status": "idle" })).await, Outcome::Http);
    }

    #[tokio::test]
    async fn a_connect_error_marked_temporary_is_not_a_refusal() {
        static LINK: Link = Link::new();
        let (client, mut server) = pair().await;
        let task = tokio::spawn(drive(guest(&LINK), client));
        read(&mut server).await;
        say(&mut server, json!({ "id": 1, "error": { "code": 100, "message": "internal server error", "temporary": true } })).await;
        assert_eq!(task.await.unwrap(), End::Unwell);
    }

    #[tokio::test]
    async fn a_connect_without_the_presence_channel_is_not_counted_online() {
        static LINK: Link = Link::new();
        let (client, mut server) = pair().await;
        let task = tokio::spawn(drive(guest(&LINK), client));
        read(&mut server).await;
        say(&mut server, json!({ "id": 1, "connect": { "client": "c1", "ping": 25, "pong": true } })).await;
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(!LINK.tracked(), "an anonymous connection the server did not put into ll: is not online");
        assert_eq!(LINK.beat(BEAT_METHOD, &json!({ "status": "idle" })).await, Outcome::Http);
        drop(server);
        assert_eq!(task.await.unwrap(), End::Dropped);
    }

    #[tokio::test]
    async fn a_tracked_guest_beats_by_rpc_once_per_state_and_falls_back_on_refusal() {
        static LINK: Link = Link::new();
        let (client, mut server) = pair().await;
        let task = tokio::spawn(drive(guest(&LINK), client));
        read(&mut server).await;
        say(&mut server, json!({ "id": 1, "connect": { "client": "c1", "ping": 25, "pong": true, "subs": { "ll:3": {} } } })).await;
        say(&mut server, json!({})).await;
        assert_eq!(read(&mut server).await, json!({}), "a ping is answered or the server drops us");
        assert!(LINK.tracked());

        let playing = json!({ "installId": "inst-0001", "status": "playing" });
        let beat = tokio::spawn(async move { LINK.beat(BEAT_METHOD, &playing).await });
        let rpc = read(&mut server).await;
        assert_eq!(rpc["rpc"]["method"], BEAT_METHOD);
        assert_eq!(rpc["rpc"]["data"]["status"], "playing");
        say(&mut server, json!({ "id": rpc["id"], "rpc": { "data": {} } })).await;
        assert_eq!(beat.await.unwrap(), Outcome::Sent);
        let again = json!({ "installId": "inst-0001", "status": "playing" });
        assert_eq!(LINK.beat(BEAT_METHOD, &again).await, Outcome::Same, "an unchanged state is silence");

        let idle = json!({ "installId": "inst-0001", "status": "idle" });
        let beat = tokio::spawn(async move { LINK.beat(BEAT_METHOD, &idle).await });
        let rpc = read(&mut server).await;
        say(&mut server, json!({ "id": rpc["id"], "error": { "code": 1503, "message": "off" } })).await;
        assert_eq!(beat.await.unwrap(), Outcome::Http, "any refusal of the RPC sends the beat over HTTP");

        say(&mut server, json!({ "push": { "channel": "ll:3", "unsubscribe": { "code": 2000 } } })).await;
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(LINK.tracked(), "a short loss is covered while the socket comes back");
        say(&mut server, json!({ "push": { "disconnect": { "code": 3501, "reason": "bad request" } } })).await;
        assert_eq!(task.await.unwrap(), End::Refused(3501));
    }

    #[tokio::test]
    async fn an_account_presence_rollback_hands_the_beat_back_to_http() {
        static LINK: Link = Link::new();
        let (client, mut server) = pair().await;
        let session = Session {
            link: &LINK,
            mode: Mode::Account,
            presence: true,
            hello: account_hello("tok", "2.0.0"),
            renew: None,
            still: &always,
        };
        let task = tokio::spawn(drive(session, client));
        let hello = read(&mut server).await;
        assert_eq!(hello["connect"]["token"], "tok");
        say(&mut server, json!({ "id": 1, "connect": { "client": "c1", "subs": { "lp:7": {}, "personal:#u1": {} } } })).await;
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(LINK.beat(BEAT_METHOD, &json!({ "status": "idle" })).await, Outcome::Same, "the account sweep counts the launcher online");
        say(&mut server, json!({ "push": { "channel": "lp:7", "pub": { "data": { "t": "realtime", "presence": false } } } })).await;
        tokio::time::sleep(Duration::from_millis(50)).await;
        let (tracked, lost) = {
            let s = lock(&LINK.state);
            (s.tracked, s.lost_at.is_some())
        };
        assert!(!tracked && lost, "a rollback ends socket presence and starts the grace before HTTP");
        drop(server);
        assert_eq!(task.await.unwrap(), End::Dropped);
    }

    #[test]
    fn terminal_codes_are_refusals() {
        assert_eq!(close_end(Some(CloseFrame { code: CloseCode::from(3500), reason: "".into() })), End::Refused(3500));
        assert_eq!(close_end(Some(CloseFrame { code: CloseCode::from(3001), reason: "".into() })), End::Dropped);
        assert_eq!(close_end(None), End::Dropped);
    }
}
