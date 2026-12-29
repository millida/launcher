// Whether a mod's manifest accepts the game version of the build. The loader refuses a mod whose
// `minecraft` requirement the game does not meet, before the window opens, so a launch can know
// this from the jar alone. Anything this cannot read is taken as accepted: a wrong "refused" would
// stop a launch that works, a wrong "accepted" only leaves the old crash screen to explain it.
use super::deps::{maven_ranges, version_satisfies};

/// A release game version (`1.21.1`, `26.1`): digits and dots. Snapshots (`24w14a`) and pre-releases
/// are not ordered by any loader's range the way releases are, so they are never judged.
fn is_release(version: &str) -> bool {
    !version.is_empty() && version.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
}

fn wildcard(part: &str) -> bool {
    matches!(part, "x" | "X" | "*")
}

/// `1.21.x` / `1.21.*`: every release that starts with `1.21`.
fn wildcard_allows(game: &str, clause: &str) -> bool {
    let want: Vec<&str> = clause.split('.').take_while(|p| !wildcard(p)).collect();
    let have: Vec<&str> = game.split('.').collect();
    want.iter().enumerate().all(|(i, w)| have.get(i).copied().unwrap_or("0") == *w)
}

/// `~1.20.1` is `>=1.20.1 <1.21.0`, `^1.20.1` is `>=1.20.1 <2.0.0` (the Fabric spelling).
fn tilde_or_caret(game: &str, clause: &str) -> Option<bool> {
    let (caret, rest) = match clause.strip_prefix('~') {
        Some(r) => (false, r),
        None => (true, clause.strip_prefix('^')?),
    };
    let nums: Vec<u64> = rest.split('.').map(|p| p.parse::<u64>()).collect::<Result<_, _>>().ok()?;
    let first = *nums.first()?;
    let upper = if caret { format!("{}", first + 1) } else { format!("{}.{}", first, nums.get(1).copied().unwrap_or(0) + 1) };
    Some(version_satisfies(game, &format!(">={}", rest)) && version_satisfies(game, &format!("<{}", upper)))
}

fn clause_allows(game: &str, clause: &str) -> bool {
    if clause.is_empty() || clause == "*" {
        return true;
    }
    if let Some(ok) = tilde_or_caret(game, clause) {
        return ok;
    }
    // `1.21.4-` is the point before every pre-release of 1.21.4 (Fabric), so the release itself is above it. Freecam 1.3.2
    // for 1.21.4 says `>1.21.4-` and was called a mod for another game (28.12.2026).
    if let Some(point) = clause.strip_suffix('-') {
        return match (point.strip_prefix(">="), point.strip_prefix("<=")) {
            (None, Some(rest)) => version_satisfies(game, &format!("<{rest}")),
            (None, None) if point.starts_with('>') => version_satisfies(game, &format!(">={}", &point[1..])),
            (None, None) if !point.starts_with('<') => true,
            _ => version_satisfies(game, point),
        };
    }
    let bare = clause.trim_start_matches(['>', '<', '=']);
    if bare.split('.').any(wildcard) {
        // A wildcard after a comparison (`>=1.21.x`) is not a spelling the loaders define: not judged.
        return clause.starts_with(['>', '<', '=']) || wildcard_allows(game, bare);
    }
    // Words (`latest`, ids) and anything else not shaped like a version: not ours to judge.
    if !bare.chars().next().is_some_and(|c| c.is_ascii_digit()) {
        return true;
    }
    version_satisfies(game, clause)
}

/// Words Maven puts before the release they follow; any other tail puts the version after it.
const BEFORE_THE_RELEASE: [&str; 6] = ["alpha", "beta", "milestone", "rc", "cr", "snapshot"];

