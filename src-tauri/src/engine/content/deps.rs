// Mod dependency check: builds a "what else to install" plan and finds version conflicts. Gets data from Modrinth (api.modrinth.com), project and version ids are sent. Files are installed only by install_dep_items, which a UI button calls.
use crate::engine::*;
use serde_json::Value;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use futures::StreamExt;
use tauri::AppHandle;

mod clashes;
mod launch_fix;
mod ranges;
pub(crate) use launch_fix::{retry_soon, DepStep};
pub(crate) use ranges::plain_fabric_range;
use launch_fix::*;

/// Dotted-numeric precedence, ignoring `+build.metadata` — enough to tell
/// `0.155.2+26.1.2` is newer than `0.144.3+26.1` the way Fabric mod authors mean
/// it, without pulling in a full semver crate for four comparison operators.
pub(crate) fn cmp_version(a: &str, b: &str) -> Ordering {
    let (core_a, pre_a) = pre_release_split(a);
    let (core_b, pre_b) = pre_release_split(b);
    cmp_numeric(core_a, core_b).then_with(|| match (pre_a, pre_b) {
        (None, None) => Ordering::Equal,
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (Some(x), Some(y)) => cmp_pre_release(x, y),
    })
}

/// The part before a dash is compared whole before the part after it, the way Maven does it for
/// Forge and NeoForge: `1.21.1-3.9.6` meets `>=1.21-2.29.0`. Read as one row of numbers, the last
/// 1 of the game version met the 2 of the library's, and Moonlight, Patchouli and Caelus were
/// refused in builds they run in (about 950 players a week, 26.12.2026).
fn cmp_numeric(a: &str, b: &str) -> Ordering {
    let plain = |s: &'_ str| s.split('+').next().unwrap_or_default().to_string();
    let (a, b) = (plain(a), plain(b));
    let (mut xs, mut ys) = (a.split('-'), b.split('-'));
    loop {
        let step = match (xs.next(), ys.next()) {
            (None, None) => return Ordering::Equal,
            (x, y) => cmp_dotted(x.unwrap_or_default(), y.unwrap_or_default()),
        };
        if step != Ordering::Equal {
            return step;
        }
    }
}

fn cmp_dotted(a: &str, b: &str) -> Ordering {
    let parts = |s: &str| -> Vec<i64> {
        s.split('.')
            .map(|p| p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>())
            .map(|p| p.parse::<i64>().unwrap_or(0))
            .collect()
    };
    let (pa, pb) = (parts(a), parts(b));
    for i in 0..pa.len().max(pb.len()) {
        match pa.get(i).copied().unwrap_or(0).cmp(&pb.get(i).copied().unwrap_or(0)) {
            Ordering::Equal => continue,
            o => return o,
        }
    }
    Ordering::Equal
}

/// Whether a jar's version says anything. `0.0.0+forge` and `0.0NONE` are what a jar shows when its
/// author left the number out of the manifest: the mod is there, its version is not known, and a
/// requirement can not be judged by it.
pub(crate) fn version_known(version: &str) -> bool {
    version.starts_with(|c: char| c.is_ascii_digit()) && cmp_numeric(version, "0") != Ordering::Equal
}

const PRE_RELEASE_WORDS: [&str; 5] = ["alpha", "beta", "rc", "pre", "snapshot"];

/// Whether the part of a version after its first `-` marks a pre-release.
/// Loaders rank `0.9.3-beta.5` below `0.9.3`, and an addon pinned to
/// `=0.9.3-beta.5` takes no other beta. A tail that names a flavour
/// (`3.4.0-fabric`, `1.21-4.5`) is not one and keeps its numeric reading.
pub(crate) fn is_pre_release(tail: &str) -> bool {
    let low = tail.to_ascii_lowercase();
    PRE_RELEASE_WORDS.iter().any(|w| low.starts_with(*w))
}

fn pre_release_split(version: &str) -> (&str, Option<&str>) {
    let plain = version.split('+').next().unwrap_or(version);
    match plain.split_once('-') {
        Some((core, tail)) if is_pre_release(tail) => (core, Some(tail)),
        _ => (plain, None),
    }
}

/// Dot-separated identifiers the semver way: numbers by value and below words,
/// words by spelling, and the shorter list first when one is a prefix.
fn cmp_pre_release(a: &str, b: &str) -> Ordering {
    let (mut xs, mut ys) = (a.split('.'), b.split('.'));
    loop {
        let step = match (xs.next(), ys.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(x), Some(y)) => match (x.parse::<u64>(), y.parse::<u64>()) {
                (Ok(m), Ok(n)) => m.cmp(&n),
                (Ok(_), Err(_)) => Ordering::Less,
                (Err(_), Ok(_)) => Ordering::Greater,
                (Err(_), Err(_)) => x.to_ascii_lowercase().cmp(&y.to_ascii_lowercase()),
            },
        };
        if step != Ordering::Equal {
            return step;
        }
    }
}

/// A minimal reading of Fabric's version predicate syntax: `>=`, `<=`, `>`, `<`,
/// `=` (or a bare version, which means `=`), ANDed by whitespace, and `*` for
/// "any version". `breaks: {"fabric-api": "<0.144.3+26.1"}` is how a mod says
/// "needs a newer Fabric API", not "never install with Fabric API" — treating
/// every breaks entry as unconditional flags that pairing as a hard conflict
/// even when the version about to land clears the guard.
/// Alternatives stand on either side of `||`; `~`, `^` and wildcards of a Fabric manifest come here already
/// spelled out (`plain_fabric_range`). Anything this cannot parse is left unresolved and
/// counted as a match, so an incompatibility the launcher cannot verify still
/// gets flagged instead of silently disappearing.
pub(crate) fn version_satisfies(version: &str, range: &str) -> bool {
    let range = range.trim();
    if range.is_empty() || range == "*" {
        return true;
    }
    if range.starts_with(['[', '(']) {
        return maven_ranges(range).into_iter().any(|r| version_satisfies(version, &maven_range(r)));
    }
    ranges::alternatives(range).any(|alt| alt.split_whitespace().all(|clause| clause_satisfies(version, clause)))
}

/// Forge and NeoForge write ranges the Maven way, `(,1.13.3]` or `[1.0,2.0),[3.0,)`; a comma
/// separates both the bounds and the alternatives, so the split is after a closing bracket.
pub(super) fn maven_ranges(spec: &str) -> Vec<&str> {
    let mut out = vec![];
    let mut start = 0;
    for (i, c) in spec.char_indices() {
        if matches!(c, ']' | ')') {
            out.push(spec[start..=i].trim().trim_start_matches(',').trim());
            start = i + 1;
        }
    }
    out.retain(|r| !r.is_empty());
    out
}

fn clause_satisfies(version: &str, clause: &str) -> bool {
    let (op, rhs) = if let Some(r) = clause.strip_prefix(">=") {
        (">=", r)
    } else if let Some(r) = clause.strip_prefix("<=") {
        ("<=", r)
    } else if let Some(r) = clause.strip_prefix('>') {
        (">", r)
    } else if let Some(r) = clause.strip_prefix('<') {
        ("<", r)
    } else if let Some(r) = clause.strip_prefix('=') {
        ("=", r)
    } else if clause.chars().next().is_some_and(|c| c.is_ascii_digit()) {
        ("=", clause)
    } else {
        return true;
    };
    if let Some(met) = ranges::lowest_pre_release(version, op, rhs) {
        return met;
    }
    match op {
        ">=" => cmp_version(version, rhs) != Ordering::Less,
        "<=" => cmp_version(version, rhs) != Ordering::Greater,
        ">" => cmp_version(version, rhs) == Ordering::Greater,
        "<" => cmp_version(version, rhs) == Ordering::Less,
        _ => cmp_version(version, rhs) == Ordering::Equal,
    }
}

/// A pack of 300 mods would otherwise walk the whole catalog graph on every
/// install; the resolver stops early and says so instead of hanging.
const MAX_NODES: usize = 80;
/// Сколько загрузок разом: быстрее в разы, а Modrinth и CDN не душим.
const PARALLEL: usize = 6;

/// One project the resolver decided about: what would be installed, from where,
/// and why it came up. `problem` is non-empty when nothing fits the build.
#[derive(Clone, Default, serde::Serialize)]
pub struct DepNode {
    pub source: String,
    pub project_id: String,
    pub version_id: String,
    pub title: String,
    pub icon: String,
    pub version_number: String,
    pub file_name: String,
    pub size: u64,
    pub relation: String,
    pub required_by: String,
    pub problem: String,
}

#[derive(Clone, Default, serde::Serialize)]
pub struct DepConflict {
    pub title: String,
    pub file_name: String,
    pub with: String,
    pub reason: String,
}

/// The answer to "what happens if I install this": everything that would be
/// pulled in, everything optional, and everything already in the build that
/// would fight it. Nothing here touches disk.
#[derive(Default, serde::Serialize)]
pub struct DepPlan {
    pub title: String,
    pub version_number: String,
    /// Non-empty when the project itself has nothing for this build; the caller
    /// falls back to the existing "install anyway?" confirmation.
    pub mismatch: String,
    pub required: Vec<DepNode>,
    pub optional: Vec<DepNode>,
    pub missing: Vec<DepNode>,
    pub conflicts: Vec<DepConflict>,
    pub truncated: bool,
}

#[derive(Clone, Default, serde::Deserialize)]
pub struct PlanItem {
    pub source: String,
    pub project_id: String,
    #[serde(default)] pub version_id: String,
}

#[derive(Default, serde::Serialize)]
pub struct DepReport {
    pub installed: Vec<String>,
    pub failed: Vec<String>,
}

#[derive(Clone, Default, serde::Serialize)]
pub struct AuditIssue {
    /// missing | conflict | version | loader
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub file_name: String,
    /// Present when the launcher knows what to install to close the issue.
    pub fix: Option<DepNode>,
    /// Modrinth project a missing dependency is looked up by when the audit
    /// could not resolve a fix, so one click can try again.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub dep: String,
    /// What a missing dependency installs as: mod, resourcepack, shader or datapack.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub dep_kind: String,
}

#[derive(Default, serde::Serialize)]
pub struct DepAudit {
    pub checked: u32,
    pub issues: Vec<AuditIssue>,
}

#[derive(Clone)]
pub(crate) struct RawDep {
    pub source: String,
    pub project_id: String,
    pub version_id: String,
    pub relation: String,
}

#[derive(Clone)]
pub(crate) struct Ctx {
    pub profile: String,
    pub kind: String,
    pub game_version: String,
    pub loader_id: String,
    pub loaders: Vec<String>,
    /// Loaders this build runs only through a bridge mod (Fabric under Sinytra
    /// Connector). Kept apart from `loaders` so a build of the profile's own
    /// loader always wins when a project ships both.
    pub bridge: Vec<String>,
}

pub(crate) fn ctx_of(profile: &str, kind: &str) -> Ctx {
    let prof = load_profiles().into_iter().find(|p| p.name == profile);
    let loader_id = prof.as_ref().map(|p| p.loader_id()).unwrap_or_else(|| "vanilla".into());
    Ctx {
        profile: profile.to_string(),
        kind: kind.to_string(),
        game_version: prof.map(|p| p.version).unwrap_or_default(),
        loaders: modrinth_loaders(&loader_id, kind),
        bridge: bridge_loaders(profile, &loader_id, kind),
        loader_id,
    }
}

impl Ctx {
    /// The same build as content of another kind sees it: a resource pack or a
    /// shader fits by the game version alone, the mod loader is not its filter.
    pub(crate) fn for_kind(&self, kind: &str) -> Ctx {
        if kind == self.kind {
            return self.clone();
        }
        Ctx {
            profile: self.profile.clone(),
            kind: kind.to_string(),
            game_version: self.game_version.clone(),
            loader_id: self.loader_id.clone(),
            loaders: modrinth_loaders(&self.loader_id, kind),
            bridge: bridge_loaders(&self.profile, &self.loader_id, kind),
        }
    }
}

/// Fabric mods run on Forge and NeoForge when Sinytra Connector is in the build.
/// The mix is what the bridge exists for, so the launcher must offer Fabric
/// files, keep them updated and stop calling them foreign.
pub(crate) fn bridge_loaders(profile: &str, loader_id: &str, kind: &str) -> Vec<String> {
    if kind != "mod" || !matches!(loader_id, "forge" | "neoforge") {
        return vec![];
    }
    if fabric_bridge_installed(profile) { vec!["fabric".into()] } else { vec![] }
}

/// Modrinth ids of Fabric API and its Forge/NeoForge implementation.
const FABRIC_API: &str = "P7dR8mSH";
const FORGIFIED_FABRIC_API: &str = "Aqlf1Shp";

/// A Fabric mod bridged onto Forge asks for Fabric API, and the Fabric build of
/// it does not load there at all — Connector's own port does. Installing the
/// dependency as written would leave a build that cannot start.
pub(crate) fn bridged_project<'a>(ctx: &Ctx, project_id: &'a str) -> &'a str {
    if ctx.bridge.is_empty() {
        return project_id;
    }
    match project_id {
        FABRIC_API | "fabric-api" => FORGIFIED_FABRIC_API,
        other => other,
    }
}

/// Fabric API in either of its two Modrinth guises: the stock project and the
/// Forge/NeoForge port Connector installs in its place.
pub(crate) fn is_fabric_api_family(project_id: &str) -> bool {
    matches!(project_id, FABRIC_API | FORGIFIED_FABRIC_API | "fabric-api")
}

/// A build installed from the catalogue, rather than assembled by the player.
/// Its mod set is one tested whole shipped by us, so a jar it carries is not a
/// free choice the launcher may second-guess against Modrinth "latest".
fn is_catalog_pack(profile: &str) -> bool {
    catalog_pack_settings(&profile_settings(profile))
}

pub(crate) fn catalog_pack_settings(settings: &Value) -> bool {
    settings["catalogPackSlug"].as_str().is_some_and(|s| !s.is_empty())
}

/// Whether this build's Fabric API is load-bearing and must stay exactly as it
/// was installed. It is on a catalogue pack (Celestia 3.0 ships Fabric API 0.92.7
/// under Kilt, and the stock 0.92.12 installs cleanly by loader tag, then its
/// tag mixins collide with Kilt and the world never loads), and on a bridged
/// build, where Connector's own port is the only Fabric API that loads at all.
/// In both cases the launcher did not pick the version freely, so "newer on
/// Modrinth" is not a reason to swap the jar out from under the pack.
pub(crate) fn fabric_api_pinned(profile: &str, bridge: &[String], project_id: &str) -> bool {
    is_fabric_api_family(project_id) && (!bridge.is_empty() || is_catalog_pack(profile))
}

/// Modrinth spells the relation out; anything else (embedded libraries, tools)
/// is already inside the jar and must not become an install of its own.
pub(crate) fn mr_relation(t: &str) -> &'static str {
    match t {
        "required" => "required",
        "optional" => "optional",
        "incompatible" => "incompatible",
        _ => "skip",
    }
}

/// CurseForge relationType: 1 embedded, 2 optional, 3 required, 4 tool,
/// 5 incompatible, 6 include.
pub(crate) fn cf_relation(t: u64) -> &'static str {
    match t {
        3 => "required",
        2 => "optional",
        5 => "incompatible",
        _ => "skip",
    }
}

pub(crate) fn mr_deps(version: &Value) -> Vec<RawDep> {
    let mut out = vec![];
    for d in version["dependencies"].as_array().into_iter().flatten() {
        let relation = mr_relation(d["dependency_type"].as_str().unwrap_or(""));
        if relation == "skip" {
            continue;
        }
        let pid = d["project_id"].as_str().unwrap_or("").to_string();
        if pid.is_empty() {
            continue;
        }
        out.push(RawDep {
            source: "modrinth".into(),
            project_id: pid,
            version_id: d["version_id"].as_str().unwrap_or("").to_string(),
            relation: relation.into(),
        });
    }
    out
}

pub(crate) fn cf_deps(file: &Value) -> Vec<RawDep> {
    let mut out = vec![];
    for d in file["dependencies"].as_array().into_iter().flatten() {
        let relation = cf_relation(d["relationType"].as_u64().unwrap_or(0));
        if relation == "skip" {
            continue;
        }
        let Some(id) = d["modId"].as_u64() else { continue };
        out.push(RawDep {
            source: "curseforge".into(),
            project_id: format!("cf:{}", id),
            version_id: String::new(),
            relation: relation.into(),
        });
    }
    out
}

fn cf_mod_id(project_id: &str) -> Option<u32> {
    project_id.strip_prefix("cf:").and_then(|s| s.parse().ok())
}

/// What a dependency installs as. A dependency names a project and not its
/// type: Punchy! Moves requires Fluid & Foolish, a resource pack without a
/// Fabric file, and resolving it as a mod found nothing and reported a missing
/// mod. None for a project no build takes in as a dependency.
pub(crate) async fn dep_kind(source: &str, project_id: &str) -> Option<&'static str> {
    let cf_id = cf_mod_id(project_id).or_else(|| if source == "curseforge" { project_id.parse().ok() } else { None });
    let catalogue = match cf_id {
        Some(id) => cf_get(&format!("v1/mods/{}", id), &[]).await.ok().and_then(|j| j["data"]["classId"].as_u64()).map(cf_class_kind),
        None if is_modrinth_project(project_id) => fetch_project_card(project_id).await.ok().map(|c| c.kind),
        None => None,
    };
    dep_install_kind(catalogue)
}

