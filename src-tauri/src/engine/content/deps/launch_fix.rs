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
    /// The same for the catalogue, when it numbers the files another way than their jars do. Empty: `range`.
    pub numbers: &'static str,
    /// Asked by the table of known pairs, not by a jar.
    pub known: bool,
    /// The mod that asks.
    pub by_file: String,
    pub by_title: String,
}

impl VersionDemand {
    /// What the player is told when no file meets the demand. The mod is there, so the window must not
    /// say that it is missing.
    pub(super) fn problem(&self) -> ModProblem {
        // Neither jar asks for anything, the pair is known to fall: the mod in the wrong version comes first, and it is the
        // one to switch off. Blaming the other («Моду Sodium нужна другая версия Iris») offered to switch Sodium off, and
        // Iris does not run without it (seen in the live check of 29.12.2026).
        if self.known && !self.by_file.is_empty() {
            return ModProblem { kind: "clash", file: self.on_file.clone(), title: self.on_title.clone(), need: self.by_file.clone(), dep: self.by_title.clone(), have: self.on_version.clone(), range: self.range.clone(), tried: false, guess: true };
        }
        // Asked by the loader or by the game itself: there is no jar to switch off but the mod's own.
        let (file, title) = if self.by_file.is_empty() { (&self.on_file, &self.on_title) } else { (&self.by_file, &self.by_title) };
        ModProblem {
            kind: "wrong_dep",
            file: file.clone(),
            title: title.clone(),
            need: self.on_id.clone(),
            dep: self.on_title.clone(),
            have: self.on_version.clone(),
            range: self.range.split_whitespace().map(|c| c.trim_end_matches(".+")).collect::<Vec<_>>().join(" "),
            tried: false,
            guess: self.known,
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
                    numbers: "",
                    known: false,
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
    /// Another mod of the build older than this version of it.
    OldMod(&'static str, &'static str),
}

/// What a mod needs and its jar forgot to say: (loader, mod, its versions, what it needs, the mod it is known not to run
/// with either way).
///
/// Iris 1.8.14-beta.1, the release for NeoForge 1.21.1 since June 2026, lost the line about Sodium that 1.8.12 had. Without
/// Sodium the loader lets it in, and the start ends on «ClassNotFoundException: …serializer.VertexSerializer»: 31 computers
/// in 60 hours of 26–28.12.2026.
const UNWRITTEN: [(&str, &str, &str, &str, &str); 1] = [("neoforge", "iris", ">=1.8.14-beta.1 <1.8.15", "sodium", "embeddium")];

/// The mod `m` needs without a word of it in the jar. `have` tells whether an id is in the build.
pub(super) fn unwritten_need(m: &LocalMeta, runs: &[String], have: impl Fn(&str) -> bool) -> Option<&'static str> {
    UNWRITTEN
        .iter()
        .find(|(loader, id, versions, _, instead)| *id == m.mod_id && runs.iter().any(|r| r == loader) && version_satisfies(&m.version, versions) && !have(instead))
        .map(|(_, _, _, needs, _)| *needs)
}

/// A pair no jar declares: found in crashes and proved by the bytecode of both sides.
struct KnownBreak {
    mc: &'static str,
    loader: &'static str,
    by: Breaker,
    id: &'static str,
    /// The versions that work with it.
    range: &'static str,
    /// The first version above the broken ones: nobody has seen it die, the author may have put it right, and it is left
    /// alone. Empty when the working versions are the newer ones.
    unseen: &'static str,
}

const KNOWN_BREAKS: [KnownBreak; 9] = [
    // The mod is woven into GameData.postRegisterEvents at a call Forge changed in 47.4.28; its own
    // 1.1.25a is the first to know both («Critical injection failure: Callback method
    // postRegisterEvents», 228 computers in two weeks of December 2026).
    KnownBreak { mc: "1.20.1", loader: "forge", by: Breaker::Loader("47.4.28"), id: "supermartijn642corelib", range: ">=1.1.26", unseen: "" },
    // More Culling 1.8.2 is the newest release and Sodium 0.9.4 (08.12.2026) moved the method it calls
    // (MutableQuadViewWrapper.getWrapper): the game dies while it draws the menu. 44 of 1,000 launches of
    // 26.2 Fabric, 2,253 installs in two weeks. The betas from 1.8.3 on know the new Sodium.
    KnownBreak { mc: "26.2", loader: "fabric", by: Breaker::Mod("sodium", "0.9.4-beta.1"), id: "moreculling", range: ">=1.8.3", unseen: "" },
    KnownBreak { mc: "26.3", loader: "fabric", by: Breaker::Mod("sodium", "0.9.3"), id: "moreculling", range: ">=1.9.2", unseen: "" },
    // From 0.20 on it aims at a mixin of Sodium 0.5 (`ItemRendererMixin.renderModelFast`), and the only Sodium for 1.20
    // is 0.4.10, which has no such class: the first chunk of the menu kills the game. 48 computers in 60 hours of
    // 26–28.12.2026. 0.19.0 does not look into Sodium. 1.20.1 has its own files and is not touched.
    KnownBreak { mc: "1.20", loader: "fabric", by: Breaker::Mod("sodium", "0"), id: "moreculling", range: "<1.20.4", unseen: "" },
    // 1.0.6 exists for Fabric only and asks the Fabric port of Farmer's Delight (`com.nhoryzon`), which no Forge build
    // has: Connector lets the jar in, the villagers of it kill the start. 57 computers in the same 60 hours.
    KnownBreak { mc: "1.20.1", loader: "forge", by: Breaker::Loader("0"), id: "chefsdelight", range: "<1.0.6", unseen: "1.0.7" },
    // It asks Iris by the name of its classes, and Oculus moved them from `net.coderbot` to `net.irisshaders`: 1.2.10 dies on
    // «ClassNotFoundException: net.coderbot.iris.vertices.ImmediateState», 21 computers in 60 hours of 26–28.12.2026.
    // 1.2.11 is the first file that knows both names (every file for 1.20.1 read on 29.12.2026).
    KnownBreak { mc: "1.20.1", loader: "forge", by: Breaker::Mod("oculus", "1.7"), id: "immediatelyfast", range: ">=1.2.11", unseen: "" },
    // Armor Durability HUD opens a web page through JavaFX once a day (`JavaFXWebView.toggle()`, the time is kept
    // in its config), and no Java of the game has JavaFX: the first start of every day dies, the next one runs.
    // 393 computers in the two weeks to 28.12.2026, almost half of them more than once. 8.1.0.0 is the same mod without it.
    KnownBreak { mc: "1.21.11", loader: "fabric", by: Breaker::Loader("0"), id: "mc-armor-hud", range: "<8.1.1", unseen: "8.1.2" },
    KnownBreak { mc: "1.21.10", loader: "fabric", by: Breaker::Loader("0"), id: "mc-armor-hud", range: "<8.1.1", unseen: "8.1.2" },
    // The same Iris is written for Sodium 0.8 (`SodiumOptions$PerformanceSettings`) and does not say so: next to 0.6.13 the
    // game opens and dies as it enters a world, and the crash names only Sodium. 55 computers in 60 hours of
    // 26–28.12.2026. Iris goes back, not Sodium forward: 1.8.12 is the pair of 0.6.13, and the add-ons of the build are made for that Sodium.
    KnownBreak { mc: "1.21.1", loader: "neoforge", by: Breaker::OldMod("sodium", "0.7"), id: "iris", range: "<1.8.13", unseen: "" },
];

/// Where the catalogue numbers the files of a mod another way than their jars: (game, mod, versions there). More Culling
/// for 1.20 is `1.20.4-0.21.0` in the jar and `v0.21.0-1.20.x` on Modrinth, where every file is «below 1.20.4»: the range of
/// the jar picked the file that was already there (found on 29.12.2026 before the release, by the numbers of the catalogue).
const CATALOGUE_NUMBERS: [(&str, &str, &str); 1] = [("1.20", "moreculling", "<0.20")];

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
                Breaker::OldMod(id, below) => {
                    let by = locals.iter().find(|m| m.mod_id == id && version_known(&m.version) && !since(&m.version, below))?;
                    (by.file_name.clone(), shown_title(by))
                }
            };
            let on = locals.iter().find(|m| m.mod_id == k.id)?;
            let readable = on.version.starts_with(|c: char| c.is_ascii_digit());
            let unseen = !k.unseen.is_empty() && since(&on.version, k.unseen);
            (readable && !unseen && !version_satisfies(&on.version, k.range)).then(|| VersionDemand {
                on_file: on.file_name.clone(),
                on_id: on.mod_id.clone(),
                on_title: shown_title(on),
                on_version: on.version.clone(),
                range: k.range.to_string(),
                numbers: CATALOGUE_NUMBERS.iter().find(|(mc, id, _)| *mc == k.mc && *id == k.id).map_or("", |(_, _, numbers)| numbers),
                known: true,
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
        let got = set_content_version_in_range(profile, "mod", &d.on_file, if d.numbers.is_empty() { &d.range } else { d.numbers }).await;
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
        let chef = |version: &str| [LocalMeta { file_name: "chefs-delight.jar".into(), mod_id: "chefsdelight".into(), version: version.into(), ..Default::default() }];
        for (loader, version, moved, why) in [
            ("forge", "1.0.6-fa-1.20.1", true, "the Fabric file in a Forge build"),
            ("forge", "1.0.5-forge-1.20.1", false, "the file for Forge"),
            ("fabric", "1.0.6-fa-1.20.1", false, "at home on Fabric"),
        ] {
            for pinned in [None, Some("47.2.0")] {
                assert_eq!(!known_break_demands("1.20.1", loader, pinned, &chef(version)).is_empty(), moved, "{why}, {pinned:?}");
            }
        }
        for (oculus, fast, moved, why) in [
            ("1.8.0", "1.2.10+1.20.4", true, "looks for the classes by their old name"),
            ("1.7.0", "1.2.4+1.20.1", true, "the first Oculus with the new names"),
            ("1.8.0", "1.2.11+1.20.4", false, "knows both names"),
            ("1.6.9", "1.2.10+1.20.4", false, "the old names on both sides"),
        ] {
            let mods = [("oculus", oculus), ("immediatelyfast", fast)].map(|(id, version)| LocalMeta { file_name: format!("{id}.jar"), mod_id: id.into(), version: version.into(), ..Default::default() });
            assert_eq!(!known_break_demands("1.20.1", "forge", None, &mods).is_empty(), moved, "{why}");
        }
        for (mc, loader, pinned, version, moved, why) in cases {
            let mods = [LocalMeta { file_name: "corelib.jar".into(), mod_id: "supermartijn642corelib".into(), version: version.into(), ..Default::default() }];
            assert_eq!(!known_break_demands(mc, loader, pinned, &mods).is_empty(), moved, "{why}");
        }
    }

    /// Every rule against the numbers Modrinth had on 29.12.2026, newest first: the file it picks, or none.
    #[test]
    fn every_known_break_picks_the_right_file_of_the_catalogue() {
        let listed: [(&str, &str, &[&str], Option<&str>); 9] = [
            ("1.20.1", "supermartijn642corelib", &["1.1.30-forge-mc1.20.1", "1.1.26-forge-mc1.20.1", "1.1.25a-forge-mc1.20.1", "1.1.20-forge-mc1.20.1"], Some("1.1.30-forge-mc1.20.1")),
            ("1.20", "moreculling", &["v0.21.0-1.20.x", "v0.20.3-1.20.x", "v0.19.0-1.20.x", "v0.18.1-1.20.x"], Some("v0.19.0-1.20.x")),
            ("26.2", "moreculling", &["1.8.4", "1.8.3", "1.8.2", "1.8.1"], Some("1.8.4")),
            ("26.3", "moreculling", &["1.9.2", "1.9.1", "1.9.0"], Some("1.9.2")),
            ("1.20.1", "chefsdelight", &["1.0.5-forge-1.20.1", "1.0.4-forge-1.20.1"], Some("1.0.5-forge-1.20.1")),
            ("1.20.1", "immediatelyfast", &["1.5.7+1.20.4-forge", "1.2.11+1.20.4-forge", "1.2.10+1.20.4-forge"], Some("1.5.7+1.20.4-forge")),
            ("1.21.11", "mc-armor-hud", &["8.1.1.3", "8.1.1.2", "8.1.0.0"], Some("8.1.0.0")),
            ("1.21.10", "mc-armor-hud", &["8.1.1.3", "8.1.1.2", "8.1.0.0"], Some("8.1.0.0")),
            ("1.21.1", "iris", &["1.8.14-beta.1+1.21.1-neoforge", "1.8.12+1.21.1-neoforge", "1.8.8+1.21.1-neoforge"], Some("1.8.12+1.21.1-neoforge")),
        ];
        for k in &KNOWN_BREAKS {
            let (_, _, numbers, want) = listed.iter().find(|(mc, id, _, _)| *mc == k.mc && *id == k.id).unwrap_or_else(|| panic!("{} for {}: add the numbers of its files", k.id, k.mc));
            let range = CATALOGUE_NUMBERS.iter().find(|(mc, id, _)| *mc == k.mc && *id == k.id).map_or(k.range, |(_, _, r)| r);
            assert_eq!(numbers.iter().find(|n| super::super::super::versions::number_in_range(n, range, k.mc)), want.as_ref(), "{} for {}", k.id, k.mc);
        }
    }

    #[test]
    fn a_file_that_dies_on_its_own_goes_back_to_the_one_that_runs() {
        let hud = |version: &str| [LocalMeta { file_name: "armorhud.jar".into(), mod_id: "mc-armor-hud".into(), title: "Armor HUD".into(), version: version.into(), ..Default::default() }];
        for (mc, version, moved, why) in [
            ("1.21.11", "8.1.1.3", true, "opens JavaFX once a day"),
            ("1.21.10", "8.1.1.2", true, "the same code a day earlier"),
            ("1.21.11", "8.1.0.0", false, "no JavaFX in it"),
            ("26.3", "8.2.1.0", false, "another game, other files"),
            ("1.21.11", "8.1.2.0", false, "newer than any that was seen to die: the author may have put it right"),
        ] {
            let found = known_break_demands(mc, "fabric", None, &hud(version));
            assert_eq!(!found.is_empty(), moved, "{why}");
            // No jar asks for it: what the window offers to switch off is the mod itself, never an empty name.
            for d in found {
                let p = d.problem();
                assert_eq!((p.kind, p.file.as_str(), p.title.as_str()), ("wrong_dep", "armorhud.jar", "Armor HUD"));
            }
        }
    }

    /// Versions as the jars of Modrinth have them on 29.12.2026.
    #[test]
    fn iris_that_forgot_to_name_sodium_gets_the_one_it_runs_with() {
        let build = |mods: &[(&str, &str)]| -> Vec<LocalMeta> {
            mods.iter().map(|(id, version)| LocalMeta { kind: "mod".into(), loader: "neoforge".into(), file_name: format!("{id}.jar"), mod_id: id.to_string(), title: id.to_string(), version: version.to_string(), ..Default::default() }).collect()
        };
        let (new, old) = (("iris", "1.8.14-beta.1+mc1.21.1"), ("iris", "1.8.12-snapshot+mc1.21.1-local"));
        for (mc, mods, back, why) in [
            ("1.21.1", vec![new, ("sodium", "0.6.13+mc1.21.1")], true, "written for Sodium 0.8"),
            ("1.21.1", vec![new, ("sodium", "0.8.15+mc1.21.1")], false, "the pair of its page"),
            ("1.21.1", vec![old, ("sodium", "0.6.13+mc1.21.1")], false, "the pair of last year"),
            ("1.21.1", vec![new], false, "no Sodium: it is put in, Iris stays"),
        ] {
            let found = known_break_demands(mc, "neoforge", None, &build(&mods));
            assert_eq!(!found.is_empty(), back, "{why}");
            for p in found.iter().map(VersionDemand::problem) {
                assert_eq!((p.kind, p.file.as_str(), p.dep.as_str(), p.range.as_str()), ("clash", "iris.jar", "sodium", "<1.8.13"), "Iris is the one to switch off: it does not run without Sodium");
            }
        }
        for (runs, mods, asked, why) in [
            ("neoforge", vec![new], vec!["sodium"], "nothing in the jar asks for it"),
            ("neoforge", vec![new, ("sodium", "0.8.15+mc1.21.1")], vec![], "it is there"),
            ("neoforge", vec![new, ("embeddium", "1.0.15+mc1.21.1")], vec![], "the loader refuses the pair, and Sodium with Embeddium as well"),
            ("neoforge", vec![old], vec![], "this one says it itself: the reader of the jar has it"),
            ("fabric", vec![new], vec![], "another loader, another jar"),
        ] {
            let found: Vec<String> = launch_missing(&build(&mods), &[runs.to_string()], runs, None).into_iter().map(|(id, _)| id).collect();
            assert_eq!(found, asked, "{why}");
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
            ("1.20", "0.4.10", "1.20.4-0.21.0", true, "aims at a Sodium 1.20 never got"),
            ("1.20", "0.4.10", "1.20.4-0.20.3", true, "the first files that do"),
            ("1.20", "0.4.10", "1.20.1-0.19.0", false, "does not look into Sodium"),
            ("1.20.1", "0.5.13", "1.20.1-0.24.6", false, "1.20.1 has its own files"),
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
