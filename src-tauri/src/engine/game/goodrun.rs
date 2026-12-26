// Remembers which mods a build had the last time the game ran well, keeps those files and puts them back on request. Works in the modpack folder, no network.
//! The mods of the last launch that went well. A crash with no named cause is answered with «put
//! back what worked»: the files are kept beside the build (hard links, so they take no room while
//! the build has them too), and a mod updated or deleted since then comes back as it was.

use serde::{Deserialize, Serialize};

use crate::engine::{
    content_dir, good_mods_dir, is_millida_mod_file, keep_good_mods, load_profiles, milli_snapshot_restore, profile_dir, restore_good_mods,
    running_games, save_profiles, trusted_pack_slug, write_json_quiet, Profile,
};

const GOOD_RUN_FILE: &str = "millida-last-good.json";
/// The way back from the last restore.
const UNDO_FILE: &str = "millida-good-undo.json";

/// A game that ran this long started: loading a big pack takes two minutes, and a crash of a mod
/// set comes by then.
pub(crate) const GOOD_RUN_SECS: u64 = 180;
/// A crash later than this came in a build that runs, so the row starts from it.
const RAN_SECS: u64 = 600;

/// More new mods than this is a rebuilt pack rather than «the mod I just
/// added»: switching all of them off is not one fix, so it is not offered.
pub(crate) const ADDED_OFFER_MAX: usize = 40;

#[derive(Serialize, Deserialize, Default)]
struct GoodRun {
    at: u64,
    mods: Vec<String>,
    /// Mods the last change brought: they stay known after the build has run well with them.
    #[serde(default)]
    last_added: Vec<String>,
    /// Crashes in a row since then.
    #[serde(default)]
    crashes: u32,
    /// The build whose mods are kept (`keep_good_mods`).
    #[serde(default)]
    kept: Option<Kept>,
    /// The loader build of the last launch. A build with no pinned loader moves to the newest one by
    /// itself: Forge 47.4.28 broke the mods that ran on 47.4.27 (24.12.2026).
    #[serde(default)]
    ran_on: Option<String>,
}

/// Another game version or loader is another set of mods: nothing to go back to there.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
struct Kept {
    mc: String,
    loader: String,
    /// As the profile pins it.
    loader_version: Option<String>,
    /// As the game ran.
    #[serde(default)]
    ran_on: Option<String>,
}

impl Kept {
    fn of(p: &Profile, ran_on: Option<String>) -> Self {
        Kept { mc: p.version.clone(), loader: p.loader_id(), loader_version: p.loader_version.clone(), ran_on }
    }

    /// The pin that brings the loader of that launch back.
    fn pin(&self) -> Option<String> {
        self.loader_version.clone().or_else(|| self.ran_on.clone())
    }
}

/// The loader build a game is started with, from its own command line: Forge and NeoForge get it as
/// an argument, Fabric and Quilt show it in the path of their library.
pub(crate) fn loader_build_in(args: &[String]) -> Option<String> {
    let after = |flag: &str| args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned();
    after("--fml.neoForgeVersion").or_else(|| after("--fml.forgeVersion")).or_else(|| {
        args.iter().find_map(|a| {
            let a = a.replace('\\', "/");
            ["/net/fabricmc/fabric-loader/", "/org/quiltmc/quilt-loader/"].iter().find_map(|dir| {
                let rest = &a[a.find(dir)? + dir.len()..];
                rest.split('/').next().filter(|v| v.starts_with(|c: char| c.is_ascii_digit())).map(str::to_string)
            })
        })
    })
}

/// The game of this build is starting on `loader`.
pub(crate) fn note_launch(profile: &str, loader: Option<String>) {
    let mut g = read_good_run(profile).unwrap_or_default();
    if g.ran_on != loader {
        g.ran_on = loader;
        write_good_run(profile, &g);
    }
}

#[derive(Serialize, Deserialize)]
struct Undo {
    snapshot: String,
    loader_version: Option<String>,
}

/// How the build differs from its last good launch.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Changed {
    /// Enabled now, not there then.
    pub new: Vec<String>,
    /// There then, not enabled now.
    pub gone: Vec<String>,
    /// The loader now and then, when they differ.
    pub loader: Option<(String, String)>,
}

impl Changed {
    fn is_empty(&self) -> bool {
        self.new.is_empty() && self.gone.is_empty() && self.loader.is_none()
    }

