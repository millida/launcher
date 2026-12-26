// What the launch does about the requirements the jars of a build put on each other that a bare
// "is the id there" check misses: a mod asking for another version of a mod that is in the build
// (Reese's Sodium Options wants Sodium 0.9.4, the build has 0.9.3), and a required mod whose id is
// not its catalogue slug (`yet_another_config_lib_v3` is `yacl`). Network: Modrinth and CurseForge,
// project and version ids are sent, nothing else.
use super::*;

/// A version one mod of the build asks of another one and the file in the build is not.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct VersionDemand {
    /// The file that has to move to another version, and the mod id it carries.
    pub on_file: String,
    pub on_id: String,
    pub on_title: String,
    pub on_version: String,
    /// What is asked, in predicate syntax.
    pub range: String,
    /// The mod that asks.
    pub by_file: String,
    pub by_title: String,
}

impl VersionDemand {
    /// What the player is told when no file meets the demand. The mod is there, so the window must not
    /// say that it is missing.
    pub(super) fn problem(&self) -> ModProblem {
        ModProblem {
            kind: "wrong_dep",
            file: self.by_file.clone(),
            title: self.by_title.clone(),
            need: self.on_id.clone(),
            dep: self.on_title.clone(),
            have: self.on_version.clone(),
            range: self.range.split_whitespace().map(|c| c.trim_end_matches(".+")).collect::<Vec<_>>().join(" "),
        }
    }
}

/// The enabled mods of the build whose version another enabled mod refuses. A requirement the range
/// reader cannot judge exactly, or a mod whose version is not known, is never listed.
pub(crate) fn unmet_launch_demands(locals: &[LocalMeta], runs: &[String]) -> Vec<VersionDemand> {
    let mut out: Vec<VersionDemand> = vec![];
    for by in locals {
        for rule in version_demands(by, runs).iter().filter(|r| exact_range(&r.range)) {
            let Some(on) = locals.iter().find(|o| o.mod_id == rule.id && o.file_name != by.file_name) else { continue };
            if version_known(&on.version) && !version_satisfies(&on.version, &rule.range) && !out.iter().any(|d| d.on_file == on.file_name) {
                out.push(VersionDemand {
                    on_file: on.file_name.clone(),
                    on_id: on.mod_id.clone(),
                    on_title: shown_title(on),
                    on_version: on.version.clone(),
                    range: rule.range.clone(),
                    by_file: by.file_name.clone(),
                    by_title: shown_title(by),
                });
            }
        }
    }
    out
}

