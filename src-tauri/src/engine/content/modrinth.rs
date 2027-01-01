// Install and search for mods, resource packs and shaders through Modrinth (api.modrinth.com).
// The network gets project and version ids and the sha1 of files already on disk. Downloaded files are written to the modpack folder after the hash check.
// The list of installed content is kept in millida-content.json next to the profile.
use super::mr_memo::{versions_memo, Held};
pub(crate) use super::mr_memo::is_modrinth_project;
use crate::engine::*;
use serde_json::Value;
use std::path::PathBuf;
use tauri::AppHandle;

pub(crate) fn content_dir(kind: &str) -> &'static str {
    match kind {
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        "datapack" => "datapacks",
        "world" => "saves",
        _ => "mods",
    }
}

/// Per-profile record of installed content (project_id + version_id + hashes),
/// stored in profile_dir/millida-content.json. Updates, install badges and
/// .mrpack export all read from it.
#[derive(Clone, serde::Serialize, serde::Deserialize, Default)]
pub struct ContentEntry {
    pub kind: String,
    /// Enabled file name, without the .disabled suffix.
    pub file_name: String,
    pub project_id: String,
    pub version_id: String,
    #[serde(default)] pub version_number: String,
    #[serde(default)] pub title: String,
    #[serde(default)] pub icon_url: String,
    #[serde(default)] pub description: String,
    #[serde(default)] pub author: String,
    #[serde(default)] pub download_url: String,
    #[serde(default)] pub sha1: String,
    #[serde(default)] pub sha512: String,
    #[serde(default)] pub file_size: u64,
}

pub(crate) const CONTENT_MANIFEST: &str = "millida-content.json";

pub(crate) fn content_manifest_path(profile: &str) -> PathBuf { profile_dir(profile).join(CONTENT_MANIFEST) }

pub fn load_content_manifest(profile: &str) -> Vec<ContentEntry> {
    std::fs::read(content_manifest_path(profile)).ok()
        .and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save_content_manifest(profile: &str, v: &[ContentEntry]) {
    if let Some(p) = content_manifest_path(profile).parent() { std::fs::create_dir_all(p).ok(); }
    write_json_quiet(&content_manifest_path(profile), v);
}

/// Запись манифеста — чтение, правка, запись. Установки теперь идут по нескольку разом
/// (50 модов ставились по одному полминуты, 10.10.2026): без замка две параллельные
/// записи теряли друг друга.
static MANIFEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// The same lock for writers outside this module: a snapshot restore swaps a
/// part of the manifest and must not interleave with an install.
pub(crate) fn manifest_guard() -> std::sync::MutexGuard<'static, ()> {
    MANIFEST_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) fn manifest_upsert(profile: &str, entry: ContentEntry) {
    let _guard = MANIFEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut all = load_content_manifest(profile);
    all.retain(|e| !(e.kind == entry.kind && e.file_name == entry.file_name));
    all.push(entry);
    save_content_manifest(profile, &all);
}

pub(crate) fn manifest_remove(profile: &str, kind: &str, file_name: &str) {
    let _guard = MANIFEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut all = load_content_manifest(profile);
    all.retain(|e| !(e.kind == kind && e.file_name == file_name));
    save_content_manifest(profile, &all);
}

/// Loader facet for version filtering; only mods depend on the loader.
pub(crate) fn modrinth_loaders(loader_id: &str, kind: &str) -> Vec<String> {
    if kind != "mod" { return vec![]; }
    match loader_id {
        "fabric" => vec!["fabric".into()],
        "quilt" => vec!["quilt".into(), "fabric".into()], // Quilt also loads Fabric mods
        "forge" => vec!["forge".into()],
        "neoforge" => vec!["neoforge".into()],
        "legacyfabric" => vec!["legacy-fabric".into()],
        _ => vec![],
    }
}

pub(crate) type MetaTriple = (String, String, String, String);

/// One project answer: what the catalogue shows of the project and what it installs as.
#[derive(Clone)]
pub(crate) struct ProjectCard {
    pub meta: MetaTriple,
    pub kind: &'static str,
}

static META_CACHE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, ProjectCard>>> =
    std::sync::OnceLock::new();

fn meta_cache() -> &'static std::sync::Mutex<std::collections::HashMap<String, ProjectCard>> {
    META_CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}

fn meta_of(p: &Value, fallback: &str) -> MetaTriple {
    (
        p["id"].as_str().unwrap_or(fallback).to_string(),
        p["title"].as_str().unwrap_or(fallback).to_string(),
        p["icon_url"].as_str().unwrap_or("").to_string(),
        p["description"].as_str().unwrap_or("").to_string(),
    )
}

/// What a Modrinth project installs as. The v2 API files a data pack under
/// `mod` with `datapack` as its only loader; a project that also ships a
/// loader build is a mod.
pub(crate) fn mr_project_kind(p: &Value) -> &'static str {
    match p["project_type"].as_str().unwrap_or("") {
        "resourcepack" => "resourcepack",
        "shader" => "shader",
        "modpack" => "modpack",
        _ => {
            let loaders: Vec<&str> = p["loaders"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
            if !loaders.is_empty() && loaders.iter().all(|l| *l == "datapack") { "datapack" } else { "mod" }
        }
    }
}

fn card_of(p: &Value, fallback: &str) -> ProjectCard {
    ProjectCard { meta: meta_of(p, fallback), kind: mr_project_kind(p) }
}