    /// One line per file, as the crash window lists them before the player presses.
    pub(crate) fn lines(&self) -> Vec<String> {
        let off = self.new.iter().map(|f| format!("− {f}"));
        let back = self.gone.iter().map(|f| format!("+ {f}"));
        let loader = self.loader.iter().map(|(now, then)| format!("{now} → {then}"));
        loader.chain(off).chain(back).collect()
    }
}

/// Enabled jars of the build's mods folder, sorted.
pub(crate) fn enabled_mod_files(profile: &str) -> Vec<String> {
    jars_in(&profile_dir(profile).join(content_dir("mod")))
}

fn jars_in(dir: &std::path::Path) -> Vec<String> {
    let mut out: Vec<String> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.path().is_file())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| n.to_ascii_lowercase().ends_with(".jar"))
                .collect()
        })
        .unwrap_or_default();
    out.sort();
    out
}

fn build_of(profile: &str) -> Option<Profile> {
    load_profiles().into_iter().find(|p| p.name == profile)
}

pub(super) fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn write_good_run(profile: &str, g: &GoodRun) {
    write_json_quiet(&profile_dir(profile).join(GOOD_RUN_FILE), g);
}

/// The launch with `mods` went well. Best effort: without the record the crash
/// dialog only loses one offer, the game itself is not affected.
pub(crate) fn record_good_run(profile: &str, mods: &[String]) {
    let before = read_good_run(profile).unwrap_or_default();
    let now = build_of(profile).map(|p| Kept::of(&p, before.ran_on.clone()));
    let pdir = profile_dir(profile);
    // A pack from our catalogue is put in order by its own description; mods changed while the
    // game ran have not run yet.
    let own_build = !mods.is_empty() && trusted_pack_slug(profile).is_none() && enabled_mod_files(profile) == mods;
    let same = before.kept == now && good_mods_dir(&pdir).is_some_and(|dir| jars_in(&dir) == mods);
    let mut kept = before.kept;
    if own_build && !same {
        match keep_good_mods(&pdir) {
            Ok(()) => kept = now,
            Err(e) => eprintln!("[good-run] {}: {}", profile, e),
        }
    }
    let last_added = last_batch(before.at > 0, &before.mods, mods, before.last_added);
    write_good_run(profile, &GoodRun { at: now_secs(), mods: mods.to_vec(), last_added, crashes: 0, kept, ran_on: before.ran_on });
}

/// Another crash after `ran` seconds; returns how many there were in a row.
pub(crate) fn note_crash(profile: &str, ran: u64) -> u32 {
    let mut g = read_good_run(profile).unwrap_or_default();
    g.crashes = if ran >= RAN_SECS { 1 } else { g.crashes + 1 };
    write_good_run(profile, &g);
    g.crashes
}

fn read_good_run(profile: &str) -> Option<GoodRun> {
    let raw = std::fs::read(profile_dir(profile).join(GOOD_RUN_FILE)).ok()?;
    serde_json::from_slice(&raw).ok()
}

/// Ours and the skin mod in its place come and go by the launcher's own rules.
fn counts(file: &str) -> bool {
    !is_millida_mod_file(file) && file != "CustomSkinLoader.jar"
}

fn changed(kept: &Kept, then: &[String], now: &[String], p: &Profile, ran_on: Option<&str>) -> Changed {
    if kept.mc != p.version || kept.loader != p.loader_id() {
        return Changed::default();
    }
    let only_in = |list: &[String], other: &[String]| -> Vec<String> { list.iter().filter(|f| counts(f) && !other.contains(f)).cloned().collect() };
    let loader = match (p.loader_version.as_deref().or(ran_on), kept.pin()) {
        (Some(now), Some(then)) if now != then => Some((format!("{} {}", p.loader_id(), now), then)),
        _ => None,
    };
    Changed { new: only_in(now, then), gone: only_in(then, now), loader }
}

/// What «put back what worked» would change; `None` when there is nothing to go back to.
pub(crate) fn changed_since_good_run(profile: &str) -> Option<Changed> {
    let good = read_good_run(profile)?;
    let kept = good.kept?;
    let then = jars_in(&good_mods_dir(&profile_dir(profile))?);
    if trusted_pack_slug(profile).is_some() {
        return None;
    }
    Some(changed(&kept, &then, &enabled_mod_files(profile), &build_of(profile)?, good.ran_on.as_deref())).filter(|c| !c.is_empty())
}