/// What broke older versions of a mod without a word in any jar.
enum Breaker {
    /// The loader, from this build of it on.
    Loader(&'static str),
    /// Another mod of the build, from this version of it on.
    Mod(&'static str, &'static str),
}

/// A pair no jar declares: found in crashes and proved by the bytecode of both sides.
struct KnownBreak {
    mc: &'static str,
    loader: &'static str,
    by: Breaker,
    id: &'static str,
    /// The versions that work with it.
    range: &'static str,
}

const KNOWN_BREAKS: [KnownBreak; 3] = [
    // The mod is woven into GameData.postRegisterEvents at a call Forge changed in 47.4.28; its own
    // 1.1.25a is the first to know both («Critical injection failure: Callback method
    // postRegisterEvents», 228 computers in two weeks of December 2026).
    KnownBreak { mc: "1.20.1", loader: "forge", by: Breaker::Loader("47.4.28"), id: "supermartijn642corelib", range: ">=1.1.26" },
    // More Culling 1.8.2 is the newest release and Sodium 0.9.4 (08.12.2026) moved the method it calls
    // (MutableQuadViewWrapper.getWrapper): the game dies while it draws the menu. 44 of 1,000 launches of
    // 26.2 Fabric, 2,253 installs in two weeks. The betas from 1.8.3 on know the new Sodium.
    KnownBreak { mc: "26.2", loader: "fabric", by: Breaker::Mod("sodium", "0.9.4-beta.1"), id: "moreculling", range: ">=1.8.3" },
    KnownBreak { mc: "26.3", loader: "fabric", by: Breaker::Mod("sodium", "0.9.3"), id: "moreculling", range: ">=1.9.2" },
];

/// The mods of the build its loader or another of its mods is known to break. A build with no pinned
/// loader runs the newest one.
pub(crate) fn known_break_demands(mc: &str, loader: &str, pinned: Option<&str>, locals: &[LocalMeta]) -> Vec<VersionDemand> {
    let since = |have: &str, first: &str| version_satisfies(have, &format!(">={first}"));
    KNOWN_BREAKS
        .iter()
        .filter(|k| k.mc == mc && k.loader == loader)
        .filter_map(|k| {
            let (by_file, by_title) = match k.by {
                Breaker::Loader(first) => pinned.is_none_or(|v| since(v, first)).then(|| (String::new(), "Forge".to_string()))?,
                Breaker::Mod(id, first) => {
                    let by = locals.iter().find(|m| m.mod_id == id && since(&m.version, first))?;
                    (by.file_name.clone(), shown_title(by))
                }
            };
            let on = locals.iter().find(|m| m.mod_id == k.id)?;
            let readable = on.version.starts_with(|c: char| c.is_ascii_digit());
            (readable && !version_satisfies(&on.version, k.range)).then(|| VersionDemand {
                on_file: on.file_name.clone(),
                on_id: on.mod_id.clone(),
                on_title: shown_title(on),
                on_version: on.version.clone(),
                range: k.range.to_string(),
                by_file,
                by_title,
            })
        })
        .collect()
}

/// What the enabled mods together ask of the version of `id`, as one predicate (`*` when nothing).
/// A mod that is not in the build yet is picked inside this, not just "the newest".
pub(crate) fn demanded_range(locals: &[LocalMeta], runs: &[String], id: &str) -> String {
    let mut clauses: Vec<&str> = vec![];
    for m in locals {
        for rule in version_demands(m, runs).iter().filter(|r| r.id == id && exact_range(&r.range)) {
            for clause in rule.range.split_whitespace() {
                if !clauses.contains(&clause) {
                    clauses.push(clause);
                }
            }
        }
    }
    if clauses.is_empty() { "*".into() } else { clauses.join(" ") }
}

/// One thing the launch did about a dependency, as telemetry sends it: `result` is installed,
/// enabled (it lay switched off), refitted, not_found, error (the network or the catalogue failed),
/// timeout (the stage ran out of time), present (on in the build under another id) or kept_off (the
/// player left it off) or locked (the player pinned the version); `source` is slug_table, modrinth,
/// modrinth_search, curseforge, switched_off, player, declared_break (a jar refuses the other) or
/// known_crash (neither says so, the game does).
#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq)]
pub(crate) struct DepStep {
    pub id: String,
    pub result: &'static str,
    pub source: &'static str,
    pub ms: u64,
}

/// A lookup that failed: the catalogue answered "nothing for this build" or the request did not get through.
pub(crate) fn failed_result(err: &str) -> &'static str {
    if lookup_settled(err) { "not_found" } else { "error" }
}

/// After a timeout the misses written ahead of the network are good for two minutes, not a day, and
/// the folder is not counted as judged: the next Play looks again, but not in a row.
pub(crate) fn retry_soon(profile: &str) {
    let path = profile_dir(profile).join(LAUNCH_DEPS_MISS_FILE);
    let Some(mut record) = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { return };
    record["at"] = serde_json::json!(now_secs().saturating_sub(LAUNCH_DEPS_MISS_TTL.saturating_sub(RETRY_AFTER_TIMEOUT)));
    record["soon"] = serde_json::json!(true);
    let _ = write_json_atomic(&path, &record);
}

pub(crate) const RETRY_AFTER_TIMEOUT: u64 = 120;

/// Moves every mod that fails a demand to the newest file of it that meets it (and the other
/// demands on it). Returns the titles moved and the demands nothing could meet.
pub(crate) async fn settle_version_demands(profile: &str, demands: Vec<VersionDemand>) -> (Vec<String>, Vec<VersionDemand>, Vec<DepStep>) {
    let (mut moved, mut stuck, mut steps) = (vec![], vec![], vec![]);
    for d in demands.into_iter().take(LAUNCH_DEPS_MAX) {
        // A version the player locked stays: Moonlight locked under Sinytra Connector was
        // moved to its Fabric jar on start anyway (SpikedbouseR, 07.12.2026).
        if is_file_locked(profile, "mod", &d.on_file) {
            steps.push(DepStep { id: d.on_id.clone(), result: "locked", source: "modrinth", ms: 0 });
            stuck.push(d);
            continue;
        }
        let started = std::time::Instant::now();
        let got = set_content_version_in_range(profile, "mod", &d.on_file, &d.range).await;
        let ms = started.elapsed().as_millis() as u64;
        match got {
            Ok(_) => {
                steps.push(DepStep { id: d.on_id.clone(), result: "refitted", source: "modrinth", ms });
                moved.push(d.on_title.clone());
            }
            Err(e) => {
                steps.push(DepStep { id: d.on_id.clone(), result: failed_result(&e), source: "modrinth", ms });
                stuck.push(d);
            }
        }
    }
    (moved, stuck, steps)
}

