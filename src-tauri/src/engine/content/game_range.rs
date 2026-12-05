// Whether a mod's manifest accepts the game version of the build. The loader refuses a mod whose
// `minecraft` requirement the game does not meet, before the window opens, so a launch can know
// this from the jar alone. Anything this cannot read is taken as accepted: a wrong "refused" would
// stop a launch that works, a wrong "accepted" only leaves the old crash screen to explain it.
use super::deps::version_satisfies;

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

/// Whether `range`, as the mod wrote it for this loader (a Fabric predicate list, `a || b`
/// alternatives, or a Maven range from mods.toml), accepts `game`.
pub(crate) fn game_range_allows(range: &str, game: &str) -> bool {
    let range = range.trim();
    if range.is_empty() || !is_release(game) {
        return true;
    }
    if range.starts_with(['[', '(']) {
        return version_satisfies(game, range);
    }
    range.split("||").any(|alt| alt.split_whitespace().all(|clause| clause_allows(game, clause)))
}

#[cfg(test)]
mod tests {
    use super::game_range_allows;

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
        ];
        for (range, game, want, why) in cases {
            assert_eq!(game_range_allows(range, game), *want, "{range:?} for {game}: {why}");
        }
    }
}
