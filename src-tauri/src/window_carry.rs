// Which window profile a PC with two of them goes on with, and the choices carried from the one it leaves. Windows only.
// Files: webview-carry.json in the launcher's data folder; the profile that is left stays on disk for a month.
//! Until 2.28.1 a rescue profile (webview_health.rs) served only the first window of a start: the one opened from the
//! tray came up on the usual profile. A person had two launchers in turn, each with its own favourites, outfits and chosen
//! mode, and counted as two installs (2 119 PCs on 25.12.2026). Sign-in, settings and builds are on disk and were the same.
//!
//! The profile the person really uses is kept. The usual one, when it was opened lately: what the other has and it lacks
//! is carried over, nothing of its own is replaced. Otherwise the rescue profile stays, now for every window.

#![cfg_attr(not(target_os = "windows"), allow(dead_code))]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// Rescues written by older versions are looked at once; from this one on a rescue profile serves every window.
const SETTLED_SINCE: &str = "2.28.1";
/// Opened within this long of each other: both are in use, and the window from the tray is the one people see.
const BOTH_IN_USE: Duration = Duration::from_secs(3 * 86_400);
/// How long the profile that was left stays on disk.
const LEFT_KEPT: Duration = Duration::from_secs(30 * 86_400);
const MOST_KEYS: usize = 3_000;
const MOST_BYTES: usize = 3 * 1024 * 1024;

const SCRIPT: &str = include_str!("window_carry.js");

pub(crate) fn from_before(version: &str) -> bool {
    crate::engine::is_newer(SETTLED_SINCE, version)
}

/// When a page last opened its storage in this WebView2 data folder. The database rewrites its log at every opening.
pub(crate) fn last_opened(user_data: &Path) -> Option<SystemTime> {
    let storage = user_data.join("EBWebView").join("Default").join("Local Storage").join("leveldb");
    std::fs::read_dir(storage).ok()?.flatten().filter_map(|e| e.metadata().ok()?.modified().ok()).max()
}