fn meta_remember(key: &str, card: &ProjectCard) {
    if let Ok(mut c) = meta_cache().lock() {
        c.insert(key.to_string(), card.clone());
        // key by canonical id too: lookups come in as both slug and id
        c.insert(card.meta.0.clone(), card.clone());
    }
}

pub(crate) async fn fetch_project_meta(project: &str) -> MetaTriple {
    match fetch_project_card(project).await {
        Ok(card) => card.meta,
        Err(_) => (project.to_string(), project.to_string(), String::new(), String::new()),
    }
}

pub(crate) async fn fetch_project_card(project: &str) -> Result<ProjectCard, String> {
    if let Ok(c) = meta_cache().lock() {
        if let Some(card) = c.get(project) {
            return Ok(card.clone());
        }
    }
    // Request to api.modrinth.com: only the project id is sent, to get the name, the icon and the project type.
    let p = get_json(&format!("https://api.modrinth.com/v2/project/{}", project)).await?;
    let card = card_of(&p, project);
    meta_remember(project, &card);
    Ok(card)
}

pub(crate) async fn warm_projects_meta(ids: &[String]) {
    let unknown: Vec<String> = {
        let Ok(c) = meta_cache().lock() else { return };
        let mut seen = std::collections::HashSet::new();
        ids.iter()
            .filter(|id| !id.is_empty() && !c.contains_key(*id) && seen.insert((*id).clone()))
            .cloned()
            .collect()
    };
    if unknown.is_empty() {
        return;
    }
    // Modrinth limits query string length, so batch the ids
    for chunk in unknown.chunks(50) {
        let list = serde_json::to_string(&chunk.to_vec()).unwrap_or_else(|_| "[]".into());
        // Request to api.modrinth.com: a list of project ids is sent, nothing else.
        let url = format!(
            "https://api.modrinth.com/v2/projects?ids={}",
            urlencode(&list)
        );
        let Ok(arr) = get_json(&url).await else { continue };
        for p in arr.as_array().cloned().unwrap_or_default() {
            let card = card_of(&p, "");
            if card.meta.0.is_empty() {
                continue;
            }
            let slug = p["slug"].as_str().unwrap_or("").to_string();
            meta_remember(&card.meta.0.clone(), &card);
            if !slug.is_empty() {
                meta_remember(&slug, &card);
            }
        }
    }
}

/// `version_files/update` resolves latest compatible versions for many files in
/// one request, matching by the sha1 already stored in the profile manifest.
pub(crate) async fn bulk_latest_by_hash(
    hashes: &[String],
    game_version: &str,
    loaders: &[String],
    channels: &[&str],
) -> std::collections::HashMap<String, Value> {
    let mut out = std::collections::HashMap::new();
    if hashes.is_empty() {
        return out;
    }
    for chunk in hashes.chunks(100) {
        let mut body = serde_json::json!({ "hashes": chunk, "algorithm": "sha1" });
        if !loaders.is_empty() {
            body["loaders"] = serde_json::json!(loaders);
        }
        if !game_version.is_empty() {
            body["game_versions"] = serde_json::json!([game_version]);
        }
        if !channels.is_empty() {
            body["version_types"] = serde_json::json!(channels);
        }
        // POST to api.modrinth.com: sends the sha1 of installed files to find out if newer versions exist.
        let Ok(v) = post_json("https://api.modrinth.com/v2/version_files/update", &body).await else {
            continue;
        };
        for (hash, ver) in v.as_object().cloned().unwrap_or_default() {
            out.insert(hash, ver);
        }
    }
    out
}

/// A project that is not Modrinth's, one Modrinth already answered 404 for,
/// and any project while our proxy asks to wait are answered here without a
/// request: the update check repeats them for every build on every pass.
pub(crate) async fn project_versions(project: &str) -> Result<Vec<Value>, String> {
    let url = format!("https://api.modrinth.com/v2/project/{}/version", project);
    if !is_modrinth_project(project) {
        return Err(absent_answer(&url));
    }
    if let Some(held) = versions_memo(|m, now| m.held(project, now)) {
        return Err(match held {
            Held::Absent(err) => err,
            Held::Throttled(left) => modrinth_throttled_text(left),
        });
    }
    // Request to api.modrinth.com: version list of a project, the project id is sent.
    match get_json(&url).await {
        Ok(versions) => Ok(versions.as_array().cloned().unwrap_or_default()),
        Err(err) => {
            if is_absent_answer(&err) {
                versions_memo(|m, now| m.note_absent(project, &err, now));
            } else if is_throttled(&err) {
                versions_memo(|m, now| m.note_throttled(server_wait(&err), now));
            }
            Err(err)
        }
    }
}

fn modrinth_throttled_text(left: std::time::Duration) -> String {
    format!("Modrinth просит подождать — повтори через {} с; Retry-After: {}", left.as_secs().max(1), left.as_secs().max(1))
}

fn has_str(v: &Value, key: &str, wanted: &str) -> bool {
    v[key].as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(wanted)))
}

pub(crate) fn version_fits(v: &Value, game_version: &str, loaders: &[String]) -> bool {
    let gv_ok = game_version.is_empty() || has_str(v, "game_versions", game_version);
    let ld_ok = loaders.is_empty() || loaders.iter().any(|l| has_str(v, "loaders", l));
    gv_ok && ld_ok
}

