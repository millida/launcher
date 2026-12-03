// Message format between the launcher and the mod over WebSocket (handshake, frames, JSON with the track and the cover). No network requests. The launch key is checked on connect.
use base64::Engine as _;
use serde_json::{json, Value};
use sha1::{Digest as _, Sha1};
use std::sync::Arc;
use std::time::Instant;

pub const PATH: &str = "/media";
pub const MAX_MESSAGE: usize = 64 * 1024;
pub const MAX_TEXT: usize = 128;
pub const MAX_COVER: u32 = 64;
pub const KEY_BYTES: usize = 32;
// Constant from the WebSocket standard (RFC 6455) for the handshake. Not a secret.
const ACCEPT_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const NUDGE_MILLIS: u64 = 1500;
pub const MAX_SEEK_MS: u64 = 100 * 24 * 60 * 60 * 1000;
pub const MAX_VOLUME: u8 = 100;
pub const MAX_SOURCES: usize = 8;
// Leaves room for a "#n" suffix inside the 128 characters the mod keeps, so an id it echoes back matches.
const MAX_SOURCE_ID: usize = 120;

pub const OP_TEXT: u8 = 0x1;
pub const OP_CLOSE: u8 = 0x8;
pub const OP_PING: u8 = 0x9;
pub const OP_PONG: u8 = 0xA;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    Play,
    Pause,
    Next,
    Previous,
    Seek(u64),
    Volume(u8),
    /// An id the mod picked from the `sources` line; the platform drops ids it did not hand out.
    Source(String),
}

/// One media session of the system, as the hub's "where it plays from" list shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Source {
    pub id: String,
    pub app: String,
    pub playing: bool,
    pub current: bool,
}

pub(crate) type Sources = Arc<Vec<Source>>;

#[derive(Debug, PartialEq, Eq)]
pub struct Cover {
    pub key: String,
    pub size: u32,
    pub argb: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct NowPlaying {
    pub title: String,
    pub artist: String,
    pub app: String,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub playing: bool,
    pub can_seek: bool,
    pub sampled: Instant,
    pub cover: Option<Arc<Cover>>,
    /// The player's own volume 0-100, `None` where the system does not expose it.
    pub volume: Option<u8>,
}

impl NowPlaying {
    pub fn position_at(&self, now: Instant) -> u64 {
        let at = if self.playing {
            self.position_ms.saturating_add(now.saturating_duration_since(self.sampled).as_millis() as u64)
        } else {
            self.position_ms
        };
        if self.duration_ms > 0 { at.min(self.duration_ms) } else { at }
    }

