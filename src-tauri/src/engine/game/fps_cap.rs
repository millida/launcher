// The frame limit the launcher itself put on weak PCs.
//
// The graphics picked for a weak PC (src/lib/perfTier.ts, `low`) come with `maxFps:120`. In the mod's
// telemetry of 17–24.12.2026 44 % of the weak PCs that played under 120 stood right at the limit, and the
// same player with the same mods got 10 % more frames without it, a quarter of them half as many again.
//
// Before a game starts on mains power that limit is lifted, on battery it comes back. Only the
// launcher's own number is touched: the first time it is known by the rest of the weak set around it (the
// game's own default is 120 too), later by what was written here last. A player who picks another number
// keeps it for good.
use super::fpsboost::{apply_tuning, fps_boost_applicable, patch, read_options, settings_of, write_options};
use crate::engine::on_battery;
use serde_json::Value;

const KEY: &str = "maxFps";
const LIMITED: &str = "120";
/// The far end of the game's slider, «без ограничений».
const FREE: &str = "260";
/// What was written last; `PLAYERS` once the player picked a number of their own.
const WROTE: &str = "fpsCapWrote";
const PLAYERS: &str = "player";
/// Values of the weak set the game itself never starts with.
const WEAK_SET: [(&str, &str); 4] = [("mipmapLevels", "0"), ("biomeBlendRadius", "0"), ("entityDistanceScaling", "0.5"), ("particles", "2")];

#[derive(Debug, PartialEq, Eq)]
enum Step {
    Leave,
    /// The limit is the player's from now on.
    Players,
    Write(&'static str),
}

fn row<'a>(rows: &'a [(String, String)], key: &str) -> Option<&'a str> {
    rows.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
}

fn step(rows: &[(String, String)], wrote: Option<&str>, on_battery: bool) -> Step {
    let Some(now) = row(rows, KEY) else { return Step::Leave };
    let ours = match wrote {
        Some(PLAYERS) => return Step::Leave,
        Some(last) if last == now => true,
        Some(_) => return Step::Players,
        None => now == LIMITED && WEAK_SET.iter().all(|(k, v)| row(rows, k) == Some(v)),
    };
    let want = if on_battery { LIMITED } else { FREE };
    if ours && now != want { Step::Write(want) } else { Step::Leave }
}

/// Lifts or returns the launcher's own frame limit; true when options.txt was changed.
pub(super) fn fit_fps_cap(profile: &str) -> bool {
    if !fps_boost_applicable(profile) {
        return false;
    }
    let Ok(mut opts) = read_options(profile) else { return false };
    let settings = settings_of(profile);
    let remember = |value: &str| patch(profile, vec![(WROTE, Value::from(value))]);
    match step(&opts.rows, settings[WROTE].as_str(), on_battery()) {
        Step::Leave => false,
        Step::Players => {
            remember(PLAYERS);
            false
        }
        Step::Write(value) => {
            apply_tuning(&mut opts.rows, &[(KEY.to_string(), value.to_string())]);
            if write_options(profile, &opts).is_err() {
                return false;
            }
            remember(value);
            true
        }
    }
}

/// What the own mod wrote on the first start of a 1.21.11 build (HardwareProfile.java): the limit with its vertical
/// sync, the particles, and the distances it could go with, by the memory and the cores of the PC.
struct ModSet {
    limit: &'static str,
    sync: &'static str,
    particles: &'static str,
    distances: [(&'static str, &'static str); 3],
}

/// A weak PC was stopped at 60 frames, a middle one at 120 and at the rate of the screen. The distance of the entities
/// is no sign: the game keeps it in quarters, and the same set came out as 0.5 on one PC and 0.75 on another.
const MOD_SETS: [ModSet; 2] = [
    ModSet { limit: "60", sync: "false", particles: "2", distances: [("8", "6"), ("7", "5"), ("6", "5")] },
    ModSet { limit: "120", sync: "true", particles: "1", distances: [("12", "8"), ("10", "6"), ("8", "6")] },
];
const MOD_CAP: &str = "modFpsCapLifted";

/// The limit the mod once put on this PC, from its own note beside the settings it carried between builds. With the
/// shared settings that limit came to the other builds too, where the rest of the set may be the player's by now.
fn noted_by_mod() -> Option<String> {
    let text = std::fs::read_to_string(dirs::home_dir()?.join(".millida").join("hardware-profile.txt")).ok()?;
    noted_in(&text).map(str::to_string)
}

/// «limitedTo» is what a later mod remembers after it took the limit off.
fn noted_in(text: &str) -> Option<&str> {
    let value = |key: &str| text.lines().find_map(|l| l.trim().strip_prefix(key)).map(str::trim);
    value("limitedTo=").or_else(|| value("maxFps=")).filter(|v| *v != FREE)
}

fn set_by_mod(rows: &[(String, String)], noted: Option<&str>) -> bool {
    MOD_SETS.iter().any(|set| {
        let whole = || {
            row(rows, "particles") == Some(set.particles)
                && set.distances.iter().any(|(view, sim)| row(rows, "renderDistance") == Some(view) && row(rows, "simulationDistance") == Some(sim))
        };
        row(rows, KEY) == Some(set.limit) && row(rows, "enableVsync") == Some(set.sync) && (noted == Some(set.limit) || whole())
    })
}

