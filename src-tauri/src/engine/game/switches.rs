// Fixes that can be turned off for everyone without a release: their names in `launcherOff` of a small
// document our admins edit (GET /mod/server-events, PUT /admin/mod-events; it reaches launchers within
// five minutes). The rest of the document is for the game mod.
// The return of our mod goes out by steps: `"launcherShare": {"own-mod-return": 5}` is the whole percent of
// computers that have it, nobody while there is no number. Testers need no number, `launcherOff` stops them too.
// The update without the installer goes by steps for testers as well: `fast-update-beta` is their number.
//
// Read when a game starts, at most once in ten minutes, and the names are kept on disk. No network
// keeps the last answer; no answer yet leaves the fixes on.
use crate::engine::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const PATH: &str = "/mod/server-events";
const FIELD: &str = "launcherOff";
const SHARES: &str = "launcherShare";
const FRESH: Duration = Duration::from_secs(10 * 60);
/// The longest a launch waits for the list.
const WAIT: Duration = Duration::from_millis(1500);

/// The sound library of 1.20.2–1.21.11 (openal.rs).
pub(crate) const STEADY_OPENAL: &str = "steady-openal";
/// The arguments of the game in a file on machines with an AMD card (short_line.rs).
pub(crate) const SHORT_LINE: &str = "short-line";
/// Our mod put back into builds it was taken out of for nothing (`return_wrongly_quarantined_mod`).
pub(crate) const OWN_MOD_RETURN: &str = "own-mod-return";
/// The exe of the launcher swapped in place, without the installer (core/selfdelta.rs).
pub(crate) const FAST_UPDATE: &str = "fast-update";
const FAST_UPDATE_BETA: &str = "fast-update-beta";

/// One window profile on a PC with two of them (window_carry.rs).
#[cfg(target_os = "windows")]
pub(crate) const WINDOW_PROFILE: &str = "window-profile";

fn copy_path() -> PathBuf {
    data_dir().join("launcher-switches.json")
}

fn listed(list: &Value, name: &str) -> bool {
    list["off"].as_array().is_some_and(|off| off.iter().any(|x| x.as_str() == Some(name)))
}

/// Asked by several steps of one launch and by launches in a row: one request answers them all, and a
/// failed one is not repeated at once.
fn due(asked: &mut Option<Instant>, now: Instant) -> bool {
    if asked.is_some_and(|at| now.duration_since(at) < FRESH) {
        return false;
    }
    *asked = Some(now);
    true
}

/// The names out of the document, `None` when it is not that document at all.
fn names_in(document: &Value) -> Option<Value> {
    document["servers"].is_array().then(|| json!({ "off": document.get(FIELD).cloned().unwrap_or_else(|| json!([])), "share": document[SHARES] }))
}

async fn refresh(url: &str, copy: &Path) {
    let Ok(Ok(document)) = tokio::time::timeout(WAIT, get_json(url)).await else { return };
    if let Some(list) = names_in(&document) {
        write_json_quiet(copy, &list);
    }
}

/// Whether the fix is turned off.
pub(crate) async fn off(name: &str) -> bool {
    static ASKED: Mutex<Option<Instant>> = Mutex::new(None);
    let copy = copy_path();
    if ASKED.lock().is_ok_and(|mut asked| due(&mut asked, Instant::now())) {
        refresh(&format!("{MILLIDA_API}{PATH}"), &copy).await;
    }
    let list = std::fs::read(copy).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    closed(&list, name, beta_channel(), computer_seed)
}