    /// A reading that only confirms where the track was expected to be is not worth a message.
    pub fn same_as(&self, other: &NowPlaying) -> bool {
        self.title == other.title
            && self.artist == other.artist
            && self.app == other.app
            && self.playing == other.playing
            && self.can_seek == other.can_seek
            && self.duration_ms == other.duration_ms
            && self.volume == other.volume
            && self.cover.as_ref().map(|c| &c.key) == other.cover.as_ref().map(|c| &c.key)
            && self.position_at(other.sampled).abs_diff(other.position_ms) < NUDGE_MILLIS
    }
}

pub fn clip(text: &str) -> String {
    text.trim().chars().filter(|c| !c.is_control()).take(MAX_TEXT).collect()
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

pub fn new_key() -> String {
    use aes_gcm::aead::rand_core::RngCore;
    let mut bytes = [0u8; KEY_BYTES];
    aes_gcm::aead::OsRng.fill_bytes(&mut bytes);
    hex(&bytes)
}

pub fn state_message(now_playing: Option<&NowPlaying>, now: Instant) -> String {
    match now_playing {
        Some(np) if !np.title.is_empty() => {
            let mut message = json!({
                "type": "state",
                "title": clip(&np.title),
                "artist": clip(&np.artist),
                "app": clip(&np.app),
                "positionMs": np.position_at(now),
                "durationMs": np.duration_ms,
                "playing": np.playing,
                "canSeek": np.can_seek && np.duration_ms > 0,
                "coverKey": np.cover.as_ref().map(|c| c.key.clone()),
            });
            if let Some(level) = np.volume {
                message["volume"] = json!(level.min(MAX_VOLUME));
            }
            message.to_string()
        }
        _ => json!({ "type": "state", "title": "" }).to_string(),
    }
}

pub fn sources_message(sources: &[Source]) -> String {
    let list: Vec<Value> = sources
        .iter()
        .take(MAX_SOURCES)
        .map(|s| json!({ "id": s.id, "app": clip(&s.app), "playing": s.playing, "current": s.current }))
        .collect();
    json!({ "type": "sources", "sources": list }).to_string()
}

/// Ids for the `sources` line, one per session in order. They are what the mod
/// echoes back after clipping, so they are clipped here and kept distinct.
pub fn source_ids<'a>(raw: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut ids = Vec::new();
    for raw in raw {
        let clipped: String = clip(raw).chars().take(MAX_SOURCE_ID).collect();
        let base = match clipped.trim_end() {
            "" => "player".to_string(),
            text => text.to_string(),
        };
        let mut id = base.clone();
        let mut copy = 1;
        while !seen.insert(id.clone()) {
            copy += 1;
            id = format!("{base}#{copy}");
        }
        ids.push(id);
    }
    ids
}

// A 64x64 pixel cover, ARGB in base64, goes to the mod over the local socket.
pub fn cover_message(cover: &Cover) -> String {
    json!({
        "type": "cover",
        "key": cover.key,
        "size": cover.size,
        "argb": base64::engine::general_purpose::STANDARD.encode(&cover.argb),
    })
    .to_string()
}

/// A one-off line for the island, such as a saved clip. `kind` picks the icon.
pub fn notice_message(kind: &str, title: &str, detail: &str, positive: bool) -> String {
    json!({
        "type": "notice",
        "kind": clip(kind),
        "title": clip(title),
        "detail": clip(detail),
        "positive": positive,
    })
    .to_string()
}

/// One five-second window of frames and memory from the mod (`PerfReport`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerfSample {
    pub fps: u32,
    pub world: bool,
    pub throttled: bool,
    pub heap_mb: u32,
    pub max_mb: u32,
    /// Share of the window spent collecting garbage, -1 when the JVM did not say.
    pub gc_pct: i32,
}

const MAX_PERF_FPS: f64 = 1000.0;
const MAX_PERF_MB: f64 = 1_048_576.0;

fn bounded(value: Option<&Value>, max: f64) -> Option<f64> {
    value?.as_f64().filter(|v| v.is_finite() && *v >= 0.0).map(|v| v.min(max))
}

pub fn parse_perf(text: &str) -> Option<PerfSample> {
    if text.len() > MAX_MESSAGE {
        return None;
    }
    let value: Value = serde_json::from_str(text).ok()?;
    if value.get("type")?.as_str()? != "perf" {
        return None;
    }
    let gc = value.get("gcPct").and_then(Value::as_f64).filter(|v| v.is_finite()).unwrap_or(-1.0);
    Some(PerfSample {
        fps: bounded(value.get("fps"), MAX_PERF_FPS)? as u32,
        world: value.get("world")?.as_bool()?,
        throttled: value.get("throttled").and_then(Value::as_bool).unwrap_or(false),
        heap_mb: bounded(value.get("heapMb"), MAX_PERF_MB).unwrap_or(0.0) as u32,
        max_mb: bounded(value.get("maxMb"), MAX_PERF_MB).unwrap_or(0.0) as u32,
        gc_pct: if gc < 0.0 { -1 } else { gc.min(100.0) as i32 },
    })
}

pub fn parse_command(text: &str) -> Option<Command> {
    if text.len() > MAX_MESSAGE {
        return None;
    }
    let value: Value = serde_json::from_str(text).ok()?;
    if value.get("type")?.as_str()? != "command" {
        return None;
    }
    match value.get("command")?.as_str()? {
        "play" => Some(Command::Play),
        "pause" => Some(Command::Pause),
        "next" => Some(Command::Next),
        "previous" => Some(Command::Previous),
        "seek" => seek_target(value.get("positionMs")?).map(Command::Seek),
        "volume" => volume_level(value.get("level")?).map(Command::Volume),
        "source" => {
            let id = clip(value.get("id")?.as_str()?);
            (!id.is_empty()).then_some(Command::Source(id))
        }
        _ => None,
    }
}