fn set_loader_version(profile: &str, version: Option<String>) -> Result<(), String> {
    let mut all = load_profiles();
    let Some(p) = all.iter_mut().find(|p| p.name == profile) else { return Err("Сборка не найдена".into()) };
    if p.loader_version == version {
        return Ok(());
    }
    p.loader_version = version;
    save_profiles(&all)
}

fn not_running(profile: &str) -> Result<(), String> {
    if running_games().iter().any(|p| p == profile) {
        return Err("Закрой игру и попробуй ещё раз".into());
    }
    Ok(())
}

/// Puts the mods and the loader version of the last good launch back.
pub(crate) fn restore_good_run(profile: &str) -> Result<Changed, String> {
    not_running(profile)?;
    let diff = changed_since_good_run(profile).ok_or("Сборка и так такая же, как при последнем удачном запуске")?;
    let kept = read_good_run(profile).and_then(|g| g.kept);
    let had = build_of(profile).and_then(|p| p.loader_version);
    let pdir = profile_dir(profile);
    let before = restore_good_mods(&pdir)?;
    // The pin changes only when the loader is part of what moved: a build that follows the newest
    // loader keeps following it otherwise.
    if diff.loader.is_some() {
        set_loader_version(profile, kept.and_then(|k| k.pin()))?;
    }
    write_json_quiet(&pdir.join(UNDO_FILE), &Undo { snapshot: before.id, loader_version: had });
    Ok(diff)
}

/// The mods the build had before `restore_good_run`.
pub(crate) fn undo_good_restore(profile: &str) -> Result<(), String> {
    not_running(profile)?;
    let pdir = profile_dir(profile);
    let file = pdir.join(UNDO_FILE);
    let undo: Undo = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).ok_or("Отменять нечего")?;
    milli_snapshot_restore(&pdir, &undo.snapshot)?;
    set_loader_version(profile, undo.loader_version)?;
    let _ = std::fs::remove_file(&file);
    Ok(())
}

/// Files enabled now that the good launch did not have. An update of a mod
/// counts too: its new jar is a new file the build never started with. Our own mod does not: it
/// is put back by the next launch, and whether it is to blame is found out apart (own_mod_trial.rs).
pub(crate) fn added_since(before: &[String], now: &[String]) -> Vec<String> {
    now.iter().filter(|f| !before.contains(f) && !is_millida_mod_file(f)).cloned().collect()
}

/// Mods added after the last good launch, when there was one and the list is
/// small enough to be the change that broke the build.
pub(crate) fn mods_added_since_good_run(profile: &str) -> Option<Vec<String>> {
    let good = read_good_run(profile).filter(|g| g.at > 0)?;
    let added = added_since(&good.mods, &enabled_mod_files(profile));
    (!added.is_empty() && added.len() <= ADDED_OFFER_MAX).then_some(added)
}

/// The first good launch of a build says nothing about which mods came last.
fn last_batch(ran_before: bool, then: &[String], now: &[String], known: Vec<String>) -> Vec<String> {
    let fresh = if ran_before { added_since(then, now) } else { vec![] };
    if fresh.is_empty() { known } else { fresh }
}

