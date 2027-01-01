// The player's key bindings that a new build threw out of the shared settings, brought back from a build that still
// has them.
//
// Until 2.33.1 a build started for the first time got no bindings, the game wrote its own, and they went to the shared
// copy as the player's choice: the next start of every other build took them (31.12.2026). A build that has not been
// started since still holds the player's bindings, and its first start with this version would wipe them for good.
//
// Whoever reset the bindings on purpose must not get the old ones back, and the files look the same. The order of
// events tells them apart: the fault needs a build made after this one was last closed, and leaves the default
// bindings in it from its first day, so a reset by hand after that changes nothing. No such build, and the shared copy
// is right, being the newer of the two. Both files are copied beside themselves before anything is written. No network.
use super::common_share::{last_shared, shared_options_path, shares_options};
use super::fpsboost::{decode_options, encode_options, enabled_jars, patch, settings_of, Options};
use super::options_fit::{for_shared, is_binding, out_of_the_box};
use crate::engine::*;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const DONE: &str = "bindingsBack";
/// In common/: when this version first shared settings here. A build made later got its bindings and proves nothing.
const SINCE: &str = "bindings-since";
const COPY_OF_BUILD: &str = "millida-options-before-keys.txt";
const COPY_OF_SHARED: &str = "options-before-keys.txt";
/// The game has thirty bindings and more; fewer than this in a file say nothing about them.
const ENOUGH: usize = 10;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Keys {
    /// Too few to judge by.
    Unknown,
    /// Every binding of the game is what it is out of the box.
    Default,
    Own,
}

fn keys_of(rows: &[(String, String)]) -> Keys {
    let known: Vec<bool> =
        rows.iter().filter_map(|(k, v)| Some(for_shared(k, v)? == out_of_the_box(k)?)).collect();
    if known.iter().any(|usual| !usual) {
        Keys::Own
    } else if known.len() < ENOUGH {
        Keys::Unknown
    } else {
        Keys::Default
    }
}

/// Another build that shares its settings.
#[derive(Clone, Copy, Debug)]
struct Other {
    made: SystemTime,
    /// When it last gave its settings or took the shared ones.
    synced: Option<SystemTime>,
    keys: Keys,
    /// The own mod carried the bindings into new builds of 1.21.11 itself: the fault passed them by.
    kept_by_mod: bool,
}

/// Whether the default bindings of the shared copy came from a new build and not from the player.
fn thrown_out(last_closed: SystemTime, since: SystemTime, others: &[Other]) -> bool {
    others.iter().any(|new| {
        let could = new.made > last_closed && new.made < since && new.keys == Keys::Default && !new.kept_by_mod;
        // An older build closed with the default bindings before the new one was there: they were reset by hand.
        let by_hand = || {
            others.iter().any(|old| {
                old.made <= last_closed && old.keys == Keys::Default && old.synced.is_some_and(|at| at > last_closed && at < new.made)
            })
        };
        could && !by_hand()
    })
}

fn rows_of(path: &Path) -> Option<Options> {
    std::fs::read(path).ok().map(|b| decode_options(&b))
}

/// A name nothing has yet: an earlier copy is what the player may need most.
fn free_name(path: PathBuf) -> PathBuf {
    let (stem, dir) = (path.file_stem().unwrap_or_default().to_string_lossy().to_string(), path.with_file_name(""));
    std::iter::once(path)
        .chain((2..100).map(|n| dir.join(format!("{stem}-{n}.txt"))))
        .find(|p| !p.exists())
        .unwrap_or_else(|| dir.join(format!("{stem}-100.txt")))
}

