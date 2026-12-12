//! Incoming calls while the launcher window is gone (tray, running game).
//!
//! The page rings and answers calls itself, but an unloaded window has no page. The core's
//! account socket (realtime_core.rs) gets the same call envelopes in the personal channel, and
//! on every connect the mailbox is read once for invites that came while no socket was up.
//! A fresh invite becomes a system notification; its click opens the window, whose page takes
//! the invite from the mailbox and rings as usual. Nothing here answers or declines a call.
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::Value;

const TOPIC: &str = "calls";
const MAILBOX: &str = "/friends/call/poll";
const FRIENDS: &str = "/friends";
const OPEN_LINK: &str = "millida://friends";
/// The page stops ringing after 45 s (state/call.ts RING_TIMEOUT_MS): an older invite is over.
const RING_FOR_MS: u64 = 45_000;
const REMEMBER: Duration = Duration::from_secs(120);
const MAX_NICK_CHARS: usize = 32;
const ENDED: [&str; 5] = ["accept", "decline", "cancel", "end", "busy"];

static CURSOR: AtomicU64 = AtomicU64::new(0);
static RUNG: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());

#[derive(Debug, PartialEq, Eq)]
struct Ring {
    call_id: String,
    from: String,
}

/// A one-to-one invite. Group voice envelopes carry a room id and are not rung by the core.
fn ring_of(envelope: &Value) -> Option<Ring> {
    if envelope.get("kind").and_then(Value::as_str) != Some("invite") {
        return None;
    }
    if envelope.get("data").and_then(|d| d.get("roomId")).is_some_and(|r| !r.is_null()) {
        return None;
    }
    let call_id = envelope.get("callId").and_then(Value::as_str).filter(|c| !c.is_empty())?;
    let from = envelope.get("from").and_then(Value::as_str).filter(|f| !f.is_empty())?;
    Some(Ring { call_id: call_id.to_owned(), from: from.to_owned() })
}

/// Invites from a mailbox read that still ring: fresh by the server's own clock and not ended.
fn still_ringing(events: &[Value], server_now: u64) -> Vec<Ring> {
    let ended = |call_id: &str| {
        events.iter().any(|e| {
            e.get("callId").and_then(Value::as_str) == Some(call_id) && e.get("kind").and_then(Value::as_str).is_some_and(|k| ENDED.contains(&k))
        })
    };
    events
        .iter()
        .filter(|e| e.get("ts").and_then(Value::as_u64).is_some_and(|ts| server_now.saturating_sub(ts) < RING_FOR_MS))
        .filter_map(ring_of)
        .filter(|r| !ended(&r.call_id))
        .collect()
}

fn note_seq(envelope: &Value) {
    if let Some(seq) = envelope.get("seq").and_then(Value::as_u64) {
        CURSOR.fetch_max(seq, Ordering::SeqCst);
    }
}

/// The socket and the mailbox can both bring the same invite: one notification per call.
fn first_time(call_id: &str, now: Instant) -> bool {
    let mut rung = RUNG.lock().unwrap_or_else(|e| e.into_inner());
    rung.retain(|(_, at)| now.saturating_duration_since(*at) < REMEMBER);
    if rung.iter().any(|(id, _)| id == call_id) {
        return false;
    }
    rung.push((call_id.to_owned(), now));
    true
}

/// The nickname from the player's own friends list: the envelope names only an id.
fn nick_in(friends: &Value, user_id: &str) -> Option<String> {
    let nick = friends
        .get("friends")?
        .as_array()?
        .iter()
        .find(|f| f.get("userId").and_then(Value::as_str) == Some(user_id))?
        .get("nickname")?
        .as_str()?
        .trim();
    let ok = !nick.is_empty() && nick.chars().count() <= MAX_NICK_CHARS && !nick.chars().any(char::is_control);
    ok.then(|| nick.to_owned())
}

async fn friend_nick(user_id: &str) -> Option<String> {
    let friends = crate::engine::millida_api_auth_in(FRIENDS.into(), "GET".into(), None, None, None, None).await.ok()?;
    nick_in(&friends, user_id)
}