/// `[1.21,1.21z)` with the tail read as Maven reads it: `1.21z` comes after 1.21 and before 1.21.1, so the bound takes 1.21
/// itself. Clean Swing Through Grass and TownTalk are signed this way, Lucent has a stray comma (`[1.20,1.20.1,)`): the
/// loader runs them, and their players had the launch stopped (28.12.2026). None when the bound is a plain number.
fn past_the_number(range: &str) -> Option<String> {
    let (low, high) = range.strip_suffix(')')?.split_once(',')?;
    let high = high.trim();
    let number = high.trim_end_matches(|c: char| !c.is_ascii_digit());
    let tail = high[number.len()..].to_ascii_lowercase();
    let after = tail.starts_with(|c: char| c == ',' || c.is_ascii_alphabetic()) && !BEFORE_THE_RELEASE.contains(&tail.as_str());
    (after && !number.is_empty()).then(|| format!("{low},{number}]"))
}

/// Whether `range`, as the mod wrote it for this loader (a Fabric predicate list, `a || b`
/// alternatives, or a Maven range from mods.toml), accepts `game`.
pub(crate) fn game_range_allows(range: &str, game: &str) -> bool {
    let range = range.trim();
    if range.is_empty() || !is_release(game) {
        return true;
    }
    if range.starts_with(['[', '(']) {
        return maven_ranges(range).into_iter().any(|r| version_satisfies(game, past_the_number(r).as_deref().unwrap_or(r)));
    }
    range.split("||").any(|alt| alt.split_whitespace().all(|clause| clause_allows(game, clause)))
}

/// Older games whose mods a Forge-family loader takes on this one: the table compiled into the loader
/// itself (`VersionSupportMatrix`). Nearly every NeoForge mod for 1.21.1 says `[1.21,1.21.1)`, JEI,
/// Iris, More Culling and Create among them, and the loader runs it. Judged by the range alone, 60 % of
/// the players of NeoForge 1.21.1 had their launch stopped over mods that work (27.12.2026).
fn stands_in_for(loader: &str, game: &str) -> &'static [&'static str] {
    match (loader, game) {
        ("neoforge" | "forge", "1.21.1") => &["1.21"],
        ("neoforge", "1.21.8") => &["1.21.7"],
        ("forge", "1.19.2") => &["1.19.1"],
        ("forge", "1.16.5") => &["1.16.4", "1.16.3"],
        ("forge", "1.16.4") => &["1.16.3"],
        _ => &[],
    }
}

/// Whether `loader`, reading its own manifest, takes a mod that asks for `range` on `game`.
pub(crate) fn loader_takes_game(loader: &str, range: &str, game: &str) -> bool {
    game_range_allows(range, game) || stands_in_for(loader, game).iter().any(|older| game_range_allows(range, older))
}

#[cfg(test)]
mod tests {
    use super::{game_range_allows, loader_takes_game};

    #[test]
    fn a_loader_takes_mods_of_the_game_it_stands_in_for() {
        // (loader, range, game, accepted, why pinned)
        let cases: &[(&str, &str, &str, bool, &str)] = &[
            ("neoforge", "[1.21, 1.21.1)", "1.21.1", true, "JEI 19.76.1.484"),
            ("neoforge", "[1.21,1.21.1)", "1.21.1", true, "Iris 1.8.14, More Culling 1.0.11, Nature's Compass 3.4.0"),
            ("forge", "[1.21,1.21.1)", "1.21.1", true, "Forge 52 has the same line"),
            ("neoforge", "[1.21,1.21.1)", "1.21.4", false, "1.21.1 alone stands in for 1.21"),
            ("fabric", "[1.21,1.21.1)", "1.21.1", false, "Fabric has no such table"),
            ("neoforge", "[1.21.5,1.22)", "1.21.1", false, "a mod for a later game is still refused"),
            ("neoforge", "[1.20.1,1.21)", "1.21.1", false, "a mod for an earlier game is still refused"),
            ("neoforge", "[1.21.4,)", "1.21.1", false, "a mod that starts later is still refused"),
            ("forge", "[1.21.4,)", "1.21.1", false, "and by Forge the same"),
            ("forge", "[1.20.1,1.21)", "1.21.1", false, "an earlier one by Forge"),
            ("neoforge", "[1.21.1]", "1.21.1", true, "exactly this game"),
            ("neoforge", "[1.21,1.22)", "1.21.1", true, "the whole line"),
            ("neoforge", "[1.21.7]", "1.21.8", true, "NeoForge 21.8 takes the mods of 21.7"),
            ("neoforge", "[1.21,1.21z)", "1.21.1", true, "Clean Swing 1.10, TownTalk 1.2.0"),
            ("neoforge", "[1.21,1.21z)", "1.21.4", false, "and no later game"),
            ("forge", "[1.20,1.20.1,)", "1.20.1", true, "Lucent 1.5.5"),
            ("forge", "[1.20,1.20.1,)", "1.20.4", false, "the stray comma does not open the range"),
            ("forge", "[1.20,1.21-alpha)", "1.21", false, "a pre-release stays before its release"),
            ("forge", "[1.20,]", "1.20.1", true, "Gobber 2: no upper bound"),
            ("forge", "[1.19.0,1.19.1,1.19.2)", "1.19.2", true, "Entity Texture Features 6.0.1, as it was published"),
            ("forge", "[1.19,1.19.2)", "1.19.2", true, "Mob Sunscreen 3.0.9"),
            ("forge", "[1.20,1.20.1)", "1.20.1", false, "Forge 1.20.1 stands in for nothing"),
            ("forge", "[1.16.4,1.16.5)", "1.16.5", true, "Forge 36"),
        ];
        for (loader, range, game, want, why) in cases {
            assert_eq!(loader_takes_game(loader, range, game), *want, "{loader} {range:?} for {game}: {why}");
        }
    }