/// The catalogue's kind of a dependency -> the kind it is installed as. A
/// project the catalogue did not describe is taken for a mod, as nearly every
/// dependency is one; a modpack or a world is a build of its own and never
/// goes into another one.
pub(crate) fn dep_install_kind(catalogue: Option<&'static str>) -> Option<&'static str> {
    match catalogue.unwrap_or("mod") {
        kind @ ("mod" | "resourcepack" | "shader" | "datapack") => Some(kind),
        _ => None,
    }
}

/// Titles are the only bridge between the two catalogs: the same mod carries
/// different ids on Modrinth and CurseForge, so "Sodium" installed from one must
/// not be offered again by the other.
fn norm_title(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase()
}

#[derive(Default)]
pub(crate) struct Installed {
    ids: HashSet<String>,
    titles: HashSet<String>,
    pub mod_ids: HashSet<String>,
    /// Resource packs, shaders and data packs, by kind.
    packs: HashMap<String, Installed>,
}

impl Installed {
    pub(crate) fn has(&self, project_id: &str, title: &str) -> bool {
        if !project_id.is_empty() && self.ids.contains(project_id) {
            return true;
        }
        if !project_id.is_empty() && self.mod_ids.contains(project_id) {
            return true;
        }
        let t = norm_title(title);
        !t.is_empty() && (self.titles.contains(&t) || self.mod_ids.iter().any(|id| norm_title(id) == t))
    }

    /// `has` among content of one kind: a dependency on a resource pack is met
    /// only by a resource pack, never by a mod of the same name.
    pub(crate) fn has_as(&self, kind: &str, project_id: &str, title: &str) -> bool {
        if kind == "mod" {
            return self.has(project_id, title);
        }
        self.packs.get(kind).is_some_and(|p| p.has(project_id, title))
    }

    fn of_kind(&mut self, kind: &str) -> &mut Installed {
        if kind == "mod" { self } else { self.packs.entry(kind.to_string()).or_default() }
    }

    fn note(&mut self, kind: &str, project_id: &str, title: &str) {
        let idx = self.of_kind(kind);
        idx.ids.insert(project_id.to_string());
        idx.titles.insert(norm_title(title));
    }
}

/// Mod ids that are not the catalog slug of the project publishing them. A jar
/// declares `depends: {"fabric": "*"}`, and asking Modrinth for a project called
/// "fabric" gets a 404 — so the launcher listed "нужен мод «fabric»" and had
/// nothing to offer, on the single most common missing dependency there is.
const ID_TO_SLUG: [(&str, &str); 46] = [
    ("yet_another_config_lib_v3", "yacl"),
    ("cloth_config", "cloth-config"),
    ("sophisticatedcore", "sophisticated-core"),
    ("fabric", "fabric-api"),
    ("architectury", "architectury-api"),
    ("forgeconfigapiport", "forge-config-api-port"),
    ("geckolib3", "geckolib"),
    ("balm-fabric", "balm"),
    ("puzzleslib", "puzzles-lib"),
    ("yungsapi", "yungs-api"),
    ("creative_core", "creativecore"),
    ("roughlyenoughitems", "rei"),
    ("kotlinforforge", "kotlin-for-forge"),
    ("ritchiesprojectilelib", "rpl"),
    // Each read out of the published jar on 24.12.2026: the ids players asked for and got nothing.
    ("cloth-config2", "cloth-config"),
    ("farmersdelight", "farmers-delight"),
    ("irons_spellbooks", "irons-spells-n-spellbooks"),
    ("supermartijn642corelib", "supermartijn642s-core-lib"),
    ("supermartijn642configlib", "supermartijn642s-config-lib"),
    ("createbigcannons", "create-big-cannons"),
    ("entity_texture_features", "entitytexturefeatures"),
    ("codechickenlib", "codechicken-lib"),
    ("cofh_core", "cofh-core"),
    ("voicechat", "simple-voice-chat"),
    ("voicechat_api", "simple-voice-chat"),
    ("superbwarfare", "superb-warfare"),
    ("tacz", "timeless-and-classics-zero"),
    ("cataclysm", "l_enders-cataclysm"),
    ("taczmeshloader", "tacz-mesh-loader"),
    ("owo", "owo-lib"),
    ("gamestages", "game-stages"),
    ("resourcefullib", "resourceful-lib"),
    ("resourcefulconfig", "resourceful-config"),
    ("xaeroworldmap", "xaeros-world-map"),
    ("xaerominimap", "xaeros-minimap"),
    ("mousetweaks", "mouse-tweaks"),
    ("cristellib", "cristel-lib"),
    ("valkyrienskies", "valkyrien-skies"),
    ("epicfight", "epic-fight"),
    ("sodiumdynamiclights", "sodium-dynamic-lights"),
    ("cyclopscore", "cyclops-core"),
    ("prettypipes", "pretty-pipes"),
    ("octolib", "shatterbyte-lib"),
    ("ohthetreesyoullgrow", "oh-the-trees-youll-grow"),
    ("kleiders_custom_renderer", "kleiders-custom-renderer-api"),
    ("lostcities", "the-lost-cities"),
];

/// The catalog slug for a mod id read out of a jar. Ids the table does not know
/// are their own slug far more often than not, so they pass through unchanged.
pub(crate) async fn dependency_item(ctx: &Ctx, id: &str, range: &str) -> Result<PlanItem, String> {
    let (pick, _) = pick_launch_dep(ctx, id, range).await.0?;
    Ok(PlanItem { source: pick.node.source, project_id: pick.node.project_id, version_id: pick.node.version_id })
}

pub(crate) fn catalog_slug(mod_id: &str) -> &str {
    if fabric_api_module(mod_id) {
        return "fabric-api";
    }
    ID_TO_SLUG
        .iter()
        .find(|(id, _)| id.eq_ignore_ascii_case(mod_id))
        .map(|(_, slug)| *slug)
        .unwrap_or(mod_id)
}

/// A part of Fabric API asked for by its own name (`fabric-resource-loader-v0`, `fabric-api-base`).
/// No such project exists: the whole API is what is missing. Permissions API only sounds like one.
pub(crate) fn fabric_api_module(id: &str) -> bool {
    let low = id.to_ascii_lowercase().replace('_', "-");
    let versioned = low.rsplit_once("-v").is_some_and(|(_, n)| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    low == "fabric-api-base" || low.starts_with("fabric-") && versioned && low != "fabric-permissions-api-v0"
}

const DEP_PACK_KINDS: [&str; 3] = ["resourcepack", "shader", "datapack"];

/// Everything the build has, switched off or not. An entry of a mod whose file is gone (deleted in the
/// folder by hand, taken by an antivirus) is not in the build: it must not stand for the file.
pub(crate) fn installed_index(profile: &str) -> Installed {
    index_of(load_content_manifest(profile), load_local_meta(profile), &mod_files(profile, true))
}

/// The index of a build whose mods folder holds `mods`.
fn index_of(manifest: Vec<ContentEntry>, locals: Vec<LocalMeta>, mods: &HashSet<String>) -> Installed {
    let mut idx = Installed::default();
    for e in manifest {
        if e.kind != "mod" && !DEP_PACK_KINDS.contains(&e.kind.as_str()) || e.kind == "mod" && !mods.contains(&e.file_name) {
            continue;
        }
        let into = idx.of_kind(&e.kind);
        if !e.project_id.is_empty() {
            into.ids.insert(e.project_id);
        }
        let t = norm_title(&e.title);
        if !t.is_empty() {
            into.titles.insert(t);
        }
    }
    for m in locals {
        if m.kind != "mod" && !DEP_PACK_KINDS.contains(&m.kind.as_str()) || m.kind == "mod" && !mods.contains(&m.file_name) {
            continue;
        }
        let into = idx.of_kind(&m.kind);
        let t = norm_title(&m.title);
        if !t.is_empty() {
            into.titles.insert(t);
        }
        if !m.mod_id.is_empty() {
            into.mod_ids.insert(m.mod_id);
        }
        for p in m.provides {
            into.mod_ids.insert(p);
        }
    }
    idx
}

struct Pick {
    node: DepNode,
    deps: Vec<RawDep>,
    raw: Value,
    /// The kind the file was picked for, and so the folder it goes into.
    kind: String,
}

fn mr_node(project_id: &str, meta: &MetaTriple, version: &Value) -> DepNode {
    let file = version["files"]
        .as_array()
        .and_then(|fs| fs.iter().find(|f| f["primary"] == true).or_else(|| fs.first()))
        .cloned()
        .unwrap_or_default();
    DepNode {
        source: "modrinth".into(),
        project_id: if meta.0.is_empty() { project_id.to_string() } else { meta.0.clone() },
        version_id: version["id"].as_str().unwrap_or("").to_string(),
        title: if meta.1.is_empty() { project_id.to_string() } else { meta.1.clone() },
        icon: meta.2.clone(),
        version_number: version["version_number"].as_str().unwrap_or("").to_string(),
        file_name: file["filename"].as_str().unwrap_or("").to_string(),
        size: file["size"].as_u64().unwrap_or(0),
        ..Default::default()
    }
}

async fn pick_modrinth(ctx: &Ctx, project_id: &str, version_id: &str) -> Result<Pick, String> {
    let pinned = if version_id.is_empty() {
        None
    } else {
        get_json(&format!("https://api.modrinth.com/v2/version/{}", version_id))
            .await
            .ok()
            .filter(|v| fits_build(v, &ctx.game_version, &ctx.loaders, &ctx.bridge))
    };
    // A pin to a bridged file (a Fabric mod under Sinytra Connector asks for Moonlight's Fabric
    // build) is kept only when the project has nothing for the build's own loader: pick_version
    // asks the own loader first, then the bridge (SpikedbouseR, 07.12.2026).
    let pinned = match pinned {
        Some(v) if !ctx.bridge.is_empty() && !version_fits(&v, &ctx.game_version, &ctx.loaders) => {
            best_version_bridged(project_id, &ctx.game_version, &ctx.loaders, &ctx.bridge).await.ok().or(Some(v))
        }
        other => other,
    };
    let version = match pinned {
        Some(v) => v,
        None => best_version_bridged(project_id, &ctx.game_version, &ctx.loaders, &ctx.bridge).await?,
    };
    let meta = fetch_project_meta(project_id).await;
    Ok(Pick { node: mr_node(project_id, &meta, &version), deps: mr_deps(&version), raw: version, kind: ctx.kind.clone() })
}

async fn pick_curseforge(ctx: &Ctx, mod_id: u32, file_id: Option<u64>) -> Result<Pick, String> {
    // A dependency may pin a file built for another loader; the pin is a hint,
    // the build is the requirement.
    let pinned = match file_id {
        Some(fid) => cf_get(&format!("v1/mods/{}/files/{}", mod_id, fid), &[]).await.ok()
            .map(|j| j["data"].clone())
            .filter(|f| cf_file_fits(f, &ctx.game_version, &ctx.loaders, &ctx.bridge)),
        None => None,
    };
    let file = match pinned {
        Some(f) => f,
        None => {
            let lt = if ctx.kind == "mod" { cf_loader_type(&ctx.loader_id) } else { 0 };
            cf_files_for(mod_id, &ctx.game_version, lt)
                .await?
                .into_iter()
                .next()
                .ok_or_else(|| {
                    format!("нет файла под {} на CurseForge", if ctx.game_version.is_empty() { "эту сборку" } else { &ctx.game_version })
                })?
        }
    };
    let (title, icon) = match cf_get(&format!("v1/mods/{}", mod_id), &[]).await {
        Ok(j) => (
            j["data"]["name"].as_str().unwrap_or("").to_string(),
            j["data"]["logo"]["thumbnailUrl"].as_str().unwrap_or("").to_string(),
        ),
        Err(_) => (String::new(), String::new()),
    };
    let node = DepNode {
        source: "curseforge".into(),
        project_id: format!("cf:{}", mod_id),
        version_id: file["id"].as_u64().unwrap_or(0).to_string(),
        title: if title.is_empty() { format!("CurseForge #{}", mod_id) } else { title },
        icon,
        version_number: file["displayName"].as_str().unwrap_or("").to_string(),
        file_name: file["fileName"].as_str().unwrap_or("").to_string(),
        size: file["fileLength"].as_u64().unwrap_or(0),
        ..Default::default()
    };
    Ok(Pick { node, deps: cf_deps(&file), raw: file, kind: ctx.kind.clone() })
}

async fn pick_any(ctx: &Ctx, source: &str, project_id: &str, version_id: &str) -> Result<Pick, String> {
    let swapped = bridged_project(ctx, project_id);
    // The pinned version belongs to the project that was asked for; once the
    // project itself is swapped, the pin points at a file of another mod.
    let (project_id, version_id) =
        if swapped == project_id { (project_id, version_id) } else { (swapped, "") };
    match cf_mod_id(project_id) {
        Some(id) => pick_curseforge(ctx, id, version_id.parse().ok()).await,
        None if source == "curseforge" => match project_id.parse::<u32>() {
            Ok(id) => pick_curseforge(ctx, id, version_id.parse().ok()).await,
            Err(_) => Err("непонятный проект CurseForge".into()),
        },
        None => pick_modrinth(ctx, project_id, version_id).await,
    }
}

async fn install_pick(ctx: &Ctx, p: &Pick) -> Result<String, String> {
    match cf_mod_id(&p.node.project_id) {
        Some(id) => cf_install_file(&ctx.profile, &p.kind, id, &p.raw).await,
        None => install_project_version(&ctx.profile, &p.kind, &p.node.project_id, &p.raw).await,
    }
}

/// A dependency picked as what it is, see `dep_kind`. None for a project no
/// build takes in as a dependency.
async fn pick_as_own(ctx: &Ctx, source: &str, project_id: &str, version_id: &str) -> Option<(&'static str, Result<Pick, String>)> {
    let kind = dep_kind(source, project_id).await?;
    let picked = pick_any(&ctx.for_kind(kind), source, project_id, version_id).await;
    Some((kind, picked))
}

/// Walks the graph without touching disk. `seen` starts from what the build
/// already has, so a dependency chain that is satisfied costs nothing.
pub async fn dep_plan(
    profile: String,
    kind: String,
    source: String,
    project: String,
    version_id: Option<String>,
) -> Result<DepPlan, String> {
    let ctx = ctx_of(&profile, &kind);
    let vid = version_id.unwrap_or_default();
    let root = match pick_any(&ctx, &source, &project, &vid).await {
        Ok(p) => p,
        Err(_) => {
            return Ok(DepPlan { title: project.clone(), mismatch: mismatch_text(&source, &project).await, ..Default::default() })
        }
    };
    let installed = installed_index(&profile);
    let mut plan = DepPlan {
        title: root.node.title.clone(),
        version_number: root.node.version_number.clone(),
        ..Default::default()
    };
    let mut seen: HashSet<String> = HashSet::new();
    seen.insert(root.node.project_id.clone());
    let mut queue: Vec<(RawDep, String)> = root.deps.iter().cloned().map(|d| (d, root.node.title.clone())).collect();
    while let Some((dep, parent)) = queue.pop() {
        if plan.required.len() + plan.optional.len() + plan.missing.len() >= MAX_NODES {
            plan.truncated = true;
            break;
        }
        if !seen.insert(dep.project_id.clone()) {
            continue;
        }
        if dep.relation == "incompatible" {
            if let Some(c) = conflict_if_present(&installed, &ctx, &dep, &plan.title).await {
                plan.conflicts.push(c);
            }
            continue;
        }
        let Some((as_kind, picked)) = pick_as_own(&ctx, &dep.source, &dep.project_id, &dep.version_id).await else { continue };
        match picked {
            Ok(p) => {
                if installed.has_as(as_kind, &p.node.project_id, &p.node.title) {
                    continue;
                }
                let mut node = p.node.clone();
                node.relation = dep.relation.clone();
                node.required_by = parent.clone();
                if dep.relation == "required" {
                    for d in p.deps {
                        queue.push((d, node.title.clone()));
                    }
                    plan.required.push(node);
                } else {
                    plan.optional.push(node);
                }
            }
            Err(e) => {
                if dep.relation != "required" {
                    continue;
                }
                let title = fetch_project_meta(&dep.project_id).await.1;
                if installed.has_as(as_kind, &dep.project_id, &title) {
                    continue;
                }
                plan.missing.push(DepNode {
                    source: dep.source.clone(),
                    project_id: dep.project_id.clone(),
                    title: if title.is_empty() { dep.project_id.clone() } else { title },
                    relation: "required".into(),
                    required_by: parent.clone(),
                    problem: e,
                    ..Default::default()
                });
            }
        }
    }
    plan.conflicts.extend(local_conflicts(&profile, &root.node));
    Ok(plan)
}

/// Which game versions the project does ship, so the caller can explain the
/// refusal instead of showing an empty plan.
async fn mismatch_text(source: &str, project: &str) -> String {
    let have = match cf_mod_id(project).or_else(|| if source == "curseforge" { project.parse().ok() } else { None }) {
        Some(id) => cf_files_for(id, "", 0).await.map(|f| cf_short_mc_versions(&f)).unwrap_or_default(),
        None => project_versions(project).await.map(|v| known_game_versions(&v)).unwrap_or_default(),
    };
    if have.is_empty() { "другие версии".into() } else { have }
}

async fn conflict_if_present(installed: &Installed, ctx: &Ctx, dep: &RawDep, with: &str) -> Option<DepConflict> {
    let title = match cf_mod_id(&dep.project_id) {
        Some(id) => cf_get(&format!("v1/mods/{}", id), &[]).await.ok()
            .and_then(|j| j["data"]["name"].as_str().map(String::from))
            .unwrap_or_else(|| dep.project_id.clone()),
        None => fetch_project_meta(&dep.project_id).await.1,
    };
    if !installed.has(&dep.project_id, &title) {
        return None;
    }
    let file = load_content_manifest(&ctx.profile)
        .into_iter()
        .find(|e| e.project_id == dep.project_id || norm_title(&e.title) == norm_title(&title))
        .map(|e| e.file_name)
        .unwrap_or_default();
    Some(DepConflict {
        title,
        file_name: file,
        with: with.to_string(),
        reason: "автор мода отметил их как несовместимые".into(),
    })
}

/// The other direction: a mod already in the build declaring that it breaks with
/// what is about to be installed. Read from the jars, so it works offline.
fn local_conflicts(profile: &str, incoming: &DepNode) -> Vec<DepConflict> {
    let wanted = [norm_title(&incoming.title), norm_title(&incoming.project_id)];
    local_meta_map(profile, "mod")
        .into_values()
        .filter(|m| {
            m.breaks
                .iter()
                .any(|b| wanted.contains(&norm_title(&b.id)) && version_satisfies(&incoming.version_number, &b.range))
        })
        .map(|m| DepConflict {
            title: m.title.clone(),
            file_name: m.file_name.clone(),
            with: incoming.title.clone(),
            reason: "мод в сборке объявляет несовместимость".into(),
        })
        .collect()
}

/// What in the jars themselves would stop the loader before the window opens:
/// `missing` — mod ids the incoming jar requires and no file of the build answers
/// for, `clashes` — `breaks` rules either side declares against the other.
#[derive(Default, Debug, PartialEq)]
pub(crate) struct JarBlockers {
    pub missing: Vec<String>,
    pub clashes: Vec<String>,
}

impl JarBlockers {
    pub(crate) fn is_clear(&self) -> bool {
        self.missing.is_empty() && self.clashes.is_empty()
    }

    pub(crate) fn describe(&self) -> Vec<String> {
        self.missing
            .iter()
            .map(|id| format!("нужен мод «{}», его нет", id))
            .chain(self.clashes.iter().cloned())
            .collect()
    }
}

fn answers_for(m: &LocalMeta, id: &str) -> bool {
    m.mod_id == id || m.provides.iter().any(|p| p == id)
}

pub(crate) fn jar_blockers(
    incoming: &LocalMeta,
    others: &[LocalMeta],
    runs: &[String],
    loader_id: &str,
    loader_version: Option<&str>,
) -> JarBlockers {
    let mut out = JarBlockers::default();
    let Some((requires, breaks)) = relations_on(incoming, runs) else {
        let declared: &[String] = if incoming.loaders.is_empty() { std::slice::from_ref(&incoming.loader) } else { &incoming.loaders };
        out.clashes.push(wrong_loader_text(declared, loader_id));
        return out;
    };
    for id in requires {
        if !others.iter().any(|o| answers_for(o, id)) && !loader_provides(loader_id, loader_version, id) && !out.missing.contains(id) {
            out.missing.push(id.clone());
        }
    }
    for b in breaks {
        if let Some(o) = others.iter().find(|o| answers_for(o, &b.id) && version_satisfies(&o.version, &b.range)) {
            out.clashes.push(format!("несовместим с «{}» {}", o.title, o.version));
        }
    }
    let ours = |id: &str| answers_for(incoming, id);
    for o in others {
        let Some((_, their_breaks)) = relations_on(o, runs) else { continue };
        if their_breaks.iter().any(|b| ours(&b.id) && version_satisfies(&incoming.version, &b.range)) {
            out.clashes.push(format!("«{}» объявляет несовместимость с ним", o.title));
        }
    }
    out
}

async fn scan_mods(profile: &str) -> Vec<LocalMeta> {
    let prof = profile.to_string();
    tauri::async_runtime::spawn_blocking(move || scan_local_meta(&prof, "mod", false))
        .await
        .unwrap_or_default()
}

fn split_incoming(all: Vec<LocalMeta>, file_name: &str) -> Option<(LocalMeta, Vec<LocalMeta>)> {
    let (mine, others): (Vec<LocalMeta>, Vec<LocalMeta>) = all.into_iter().partition(|m| m.file_name == file_name);
    mine.into_iter().next().map(|m| (m, others))
}

/// Brings a jar the launcher has just put into a build to a state it starts in,
/// judged by the jar and not by the catalogue page: a catalogue page may list no
/// dependency while fabric.mod.json demands one, or the newest file may declare
/// `breaks` against the only renderer published for that game version. Missing
/// requirements are installed; whatever still blocks the start comes back, and
/// the caller decides.
pub(crate) async fn settle_installed_jar(profile: &str, file_name: &str) -> JarBlockers {
    let ctx = ctx_of(profile, "mod");
    let loader_version = load_profiles().into_iter().find(|p| p.name == profile).and_then(|p| p.loader_version);
    let runs: Vec<String> = std::iter::once(ctx.loader_id.clone()).chain(ctx.bridge.iter().cloned()).collect();
    let Some((incoming, others)) = split_incoming(scan_mods(profile).await, file_name) else {
        return JarBlockers::default();
    };
    let first = jar_blockers(&incoming, &others, &runs, &ctx.loader_id, loader_version.as_deref());
    if first.missing.is_empty() {
        return first;
    }
    for id in &first.missing {
        if let Ok(p) = pick_modrinth(&ctx, catalog_slug(id), "").await {
            if install_pick(&ctx, &p).await.is_ok() {
                install_required(&ctx, p.deps).await;
            }
        }
    }
    match split_incoming(scan_mods(profile).await, file_name) {
        Some((incoming, others)) => jar_blockers(&incoming, &others, &runs, &ctx.loader_id, loader_version.as_deref()),
        None => first,
    }
}

type PickedDep = (RawDep, &'static str, Result<Pick, String>);

/// Installs every hard dependency the given relations pull in, transitively.
/// Returns the ones nothing could be found for, so the caller can say so instead
/// of leaving a build that will not start.
async fn pick_dep(ctx: &Ctx, dep: RawDep) -> Option<PickedDep> {
    let (kind, p) = pick_as_own(ctx, &dep.source, &dep.project_id, &dep.version_id).await?;
    Some((dep, kind, p))
}

async fn install_one(ctx: &Ctx, p: Pick) -> (Pick, Result<String, String>) {
    let r = install_pick(ctx, &p).await;
    (p, r)
}

/// Один выбранный материал: найти версию и поставить. Ok — файл и его зависимости.
async fn install_item(app: &AppHandle, job: &Job, ctx: &Ctx, it: &PlanItem, ready: &std::sync::atomic::AtomicUsize, total: usize) -> Result<(String, Vec<RawDep>), String> {
    if job.check().is_err() {
        return Err(format!("{}: отменено", it.project_id));
    }
    let out = match pick_item(ctx, it).await {
        Ok(p) => match install_pick(ctx, &p).await {
            Ok(file) => Ok((file, p.deps)),
            Err(e) => Err(format!("{}: {}", p.node.title, e)),
        },
        Err(e) => Err(format!("{}: {}", it.project_id, e)),
    };
    let n = ready.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
    job.emit(app, 5.0 + 80.0 * (n as f32 / total as f32), &format!("Ставим {}/{}…", n, total));
    out
}

/// A mod call carries dependencies and the fixes a plan, an audit or a crash
/// fix offered, and those name a project, not its type: each is installed as
/// what its catalogue says it is. A call for another kind (a template's
/// resource packs) already says what its items are.
async fn pick_item(ctx: &Ctx, it: &PlanItem) -> Result<Pick, String> {
    if ctx.kind != "mod" {
        return pick_any(ctx, &it.source, &it.project_id, &it.version_id).await;
    }
    match pick_as_own(ctx, &it.source, &it.project_id, &it.version_id).await {
        Some((_, picked)) => picked,
        None => Err("Этот раздел в сборку не ставится".into()),
    }
}

pub(crate) async fn install_required(ctx: &Ctx, deps: Vec<RawDep>) -> Vec<String> {
    let mut installed = installed_index(&ctx.profile);
    let mut seen: HashSet<String> = HashSet::new();
    let mut seen_pick: HashSet<String> = HashSet::new();
    let mut missed: Vec<String> = vec![];
    let mut level: Vec<RawDep> = deps;
    let mut count = 0;
    // Волнами: зависимости одного уровня — разом (по PARALLEL), их зависимости — следующей
    // волной. Уже стоящее в сборке по id проекта — без запроса к Modrinth: раньше на каждую
    // зависимость каждого мода (Fabric API у пятидесяти модов) шёл свой запрос, по очереди.
    while !level.is_empty() && count <= MAX_NODES {
        let wave: Vec<RawDep> = std::mem::take(&mut level)
            .into_iter()
            .filter(|d| d.relation == "required" && !installed.ids.contains(&d.project_id) && seen.insert(d.project_id.clone()))
            .collect();
        count += wave.len();
        // Будущие — заранее списком, а не замыканием в map: иначе rustc не докажет Send
        // для запуска игры, где это тоже вызывается («Send is not general enough»).
        let picks: Vec<_> = wave.into_iter().map(|dep| pick_dep(ctx, dep)).collect();
        let picked: Vec<Option<PickedDep>> = futures::stream::iter(picks).buffer_unordered(PARALLEL).collect().await;
        let mut to_install: Vec<Pick> = vec![];
        for (dep, kind, p) in picked.into_iter().flatten() {
            match p {
                Ok(p) => {
                    if installed.has_as(kind, &p.node.project_id, &p.node.title) || !seen_pick.insert(p.node.project_id.clone()) {
                        continue;
                    }
                    to_install.push(p);
                }
                Err(_) => {
                    let title = fetch_project_meta(&dep.project_id).await.1;
                    if installed.has_as(kind, &dep.project_id, &title) {
                        continue;
                    }
                    missed.push(if title.is_empty() { dep.project_id.clone() } else { title });
                }
            }
        }
        let installs: Vec<_> = to_install.into_iter().map(|p| install_one(ctx, p)).collect();
        let done: Vec<(Pick, Result<String, String>)> = futures::stream::iter(installs).buffer_unordered(PARALLEL).collect().await;
        for (p, r) in done {
            match r {
                Ok(_) => {
                    installed.note(&p.kind, &p.node.project_id, &p.node.title);
                    level.extend(p.deps);
                }
                Err(e) => missed.push(format!("{} ({})", p.node.title, e)),
            }
        }
    }
    missed
}

/// Installs a hand-picked set: the optional dependencies the user ticked in the
/// plan, or the fixes an audit offered. Each one still drags in its own hard
/// dependencies.
pub async fn install_dep_items(
    app: AppHandle,
    profile: String,
    kind: String,
    items: Vec<PlanItem>,
) -> Result<DepReport, String> {
    let job = Job::start(job_key_content("mr", &profile, &kind, "millida:deps"), "Зависимости")?;
    let res = install_dep_items_job(&app, &job, profile, kind, items).await;
    job.finish(&app, res)
}

async fn install_dep_items_job(
    app: &AppHandle,
    job: &Job,
    profile: String,
    kind: String,
    items: Vec<PlanItem>,
) -> Result<DepReport, String> {
    let ctx = ctx_of(&profile, &kind);
    let mut report = DepReport::default();
    let total = items.len().max(1);
    job.check()?;
    job.emit(app, 5.0, &format!("Ставим 0/{}…", total));
    // Выбранное — по PARALLEL разом (было строго по одному: 50 модов — полминуты ожидания,
    // владелец 10.10.2026). Зависимости всех — одним проходом после, без повторов.
    let ready = std::sync::atomic::AtomicUsize::new(0);
    let jobs: Vec<_> = items.iter().map(|it| install_item(app, job, &ctx, it, &ready, total)).collect();
    let results: Vec<Result<(String, Vec<RawDep>), String>> = futures::stream::iter(jobs).buffer_unordered(PARALLEL).collect().await;
    job.check()?;
    let mut deps: Vec<RawDep> = vec![];
    for r in results {
        match r {
            Ok((file, d)) => {
                report.installed.push(file);
                deps.extend(d);
            }
            Err(e) => report.failed.push(e),
        }
    }
    if !deps.is_empty() {
        job.emit(app, 88.0, "Зависимости…");
        report.failed.extend(install_required(&ctx, deps).await);
    }
    job.emit(app, 100.0, "Готово");
    Ok(report)
}

/// Version ids only of the mods that came from Modrinth. A Millida catalogue
/// file id in the batch makes Modrinth refuse all fifty with 400, and the audit
/// then saw no Modrinth dependency of the whole build.
fn modrinth_version_ids(manifest: &[ContentEntry]) -> Vec<String> {
    manifest
        .iter()
        .filter(|e| !e.version_id.is_empty() && !e.project_id.starts_with("cf:") && !super::versions::is_catalog_project(&e.project_id))
        .map(|e| e.version_id.clone())
        .collect()
}

/// `/v2/versions?ids=` answers for a whole build at once, which is what makes
/// auditing an installed set cheap enough to run on a button press.
pub(crate) async fn bulk_versions(ids: &[String]) -> HashMap<String, Value> {
    let mut out = HashMap::new();
    for chunk in ids.chunks(50) {
        let list = serde_json::to_string(&chunk.to_vec()).unwrap_or_else(|_| "[]".into());
        let url = format!("https://api.modrinth.com/v2/versions?ids={}", urlencode(&list));
        let Ok(arr) = get_json(&url).await else { continue };
        for v in arr.as_array().cloned().unwrap_or_default() {
            let Some(id) = v["id"].as_str().map(String::from) else { continue };
            out.insert(id, v);
        }
    }
    out
}

/// Quilt loads Fabric mods; nothing else crosses over.
pub(crate) fn loader_mismatch(declared: &str, build_loader: &str) -> bool {
    if declared.is_empty() || build_loader.is_empty() || build_loader == "vanilla" {
        return false;
    }
    if declared == build_loader {
        return false;
    }
    !(build_loader == "quilt" && declared == "fabric")
}

/// A file is wrong for the build only when NONE of the loaders it declares fits.
///
/// Multi-loader releases (Collective, Balm) ship one jar answering for Fabric,
/// Forge and NeoForge, and often no per-loader build exists at all. Judging by
/// the first loader alone marked such a file as foreign on a build its author
/// supports, and the mod was dropped as broken.
/// `runs` lists every loader the build can actually load: its own, plus what a
/// bridge mod adds. A Fabric jar next to Connector on Forge is the mix the
/// bridge is installed for, and calling it foreign sent people deleting mods
/// that worked.
pub(crate) fn loaders_mismatch(declared: &[String], runs: &[String]) -> bool {
    if declared.is_empty() || runs.is_empty() {
        return false;
    }
    declared.iter().all(|d| runs.iter().all(|build| loader_mismatch(d, build)))
}

fn loader_title(id: &str) -> &str {
    match id {
        "fabric" => "Fabric",
        "forge" => "Forge",
        "neoforge" => "NeoForge",
        "quilt" => "Quilt",
        other => other,
    }
}

pub(crate) fn wrong_loader_text(declared: &[String], build: &str) -> String {
    let made_for = declared.iter().map(|l| loader_title(l)).collect::<Vec<_>>().join("/");
    let build = loader_title(build);
    format!("мод для {}, а сборка на {} — поставь версию для {}", made_for, build, build)
}

/// The relations that apply to this jar on this build, or None when the build
/// cannot load the jar at all.
///
/// A multi-loader jar is read through the manifest of the loader that runs it:
/// Explorify asks for Fabric API only in its fabric.mod.json, and judging a
/// NeoForge build by that file told players their pack needs Fabric API. A jar
/// no loader of the build reads gets a loader verdict and nothing else — its
/// dependencies describe another game, so demanding them is noise.
pub(crate) fn relations_on<'a>(m: &'a LocalMeta, runs: &[String]) -> Option<(&'a [String], &'a [BreakRule])> {
    let declared: &[String] = if m.loaders.is_empty() { std::slice::from_ref(&m.loader) } else { &m.loaders };
    if loaders_mismatch(declared, runs) {
        return None;
    }
    Some(match manifest_on(m, runs) {
        Some(r) => (&r.requires, &r.breaks),
        None => (&m.requires, &m.breaks),
    })
}

pub(crate) fn manifest_on<'a>(m: &'a LocalMeta, runs: &[String]) -> Option<&'a LoaderRelations> {
    runs.iter().find_map(|build| {
        m.relations
            .iter()
            .find(|r| &r.loader == build)
            .or_else(|| m.relations.iter().find(|r| !loader_mismatch(&r.loader, build)))
    })
}

