// The list of launcher accounts (nick, kind, uuid; never a token). The core owns it: the webview keeps a copy in
// localStorage for its synchronous readers, and the game's account bridge (bridge.rs) answers from here even when
// the window is unloaded. Tokens stay in secrets.rs.
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::sync::Mutex;

use crate::engine::{data_dir, write_json_atomic};

const MAX_ACCOUNTS: usize = 64;
const MAX_TEXT: usize = 96;
/// The only fields a row may carry. Anything else (a stray `token`, a face image) is dropped on the way in.
const TEXT_FIELDS: [&str; 5] = ["id", "nick", "kind", "uuid", "xuid"];
const NUMBER_FIELDS: [&str; 2] = ["balance", "exp"];

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Book {
    pub active: String,
    pub accounts: Vec<Value>,
}

// Read-modify-write of one file: the window and the game's bridge may both change the list.
static LOCK: Mutex<()> = Mutex::new(());

fn file() -> std::path::PathBuf {
    data_dir().join("accounts.json")
}

fn text_of(v: &Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= MAX_TEXT && !s.contains(['\r', '\n', '\0'])).map(str::to_string)
}

/// Keeps well-formed rows only, whitelisted field by field, without duplicate ids.
pub fn clean(rows: Vec<Value>) -> Vec<Value> {
    let mut seen: Vec<String> = Vec::new();
    let mut out = Vec::new();
    for row in rows {
        let Some(obj) = row.as_object() else { continue };
        let (Some(id), Some(_), Some(_)) = (obj.get("id").and_then(text_of), obj.get("nick").and_then(text_of), obj.get("kind").and_then(text_of)) else {
            continue;
        };
        if seen.contains(&id) {
            continue;
        }
        let mut next = Map::new();
        for key in TEXT_FIELDS {
            if let Some(v) = obj.get(key).and_then(text_of) {
                next.insert(key.to_string(), Value::String(v));
            }
        }
        for key in NUMBER_FIELDS {
            if let Some(n) = obj.get(key).filter(|v| v.is_number()) {
                next.insert(key.to_string(), n.clone());
            }
        }
        seen.push(id);
        out.push(Value::Object(next));
        if out.len() >= MAX_ACCOUNTS {
            break;
        }
    }
    out
}

pub fn row_id(row: &Value) -> &str {
    row["id"].as_str().unwrap_or_default()
}

pub fn find<'a>(book: &'a Book, id: &str) -> Option<&'a Value> {
    book.accounts.iter().find(|r| row_id(r) == id)
}

/// An active id that points nowhere falls back to the first account.
fn fit_active(accounts: &[Value], active: &str) -> String {
    if accounts.iter().any(|r| row_id(r) == active) {
        active.to_string()
    } else {
        accounts.first().map(|r| row_id(r).to_string()).unwrap_or_default()
    }
}

pub fn normalized(accounts: Vec<Value>, active: &str) -> Book {
    let accounts = clean(accounts);
    let active = fit_active(&accounts, active);
    Book { active, accounts }
}

fn read() -> Option<Book> {
    let text = std::fs::read_to_string(file()).ok()?;
    let book: Book = serde_json::from_str(&text).ok()?;
    Some(normalized(book.accounts, &book.active))
}

/// None until the webview has handed its list over once (the first start after the update).
pub fn load() -> Option<Book> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    read()
}

pub fn replace(accounts: Vec<Value>, active: &str) -> Result<Book, String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let book = normalized(accounts, active);
    write_json_atomic(&file(), &book)?;
    Ok(book)
}

/// Read, change, write under one lock. The closure returns false to leave the file as it is.
pub fn change<F: FnOnce(&mut Book) -> bool>(f: F) -> Result<Book, String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut book = read().unwrap_or_default();
    if f(&mut book) {
        book = normalized(book.accounts, &book.active);
        write_json_atomic(&file(), &book)?;
    }
    Ok(book)
}

/// What the game may see: who is on the list and which one it runs as. No tokens (the book has none), no balance.
/// The Millida sign-in is not a player: it is shown only while a game still runs as it.
pub fn public_list(book: &Book, current: &str) -> Value {
    let current = if current.is_empty() { book.active.as_str() } else { current };
    let rows: Vec<Value> = book
        .accounts
        .iter()
        .filter(|r| !matches!(r["kind"].as_str(), Some("millida" | "tg")) || row_id(r) == current)
        .map(|r| {
            json!({
                "id": r["id"],
                "nick": r["nick"],
                "kind": r["kind"],
                "uuid": r.get("uuid").cloned().unwrap_or(Value::Null),
                "current": row_id(r) == current,
            })
        })
        .collect();
    json!({ "accounts": rows })
}