fn announce(ring: Ring) {
    if !first_time(&ring.call_id, Instant::now()) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let title = friend_nick(&ring.from).await.unwrap_or_else(|| crate::engine::ui("Входящий звонок"));
        crate::notify::show_opening(&title, &crate::engine::ui("Звонит — ответить можно в лаунчере"), OPEN_LINK);
    });
}

/// A publication in the personal channel of the core's account socket.
pub fn pushed(data: &Value) {
    if data.get("t").and_then(Value::as_str) != Some(TOPIC) {
        return;
    }
    let Some(envelope) = data.get("e") else { return };
    note_seq(envelope);
    if let Some(ring) = ring_of(envelope) {
        announce(ring);
    }
}

/// Reads the mailbox once after the core's account socket connects.
pub fn catch_up() {
    tauri::async_runtime::spawn(async {
        let path = format!("{MAILBOX}?after={}&wait=0", CURSOR.load(Ordering::SeqCst));
        let answer = match crate::engine::millida_api_auth_in(path, "GET".into(), None, None, None, None).await {
            Ok(answer) => answer,
            Err(e) => {
                eprintln!("[call_ring] the call mailbox was not read: {e}");
                return;
            }
        };
        if let Some(cursor) = answer.get("cursor").and_then(Value::as_u64) {
            CURSOR.fetch_max(cursor, Ordering::SeqCst);
        }
        let Some(events) = answer.get("events").and_then(Value::as_array) else { return };
        events.iter().for_each(note_seq);
        let server_now = answer.get("now").and_then(Value::as_u64).unwrap_or(0);
        for ring in still_ringing(events, server_now) {
            announce(ring);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn envelope(seq: u64, call_id: &str, kind: &str, ts: u64) -> Value {
        json!({ "seq": seq, "callId": call_id, "from": "u-7", "kind": kind, "data": {}, "ts": ts })
    }

    #[test]
    fn only_a_one_to_one_invite_rings() {
        assert_eq!(ring_of(&envelope(1, "c1", "invite", 0)), Some(Ring { call_id: "c1".into(), from: "u-7".into() }));
        assert_eq!(ring_of(&envelope(2, "c1", "offer", 0)), None, "signalling of a call in progress is not a ring");
        let mut room = envelope(3, "c2", "invite", 0);
        room["data"] = json!({ "roomId": "r1" });
        assert_eq!(ring_of(&room), None, "group voice is not rung by the core");
        assert_eq!(ring_of(&json!({ "kind": "invite", "callId": "", "from": "u-7" })), None);
    }

    #[test]
    fn a_mailbox_read_rings_only_fresh_invites_that_did_not_end() {
        let now = 1_000_000;
        let events = vec![
            envelope(1, "old", "invite", now - RING_FOR_MS - 1),
            envelope(2, "gone", "invite", now - 1_000),
            envelope(3, "gone", "cancel", now - 500),
            envelope(4, "live", "invite", now - 2_000),
        ];
        let rings: Vec<String> = still_ringing(&events, now).into_iter().map(|r| r.call_id).collect();
        assert_eq!(rings, vec!["live".to_string()]);
    }

    #[test]
    fn one_call_rings_once() {
        let at = Instant::now();
        assert!(first_time("once-1", at));
        assert!(!first_time("once-1", at), "the socket and the mailbox bring the same invite");
        assert!(first_time("once-1", at + REMEMBER), "a remembered call is forgotten after a while");
    }

    #[test]
    fn the_nickname_comes_only_from_the_friends_list() {
        let friends = json!({ "friends": [{ "userId": "u-7", "nickname": "Steve" }, { "userId": "u-8", "nickname": "a\u{0007}b" }] });
        assert_eq!(nick_in(&friends, "u-7").as_deref(), Some("Steve"));
        assert_eq!(nick_in(&friends, "u-8"), None, "control characters never reach a system notification");
        assert_eq!(nick_in(&friends, "u-9"), None, "a stranger is announced without a name");
    }
}