/// The single answer to "can this build load this file", bridge included. Every
/// path that installs a version — picked automatically or by hand — asks it, so
/// a Fabric jar can never reach a Forge build without the player being told.
pub(crate) fn fits_build(v: &Value, game_version: &str, loaders: &[String], bridge: &[String]) -> bool {
    version_fits(v, game_version, loaders) || (!bridge.is_empty() && version_fits(v, game_version, bridge))
}

/// What a single version is built for, as the mismatch prompt shows it. A
/// hand-picked file is judged by this and not by what the project ships as a
/// whole: the player chose this file, so the answer must describe this file.
pub(crate) fn version_target(v: &Value) -> String {
    let list = |key: &str| -> Vec<String> {
        v[key].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).take(3).collect())
            .unwrap_or_default()
    };
    let games = list("game_versions");
    let loaders = list("loaders");
    match (games.is_empty(), loaders.is_empty()) {
        (true, true) => "другие версии".into(),
        (false, true) => games.join(", "),
        (true, false) => loaders.join("/"),
        (false, false) => format!("{} · {}", games.join(", "), loaders.join("/")),
    }
}

/// Human-readable list of the game versions a project actually ships, used to
/// explain a mismatch instead of silently installing something else.
pub(crate) fn known_game_versions(versions: &[Value]) -> String {
    let mut seen: Vec<String> = vec![];
    for v in versions {
        for g in v["game_versions"].as_array().into_iter().flatten() {
            let Some(g) = g.as_str() else { continue };
            if !seen.iter().any(|x| x == g) { seen.push(g.to_string()); }
        }
        if seen.len() >= 6 { break }
    }
    seen.join(", ")
}

/// How rough a channel is: 0 for a release, 1 for a beta, 2 for an alpha. A
/// file without the field (CurseForge shape, our own catalogue) is a release.
pub(crate) fn channel_rank(v: &Value) -> u8 {
    match v["version_type"].as_str() {
        Some("alpha") => 2,
        Some("beta") => 1,
        _ => 0,
    }
}

/// The newest file that fits, from the steadiest channel that has one: a
/// release, then a beta, then an alpha. Modrinth lists versions newest first
/// whatever their channel, and "newest" used to win: on 13.10.2026 builds were
/// getting Sodium 0.8.15-beta.1 while Reese's Sodium Options, Voxy and Nvidium
/// ask for the 0.8.14 release by its exact number, and the game refused to
/// start (36 installs in half a day). A project that ships only betas still
/// installs: its beta is then the steadiest file there is.
fn steadiest(versions: &[Value], fits: impl Fn(&Value) -> bool) -> Option<&Value> {
    (0..=2u8).find_map(|rank| versions.iter().find(|v| channel_rank(v) == rank && fits(v)))
}

/// Picks the file to install, preferring the build's own loader over the ones a
/// bridge adds: a project shipping both a Forge and a Fabric build must give a
/// Forge build to a Forge instance, bridge or no bridge.
pub(crate) fn pick_version(
    versions: &[Value],
    game_version: &str,
    loaders: &[String],
    bridge: &[String],
) -> Option<Value> {
    if let Some(v) = steadiest(versions, |v| version_fits(v, game_version, loaders)) {
        return Some(v.clone());
    }
    if bridge.is_empty() {
        return None;
    }
    steadiest(versions, |v| version_fits(v, game_version, bridge)).cloned()
}

/// The file an installed one is updated to: the newest that fits and is not on
/// a rougher channel than the installed file. A release stays on releases, a
/// beta may move to a newer beta or to a release. The installed file itself
/// qualifies, so the answer is never older than what is there. An installed id
/// the project does not list (a hand-placed file, an old manifest) is treated
/// as before: the newest file wins.
pub(crate) fn pick_update(
    versions: &[Value],
    installed_id: &str,
    game_version: &str,
    loaders: &[String],
    bridge: &[String],
) -> Option<Value> {
    let roughest = versions
        .iter()
        .find(|v| !installed_id.is_empty() && v["id"].as_str() == Some(installed_id))
        .map(channel_rank)
        .unwrap_or(2);
    let allowed = |v: &Value, list: &[String]| channel_rank(v) <= roughest && version_fits(v, game_version, list);
    // A project with any file for the build's own loader is never «updated» to a bridged one:
    // Moonlight's NeoForge release turned into its Fabric jar under Sinytra Connector, which
    // Connector cannot load, and amendments/supplementaries fell with it (SpikedbouseR, 07.12.2026).
    let own_exists = versions.iter().any(|v| version_fits(v, game_version, loaders));
    versions
        .iter()
        .find(|v| allowed(v, loaders))
        .or_else(|| if bridge.is_empty() || own_exists { None } else { versions.iter().find(|v| allowed(v, bridge)) })
        .cloned()
}

fn no_file_text(versions: &[Value], game_version: &str) -> String {
    let have = known_game_versions(versions);
    if have.is_empty() {
        format!("нет файла под {}", game_version)
    } else {
        format!("нет файла под {} (есть: {})", game_version, have)
    }
}

/// Modrinth answered and has nothing for this build: a second click on the
/// same lookup would only repeat the refusal.
pub(crate) fn lookup_settled(err: &str) -> bool {
    err.starts_with("нет файла под ") || err.starts_with("нет версии под ") || is_absent_answer(err)
}

/// Same as `best_version`, with the bridged loaders as a second choice.
pub(crate) async fn best_version_bridged(
    project: &str,
    game_version: &str,
    loaders: &[String],
    bridge: &[String],
) -> Result<Value, String> {
    if bridge.is_empty() {
        return best_version(project, game_version, loaders).await;
    }
    let versions = project_versions(project).await?;
    pick_version(&versions, game_version, loaders, bridge).ok_or_else(|| no_file_text(&versions, game_version))
}