fn plain(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_lowercase()).collect()
}

/// The Modrinth project whose slug or title is the mod id (ignoring `-`, `_` and case): the id in a
/// jar is only a guess at the slug, and a search finds what the table of known ids does not.
async fn search_slug(ctx: &Ctx, id: &str) -> Option<String> {
    let facets = if ctx.game_version.is_empty() {
        r#"[["project_type:mod"]]"#.to_string()
    } else {
        format!(r#"[["project_type:mod"],["versions:{}"]]"#, ctx.game_version)
    };
    let query = id.replace(['_', '-'], " ");
    let url = url::Url::parse_with_params("https://api.modrinth.com/v2/search", &[("query", query.as_str()), ("limit", "8"), ("facets", facets.as_str())]).ok()?;
    let found = get_json(url.as_str()).await.ok()?;
    let want = plain(id);
    found["hits"]
        .as_array()?
        .iter()
        .find(|h| [h["slug"].as_str(), h["title"].as_str()].into_iter().flatten().any(|s| plain(s) == want))
        .and_then(|h| h["slug"].as_str().map(String::from))
}

/// Mods Modrinth does not have and a CurseForge search by id does not find: (mod id, whether the
/// row is for Fabric and Quilt, project).
const ID_TO_CURSEFORGE: [(&str, bool, u32); 8] = [
    ("ftbquests", false, 289412),
    ("ftbquests", true, 438496),
    ("ftblibrary", false, 404465),
    ("ftblibrary", true, 438495),
    ("ftbteams", false, 404468),
    ("twilightforest", false, 227639),
    ("twilightforest", true, 227639),
    ("codechickenlib", false, 242818),
];

fn known_curseforge_id(loader_id: &str, id: &str) -> Option<u32> {
    let fabric = matches!(loader_id, "fabric" | "quilt");
    ID_TO_CURSEFORGE.iter().find(|(known, f, _)| *f == fabric && known.eq_ignore_ascii_case(id)).map(|(_, _, project)| *project)
}

/// Projects that carry the same mod id for another loader.
const OTHER_LOADER_SLUG: [(&str, &str); 1] = [("farmersdelight", "farmers-delight-refabricated")];

/// The same on CurseForge (through the launcher's proxy), for a mod Modrinth does not have.
async fn search_curseforge_id(ctx: &Ctx, id: &str) -> Option<u32> {
    let query = id.replace(['_', '-'], " ");
    let hits = cf_search(query, "mod".into(), ctx.game_version.clone(), ctx.loader_id.clone(), 0, 0, 0).await.ok()?;
    let want = plain(id);
    hits.into_iter().find(|h| plain(&h.slug) == want || plain(&h.name) == want).map(|h| h.id)
}

async fn pick_in_range(ctx: &Ctx, slug: &str, range: &str) -> Result<Pick, String> {
    let version_id = if range.is_empty() || range == "*" { String::new() } else { version_for_dependency(ctx, slug, range).await.unwrap_or_default() };
    pick_modrinth(ctx, slug, &version_id).await
}

/// The file for a mod id a jar requires: the version the build's mods ask for, under the slug the
/// table knows, then the id with dashes, then whatever Modrinth and CurseForge search names the same.
pub(super) async fn pick_launch_dep(ctx: &Ctx, id: &str, range: &str) -> (Result<(Pick, &'static str), String>, u64) {
    let started = std::time::Instant::now();
    let got = pick_launch_dep_from(ctx, id, range).await;
    (got, started.elapsed().as_millis() as u64)
}

async fn pick_launch_dep_from(ctx: &Ctx, id: &str, range: &str) -> Result<(Pick, &'static str), String> {
    let mut slugs: Vec<String> = vec![bridged_project(ctx, catalog_slug(id)).to_string()];
    let dashed = id.replace('_', "-");
    if !slugs.contains(&dashed) {
        slugs.push(dashed);
    }
    slugs.extend(OTHER_LOADER_SLUG.iter().filter(|(known, _)| *known == id).map(|(_, slug)| slug.to_string()));
    let mut last = String::new();
    for (i, slug) in slugs.iter().enumerate() {
        match pick_in_range(ctx, slug, range).await {
            Ok(p) => return Ok((p, if i == 0 && catalog_slug(id) != id { "slug_table" } else { "modrinth" })),
            Err(e) => last = e,
        }
    }
    if let Some(slug) = search_slug(ctx, id).await.filter(|s| !slugs.contains(s)) {
        if let Ok(p) = pick_in_range(ctx, &slug, range).await {
            return Ok((p, "modrinth_search"));
        }
    }
    let cf = match known_curseforge_id(&ctx.loader_id, id) {
        Some(known) => Some(known),
        None => search_curseforge_id(ctx, id).await,
    };
    if let Some(cf) = cf {
        if let Ok(p) = pick_curseforge(ctx, cf, None).await {
            return Ok((p, "curseforge"));
        }
    }
    Err(last)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mod_the_loader_is_known_to_break_is_moved() {
        // (game, loader, pinned build, version of the mod, moved, why)
        type Case<'a> = (&'a str, &'a str, Option<&'a str>, &'a str, bool, &'a str);
        let cases: [Case; 7] = [
            ("1.20.1", "forge", Some("47.4.28"), "1.1.20", true, "dragon-ring"),
            ("1.20.1", "forge", None, "1.1.17", true, "nothing pinned: the newest Forge"),
            ("1.20.1", "forge", Some("47.4.27"), "1.1.20", false, "the Forge it was made for"),
            ("1.20.1", "forge", Some("47.10.0"), "1.1.20", true, "numbers, not letters"),
            ("1.20.1", "forge", Some("47.4.28"), "1.1.28", false, "already fits"),
            ("1.20.1", "neoforge", Some("47.1.106"), "1.1.20", false, "another loader"),
            ("1.19.2", "forge", None, "1.1.20", false, "another game"),
        ];
        for (mc, loader, pinned, version, moved, why) in cases {
            let mods = [LocalMeta { file_name: "corelib.jar".into(), mod_id: "supermartijn642corelib".into(), version: version.into(), ..Default::default() }];
            assert_eq!(!known_break_demands(mc, loader, pinned, &mods).is_empty(), moved, "{why}");
        }
    }
    #[test]
    fn a_mod_another_one_has_left_behind_is_moved_before_the_start() {
        let build = |sodium: &str, culling: &str| {
            [("sodium", sodium), ("moreculling", culling)].map(|(id, version)| LocalMeta { file_name: format!("{id}.jar"), mod_id: id.into(), title: id.into(), version: version.into(), ..Default::default() })
        };
        for (mc, sodium, culling, moved, why) in [
            ("26.2", "0.9.4+mc26.2", "1.8.2", true, "both newest releases on Modrinth, and the menu never opens"),
            ("26.2", "0.9.4-beta.1+mc26.2", "1.8.1", true, "the change came with the beta"),
            ("26.2", "0.9.2+mc26.2", "1.8.2", false, "the pair that worked until December"),
            ("26.2", "0.9.4+mc26.2", "1.8.4", false, "already fits"),
            ("26.3", "0.9.4+mc26.3", "1.9.1", true, "the same change a version later"),
            ("26.3", "0.9.4+mc26.3", "1.9.2", false, "knows it"),
            ("1.21.11", "0.9.4+mc1.21.11", "1.6.0", false, "nothing known there"),
        ] {
            let got = known_break_demands(mc, "fabric", None, &build(sodium, culling));
            assert_eq!(!got.is_empty(), moved, "{why}");
            assert!(got.iter().all(|d| d.on_id == "moreculling" && d.by_file == "sodium.jar"), "Sodium stays, the add-on moves: {why}");
        }
        assert!(known_break_demands("26.2", "fabric", None, &build("0.9.4+mc26.2", "1.8.2")[1..]).is_empty(), "without Sodium there is nothing to break");
    }

    use crate::engine::content::localmeta::{BreakRule, LoaderRelations};

    fn jar(file: &str, id: &str, version: &str, asks: &[(&str, &str)]) -> LocalMeta {
        LocalMeta {
            kind: "mod".into(),
            file_name: file.into(),
            title: id.into(),
            mod_id: id.into(),
            version: version.into(),
            loader: "fabric".into(),
            relations: vec![LoaderRelations {
                loader: "fabric".into(),
                require_ranges: asks.iter().map(|(i, r)| BreakRule { id: i.to_string(), range: r.to_string() }).collect(),
                ..Default::default()
            }],
            ..Default::default()
        }
    }

    #[test]
    fn a_mod_the_other_one_refuses_is_listed_once() {
        let runs = ["fabric".to_string()];
        let locals = vec![
            jar("sodium.jar", "sodium", "0.9.3+mc26.3", &[]),
            jar("reese.jar", "reeses-sodium-options", "2.2.7", &[("sodium", ">=0.9.4")]),
            jar("extra.jar", "sodium-extra", "0.9.7", &[("sodium", ">=0.9.4")]),
            jar("fine.jar", "fine", "1.0", &[("sodium", ">=0.9.0")]),
        ];
        let got = unmet_launch_demands(&locals, &runs);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].on_file, "sodium.jar");
        assert_eq!(got[0].range, ">=0.9.4");
        let told = LaunchDeps { stuck: got, ..Default::default() }.problems();
        assert_eq!(told.len(), 1);
        assert_eq!((told[0].kind, told[0].file.as_str(), told[0].dep.as_str()), ("wrong_dep", "reese.jar", "sodium"), "Sodium is in the build: the window says which version is asked");
        assert_eq!((told[0].have.as_str(), told[0].range.as_str()), ("0.9.3+mc26.3", ">=0.9.4"));
    }

    /// Sophisticated Backpacks 3.26 with Core 0.6 stood on the error screen of Forge (live check, 24.12.2026):
    /// the bound it writes was taken for one nobody can judge.
    #[test]
    fn a_lower_bound_with_a_plus_is_judged_like_the_version_before_it() {
        let runs = ["fabric".to_string()];
        let with = |core: &str| [jar("core.jar", "sophisticatedcore", core, &[]), jar("packs.jar", "sophisticatedbackpacks", "3.26.27.2293", &[("sophisticatedcore", ">=1.5.45.+")])];
        let got = unmet_launch_demands(&with("0.6.27.687"), &runs);
        assert_eq!(got.iter().map(|d| d.on_file.as_str()).collect::<Vec<_>>(), ["core.jar"]);
        assert_eq!(LaunchDeps { stuck: got, ..Default::default() }.problems()[0].range, ">=1.5.45", "the player reads a version, not a pattern");
        assert!(unmet_launch_demands(&with("1.5.45.2100"), &runs).is_empty());
        assert!(unmet_launch_demands(&with("1.5.50.2543"), &runs).is_empty());
        assert_eq!(demanded_range(&with("1.0"), &runs, "sophisticatedcore"), ">=1.5.45.+", "a missing Core is picked inside it too");
        for unclear in ["<1.6.+", "=1.5.+", ">=1.5.x", "1.5.+"] {
            assert!(!exact_range(unclear), "{unclear}: nobody promised what it means");
        }
    }

    #[test]
    fn what_all_the_mods_ask_of_one_id_is_one_range() {
        let runs = ["fabric".to_string()];
        let locals = vec![
            jar("a.jar", "a", "1", &[("sodium", ">=0.9.4")]),
            jar("b.jar", "b", "1", &[("sodium", ">=0.9.4 <0.10")]),
        ];
        assert_eq!(demanded_range(&locals, &runs, "sodium"), ">=0.9.4 <0.10");
        assert_eq!(demanded_range(&locals, &runs, "iris"), "*");
    }

    #[test]
    fn a_mod_only_curseforge_has_is_found_for_the_loader_of_the_build() {
        assert_eq!(known_curseforge_id("neoforge", "ftbquests"), Some(289412));
        assert_eq!(known_curseforge_id("fabric", "ftbquests"), Some(438496));
        assert_eq!(known_curseforge_id("forge", "CodeChickenLib"), Some(242818));
        assert_eq!(known_curseforge_id("fabric", "sodium"), None);
    }

    /// 26.12.2026: a build with Moonlight 1.21.1-3.9.6 was asked to move it on every start.
    #[test]
    fn a_library_that_fits_is_not_moved_at_launch() {
        let runs = ["fabric".to_string()];
        let locals = vec![
            jar("moonlight.jar", "moonlight", "1.21.1-3.9.6", &[]),
            jar("amendments.jar", "amendments", "1.0", &[("moonlight", ">=1.21-2.29.0")]),
            jar("pehkui.jar", "pehkui", "0.0.0+forge", &[]),
            jar("origins.jar", "origins", "1.0", &[("pehkui", ">=3.4.0")]),
        ];
        assert!(unmet_launch_demands(&locals, &runs).is_empty());
    }

    #[test]
    fn ids_are_compared_without_dashes() {
        assert_eq!(plain("cloth_config"), plain("Cloth-Config"));
        assert_ne!(plain("sodium"), plain("sodium-extra"));
    }
}