fn volume_level(value: &Value) -> Option<u8> {
    let level = value.as_f64().filter(|level| level.is_finite())?;
    Some(level.round().clamp(0.0, f64::from(MAX_VOLUME)) as u8)
}

fn seek_target(value: &Value) -> Option<u64> {
    let ms = value.as_f64().filter(|ms| ms.is_finite() && *ms >= 0.0)?;
    Some((ms as u64).min(MAX_SEEK_MS))
}

pub fn cover_key(source: &[u8]) -> String {
    hex(&Sha1::digest(source))
}

/// Both sides are compared in full so the time taken does not reveal how much of the key matched.
pub fn key_matches(offered: &str, key: &str) -> bool {
    let (a, b) = (offered.as_bytes(), key.as_bytes());
    if a.len() != b.len() || b.is_empty() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    BadRequest,
    Unauthorized,
    NotFound,
}

pub fn accept_value(client_key: &str) -> String {
    let mut sha = Sha1::new();
    sha.update(client_key.as_bytes());
    sha.update(ACCEPT_GUID.as_bytes());
    base64::engine::general_purpose::STANDARD.encode(sha.finalize())
}

/// Checks an upgrade request head and returns the Sec-WebSocket-Accept value to answer with.
pub fn check_upgrade(head: &str, key: &str) -> Result<String, Refusal> {
    let mut lines = head.split("\r\n");
    let request = lines.next().unwrap_or_default();
    let mut parts = request.split(' ');
    let (method, target, version) = (parts.next(), parts.next(), parts.next());
    if method != Some("GET") || !version.is_some_and(|v| v.starts_with("HTTP/1.1")) {
        return Err(Refusal::BadRequest);
    }
    let (mut upgrade, mut connection, mut client_key, mut authorization, mut ws_version) =
        (false, false, None, None, None);
    for line in lines {
        let Some((name, value)) = line.split_once(':') else { continue };
        let value = value.trim();
        match name.trim().to_ascii_lowercase().as_str() {
            "upgrade" => upgrade = value.eq_ignore_ascii_case("websocket"),
            "connection" => connection = value.to_ascii_lowercase().split(',').any(|t| t.trim() == "upgrade"),
            "sec-websocket-key" => client_key = Some(value.to_string()),
            "sec-websocket-version" => ws_version = Some(value.to_string()),
            "authorization" => authorization = Some(value.to_string()),
            _ => {}
        }
    }
    let offered = authorization.as_deref().and_then(|a| a.strip_prefix("Bearer ")).map(str::trim);
    if !offered.is_some_and(|o| key_matches(o, key)) {
        return Err(Refusal::Unauthorized);
    }
    if target != Some(PATH) {
        return Err(Refusal::NotFound);
    }
    let client_key = client_key.filter(|k| !k.is_empty() && k.len() <= 64);
    match (upgrade && connection && ws_version.as_deref() == Some("13"), client_key) {
        (true, Some(k)) => Ok(accept_value(&k)),
        _ => Err(Refusal::BadRequest),
    }
}

pub fn switching(accept: &str) -> String {
    format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n",
        accept
    )
}

pub fn refusal(reason: &Refusal) -> &'static str {
    match reason {
        Refusal::BadRequest => "HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        Refusal::Unauthorized => "HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        Refusal::NotFound => "HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
    }
}

/// A server frame: unmasked, never fragmented.
pub fn frame(opcode: u8, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 10);
    out.push(0x80 | opcode);
    match payload.len() {
        n if n < 126 => out.push(n as u8),
        n if n <= 0xFFFF => {
            out.push(126);
            out.extend_from_slice(&(n as u16).to_be_bytes());
        }
        n => {
            out.push(127);
            out.extend_from_slice(&(n as u64).to_be_bytes());
        }
    }
    out.extend_from_slice(payload);
    out
}

pub fn close_frame(code: u16) -> Vec<u8> {
    frame(OP_CLOSE, &code.to_be_bytes())
}