/// The update for a file already in the build, see `pick_update`.
pub(crate) async fn update_version_bridged(
    project: &str,
    installed_id: &str,
    game_version: &str,
    loaders: &[String],
    bridge: &[String],
) -> Result<Value, String> {
    let versions = project_versions(project).await?;
    pick_update(&versions, installed_id, game_version, loaders, bridge).ok_or_else(|| no_file_text(&versions, game_version))
}

/// Strict: a version that does not match the profile is never returned. Callers
/// that want it anyway ask for it explicitly via `latest_version`.
pub(crate) async fn best_version(project: &str, game_version: &str, loaders: &[String]) -> Result<Value, String> {
    let versions = project_versions(project).await?;
    steadiest(&versions, |v| version_fits(v, game_version, loaders)).cloned()
        .ok_or_else(|| format!(
            "нет версии под {}{} (есть под {})",
            if game_version.is_empty() { "эту сборку" } else { game_version },
            if loaders.is_empty() { String::new() } else { format!(" · {}", loaders.join("/")) },
            if known_game_versions(&versions).is_empty() { "другие версии".into() } else { known_game_versions(&versions) },
        ))
}

pub(crate) async fn install_project_version(
    profile: &str, kind: &str, project: &str, version: &Value,
) -> Result<String, String> {
    install_project_version_cancellable(profile, kind, project, version, None).await
}

/// Modrinth files are served only from https://cdn.modrinth.com.
pub(crate) fn modrinth_file_url_ok(raw: &str) -> bool {
    url::Url::parse(raw).is_ok_and(|u| u.scheme() == "https" && u.host_str().is_some_and(|h| h.eq_ignore_ascii_case("cdn.modrinth.com")) && u.port().is_none())
}

/// How many older files of a project are tried when the newest one asks for a
/// newer loader than the build is pinned to.
const LOADER_STEP_BACK: usize = 4;

async fn install_project_version_cancellable(
    profile: &str, kind: &str, project: &str, version: &Value, cancel: Option<&Halt>,
) -> Result<String, String> {
    let pin = if kind == "mod" { loader_pin(profile) } else { None };
    let mut candidate = version.clone();
    let mut older: Option<Vec<Value>> = None;
    let mut demanded: Option<String> = None;
    let mut clashing: Option<String> = None;
    for _ in 0..=LOADER_STEP_BACK {
        let placed = place_version(profile, kind, &candidate, cancel).await?;
        let shortfall = pin.as_ref().and_then(|p| file_loader_shortfall(&placed.dest, &placed.name, p));
        let clashes = if kind == "mod" && shortfall.is_none() {
            placed_version_clashes(profile, &placed.dest, &placed.name).await
        } else {
            vec![]
        };
        if shortfall.is_none() && clashes.is_empty() {
            record_version(profile, kind, project, &candidate, &placed.name).await;
            return Ok(placed.name);
        }
        if placed.fresh {
            // Removes only the jar this call has just downloaded into the build: it would stop the loader on the next start.
            let _ = std::fs::remove_file(&placed.dest);
        }
        if older.is_none() {
            older = Some(other_files(profile, project, &candidate, shortfall.is_some()).await);
        }
        match shortfall {
            Some(range) => {
                demanded.get_or_insert(range);
            }
            None => {
                clashing.get_or_insert(clashes.into_iter().map(|c| c.text).collect::<Vec<_>>().join("; "));
            }
        }
        match older.as_mut().filter(|o| !o.is_empty()).map(|o| o.remove(0)) {
            Some(v) => candidate = v,
            None => break,
        }
    }
    // No file of the mod takes the build as it is, but the build has a mod to move for it: Voxy takes five versions of Sodium
    // and not the newest. Refused here, it could not be installed at all next to a fresh Sodium.
    if clashing.is_some() && demanded.is_none() {
        let placed = place_version(profile, kind, version, cancel).await?;
        let mut stuck = false;
        for c in placed_version_clashes(profile, &placed.dest, &placed.name).await {
            stuck |= c.by != placed.name || !has_version_in_range(profile, &c.on, &c.range).await;
        }
        if !stuck {
            record_version(profile, kind, project, version, &placed.name).await;
            return Ok(placed.name);
        }
        if placed.fresh {
            // Again only the jar this call has just downloaded.
            let _ = std::fs::remove_file(&placed.dest);
        }
    }
    match (pin, demanded, clashing) {
        (Some(pin), Some(range), _) => Err(loader_too_old_text(&fetch_project_meta(project).await.1, &pin, &range)),
        (_, _, Some(clashes)) => Err(version_clash_text(&fetch_project_meta(project).await.1, &clashes)),
        _ => Err("Файл не найден".into()),
    }
}

/// The files tried after `current` did not fit the build, newest first. A
/// loader that is too old is only outgrown by older files; a version another
/// mod of the build asks for may sit on either side of the picked file.
async fn other_files(profile: &str, project: &str, current: &Value, older_only: bool) -> Vec<Value> {
    let ctx = ctx_of(profile, "mod");
    let versions = project_versions(project).await.unwrap_or_default();
    if older_only {
        let since = current["date_published"].as_str().unwrap_or("");
        return older_fitting_in(&versions, since, &ctx.game_version, &ctx.loaders, &ctx.bridge);
    }
    other_fitting_in(&versions, current["id"].as_str().unwrap_or(""), &ctx.game_version, &ctx.loaders, &ctx.bridge)
}