    #[test]
    fn ranges_as_mods_write_them() {
        // (range, game, accepted, why pinned)
        let cases: &[(&str, &str, bool, &str)] = &[
            ("", "1.21.1", true, "no requirement"),
            ("*", "1.21.1", true, "any game"),
            ("1.21.1", "1.21.1", true, "exact"),
            ("1.20.1", "1.21.1", false, "a mod for another game: the loader refuses it"),
            ("1.21", "1.21.0", true, "1.21 and 1.21.0 are one version"),
            ("1.21", "1.21.1", false, "Fabric reads a bare version as exactly that one"),
            (">=1.20 <1.21", "1.20.4", true, "range inside"),
            (">=1.20 <1.21", "1.21.1", false, "range outside"),
            (">=1.21", "1.21.1", true, "open range"),
            ("1.21.x", "1.21.4", true, "wildcard patch"),
            ("1.21.x", "1.20.4", false, "wildcard of another minor"),
            ("1.21.*", "1.21", true, "wildcard also covers the bare minor"),
            ("~1.20.1", "1.20.4", true, "tilde keeps the minor"),
            ("~1.20.1", "1.21", false, "tilde stops at the next minor"),
            ("^1.20", "1.21.1", true, "caret keeps the major"),
            ("1.20.1 || 1.20.2", "1.20.2", true, "alternatives"),
            ("1.20.1 || 1.20.2", "1.21", false, "none of the alternatives"),
            ("[1.20.1]", "1.20.1", true, "Maven exact"),
            ("[1.20.1]", "1.21.1", false, "Maven exact, another game"),
            ("[1.21,1.22)", "1.21.1", true, "Maven range inside"),
            ("[1.21,1.22)", "1.22", false, "Maven upper bound is open"),
            ("[1.20,)", "1.21.1", true, "Maven open top"),
            ("1.20.1", "24w14a", true, "snapshots are not judged"),
            ("1.20.1", "1.21-pre1", true, "pre-releases are not judged"),
            ("latest", "1.21.1", true, "not a version: not judged"),
            (">1.21.4-", "1.21.4", true, "Freecam 1.3.2 for 1.21.4: above the pre-releases"),
            (">1.21.4-", "1.21.3", false, "an earlier game is still refused"),
            (">=1.21.11- <1.21.12-", "1.21.11", true, "Fabric API 0.141.7"),
            (">=1.21.11- <1.21.12-", "1.21.12", false, "Fabric API of the version before"),
            ("<=1.21.4-", "1.21.4", false, "up to the pre-releases only"),
        ];
        for (range, game, want, why) in cases {
            assert_eq!(game_range_allows(range, game), *want, "{range:?} for {game}: {why}");
        }
    }
}