#[derive(Debug, PartialEq, Eq)]
pub enum RemoveError {
    Unknown,
    Current,
}

/// The account the game runs as cannot be removed from inside the game.
pub fn remove_row(book: &mut Book, id: &str, current: &str) -> Result<(), RemoveError> {
    if find(book, id).is_none() {
        return Err(RemoveError::Unknown);
    }
    if id == current {
        return Err(RemoveError::Current);
    }
    book.accounts.retain(|r| row_id(r) != id);
    Ok(())
}

/// The numbers a refreshed Microsoft session changes on its row.
pub fn patch_row(book: &mut Book, id: &str, patch: &[(&str, Value)]) {
    if let Some(obj) = book.accounts.iter_mut().find(|r| row_id(r) == id).and_then(Value::as_object_mut) {
        for (k, v) in patch {
            if !v.is_null() {
                obj.insert((*k).to_string(), v.clone());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(id: &str, nick: &str, kind: &str) -> Value {
        json!({ "id": id, "nick": nick, "kind": kind })
    }

    #[test]
    fn rows_lose_everything_but_the_whitelist() {
        let dirty = json!({
            "id": "a1", "nick": "Steve", "kind": "microsoft", "uuid": "u", "exp": 5,
            "token": "SECRET", "avatar": "data:image/png;base64,AAAA", "mc_token": "SECRET2"
        });
        let out = clean(vec![dirty]);
        assert_eq!(out.len(), 1);
        let text = out[0].to_string();
        assert!(!text.contains("SECRET") && !text.contains("avatar"), "{text}");
        assert_eq!(out[0]["exp"], 5);
    }

    #[test]
    fn broken_and_repeated_rows_are_dropped() {
        let out = clean(vec![row("a1", "Steve", "offline"), row("a1", "Other", "offline"), json!({"id": "", "nick": "x", "kind": "offline"}), json!("x"), json!({"id": "b", "nick": "n"})]);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["nick"], "Steve");
    }

    #[test]
    fn active_falls_back_to_the_first_row() {
        let book = normalized(vec![row("a1", "Steve", "offline"), row("a2", "Alex", "offline")], "gone");
        assert_eq!(book.active, "a1");
        assert_eq!(normalized(vec![], "gone").active, "");
    }

    #[test]
    fn the_game_list_has_no_secrets_and_marks_the_current_one() {
        let book = normalized(vec![json!({"id": "a1", "nick": "Steve", "kind": "microsoft", "uuid": "u1", "balance": 9, "exp": 1, "token": "SECRET"}), row("a2", "Alex", "offline")], "a1");
        let list = public_list(&book, "a2");
        let text = list.to_string();
        assert!(!text.contains("SECRET") && !text.contains("balance") && !text.contains("exp"), "{text}");
        assert_eq!(list["accounts"][0]["current"], false);
        assert_eq!(list["accounts"][1]["current"], true);
        assert_eq!(public_list(&book, "")["accounts"][0]["current"], true, "the launcher's active account stands in when the game names none");
    }

    #[test]
    fn the_millida_sign_in_is_not_a_player_in_the_game_list() {
        let book = normalized(vec![row("m", "Steve", "millida"), row("a", "Steve", "offline"), row("b", "Alex", "microsoft")], "a");
        let ids = |current: &str| public_list(&book, current)["accounts"].as_array().unwrap().iter().map(|r| r["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        assert_eq!(ids("a"), ["a", "b"]);
        assert_eq!(ids("m"), ["m", "a", "b"], "a game started before the change still sees who it runs as");
    }

    #[test]
    fn the_running_account_cannot_be_removed() {
        let mut book = normalized(vec![row("a1", "Steve", "offline"), row("a2", "Alex", "offline")], "a1");
        assert_eq!(remove_row(&mut book, "a1", "a1"), Err(RemoveError::Current));
        assert_eq!(remove_row(&mut book, "zz", "a1"), Err(RemoveError::Unknown));
        assert_eq!(remove_row(&mut book, "a2", "a1"), Ok(()));
        assert_eq!(book.accounts.len(), 1);
    }

    #[test]
    fn a_refresh_patches_the_row_and_skips_nulls() {
        let mut book = normalized(vec![row("a1", "Steve", "microsoft")], "a1");
        patch_row(&mut book, "a1", &[("exp", json!(99)), ("uuid", Value::Null)]);
        assert_eq!(book.accounts[0]["exp"], 99);
        assert!(book.accounts[0].get("uuid").is_none());
    }
}