fn other_fitting_in(versions: &[Value], tried: &str, game_version: &str, loaders: &[String], bridge: &[String]) -> Vec<Value> {
    versions
        .iter()
        .filter(|v| v["version_type"].as_str() != Some("alpha"))
        .filter(|v| v["id"].as_str() != Some(tried))
        .filter(|v| fits_build(v, game_version, loaders, bridge))
        .take(LOADER_STEP_BACK)
        .cloned()
        .collect()
}

fn older_fitting_in(versions: &[Value], since: &str, game_version: &str, loaders: &[String], bridge: &[String]) -> Vec<Value> {
    let mut out: Vec<Value> = versions
        .iter()
        .filter(|v| v["version_type"].as_str() != Some("alpha"))
        .filter(|v| v["date_published"].as_str().is_some_and(|d| !since.is_empty() && d < since))
        .filter(|v| fits_build(v, game_version, loaders, bridge))
        .cloned()
        .collect();
    out.sort_by(|a, b| b["date_published"].as_str().cmp(&a["date_published"].as_str()));
    out.truncate(LOADER_STEP_BACK);
    out
}

struct Placed {
    name: String,
    dest: std::path::PathBuf,
    /// The build did not have this file before the call.
    fresh: bool,
}

async fn place_version(profile: &str, kind: &str, version: &Value, cancel: Option<&Halt>) -> Result<Placed, String> {
    let file = version["files"].as_array()
        .and_then(|fs| fs.iter().find(|f| f["primary"] == true).or_else(|| fs.first()))
        .ok_or("Файл не найден")?;
    let fname = safe_file_name(file["filename"].as_str().ok_or("нет имени файла")?)?;
    // The link and the hash come from one answer, so the link must at least be on Modrinth's own file host.
    if !modrinth_file_url_ok(file["url"].as_str().unwrap_or("")) {
        return Err(format!("{}: Modrinth дал ссылку не на cdn.modrinth.com — установка остановлена", fname));
    }
    let dest = safe_child(&profile_dir(profile).join(content_dir(kind)), &fname)?;
    let fresh = !dest.exists();
    // versions carry sha512/sha1, so never download without verifying
    let sha512 = file["hashes"]["sha512"].as_str().unwrap_or("");
    let sha1 = file["hashes"]["sha1"].as_str().unwrap_or("");
    let sum = if !sha512.is_empty() { Sum::Sha512(sha512) }
        else if !sha1.is_empty() { Sum::Sha1(sha1) }
        else { return Err(format!("{}: Modrinth не дал контрольную сумму файла", fname)) };
    // A build that already has this exact file gets it linked, not downloaded:
    // the store is addressed by the same sha1 the catalogue published.
    let shared = !dest.exists() && !sha1.is_empty()
        && link_from_store(sha1, &dest, file["size"].as_u64());
    if !shared {
        // Downloads the file from the link in the catalog answer. The sha512/sha1 from the same answer goes to the check.
        download_checked_cancellable(file["url"].as_str().unwrap_or(""), &dest, Some(sum), file["size"].as_u64(), cancel).await?;
        if !sha1.is_empty() { adopt_to_store(&dest, sha1); }
    }
    Ok(Placed { name: fname, dest, fresh })
}

async fn record_version(profile: &str, kind: &str, project: &str, version: &Value, fname: &str) {
    let Some(file) = version["files"].as_array().and_then(|fs| fs.iter().find(|f| f["primary"] == true).or_else(|| fs.first())) else {
        return;
    };
    let (pid, title, icon, summary) = fetch_project_meta(project).await;
    manifest_upsert(profile, ContentEntry {
        kind: kind.to_string(),
        file_name: fname.to_string(),
        project_id: pid,
        version_id: version["id"].as_str().unwrap_or("").to_string(),
        version_number: version["version_number"].as_str().unwrap_or("").to_string(),
        title,
        icon_url: icon,
        description: summary,
        author: version["author_id"].as_str().unwrap_or("").to_string(),
        download_url: file["url"].as_str().unwrap_or("").to_string(),
        sha1: file["hashes"]["sha1"].as_str().unwrap_or("").to_string(),
        sha512: file["hashes"]["sha512"].as_str().unwrap_or("").to_string(),
        file_size: file["size"].as_u64().unwrap_or(0),
    });
}

/// Installs required dependencies transitively through the shared resolver, so
/// an install and the plan shown beforehand can never disagree. Returns the
/// dependencies that had nothing compatible, so the caller can say so instead of
/// leaving a build that will not start.
pub(crate) async fn resolve_deps(
    profile: &str,
    game_version: &str,
    loaders: &[String],
    bridge: &[String],
    initial: &Value,
) -> Vec<String> {
    let ctx = Ctx {
        profile: profile.to_string(),
        kind: "mod".into(),
        game_version: game_version.to_string(),
        loader_id: load_profiles().into_iter().find(|p| p.name == profile)
            .map(|p| p.loader_id()).unwrap_or_else(|| "vanilla".into()),
        loaders: loaders.to_vec(),
        bridge: bridge.to_vec(),
    };
    let deps = mr_deps(&serde_json::json!({ "dependencies": initial }));
    install_required(&ctx, deps).await
}

/// An empty `file` with a non-empty `mismatch` means nothing fits the profile:
/// the caller confirms and retries with `allow_mismatch`. `warning` carries
/// dependencies that could not be installed for this game version.
#[derive(serde::Serialize, Default)]
pub struct ContentInstall {
    pub file: String,
    pub mismatch: String,
    pub warning: String,
}