/// The shared copy takes every binding of the build. False when there is nothing to bring back.
fn trust_build(build: &Path, shared: &Path) -> Result<bool, String> {
    let (Some(own), Some(mut common)) = (rows_of(build), rows_of(shared)) else { return Ok(false) };
    if keys_of(&own.rows) != Keys::Own || keys_of(&common.rows) != Keys::Default {
        return Ok(false);
    }
    let copy = |from: &Path, name: &str| std::fs::copy(from, free_name(from.with_file_name(name))).map(|_| ()).map_err(|e| e.to_string());
    copy(build, COPY_OF_BUILD)?;
    copy(shared, COPY_OF_SHARED)?;
    for (k, v) in own.rows.iter().filter(|(k, _)| is_binding(k)) {
        let Some(v) = for_shared(k, v) else { continue };
        match common.rows.iter_mut().find(|(ck, _)| ck == k) {
            Some(row) => row.1 = v,
            None => common.rows.push((k.clone(), v)),
        }
    }
    write_bytes_atomic(shared, &encode_options(&common))?;
    Ok(true)
}

fn other_of(p: &Profile) -> Option<Other> {
    let dir = profile_dir(&p.name);
    Some(Other {
        made: std::fs::metadata(&dir).and_then(|m| m.created()).ok()?,
        synced: last_shared(&dir),
        keys: rows_of(&dir.join("options.txt")).map_or(Keys::Unknown, |o| keys_of(&o.rows)),
        kept_by_mod: p.version == "1.21.11" && enabled_jars(&p.name).iter().any(|j| j.starts_with("millida-mod")),
    })
}

/// When this version began to share settings on this computer; noted at the first call.
fn since(common: &Path) -> SystemTime {
    let mark = common.join(SINCE);
    if let Ok(at) = std::fs::metadata(&mark).and_then(|m| m.modified()) {
        return at;
    }
    if let Err(e) = std::fs::create_dir_all(common).and_then(|()| std::fs::write(&mark, "")) {
        eprintln!("[keys] {}: {e}", mark.display());
    }
    SystemTime::now()
}

