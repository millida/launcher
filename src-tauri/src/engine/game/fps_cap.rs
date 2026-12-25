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

#[cfg(test)]
mod tests {
    use super::*;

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
