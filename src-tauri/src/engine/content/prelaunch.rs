// What the launch tells the player before the game starts: mods the loader will refuse (a required
// mod that could not be found, a mod built for another game version). Read from the jars alone;
// the fixes themselves are the crash screen's `apply_crash_fix` steps, so a button here does what
// the same button does after a crash.
use super::deps::{forget_complete, manifest_on, settle_launch_deps, shown_title, LaunchDeps, SwitchedOn};
use super::game_range::game_range_allows;
use super::localmeta::LocalMeta;
use super::millida_mod::is_millida_mod_file;
use super::versions::set_content_version_in_range;
use crate::engine::game::legacy_forge;
use std::collections::HashSet;
use std::time::{Duration, Instant};
use tauri::AppHandle;

/// A mod whose manifest does not accept the game of the build.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GameMismatch {
    pub file: String,
    pub title: String,
    /// The game versions the mod asks for, as it wrote them.
    pub range: String,
}

/// A requirement nothing could be found for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct MissingDep {
    pub id: String,
    /// The mod that asks for it.
    pub by_file: String,
    pub by_title: String,
}

/// One line of the window: `kind` is `missing_dep` (`need` is the mod id), `wrong_dep` (the mod `need`
/// is there as `dep` in the version `have`, and `range` is asked) or `wrong_game` (`need` is the range
/// the mod asks for).
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct ModProblem {
    pub kind: &'static str,
    pub file: String,
    pub title: String,
    pub need: String,
    pub dep: String,
    pub have: String,
    pub range: String,
}

/// What the window is told.
#[derive(serde::Serialize, Clone)]
pub(crate) struct ModProblemsNotice {
    pub profile: String,
    pub game_version: String,
    pub problems: Vec<ModProblem>,
}

/// Mods that promise more versions of the game than their code runs on, and the versions it does.
/// NPCPremium says 1.21–1.21.11 and calls `FabricEntityTypeBuilder.build()`, which 1.21.2 took away:
/// 515 crashes and 207 computers in a week of December 2026, and no file of it for later versions.
const KNOWN_MISFITS: [(&str, &str); 1] = [("npcpremium", "[1.21,1.21.2)")];

/// Iris names its game only in the number (`1.12.3+mc26.3`) and never in the manifest. An Iris for 26.x
/// in a build of 1.x crashed 69 computers in two weeks of December 2026, and only Sodium was blamed.
const GAME_IN_THE_NUMBER: [&str; 1] = ["iris"];

/// `(1, 21)` of 1.21.1 and `(26, 3)` of 26.3; None for a snapshot name.
fn game_line(version: &str) -> Option<(u32, u32)> {
    let mut parts = version.split('.');
    let (major, minor) = (parts.next()?.parse().ok()?, parts.next()?);
    let digits = minor.find(|c: char| !c.is_ascii_digit()).unwrap_or(minor.len());
    Some((major, minor[..digits].parse().ok()?))
}

/// The game named in the mod's number when it is of another line than the build's.
fn other_game_in_number(m: &LocalMeta, game: &str) -> Option<String> {
    if !GAME_IN_THE_NUMBER.contains(&m.mod_id.as_str()) {
        return None;
    }
    let made_for = m.version.split_once("+mc")?.1;
    (game_line(made_for)? != game_line(game)?).then(|| made_for.to_string())
}