pub(crate) fn declared_game<'a>(m: &'a LocalMeta, runs: &[String]) -> &'a str {
    let from_other_manifest = match manifest_on(m, runs) {
        Some(r) => r.loader != m.loader,
        None => !m.loaders.is_empty() && loaders_mismatch(std::slice::from_ref(&m.loader), runs) && !loaders_mismatch(&m.loaders, runs),
    };
    if from_other_manifest { "" } else { &m.mc }
}

/// A version requirement one jar of a build puts on another that the pair
/// does not meet: the loader stops on it before the game window opens.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct VersionClash {
    /// File of the mod that states the requirement.
    pub by: String,
    /// The file it does not take, and what it would take.
    pub on: String,
    pub range: String,
    pub text: String,
}

/// Whether a `depends` range is one `version_satisfies` reads exactly: plain
/// comparisons of dotted versions. Wildcards, carets and tildes are left to
/// the loader, so a requirement that cannot be read never refuses an install.
pub(crate) fn exact_range(range: &str) -> bool {
    let range = range.trim();
    !range.is_empty()
        && range.split_whitespace().filter(|clause| *clause != "||").all(|clause| {
            let version = clause.trim_start_matches(['>', '<', '=']);
            // «>=0.9.3-» and «<0.10-»: a bound at the lowest pre-release of that number.
            let version = version.strip_suffix('-').filter(|_| clause.starts_with(">=") || (clause.starts_with('<') && !clause.starts_with("<="))).unwrap_or(version);
            // «1.5.45.+» as a lower bound (Sophisticated mods write it so) is that version and up.
            let version = version.strip_suffix(".+").filter(|_| clause.starts_with('>')).unwrap_or(version);
            version.starts_with(|c: char| c.is_ascii_digit())
                && version
                    .split(['.', '-', '+'])
                    .all(|p| !p.is_empty() && !p.eq_ignore_ascii_case("x") && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
        })
}

/// Whether the loader leaves `m` out for another of the build's mods. Fabric and Quilt load one jar per id, and a jar with an
/// id of its own that also provides `m`'s wins (`ModSolver`: a root mod is forced in, an id is held once). Sodium has provided
/// `indium` since 0.6, so a lone Indium next to it is skipped with all it asks: held to it, «Sodium 0.5.11 only» moved the
/// Sodium of Cobblemon Delta back and broke the build, and stopped Sodium Plus (29.12.2026).
pub(crate) fn left_out(m: &LocalMeta, all: &[LocalMeta], runs: &[String]) -> bool {
    runs.first().is_some_and(|r| r == "fabric" || r == "quilt")
        && !m.mod_id.is_empty()
        && all.iter().any(|o| o.file_name != m.file_name && o.mod_id != m.mod_id && o.provides.contains(&m.mod_id) && !m.provides.contains(&o.mod_id))
}

/// The mods the loader really reads: what a jar it leaves out asks for stops nothing.
pub(crate) fn without_left_out(locals: Vec<LocalMeta>, runs: &[String]) -> Vec<LocalMeta> {
    let skipped: Vec<bool> = locals.iter().map(|m| left_out(m, &locals, runs)).collect();
    locals.into_iter().zip(skipped).filter(|(_, skipped)| !skipped).map(|(m, _)| m).collect()
}

pub(crate) fn version_demands<'a>(m: &'a LocalMeta, runs: &[String]) -> &'a [BreakRule] {
    match (relations_on(m, runs), manifest_on(m, runs)) {
        (Some(_), Some(r)) => &r.require_ranges,
        _ => &[],
    }
}

/// Only a jar that carries the id itself is judged: a library bundled inside
/// another jar has a version of its own that the outer manifest does not show.
fn unmet_demand(by: &LocalMeta, on: &LocalMeta, runs: &[String]) -> Option<VersionClash> {
    let rule = version_demands(by, runs).iter().find(|r| r.id == on.mod_id)?;
    let judged = exact_range(&rule.range) && version_known(&on.version);
    (judged && !version_satisfies(&on.version, &rule.range)).then(|| VersionClash {
        by: by.file_name.clone(),
        on: on.file_name.clone(),
        range: rule.range.clone(),
        text: format!("«{}» нужен «{}» версии {}, а не {}", by.title, on.title, ranges::for_people(&rule.range), on.version),
    })
}

/// What the incoming jar and the rest of the build ask of each other's
/// versions and do not get. Modrinth lists files by game version and loader
/// only: Reese's Sodium Options 2.2.5 installs next to Sodium 0.9.3-beta.5
/// while its fabric.mod.json takes Sodium 0.9.2 alone. A file with the id of
/// the incoming jar is the one being replaced and is left out.
pub(crate) fn version_clashes(incoming: &LocalMeta, others: &[LocalMeta], runs: &[String]) -> Vec<VersionClash> {
    others
        .iter()
        .filter(|o| o.mod_id != incoming.mod_id)
        .filter(|o| !left_out(o, std::slice::from_ref(incoming), runs) && !left_out(incoming, std::slice::from_ref(*o), runs))
        .flat_map(|o| [unmet_demand(incoming, o, runs), unmet_demand(o, incoming, runs)])
        .flatten()
        .collect()
}

async fn enabled_mods_except(profile: &str, file_name: &str) -> Vec<LocalMeta> {
    let enabled = enabled_mod_files(profile);
    scan_mods(profile).await.into_iter().filter(|m| m.file_name != file_name && enabled.contains(&m.file_name)).collect()
}

pub(crate) fn build_runs(ctx: &Ctx) -> Vec<String> {
    std::iter::once(ctx.loader_id.clone()).chain(ctx.bridge.iter().cloned()).collect()
}

/// `version_clashes` for a jar that has just been put into the build.
pub(crate) async fn placed_version_clashes(profile: &str, path: &std::path::Path, file_name: &str) -> Vec<VersionClash> {
    let runs = build_runs(&ctx_of(profile, "mod"));
    let incoming = read_file_meta(path, "mod", file_name);
    version_clashes(&incoming, &enabled_mods_except(profile, file_name).await, &runs)
}

pub(crate) fn version_clash_text(title: &str, clashes: &str) -> String {
    format!("«{}» не поставлен: {}. Поставь подходящие версии этих модов или убери один из них", title, clashes)
}

/// What the enabled mods of the build ask of the mod in `file_name`, added to
/// `range`: a version picked for one requirement must not break another.
pub(crate) async fn range_with_build_demands(profile: &str, file_name: &str, range: &str) -> String {
    let runs = build_runs(&ctx_of(profile, "mod"));
    let Some((target, others)) = split_incoming(scan_mods(profile).await, file_name) else {
        return range.to_string();
    };
    let enabled = enabled_mod_files(profile);
    let mut all = range.to_string();
    for other in others.iter().filter(|o| enabled.contains(&o.file_name) && !left_out(o, std::slice::from_ref(&target), &runs)) {
        for rule in version_demands(other, &runs).iter().filter(|r| r.id == target.mod_id && exact_range(&r.range)) {
            all = ranges::both(&all, &rule.range);
        }
    }
    ranges::both(&all, "*")
}

/// Files of the enabled mods whose requirement the mod in `file_name` does
/// not meet in the version it is installed in.
pub(crate) async fn unmet_dependents(profile: &str, file_name: &str) -> Vec<String> {
    let runs = build_runs(&ctx_of(profile, "mod"));
    let Some((target, others)) = split_incoming(scan_mods(profile).await, file_name) else {
        return vec![];
    };
    let enabled = enabled_mod_files(profile);
    others
        .iter()
        .filter(|o| enabled.contains(&o.file_name) && o.mod_id != target.mod_id && !left_out(o, std::slice::from_ref(&target), &runs))
        .filter_map(|o| unmet_demand(o, &target, &runs))
        .map(|c| c.by)
        .collect()
}

/// An enabled mod of the build, as the player sees it.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DependentMod {
    pub name: String,
    pub title: String,
}

/// A mod about to be switched off and the enabled mods that need it.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModDependents {
    pub name: String,
    pub title: String,
    pub by: Vec<DependentMod>,
}

fn ids_of(m: &LocalMeta) -> impl Iterator<Item = &str> {
    std::iter::once(m.mod_id.as_str()).chain(m.provides.iter().map(String::as_str)).filter(|id| !id.is_empty())
}

pub(crate) fn shown_title(m: &LocalMeta) -> String {
    if m.title.is_empty() { m.file_name.clone() } else { m.title.clone() }
}

/// For each of `leaving` (files about to be switched off together), the enabled
/// mods staying on that declare it a hard dependency. An id another staying mod
/// also answers for is not lost, so it names nobody. Read from the jars alone.
pub(crate) fn dependents_in(locals: &[LocalMeta], enabled: &HashSet<String>, runs: &[String], leaving: &[String]) -> Vec<ModDependents> {
    let leaving: HashSet<&str> = leaving.iter().map(String::as_str).collect();
    let staying: Vec<&LocalMeta> = locals.iter().filter(|m| enabled.contains(&m.file_name) && !leaving.contains(m.file_name.as_str())).collect();
    let still_answered: HashSet<&str> = staying.iter().copied().flat_map(ids_of).collect();
    let mut out = vec![];
    for target in locals.iter().filter(|m| leaving.contains(m.file_name.as_str())) {
        let lost: Vec<&str> = ids_of(target).filter(|id| !still_answered.contains(id)).collect();
        if lost.is_empty() {
            continue;
        }
        let by: Vec<DependentMod> = staying
            .iter()
            .filter(|m| relations_on(m, runs).is_some_and(|(requires, _)| requires.iter().any(|r| lost.contains(&r.as_str()))))
            .map(|m| DependentMod { name: m.file_name.clone(), title: shown_title(m) })
            .collect();
        if !by.is_empty() {
            out.push(ModDependents { name: target.file_name.clone(), title: shown_title(target), by });
        }
    }
    out
}

/// `file` and every enabled mod that cannot load without it, theirs included: what has to go off
/// together for the build to start. Our own mod stays, it has a quarantine of its own.
pub(crate) fn with_dependents(locals: &[LocalMeta], enabled: &HashSet<String>, runs: &[String], file: &str) -> Vec<String> {
    let mut off = vec![file.to_string()];
    loop {
        let mut more: Vec<String> = dependents_in(locals, enabled, runs, &off)
            .into_iter()
            .flat_map(|d| d.by)
            .map(|m| m.name)
            .filter(|name| !is_injected_skin_mod(name))
            .collect();
        more.sort();
        more.dedup();
        if more.is_empty() {
            return off;
        }
        off.extend(more);
    }
}