/// The place in the queue hangs on the fix, not on the version: an update moves nobody in or out.
fn closed(list: &Value, name: &str, tester: bool, seed: impl Fn() -> String) -> bool {
    let step = match name {
        OWN_MOD_RETURN if !tester => Some(name),
        FAST_UPDATE => Some(if tester { FAST_UPDATE_BETA } else { name }),
        _ => None,
    };
    listed(list, name) || step.is_some_and(|step| place(&seed(), step) >= share_of(&json!({ "share": list["share"][step] })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_fix_named_in_the_list_is_off() {
        let list = json!({ "off": ["short-line", 7] });
        assert!(listed(&list, SHORT_LINE) && !listed(&list, STEADY_OPENAL));
        for nothing in [json!({ "off": [] }), json!({ "off": "short-line" }), json!({}), Value::Null] {
            assert!(!listed(&nothing, SHORT_LINE), "a list nobody can read turns nothing off: {nothing}");
        }
    }

    #[test]
    fn the_names_are_taken_out_of_the_document_of_the_mod() {
        let live = json!({ "version": 1, "servers": [], "launcherOff": ["short-line"], "launcherShare": { "own-mod-return": 5 } });
        assert!(listed(&names_in(&live).unwrap(), SHORT_LINE) && names_in(&live).unwrap()["share"][OWN_MOD_RETURN] == 5);
        assert_eq!(names_in(&json!({ "version": 1, "servers": [] })), Some(json!({ "off": [], "share": null })), "nothing is turned off today");
        assert_eq!(names_in(&json!({ "message": "Not Found" })), None, "an answer of another kind does not turn a fix back on");
    }

    #[test]
    fn the_return_opens_to_a_share_and_keeps_those_it_has() {
        let open = |list: Value, tester| (0..2000).filter(|n| !closed(&list, OWN_MOD_RETURN, tester, || format!("pc-{n}"))).collect::<Vec<_>>();
        let at = |share: Value| open(json!({ "share": { "own-mod-return": share } }), false);
        let (five, quarter) = (at(json!(5)), at(json!(25)));
        assert!((70..130).contains(&five.len()) && (440..560).contains(&quarter.len()), "{} and {}", five.len(), quarter.len());
        assert!(five.iter().all(|n| quarter.contains(n)) && at(json!(100)).len() == 2000);
        assert!([json!(0), json!("5"), json!(101), Value::Null].into_iter().all(|slip| at(slip).is_empty()));
        assert!(open(Value::Null, true).len() == 2000 && open(json!({ "off": ["own-mod-return"] }), true).is_empty(), "testers");
        assert!(!closed(&Value::Null, SHORT_LINE, false, || panic!("only the return goes by steps")));
    }

    #[test]
    fn the_update_without_the_installer_is_closed_until_the_server_opens_it() {
        let open = |list: Value, tester| (0..2000).filter(|n| !closed(&list, FAST_UPDATE, tester, || format!("pc-{n}"))).count();
        for nothing in [Value::Null, json!({ "off": [], "share": null }), json!({ "share": { "own-mod-return": 100 } }), json!({ "share": { "fast-update": "100", "fast-update-beta": 101 } })] {
            assert_eq!((open(nothing.clone(), true), open(nothing.clone(), false)), (0, 0), "{nothing}");
        }
        let testers = json!({ "share": { "fast-update-beta": 100 } });
        assert_eq!((open(testers.clone(), true), open(testers, false)), (2000, 0), "testers first");
        let some = json!({ "share": { "fast-update": 25 } });
        assert!(open(some.clone(), true) == 0 && (440..560).contains(&open(some, false)), "the number of everybody is not the testers'");
        let stopped = json!({ "off": ["fast-update"], "share": { "fast-update": 100, "fast-update-beta": 100 } });
        assert_eq!((open(stopped.clone(), true), open(stopped, false)), (0, 0), "one word stops both");
    }

    #[test]
    fn the_list_is_asked_once_in_ten_minutes_even_when_it_did_not_come() {
        let (mut asked, t0) = (None, Instant::now());
        assert!(due(&mut asked, t0));
        assert!(!due(&mut asked, t0 + Duration::from_secs(60)), "the second step of the same launch");
        assert!(due(&mut asked, t0 + FRESH));
    }

    #[tokio::test]
    async fn no_answer_keeps_the_last_list() {
        let copy = std::env::temp_dir().join(format!("millida-switches-{}.json", std::process::id()));
        std::fs::write(&copy, r#"{"off":["steady-openal"]}"#).unwrap();
        refresh("http://127.0.0.1:9/mod/server-events", &copy).await;
        let kept: Value = serde_json::from_slice(&std::fs::read(&copy).unwrap()).unwrap();
        assert!(listed(&kept, STEADY_OPENAL));
        let _ = std::fs::remove_file(copy);
    }
}