#[derive(Debug, PartialEq, Eq)]
pub struct FrameHead {
    pub fin: bool,
    pub opcode: u8,
    pub length: u64,
    pub extra: usize,
}

#[derive(Debug, PartialEq, Eq)]
pub enum FrameError {
    Reserved,
    Unmasked,
    TooBig,
    Control,
}

/// Reads the first two bytes of a client frame; `extra` is how many length bytes follow.
pub fn frame_head(first: u8, second: u8) -> Result<FrameHead, FrameError> {
    if first & 0x70 != 0 {
        return Err(FrameError::Reserved);
    }
    if second & 0x80 == 0 {
        return Err(FrameError::Unmasked);
    }
    let fin = first & 0x80 != 0;
    let opcode = first & 0x0F;
    let (length, extra) = match second & 0x7F {
        126 => (0, 2),
        127 => (0, 8),
        n => (n as u64, 0),
    };
    if opcode & 0x08 != 0 && (!fin || extra != 0) {
        return Err(FrameError::Control);
    }
    Ok(FrameHead { fin, opcode, length, extra })
}

pub fn frame_length(head: &FrameHead, extended: &[u8]) -> Result<usize, FrameError> {
    let length = if head.extra == 0 {
        head.length
    } else {
        extended.iter().fold(0u64, |acc, b| (acc << 8) | *b as u64)
    };
    if length > MAX_MESSAGE as u64 {
        return Err(FrameError::TooBig);
    }
    Ok(length as usize)
}

