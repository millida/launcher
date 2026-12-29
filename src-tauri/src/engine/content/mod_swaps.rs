// What the launcher replaced in a build by itself, and the way back. Before a start it moves mods to the version they run
// with (launch_fix.rs, clashes.rs, prelaunch.rs), and until 29.12.2026 the player was told a name and had no way back. The jar
// that was there is now kept whole next to the build with its catalogue record: the way back needs neither the network nor
// the catalogue, which does not list a file made for another game. Local files only; no keys, no network.
use crate::engine::*;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

/// In the folder of the build, out of mods/: the loader must not see these jars.
const FOLDER: &str = ".millida-before";
const LIST: &str = "swaps.json";

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
struct ModSwap {
    /// The jar that is in the build now.
    file: String,
    /// Its version as the catalogue names it.
    to: String,
    /// The record of the jar that was there; the jar itself lies in FOLDER under its own name.
    before: ContentEntry,
    /// The player asked for it back while the game was starting: done ahead of the next start.
    #[serde(default)]
    asked: bool,
}

/// One replaced mod as the notice names it.
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct SwapNote {
    pub file: String,
    pub title: String,
    pub from: String,
    pub to: String,
}

impl ModSwap {
    fn note(&self) -> SwapNote {
        let title = if self.before.title.is_empty() { self.before.file_name.clone() } else { self.before.title.clone() };
        SwapNote { file: self.file.clone(), title, from: self.before.version_number.clone(), to: self.to.clone() }
    }
}

/// Replacements since `begin_swaps`, by build. A build without an entry is being changed by the player: nothing is kept.
fn sessions() -> &'static Mutex<HashMap<String, Vec<ModSwap>>> {
    static OPEN: OnceLock<Mutex<HashMap<String, Vec<ModSwap>>>> = OnceLock::new();
    OPEN.get_or_init(Default::default)
}

/// Moves of one mod in a row are one replacement, and a mod that came back to where it was is none.
fn merge(list: &mut Vec<ModSwap>, old: &ContentEntry, next: &ContentEntry) {
    let Some(at) = list.iter().position(|s| s.file == old.file_name) else {
        list.push(ModSwap { file: next.file_name.clone(), to: next.version_number.clone(), before: old.clone(), asked: false });
        return;
    };
    if list[at].before.version_id == next.version_id {
        list.remove(at);
        return;
    }
    list[at].file = next.file_name.clone();
    list[at].to = next.version_number.clone();
}