/// Switches a mod off as the crash screen does it. Sodium switched off alone left Sodium Extra and
/// Reese's Sodium Options asking for it, and the next start failed on that instead. Returns the
/// titles of the mods that went off after it.
pub(crate) async fn disable_with_dependents(profile: &str, file: &str) -> Result<Vec<String>, String> {
    let runs = build_runs(&ctx_of(profile, "mod"));
    let locals = scan_mods(profile).await;
    let off = with_dependents(&locals, &enabled_mod_files(profile), &runs, file);
    for name in &off {
        toggle_content(profile, "mod", name, false)?;
    }
    Ok(off[1..].iter().map(|name| locals.iter().find(|m| &m.file_name == name).map(shown_title).unwrap_or_else(|| name.clone())).collect())
}

/// Of `files`, those no staying mod needs. An updated library is a new file too: the build never
/// started with this one, yet the mods it has always had cannot load without it.
pub(crate) fn not_needed_by_others(profile: &str, files: &[String]) -> Vec<String> {
    let runs = build_runs(&ctx_of(profile, "mod"));
    let locals = scan_local_meta(profile, "mod", false);
    let enabled: Vec<String> = enabled_mod_files(profile).into_iter().collect();
    super::bisect::removable(&locals, &enabled, &runs, files)
}

/// Asked before mods are switched off: which of them enabled mods still need.
pub async fn mod_dependents(profile: String, names: Vec<String>) -> Result<Vec<ModDependents>, String> {
    let runs = build_runs(&ctx_of(&profile, "mod"));
    let locals = scan_mods(&profile).await;
    let enabled = enabled_mod_files(&profile);
    Ok(dependents_in(&locals, &enabled, &runs, &names))
}

/// The loader a build is pinned to. An unpinned build gets the newest stable
/// loader at launch, so no jar can ask for more than it will have.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct LoaderPin {
    pub loader_id: String,
    pub version: String,
}

pub(crate) fn pin_of(loader_id: &str, loader_version: Option<&str>, game_version: &str) -> Option<LoaderPin> {
    if !matches!(loader_id, "fabric" | "forge" | "neoforge") {
        return None;
    }
    let raw = loader_version?.trim();
    let version = raw.strip_prefix(&format!("{}-", game_version)).unwrap_or(raw).trim();
    (!version.is_empty()).then(|| LoaderPin { loader_id: loader_id.to_string(), version: version.to_string() })
}

pub(crate) fn loader_pin(profile: &str) -> Option<LoaderPin> {
    let p = load_profiles().into_iter().find(|p| p.name == profile)?;
    pin_of(&p.loader_id(), p.loader_version.as_deref(), &p.version)
}

/// The loader range a jar demands and the pinned loader does not meet. Modrinth
/// and CurseForge pick files by game version and loader name only, so a file
/// that needs NeoForge 21.1.252 installs into a build pinned to 21.1.248 and the
/// loader refuses it on the next start. Only the manifest of the build's own
/// loader is read: a Fabric jar under Connector asks Fabric Loader, not NeoForge.
pub(crate) fn loader_shortfall(m: &LocalMeta, pin: &LoaderPin) -> Option<String> {
    let range = m.relations.iter().find(|r| r.loader == pin.loader_id)?.loader_range.trim();
    if range.is_empty() {
        return None;
    }
    let predicate = if range.starts_with(['[', '(']) { maven_range(range) } else { range.to_string() };
    (!version_satisfies(&pin.version, &predicate)).then(|| range.to_string())
}

pub(crate) fn file_loader_shortfall(path: &std::path::Path, file_name: &str, pin: &LoaderPin) -> Option<String> {
    loader_shortfall(&read_file_meta(path, "mod", file_name), pin)
}

pub(crate) fn loader_too_old_text(title: &str, pin: &LoaderPin, range: &str) -> String {
    format!(
        "«{}» требует загрузчик {} {} — в сборке {}. Обнови загрузчик в настройках сборки или поставь другую версию мода",
        title, pin.loader_id, range, pin.version
    )
}

fn jar_issue(kind: &str, m: &LocalMeta, detail: String) -> AuditIssue {
    AuditIssue { kind: kind.into(), title: m.title.clone(), detail, file_name: m.file_name.clone(), ..Default::default() }
}

/// What the jars of the enabled mods say against the build: another game, another loader, a mod they refuse.
/// The game is judged by the check a launch makes: `mcversion` of an old mcmod.info is a note for people, and
/// «1.12» there called mods foreign on a 1.12.2 build that ran them.
fn jar_issues(on: &[LocalMeta], runs: &[String], loader_id: &str, game: &str) -> Vec<AuditIssue> {
    let mut out: Vec<AuditIssue> = vec![];
    for m in on {
        for wrong in wrong_game_mods(std::slice::from_ref(m), runs, game) {
            out.push(jar_issue("version", m, format!("файл собран под MC {}, а сборка на {}", wrong.range, game)));
        }
        let Some((_, breaks)) = relations_on(m, runs) else {
            let declared: &[String] = if m.loaders.is_empty() { std::slice::from_ref(&m.loader) } else { &m.loaders };
            out.push(jar_issue("loader", m, wrong_loader_text(declared, loader_id)));
            continue;
        };
        for b in breaks {
            let refused = on.iter().find(|o| o.file_name != m.file_name && answers_for(o, &b.id) && version_satisfies(&o.version, &b.range));
            if let Some(o) = refused {
                out.push(jar_issue("conflict", m, format!("объявляет несовместимость с «{}»", o.title)));
            }
        }
    }
    out
}

/// Checks a build as it stands: hard dependencies nobody satisfies, mods that
/// declare each other incompatible, and files built for another version or
/// loader. Everything that can be fixed comes back with the fix attached.
pub async fn audit_deps(profile: String) -> Result<DepAudit, String> {
    let ctx = ctx_of(&profile, "mod");
    let loader_version = load_profiles().into_iter().find(|p| p.name == profile).and_then(|p| p.loader_version);
    let prof = profile.clone();
    let locals = tauri::async_runtime::spawn_blocking(move || scan_local_meta(&prof, "mod", false))
        .await
        .map_err(|e| e.to_string())?;
    if is_catalog_pack(&profile) {
        return Ok(shipped_pack_audit(locals.len()));
    }
    // The loader never opens a mod that is switched off, so it has no problems and causes none. As an answer to
    // a requirement it still counts: the launch switches it on, and the page must not download a second copy.
    let enabled = enabled_mod_files(&profile);
    let locals: Vec<LocalMeta> = locals.into_iter().filter(|m| enabled.contains(&m.file_name)).collect();
    let manifest: Vec<ContentEntry> =
        load_content_manifest(&profile).into_iter().filter(|e| e.kind == "mod" && enabled.contains(&e.file_name)).collect();
    let installed = installed_index(&profile);
    let running = index_of(manifest.clone(), locals.clone(), &enabled);
    let runs = build_runs(&ctx);
    let checked = locals.len() as u32;
    let locals = without_left_out(locals, &runs);
    let mut audit = DepAudit { checked, issues: jar_issues(&locals, &runs, &ctx.loader_id, &ctx.game_version) };
    let mut wanted: HashMap<String, String> = HashMap::new();
    for m in &locals {
        let Some((requires, _)) = relations_on(m, &runs) else { continue };
        for r in requires {
            if installed.mod_ids.contains(r) || loader_provides(&ctx.loader_id, loader_version.as_deref(), r) {
                continue;
            }
            wanted.entry(r.clone()).or_insert_with(|| m.title.clone());
        }
    }

    let version_ids = modrinth_version_ids(&manifest);
    let versions = bulk_versions(&version_ids).await;
    for e in &manifest {
        let Some(v) = versions.get(&e.version_id) else { continue };
        for dep in mr_deps(v) {
            if dep.relation == "incompatible" {
                let title = fetch_project_meta(&dep.project_id).await.1;
                if running.has(&dep.project_id, &title) {
                    audit.issues.push(AuditIssue {
                        kind: "conflict".into(),
                        title: e.title.clone(),
                        detail: format!("несовместим с «{}»", if title.is_empty() { dep.project_id.clone() } else { title }),
                        file_name: e.file_name.clone(),
                        fix: None,
                        dep: String::new(),
                        dep_kind: String::new(),
                    });
                }
                continue;
            }
            if dep.relation != "required" {
                continue;
            }
            let Some(as_kind) = dep_kind(&dep.source, &dep.project_id).await else { continue };
            let title = fetch_project_meta(&dep.project_id).await.1;
            if installed.has_as(as_kind, &dep.project_id, &title) {
                continue;
            }
            let own = ctx.for_kind(as_kind);
            let picked = pick_modrinth(&own, &dep.project_id, &dep.version_id).await.map(|p| p.node);
            if other_loader_dep(v, &own.loaders, &own.bridge, &picked) {
                continue;
            }
            let retry = retry_dep(&picked, &dep.project_id);
            let named = if title.is_empty() { dep.project_id.clone() } else { title };
            push_missing(&mut audit, e.title.clone(), named, as_kind, picked.ok(), retry);
        }
    }

    for (id, needed_by) in wanted {
        if audit.issues.iter().any(|i| i.kind == "missing" && i.detail.contains(&id)) {
            continue;
        }
        let slug = catalog_slug(&id);
        let picked = pick_modrinth(&ctx, slug, "").await.map(|p| p.node);
        let retry = retry_dep(&picked, slug);
        let fix = picked.ok();
        if fix.as_ref().is_some_and(|f| installed.has(&f.project_id, &f.title)) {
            continue;
        }
        let named = fix.as_ref().map(|f| f.title.clone()).filter(|t| !t.is_empty()).unwrap_or_else(|| id.clone());
        audit.issues.push(AuditIssue {
            kind: "missing".into(),
            title: needed_by.clone(),
            detail: format!("нужен мод «{}», в сборке его нет", named),
            file_name: String::new(),
            fix,
            dep: retry,
            dep_kind: "mod".into(),
        });
    }
    Ok(audit)
}

/// One Modrinth version built for several loaders lists the dependencies of all
/// of them: LambDynamicLights for NeoForge asks for Fabric API. A dependency that
/// ships nothing for this build belongs to another loader's side of the jar.
fn other_loader_dep(version: &Value, loaders: &[String], bridge: &[String], picked: &Result<DepNode, String>) -> bool {
    if loaders.is_empty() {
        return false;
    }
    let ships_elsewhere = version["loaders"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|l| l.as_str())
        .any(|l| !loaders.iter().chain(bridge).any(|own| own == l));
    ships_elsewhere && matches!(picked, Err(e) if lookup_settled(e))
}

/// The project a click on an unresolved missing dependency looks up again. A
/// mod id from a jar is only a guess at a Modrinth slug, and once Modrinth has
/// answered that it has nothing for this build the button would only repeat
/// that answer, so the issue stays a notice.
fn retry_dep(picked: &Result<DepNode, String>, project: &str) -> String {
    match picked {
        Err(e) if lookup_settled(e) => String::new(),
        _ => project.to_string(),
    }
}

/// Mod ids the enabled mods of a build require and nothing enabled answers for, with the title
/// of the first mod that asks for each. Read from the jars alone: no catalogue, no network.
pub(crate) fn launch_missing(locals: &[LocalMeta], runs: &[String], loader_id: &str, loader_version: Option<&str>) -> Vec<(String, String)> {
    let bridged = runs.len() > 1;
    let have: HashSet<String> = locals
        .iter()
        .flat_map(|m| std::iter::once(m.mod_id.as_str()).chain(m.provides.iter().map(String::as_str)))
        .filter(|id| !id.is_empty())
        .map(|id| compared_id(id, bridged))
        .collect();
    let has_fabric_api = ["fabric-api", "fabric_api", "fabric"].iter().any(|id| have.contains(*id));
    let mut out: Vec<(String, String)> = vec![];
    for m in locals {
        let Some((requires, _)) = relations_on(m, runs) else { continue };
        let unwritten = unwritten_need(m, runs, |id| have.contains(id));
        for id in requires.iter().map(String::as_str).chain(unwritten) {
            // With the API in place a module it lacks is a mod for another game: that id stays as it is.
            let id = if !has_fabric_api && fabric_api_module(id) { "fabric-api" } else { id };
            if have.contains(&compared_id(id, bridged)) || is_env_mod_id(id) || loader_provides(loader_id, loader_version, id) || out.iter().any(|(o, _)| o == id) {
                continue;
            }
            out.push((id.to_string(), if m.title.is_empty() { m.file_name.clone() } else { m.title.clone() }));
        }
    }
    out
}

/// A mod id as two jars are compared by it. The case is not told apart: a wrong «нет мода» stops a
/// build that works. Under Sinytra Connector a Fabric mod asks a Forge one, whose id cannot hold a
/// dash, and two libraries go by another name there (ConnectorUtil.DEFAULT_GLOBAL_MOD_ALIASES).
fn compared_id(id: &str, bridged: bool) -> String {
    let low = id.to_ascii_lowercase();
    if !bridged {
        return low;
    }
    match low.replace('-', "_").as_str() {
        "cloth_config2" => "cloth_config".into(),
        "player_animator" => "playeranimator".into(),
        same => same.to_string(),
    }
}

/// Fewest-first cap on what one launch looks for: a build that misses more than this is broken in
/// a way a launch should not try to repair on its own.
pub(crate) const LAUNCH_DEPS_MAX: usize = 6;
/// A dependency nothing could be found for is not asked about again for this long, as long as the
/// mods of the build stay the same.
const LAUNCH_DEPS_MISS_TTL: u64 = 24 * 3600;
const LAUNCH_DEPS_MISS_FILE: &str = "millida-deps-miss.json";

/// A mod switched back on, and the titles of those that cannot load without it.
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct SwitchedOn {
    pub file: String,
    pub title: String,
    pub by: Vec<String>,
}

/// What the launch did about missing dependencies.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct LaunchDeps {
    /// Titles of the mods it put in.
    pub installed: Vec<String>,
    /// Mods it switched back on because other enabled ones need them. The player may have switched
    /// them off himself, so he is told and can put them back.
    pub switched_on: Vec<SwitchedOn>,
    /// Some needed mod lies switched off and only Play switches it on, with the player there to see it.
    pub waits_for_play: bool,
    /// Mod ids it put nothing in for: no file for this build, or the mod is in the build in a form
    /// the jars do not show (another name).
    pub unresolved: Vec<String>,
    /// A removed mod is still required by an enabled mod. The player must
    /// choose which of those mods to keep; launch must not restore it silently.
    pub removed_required: Vec<(String, String)>,
    /// Required mods nothing could be found for (id, title of the mod that asks): the loader will
    /// refuse the build, so the player is told before the start and not after the crash.
    pub unfound: Vec<MissingDep>,
    /// Mods in a version another mod refuses, with no file that suits both.
    pub stuck: Vec<VersionDemand>,
    /// Mods whose manifest does not accept the game of the build.
    pub wrong_game: Vec<GameMismatch>,
    /// Titles of the mods moved to a version another mod of the build asks for.
    pub refitted: Vec<String>,
    /// What was done about each dependency, for telemetry.
    pub steps: Vec<DepStep>,
}

impl LaunchDeps {
    /// Something the game cannot start with, as the player is shown it.
    pub(crate) fn problems(&self) -> Vec<ModProblem> {
        let missing = self.unfound.iter().map(|m| ModProblem { kind: "missing_dep", file: m.by_file.clone(), title: m.by_title.clone(), need: m.id.clone(), ..Default::default() });
        let wrong = self.wrong_game.iter().map(|g| ModProblem { kind: "wrong_game", file: g.file.clone(), title: g.title.clone(), need: g.range.clone(), guess: g.guess, ..Default::default() });
        missing.chain(self.stuck.iter().map(VersionDemand::problem)).chain(wrong).collect()
    }
}

fn removed_requirements(missing: Vec<(String, String)>, removed: &std::collections::BTreeSet<String>) -> Vec<(String, String)> {
    missing.into_iter().filter(|(id, _)| removed.contains(&id.to_ascii_lowercase())).collect()
}

/// The enabled mods of the build: their files without `.disabled`.
pub(crate) fn enabled_mod_files(profile: &str) -> HashSet<String> {
    mod_files(profile, false)
}

/// Files in the mods folder; with `off`, the ones switched off too, under the name they have when on.
fn mod_files(profile: &str, off: bool) -> HashSet<String> {
    let dir = profile_dir(profile).join(content_dir("mod"));
    let mut out = HashSet::new();
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.to_ascii_lowercase().ends_with(".disabled") {
            out.insert(name);
        } else if off {
            out.insert(name[..name.len() - ".disabled".len()].to_string());
        }
    }
    out
}

/// Mods lying switched off that answer for what the enabled ones miss, as (id asked, file). Only a
/// jar this build can load, and never one the player left off on purpose (`kept_off`). A copy of the
/// version asked for goes first.
fn switched_off_answers(missing: &[(String, String)], off: &[LocalMeta], runs: &[String], game: &str, kept_off: &std::collections::BTreeSet<String>, ranges: &HashMap<String, String>) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    for (id, _) in missing.iter().filter(|(id, _)| !kept_off.contains(&id.to_ascii_lowercase())) {
        // A module of Fabric API is asked for by its own id. Any other mod is not switched on for a
        // library it happens to carry.
        let answers = |m: &LocalMeta| &m.mod_id == id || matches!(m.mod_id.as_str(), "fabric-api" | "fabric_api" | "fabric") && m.provides.contains(id);
        let loads = |m: &LocalMeta| relations_on(m, runs).is_some() && wrong_game_mods(std::slice::from_ref(m), runs, game).is_empty();
        let fits = |m: &LocalMeta| ranges.get(id).is_none_or(|r| version_satisfies(&m.version, r));
        let found: Vec<&LocalMeta> = off.iter().filter(|m| answers(m) && loads(m) && !is_injected_skin_mod(&m.file_name)).collect();
        let Some(best) = found.iter().find(|m| fits(m)).or_else(|| found.first()) else { continue };
        if !out.iter().any(|(_, file)| file == &best.file_name) {
            out.push((id.clone(), best.file_name.clone()));
        }
    }
    out
}

/// Switches the mods other enabled ones need back on, in as many rounds as the chain has links: a
/// mod that comes back may need another one that is off.
async fn switch_back_needed(profile: &str, out: &mut LaunchDeps) -> Option<LaunchReqs> {
    let mut reqs = launch_requirements(profile).await?;
    let kept_off = kept_off_mod_ids(profile);
    for _ in 0..SWITCH_BACK_ROUNDS {
        let mut switched = false;
        for (id, file) in reqs.switched_off(&kept_off) {
            let on = toggle_content(profile, "mod", &file, true).is_ok();
            out.steps.push(DepStep { id, result: if on { "enabled" } else { "error" }, source: "switched_off", ms: 0 });
            if on {
                let title = reqs.off.iter().find(|m| m.file_name == file).map(shown_title).unwrap_or_else(|| file.clone());
                out.switched_on.push(SwitchedOn { file, title, by: vec![] });
                switched = true;
            }
        }
        if !switched {
            break;
        }
        reqs = launch_requirements(profile).await?;
    }
    for back in &mut out.switched_on {
        let needed = mod_dependents(profile.to_string(), vec![back.file.clone()]).await.unwrap_or_default();
        back.by = needed.into_iter().flat_map(|d| d.by).map(|m| m.title).collect();
    }
    Some(reqs)
}

const SWITCH_BACK_ROUNDS: usize = 4;

/// What the build's mods folder looks like (names, sizes, times) and which game it is for, as a key:
/// a build found complete is not read again until this changes, and a dependency that could not be
/// found is not looked for again.
fn folder_key(profile: &str) -> String {
    let dir = profile_dir(profile).join(content_dir("mod"));
    let mut parts: Vec<String> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let m = e.metadata().ok()?;
                    let t = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos();
                    Some(format!("{}:{}:{}", e.file_name().to_string_lossy(), m.len(), t))
                })
                .collect()
        })
        .unwrap_or_default();
    parts.sort();
    if let Some(p) = load_profiles().into_iter().find(|p| p.name == profile) {
        parts.push(format!("{}|{}|{}", p.version, p.loader_id(), p.loader_version.unwrap_or_default()));
    }
    sha256_hex(parts.join("\n").as_bytes())
}

/// Builds whose enabled mods were found complete (or missing only what was looked for in vain), by
/// their folder key then: a launch with the same folder reads no jar descriptions at all.
fn complete_builds() -> &'static std::sync::Mutex<HashMap<String, String>> {
    static DONE: std::sync::OnceLock<std::sync::Mutex<HashMap<String, String>>> = std::sync::OnceLock::new();
    DONE.get_or_init(Default::default)
}

fn known_complete(profile: &str, key: &str) -> bool {
    complete_builds().lock().map(|m| m.get(profile).is_some_and(|k| k == key)).unwrap_or(false)
}