/// Nobody chose that limit: «it gave 100–200 frames, now it gives 60 and there is no limit in the settings», «250+ in
/// another launcher, 60 in yours» (27–30.12.2026). Lifted once per build; whoever sets one afterwards keeps it.
pub(super) fn lift_mod_cap(profile: &str) -> bool {
    if !fps_boost_applicable(profile) || on_battery() || settings_of(profile)[MOD_CAP].as_bool() == Some(true) {
        return false;
    }
    let Ok(mut opts) = read_options(profile) else { return false };
    if !set_by_mod(&opts.rows, noted_by_mod().as_deref()) {
        return false;
    }
    apply_tuning(&mut opts.rows, &[(KEY.to_string(), FREE.to_string()), ("enableVsync".to_string(), "false".to_string())]);
    if write_options(profile, &opts).is_err() {
        return false;
    }
    patch(profile, vec![(MOD_CAP, Value::from(true)), (WROTE, Value::from(FREE))]);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `intel` and `less_memory` are lines of options.txt after a first start with the mod 0.3.35, taken from the game on
    /// 01.01.2027; the rest are made up around them.
    #[test]
    fn the_mods_limit_is_told_by_the_files_it_really_leaves() {
        let rows = |text: &str| -> Vec<(String, String)> { text.split(' ').map(|l| l.split_once(':').unwrap()).map(|(k, v)| (k.into(), v.into())).collect() };
        let intel = "enableVsync:false entityDistanceScaling:0.5 graphicsPreset:\"custom\" maxFps:60 particles:2 renderDistance:8 simulationDistance:6";
        let less_memory = "enableVsync:false entityDistanceScaling:0.75 graphicsPreset:\"custom\" maxFps:60 particles:2 renderDistance:7 simulationDistance:5";
        let middle = "enableVsync:true entityDistanceScaling:0.75 maxFps:120 particles:1 renderDistance:12 simulationDistance:8";
        let changed = "enableVsync:false maxFps:60 particles:0 renderDistance:14 simulationDistance:12";
        for (text, noted, want, why) in [
            (intel, None, true, "Intel UHD 620 as the game was told"),
            (less_memory, None, true, "the launcher's own test build"),
            (middle, None, true, "the middle set"),
            (changed, None, false, "60 with settings of the player's: nothing says it is ours"),
            (changed, Some("60"), true, "the mod noted that it stopped this PC at 60"),
            (changed, Some("120"), false, "it noted another limit"),
            ("enableVsync:false maxFps:75 particles:2 renderDistance:8 simulationDistance:6", Some("60"), false, "the player's number in the mod's set"),
            ("enableVsync:true maxFps:60 particles:2 renderDistance:8 simulationDistance:6", Some("60"), false, "the player turned the sync on"),
            ("enableVsync:false maxFps:120 particles:2 renderDistance:6 simulationDistance:5", None, false, "the launcher's own weak set, `step` answers for it"),
            ("enableVsync:false maxFps:260 particles:0 renderDistance:16 simulationDistance:12", Some("60"), false, "no limit at all"),
        ] {
            assert_eq!(set_by_mod(&rows(text), noted), want, "{why}");
        }
    }

    #[test]
    fn the_note_of_the_mod_is_read_in_both_its_forms() {
        assert_eq!(noted_in("profile=weak\nheapMb=2048\nrenderDistance=8\nmaxFps=60\n"), Some("60"));
        assert_eq!(noted_in("profile=weak\nmaxFps=260\nlimitedTo=60\n"), Some("60"), "a mod that took the limit off");
        assert_eq!(noted_in("profile=strong\nmaxFps=260\n"), None, "no limit was set");
        assert_eq!(noted_in(""), None);
    }

    fn rows(cap: &str, weak: bool) -> Vec<(String, String)> {
        let mut rows = vec![(KEY.to_string(), cap.to_string()), ("renderDistance".to_string(), "6".to_string())];
        if weak {
            rows.extend(WEAK_SET.iter().map(|(k, v)| (k.to_string(), v.to_string())));
        }
        rows
    }

    #[test]
    fn only_the_launchers_own_limit_moves() {
        // (limit now, the weak set around it, written last, on battery, step, why this case is pinned)
        type Case = (&'static str, bool, Option<&'static str>, bool, Step, &'static str);
        let cases: [Case; 9] = [
            ("120", true, None, false, Step::Write("260"), "the weak set as the launcher wrote it: the limit goes"),
            ("120", true, None, true, Step::Leave, "on battery the limit stays"),
            ("120", false, None, false, Step::Leave, "120 is the game's own default as well: nobody knows whose it is"),
            ("90", true, None, false, Step::Leave, "the player's number inside our set"),
            ("260", true, Some("260"), true, Step::Write("120"), "lifted earlier, now on battery"),
            ("120", true, Some("120"), false, Step::Write("260"), "back on the charger"),
            ("260", true, Some("260"), false, Step::Leave, "already lifted"),
            ("144", true, Some("260"), false, Step::Players, "the player picked a number after us"),
            ("120", true, Some("player"), false, Step::Leave, "a limit the player chose is never lifted, whatever it is"),
        ];
        for (cap, weak, wrote, battery, want, why) in cases {
            assert_eq!(step(&rows(cap, weak), wrote, battery), want, "{why}");
        }
        assert_eq!(step(&[], None, false), Step::Leave, "a build that has never started has no file yet");
    }
}