/// The mods added last: since the good launch, or, when the build has run well with everything it has,
/// the last ones added before it.
pub(crate) fn latest_mods(profile: &str) -> Option<Vec<String>> {
    mods_added_since_good_run(profile).or_else(|| {
        let enabled = enabled_mod_files(profile);
        let last: Vec<String> = read_good_run(profile)?.last_added.into_iter().filter(|f| enabled.contains(f)).collect();
        (!last.is_empty() && last.len() <= ADDED_OFFER_MAX).then_some(last)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    /// (mods of the good launch, mods now) -> what the crash dialog offers to switch off.
    #[test]
    fn only_files_the_good_launch_did_not_have_are_new() {
        type Case<'a> = (&'a [&'a str], &'a [&'a str], &'a [&'a str], &'a str);
        let cases: [Case; 5] = [
            (&["a.jar", "b.jar"], &["a.jar", "b.jar", "c.jar"], &["c.jar"], "one mod added after the good launch"),
            (&["a.jar", "b.jar"], &["a.jar"], &[], "a removed mod is no new mod"),
            (&["sodium-0.5.3.jar"], &["sodium-0.5.8.jar"], &["sodium-0.5.8.jar"], "an update brings a jar the build never started with"),
            (&["a.jar"], &["a.jar", "millida-mod-fabric-1.21.1-0.2.91.jar"], &[], "our mod was away for the last good launch"),
            (&[], &[], &[], "nothing in either"),
        ];
        for (before, now, want, why) in cases {
            assert_eq!(added_since(&v(before), &v(now)), v(want), "{why}");
        }
    }

    #[test]
    fn the_last_batch_outlives_the_good_launches_after_it() {
        let batch = last_batch(false, &[], &v(&["a.jar", "b.jar"]), vec![]);
        assert!(batch.is_empty(), "a new build: every mod is new, none is the last");
        let batch = last_batch(true, &v(&["a.jar", "b.jar"]), &v(&["a.jar", "b.jar", "c.jar"]), batch);
        assert_eq!(batch, v(&["c.jar"]));
        let batch = last_batch(true, &v(&["a.jar", "b.jar", "c.jar"]), &v(&["a.jar", "b.jar", "c.jar"]), batch);
        assert_eq!(batch, v(&["c.jar"]), "the build ran well again with the same mods");
        assert_eq!(last_batch(true, &v(&["a.jar", "c.jar"]), &v(&["a.jar", "c.jar", "d.jar"]), batch), v(&["d.jar"]));
    }

    #[test]
    fn the_way_back_names_what_goes_and_what_returns() {
        let build = |version: &str, loader_version: Option<&str>| Profile {
            name: "b".into(),
            version: version.into(),
            fabric: true,
            loader: Some("fabric".into()),
            loader_version: loader_version.map(str::to_string),
            icon: None,
        };
        let kept = Kept::of(&build("1.21.1", Some("0.16.9")), None);
        let then = v(&["a.jar", "sodium-0.5.3.jar", "millida-mod-fabric-1.21.1-0.2.90.jar"]);
        let now = v(&["a.jar", "sodium-0.5.8.jar", "new.jar", "millida-mod-fabric-1.21.1-0.2.91.jar", "CustomSkinLoader.jar"]);

        let c = changed(&kept, &then, &now, &build("1.21.1", Some("0.16.9")), None);
        assert_eq!((c.new.clone(), c.gone.clone(), c.loader.clone()), (v(&["sodium-0.5.8.jar", "new.jar"]), v(&["sodium-0.5.3.jar"]), None));
        assert_eq!(c.lines(), v(&["− sodium-0.5.8.jar", "− new.jar", "+ sodium-0.5.3.jar"]));

        assert!(changed(&kept, &then, &then, &build("1.21.1", Some("0.16.9")), None).is_empty(), "our own mod and the skin mod are the launcher's business");
        assert!(changed(&kept, &then, &now, &build("1.21.4", Some("0.16.9")), None).is_empty(), "another game version has other mods");

        // Nothing pinned: the loader moved by itself between two launches.
        let kept = Kept::of(&build("1.21.1", None), Some("0.16.9".into()));
        let c = changed(&kept, &then, &then, &build("1.21.1", None), Some("0.17.2"));
        assert_eq!(c.lines(), v(&["fabric 0.17.2 → 0.16.9"]));
        assert_eq!(kept.pin().as_deref(), Some("0.16.9"));
        assert!(changed(&kept, &then, &then, &build("1.21.1", None), Some("0.16.9")).is_empty());
        assert!(changed(&kept, &then, &then, &build("1.21.1", None), None).is_empty(), "a launch that did not say its loader proves nothing");
    }

    #[test]
    fn the_loader_build_is_read_from_the_command_line() {
        let cases: [(&[&str], Option<&str>); 5] = [
            (&["--launchTarget", "forgeclient", "--fml.forgeVersion", "47.4.28", "--fml.mcVersion", "1.20.1"], Some("47.4.28")),
            (&["--fml.neoForgeVersion", "21.1.77", "--fml.fmlVersion", "4.0.31"], Some("21.1.77")),
            (&["-cp", "C:\\l\\net\\fabricmc\\fabric-loader\\0.19.5\\fabric-loader-0.19.5.jar;C:\\l\\x.jar"], Some("0.19.5")),
            (&["-cp", "/l/org/quiltmc/quilt-loader/0.30.2/quilt-loader-0.30.2.jar"], Some("0.30.2")),
            (&["-cp", "/l/client.jar", "net.minecraft.client.main.Main"], None),
        ];
        for (args, want) in cases {
            assert_eq!(loader_build_in(&v(args)).as_deref(), want, "{args:?}");
        }
    }
}