/// The enabled mods whose manifest, for the loader the build runs, asks for another game. A mod that
/// names no game, or one the range reader cannot judge, is never listed.
///
/// Forge before 1.13 reads `mcmod.info` and never `mods.toml`, and the game range of a mod lives in
/// its code there (`acceptedMinecraftVersions`), not in any file: a 1.12.2 build has nothing to judge.
/// EntityCulling for 1.12.2 (put in by the FPS boost) carries the `mods.toml` of its 1.17+ builds,
/// `[1.17.1,)`: every 1.12.2 Forge launch stopped on it once per run, and the stop looked like a
/// launch that never ended (QA 13.12.2026).
pub(crate) fn wrong_game_mods(locals: &[LocalMeta], runs: &[String], game: &str) -> Vec<GameMismatch> {
    if legacy_forge(game) && runs.iter().all(|r| r == "forge") {
        return vec![];
    }
    locals
        .iter()
        .filter(|m| m.kind == "mod" || m.kind.is_empty())
        .filter_map(|m| {
            let declared = manifest_on(m, runs)?.game_range.clone();
            let known = KNOWN_MISFITS.iter().find(|(id, _)| *id == m.mod_id).map(|(_, range)| range.to_string());
            [declared, known.unwrap_or_default()]
                .into_iter()
                .find(|range| !range.is_empty() && !game_range_allows(range, game))
                .or_else(|| other_game_in_number(m, game))
                .map(|range| GameMismatch { file: m.file_name.clone(), title: shown_title(m), range })
        })
        .collect()
}

fn told() -> &'static std::sync::Mutex<HashSet<String>> {
    static TOLD: std::sync::OnceLock<std::sync::Mutex<HashSet<String>>> = std::sync::OnceLock::new();
    TOLD.get_or_init(Default::default)
}

/// True the first time these problems are met for the build: the launch stops and the window asks.
/// Met again unchanged (the player pressed Play once more), they are not stopped for a second time,
/// so a verdict of the reader that is wrong never locks a working build out.
pub(crate) fn problems_first_time(profile: &str, problems: &[ModProblem]) -> bool {
    let mut parts: Vec<String> = problems.iter().map(|p| format!("{}|{}|{}", p.kind, p.file, p.need)).collect();
    parts.sort();
    let key = format!("{}\n{}", profile, parts.join("\n"));
    told().lock().map(|mut set| set.insert(key)).unwrap_or(false)
}

/// Longest Play waits for mods built for another game to be moved to their version for this one.
const REFIT_BUDGET: Duration = Duration::from_secs(30);

/// What was put right in a build without asking anyone: the webview tells it in one notice
/// («Починили сборку: …») and counts it, and what is left goes to the window as before.
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct BuildHealed {
    pub profile: String,
    /// Titles of the dependencies put in.
    pub installed: Vec<String>,
    /// Mods switched back on for those that need them.
    pub switched_on: Vec<SwitchedOn>,
    /// Titles of the mods moved to another version: the one another mod asks for, or the one for the
    /// game of the build.
    pub moved: Vec<String>,
    /// Titles of the mods for another game no fitting version could be put in for.
    pub failed: Vec<String>,
    /// What is left for the window.
    pub problems: Vec<ModProblem>,
}

impl BuildHealed {
    pub(crate) fn of(profile: &str, found: &LaunchDeps, refits: Refits) -> Self {
        Self {
            profile: profile.to_string(),
            installed: found.installed.clone(),
            switched_on: found.switched_on.clone(),
            moved: found.refitted.iter().cloned().chain(refits.moved).collect(),
            failed: refits.failed,
            problems: refits.left,
        }
    }

    /// Something was tried: a build that needed nothing sends no notice.
    pub(crate) fn changed(&self) -> bool {
        !self.installed.is_empty() || !self.switched_on.is_empty() || !self.moved.is_empty() || !self.failed.is_empty()
    }
}

/// The mods for another game that were moved, those that could not be, and every problem left.
#[derive(Debug, Default)]
pub(crate) struct Refits {
    pub moved: Vec<String>,
    pub failed: Vec<String>,
    pub left: Vec<ModProblem>,
}

/// A mod built for another game is moved before the start, never our own: it has its own quarantine.
/// A missing requirement is not, the launch has already looked for it everywhere it knows.
pub(crate) fn refittable(p: &ModProblem) -> bool {
    p.kind == "wrong_game" && !is_millida_mod_file(&p.file)
}