/// Before the build takes the shared settings. True when its bindings went back into them.
pub(super) fn bring_back(profile: &str) -> bool {
    let Some(shared) = shared_options_path(profile) else { return false };
    let since = since(&shared.with_file_name(""));
    let build = profile_dir(profile);
    let Some(last_closed) = last_shared(&build) else { return false };
    if settings_of(profile)[DONE].as_bool() == Some(true) {
        return false;
    }
    // The cheap question first: almost nobody has the default bindings in one file and their own in the other.
    let own = build.join("options.txt");
    let differ = rows_of(&own).is_some_and(|o| keys_of(&o.rows) == Keys::Own) && rows_of(&shared).is_some_and(|o| keys_of(&o.rows) == Keys::Default);
    if !differ {
        return false;
    }
    let others: Vec<Other> =
        load_profiles().iter().filter(|p| p.name != profile && shares_options(&p.name)).filter_map(other_of).collect();
    if !thrown_out(last_closed, since, &others) {
        return false;
    }
    match trust_build(&own, &shared) {
        Ok(true) => {
            patch(profile, vec![(DONE, Value::Bool(true))]);
            true
        }
        Ok(false) => false,
        Err(e) => {
            eprintln!("[keys] {profile}: {e}");
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn at(day: u64) -> SystemTime {
        SystemTime::UNIX_EPOCH + Duration::from_secs(day * 86_400)
    }

    fn other(made: u64, synced: u64, keys: Keys) -> Other {
        Other { made: at(made), synced: Some(at(synced)), keys, kept_by_mod: false }
    }

    /// The build was closed on day 10, this version came on day 30.
    #[test]
    fn only_a_build_made_in_between_puts_the_blame_on_us() {
        let cases = [
            (vec![other(20, 21, Keys::Default)], true, "a new build with the game's bindings: the fault"),
            (vec![], false, "no other build: the player's own doing"),
            (vec![other(5, 20, Keys::Default)], false, "reset by hand in an old build: the newer change wins"),
            (vec![other(5, 15, Keys::Default), other(20, 21, Keys::Default)], false, "reset by hand first, a new build after"),
            (vec![other(5, 25, Keys::Default), other(20, 21, Keys::Default)], true, "the old build got them from the new one"),
            (vec![other(20, 21, Keys::Own)], false, "the new build has bindings of the player"),
            (vec![other(20, 21, Keys::Unknown)], false, "the new build never wrote its bindings"),
            (vec![other(31, 32, Keys::Default)], false, "made with this version: it got the bindings, so they were reset by hand"),
            (vec![other(8, 9, Keys::Default)], false, "made before this one was closed"),
            (vec![Other { kept_by_mod: true, ..other(20, 21, Keys::Default) }], false, "the mod had carried the bindings there"),
        ];
        for (others, want, why) in cases {
            assert_eq!(thrown_out(at(10), at(30), &others), want, "{why}");
        }
    }

    fn file(sprint: &str, extra: &str) -> String {
        let usual = [("forward", "w"), ("left", "a"), ("back", "s"), ("right", "d"), ("jump", "space"), ("sneak", "left.shift"), ("drop", "q"), ("inventory", "e"), ("chat", "t"), ("swapOffhand", "f")];
        let keys: String = usual.iter().map(|(a, k)| format!("key_key.{a}:key.keyboard.{k}\n")).collect();
        format!("fov:0.5\n{keys}key_key.sprint:key.keyboard.{sprint}\n{extra}")
    }

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("millida-keys-back-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("build")).unwrap();
        std::fs::create_dir_all(d.join("common")).unwrap();
        d
    }

    #[test]
    fn the_bindings_come_back_and_both_files_are_kept() {
        let dir = temp("back");
        let (build, shared) = (dir.join("build/options.txt"), dir.join("common/options.txt"));
        let read = |p: &Path| std::fs::read_to_string(p).unwrap();
        let (mine, common) = (file("r", "key_key.map:key.keyboard.j\n"), file("left.control", "key_key.map:key.keyboard.m\nrenderDistance:9\n"));
        std::fs::write(&build, &mine).unwrap();
        std::fs::write(&shared, &common).unwrap();
        assert_eq!(trust_build(&build, &shared), Ok(true));
        assert!(read(&shared).contains("key_key.sprint:key.keyboard.r\n") && read(&shared).contains("key_key.map:key.keyboard.j\n"));
        assert!(read(&shared).contains("renderDistance:9"), "the other settings are not touched");
        assert_eq!(read(&dir.join("build").join(COPY_OF_BUILD)), mine);
        assert_eq!(read(&dir.join("common").join(COPY_OF_SHARED)), common);
        assert_eq!(trust_build(&build, &shared), Ok(false), "nothing left to bring back");
        std::fs::write(&shared, &common).unwrap();
        assert_eq!(trust_build(&build, &shared), Ok(true));
        assert_eq!(read(&dir.join("common/options-before-keys-2.txt")), common, "the first copy is not written over");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn default_bindings_everywhere_change_nothing() {
        let dir = temp("same");
        let (build, shared) = (dir.join("build/options.txt"), dir.join("common/options.txt"));
        for (mine, common, why) in [
            (file("left.control", ""), file("left.control", ""), "the game's bindings in both"),
            (file("r", ""), file("r", ""), "the player's in both"),
            (file("left.control", ""), file("r", ""), "the player's in the shared copy"),
            (file("r", ""), "fov:0.5\nkey_key.sprint:key.keyboard.left.control\n".into(), "too few bindings to judge by"),
        ] {
            std::fs::write(&build, &mine).unwrap();
            std::fs::write(&shared, &common).unwrap();
            assert_eq!(trust_build(&build, &shared), Ok(false), "{why}");
            assert_eq!(std::fs::read_to_string(&shared).unwrap(), common, "{why}");
            assert_eq!(std::fs::read_dir(dir.join("common")).unwrap().count(), 1, "no copy without a change: {why}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn numbers_of_an_old_game_are_read_as_bindings_too() {
        let rows: Vec<(String, String)> = [("forward", "17"), ("left", "30"), ("back", "31"), ("right", "32"), ("jump", "57"), ("sneak", "42"), ("sprint", "29"), ("drop", "16"), ("inventory", "18"), ("chat", "20")]
            .iter()
            .map(|(a, k)| (format!("key_key.{a}"), k.to_string()))
            .collect();
        assert_eq!(keys_of(&rows), Keys::Default);
        let mut mine = rows;
        mine[6].1 = "19".into();
        assert_eq!(keys_of(&mine), Keys::Own);
    }
}