pub async fn install_content(
    app: AppHandle,
    project: String,
    game_version: String,
    profile: String,
    kind: String,
    allow_mismatch: bool,
) -> Result<ContentInstall, String> {
    let job = Job::start(job_key_content("mr", &profile, &kind, &project), project.clone())?;
    let res = install_content_job(&app, &job, project, game_version, profile, kind, allow_mismatch).await;
    job.finish(&app, res)
}

async fn install_content_job(
    app: &AppHandle,
    job: &Job,
    project: String,
    game_version: String,
    profile: String,
    kind: String,
    allow_mismatch: bool,
) -> Result<ContentInstall, String> {
    job.emit(app, 10.0, &format!("Подбираем версию {}…", project));
    let loader_id = load_profiles().into_iter().find(|p| p.name == profile)
        .map(|p| p.loader_id()).unwrap_or_else(|| "vanilla".into());
    let loaders = modrinth_loaders(&loader_id, &kind);
    let bridge = bridge_loaders(&profile, &loader_id, &kind);
    let versions = project_versions(&project).await?;
    let ver = match pick_version(&versions, &game_version, &loaders, &bridge) {
        Some(v) => v,
        None if allow_mismatch => versions.first().cloned().ok_or("У проекта нет ни одного файла")?,
        None => {
            let have = known_game_versions(&versions);
            return Ok(ContentInstall {
                file: String::new(),
                mismatch: if have.is_empty() { "другие версии".into() } else { have },
                warning: String::new(),
            });
        }
    };
    job.check()?;
    job.emit(app, 40.0, "Скачиваем…");
    let file = install_project_version_cancellable(&profile, &kind, &project, &ver, Some(job.cancel_flag())).await?;
    let mut warning = String::new();
    if kind == "mod" {
        job.emit(app, 70.0, "Зависимости…");
        let missed = resolve_deps(&profile, &game_version, &loaders, &bridge, &ver["dependencies"]).await;
        if !missed.is_empty() {
            warning = format!("не нашлось зависимостей под эту версию: {}", missed.join(", "));
        }
    }
    job.emit(app, 100.0, "Установлено");
    Ok(ContentInstall { file, mismatch: String::new(), warning })
}

pub async fn install_mod(app: AppHandle, project: String, game_version: String, profile: String) -> Result<ContentInstall, String> {
    install_content(app, project, game_version, profile, "mod".into(), false).await
}

pub async fn install_version(
    app: AppHandle, project: String, version_id: String, profile: String, kind: String, allow_mismatch: bool,
) -> Result<ContentInstall, String> {
    let job = Job::start(job_key_content("mr", &profile, &kind, &project), project.clone())?;
    let res = install_version_job(&app, &job, project, version_id, profile, kind, allow_mismatch).await;
    job.finish(&app, res)
}