fn mark_complete(profile: &str, key: String) {
    if let Ok(mut m) = complete_builds().lock() {
        m.insert(profile.to_string(), key);
    }
}

/// The build is judged again on the next Play: the look over the builds after the launcher opens left
/// something only the launch window can ask about, and a folder found complete would not ask.
#[cfg_attr(test, allow(dead_code))]
pub(crate) fn forget_complete(profile: &str) {
    if let Ok(mut m) = complete_builds().lock() {
        m.remove(profile);
    }
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Ids looked for in vain for these same mods within the last day.
pub(crate) fn known_misses(record: &Value, key: &str, now: u64) -> HashSet<String> {
    if record["key"].as_str() != Some(key) || now.saturating_sub(record["at"].as_u64().unwrap_or(0)) > LAUNCH_DEPS_MISS_TTL {
        return HashSet::new();
    }
    record["ids"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// What the build's enabled mods need: the requirements nothing answers for, and the mods that
/// refuse the game of the build.
struct LaunchReqs {
    ctx: Ctx,
    missing: Vec<(String, String)>,
    /// File of the mod behind each title in `missing`.
    files: HashMap<String, String>,
    wrong_game: Vec<GameMismatch>,
    /// Mods another enabled mod refuses the version of.
    demands: Vec<VersionDemand>,
    /// Some enabled mod declares that it breaks with another one as they are.
    clashing: bool,
    /// What the enabled mods ask of the version of each missing id.
    ranges: HashMap<String, String>,
    /// The mods lying switched off.
    off: Vec<LocalMeta>,
}

impl LaunchReqs {
    fn switched_off(&self, kept_off: &std::collections::BTreeSet<String>) -> Vec<(String, String)> {
        switched_off_answers(&self.missing, &self.off, &build_runs(&self.ctx), &self.ctx.game_version, kept_off, &self.ranges)
    }
}

/// The build's enabled mods and what they require that nothing answers for. None for a build that
/// is not ours to complete (a catalogue build) or loads no mods.
async fn launch_requirements(profile: &str) -> Option<LaunchReqs> {
    if is_catalog_pack(profile) {
        return None;
    }
    let ctx = ctx_of(profile, "mod");
    if !matches!(ctx.loader_id.as_str(), "fabric" | "quilt" | "forge" | "neoforge") {
        return None;
    }
    let loader_version = load_profiles().into_iter().find(|p| p.name == profile).and_then(|p| p.loader_version);
    let runs: Vec<String> = std::iter::once(ctx.loader_id.clone()).chain(ctx.bridge.iter().cloned()).collect();
    let enabled = enabled_mod_files(profile);
    let (locals, off): (Vec<LocalMeta>, Vec<LocalMeta>) = scan_mods(profile).await.into_iter().partition(|m| enabled.contains(&m.file_name));
    let locals = without_left_out(locals, &runs);
    let missing = launch_missing(&locals, &runs, &ctx.loader_id, loader_version.as_deref());
    let files = locals.iter().map(|m| (shown_title(m), m.file_name.clone())).collect();
    let wrong_game = wrong_game_mods(&locals, &runs, &ctx.game_version);
    let mut demands = unmet_launch_demands(&locals, &runs);
    for known in known_break_demands(&ctx.game_version, &ctx.loader_id, loader_version.as_deref(), &locals) {
        if !demands.iter().any(|d| d.on_file == known.on_file) {
            demands.push(known);
        }
    }
    let ranges = missing.iter().map(|(id, _)| (id.clone(), demanded_range(&locals, &runs, id))).collect();
    let clashing = !clashes::declared_clashes(&locals, &runs).is_empty();
    Some(LaunchReqs { ctx, missing, files, wrong_game, demands, clashing, ranges, off })
}

/// How many requirements of the build's mods are missing, from the jars alone (no network): the
/// lobby reads them ahead of Play, which also brings the cache of the jars' descriptions up to date.
pub(crate) async fn missing_launch_deps(profile: &str) -> u32 {
    let key = folder_key(profile);
    if known_complete(profile, &key) {
        return 0;
    }
    let missing = launch_requirements(profile).await.map(|r| (r.missing.len() + r.wrong_game.len()) as u32).unwrap_or(0);
    if missing == 0 {
        mark_complete(profile, key);
    }
    missing
}

/// Missing dependencies of the build's mods, put in before the game starts: a mod requiring one the
/// build does not have stops the loader before the window, and that is 17.5 % of all crashes. Only
/// when something is missing does this go to Modrinth; a catalogue build is its author's and is
/// left as shipped. `on_play`: the player has pressed Play and sees what is switched back on; a look
/// over the builds in the background leaves such mods for it.
pub(crate) async fn settle_launch_deps(app: &AppHandle, profile: &str, on_play: bool) -> LaunchDeps {
    let mut out = LaunchDeps::default();
    let key = folder_key(profile);
    if known_complete(profile, &key) {
        return out;
    }
    // A mod the player took out while another one still needs it: the build cannot start without it,
    // so it comes back (and stops counting as removed) rather than the launch being refused.
    let removed = removed_mod_ids(profile);
    let mut restore: Vec<(String, String)> = vec![];
    // Switched off by a repair or an older launcher while others need it: it comes back before anything
    // is looked for, and the version it has is judged with the rest.
    let found = if on_play { switch_back_needed(profile, &mut out).await } else { launch_requirements(profile).await };
    let Some(mut reqs) = found else { return out };
    // Ahead of the other demands: a mod that goes back changes what the rest ask for.
    if reqs.clashing {
        let (moved, steps) = clashes::settle_clashes(profile, &build_runs(&reqs.ctx)).await;
        out.steps.extend(steps);
        if !moved.is_empty() {
            out.refitted = moved;
            let Some(again) = launch_requirements(profile).await else { return out };
            reqs = again;
        }
    }
    let key = if out.switched_on.is_empty() && out.refitted.is_empty() { key } else { folder_key(profile) };
    if !removed.is_empty() {
        restore = removed_requirements(reqs.missing.clone(), &removed);
    }
    let waiting: HashSet<String> = if on_play { HashSet::new() } else { reqs.switched_off(&kept_off_mod_ids(profile)).into_iter().map(|(id, _)| id).collect() };
    out.waits_for_play = !waiting.is_empty();
    let LaunchReqs { ctx, missing, files, wrong_game, demands, ranges, off: _, clashing: _ } = reqs;
    out.wrong_game = wrong_game;
    let unfound_of = |id: &str, by: &str| MissingDep { id: id.to_string(), by_file: files.get(by).cloned().unwrap_or_default(), by_title: by.to_string() };
    // A mod that is there in a version another mod refuses stops the loader the same way a missing one
    // does: it is moved to the file the asking mods take, and what no file meets is told before the start.
    if !demands.is_empty() {
        let (moved, stuck, steps) = settle_version_demands(profile, demands).await;
        out.refitted.extend(moved);
        out.steps.extend(steps);
        out.stuck = stuck;
    }
    // Switched off on purpose while other mods need it: the player chose that, a copy must not come back.
    let kept_off = kept_off_mod_ids(profile);
    let missing: Vec<(String, String)> = missing.into_iter().filter(|(id, _)| !waiting.contains(id)).collect();
    let (left_off, missing): (Vec<_>, Vec<_>) = missing.into_iter().partition(|(id, _)| kept_off.contains(&id.to_ascii_lowercase()));
    out.steps.extend(left_off.into_iter().map(|(id, _)| DepStep { id, result: "kept_off", source: "player", ms: 0 }));
    if missing.is_empty() {
        // What is left to say (a mod for another game) is said once: the same folder is not judged
        // again, so a player who starts the game as it is gets the start he asked for.
        mark_complete(profile, if out.refitted.is_empty() { key } else { folder_key(profile) });
        return out;
    }
    let miss_path = profile_dir(profile).join(LAUNCH_DEPS_MISS_FILE);
    let record: Value = std::fs::read(&miss_path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
    let known = known_misses(&record, &key, now_secs());
    let wanted_back = |id: &str| restore.iter().any(|(r, _)| r.eq_ignore_ascii_case(id));
    let todo: Vec<(String, String)> = missing.into_iter().filter(|(id, _)| wanted_back(id) || !known.contains(id)).take(LAUNCH_DEPS_MAX).collect();
    if todo.is_empty() {
        // Everything missing was looked for in vain lately: nothing to do for this folder, unless the
        // looking ran out of time and is only waiting a couple of minutes to be done again.
        if record["soon"].as_bool() != Some(true) {
            mark_complete(profile, key);
        }
        return out;
    }
    // Written before the network is asked, as if nothing will be found: a launch that runs out of
    // its time while Modrinth hangs must not make the next one wait the same again.
    let record_misses = |ids: &mut Vec<String>| {
        ids.sort();
        ids.dedup();
        let _ = write_json_atomic(&miss_path, &serde_json::json!({ "key": folder_key(profile), "at": now_secs(), "ids": ids }));
    };
    let mut pessimistic: Vec<String> = known.iter().cloned().chain(todo.iter().map(|(id, _)| id.clone())).collect();
    record_misses(&mut pessimistic);
    // What is still switched off here cannot run in this build, so it does not stand for the mod.
    let installed = index_of(load_content_manifest(profile), load_local_meta(profile), &enabled_mod_files(profile));
    let picks: Vec<_> = todo.iter().map(|(id, _)| pick_launch_dep(&ctx, id, ranges.get(id).map(String::as_str).unwrap_or("*"))).collect();
    type Picked = (Result<(Pick, &'static str), String>, u64);
    let picked: Vec<Picked> = futures::stream::iter(picks).buffered(PARALLEL).collect().await;
    for ((id, needed_by), (pick, ms)) in todo.iter().zip(picked) {
        let (p, source) = match pick {
            Ok(found) => found,
            Err(e) => {
                out.steps.push(DepStep { id: id.clone(), result: failed_result(&e), source: "modrinth", ms });
                out.unresolved.push(id.clone());
                out.unfound.push(unfound_of(id, needed_by));
                if let Some(r) = restore.iter().find(|(r, _)| r.eq_ignore_ascii_case(id)) {
                    out.removed_required.push(r.clone());
                }
                continue;
            }
        };
        // Already on in the build under another name: not looked for again while the mods stay the same.
        if installed.has(&p.node.project_id, &p.node.title) {
            out.steps.push(DepStep { id: id.clone(), result: "present", source, ms });
            out.unresolved.push(id.clone());
            continue;
        }
        emit(app, "mod", 50.0, &format!("Ставим {}…", p.node.title));
        if install_pick(&ctx, &p).await.is_ok() {
            if wanted_back(id) {
                let _ = forget_removed_mod_ids(profile, std::slice::from_ref(id));
            }
            out.steps.push(DepStep { id: id.clone(), result: "installed", source, ms });
            out.installed.push(p.node.title.clone());
            install_required(&ctx, p.deps).await;
        } else {
            out.steps.push(DepStep { id: id.clone(), result: "error", source, ms });
            out.unresolved.push(id.clone());
            out.unfound.push(unfound_of(id, needed_by));
            if let Some(r) = restore.iter().find(|(r, _)| r.eq_ignore_ascii_case(id)) {
                out.removed_required.push(r.clone());
            }
        }
    }
    if out.unresolved.is_empty() && known.is_empty() {
        let _ = std::fs::remove_file(&miss_path);
    } else {
        // Keyed by the folder as this launch leaves it: what was put in is part of it.
        let mut ids: Vec<String> = known.into_iter().chain(out.unresolved.iter().cloned()).collect();
        record_misses(&mut ids);
    }
    out
}

/// «Вернуть»: the launch refused the build because a mod the player removed is still required.
/// Puts it back (the launch does the same once more, now by the player's word) and says whether
/// nothing required stays missing.
pub async fn restore_removed_deps(app: &AppHandle, profile: &str) -> bool {
    settle_launch_deps(app, profile, false).await.removed_required.is_empty()
}

/// A catalogue pack is judged by its author, not by the files in `mods/`: a
/// protected pack loads most of its mods from `libraries` (Arcania keeps 308
/// there, Prism among them) and carries Forge jars its loader skips, so the
/// folder alone reported 120 problems for a pack that runs as shipped. It must
/// not be offered fixes either: the page installs every offered fix by itself.
fn shipped_pack_audit(checked: usize) -> DepAudit {
    DepAudit { checked: checked as u32, issues: vec![] }
}

/// Fabric Loader bundles MixinExtras since 0.15 and answers for its id itself:
/// Lithium asking for «mixinextras» was reported missing on every such build.
const FABRIC_BUNDLES_MIXINEXTRAS: &str = "0.15.0";

fn loader_provides(loader_id: &str, loader_version: Option<&str>, mod_id: &str) -> bool {
    mod_id == "mixinextras"
        && loader_id == "fabric"
        && !loader_version.is_some_and(|v| cmp_version(v, FABRIC_BUNDLES_MIXINEXTRAS) == Ordering::Less)
}

/// The line names what is missing: «нужен мод» about a resource pack sent the
/// player looking for a mod that does not exist.
fn missing_text(kind: &str, title: &str) -> String {
    match kind {
        "resourcepack" => format!("нужен ресурспак «{}», в сборке его нет", title),
        "shader" => format!("нужен шейдер «{}», в сборке его нет", title),
        "datapack" => format!("нужен дата-пак «{}», в сборке его нет", title),
        _ => format!("нужен мод «{}», в сборке его нет", title),
    }
}

fn push_missing(audit: &mut DepAudit, needed_by: String, missing: String, kind: &str, fix: Option<DepNode>, dep: String) {
    if audit.issues.iter().any(|i| i.kind == "missing" && i.detail.contains(&missing)) {
        return;
    }
    audit.issues.push(AuditIssue {
        kind: "missing".into(),
        title: needed_by,
        detail: missing_text(kind, &missing),
        file_name: String::new(),
        fix,
        dep,
        dep_kind: kind.into(),
    });
}

#[cfg(test)]
mod tests {
    use super::{BreakRule, DepNode, LocalMeta, dependents_in, index_of, jar_blockers, known_misses, launch_missing, modrinth_version_ids, other_loader_dep, removed_requirements, retry_dep, switched_off_answers, with_dependents};
    use crate::engine::content::localmeta::LoaderRelations;
    use crate::engine::content::modrinth::ContentEntry;

    #[test]
    fn a_player_removed_dependency_is_not_restored_at_launch() {
        let removed = ["create".to_string()].into_iter().collect();
        let addon = LocalMeta { mod_id: "createaddition".into(), title: "Create Crafts & Additions".into(), requires: vec!["create".into()], ..Default::default() };
        let runs = ["forge".to_string()];
        let missing = launch_missing(&[addon], &runs, "forge", None);
        assert_eq!(removed_requirements(missing, &removed), vec![("create".into(), "Create Crafts & Additions".into())]);
        let create = LocalMeta { mod_id: "create".into(), ..Default::default() };
        let addon = LocalMeta { mod_id: "createaddition".into(), requires: vec!["create".into()], ..Default::default() };
        assert!(removed_requirements(launch_missing(&[addon, create], &runs, "forge", None), &removed).is_empty());
    }

    /// (loader, what the renderer in the build provides) -> whether a lone Indium next to it is read. As in Sodium Plus 2.3.6
    /// (208,627 downloads): Sodium 0.8.7 provides `indium`, and Indium 1.0.35 asks for Sodium 0.5.11 alone.
    #[test]
    fn a_mod_another_one_stands_in_for_asks_for_nothing() {
        let build = |provides: &[&str]| {
            let sodium = LocalMeta { file_name: "sodium.jar".into(), mod_id: "sodium".into(), version: "0.8.7+mc1.21.11".into(), loader: "fabric".into(), provides: provides.iter().map(|s| s.to_string()).collect(), ..Default::default() };
            let mut indium = declared_jar("indium.jar", "indium", "1.0.35+mc1.21", &[], &[]);
            indium.requires = vec!["sodium".into(), "fabric-renderer-api-v1".into()];
            vec![sodium, indium]
        };
        for (loader, provides, read) in [("fabric", &["indium"][..], false), ("quilt", &["indium"][..], false), ("fabric", &[][..], true), ("forge", &["indium"][..], true)] {
            let runs = [loader.to_string()];
            let left = without_left_out(build(provides), &runs);
            assert_eq!(left.iter().any(|m| m.mod_id == "indium"), read, "{loader} {provides:?}");
            assert!(left.iter().any(|m| m.mod_id == "sodium"), "the one that stands in stays");
        }
        let mut pair = build(&["indium"]);
        pair[1].provides = vec!["sodium".into()];
        assert_eq!(without_left_out(pair, &["fabric".to_string()]).len(), 2, "two that name each other: not ours to choose");
    }

    /// Switching a library off: who loses it. Fabric API needed by Sodium Extra and Indium;
    /// a second jar providing the same id keeps it answered; switching the pair off together
    /// asks about nobody but the mods that stay.
    #[test]
    fn switching_a_library_off_names_the_mods_that_need_it() {
        let meta = |file: &str, id: &str, requires: &[&str], provides: &[&str]| LocalMeta {
            file_name: file.into(),
            title: id.into(),
            mod_id: id.into(),
            requires: requires.iter().map(|s| s.to_string()).collect(),
            provides: provides.iter().map(|s| s.to_string()).collect(),
            ..Default::default()
        };
        let api = meta("fabric-api.jar", "fabric-api", &[], &["fabric-api-base"]);
        let extra = meta("sodium-extra.jar", "sodium-extra", &["fabric-api", "sodium"], &[]);
        let sodium = meta("sodium.jar", "sodium", &[], &[]);
        let indium = meta("indium.jar", "indium", &["fabric-api-base"], &[]);
        let old_off = meta("iris.jar", "iris", &["fabric-api"], &[]);
        let locals = vec![api, extra, sodium, indium, old_off];
        let enabled: std::collections::HashSet<String> =
            ["fabric-api.jar", "sodium-extra.jar", "sodium.jar", "indium.jar"].iter().map(|s| s.to_string()).collect();
        let runs = ["fabric".to_string()];
        fn names(r: &super::ModDependents) -> Vec<&str> {
            r.by.iter().map(|b| b.name.as_str()).collect()
        }

        let api_off = dependents_in(&locals, &enabled, &runs, &["fabric-api.jar".into()]);
        assert_eq!(api_off.len(), 1);
        assert_eq!(names(&api_off[0]), vec!["sodium-extra.jar", "indium.jar"], "both the id and a provided id count; a switched-off mod is not asked");

        let leaf = dependents_in(&locals, &enabled, &runs, &["sodium-extra.jar".into()]);
        assert!(leaf.is_empty(), "a mod nobody needs is switched off without a question");

        let together = dependents_in(&locals, &enabled, &runs, &["fabric-api.jar".into(), "sodium-extra.jar".into()]);
        assert_eq!(names(&together[0]), vec!["indium.jar"], "a mod switched off in the same batch is not a dependent");

        let mut twin = locals.clone();
        twin.push(meta("fabric-api-copy.jar", "fabric-api", &[], &["fabric-api-base"]));
        let mut with_twin = enabled.clone();
        with_twin.insert("fabric-api-copy.jar".into());
        assert!(dependents_in(&twin, &with_twin, &runs, &["fabric-api.jar".into()]).is_empty(), "another jar still answers for the id");
    }

    /// Required dependency of a Modrinth version -> whether the audit drops it as another loader's.
    #[test]
    fn a_multi_loader_version_does_not_ask_for_the_other_loaders_libraries() {
        let multi = serde_json::json!({ "loaders": ["fabric", "neoforge", "quilt"] });
        let single = serde_json::json!({ "loaders": ["neoforge"] });
        let none_here = || -> Result<DepNode, String> { Err("нет версии под 1.21.1 · neoforge (есть под 1.21.1)".into()) };
        let offline = || -> Result<DepNode, String> { Err("нет связи (timeout) — https://api.modrinth.com/v2/project/P7dR8mSH/version".into()) };
        let found = || -> Result<DepNode, String> { Ok(DepNode { project_id: "P7dR8mSH".into(), ..Default::default() }) };
        let both = serde_json::json!({ "loaders": ["fabric", "neoforge"] });
        let neo = ["neoforge".to_string()];
        let connector = ["fabric".to_string()];
        type Case<'a> = (&'a serde_json::Value, &'a [String], Result<DepNode, String>, bool, &'a str);
        let cases: [Case; 6] = [
            (&multi, &[], none_here(), true, "31.10: LambDynamicLights on NeoForge offered Fabric API"),
            (&single, &[], none_here(), false, "a NeoForge-only jar really lacks what it asks for"),
            (&multi, &[], offline(), false, "the catalogue did not answer, the dependency may still be real"),
            (&multi, &[], found(), false, "the dependency ships for this build, so it is needed here"),
            (&multi, &connector, none_here(), true, "under Connector quilt is still foreign to the build"),
            (&both, &connector, none_here(), false, "every loader of the jar runs here"),
        ];
        for (version, bridge, picked, want, why) in cases {
            assert_eq!(other_loader_dep(version, &neo, bridge, &picked), want, "{}", why);
        }
    }

    /// Lookup of a missing dependency -> what «Поставить» retries, if anything.
    #[test]
    fn a_retry_is_offered_only_while_the_catalogue_may_still_answer() {
        let found: Result<DepNode, String> = Ok(DepNode { project_id: "baubles".into(), ..Default::default() });
        let cases: [(Result<DepNode, String>, &str, &str); 4] = [
            (
                Err("404 Not Found от https://api.millida.net/v2/launcher/mr/v2/project/Thaumcraft/version".into()),
                "",
                "30.10: Thaumcraft is no Modrinth project, the button ended in this 404",
            ),
            (Err("нет версии под 1.7.10 · forge (есть под 1.20.1)".into()), "", "the project ships nothing for this build"),
            (Err("нет связи (timeout) — https://api.modrinth.com/v2/project/baubles/version".into()), "Baubles", "the catalogue was unreachable, a later click may work"),
            (found, "Baubles", "a resolved fix keeps its project"),
        ];
        for (picked, want, why) in cases {
            assert_eq!(retry_dep(&picked, "Baubles"), want, "{}", why);
        }
    }

    #[test]
    fn the_modrinth_batch_carries_only_modrinth_versions() {
        let entry = |project: &str, version: &str| crate::engine::ContentEntry {
            kind: "mod".into(),
            project_id: project.into(),
            version_id: version.into(),
            ..Default::default()
        };
        let manifest = vec![
            entry("AANobbMI", "uXe0pIaz"),
            entry("millida:sodium", "kk9nyy8do41454zngiz8u1vm"),
            entry("cf:238222", "4712866"),
            entry("P7dR8mSH", ""),
        ];
        assert_eq!(
            modrinth_version_ids(&manifest),
            vec!["uXe0pIaz".to_string()],
            "a catalogue file id or a CurseForge file id in the batch makes Modrinth refuse all fifty ids with 400, and the audit loses every Modrinth dependency of the build"
        );
    }

    fn declared_jar(file: &str, id: &str, version: &str, requires: &[&str], breaks: &[(&str, &str)]) -> LocalMeta {
        LocalMeta {
            kind: "mod".into(),
            file_name: file.into(),
            title: id.into(),
            version: version.into(),
            loader: "fabric".into(),
            mod_id: id.into(),
            requires: requires.iter().map(|s| s.to_string()).collect(),
            breaks: breaks.iter().map(|(id, range)| BreakRule { id: id.to_string(), range: range.to_string() }).collect(),
            ..Default::default()
        }
    }

    /// (incoming jar, the rest of the build) -> (missing ids, clash count). The
    /// FPS mode puts a jar into a build by itself; a blocker it misses is a build
    /// Fabric refuses on the very first start.
    #[test]
    fn a_jar_is_judged_by_what_it_declares() {
        let culling_1201 = declared_jar("moreculling-1.20.1-0.24.6.jar", "moreculling", "1.20.1-0.24.6", &["cloth-config"], &[]);
        let culling_1211 = declared_jar("moreculling-fabric-1.21.1-1.0.10.jar", "moreculling", "1.0.10", &["cloth-config"], &[("sodium", "<=0.6.13")]);
        let sodium_06 = declared_jar("sodium-fabric-0.6.13+mc1.21.1.jar", "sodium", "0.6.13+mc1.21.1", &[], &[]);
        let sodium_07 = declared_jar("sodium-fabric-0.7.0+mc1.21.1.jar", "sodium", "0.7.0+mc1.21.1", &[], &[]);
        let cloth = declared_jar("cloth-config-15.0.140-fabric.jar", "cloth-config", "15.0.140", &[], &[]);
        let mut cloth_by_provides = declared_jar("cloth-config2.jar", "cloth-config2", "11.1.136", &[], &[]);
        cloth_by_provides.provides = vec!["cloth-config".into()];
        let old_guard = declared_jar("oldmod.jar", "oldmod", "1.0", &[], &[("moreculling", "<1.0.0")]);
        let hostile = declared_jar("hostile.jar", "hostile", "1.0", &[], &[("moreculling", "*")]);
        let runs = vec!["fabric".to_string()];
        type Case<'a> = (&'a LocalMeta, Vec<LocalMeta>, Vec<&'a str>, usize, &'a str);
        let cases: Vec<Case> = vec![
            (&culling_1201, vec![], vec!["cloth-config"], 0, "Modrinth lists no dependency for 0.24.6, the jar still needs Cloth Config"),
            (&culling_1201, vec![cloth.clone()], vec![], 0, "the library is in the build: nothing blocks"),
            (&culling_1201, vec![cloth_by_provides], vec![], 0, "a jar that provides the id answers for it"),
            (&culling_1211, vec![cloth.clone(), sodium_06], vec![], 1, "1.0.10 breaks Sodium 0.6.13, the newest Sodium for 1.21.1"),
            (&culling_1211, vec![cloth.clone(), sodium_07], vec![], 0, "a Sodium past the guard is fine: breaks is a version range, not a ban"),
            (&culling_1201, vec![cloth.clone(), old_guard], vec![], 0, "a rule against older versions of the incoming jar does not apply"),
            (&culling_1201, vec![cloth, hostile], vec![], 1, "a mod already in the build that breaks the incoming one blocks it too"),
        ];
        for (incoming, others, missing, clashes, why) in cases {
            let got = jar_blockers(incoming, &others, &runs, "fabric", Some("0.16.10"));
            assert_eq!(got.missing, missing, "{}: missing requirements. Why pinned: {why}", incoming.file_name);
            assert_eq!(got.clashes.len(), clashes, "{}: clashes {:?}. Why pinned: {why}", incoming.file_name, got.clashes);
        }
    }

    fn pinned_jar(file: &str, id: &str, version: &str, needs: &[(&str, &str)]) -> LocalMeta {
        let mut jar = declared_jar(file, id, version, &[], &[]);
        jar.relations = vec![LoaderRelations {
            loader: "fabric".into(),
            require_ranges: needs.iter().map(|(id, range)| BreakRule { id: id.to_string(), range: range.to_string() }).collect(),
            ..Default::default()
        }];
        jar
    }

    /// (incoming jar, the rest of the build) -> files whose version requirement
    /// is not met. Ranges and versions are the ones published for Minecraft
    /// 26.3 on 12.11.2026. A missed clash is a build Fabric refuses to start; a
    /// false one refuses a mod that would have worked.
    #[test]
    fn a_jar_is_placed_only_next_to_the_versions_it_and_its_neighbours_ask_for() {
        let sodium = |v: &str| pinned_jar(&format!("sodium-fabric-{v}.jar"), "sodium", v, &[]);
        let reeses = |v: &str, needs: &str| pinned_jar(&format!("reeses-{v}.jar"), "reeses-sodium-options", v, &[("sodium", needs)]);
        let bbe = |v: &str, needs: &str| pinned_jar(&format!("bbe-{v}.jar"), "betterblockentities", v, &[("sodium", needs)]);
        let extra = pinned_jar("sodium-extra-0.9.4.jar", "sodium-extra", "0.9.4+mc26.3", &[("sodium", ">=0.9.2+mc26.3")]);
        let mut fork = pinned_jar("fork.jar", "sodium-fork", "1.0.0", &[]);
        fork.provides = vec!["sodium".into()];
        let mut forge_addon = reeses("2.2.5+mc26.3", "=0.9.2+mc26.3");
        forge_addon.loader = "forge".into();
        let beta5 = "0.9.3-beta.5+mc26.3";
        let runs = vec!["fabric".to_string()];
        type Case<'a> = (LocalMeta, Vec<LocalMeta>, Vec<&'a str>, &'a str);
        let cases: Vec<Case> = vec![
            (reeses("2.2.5+mc26.3", "=0.9.2+mc26.3"), vec![sodium(beta5)], vec!["reeses-2.2.5+mc26.3.jar"], "the newest release of the addon takes Sodium 0.9.2 alone, and Modrinth still lists it for 26.3"),
            (reeses("2.2.6-beta.4+mc26.3", "=0.9.3-beta.5+mc26.3"), vec![sodium(beta5)], vec![], "the beta of the addon built for this very Sodium beta"),
            (reeses("2.2.6-beta.3+mc26.3", "=0.9.3-beta.4+mc26.3"), vec![sodium(beta5)], vec!["reeses-2.2.6-beta.3+mc26.3.jar"], "one beta is not another: the pin is exact"),
            (sodium(beta5), vec![reeses("2.2.6-beta.1+mc26.3", "=0.9.3-beta.1+mc26.3")], vec!["reeses-2.2.6-beta.1+mc26.3.jar"], "an update of Sodium is judged by the addons already in the build"),
            (sodium(beta5), vec![sodium("0.9.3-beta.1+mc26.3"), reeses("2.2.6-beta.4+mc26.3", "=0.9.3-beta.5+mc26.3")], vec![], "the old file of the same mod is the one being replaced"),
            (bbe("1.4.1+mc26.3", ">=0.9.3-beta.3"), vec![sodium("0.9.2+mc26.3")], vec!["bbe-1.4.1+mc26.3.jar"], "the newest BBE release needs a Sodium beta, the build has the release before it"),
            (bbe("1.4.0+mc26.3", ">=0.9.2-beta.2"), vec![sodium("0.9.2+mc26.3")], vec![], "a release is past its own betas"),
            (bbe("1.4.1+mc26.3", ">=0.9.3-beta.3"), vec![sodium(beta5)], vec![], "a later beta clears a floor set at an earlier one"),
            (sodium(beta5), vec![extra], vec![], "an open floor takes every later version"),
            (reeses("1.0.0", "0.9.x"), vec![sodium(beta5)], vec![], "a wildcard is left to the loader: an unread range never refuses an install"),
            (reeses("1.0.0", "^0.8.0"), vec![sodium(beta5)], vec![], "the same for a caret"),
            (reeses("1.0.0", "*"), vec![sodium(beta5)], vec![], "any version"),
            (reeses("2.2.5+mc26.3", "=0.9.2+mc26.3"), vec![fork], vec![], "a jar that only provides the id has a version of its own"),
            (reeses("2.2.5+mc26.3", "=0.9.2+mc26.3"), vec![sodium("${version}")], vec![], "a version the build tool never filled in cannot be compared"),
            (forge_addon, vec![sodium(beta5)], vec![], "a jar the build cannot load asks nothing of it"),
        ];
        for (incoming, others, want, why) in cases {
            let got = version_clashes(&incoming, &others, &runs);
            let by: Vec<&str> = got.iter().map(|c| c.by.as_str()).collect();
            assert_eq!(by, want, "{} next to {:?}. Why pinned: {why}", incoming.file_name, others.iter().map(|o| o.file_name.as_str()).collect::<Vec<_>>());
        }
    }

    /// (a, b) -> order. Loaders rank a pre-release below its release, and an
    /// exact pin on one beta takes no other: both hang on this order.
    #[test]
    fn a_pre_release_sorts_below_its_release() {
        let cases: [(&str, &str, Ordering, &str); 9] = [
            ("0.9.3-beta.5", "0.9.3", Ordering::Less, "a beta comes before the release it leads to"),
            ("0.9.2", "0.9.3-alpha.1", Ordering::Less, "the core number still decides first"),
            ("0.9.3-beta.5", "0.9.3-beta.4", Ordering::Greater, "betas are ordered by their number"),
            ("0.9.3-beta.10", "0.9.3-beta.9", Ordering::Greater, "by value, not by spelling"),
            ("0.9.3-beta.1", "0.9.3-alpha.1", Ordering::Greater, "channels in their own order"),
            ("0.9.3-rc.1", "0.9.3-beta.9", Ordering::Greater, "a release candidate is past every beta"),
            ("0.9.3-beta.5+mc26.3", "0.9.3-beta.5", Ordering::Equal, "build metadata is not part of the order"),
            ("3.4.0-fabric", "3.4.0", Ordering::Equal, "a loader flavour in the tail is not a pre-release"),
            ("1.21-4.6", "1.21-4.5", Ordering::Greater, "a mod version after the game version keeps its numeric reading"),
        ];
        for (a, b, want, why) in cases {
            assert_eq!(cmp_version(a, b), want, "{a} against {b}: {why}");
            assert_eq!(cmp_version(b, a), want.reverse(), "{b} against {a}: the order must hold both ways. {why}");
        }
    }

    /// 40a716, 23.12.2026: Sodium was switched off by the crash window, and the next start failed on
    /// Reese's Sodium Options asking for it. (mod switched off) -> everything that goes off with it.
    #[test]
    fn a_mod_goes_off_together_with_those_that_cannot_load_without_it() {
        let runs = ["fabric".to_string()];
        let build = [
            declared_jar("sodium.jar", "sodium", "0.8.13", &[], &[]),
            declared_jar("sodium-extra.jar", "sodium-extra", "1", &["sodium"], &[]),
            declared_jar("extra-addon.jar", "extra-addon", "1", &["sodium-extra"], &[]),
            declared_jar("lithium.jar", "lithium", "1", &[], &[]),
            declared_jar("millida-mod-fabric-1.21.1-0.3.36.jar", "millida", "0.3.36", &["sodium"], &[]),
        ];
        let on: std::collections::HashSet<String> = build.iter().map(|m| m.file_name.clone()).collect();
        let cases: [(&str, &[&str], &str); 3] = [
            ("sodium.jar", &["sodium.jar", "sodium-extra.jar", "extra-addon.jar"], "the chain goes with it, our own mod does not"),
            ("sodium-extra.jar", &["sodium-extra.jar", "extra-addon.jar"], "what it needs itself stays"),
            ("lithium.jar", &["lithium.jar"], "nobody needs it"),
        ];
        for (file, want, why) in cases {
            assert_eq!(with_dependents(&build, &on, &runs, file), want, "{why}");
        }
        let mut without_extra = on.clone();
        without_extra.remove("sodium-extra.jar");
        assert_eq!(with_dependents(&build, &without_extra, &runs, "sodium.jar"), ["sodium.jar"], "a mod already off is not touched");
        let twin = [build[0].clone(), LocalMeta { file_name: "sodium-new.jar".into(), ..build[0].clone() }, build[1].clone()];
        let on: std::collections::HashSet<String> = twin.iter().map(|m| m.file_name.clone()).collect();
        assert_eq!(with_dependents(&twin, &on, &runs, "sodium.jar"), ["sodium.jar"], "a duplicate goes alone: the other copy answers");
    }

    #[test]
    fn a_needed_mod_lying_switched_off_comes_back() {
        let runs = ["fabric".to_string()];
        let ask = |id: &str| vec![(id.to_string(), "Asking mod".to_string())];
        let old = declared_jar("sodium-old.jar", "sodium", "0.6.0", &[], &[]);
        let new = declared_jar("sodium-new.jar", "sodium", "0.8.13", &[], &[]);
        let mut forge = declared_jar("sodium-forge.jar", "sodium", "0.8.13", &[], &[]);
        forge.loader = "forge".into();
        let mut other_game = declared_jar("sodium-1.20.jar", "sodium", "0.8.13", &[], &[]);
        other_game.relations = vec![LoaderRelations { loader: "fabric".into(), game_range: "1.20.1".into(), ..Default::default() }];
        let mut create = declared_jar("create.jar", "create", "6", &[], &[]);
        create.provides = vec!["flywheel".into()];
        let mut api = declared_jar("fabric-api.jar", "fabric-api", "0.92", &[], &[]);
        api.provides = vec!["fabric-rendering-v1".into()];
        let none = std::collections::BTreeSet::new();
        let left_off: std::collections::BTreeSet<String> = ["sodium".to_string()].into();
        let any = std::collections::HashMap::new();
        let newer: std::collections::HashMap<String, String> = [("sodium".to_string(), ">=0.8".to_string())].into();
        let files = |id: &str, off: &[LocalMeta], kept: &std::collections::BTreeSet<String>, ranges: &std::collections::HashMap<String, String>| -> Vec<String> {
            switched_off_answers(&ask(id), off, &runs, "1.21.1", kept, ranges).into_iter().map(|(_, file)| file).collect()
        };
        assert_eq!(files("sodium", &[old.clone(), new.clone()], &none, &newer), ["sodium-new.jar"], "the copy of the version asked for");
        assert_eq!(files("sodium", std::slice::from_ref(&old), &none, &newer), ["sodium-old.jar"], "the only copy: its version is judged next");
        assert!(files("sodium", std::slice::from_ref(&new), &left_off, &any).is_empty(), "the player chose to leave it off");
        assert!(files("sodium", &[forge, other_game], &none, &any).is_empty(), "a jar for another loader or game would not load");
        assert!(files("flywheel", &[create], &none, &any).is_empty(), "a whole mod is not switched on for a library inside it");
        assert_eq!(files("fabric-rendering-v1", &[api], &none, &any), ["fabric-api.jar"], "a module of Fabric API is Fabric API");
    }

    /// A jar deleted in the folder by hand leaves its entry behind, and the mod then counted as there.
    #[test]
    fn an_entry_without_its_file_does_not_stand_for_the_mod() {
        let entry = |file: &str, id: &str, title: &str| ContentEntry { kind: "mod".into(), file_name: file.into(), project_id: id.into(), title: title.into(), ..Default::default() };
        let manifest = || vec![entry("sodium.jar", "AANobbMI", "Sodium"), entry("iris.jar", "YL57xq9U", "Iris Shaders")];
        let locals = || vec![declared_jar("sodium.jar", "sodium", "0.8.13", &[], &[]), declared_jar("iris.jar", "iris", "1.8", &[], &[])];
        let folder: std::collections::HashSet<String> = ["iris.jar".to_string()].into();
        let idx = index_of(manifest(), locals(), &folder);
        assert!(!idx.has("AANobbMI", "Sodium") && !idx.has("sodium", ""), "the file is gone");
        assert!(idx.has("YL57xq9U", "Iris Shaders") && idx.has("iris", ""));
    }

    /// The launch looks for exactly what the enabled mods require and nothing in the build answers
    /// for: a library bundled inside another jar, the loader itself and Fabric Loader's own
    /// MixinExtras are not missing, and a requirement asked for twice is looked for once.
    #[test]
    fn a_launch_looks_only_for_what_nothing_in_the_build_answers_for() {
        let runs = vec!["fabric".to_string()];
        let culling = declared_jar("moreculling.jar", "moreculling", "1.0", &["cloth-config", "fabric-api", "minecraft", "mixinextras"], &[]);
        let lithium = declared_jar("lithium.jar", "lithium", "0.15", &["fabric-api", "mixinextras"], &[]);
        let mut api = declared_jar("fabric-api.jar", "fabric-api", "0.92", &[], &[]);
        api.provides = vec!["fabric-rendering-v1".into()];
        let needs_module = declared_jar("x.jar", "x", "1", &["fabric-rendering-v1"], &[]);
        let missing = |locals: &[LocalMeta], lv: Option<&str>| -> Vec<String> {
            launch_missing(locals, &runs, "fabric", lv).into_iter().map(|(id, _)| id).collect()
        };
        assert_eq!(missing(&[culling.clone(), lithium.clone()], Some("0.16.10")), vec!["cloth-config", "fabric-api"], "each id once, the game and the loader left out");
        assert_eq!(missing(&[culling.clone(), lithium.clone()], Some("0.14.21")), vec!["cloth-config", "fabric-api", "mixinextras"], "Fabric Loader older than 0.15 does not bundle MixinExtras");
        assert_eq!(missing(&[culling.clone(), lithium, api.clone(), needs_module], Some("0.16.10")), vec!["cloth-config"], "a module inside Fabric API answers for itself");
        let (id, by) = launch_missing(&[culling], &runs, "fabric", None).remove(0);
        assert_eq!((id.as_str(), by.as_str()), ("cloth-config", "moreculling"), "the player hears which mod asked for it");
        assert!(missing(&[api], None).is_empty(), "a complete build costs no lookup at all");
    }

    /// 24.12.2026: `fabric-api-base` was looked for in vain on 410 computers in three days. (build,
    /// loaders it runs) -> what is really missing.
    #[test]
    fn fabric_api_and_its_forge_port_answer_for_their_modules() {
        let asks = |ids: &[&str]| declared_jar("asks.jar", "asks", "1", ids, &[]);
        let missing = |locals: &[LocalMeta], runs: &[&str]| -> Vec<String> {
            let runs: Vec<String> = runs.iter().map(|s| s.to_string()).collect();
            launch_missing(locals, &runs, &runs[0], Some("0.16.10")).into_iter().map(|(id, _)| id).collect()
        };
        let mut port = declared_jar("forgified.jar", "fabric_api", "0.92", &[], &[]);
        port.loader = "forge".into();
        port.provides = vec!["fabric_api_base".into(), "fabric_rendering_v1".into()];
        let mut cloth = declared_jar("cloth.jar", "cloth_config", "11", &[], &[]);
        cloth.loader = "forge".into();
        let wants = asks(&["fabric-api-base", "fabric-rendering-v1", "cloth-config2", "fabric-api"]);
        assert!(missing(&[wants.clone(), port, cloth.clone()], &["forge", "fabric"]).is_empty(), "a Forge id cannot hold a dash");
        assert_eq!(missing(&[wants, cloth], &["fabric"]), ["fabric-api", "cloth-config2"], "without a bridge ids are ids, and three modules are one API");
        let api = declared_jar("fabric-api.jar", "fabric-api", "0.150", &[], &[]);
        assert_eq!(missing(&[asks(&["fabric-resource-loader-v0"]), api], &["fabric"]), ["fabric-resource-loader-v0"], "the API is there and has no such module: another API will not help");
        assert_eq!(missing(&[asks(&["fabric-permissions-api-v0"])], &["fabric"]), ["fabric-permissions-api-v0"], "a mod of its own");
        assert!(missing(&[asks(&["Waila"]), declared_jar("w.jar", "waila", "1", &[], &[])], &["fabric"]).is_empty(), "the case is not told apart");
    }

    /// (files leaving the build, who must be named, why). A removal warns only about mods that
    /// lose the last jar answering for something they require.
    #[test]
    fn removing_a_mod_names_exactly_the_mods_left_without_it() {
        let runs = ["fabric".to_string()];
        let mut api = declared_jar("fabric-api.jar", "fabric-api", "0.92", &[], &[]);
        api.provides = vec!["fabric-rendering-v1".into()];
        let cloth = declared_jar("cloth.jar", "cloth-config", "15", &["fabric-api"], &[]);
        let culling = declared_jar("culling.jar", "moreculling", "1.0", &["cloth-config", "fabric-api"], &[]);
        let module_user = declared_jar("x.jar", "x", "1", &["fabric-rendering-v1"], &[]);
        let lonely = declared_jar("lonely.jar", "lonely", "1", &[], &[]);
        let cloth_copy = declared_jar("cloth-copy.jar", "cloth-config", "15", &["fabric-api"], &[]);
        let mut forge_only = declared_jar("forge-only.jar", "fo", "1", &["cloth-config"], &[]);
        forge_only.loader = "forge".into();
        let build = [api, cloth.clone(), culling, module_user, lonely];
        // The titles the warning names: every mod left without something it requires, once.
        let names = |locals: &[LocalMeta], leaving: &[&str]| -> Vec<String> {
            let enabled: std::collections::HashSet<String> = locals.iter().map(|m| m.file_name.clone()).collect();
            let leaving: Vec<String> = leaving.iter().map(|s| s.to_string()).collect();
            let mut out: Vec<String> = vec![];
            for b in dependents_in(locals, &enabled, &runs, &leaving).into_iter().flat_map(|d| d.by) {
                if !out.contains(&b.title) {
                    out.push(b.title);
                }
            }
            out
        };

        let cases: [(&[&str], &[&str], &str); 5] = [
            (&["fabric-api.jar"], &["cloth-config", "moreculling", "x"], "a module provided by the jar counts as the jar"),
            (&["cloth.jar"], &["moreculling"], "only the mods that require it"),
            (&["lonely.jar"], &[], "nobody needs it: no extra window"),
            (&["cloth.jar", "culling.jar"], &[], "a dependent leaving in the same batch is not warned about"),
            (&["missing.jar"], &[], "a file the build does not have changes nothing"),
        ];
        for (leaving, want, why) in cases {
            assert_eq!(names(&build, leaving), want.iter().map(|s| s.to_string()).collect::<Vec<_>>(), "{leaving:?}: {why}");
        }

        let with_copy = [cloth.clone(), cloth_copy, declared_jar("culling.jar", "moreculling", "1.0", &["cloth-config"], &[])];
        assert!(names(&with_copy, &["cloth.jar"]).is_empty(), "another jar with the same mod id still answers for it");
        assert!(names(&[cloth, forge_only], &["cloth.jar"]).is_empty(), "a jar for another loader never loads, so it loses nothing");
    }

    #[test]
    fn a_dependency_not_found_is_not_looked_for_again_until_the_mods_change() {
        let record = serde_json::json!({"key": "k1", "at": 1000, "ids": ["ghostlib"]});
        assert!(known_misses(&record, "k1", 1000 + 3600).contains("ghostlib"), "same mods, within the day: skipped");
        assert!(known_misses(&record, "k2", 1000 + 3600).is_empty(), "the mods changed: asked again");
        assert!(known_misses(&record, "k1", 1000 + 25 * 3600).is_empty(), "a day later: asked again");
        assert!(known_misses(&serde_json::Value::Null, "k1", 0).is_empty());
    }

    #[test]
    fn the_audit_says_what_the_loader_would() {
        let game = |mut m: LocalMeta, loader: &str, range: &str| {
            m.loader = loader.into();
            m.relations = vec![LoaderRelations { loader: loader.into(), game_range: range.into(), breaks: m.breaks.clone(), ..Default::default() }];
            m
        };
        let sodium = declared_jar("sodium.jar", "sodium", "0.6.13", &[], &[]);
        let refuses = declared_jar("culling.jar", "moreculling", "1.0.10", &[], &[("sodium", "<=0.6.13")]);
        let cleared = declared_jar("culling.jar", "moreculling", "1.0.10", &[], &[("sodium", "<0.6.0")]);
        let itself = declared_jar("fork.jar", "fork", "1.0", &[], &[("fork", "*")]);
        let forge = game(declared_jar("create.jar", "create", "6.0", &[], &[]), "forge", "");
        let jei = game(declared_jar("jei.jar", "jei", "19.21", &[], &[]), "neoforge", "[1.21,1.21.1)");
        let old_game = game(declared_jar("old.jar", "old", "1.0", &[], &[]), "fabric", "1.20.1");
        let legacy = LocalMeta { loader: "forge".into(), mc: "1.12".into(), ..declared_jar("mantle.jar", "mantle", "1.3", &[], &[]) };
        // (enabled mods, loader, game, kinds of issues, why)
        type Case<'a> = (&'a [&'a LocalMeta], &'a str, &'a str, &'a [&'a str], &'a str);
        let cases: [Case; 9] = [
            (&[&refuses, &sodium], "fabric", "1.21.1", &["conflict"], "both are on"),
            (&[&refuses], "fabric", "1.21.1", &[], "the refused mod is switched off"),
            (&[&cleared, &sodium], "fabric", "1.21.1", &[], "only older versions are refused"),
            (&[&itself], "fabric", "1.21.1", &[], "a mod does not clash with itself"),
            (&[&forge], "fabric", "1.21.1", &["loader"], "a Forge jar on Fabric"),
            (&[&forge], "forge", "1.20.1", &[], "its own loader"),
            (&[&jei], "neoforge", "1.21.1", &[], "NeoForge runs mods of 1.21 on 1.21.1"),
            (&[&old_game], "fabric", "1.21.1", &["version"], "the loader refuses it"),
            (&[&legacy], "forge", "1.12.2", &[], "mcversion of mcmod.info stops nobody"),
        ];
        for (mods, loader, game, want, why) in cases {
            let on: Vec<LocalMeta> = mods.iter().map(|m| (*m).clone()).collect();
            let got = super::jar_issues(&on, &[loader.to_string()], loader, game);
            assert_eq!(got.iter().map(|i| i.kind.as_str()).collect::<Vec<_>>(), want, "{why}");
        }
    }

    #[test]
    fn a_jar_for_another_loader_is_a_blocker_by_itself() {
        let mut forge_only = declared_jar("create-1.20.1-6.0.jar", "create", "6.0", &["flywheel"], &[]);
        forge_only.loader = "forge".into();
        let got = jar_blockers(&forge_only, &[], &["fabric".to_string()], "fabric", None);
        assert!(got.missing.is_empty(), "the requirements of a foreign jar describe another game and must not be installed");
        assert_eq!(got.clashes.len(), 1, "a Forge jar on Fabric never loads, the mode must not keep it");
    }

    /// (loader, loader version, mod id) -> satisfied by the loader itself.
    #[test]
    fn a_catalogue_pack_is_audited_as_shipped() {
        let cases: [(serde_json::Value, bool, &str); 4] = [
            (serde_json::json!({ "catalogPackSlug": "arcania" }), true, "Arcania 27.09: «Проблем: 120» for a pack that starts as shipped, and Check installed the «fixes» into it"),
            (serde_json::json!({ "catalogPackSlug": "" }), false, "an empty slug is not a catalogue pack"),
            (serde_json::json!({}), false, "a player's own build keeps the full audit"),
            (serde_json::json!({ "catalogPackSlug": null }), false, "a cleared slug is not a catalogue pack"),
        ];
        for (settings, want, why) in cases {
            assert_eq!(catalog_pack_settings(&settings), want, "{}", why);
        }
        let audit = shipped_pack_audit(291);
        assert!(audit.issues.is_empty(), "a shipped pack reports nothing the player is asked to fix or install");
        assert_eq!(audit.checked, 291, "the page still says how many files were looked at");
    }

    #[test]
    fn loader_bundled_libraries_are_not_missing() {
        let cases: [(&str, Option<&str>, &str, bool, &str); 6] = [
            ("fabric", None, "mixinextras", true, "latest Fabric Loader bundles MixinExtras"),
            ("fabric", Some("0.19.5"), "mixinextras", true, "the player's loader, Lithium must not ask for it"),
            ("fabric", Some("0.15.0"), "mixinextras", true, "first loader that bundles it"),
            ("fabric", Some("0.14.25"), "mixinextras", false, "older loaders really need the mod"),
            ("forge", None, "mixinextras", false, "not claimed for other loaders"),
            ("fabric", None, "cloth-config", false, "ordinary dependencies stay dependencies"),
        ];
        for (loader, ver, id, want, why) in cases {
            assert_eq!(super::loader_provides(loader, ver, id), want, "{} {:?} {}: {}", loader, ver, id, why);
        }
    }

    use super::*;
    use serde_json::json;

    /// Real `breaks` entries pulled from Simple Voice Chat and More Culling: both
    /// only guard against an OLD Fabric API, so installing the current one (well
    /// above either floor) must not be reported as a conflict.
    #[test]
    fn breaks_range_only_flags_the_version_it_actually_covers() {
        assert!(
            !version_satisfies("0.155.2+26.1.2", "<0.144.3+26.1"),
            "Simple Voice Chat's guard: a newer Fabric API clears it, no conflict"
        );
        assert!(
            !version_satisfies("0.155.2+26.1.2", "<=0.145.2"),
            "More Culling's guard: same story"
        );
        assert!(
            version_satisfies("0.140.0+26.1", "<0.144.3+26.1"),
            "an actually old Fabric API still trips the same guard"
        );
        assert!(version_satisfies("1.0.0", "*"), "no range means always incompatible");
        assert!(version_satisfies("1.0.0", ""), "an empty range reads the same as *");
        assert!(version_satisfies("2.0.0", ">=1.5.0"));
        assert!(!version_satisfies("1.0.0", ">=1.5.0"));
        assert!(version_satisfies("1.5.0", ">=1.0.0 <2.0.0"), "space-separated clauses AND together");
        assert!(!version_satisfies("2.0.0", ">=1.0.0 <2.0.0"));
        assert!(version_satisfies("1.2.3", "^1.0.0"), "an unparsed operator is treated as still matching");
    }

    /// Installed version, what another mod asks -> met or not. Every pair is from telemetry of
    /// 19-26.12.2026: the first five were refused while the game takes them.
    #[test]
    fn a_game_version_before_the_dash_is_compared_whole() {
        let cases: [(&str, &str, bool); 12] = [
            ("1.21.1-3.9.6", ">=1.21-2.29.0", true),
            ("1.21.1-3.9.7", ">=1.21-3.2.3", true),
            ("1.16.4-53.3", ">=1.16-42", true),
            ("1.19.2-3.0.0.6", ">=1.19-3.0.0.3", true),
            ("1.18.1-3.0.0.2", ">=1.18-3.0.0.1", true),
            ("1.21.1-2.28.0", ">=1.21.1-2.29.0", false),
            ("1.21-2.28.0", ">=1.21-2.29.0", false),
            ("1.20.1-9.9.9", ">=1.21-2.29.0", false),
            ("2.14.11", ">=2.14.22", false),
            ("1.21.0-2.29.0", ">=1.21-2.29.0", true),
            ("0.9.3-beta.5", ">=0.9.3", false),
            ("3.4.0-fabric", ">=3.4.0", true),
        ];
        for (version, range, met) in cases {
            assert_eq!(version_satisfies(version, range), met, "{version} for {range}");
        }
    }

    #[test]
    fn a_jar_without_a_version_is_not_refused_for_it() {
        for v in ["0.0.0+forge", "0.0.0+neoforge", "0.0NONE", "${file.jarVersion}", ""] {
            assert!(!version_known(v), "{v}");
        }
        for v in ["0.0.1", "0.5.11", "1.20.1-3.8.2"] {
            assert!(version_known(v), "{v}");
        }
    }

    /// Installed version, NeoForge `incompatible` range -> whether the guard trips.
    #[test]
    fn maven_incompatibility_ranges_flag_only_the_versions_inside() {
        let cases: [(&str, &str, bool, &str); 9] = [
            ("2.2.0+1.21.1+neoforge", "[,2.1.0)", false, "31.10: Inventory Particles only bars Inventory Interactions before 2.1.0"),
            ("1.3.4", "[0,1.3.0)", false, "31.10: Supplementaries only bars Farmer's Delight before 1.3.0"),
            ("1.13.11", "(,1.13.3]", false, "30.10: Cristel Lib only bars old Towns and Towers, 1.13.11 was refused at install"),
            ("1.13.3", "(,1.13.3]", true, "the upper bound is inclusive"),
            ("0.8.13", "[, 0.8.0)", false, "30.10: More Culling only bars Sodium before 0.8, the space in the range must not matter"),
            ("0.7.9", "[, 0.8.0)", true, "an old Sodium still trips the guard"),
            ("2.5", "[1.0,2.0),[3.0,)", false, "between two barred ranges"),
            ("3.1", "[1.0,2.0),[3.0,)", true, "the second alternative counts too"),
            ("1.0", "[0,)", true, "an open range bars every version"),
        ];
        for (version, range, trips, why) in cases {
            assert_eq!(version_satisfies(version, range), trips, "{} in {}: {}", version, range, why);
        }
    }

    /// вход -> вердикт. A mod id read out of a jar has to reach the right catalog
    /// project, or the audit reports "нужен мод «fabric»" with no button to press
    /// — which is what "лаунчер предлагает докачать, но ничего не докачивает"
    /// looked like from the player's side.
    #[test]
    fn declared_mod_ids_reach_their_catalog_project() {
        let cases: [(&str, &str, &str); 16] = [
            ("supermartijn642corelib", "supermartijn642s-core-lib", "the crash window answered 404: Modrinth search finds nothing by this id"),
            ("supermartijn642configlib", "supermartijn642s-config-lib", "the second library of the same author, named the same way"),
            ("fabric", "fabric-api", "самая частая зависимость вообще: на Modrinth нет проекта «fabric»"),
            ("architectury", "architectury-api", "то же самое у второй по частоте библиотеки"),
            ("ritchiesprojectilelib", "rpl", "Create Big Cannons: поиск по id не находит Ritchie's Projectile Library, его slug — rpl"),
            ("roughlyenoughitems", "rei", "id и slug разошлись исторически"),
            ("cloth-config", "cloth-config", "совпадающие id проходят насквозь"),
            ("sodium", "sodium", "неизвестный id — сам себе slug, иначе таблица стала бы белым списком"),
            ("tacz", "timeless-and-classics-zero", "по id такого проекта нет, и окно вело на пустую страницу"),
            ("CodeChickenLib", "codechicken-lib", "на 1.7.10 тот же мод пишет id с большими буквами"),
            ("voicechat_api", "simple-voice-chat", "API голосового чата лежит внутри самого мода"),
            ("farmersdelight", "farmers-delight", "26.12: 1 421 players a week needed it, none got it"),
            ("fabric-api-base", "fabric-api", "a piece of Fabric API is not published on its own"),
            ("fabric-resource-loader-v0", "fabric-api", "the same for a versioned piece"),
            ("fabric-language-kotlin", "fabric-language-kotlin", "a mod of its own, not a piece"),
            ("fabric-permissions-api-v0", "fabric-permissions-api-v0", "only sounds like a piece of Fabric API"),
        ];
        for (id, want, why) in cases {
            assert_eq!(catalog_slug(id), want, "«{id}» обязан вести на «{want}». Зачем случай закреплён: {why}");
        }
    }

    /// input -> verdict. Embedded libraries and tools are already inside the jar:
    /// installing them separately duplicates classes and breaks the game.
    #[test]
    fn only_real_relations_become_installs() {
        assert_eq!(mr_relation("required"), "required");
        assert_eq!(mr_relation("optional"), "optional");
        assert_eq!(mr_relation("incompatible"), "incompatible");
        assert_eq!(mr_relation("embedded"), "skip", "embedded code ships inside the jar");
        assert_eq!(cf_relation(3), "required");
        assert_eq!(cf_relation(2), "optional");
        assert_eq!(cf_relation(5), "incompatible");
        assert_eq!(cf_relation(1), "skip", "relationType 1 is an embedded library");
        assert_eq!(cf_relation(4), "skip", "relationType 4 is a tool, not a dependency");
    }

    #[test]
    fn reads_dependencies_from_both_catalogs() {
        let mr = json!({ "dependencies": [
            { "project_id": "9s6osm5g", "dependency_type": "required", "version_id": "abc" },
            { "project_id": "x", "dependency_type": "embedded" },
            { "project_id": "", "dependency_type": "required" },
        ]});
        let got = mr_deps(&mr);
        assert_eq!(got.len(), 1, "only the real required dependency survives");
        assert_eq!(got[0].project_id, "9s6osm5g");
        assert_eq!(got[0].version_id, "abc");

        let cf = json!({ "dependencies": [
            { "modId": 306612, "relationType": 3 },
            { "modId": 238222, "relationType": 4 },
        ]});
        let got = cf_deps(&cf);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].project_id, "cf:306612", "CurseForge ids keep their prefix");
    }

    /// The same mod under two catalogs must count as installed once, or every
    /// install would offer its Modrinth twin again.
    #[test]
    fn installed_matches_by_id_title_and_mod_id() {
        let mut idx = Installed::default();
        idx.ids.insert("cf:306612".into());
        idx.titles.insert("clothconfigapi".into());
        idx.mod_ids.insert("fabric-api".into());

        assert!(idx.has("cf:306612", ""));
        assert!(idx.has("some-modrinth-id", "Cloth Config API"), "same mod from the other catalog");
        assert!(idx.has("fabric-api", ""), "matched by the id declared inside the jar");
        assert!(!idx.has("sodium", "Sodium"));
    }

    /// (dependency as a catalog names it) -> already in the build. UniMixins
    /// registers gtnhmixins and spongemixins itself; a second provider of the
    /// same mod id is a FML 1.7.10 refusal to start (OneBlock, 28.09.2026).
    #[test]
    fn a_dependency_a_composite_jar_already_registers_is_not_installed_again() {
        let mut idx = Installed::default();
        idx.titles.insert("unimixins".into());
        for id in ["unimixins", "spongemixins", "gtnhmixins", "mixinbooterlegacy"] {
            idx.mod_ids.insert(id.into());
        }
        let cases: [(&str, &str, bool, &str); 5] = [
            ("cf:1026046", "GTNHMixins", true, "CurseForge GTNHMixins is the module UniMixins already registers"),
            ("mr-sponge", "SpongeMixins", true, "SpongeMixins is inside UniMixins too"),
            ("mr-booter", "MixinBooterLegacy", true, "and so is MixinBooterLegacy"),
            ("mr-hodge", "Hodgepodge", false, "a mod the build does not have is still installed"),
            ("mr-empty", "", false, "an empty title matches nothing"),
        ];
        for (pid, title, want, why) in cases {
            assert_eq!(idx.has(pid, title), want, "{pid} «{title}»: {why}");
        }
    }

    #[test]
    fn loader_mismatch_lets_quilt_load_fabric() {
        assert!(loader_mismatch("forge", "fabric"));
        assert!(!loader_mismatch("fabric", "quilt"), "Quilt loads Fabric mods");
        assert!(!loader_mismatch("fabric", "fabric"));
        assert!(!loader_mismatch("fabric", "vanilla"), "a vanilla build judges nothing");
        assert!(!loader_mismatch("", "forge"));
    }

    /// Support ticket 28.08.2026: Collective ships ONE jar for Fabric, Forge and
    /// NeoForge, no NeoForge-only build of it exists, and the launcher labelled
    /// it `fabric` and refused it on a NeoForge build.
    #[test]
    fn multi_loader_file_fits_every_loader_it_declares() {
        let all = ["fabric".to_string(), "forge".to_string(), "neoforge".to_string()];
        let neoforge = ["neoforge".to_string()];
        let fabric = ["fabric".to_string()];
        assert!(!loaders_mismatch(&all, &neoforge), "author supports NeoForge in the same file");
        assert!(!loaders_mismatch(&all, &fabric));
        assert!(loaders_mismatch(&fabric, &neoforge), "a Fabric-only file is still foreign");
        assert!(!loaders_mismatch(&[], &neoforge), "a file we could not read judges nothing");
    }

    #[test]
    fn the_game_version_comes_from_the_manifest_the_build_reads() {
        let portals = LocalMeta { mc: "1.19.3".into(), ..jar(&["fabric", "forge"], &[("fabric", &[]), ("forge", &[])]) };
        let fabric_only = LocalMeta { mc: "1.19.3".into(), ..jar(&["fabric"], &[("fabric", &[])]) };
        let with_mcmod = LocalMeta { mc: "1.19.3".into(), ..jar(&["fabric", "forge"], &[("fabric", &[])]) };
        type Case<'a> = (&'a LocalMeta, &'a [&'a str], &'a str, &'a str);
        let cases: [Case; 5] = [
            (&portals, &["forge"], "", "Immersive Portals 3.0.7 for Forge 1.20.1 keeps an old fabric.mod.json that says 1.19.3"),
            (&portals, &["forge", "fabric"], "", "with Sinytra Connector the jar is still loaded as a Forge mod"),
            (&portals, &["fabric"], "1.19.3", "a Fabric build reads exactly this manifest"),
            (&fabric_only, &["forge"], "1.19.3", "a foreign file keeps what it says"),
            (&with_mcmod, &["forge"], "", "an old Forge mod names its loader in mcmod.info only"),
        ];
        for (m, runs, want, why) in cases {
            let runs: Vec<String> = runs.iter().map(|r| r.to_string()).collect();
            assert_eq!(declared_game(m, &runs), want, "{why}");
        }
    }

    fn jar(loaders: &[&str], relations: &[(&str, &[&str])]) -> LocalMeta {
        let owned = |ids: &[&str]| ids.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        LocalMeta {
            loader: loaders.first().copied().unwrap_or("").into(),
            loaders: owned(loaders),
            requires: relations.first().map(|(_, r)| owned(r)).unwrap_or_default(),
            relations: relations
                .iter()
                .map(|(l, r)| LoaderRelations { loader: l.to_string(), requires: owned(r), breaks: vec![], ..Default::default() })
                .collect(),
            ..Default::default()
        }
    }

    /// input -> verdict: (jar, loaders the build runs) -> the dependencies to
    /// demand, or None for a wrong-loader file that gets no demands at all.
    /// Report 03.10.2026: a NeoForge 1.21.1 build was told Explorify needs
    /// «fabric-api», though its jar carries a neoforge.mods.toml with none.
    #[test]
    fn dependencies_are_read_from_the_manifest_of_the_loader_that_runs_the_jar() {
        let explorify = jar(
            &["fabric", "neoforge", "forge"],
            &[("fabric", &["fabric-api"]), ("neoforge", &[]), ("forge", &[])],
        );
        let fabric_only = jar(&["fabric"], &[("fabric", &["fabric-api"])]);
        let fabric_and_quilt = jar(&["fabric", "quilt"], &[("fabric", &["fabric-api"]), ("quilt", &["qsl"])]);
        let old_cache = LocalMeta { loader: "neoforge".into(), requires: vec!["curios".into()], ..Default::default() };
        let neo = ["neoforge".to_string()];
        let fab = ["fabric".to_string()];
        let quilt = ["quilt".to_string()];
        let bridged = ["neoforge".to_string(), "fabric".to_string()];
        let none: &[&str] = &[];
        type Case<'a> = (&'a LocalMeta, &'a [String], Option<&'a [&'a str]>, &'a str);
        let cases: [Case; 8] = [
            (&explorify, &neo, Some(none), "сама жалоба: NeoForge читает neoforge.mods.toml, Fabric API ему не нужен"),
            (&explorify, &fab, Some(&["fabric-api"]), "тот же jar на Fabric по-прежнему требует Fabric API"),
            (&explorify, &bridged, Some(none), "с Connector свой загрузчик сборки важнее моста"),
            (&fabric_only, &neo, None, "Fabric-сборка мода на NeoForge: вердикт «другой загрузчик», а не «нужен fabric-api»"),
            (&fabric_only, &bridged, Some(&["fabric-api"]), "через Connector Fabric-мод грузится, и его зависимости настоящие"),
            (&fabric_only, &quilt, Some(&["fabric-api"]), "Quilt грузит Fabric-моды"),
            (&fabric_and_quilt, &quilt, Some(&["qsl"]), "на Quilt свой quilt.mod.json важнее fabric.mod.json"),
            (&old_cache, &neo, Some(&["curios"]), "кэш без разбора по загрузчикам судится как раньше"),
        ];
        for (m, runs, want, why) in cases {
            let got = relations_on(m, runs).map(|(r, _)| r.to_vec());
            let want = want.map(|w| w.iter().map(|s| s.to_string()).collect::<Vec<_>>());
            assert_eq!(got, want, "{:?} на {:?}: {}", m.loaders, runs, why);
        }
    }

    /// The loader verdict has to say what to do, in the loaders' own spelling.
    #[test]
    fn wrong_loader_verdict_names_the_build_to_fetch() {
        let cases: [(&[&str], &str, &str, &str); 3] = [
            (&["fabric"], "neoforge", "мод для Fabric, а сборка на NeoForge — поставь версию для NeoForge", "сама жалоба"),
            (&["fabric", "quilt"], "forge", "мод для Fabric/Quilt, а сборка на Forge — поставь версию для Forge", "все объявленные загрузчики названы"),
            (&["forge"], "fabric", "мод для Forge, а сборка на Fabric — поставь версию для Fabric", "обратное направление"),
        ];
        for (declared, build, want, why) in cases {
            let declared: Vec<String> = declared.iter().map(|s| s.to_string()).collect();
            assert_eq!(wrong_loader_text(&declared, build), want, "{}", why);
        }
    }

    /// Report 30.08.2026: a Forge build with Sinytra Connector and Fabric mods
    /// in it. The bridge is installed precisely to run that mix, so the Fabric
    /// jars are not foreign files — and without the bridge they still are.
    #[test]
    fn bridged_build_accepts_fabric_files() {
        let fabric = ["fabric".to_string()];
        let forge_only = ["forge".to_string()];
        let bridged = ["forge".to_string(), "fabric".to_string()];
        assert!(loaders_mismatch(&fabric, &forge_only), "no bridge — a Fabric jar is still foreign on Forge");
        assert!(!loaders_mismatch(&fabric, &bridged), "Connector is what makes the mix work");
        assert!(loaders_mismatch(&["quilt".to_string()], &bridged), "Connector bridges Fabric, not Quilt");
        assert!(!loaders_mismatch(&fabric, &[]), "an unknown build judges nothing");
    }

    /// A bridged Fabric mod asks for Fabric API, and its Fabric build does not
    /// load on Forge at all: the dependency has to become Connector's port.
    #[test]
    fn fabric_api_becomes_forgified_when_bridged() {
        let ctx = |bridge: Vec<String>| Ctx {
            profile: "p".into(),
            kind: "mod".into(),
            game_version: "1.20.1".into(),
            loader_id: "forge".into(),
            loaders: vec!["forge".to_string()],
            bridge,
        };
        let on = ctx(vec!["fabric".to_string()]);
        let off = ctx(vec![]);
        assert_eq!(bridged_project(&on, FABRIC_API), FORGIFIED_FABRIC_API);
        assert_eq!(bridged_project(&on, "fabric-api"), FORGIFIED_FABRIC_API);
        assert_eq!(bridged_project(&on, "sodium"), "sodium", "only Fabric API is ported");
        assert_eq!(bridged_project(&off, FABRIC_API), FABRIC_API, "no bridge — install what was asked for");
    }

    /// Both spellings of Fabric API — the stock project and Connector's Forge port
    /// — count as the same jar, so no update path (batch, single or bulk) can swap
    /// one in for the other and none can be missed.
    #[test]
    fn fabric_api_family_covers_both_spellings() {
        assert!(is_fabric_api_family(FABRIC_API), "stock Fabric API");
        assert!(is_fabric_api_family(FORGIFIED_FABRIC_API), "Connector's Forge port of it");
        assert!(is_fabric_api_family("fabric-api"), "the jar-declared id spelled out");
        assert!(!is_fabric_api_family("sodium"), "an ordinary mod updates freely");
        assert!(!is_fabric_api_family(""), "an empty id is not the family");
    }

    /// Celestia 3.0 upgraded its shipped Fabric API 0.92.7 to the Modrinth latest
    /// 0.92.12; the newer tag mixins then collided with Kilt and the world hung on
    /// creation. The pin has to hold on a bridged build (Connector's port) and,
    /// with no bridge at all, whenever the build came from the catalogue — and it
    /// must never touch an ordinary mod. The catalogue branch reads profile
    /// settings from disk; a name with no profile behind it stands in for a
    /// hand-built Fabric instance, where Fabric API updates as usual.
    #[test]
    fn loader_shortfall_is_judged_against_the_pinned_loader() {
        let jar = |loader: &str, range: &str| LocalMeta {
            relations: vec![LoaderRelations { loader: loader.into(), loader_range: range.into(), ..Default::default() }],
            ..Default::default()
        };
        let pin = |loader: &str, v: &str| pin_of(loader, Some(v), "1.21.1").unwrap_or(LoaderPin { loader_id: String::new(), version: String::new() });
        let multi = LocalMeta {
            relations: vec![
                LoaderRelations { loader: "fabric".into(), loader_range: ">=0.16.0".into(), ..Default::default() },
                LoaderRelations { loader: "neoforge".into(), loader_range: "[21.1.252,)".into(), ..Default::default() },
            ],
            ..Default::default()
        };
        let cases: [(LocalMeta, LoaderPin, Option<&str>, &str); 8] = [
            (multi, pin("neoforge", "21.1.248"), Some("[21.1.252,)"), "a multi-loader jar is judged by the manifest of the build's loader"),
            (jar("neoforge", "[21.1.252,)"), pin("neoforge", "21.1.248"), Some("[21.1.252,)"), "Quark 487 on All of Aeronautics"),
            (jar("neoforge", "[21.1.252,)"), pin("neoforge", "21.1.262"), None, "a newer loader takes it"),
            (jar("neoforge", "[21.1,22)"), pin("neoforge", "21.1.248"), None, "an open range up to the next line"),
            (jar("forge", "[47.2,)"), pin("forge", "1.21.1-47.1.3"), Some("[47.2,)"), "a pin written with the game version in front"),
            (jar("fabric", ">=0.16.0"), pin("fabric", "0.15.11"), Some(">=0.16.0"), "Fabric predicate syntax"),
            (jar("fabric", ">=0.16.0"), pin("neoforge", "21.1.248"), None, "a bridged Fabric jar asks Fabric Loader, not NeoForge"),
            (jar("neoforge", ""), pin("neoforge", "21.1.248"), None, "no requirement"),
        ];
        for (m, p, want, why) in cases {
            assert_eq!(loader_shortfall(&m, &p).as_deref(), want, "{why}");
        }
        assert_eq!(pin_of("neoforge", None, "1.21.1"), None, "unpinned: the launch takes the newest stable loader");
        assert_eq!(pin_of("vanilla", Some("x"), "1.21.1"), None, "vanilla has no loader to outgrow");
    }

    #[test]
    fn fabric_api_is_pinned_on_bridged_and_catalogue_builds() {
        let bridged = ["fabric".to_string()];
        let no_bridge: [String; 0] = [];
        assert!(fabric_api_pinned("no-such-profile", &bridged, FABRIC_API), "bridged build pins it regardless of origin");
        assert!(fabric_api_pinned("no-such-profile", &bridged, FORGIFIED_FABRIC_API), "the Forge port is the same pin");
        assert!(!fabric_api_pinned("no-such-profile", &bridged, "sodium"), "only Fabric API is pinned, not the whole build");
        assert!(!fabric_api_pinned("no-such-profile", &no_bridge, FABRIC_API), "a hand-built Fabric instance updates Fabric API freely");
    }

    /// (catalogue answer about a dependency) -> what it is installed as.
    /// Punchy! Moves requires Fluid & Foolish, a resource pack: resolved as a
    /// mod it had no Fabric file and the audit listed «нужен мод» (launcher#40).
    #[test]
    fn a_dependency_is_installed_as_the_kind_its_catalogue_names() {
        let mr = |project_type: &str, loaders: &[&str]| json!({ "project_type": project_type, "loaders": loaders });
        type Case<'a> = (Option<&'static str>, Option<&'a str>, &'a str);
        let cases: [Case; 14] = [
            (Some(mr_project_kind(&mr("resourcepack", &["minecraft"]))), Some("resourcepack"), "Fluid & Foolish, the dependency of Punchy! Moves"),
            (Some(mr_project_kind(&mr("shader", &["iris", "optifine"]))), Some("shader"), "a shader pack goes to shaderpacks, not mods"),
            (Some(mr_project_kind(&mr("mod", &["datapack"]))), Some("datapack"), "Modrinth v2 files a pure data pack under mod, with datapack as its only loader"),
            (Some(mr_project_kind(&mr("mod", &["datapack", "fabric", "forge"]))), Some("mod"), "Terralith ships a mod build too, and the mod asking for it loads that"),
            (Some(mr_project_kind(&mr("mod", &["fabric"]))), Some("mod"), "an ordinary library stays a mod"),
            (Some(mr_project_kind(&mr("mod", &[]))), Some("mod"), "a project without loaders is not taken for a data pack"),
            (Some(mr_project_kind(&mr("modpack", &["fabric"]))), None, "a modpack is a build of its own and never goes into another one"),
            (Some(cf_class_kind(12)), Some("resourcepack"), "the CurseForge resource pack class"),
            (Some(cf_class_kind(6552)), Some("shader"), "the CurseForge shader class"),
            (Some(cf_class_kind(6945)), Some("datapack"), "the CurseForge data pack class"),
            (Some(cf_class_kind(6)), Some("mod"), "the CurseForge mod class"),
            (Some(cf_class_kind(4471)), None, "a CurseForge modpack is not installed as a dependency"),
            (Some(cf_class_kind(17)), None, "nor is a CurseForge world"),
            (None, Some("mod"), "the catalogue did not answer: a dependency is nearly always a mod, as it was taken before"),
        ];
        for (catalogue, want, why) in cases {
            assert_eq!(dep_install_kind(catalogue), want, "{:?}: {}", catalogue, why);
        }
    }

    /// (kind a dependency installs as) -> (folder, loaders its file is matched
    /// by) on a Fabric 26.2 build. Fluid & Foolish publishes for the loader
    /// `minecraft` only: matched by Fabric it has no file at all, and installed
    /// with the kind of the mod that asks for it, it would land in mods/.
    #[test]
    fn a_resource_pack_dependency_is_picked_and_placed_as_a_resource_pack() {
        let fabric = Ctx {
            profile: "p".into(),
            kind: "mod".into(),
            game_version: "26.2".into(),
            loader_id: "fabric".into(),
            loaders: vec!["fabric".into()],
            bridge: vec![],
        };
        let fluid_foolish = json!({ "game_versions": ["26.2", "26.3"], "loaders": ["minecraft"] });
        assert!(
            !fits_build(&fluid_foolish, &fabric.game_version, &fabric.loaders, &fabric.bridge),
            "matched as a mod the resource pack has no file for the build: the lookup that ended in «нужен мод»"
        );
        let as_pack = fabric.for_kind("resourcepack");
        assert!(
            fits_build(&fluid_foolish, &as_pack.game_version, &as_pack.loaders, &as_pack.bridge),
            "matched as a resource pack it has a file for 26.2"
        );
        let cases: [(&str, &str, &[&str], &str); 4] = [
            ("resourcepack", "resourcepacks", &[], "a resource pack has no mod loader to match"),
            ("shader", "shaderpacks", &[], "a shader pack is matched by the game version, as its own install is"),
            ("datapack", "datapacks", &[], "a data pack likewise"),
            ("mod", "mods", &["fabric"], "a mod dependency keeps the loader of the build"),
        ];
        for (kind, folder, loaders, why) in cases {
            let own = fabric.for_kind(kind);
            let own_loaders: Vec<&str> = own.loaders.iter().map(String::as_str).collect();
            assert_eq!((own.kind.as_str(), content_dir(&own.kind)), (kind, folder), "{kind}: the file goes where its kind lives. {why}");
            assert_eq!(own_loaders, loaders, "{kind}: {why}");
            assert_eq!(own.game_version, "26.2", "{kind}: the game version of the build still decides");
        }
        let resolved = Ctx { loaders: vec!["quilt".into(), "fabric".into()], ..fabric.clone() };
        assert_eq!(resolved.for_kind("mod").loaders, resolved.loaders, "a dependency of the same kind keeps the loaders its caller resolved");
    }

    /// (what the build has) -> whether a dependency of that kind is met, and
    /// how the audit words one that is not. A resource pack is never a missing
    /// mod: the tag and the text name it a resource pack, with its fix attached.
    #[test]
    fn a_missing_resource_pack_is_not_reported_as_a_missing_mod() {
        let mut build = Installed::default();
        build.note("mod", "mzgtK8pY", "Punchy! Moves");
        let mut lookalike = Installed::default();
        lookalike.note("mod", "other-mod", "Fluid & Foolish");
        type Case<'a> = (&'a Installed, &'a str, &'a str, &'a str, bool, &'a str);
        let cases: [Case; 3] = [
            (&build, "resourcepack", "fQdwNxte", "Fluid & Foolish", false, "the build has the mod and not the resource pack it requires"),
            (&lookalike, "resourcepack", "fQdwNxte", "Fluid & Foolish", false, "a mod of the same name does not answer for a resource pack"),
            (&build, "mod", "mzgtK8pY", "", true, "a mod dependency is still met by the mod"),
        ];
        for (idx, kind, id, title, want, why) in cases {
            assert_eq!(idx.has_as(kind, id, title), want, "{kind} {id}: {why}");
        }
        build.note("resourcepack", "fQdwNxte", "Fluid & Foolish");
        assert!(build.has_as("resourcepack", "fQdwNxte", ""), "installed by the launcher: met by its project id");
        assert!(build.has_as("resourcepack", "", "Fluid & Foolish"), "a pack the player put in by hand: met by its title");
        assert!(!build.has_as("mod", "fQdwNxte", "Fluid & Foolish"), "a resource pack never answers for a mod");
        assert!(!build.has_as("shader", "fQdwNxte", "Fluid & Foolish"), "nor for a shader");

        let mut audit = DepAudit::default();
        let fix = DepNode { project_id: "fQdwNxte".into(), title: "Fluid & Foolish".into(), ..Default::default() };
        push_missing(&mut audit, "Punchy! Moves".into(), "Fluid & Foolish".into(), "resourcepack", Some(fix), "fQdwNxte".into());
        assert_eq!(audit.issues.len(), 1);
        let issue = &audit.issues[0];
        assert_eq!(issue.detail, "нужен ресурспак «Fluid & Foolish», в сборке его нет", "launcher#40: the line said «нужен мод» about a resource pack");
        assert_eq!(issue.dep_kind, "resourcepack", "the problem tag reads «не хватает ресурспака», not «не хватает мода»");
        assert_eq!((issue.kind.as_str(), issue.fix.as_ref().map(|f| f.project_id.as_str())), ("missing", Some("fQdwNxte")), "the issue keeps its one-click fix");
        let texts: [(&str, &str); 4] = [
            ("shader", "нужен шейдер «X», в сборке его нет"),
            ("datapack", "нужен дата-пак «X», в сборке его нет"),
            ("mod", "нужен мод «X», в сборке его нет"),
            ("resourcepack", "нужен ресурспак «X», в сборке его нет"),
        ];
        for (kind, want) in texts {
            assert_eq!(missing_text(kind, "X"), want, "{kind}: the line names what is missing");
        }
    }
}