/// Each mod built for another game goes to its version for the game of the build: the step «Заменить»
/// of the crash screen (`set-mod-version` to any version), taken before the crash instead of after
/// it. Only a mod the build knows the source of moves; the rest stays for the window.
pub(crate) async fn refit_wrong_game(profile: &str, problems: Vec<ModProblem>) -> Refits {
    let started = Instant::now();
    let mut out = Refits::default();
    for p in problems {
        let left = REFIT_BUDGET.saturating_sub(started.elapsed());
        if !refittable(&p) || left.is_zero() {
            out.left.push(p);
            continue;
        }
        let name = if p.title.is_empty() { p.file.clone() } else { p.title.clone() };
        match tokio::time::timeout(left, set_content_version_in_range(profile, "mod", &p.file, "*")).await {
            Ok(Ok(_)) => out.moved.push(name),
            _ => {
                out.failed.push(name);
                out.left.push(p);
            }
        }
    }
    out
}

/// One build made ready for Play without starting it, by the steps a launch takes: the dependencies
/// its mods miss are put in, and the mods another one refuses or built for another game are moved.
/// The launcher goes over its builds with this after it opens, one build at a time. What only the
/// launch window can ask about is judged again on the next Play.
#[cfg_attr(test, allow(dead_code))]
pub(crate) async fn settle_build(app: &AppHandle, profile: &str) -> BuildHealed {
    let found = settle_launch_deps(app, profile, false).await;
    let healed = BuildHealed::of(profile, &found, refit_wrong_game(profile, found.problems()).await);
    if !healed.problems.is_empty() || found.waits_for_play {
        forget_complete(profile);
    }
    healed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::content::localmeta::LoaderRelations;

    fn jar(file: &str, loader: &str, game_range: &str) -> LocalMeta {
        LocalMeta {
            kind: "mod".into(),
            file_name: file.into(),
            title: file.trim_end_matches(".jar").into(),
            loader: loader.into(),
            relations: vec![LoaderRelations { loader: loader.into(), game_range: game_range.into(), ..Default::default() }],
            ..Default::default()
        }
    }

    #[test]
    fn only_mods_for_another_game_are_listed() {
        let runs = ["fabric".to_string()];
        let locals = vec![
            jar("old.jar", "fabric", "1.20.1"),
            jar("fits.jar", "fabric", ">=1.21 <1.22"),
            jar("silent.jar", "fabric", ""),
            jar("odd.jar", "fabric", "latest"),
        ];
        let got = wrong_game_mods(&locals, &runs, "1.21.1");
        assert_eq!(got.iter().map(|g| g.file.as_str()).collect::<Vec<_>>(), ["old.jar"]);
        assert_eq!(got[0].range, "1.20.1");
    }

    #[test]
    fn a_mod_that_promises_more_versions_than_it_runs_on_is_told_before_the_start() {
        let runs = ["fabric".to_string()];
        let mut npc = jar("npcpremium-1.1.0.jar", "fabric", ">=1.21 <1.22");
        npc.mod_id = "npcpremium".into();
        for (game, stopped) in [("1.21", false), ("1.21.1", false), ("1.21.2", true), ("1.21.11", true), ("26.4.1", true)] {
            assert_eq!(!wrong_game_mods(std::slice::from_ref(&npc), &runs, game).is_empty(), stopped, "{game}");
        }
        npc.mod_id = "another".into();
        assert!(wrong_game_mods(&[npc], &runs, "1.21.11").is_empty(), "the mod's own word stands for everyone else");
    }

    #[test]
    fn iris_for_another_game_is_known_by_its_number() {
        let runs = ["fabric".to_string()];
        let cases = [
            ("iris", "1.12.3+mc26.3", "1.21.1", true, "the manifest asks only for Sodium"),
            ("iris", "1.12.3+mc26.3", "26.4", true, "each 26.x has an Iris of its own"),
            ("iris", "1.12.3+mc26.3", "26.3", false, "its own game"),
            ("iris", "1.12.5+mc26.4", "26.4.1", false, "a patch of the same game"),
            ("iris", "1.8.12+mc1.21.1", "1.21.4", false, "the same line: the number alone is no verdict"),
            ("iris", "1.8.12", "1.21.1", false, "no game in the number"),
            ("iris", "1.12.3+mc26.3", "25w14a", false, "a snapshot is not judged"),
            ("another", "1.0+mc1.16.5", "1.21.1", false, "a library may run on every game"),
        ];
        for (id, version, game, listed, why) in cases {
            let mut m = jar("m.jar", "fabric", "");
            m.mod_id = id.into();
            m.version = version.into();
            assert_eq!(!wrong_game_mods(&[m], &runs, game).is_empty(), listed, "{id} {version} in {game}: {why}");
        }
    }

    #[test]
    fn a_manifest_for_another_loader_is_not_judged() {
        let locals = vec![jar("forge-only.jar", "forge", "[1.20.1]")];
        assert!(wrong_game_mods(&locals, &["fabric".to_string()], "1.21.1").is_empty());
        assert_eq!(wrong_game_mods(&locals, &["forge".to_string()], "1.21.1").len(), 1);
    }

    /// The jar of EntityCulling for 1.12.2 as it is published: mcmod.info for 1.12.2 next to the
    /// mods.toml of its 1.17+ builds. Forge 1.12.2 never reads that file.
    #[test]
    fn a_legacy_forge_build_is_not_judged_by_a_stray_mods_toml() {
        let locals = vec![jar("entityculling-1.12.2-1.6.3.jar", "forge", "[1.17.1,)")];
        let forge = ["forge".to_string()];
        assert!(wrong_game_mods(&locals, &forge, "1.12.2").is_empty(), "FML 1.12 reads mcmod.info only");
        assert!(wrong_game_mods(&locals, &forge, "1.7.10").is_empty());
        assert_eq!(wrong_game_mods(&locals, &forge, "1.16.5").len(), 1, "Forge 1.13+ reads mods.toml, and 1.16.5 is out of [1.17.1,)");
    }

    #[test]
    fn only_a_mod_for_another_game_is_moved_and_never_ours() {
        let p = |kind: &'static str, file: &str| ModProblem { kind, file: file.into(), title: String::new(), need: "1.20.1".into(), ..Default::default() };
        assert!(refittable(&p("wrong_game", "sodium-fabric-0.5.3.jar")));
        assert!(!refittable(&p("missing_dep", "lithium-0.12.jar")), "the launch already looked for the requirement everywhere");
        assert!(!refittable(&p("wrong_game", "millida-mod-fabric-1.20.1-0.2.18.jar")), "our mod has its own quarantine");
        assert!(!refittable(&p("wrong_game", "test-millida-mod-fabric-1.20.1-0.2.54-release.jar")));
    }

    #[test]
    fn a_build_tells_what_was_put_right_and_keeps_the_rest_for_the_window() {
        let found = LaunchDeps { installed: vec!["Fabric API".into()], refitted: vec!["Iris".into()], ..Default::default() };
        let left = ModProblem { kind: "missing_dep", file: "lithium.jar".into(), title: "Lithium".into(), need: "cloth-config".into(), ..Default::default() };
        let healed = BuildHealed::of("b", &found, Refits { moved: vec!["Sodium".into()], failed: vec![], left: vec![left.clone()] });
        assert_eq!(healed.installed, ["Fabric API"]);
        assert_eq!(healed.moved, ["Iris", "Sodium"], "a version another mod asks for and a version for the game are one notice");
        assert_eq!(healed.problems, [left]);
        assert!(healed.changed());
        assert!(!BuildHealed::of("b", &LaunchDeps::default(), Refits::default()).changed(), "nothing done, nothing told");
        let back = SwitchedOn { file: "sodium.jar".into(), title: "Sodium".into(), by: vec!["Sodium Extra".into()] };
        let healed = BuildHealed::of("b", &LaunchDeps { switched_on: vec![back.clone()], ..Default::default() }, Refits::default());
        assert!(healed.changed(), "a mod the player may have switched off himself never comes back in silence");
        assert_eq!(healed.switched_on, [back]);
    }

    #[test]
    fn the_same_problems_stop_a_launch_once() {
        let p = vec![ModProblem { kind: "wrong_game", file: "old.jar".into(), title: "Old".into(), need: "1.20.1".into(), ..Default::default() }];
        assert!(problems_first_time("once-test-build", &p));
        assert!(!problems_first_time("once-test-build", &p));
        assert!(problems_first_time("other-test-build", &p));
    }
}