async fn install_version_job(
    app: &AppHandle, job: &Job, project: String, version_id: String, profile: String, kind: String,
    allow_mismatch: bool,
) -> Result<ContentInstall, String> {
    job.emit(app, 20.0, "Скачиваем версию…");
    // Request to api.modrinth.com: data of one version by its id.
    let ver = get_json(&format!("https://api.modrinth.com/v2/version/{}", version_id)).await?;
    let prof = load_profiles().into_iter().find(|p| p.name == profile);
    let loader_id = prof.as_ref().map(|p| p.loader_id()).unwrap_or_else(|| "vanilla".into());
    let loaders = modrinth_loaders(&loader_id, &kind);
    let bridge = bridge_loaders(&profile, &loader_id, &kind);
    let build_gv = prof.map(|p| p.version).unwrap_or_default();
    // A version picked by hand in the versions tab is still a version for some
    // build, and it is not always this one.
    if !allow_mismatch && !fits_build(&ver, &build_gv, &loaders, &bridge) {
        return Ok(ContentInstall { file: String::new(), mismatch: version_target(&ver), warning: String::new() });
    }
    let file = install_project_version_cancellable(&profile, &kind, &project, &ver, Some(job.cancel_flag())).await?;
    let mut warning = String::new();
    if kind == "mod" {
        let gv = ver["game_versions"].as_array().and_then(|a| a.first()).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let missed = resolve_deps(&profile, &gv, &loaders, &bridge, &ver["dependencies"]).await;
        if !missed.is_empty() {
            warning = format!("не нашлось зависимостей под эту версию: {}", missed.join(", "));
        }
    }
    job.emit(app, 100.0, "Установлено");
    Ok(ContentInstall { file, mismatch: String::new(), warning })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// published files -> what is tried after the newest asked for a newer loader.
    #[test]
    fn older_files_are_tried_newest_first_and_only_ones_that_fit() {
        let v = |id: &str, date: &str, kind: &str, loaders: &[&str]| json!({ "id": id, "date_published": date, "version_type": kind, "game_versions": ["1.21.1"], "loaders": loaders });
        let versions = vec![
            v("487", "2026-10-05", "release", &["neoforge"]),
            v("486", "2026-10-02", "release", &["neoforge"]),
            v("485-fabric", "2026-09-20", "release", &["fabric"]),
            v("485a", "2026-09-15", "alpha", &["neoforge"]),
            v("484", "2026-09-10", "release", &["neoforge"]),
            v("483", "2026-09-01", "beta", &["neoforge"]),
            v("482", "2026-08-20", "release", &["neoforge"]),
            v("481", "2026-08-10", "release", &["neoforge"]),
        ];
        let ids = |since: &str| -> Vec<String> {
            older_fitting_in(&versions, since, "1.21.1", &["neoforge".to_string()], &[]).iter().map(|x| x["id"].as_str().unwrap_or("").to_string()).collect()
        };
        assert_eq!(ids("2026-10-05"), vec!["486", "484", "483", "482"], "newest first, no alpha, no other loader, at most four downloads");
        assert_eq!(ids("2026-08-20"), vec!["481"], "only files older than the one that did not fit");
        assert!(ids("").is_empty(), "a version without a date has no «older» to step back to");
        let around: Vec<String> = other_fitting_in(&versions, "484", "1.21.1", &["neoforge".to_string()], &[]).iter().map(|x| x["id"].as_str().unwrap_or("").to_string()).collect();
        assert_eq!(around, vec!["487", "486", "483", "482"], "a file another mod of the build refuses gives way to its neighbours on both sides, newest first, itself and alphas left out");
    }

    /// Failed pick -> whether the audit may still offer «Поставить» as a retry.
    #[test]
    fn a_settled_lookup_leaves_nothing_to_retry() {
        let url = "https://api.millida.net/v2/launcher/mr/v2/project/Thaumcraft/version";
        let versions = vec![json!({ "game_versions": ["1.20.1"] })];
        let cases: [(String, bool, &str); 5] = [
            (format!("404 Not Found от {}", url), true, "30.10: Thaumcraft is no Modrinth project, the button only repeated this 404"),
            (no_file_text(&versions, "1.7.10"), true, "the project exists but ships nothing for this game version"),
            ("нет версии под 1.7.10 · forge (есть под 1.20.1)".to_string(), true, "the same answer from the strict pick"),
            (format!("502 Bad Gateway от {}", url), false, "the mirror was down: a later click may succeed"),
            (format!("нет связи (timeout) — {}", url), false, "the line dropped before Modrinth answered"),
        ];
        for (err, settled, why) in cases {
            assert_eq!(lookup_settled(&err), settled, "{}: {}", why, err);
        }
    }

    #[test]
    fn modrinth_files_come_only_from_their_cdn() {
        assert!(modrinth_file_url_ok("https://cdn.modrinth.com/data/AANobbMI/versions/x/sodium.jar"));
        assert!(!modrinth_file_url_ok("http://cdn.modrinth.com/data/x.jar"));
        assert!(!modrinth_file_url_ok("https://cdn.modrinth.com.evil.io/x.jar"));
        assert!(!modrinth_file_url_ok("https://evil.io/cdn.modrinth.com/x.jar"));
        assert!(!modrinth_file_url_ok("https://cdn.modrinth.com@evil.io/x.jar"));
        assert!(!modrinth_file_url_ok(""));
    }

    fn ver(games: &[&str], loaders: &[&str]) -> Value {
        json!({ "game_versions": games, "loaders": loaders })
    }

    fn file(id: &str, channel: &str, loader: &str) -> Value {
        json!({ "id": id, "version_type": channel, "game_versions": ["1.21.11"], "loaders": [loader] })
    }

    fn picked(v: Option<Value>) -> String {
        v.and_then(|v| v["id"].as_str().map(String::from)).unwrap_or_default()
    }

    /// Modrinth's own order, newest first: the Sodium list of 13.10.2026.
    fn sodium() -> Vec<Value> {
        vec![file("0.8.15-beta.1", "beta", "fabric"), file("0.8.14", "release", "fabric"), file("0.8.14-beta.2", "beta", "fabric"), file("0.8.13", "release", "fabric")]
    }

    #[test]
    fn an_install_takes_the_release_and_not_the_newer_beta() {
        let fabric = vec!["fabric".to_string()];
        assert_eq!(picked(pick_version(&sodium(), "1.21.11", &fabric, &[])), "0.8.14", "Reese's Sodium Options asks for this exact release");
        let only_betas = vec![file("b2", "beta", "fabric"), file("a3", "alpha", "fabric"), file("b1", "beta", "fabric")];
        assert_eq!(picked(pick_version(&only_betas, "1.21.11", &fabric, &[])), "b2", "a project without releases still installs, newest beta first");
        let only_alphas = vec![file("a2", "alpha", "fabric"), file("a1", "alpha", "fabric")];
        assert_eq!(picked(pick_version(&only_alphas, "1.21.11", &fabric, &[])), "a2");
        let untyped = vec![json!({ "id": "x", "game_versions": ["1.21.11"], "loaders": ["fabric"] })];
        assert_eq!(picked(pick_version(&untyped, "1.21.11", &fabric, &[])), "x", "a file without a channel is a release");
        assert_eq!(picked(pick_version(&sodium(), "26.2", &fabric, &[])), "", "another game version is never picked");
    }

    #[test]
    fn an_update_never_swaps_the_own_loader_file_for_a_bridged_one() {
        let v = |id: &str, loader: &str, kind: &str| serde_json::json!({"id": id, "game_versions": ["1.21.1"], "loaders": [loader], "version_type": kind});
        // Newest first, as Modrinth lists them. The build runs a NeoForge release the project lists
        // for another game version; only NeoForge betas and a Fabric release fit 1.21.1.
        let mut installed = v("neo-rel", "neoforge", "release");
        installed["game_versions"] = serde_json::json!(["1.21"]);
        let list = vec![v("fabric-new", "fabric", "release"), v("neo-beta", "neoforge", "beta"), installed];
        let neo = vec!["neoforge".to_string()];
        let bridged = vec!["fabric".to_string()];
        let got = pick_update(&list, "neo-rel", "1.21.1", &neo, &bridged).map(|x| x["id"].as_str().unwrap_or("").to_string());
        assert_eq!(got, None, "no NeoForge release to move to: the file stays, the Fabric jar never replaces it");
        let only_fabric = vec![v("fabric-new", "fabric", "release")];
        let got = pick_update(&only_fabric, "", "1.21.1", &neo, &bridged).map(|x| x["id"].as_str().unwrap_or("").to_string());
        assert_eq!(got.as_deref(), Some("fabric-new"), "a Fabric-only project still comes through the bridge");
    }

    #[test]
    fn the_own_loader_wins_over_a_steadier_bridged_file() {
        let forge = vec!["forge".to_string()];
        let bridged = vec!["fabric".to_string()];
        let both = vec![file("fabric-release", "release", "fabric"), file("forge-beta", "beta", "forge")];
        assert_eq!(picked(pick_version(&both, "1.21.11", &forge, &bridged)), "forge-beta");
        assert_eq!(picked(pick_version(&both[..1], "1.21.11", &forge, &bridged)), "fabric-release");
        assert_eq!(picked(pick_version(&both[..1], "1.21.11", &forge, &[])), "");
    }

    /// (installed id, expected update)
    #[test]
    fn an_update_never_steps_onto_a_rougher_channel_and_never_back() {
        let fabric = vec!["fabric".to_string()];
        let cases = [
            ("0.8.14", "0.8.14", "on the newest release: the beta above it is not an update"),
            ("0.8.13", "0.8.14", "an older release moves to the newest release, past the beta"),
            ("0.8.14-beta.2", "0.8.15-beta.1", "a beta moves to the newest file a beta may take"),
            ("0.8.15-beta.1", "0.8.15-beta.1", "on the newest beta: the older release is not an update"),
            ("", "0.8.15-beta.1", "an unknown file is updated as before"),
            ("not-listed", "0.8.15-beta.1", "an id the project does not list is updated as before"),
        ];
        for (installed, want, why) in cases {
            assert_eq!(picked(pick_update(&sodium(), installed, "1.21.11", &fabric, &[])), want, "{}", why);
        }
        let alpha_on_top = vec![file("a9", "alpha", "fabric"), file("b5", "beta", "fabric"), file("r1", "release", "fabric")];
        assert_eq!(picked(pick_update(&alpha_on_top, "b5", "1.21.11", &fabric, &[])), "b5", "a beta does not move to an alpha");
        assert_eq!(picked(pick_update(&alpha_on_top, "a9", "1.21.11", &fabric, &[])), "a9");
    }

    /// input -> verdict. A file that targets another game version installs fine
    /// and then keeps the game from starting, so "close enough" must never pass.
    #[test]
    fn only_exact_game_version_and_loader_fit() {
        let fabric = vec!["fabric".to_string()];
        let quilt = vec!["quilt".to_string(), "fabric".to_string()];

        // exact match on both axes
        assert!(version_fits(&ver(&["26.1.2"], &["fabric"]), "26.1.2", &fabric));
        // the reported bug: 1.21.11 content offered for a 26.1.2 build
        assert!(!version_fits(&ver(&["1.21.11"], &["fabric"]), "26.1.2", &fabric),
            "content for another game version must not be treated as compatible");
        // right version, wrong loader
        assert!(!version_fits(&ver(&["26.1.2"], &["forge"]), "26.1.2", &fabric),
            "a Forge file must not land in a Fabric build");
        // Quilt also loads Fabric mods
        assert!(version_fits(&ver(&["26.1.2"], &["fabric"]), "26.1.2", &quilt));
        // resource packs carry no loader: an empty filter matches anything
        assert!(version_fits(&ver(&["26.1.2"], &[] as &[&str]), "26.1.2", &[]));
    }

    /// вход -> вердикт. Установка выбранной версии обходила проверку целиком,
    /// поэтому Fabric-мод из вкладки «Версии» вставал в Forge-сборку молча.
    #[test]
    fn a_hand_picked_version_is_still_judged_by_the_build() {
        let forge = vec!["forge".to_string()];
        let bridged = vec!["fabric".to_string()];

        assert!(fits_build(&ver(&["1.20.1"], &["forge"]), "1.20.1", &forge, &[]));
        assert!(!fits_build(&ver(&["1.20.1"], &["fabric"]), "1.20.1", &forge, &[]),
            "Fabric-файл не должен вставать в Forge-сборку");
        assert!(!fits_build(&ver(&["1.19.2"], &["forge"]), "1.20.1", &forge, &[]),
            "чужая версия игры ломает запуск так же");
        assert!(fits_build(&ver(&["1.20.1"], &["fabric"]), "1.20.1", &forge, &bridged),
            "со Sinytra Connector Fabric-файл сборке подходит");
        assert_eq!(version_target(&ver(&["1.20.1"], &["fabric"])), "1.20.1 · fabric");
    }

    #[test]
    fn mismatch_text_lists_versions_the_project_ships() {
        let versions = vec![ver(&["1.21.11", "1.21.10"], &["fabric"]), ver(&["1.21.9"], &["fabric"])];
        let text = known_game_versions(&versions);
        assert!(text.contains("1.21.11") && text.contains("1.21.9"),
            "the user must see what the project is actually built for, got: {}", text);
    }
}
