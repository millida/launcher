// Version ranges of a fabric.mod.json, spelled with the comparisons `version_satisfies` reads.
//
// Fabric Loader takes a list of alternatives (`"sodium": ["=0.8.11", "=0.8.12"]`), wildcards (`0.9.x`), `~` and `^`, and
// a bound that ends in a dash (`>=0.9.3-`, betas of 0.9.3 included). None of them were read, a list even counted as «any
// version», so Voxy, Nvidium and Iris stood next to a Sodium they refuse and the game fell on start: 3 023 people in the
// week before 01.01.2027.
use super::{cmp_numeric, pre_release_split};
use std::cmp::Ordering;

/// Alternatives of one range.
const OR: &str = "||";
/// More of them than this never helps to pick a file.
const MOST: usize = 64;

pub(crate) fn alternatives(range: &str) -> impl Iterator<Item = &str> {
    range.split(OR).map(str::trim).filter(|a| !a.is_empty())
}

/// A range as Fabric reads it: alternatives split by ` || `, clauses of an alternative by a space. What is none of the
/// forms above stays as it was written, and `exact_range` leaves it to the loader.
pub(crate) fn plain_fabric_range(raw: &str) -> String {
    let alts: Vec<String> = alternatives(raw).map(|a| a.split_whitespace().map(plain_clause).collect::<Vec<_>>().join(" ")).collect();
    // «any of these, or any at all» is any at all.
    if alts.is_empty() || alts.iter().any(|a| a == "*") { "*".into() } else { alts.join(" || ") }
}

fn plain_clause(clause: &str) -> String {
    let kept = || clause.to_string();
    if let Some(v) = clause.strip_prefix('~') {
        return below_next(v, 2).map_or_else(kept, |top| format!(">={v} <{top}-"));
    }
    if let Some(v) = clause.strip_prefix('^') {
        return below_next(v, 1).map_or_else(kept, |top| format!(">={v} <{top}-"));
    }
    let bare = clause.strip_prefix('=').unwrap_or(clause);
    let Some(head) = [".x", ".X", ".*"].iter().find_map(|w| bare.strip_suffix(w)) else { return kept() };
    let parts = head.split('.').count();
    below_next(head, parts).filter(|_| numbers(head).is_some()).map_or_else(kept, |top| format!(">={head}- <{top}-"))
}

fn numbers(v: &str) -> Option<Vec<u64>> {
    v.split('.').map(|p| p.parse().ok()).collect()
}

/// The first version past `v` when its first `keep` numbers may not change: 0.9.2 with two of them is under 0.10.
fn below_next(v: &str, keep: usize) -> Option<String> {
    let mut n = numbers(v.split(['-', '+']).next()?)?;
    n.truncate(keep);
    *n.last_mut()? += 1;
    Some(n.iter().map(u64::to_string).collect::<Vec<_>>().join("."))
}

/// `version` against a bound that ends in a dash, the lowest pre-release of that number: `>=0.9.3-` takes 0.9.3-beta.1,
/// `<0.10-` does not take 0.10-beta.1. None for a bound of the usual kind.
pub(super) fn lowest_pre_release(version: &str, op: &str, bound: &str) -> Option<bool> {
    let against = cmp_numeric(pre_release_split(version).0, bound.strip_suffix('-')?);
    Some(match op {
        ">=" | ">" => against != Ordering::Less,
        "<" | "<=" => against == Ordering::Less,
        _ => false,
    })
}

/// What meets both ranges.
pub(crate) fn both(a: &str, b: &str) -> String {
    let any = |r: &str| r.trim().is_empty() || r.trim() == "*";
    if any(a) || any(b) {
        return if any(a) && any(b) { "*".into() } else { (if any(a) { b } else { a }).trim().to_string() };
    }
    let mut out: Vec<String> = vec![];
    for x in alternatives(a) {
        for y in alternatives(b) {
            let mut clauses: Vec<&str> = x.split_whitespace().filter(|c| *c != "*").collect();
            for c in y.split_whitespace().filter(|c| *c != "*") {
                if !clauses.contains(&c) {
                    clauses.push(c);
                }
            }
            let alt = clauses.join(" ");
            if !out.contains(&alt) && out.len() < MOST {
                out.push(alt);
            }
        }
    }
    out.join(" || ")
}

