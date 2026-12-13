// What the launch tells the player before the game starts: mods the loader will refuse (a required
// mod that could not be found, a mod built for another game version). Read from the jars alone;
// the fixes themselves are the crash screen's `apply_crash_fix` steps, so a button here does what
// the same button does after a crash.
use super::deps::{manifest_on, shown_title};
use super::game_range::game_range_allows;
use super::localmeta::LocalMeta;
use crate::engine::game::legacy_forge;
use std::collections::HashSet;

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

/// One line of the window: `kind` is `missing_dep` (`need` is the mod id) or `wrong_game` (`need`
/// is the range the mod asks for).
#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq)]
pub(crate) struct ModProblem {
    pub kind: &'static str,
    pub file: String,
    pub title: String,
    pub need: String,
}

/// What the window is told.
#[derive(serde::Serialize, Clone)]
pub(crate) struct ModProblemsNotice {
    pub profile: String,
    pub game_version: String,
    pub problems: Vec<ModProblem>,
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
            let range = &manifest_on(m, runs)?.game_range;
            (!range.is_empty() && !game_range_allows(range, game)).then(|| GameMismatch { file: m.file_name.clone(), title: shown_title(m), range: range.clone() })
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
    fn the_same_problems_stop_a_launch_once() {
        let p = vec![ModProblem { kind: "wrong_game", file: "old.jar".into(), title: "Old".into(), need: "1.20.1".into() }];
        assert!(problems_first_time("once-test-build", &p));
        assert!(!problems_first_time("once-test-build", &p));
        assert!(problems_first_time("other-test-build", &p));
    }
}