fn load(folder: &Path) -> Vec<ModSwap> {
    std::fs::read(folder.join(LIST)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// Writes the list and drops the jars nobody can ask for any more. An empty list takes the folder with it.
fn save(folder: &Path, list: &[ModSwap]) -> Result<(), String> {
    if list.is_empty() {
        let _ = std::fs::remove_dir_all(folder);
        return Ok(());
    }
    write_json_atomic(&folder.join(LIST), list)?;
    for e in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name != LIST && !list.iter().any(|s| s.before.file_name == name) {
            let _ = std::fs::remove_file(e.path());
        }
    }
    Ok(())
}

fn has_mod(mods: &Path, file: &str) -> bool {
    mods.join(file).exists() || mods.join(format!("{file}.disabled")).exists()
}

/// The new replacements next to the earlier ones that can still be undone.
fn joined(mods: &Path, saved: Vec<ModSwap>, new: Vec<ModSwap>) -> Vec<ModSwap> {
    let mut all: Vec<ModSwap> = saved.into_iter().filter(|s| has_mod(mods, &s.file) && !new.iter().any(|n| n.before.file_name == s.file || n.file == s.file)).collect();
    all.extend(new);
    all
}

/// Puts one jar back over the one that took its place, or leaves the build as it was.
fn put_back(mods: &Path, folder: &Path, swap: &ModSwap) -> Result<(), String> {
    let old = safe_file_name(&swap.before.file_name)?;
    let new = safe_file_name(&swap.file)?;
    let kept = safe_child(folder, &old)?;
    if !kept.exists() {
        return Err("Файл не найден".into());
    }
    let (new_on, new_off) = (safe_child(mods, &new)?, safe_child(mods, &format!("{new}.disabled"))?);
    let off = new_off.exists() && !new_on.exists();
    let target = safe_child(mods, &if off { format!("{old}.disabled") } else { old.clone() })?;
    std::fs::rename(&kept, &target).map_err(|e| format!("Не удалось поставить {} — закрой игру и повтори: {}", old, e))?;
    for stale in [new_on, new_off] {
        if stale != target && stale.exists() {
            if let Err(e) = std::fs::remove_file(&stale) {
                // Two copies of a mod stop the loader: the build stays on the new one until the file is free.
                let _ = std::fs::rename(&target, &kept);
                return Err(format!("Файл занят другой программой — закрой игру и папку сборки, затем повтори: {}", e));
            }
        }
    }
    Ok(())
}

fn places(profile: &str) -> (PathBuf, PathBuf) {
    let dir = profile_dir(profile);
    (dir.join(content_dir("mod")), dir.join(FOLDER))
}

/// From here on what replaces a mod of the build is the launcher, not the player.
pub(crate) fn begin_swaps(profile: &str) {
    if let Ok(mut open) = sessions().lock() {
        open.insert(profile.to_string(), vec![]);
    }
}

/// Keeps the jar about to be replaced. Without it the replacement still goes on, only there is no way back.
pub(super) fn keep_before(profile: &str, kind: &str, old: &ContentEntry) {
    let ours = kind == "mod" && sessions().lock().is_ok_and(|open| open.get(profile).is_some_and(|list| !list.iter().any(|s| s.file == old.file_name)));
    if !ours {
        return;
    }
    let (mods, folder) = places(profile);
    let (from, to) = (mods.join(&old.file_name), folder.join(&old.file_name));
    let kept = std::fs::create_dir_all(&folder).and_then(|_| {
        let _ = std::fs::remove_file(&to);
        std::fs::hard_link(&from, &to).or_else(|_| std::fs::copy(&from, &to).map(|_| ()))
    });
    if let Err(e) = kept {
        eprintln!("[swaps] {profile}: {} is not kept: {e}", old.file_name);
    }
}

pub(super) fn note_swap(profile: &str, kind: &str, old: &ContentEntry, next: &ContentEntry) {
    if kind != "mod" {
        return;
    }
    if let Some(list) = sessions().lock().ok().as_mut().and_then(|open| open.get_mut(profile)) {
        merge(list, old, next);
    }
}

/// What was replaced since `begin_swaps`; only what can be put back is named.
pub(crate) fn end_swaps(profile: &str) -> Vec<SwapNote> {
    let new = sessions().lock().ok().and_then(|mut open| open.remove(profile)).unwrap_or_default();
    if new.is_empty() {
        return vec![];
    }
    let (mods, folder) = places(profile);
    let new: Vec<ModSwap> = new.into_iter().filter(|s| folder.join(&s.before.file_name).exists()).collect();
    let notes = new.iter().map(ModSwap::note).collect();
    if let Err(e) = save(&folder, &joined(&mods, load(&folder), new)) {
        eprintln!("[swaps] {profile}: the list is not written: {e}");
        return vec![];
    }
    notes
}

/// Puts the jars back and pins them: the next start must not replace them again. Returns the titles.
fn undo(profile: &str, chosen: impl Fn(&ModSwap) -> bool) -> Result<Vec<String>, String> {
    assert_not_running(profile, "смени версию ещё раз")?;
    let (mods, folder) = places(profile);
    let (back, mut left): (Vec<ModSwap>, Vec<ModSwap>) = load(&folder).into_iter().partition(|s| chosen(s));
    let (mut titles, mut failed) = (vec![], None);
    for s in back {
        if !has_mod(&mods, &s.file) {
            continue;
        }
        if let Err(e) = put_back(&mods, &folder, &s) {
            failed = Some(e);
            left.push(s);
            continue;
        }
        if s.file != s.before.file_name {
            manifest_remove(profile, "mod", &s.file);
        }
        manifest_upsert(profile, s.before.clone());
        set_content_locked(profile, "mod", &s.before.file_name, true)?;
        titles.push(s.note().title);
    }
    save(&folder, &left)?;
    match failed {
        Some(e) => Err(e),
        None => Ok(titles),
    }
}

/// «Вернуть» of the notice. While the game is starting its jars are being read, so it waits for the next start.
/// `true` when the mods are back already.
pub fn undo_mod_swaps(profile: &str, files: &[String], starting: bool) -> Result<bool, String> {
    let named = |s: &ModSwap| files.contains(&s.file);
    if !starting && !running_games().iter().any(|p| p == profile) {
        return undo(profile, named).map(|_| true);
    }
    let folder = places(profile).1;
    let mut list = load(&folder);
    list.iter_mut().filter(|s| named(s)).for_each(|s| s.asked = true);
    save(&folder, &list).map(|_| false)
}

/// What the player asked back while the game was starting.
pub(crate) fn undo_asked(profile: &str) {
    if !load(&places(profile).1).iter().any(|s| s.asked) {
        return;
    }
    match undo(profile, |s| s.asked) {
        Ok(titles) => eprintln!("[swaps] {profile}: back as asked: {}", titles.join(", ")),
        Err(e) => eprintln!("[swaps] {profile}: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(file: &str, version: &str) -> ContentEntry {
        ContentEntry { kind: "mod".into(), file_name: file.into(), project_id: "p".into(), version_id: format!("id-{version}"), version_number: version.into(), title: "Armor HUD".into(), ..Default::default() }
    }

    fn build(name: &str) -> (PathBuf, PathBuf) {
        let dir = std::env::temp_dir().join(format!("millida-swaps-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (mods, folder) = (dir.join("mods"), dir.join(FOLDER));
        std::fs::create_dir_all(&mods).unwrap();
        std::fs::create_dir_all(&folder).unwrap();
        (mods, folder)
    }

    #[test]
    fn moves_in_a_row_are_one_replacement_and_a_mod_back_home_is_none() {
        let (a, b, c) = (entry("a.jar", "1"), entry("b.jar", "2"), entry("c.jar", "3"));
        let mut list = vec![];
        merge(&mut list, &a, &b);
        merge(&mut list, &b, &c);
        assert_eq!(list.iter().map(ModSwap::note).collect::<Vec<_>>(), [SwapNote { file: "c.jar".into(), title: "Armor HUD".into(), from: "1".into(), to: "3".into() }]);
        merge(&mut list, &c, &a);
        assert!(list.is_empty(), "the third move undid the first two");
    }

    #[test]
    fn the_jar_that_was_there_comes_back_whole() {
        // (jar in the build now, switched off since, jar that was there, what lies in mods/ after)
        for (case, now, off, was, want) in [
            ("renamed", "new.jar", false, "old.jar", "old.jar"),
            ("same-name", "mod.jar", false, "mod.jar", "mod.jar"),
            ("switched-off", "new.jar", true, "old.jar", "old.jar.disabled"),
        ] {
            let (mods, folder) = build(case);
            std::fs::write(mods.join(if off { format!("{now}.disabled") } else { now.to_string() }), b"new").unwrap();
            std::fs::write(folder.join(was), b"old").unwrap();
            put_back(&mods, &folder, &ModSwap { file: now.into(), before: entry(was, "1"), ..Default::default() }).unwrap();
            let left: Vec<String> = std::fs::read_dir(&mods).unwrap().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
            assert_eq!(left, [want], "{case}: one jar, never two copies of a mod");
            assert_eq!(std::fs::read(mods.join(want)).unwrap(), b"old", "{case}");
            let _ = std::fs::remove_dir_all(mods.parent().unwrap());
        }
    }

    #[test]
    fn without_the_kept_jar_the_build_stays_as_it_is() {
        let (mods, folder) = build("lost");
        std::fs::write(mods.join("new.jar"), b"new").unwrap();
        assert!(put_back(&mods, &folder, &ModSwap { file: "new.jar".into(), before: entry("old.jar", "1"), ..Default::default() }).is_err());
        assert!(mods.join("new.jar").exists(), "a mod is never lost for a way back that is not there");
        let _ = std::fs::remove_dir_all(mods.parent().unwrap());
    }

    #[test]
    fn an_earlier_replacement_can_still_be_undone_and_no_jar_is_kept_for_nothing() {
        let (mods, folder) = build("list");
        for f in ["iris-old.jar", "hud-old.jar", "gone-old.jar"] {
            std::fs::write(folder.join(f), b"x").unwrap();
        }
        for f in ["iris-new.jar", "hud-new.jar"] {
            std::fs::write(mods.join(f), b"x").unwrap();
        }
        let swap = |new: &str, old: &str| ModSwap { file: new.into(), before: entry(old, "1"), ..Default::default() };
        let all = joined(&mods, vec![swap("iris-new.jar", "iris-old.jar"), swap("gone-new.jar", "gone-old.jar")], vec![swap("hud-new.jar", "hud-old.jar")]);
        assert_eq!(all.iter().map(|s| s.file.as_str()).collect::<Vec<_>>(), ["iris-new.jar", "hud-new.jar"], "a mod the player took out since is not brought back");
        save(&folder, &all).unwrap();
        assert!(!folder.join("gone-old.jar").exists() && folder.join("iris-old.jar").exists());
        assert_eq!(load(&folder).len(), 2);
        save(&folder, &[]).unwrap();
        assert!(!folder.exists(), "nothing to undo leaves nothing on the disk");
        let _ = std::fs::remove_dir_all(mods.parent().unwrap());
    }
}