/// The range in the words of a window: versions, not a pattern.
pub(crate) fn for_people(range: &str) -> String {
    let alts: Vec<&str> = alternatives(range).collect();
    let clean = |c: &str| c.trim_end_matches(".+").trim_end_matches('-').to_string();
    if alts.len() > 1 && alts.iter().all(|a| !a.contains(char::is_whitespace) && a.starts_with(|c: char| c == '=' || c.is_ascii_digit())) {
        return alts.iter().map(|a| clean(a.trim_start_matches('='))).collect::<Vec<_>>().join(", ");
    }
    alts.iter().map(|a| a.split_whitespace().map(clean).collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join(" / ")
}

#[cfg(test)]
mod tests {
    use super::super::{exact_range, version_satisfies};
    use super::*;

    /// The ranges are from the jars Modrinth served on 01.01.2027, the versions from the crashes of that week.
    #[test]
    fn a_range_of_a_fabric_manifest_is_read_as_the_loader_reads_it() {
        let voxy = "=0.8.4 || =0.8.6 || =0.8.7 || =0.8.11 || =0.8.12";
        let cases: [(&str, &str, bool, &str); 24] = [
            (voxy, "0.8.15+mc1.21.11", false, "Voxy 0.2.16 next to the newest Sodium: 407 people in a week"),
            (voxy, "0.8.12+mc1.21.11", true, "the last Sodium it takes"),
            (voxy, "0.8.5", false, "between two alternatives"),
            (">=0.9.3-", "0.9.2+mc26.3", false, "Iris 1.12.3 next to Sodium 0.9.2"),
            (">=0.9.3-", "0.9.3-beta.1+mc26.3", true, "the dash lets the betas in"),
            (">=0.9.3-", "0.9.4+mc26.3", true, ""),
            ("0.9.x", "0.8.9+mc26.1.1", false, "Iris 1.11 next to Sodium 0.8.9"),
            ("0.9.x", "0.9.4", true, ""),
            ("0.9.x", "0.9.0-beta.2", true, "a wildcard starts at the first pre-release"),
            ("0.9.x", "0.10.0-beta.1", false, "and ends before the pre-releases of the next"),
            ("=0.8.*", "0.8.15", true, "the other spelling"),
            ("1.x", "2.0.0", false, ""),
            ("1.x", "1.99.1", true, ""),
            ("~0.9.2", "0.9.9", true, ""),
            ("~0.9.2", "0.10.0", false, ""),
            ("~0.9.2", "0.9.1", false, ""),
            ("~2", "2.7", true, "one number: the next one is 3"),
            ("^1.2.3", "1.9.0", true, ""),
            ("^1.2.3", "2.0.0", false, ""),
            ("^1.2.3", "2.0.0-rc.1", false, "a pre-release of the next major is the next major"),
            ("~1.2.3-beta.2", "1.2.3-beta.3", true, "a pre-release as the lower bound"),
            (">=0.6.0 <0.7.0 || >=0.8.0", "0.7.5", false, "two spans"),
            (">=0.6.0 <0.7.0 || >=0.8.0", "0.6.13", true, ""),
            ("=0.8.4 || *", "7.0", true, "any at all"),
        ];
        for (raw, version, met, why) in cases {
            let range = plain_fabric_range(raw);
            assert!(range == "*" || exact_range(&range), "{raw} → {range} is not judged");
            assert_eq!(version_satisfies(version, &range), met, "{version} for {raw} → {range} {why}");
        }
    }

    #[test]
    fn what_is_not_a_fabric_range_stays_with_the_loader() {
        for raw in ["1.5.+", "=1.5.+", ">=1.5.x", "~abc", "^", "x", "1.20.x-beta", "${version}"] {
            let range = plain_fabric_range(raw);
            assert_eq!(range, raw, "left as written");
            assert!(!exact_range(&range), "{raw}: nobody promised what it means");
        }
        assert_eq!(plain_fabric_range(""), "*");
        assert_eq!(plain_fabric_range(" || "), "*");
        assert_eq!(plain_fabric_range(">=1.0 <2.0"), ">=1.0 <2.0", "plain comparisons are not touched");
    }

    #[test]
    fn two_mods_agree_on_the_versions_both_take() {
        let (voxy, nvidium) = ("=0.8.4 || =0.8.11 || =0.8.12", "=0.8.11 || =0.8.12");
        let range = both(voxy, nvidium);
        for (version, met) in [("0.8.12", true), ("0.8.11", true), ("0.8.4", false), ("0.8.15", false)] {
            assert_eq!(version_satisfies(version, &range), met, "{version} for {range}");
        }
        assert_eq!(both(">=0.9.4", ">=0.9.4 <0.10"), ">=0.9.4 <0.10", "a clause said twice stands once");
        assert_eq!((both("*", ">=1"), both(">=1", ""), both("*", "")), (">=1".into(), ">=1".into(), "*".to_string()));
        let wide = (0..40).map(|i| format!("={i}")).collect::<Vec<_>>().join(" || ");
        assert_eq!(alternatives(&both(&wide, &wide)).count(), MOST, "a build of odd lists does not grow without end");
    }

    #[test]
    fn a_window_names_versions_not_patterns() {
        for (range, said) in [
            ("=0.8.11 || =0.8.12", "0.8.11, 0.8.12"),
            (">=0.9.3-", ">=0.9.3"),
            (">=0.9- <0.10-", ">=0.9 <0.10"),
            (">=1.5.45.+", ">=1.5.45"),
            (">=0.6 <0.7 || >=0.8", ">=0.6 <0.7 / >=0.8"),
            ("=1.2", "=1.2"),
        ] {
            assert_eq!(for_people(range), said);
        }
    }
}
