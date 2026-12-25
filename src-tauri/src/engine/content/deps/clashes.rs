// Two mods of a build one of which declares that it will not run next to the other as they are.
//
// Sodium 0.9.4 (08.12.2026) refuses Iris up to 1.11.4, and for 26.2 and 26.1.2 there is no newer Iris:
// a player who updated his mods got «Some of your mods are incompatible with the game or each other!»
// at every start, 457 computers in the week to 24.12.2026 on these two versions alone. Before the start
// the refused mod is moved past the refused versions; when there is no such file, the refusing one goes
// back to the version the other was made with. Network: Modrinth and CurseForge, project and version ids.
use super::super::versions::{move_content_to_range, set_content_version, step_back, VersionMove};
use super::*;

/// Moves in one launch: a pair, the third mod that depended on it, and their undoing.
const ROUNDS: usize = 6;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Side {
    pub file: String,
    pub id: String,
    pub title: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Clash {
    pub by: Side,
    pub on: Side,
    /// The versions of `on` that `by` refuses.
    pub range: String,
    /// Written in the jar of `by`. When it is not, only `on` is moved: which other version of `by` would
    /// run nobody has tried.
    pub declared: bool,
}

/// A pair that crashes although neither jar says so.
struct Unsaid {
    by: &'static str,
    version: &'static str,
    on: &'static str,
    range: &'static str,
    /// Only for a build where no other mod needs `on`: the version left is far back and breaks them.
    alone: bool,
}

/// Found by their crashes and proven in the game, one start for every version named here.
const UNSAID: [Unsaid; 2] = [
    // Shine hooks a method of Sodium that 0.9.4-beta.1 changed, and the game dies as it joins a world:
    // 114 computers on 26.2 in the 14 days to 25.12.2026. There is no newer Shine for 26.2; with Sodium
    // 0.9.1 and 0.9.2 it runs, with 0.9.4-beta.1 and 0.9.4 it does not.
    Unsaid { by: "shine", version: "3.1.1+26.2", on: "sodium", range: ">=0.9.4-beta.1", alone: false },
    // The same on 26.1.2: runs with Sodium 0.8.11, 0.8.12 and 0.9.0-beta.1, dies with 0.9.1 and later; the
    // betas of 0.9.1 were not tried. With a Sodium that old Iris 1.11.4 dies before the menu and Sodium
    // Extra is refused by the loader: a crash in the world would become a game that does not start.
    Unsaid { by: "shine", version: "2.0.0+26.1.x", on: "sodium", range: ">=0.9.1-beta.2", alone: true },
];

/// The pairs of enabled mods the loader will refuse for a version, and the ones known to crash. A mod
/// refused in every version is not here: no other file of it helps.
pub(crate) fn declared_clashes(locals: &[LocalMeta], runs: &[String]) -> Vec<Clash> {
    let side = |m: &LocalMeta| Side { file: m.file_name.clone(), id: m.mod_id.clone(), title: shown_title(m) };
    let mut out = vec![];
    for by in locals {
        let Some((_, breaks)) = relations_on(by, runs) else { continue };
        let said = breaks.iter().filter(|b| exact_range(&b.range)).map(|b| (b.id.as_str(), b.range.as_str(), true));
        let needed = |on: &str| locals.iter().any(|m| m.file_name != by.file_name && relations_on(m, runs).is_some_and(|(asks, _)| asks.iter().any(|id| id == on)));
        let known = UNSAID.iter().filter(|u| u.by == by.mod_id && u.version == by.version && !(u.alone && needed(u.on))).map(|u| (u.on, u.range, false));
        for (id, range, declared) in said.chain(known) {
            let refused = locals.iter().find(|o| {
                o.mod_id == id && o.file_name != by.file_name && o.version.starts_with(|c: char| c.is_ascii_digit()) && version_satisfies(&o.version, range)
            });
            out.extend(refused.map(|on| Clash { by: side(by), on: side(on), range: range.to_string(), declared }));
        }
    }
    out
}

/// The versions a refusal leaves: `<=1.11.4` is `>1.11.4`. `None` for a range with two ends.
fn outside(range: &str) -> Option<String> {
    let range = range.trim();
    if range.contains(char::is_whitespace) {
        return None;
    }
    [("<=", ">"), (">=", "<"), ("<", ">="), (">", "<=")]
        .iter()
        .find_map(|(mark, back)| range.strip_prefix(mark).map(|v| format!("{back}{}", v.trim())))
}

/// A refusing mod that went back, to be put as it was if that did not help.
struct Back {
    pair: (String, String),
    file: String,
    version_id: String,
}

/// Moves the mods of every declared clash apart. Each mod is moved once: two that refuse each other both
/// ways would otherwise be moved back and forth.
pub(super) async fn settle_clashes(profile: &str, runs: &[String]) -> (Vec<String>, Vec<DepStep>) {
    let (mut titles, mut steps): (Vec<String>, Vec<DepStep>) = (vec![], vec![]);
    let mut moved: HashSet<String> = HashSet::new();
    let mut given_up: HashSet<(String, String)> = HashSet::new();
    let mut back: Option<Back> = None;
    for _ in 0..ROUNDS {
        let enabled = enabled_mod_files(profile);
        let locals: Vec<LocalMeta> = scan_mods(profile).await.into_iter().filter(|m| enabled.contains(&m.file_name)).collect();
        let clashes = declared_clashes(&locals, runs);
        let pair = |c: &Clash| (c.by.id.clone(), c.on.id.clone());
        if let Some(b) = back.take() {
            if clashes.iter().any(|c| pair(c) == b.pair) {
                if let Err(e) = set_content_version(profile.to_string(), "mod".into(), b.file, b.version_id).await {
                    eprintln!("[clashes] {}: {}", profile, e);
                }
                given_up.insert(b.pair);
                titles.pop();
                continue;
            }
        }
        let Some(c) = clashes.into_iter().find(|c| !given_up.contains(&pair(c))) else { break };
        let started = std::time::Instant::now();
        let source = if c.declared { "declared_break" } else { "known_crash" };
        let step = |id: &str, result| DepStep { id: id.to_string(), result, source, ms: started.elapsed().as_millis() as u64 };
        if !moved.contains(&c.on.id) && !is_file_locked(profile, "mod", &c.on.file) {
            if let Some(range) = outside(&c.range) {
                if let Ok(VersionMove::Swapped(_)) = move_content_to_range(profile, "mod", &c.on.file, &range).await {
                    steps.push(step(&c.on.id, "refitted"));
                    titles.push(c.on.title.clone());
                    moved.insert(c.on.id.clone());
                    continue;
                }
            }
        }
        if !c.declared {
            steps.push(step(&c.on.id, if is_file_locked(profile, "mod", &c.on.file) { "locked" } else { "not_found" }));
        } else if !moved.contains(&c.by.id) && !is_file_locked(profile, "mod", &c.by.file) {
            let asked = demanded_range(&locals, runs, &c.by.id);
            match step_back(profile, &c.by.file, &c.on.file, &asked).await {
                Ok(b) => {
                    steps.push(step(&c.by.id, "refitted"));
                    titles.push(c.by.title.clone());
                    moved.insert(c.by.id.clone());
                    back = Some(Back { pair: pair(&c), file: b.file, version_id: b.was });
                    continue;
                }
                Err(e) => steps.push(step(&c.by.id, failed_result(&e))),
            }
        } else {
            steps.push(step(&c.by.id, if moved.contains(&c.by.id) { "not_found" } else { "locked" }));
        }
        given_up.insert(pair(&c));
    }
    titles.dedup();
    (titles, steps)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::content::localmeta::BreakRule;

    fn jar(id: &str, version: &str, breaks: &[(&str, &str)]) -> LocalMeta {
        LocalMeta {
            kind: "mod".into(),
            file_name: format!("{id}-{version}.jar"),
            title: id.into(),
            mod_id: id.into(),
            version: version.into(),
            loader: "fabric".into(),
            breaks: breaks.iter().map(|(id, range)| BreakRule { id: id.to_string(), range: range.to_string() }).collect(),
            ..Default::default()
        }
    }

    #[test]
    fn a_pair_the_loader_will_refuse_is_seen_before_the_start() {
        // The rules are copied from the jars of 24.12.2026.
        let sodium_094 = jar("sodium", "0.9.4+mc26.2", &[("iris", "<=1.11.4"), ("moreculling", "<1.6.0-beta.2"), ("canvas", "*")]);
        let sodium_092 = jar("sodium", "0.9.2+mc26.2", &[("iris", "<=1.11.2"), ("moreculling", "<1.6.0-beta.2")]);
        let iris = jar("iris", "1.11.4+mc26.2", &[("distanthorizons", "<=2.1.99")]);
        let culling_184 = jar("moreculling", "1.8.4", &[("sodium", "<=0.9.3")]);
        let culling_182 = jar("moreculling", "1.8.2", &[("sodium", "<=0.6.6")]);
        let canvas = jar("canvas", "1.0.0", &[]);
        let sodium_beta = jar("sodium", "0.9.4-beta.1+mc26.2", &[]);
        let shine = jar("shine", "3.1.1+26.2", &[("vulkanmod", "*")]);
        let shine_old = jar("shine", "2.0.1+26.2", &[]);
        let sodium_261 = jar("sodium", "0.9.4+mc26.1.2", &[]);
        let shine_261 = jar("shine", "2.0.0+26.1.x", &[]);
        let iris_261 = LocalMeta { requires: vec!["sodium".into()], ..jar("iris", "1.11.4+mc26.1", &[]) };
        // (mods of the build, who refuses whom, why)
        type Case<'a> = (&'a [&'a LocalMeta], &'a [(&'a str, &'a str)], &'a str);
        let cases: [Case; 13] = [
            (&[&sodium_094, &iris], &[("sodium", "iris")], "the update of 08.12.2026"),
            (&[&sodium_092, &iris], &[], "the pair Iris was made with"),
            (&[&sodium_094, &culling_184], &[], "More Culling already knows the new Sodium"),
            (&[&sodium_092, &culling_184], &[("moreculling", "sodium")], "what is left when only Sodium goes back"),
            (&[&sodium_092, &culling_182, &iris], &[], "all three as they were in November"),
            (&[&sodium_094, &canvas], &[], "refused in every version: no file helps"),
            (&[&sodium_094], &[], "nobody to refuse"),
            (&[&sodium_094, &shine], &[("shine", "sodium")], "no jar says so, the game does: it dies as it joins a world"),
            (&[&sodium_beta, &shine], &[("shine", "sodium")], "since the first beta of 0.9.4"),
            (&[&sodium_092, &shine, &iris], &[], "what it comes to: all three run"),
            (&[&sodium_094, &shine_old], &[], "another Shine: nobody has seen it crash"),
            (&[&sodium_261, &shine_261], &[("shine", "sodium")], "26.1.2, and nobody else needs Sodium"),
            (&[&sodium_261, &shine_261, &iris_261], &[], "Iris needs it, and dies before the menu with a Sodium that old"),
        ];
        for (mods, want, why) in cases {
            let locals: Vec<LocalMeta> = mods.iter().map(|m| (*m).clone()).collect();
            let got = declared_clashes(&locals, &["fabric".to_string()]);
            let got: Vec<(&str, &str)> = got.iter().map(|c| (c.by.id.as_str(), c.on.id.as_str())).collect();
            assert_eq!(got, want, "{why}");
        }
    }

    #[test]
    fn a_refusal_is_turned_into_what_it_leaves() {
        for (range, want) in [
            ("<=1.11.4", Some(">1.11.4")),
            ("<1.6.0-beta.2", Some(">=1.6.0-beta.2")),
            (">=2.0", Some("<2.0")),
            (">2.0", Some("<=2.0")),
            (">=1.0 <2.0", None),
            ("=1.0", None),
        ] {
            assert_eq!(outside(range).as_deref(), want, "{range}");
        }
        assert!(!version_satisfies("1.11.4+mc26.2", &outside("<=1.11.4").unwrap()), "the refused version itself is not outside");
        assert!(version_satisfies("1.12.3+mc26.3", &outside("<=1.12.0").unwrap()), "26.3 has a newer Iris: it moves, Sodium stays");
        let beside_shine = outside(UNSAID[0].range).unwrap();
        for (sodium, runs) in [("0.9.1+mc26.2", true), ("0.9.2+mc26.2", true), ("0.9.4-beta.1+mc26.2", false), ("0.9.4+mc26.2", false)] {
            assert_eq!(version_satisfies(sodium, &beside_shine), runs, "Sodium {sodium} beside Shine");
        }
        let beside_shine = outside(UNSAID[1].range).unwrap();
        for (sodium, runs) in [("0.8.12+mc26.1.2", true), ("0.9.0-beta.1+mc26.1.2", true), ("0.9.1+mc26.1.2", false), ("0.9.4+mc26.1.2", false)] {
            assert_eq!(version_satisfies(sodium, &beside_shine), runs, "Sodium {sodium} beside Shine on 26.1.2");
        }
    }
}