pub fn unmask(mask: [u8; 4], payload: &mut [u8]) {
    for (i, byte) in payload.iter_mut().enumerate() {
        *byte ^= mask[i & 3];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Mod line -> what the lag helper gets. Pinned because a malformed line
    /// from any local process with the key must never read as a lagging game.
    #[test]
    fn perf_lines_are_read_strictly() {
        let ok = parse_perf(r#"{"type":"perf","fps":24,"world":true,"throttled":false,"heapMb":3900,"maxMb":4096,"gcPct":12}"#);
        assert_eq!(
            ok,
            Some(PerfSample { fps: 24, world: true, throttled: false, heap_mb: 3900, max_mb: 4096, gc_pct: 12 }),
            "a normal window must reach the helper whole"
        );
        let cases: [(&str, bool, &str); 5] = [
            (r#"{"type":"perf","world":true}"#, false, "no fps: nothing to judge"),
            (r#"{"type":"perf","fps":-5,"world":true}"#, false, "negative fps is garbage, not a lag"),
            (r#"{"type":"perf","fps":30}"#, false, "without world the helper cannot tell a menu from the game"),
            (r#"{"type":"command","command":"play"}"#, false, "a media command is not a frame report"),
            (r#"{"type":"perf","fps":99999,"world":true,"gcPct":500}"#, true, "huge values are clamped, not trusted"),
        ];
        for (line, want, why) in cases {
            assert_eq!(parse_perf(line).is_some(), want, "{why}");
        }
        let clamped = parse_perf(r#"{"type":"perf","fps":99999,"world":true,"gcPct":500}"#).unwrap();
        assert_eq!((clamped.fps, clamped.gc_pct), (1000, 100), "clamping keeps fps and gc share in range");
        assert_eq!(parse_perf(r#"{"type":"perf","fps":10,"world":true}"#).unwrap().gc_pct, -1, "no gc share means unknown, not zero");
    }
    use std::time::Duration;

    const KEY: &str = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

    fn head(auth: Option<&str>, path: &str) -> String {
        let mut h = format!(
            "GET {} HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n",
            path
        );
        if let Some(a) = auth {
            h.push_str(&format!("Authorization: {}\r\n", a));
        }
        h.push_str("\r\n");
        h
    }

    fn track(playing: bool, at: Instant) -> NowPlaying {
        NowPlaying {
            title: "Blinding Lights".into(),
            artist: "The Weeknd".into(),
            app: "Spotify".into(),
            position_ms: 72_000,
            duration_ms: 200_000,
            playing,
            can_seek: true,
            sampled: at,
            cover: None,
            volume: None,
        }
    }

    #[test]
    fn upgrade_verdicts() {
        let cases: [(&str, String, Result<String, Refusal>); 7] = [
            ("the right key upgrades with the RFC 6455 sample accept", head(Some(&format!("Bearer {}", KEY)), PATH),
                Ok("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=".into())),
            ("no key is the reason the server exists to refuse", head(None, PATH), Err(Refusal::Unauthorized)),
            ("a wrong key of the same length must not pass", head(Some(&format!("Bearer {}", KEY.replace('0', "1"))), PATH),
                Err(Refusal::Unauthorized)),
            ("a key prefix must not pass", head(Some(&format!("Bearer {}", &KEY[..32])), PATH), Err(Refusal::Unauthorized)),
            ("another scheme is not the bearer key", head(Some(&format!("Basic {}", KEY)), PATH), Err(Refusal::Unauthorized)),
            ("the key is checked before the path, so paths cannot be probed", head(None, "/other"), Err(Refusal::Unauthorized)),
            ("only /media is served", head(Some(&format!("Bearer {}", KEY)), "/other"), Err(Refusal::NotFound)),
        ];
        for (why, request, expected) in cases {
            assert_eq!(check_upgrade(&request, KEY), expected, "{}", why);
        }
        let plain = "GET /media HTTP/1.1\r\nAuthorization: Bearer ".to_string() + KEY + "\r\n\r\n";
        assert_eq!(check_upgrade(&plain, KEY), Err(Refusal::BadRequest), "a plain HTTP request is not an upgrade");
    }

    #[test]
    fn empty_key_never_matches() {
        assert!(!key_matches("", ""), "an empty launcher key would let every connection in");
    }

    #[test]
    fn keys_are_fresh_hex() {
        let (a, b) = (new_key(), new_key());
        assert_eq!(a.len(), KEY_BYTES * 2, "the mod and docs/media.md expect 32 bytes in hex");
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()), "the key travels in an env var and a header");
        assert_ne!(a, b, "a key repeated between launches could be reused by another process");
    }

    #[test]
    fn command_verdicts() {
        let cases = [
            (r#"{"type":"command","command":"play"}"#, Some(Command::Play), "play"),
            (r#"{"type":"command","command":"pause"}"#, Some(Command::Pause), "pause"),
            (r#"{"type":"command","command":"next","extra":1}"#, Some(Command::Next), "extra fields are ignored"),
            (r#"{"type":"command","command":"previous"}"#, Some(Command::Previous), "previous"),
            (r#"{"type":"command","command":"seek","positionMs":72000}"#, Some(Command::Seek(72_000)), "seek carries the target"),
            (r#"{"type":"command","command":"seek","positionMs":1500.7}"#, Some(Command::Seek(1500)), "a fractional target is cut to whole milliseconds"),
            (r#"{"type":"command","command":"seek","positionMs":1e30}"#, Some(Command::Seek(MAX_SEEK_MS)), "a huge target is capped, so ticks never overflow"),
            (r#"{"type":"command","command":"seek","positionMs":-5}"#, None, "a negative target is not a position"),
            (r#"{"type":"command","command":"seek","positionMs":"10"}"#, None, "the target is a number, not a string"),
            (r#"{"type":"command","command":"seek"}"#, None, "a seek without a target goes nowhere"),
            (r#"{"type":"command","command":"volume","level":40}"#, Some(Command::Volume(40)), "volume carries the level"),
            (r#"{"type":"command","command":"volume","level":39.6}"#, Some(Command::Volume(40)), "a fractional level is rounded"),
            (r#"{"type":"command","command":"volume","level":250}"#, Some(Command::Volume(100)), "a level over 100 is clamped, never louder than the player allows"),
            (r#"{"type":"command","command":"volume","level":-7}"#, Some(Command::Volume(0)), "a negative level is clamped to silence"),
            (r#"{"type":"command","command":"volume","level":"40"}"#, None, "the level is a number, not a string"),
            (r#"{"type":"command","command":"volume"}"#, None, "a volume without a level goes nowhere"),
            (r#"{"type":"command","command":"source","id":" Spotify.exe "}"#, Some(Command::Source("Spotify.exe".into())), "an id is clipped the way the mod clips it"),
            (r#"{"type":"command","command":"source","id":""}"#, None, "an empty id names no session"),
            (r#"{"type":"command","command":"source","id":7}"#, None, "an id is a string"),
            (r#"{"type":"command","command":"stop"}"#, None, "only the commands of the protocol reach the player"),
            (r#"{"type":"state","command":"play"}"#, None, "a command needs its own type"),
            ("not json", None, "garbage is ignored, not fatal"),
        ];
        for (text, expected, why) in cases {
            assert_eq!(parse_command(text), expected, "{}", why);
        }
    }

    #[test]
    fn state_runs_on_while_playing() {
        let at = Instant::now();
        let later = at + Duration::from_millis(3000);
        let playing: Value = serde_json::from_str(&state_message(Some(&track(true, at)), later)).unwrap();
        assert_eq!(playing["positionMs"], 75_000, "a pulse must carry where the track is now, not where it was read");
        assert_eq!(playing["durationMs"], 200_000);
        assert_eq!(playing["playing"], true);
        assert_eq!(playing["canSeek"], true, "a player that seeks lets the island bar seek");
        assert_eq!(playing["coverKey"], Value::Null, "no cover is null, as docs/media.md says");
        let paused: Value = serde_json::from_str(&state_message(Some(&track(false, at)), later)).unwrap();
        assert_eq!(paused["positionMs"], 72_000, "a paused track stays where it stopped");
        let end = at + Duration::from_secs(1000);
        let past: Value = serde_json::from_str(&state_message(Some(&track(true, at)), end)).unwrap();
        assert_eq!(past["positionMs"], 200_000, "the position never runs past the end");
        let mut live = track(true, at);
        live.duration_ms = 0;
        let stream: Value = serde_json::from_str(&state_message(Some(&live), at)).unwrap();
        assert_eq!(stream["canSeek"], false, "a stream without length has nowhere to seek to");
    }

    #[test]
    fn volume_rides_on_the_state_only_when_known() {
        let at = Instant::now();
        let unknown: Value = serde_json::from_str(&state_message(Some(&track(true, at)), at)).unwrap();
        assert!(unknown.get("volume").is_none(), "no field makes the hub hide its slider, docs/media.md");
        let mut loud = track(true, at);
        loud.volume = Some(40);
        let known: Value = serde_json::from_str(&state_message(Some(&loud), at)).unwrap();
        assert_eq!(known["volume"], 40, "the slider shows the player's own level");
        let mut quieter = loud.clone();
        quieter.volume = Some(10);
        assert!(!loud.same_as(&quieter), "a volume change has to reach the game, or the slider snaps back");
    }

    #[test]
    fn sources_line_lists_at_most_eight() {
        let many: Vec<Source> = (0..12)
            .map(|i| Source { id: format!("p{i}"), app: "a\u{0}pp".into(), playing: i == 0, current: i == 1 })
            .collect();
        let value: Value = serde_json::from_str(&sources_message(&many)).unwrap();
        assert_eq!(value["type"], "sources", "the mod routes by type");
        let list = value["sources"].as_array().unwrap();
        assert_eq!(list.len(), MAX_SOURCES, "the hub list holds 8 players");
        assert_eq!(list[0], json!({"id": "p0", "app": "app", "playing": true, "current": false}));
        assert_eq!(list[1]["current"], true, "current marks the session the state describes");
    }

    #[test]
    fn source_ids_are_distinct_and_survive_the_mods_clip() {
        let long = "x".repeat(300);
        let ids = source_ids(["Chrome", "Chrome", "Chrome#2", "", long.as_str(), " Spotify.exe "]);
        assert_eq!(&ids[..4], &["Chrome", "Chrome#2", "Chrome#2#2", "player"], "two tabs of one browser must stay apart");
        assert!(ids[4].chars().count() <= MAX_TEXT, "the mod keeps 128 characters, a longer id would never match");
        assert_eq!(ids[5], "Spotify.exe", "the mod trims ids, so they are trimmed here too");
        let copy = source_ids([long.as_str(), long.as_str()]);
        assert!(copy[1].chars().count() <= MAX_TEXT, "the copy suffix fits too");
    }

    #[test]
    fn nothing_playing_is_an_empty_title() {
        let none: Value = serde_json::from_str(&state_message(None, Instant::now())).unwrap();
        assert_eq!(none, json!({"type": "state", "title": ""}), "the mod reads an empty title as nothing plays");
    }

    #[test]
    fn strings_are_clipped() {
        let mut long = track(true, Instant::now());
        long.title = "я".repeat(300);
        long.artist = "a\u{0}b".into();
        let value: Value = serde_json::from_str(&state_message(Some(&long), Instant::now())).unwrap();
        assert_eq!(value["title"].as_str().unwrap().chars().count(), MAX_TEXT, "strings are cut to 128 characters");
        assert_eq!(value["artist"], "ab", "control characters never reach the HUD font");
    }

    #[test]
    fn notice_is_clipped_like_every_string() {
        let value: Value = serde_json::from_str(&notice_message("clip", &"x".repeat(300), "a\u{7}b", true)).unwrap();
        assert_eq!(value["type"], "notice", "the mod routes by type");
        assert_eq!(value["title"].as_str().unwrap().len(), MAX_TEXT, "strings are cut to 128 characters");
        assert_eq!(value["detail"], "ab", "control characters never reach the HUD font");
        assert_eq!(value["positive"], true);
    }

    #[test]
    fn cover_message_is_base64_argb() {
        let cover = Cover { key: cover_key(b"jpeg"), size: 1, argb: vec![0xFF, 1, 2, 3] };
        let value: Value = serde_json::from_str(&cover_message(&cover)).unwrap();
        assert_eq!(value["argb"], "/wECAw==");
        assert_eq!(value["size"], 1);
        assert_eq!(value["key"].as_str().unwrap().len(), 40, "the key is a hex SHA-1");
    }

    #[test]
    fn same_reading_is_not_news() {
        let at = Instant::now();
        let first = track(true, at);
        let mut drift = track(true, at + Duration::from_millis(2000));
        drift.position_ms = 74_300;
        assert!(first.same_as(&drift), "a timeline tick that agrees with the clock must not spam the game");
        let mut seek = drift.clone();
        seek.position_ms = 10_000;
        assert!(!first.same_as(&seek), "a seek has to reach the game");
        let mut pause = drift.clone();
        pause.playing = false;
        assert!(!first.same_as(&pause), "a pause has to reach the game");
        let mut fixed = drift.clone();
        fixed.can_seek = false;
        assert!(!first.same_as(&fixed), "losing seek support has to reach the game, or its bar stays draggable");
    }

    #[test]
    fn frames_round_trip() {
        assert_eq!(frame(OP_TEXT, b"hi"), vec![0x81, 2, b'h', b'i']);
        let medium = frame(OP_TEXT, &[0u8; 300]);
        assert_eq!(&medium[..4], &[0x81, 126, 0x01, 0x2C], "lengths over 125 use the 16-bit form");
        assert_eq!(close_frame(1000), vec![0x88, 2, 0x03, 0xE8]);
        let head = frame_head(0x81, 0x80 | 126).unwrap();
        assert_eq!(frame_length(&head, &[0x01, 0x2C]), Ok(300));
        let mut payload = *b"ok";
        let mask = [1, 2, 3, 4];
        unmask(mask, &mut payload);
        unmask(mask, &mut payload);
        assert_eq!(&payload, b"ok");
    }

    #[test]
    fn frame_head_verdicts() {
        let cases = [
            (0x81, 0x05, Err(FrameError::Unmasked), "a client frame must be masked"),
            (0xC1, 0x85, Err(FrameError::Reserved), "no extension was negotiated"),
            (0x09, 0x80, Err(FrameError::Control), "control frames are never fragmented"),
            (0x89, 0x80 | 126, Err(FrameError::Control), "control frames are short"),
        ];
        for (first, second, expected, why) in cases {
            assert_eq!(frame_head(first, second), expected, "{}", why);
        }
        let big = frame_head(0x81, 0x80 | 127).unwrap();
        assert_eq!(frame_length(&big, &[0, 0, 0, 0, 0, 1, 0, 1]), Err(FrameError::TooBig), "messages stop at 64 KB");
    }
}