pub(crate) fn usual_in_use(usual: Option<SystemTime>, rescue: Option<SystemTime>) -> bool {
    match (usual, rescue) {
        (Some(usual), Some(rescue)) => rescue.duration_since(usual).map_or(true, |behind| behind <= BOTH_IN_USE),
        (usual, _) => usual.is_some(),
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub(crate) struct Carry {
    pub at: u64,
    /// The folder of the profile that was left.
    pub from: String,
    pub data: BTreeMap<String, String>,
    #[serde(default)]
    pub done: bool,
}

fn file() -> PathBuf {
    crate::engine::data_dir().join("webview-carry.json")
}

fn read_at(file: &Path) -> Option<Carry> {
    serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()
}

fn put_at(file: &Path, from: &str, data: BTreeMap<String, String>, now: u64) -> Result<(), String> {
    let bytes: usize = data.iter().map(|(k, v)| k.len() + v.len()).sum();
    if data.len() > MOST_KEYS || bytes > MOST_BYTES {
        return Err(format!("too much to carry: {} keys, {bytes} bytes", data.len()));
    }
    crate::engine::write_json_atomic(file, &Carry { at: now, from: from.to_string(), data, done: false })
}

pub(crate) fn put(from: &str, data: BTreeMap<String, String>) -> Result<(), String> {
    put_at(&file(), from, data, now())
}

/// The values reached the usual profile. The file stays: it names the folder that must not be cleaned up yet.
pub(crate) fn finish() {
    let Some(carry) = read_at(&file()).filter(|c| !c.done) else { return };
    let done = Carry { done: true, data: BTreeMap::new(), ..carry };
    if let Err(e) = crate::engine::write_json_atomic(&file(), &done) {
        eprintln!("[webview] the hand-over was not closed: {e}");
    }
}

fn left_at(file: &Path, folder: &str, now: u64) -> bool {
    read_at(file).is_some_and(|c| c.from == folder && now.saturating_sub(c.at) < LEFT_KEPT.as_secs())
}

/// The profile somebody left lately is not cleaned up with the others.
pub(crate) fn left_lately(folder: &str) -> bool {
    left_at(&file(), folder, now())
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// For the page of the profile that is left: hands its values to `window_carry_put`, and again when the window goes
/// away, with what was chosen in it since.
pub(crate) fn give_script() -> String {
    format!(
        "(function(){{var give=function(){{window.__TAURI_INTERNALS__.invoke('window_carry_put',{{data:({SCRIPT})('give')}}).catch(function(e){{console.warn('[carry]',e)}})}};\
         give();document.addEventListener('visibilitychange',function(){{if(document.hidden)give()}});window.addEventListener('pagehide',give)}})()"
    )
}

fn take_script_of(carry: &Carry) -> Option<String> {
    if carry.done || carry.data.is_empty() {
        return None;
    }
    let given = serde_json::json!({ "at": carry.at, "data": carry.data });
    Some(format!("try{{if(location.hostname==='tauri.localhost'||location.protocol==='tauri:')({SCRIPT})('take',{given})}}catch(e){{console.warn('[carry]',e)}}"))
}

/// Runs before the page's own scripts in the next window of the usual profile, while something waits to be carried.
pub(crate) fn take_script() -> Option<String> {
    take_script_of(&read_at(&file())?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(day: u64) -> Option<SystemTime> {
        Some(UNIX_EPOCH + Duration::from_secs(day * 86_400))
    }

    #[test]
    fn the_profile_the_person_uses_is_kept() {
        let cases = [
            (at(100), at(100), true, "both the same day: the first window and the ones from the tray"),
            (at(98), at(100), true, "the tray was not used over a weekend"),
            (at(100), at(60), true, "the rescue profile is long out of use"),
            (at(70), at(100), false, "a month in the rescue profile: the usual one would bring back old choices"),
            (None, at(100), false, "the usual one never opened a page"),
            (at(100), None, true, "the rescue one never did"),
            (None, None, false, "nothing is known: nothing changes"),
        ];
        for (usual, rescue, want, why) in cases {
            assert_eq!(usual_in_use(usual, rescue), want, "{why}");
        }
    }

    #[test]
    fn only_rescues_of_older_versions_are_looked_at() {
        assert!(from_before("2.12.0") && from_before("2.28.0"));
        assert!(!from_before(SETTLED_SINCE), "a rescue of this version is right already");
    }

    #[test]
    fn a_carry_is_taken_once_and_its_folder_outlives_it() {
        let file = std::env::temp_dir().join(format!("millida-carry-{}.json", std::process::id()));
        let data = BTreeMap::from([("m-catalog-stars".to_string(), "[\"</script>\"]".to_string())]);
        put_at(&file, "webview-fresh-5", data.clone(), 1_000).unwrap();
        let carry = read_at(&file).unwrap();
        assert_eq!((carry.done, &carry.data), (false, &data));
        let script = take_script_of(&carry).unwrap();
        assert!(script.contains("('take',{") && script.contains("\"at\":1000") && script.contains("tauri.localhost"), "only our own page");
        assert_eq!(take_script_of(&Carry { done: true, ..carry }), None, "the next window is left alone");
        assert!(left_at(&file, "webview-fresh-5", 2_000) && !left_at(&file, "webview-fresh-6", 2_000));
        assert!(!left_at(&file, "webview-fresh-5", 1_000 + LEFT_KEPT.as_secs()), "a month later it is only disk space");
        assert!(put_at(&file, "webview-fresh-5", BTreeMap::from([("m-note-x".to_string(), "x".repeat(MOST_BYTES))]), 1).is_err());
        let _ = std::fs::remove_file(file);
    }

    #[test]
    fn the_page_hands_its_values_to_a_registered_command() {
        assert!(give_script().contains("window_carry_put") && include_str!("lib.rs").contains("commands::system::window_carry_put"));
    }
}
