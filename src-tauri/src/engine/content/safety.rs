// Mod check before launch: the sha1 of each jar is compared with Modrinth and CurseForge, then with the Millida blocked-file list, then we look inside the jar for suspicious calls.
// Only file hashes go to the network. The mods themselves and their names do not.
//! Checking the jars in a build before they run.
//!
//! After fractureiser this is basic hygiene, not paranoia: a mod is arbitrary
//! Java running with the player's account. Three questions get asked about
//! every file — does a catalogue know this exact byte sequence, is it on the
//! block list, and does the jar itself do things a mod has no business doing.
//!
//! The verdicts are deliberately blunt about what they mean. "Unknown" is not
//! an accusation: hand-built and private jars are legitimately unknown, and
//! saying otherwise would train players to ignore the report.

use std::collections::HashMap;
use std::io::Read;
use std::path::Path;

use serde::Serialize;

use crate::engine::*;

use super::defender::{self, AvVerdict};
use super::threats::built_in_reasons;

const BLOCKLIST_PATH: &str = "/launcher/mod-blocklist";
const BLOCKLIST_TTL: std::time::Duration = std::time::Duration::from_secs(6 * 60 * 60);
/// Bigger jars exist (kitchen-sink packs, shader libraries), they are simply
/// not read entry by entry: the heuristics are a cheap first pass, not an
/// antivirus.
const MAX_SCAN_BYTES: u64 = 64 * 1024 * 1024;
const MAX_ENTRIES: usize = 4000;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModVerdict {
    pub file: String,
    pub title: String,
    /// "ok" | "unknown" | "suspicious" | "blocked"
    pub verdict: String,
    pub reasons: Vec<String>,
    pub sha1: String,
    /// Where the file was recognised: "modrinth" | "curseforge" | "" .
    pub source: String,
    pub enabled: bool,
    pub size: u64,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SafetyReport {
    pub profile: String,
    pub checked: u32,
    pub ok: u32,
    pub unknown: u32,
    pub suspicious: u32,
    pub blocked: u32,
    pub items: Vec<ModVerdict>,
    pub checked_at: u64,
    /// Set when the block list could not be fetched: the report is then based
    /// on catalogues and heuristics only, and says so.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub note: String,
}

/// Findings from reading one jar: the reasons to show, and how many of them
/// were strong enough to matter on their own.
type Inspection = (Vec<String>, u32);

/// Byte patterns inside class files. Each one is normal on its own — the
/// verdict needs two independent ones, because a mod that downloads its own
/// assets or spawns a helper process is ordinary.
struct Marker {
    needle: &'static [u8],
    reason: &'static str,
    /// Strong markers are the ones no ordinary client mod needs at all.
    strong: bool,
}

const MARKERS: &[Marker] = &[
    Marker { needle: b"defineClass", reason: "грузит классы в обход загрузчика модов", strong: true },
    Marker { needle: b"java/lang/Runtime", reason: "запускает сторонние процессы", strong: false },
    Marker { needle: b"ProcessBuilder", reason: "запускает сторонние процессы", strong: false },
    Marker { needle: b"pastebin.com", reason: "тянет код с pastebin", strong: true },
    Marker { needle: b"raw.githubusercontent.com", reason: "тянет файлы напрямую с GitHub", strong: false },
    Marker { needle: b"discord.com/api/webhooks", reason: "шлёт данные в Discord-вебхук", strong: true },
    Marker { needle: b"AppData\\Roaming\\.minecraft\\launcher_profiles.json", reason: "читает файл сессии лаунчера", strong: true },
    Marker { needle: b"user.home", reason: "лезет в домашнюю папку", strong: false },
    Marker { needle: b"javax/crypto/Cipher", reason: "расшифровывает вложенные данные", strong: false },
    Marker { needle: b"Robot", reason: "управляет мышью и клавиатурой", strong: false },
];

/// A class file hidden under another extension: the loader would never read it,
/// so the only reason to ship one is to load it at runtime.
fn disguised_class(name: &str, head: &[u8]) -> bool {
    let low = name.to_ascii_lowercase();
    let looks_harmless = [".png", ".txt", ".json", ".lang", ".dat", ".bin"]
        .iter()
        .any(|ext| low.ends_with(ext));
    looks_harmless && head.starts_with(&[0xCA, 0xFE, 0xBA, 0xBE])
}

fn has_metadata(names: &[String]) -> bool {
    names.iter().any(|n| {
        matches!(
            n.as_str(),
            "fabric.mod.json" | "quilt.mod.json" | "META-INF/mods.toml" | "META-INF/neoforge.mods.toml" | "mcmod.info"
        )
    })
}

/// Reads the jar and returns the reasons to look closer, plus how many of them
/// were strong.
fn inspect_jar(path: &Path) -> Inspection {
    let mut reasons: Vec<String> = vec![];
    let mut strong = 0u32;
    let Ok(meta) = std::fs::metadata(path) else { return (reasons, strong) };
    if meta.len() > MAX_SCAN_BYTES {
        return (reasons, strong);
    }
    let Ok(file) = std::fs::File::open(path) else { return (reasons, strong) };
    let Ok(mut zip) = zip::ZipArchive::new(file) else {
        reasons.push("Файл не открывается как jar".into());
        return (reasons, 1);
    };
    let mut names: Vec<String> = vec![];
    let mut hits: Vec<(String, bool)> = vec![];
    let (mut disguised, mut nested) = (0u32, 0u32);
    let mut has_code = false;
    for i in 0..zip.len().min(MAX_ENTRIES) {
        let Ok(mut entry) = zip.by_index(i) else { continue };
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        names.push(name.clone());
        let mut buf = Vec::new();
        // Only the beginning of an entry is read: constants live in the class
        // constant pool, and reading whole resource packs would make the scan
        // as slow as unpacking the build.
        let _ = entry.by_ref().take(512 * 1024).read_to_end(&mut buf);
        if name.ends_with(".class") {
            has_code = true;
            for m in MARKERS {
                if buf.windows(m.needle.len()).any(|w| w == m.needle) && !hits.iter().any(|(r, _)| r == m.reason) {
                    hits.push((m.reason.to_string(), m.strong));
                }
            }
        } else if disguised_class(&name, &buf) {
            disguised += 1;
        } else if name.ends_with(".jar") && buf.starts_with(b"PK") {
            nested += 1;
        }
    }
    hits.extend(counted_findings(disguised, nested));
    for (reason, is_strong) in hits {
        reasons.push(reason);
        if is_strong {
            strong += 1;
        }
    }
    if has_code && !has_metadata(&names) {
        reasons.push("Код есть, а описания мода нет — загрузчик такой файл не признаёт".into());
        strong += 1;
    }
    (reasons, strong)
}

/// Findings that repeat per entry are one finding each: Fabric API alone
/// bundles dozens of module jars, and a line per jar buried the report. A
/// second disguised class is also not a second independent sign.
fn counted_findings(disguised: u32, nested: u32) -> Vec<(String, bool)> {
    let mut out = vec![];
    match disguised {
        0 => {}
        1 => out.push(("В архиве лежит класс под видом ресурса".to_string(), true)),
        n => out.push((format!("В архиве лежат классы под видом ресурсов — {} шт.", n), true)),
    }
    match nested {
        0 => {}
        1 => out.push(("Внутри лежит ещё один jar".to_string(), false)),
        n => out.push((format!("Внутри лежат вложенные jar — {} шт.", n), false)),
    }
    out
}

const MILLIDA_PATCH: &str = "Подменяет проверки мода Millida, чтобы открыть косметику без покупки. С ним косметика Millida не работает";
const MILLIDA_MOD_ID: &str = "millida";
const LOADER_METADATA: [&str; 4] = ["fabric.mod.json", "quilt.mod.json", "META-INF/mods.toml", "META-INF/neoforge.mods.toml"];
const MAX_METADATA_BYTES: u64 = 256 * 1024;

/// An add-on to our mod: it declares our mod as a dependency without shipping
/// our classes. The only such jars seen so far rewrite what the player owns;
/// the mod itself also refuses foreign patches, this only spares the launch.
pub(crate) fn patches_millida(path: &Path) -> bool {
    let Ok(file) = std::fs::File::open(path) else { return false };
    let Ok(mut zip) = zip::ZipArchive::new(file) else { return false };
    if zip.file_names().any(|name| name.starts_with("net/millida/")) {
        return false;
    }
    LOADER_METADATA.iter().any(|meta| {
        let Ok(entry) = zip.by_name(meta) else { return false };
        let mut text = String::new();
        entry.take(MAX_METADATA_BYTES).read_to_string(&mut text).is_ok() && names_millida(meta, &text)
    })
}

fn names_millida(meta: &str, text: &str) -> bool {
    if meta.ends_with(".toml") {
        return text.lines().any(|line| {
            let compact: String = line.chars().filter(|c| !c.is_whitespace()).collect();
            compact.starts_with("modId=\"millida\"") || compact.starts_with("modId='millida'")
        });
    }
    let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else { return false };
    let fabric = ["depends", "recommends", "suggests"].iter().any(|key| v[key].get(MILLIDA_MOD_ID).is_some());
    let quilt = v["quilt_loader"]["depends"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|dep| dep.as_str() == Some(MILLIDA_MOD_ID) || dep["id"].as_str() == Some(MILLIDA_MOD_ID));
    fabric || quilt
}

/// Jars already read and found not to patch our mod: `name|size|mtime`. A jar's contents do not
/// change while its size and modification time stay, so a launch opens only new and changed jars
/// (a hundred-mod build used to be opened jar by jar on every Play, seconds on a slow disk).
fn patch_scan_memo(profile: &str) -> std::path::PathBuf {
    profile_dir(profile).join("millida-patch-scan.json")
}

fn patch_scan_key(jar: &Jar) -> String {
    let (size, mtime) = super::localmeta::file_stamp(&jar.path);
    format!("{}|{}|{}", jar.file, size, mtime)
}

/// The files among `jars` (enabled ones only) that patch our mod, and the memo to store: the keys of
/// every enabled jar found clean, old ones dropped. Unread jars are read side by side.
fn scan_for_patches(jars: &[Jar], known: &std::collections::HashSet<String>) -> (Vec<String>, Vec<String>) {
    let keyed: Vec<(&Jar, String)> = jars.iter().filter(|j| j.enabled).map(|j| (j, patch_scan_key(j))).collect();
    let mut clean: Vec<String> = keyed.iter().filter(|(_, k)| known.contains(k)).map(|(_, k)| k.clone()).collect();
    let todo: Vec<&(&Jar, String)> = keyed.iter().filter(|(_, k)| !known.contains(k)).collect();
    let mut found: Vec<String> = vec![];
    if !todo.is_empty() {
        let lanes = todo.len().min(4);
        let per = todo.len().div_ceil(lanes);
        let done: Vec<Vec<(String, String, bool)>> = std::thread::scope(|s| {
            let handles: Vec<_> = todo
                .chunks(per)
                .map(|chunk| {
                    s.spawn(move || {
                        chunk.iter().map(|(j, k)| (j.file.clone(), k.clone(), patches_millida(&j.path))).collect::<Vec<_>>()
                    })
                })
                .collect();
            handles.into_iter().map(|h| h.join().unwrap_or_default()).collect()
        });
        for (file, key, patches) in done.into_iter().flatten() {
            if patches {
                found.push(file);
            } else {
                clean.push(key);
            }
        }
    }
    clean.sort();
    (found, clean)
}

/// Turns off the add-ons of our mod before a launch with it. Returns the files
/// turned off and the files that could not be.
pub(crate) async fn disable_millida_patches(profile: &str) -> Result<(Vec<String>, Vec<String>), String> {
    let jars = jars_of(profile);
    let memo = patch_scan_memo(profile);
    let found: Vec<String> = tauri::async_runtime::spawn_blocking(move || {
        let mut known: Vec<String> = std::fs::read(&memo).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        known.sort();
        let set: std::collections::HashSet<String> = known.iter().cloned().collect();
        let (found, clean) = scan_for_patches(&jars, &set);
        if clean != known {
            let _ = write_json_atomic(&memo, &clean);
        }
        found
    })
    .await
    .map_err(|e| format!("фоновая задача прервалась: {e}"))?;
    let (mut off, mut stuck) = (vec![], vec![]);
    for file in found {
        match toggle_content(profile, "mod", &file, false) {
            Ok(()) => off.push(file),
            Err(e) => stuck.push(format!("{file} ({e})")),
        }
    }
    Ok((off, stuck))
}

pub(super) fn blocklist_cache() -> std::path::PathBuf {
    data_dir().join("cache").join("mod-blocklist.json")
}

pub(super) fn blocklist_url() -> String {
    format!("{}{}", MILLIDA_API, BLOCKLIST_PATH)
}

/// Hashes the launcher refuses to vouch for, published by the API. A failure to
/// fetch is reported, never silently treated as "nothing is blocked".
async fn blocklist() -> Result<HashMap<String, String>, String> {
    let cache = blocklist_cache();
    // List of blocked hashes from api.millida.net (cached for 6 hours).
    let v = get_json_fresh(&blocklist_url(), &cache, BLOCKLIST_TTL).await?;
    let mut out = built_in_reasons();
    for item in v["items"].as_array().into_iter().flatten() {
        let Some(sha1) = item["sha1"].as_str() else { continue };
        let why = item["reason"].as_str().unwrap_or("Файл в списке вредоносных").to_string();
        out.insert(sha1.to_ascii_lowercase(), why);
    }
    Ok(out)
}

const MILLIDA_SOURCE: &str = "millida";

/// Only files named like our mod are hashed a second time: sha256 is what the
/// signed version list carries, and reading every jar twice would slow the scan.
fn own_mod_sha256(file: &str, path: &Path) -> Option<String> {
    if !is_millida_mod_file(&file.to_ascii_lowercase()) {
        return None;
    }
    std::fs::read(path).ok().map(|bytes| sha256_hex(&bytes).to_ascii_lowercase())
}

fn is_official(own_sha256: Option<&str>, official: &std::collections::HashSet<String>) -> bool {
    own_sha256.is_some_and(|sha| official.contains(sha))
}

struct Jar {
    file: String,
    path: std::path::PathBuf,
    enabled: bool,
    size: u64,
}

fn jars_of(profile: &str) -> Vec<Jar> {
    let dir = profile_dir(profile).join("mods");
    let mut out = vec![];
    let Ok(rd) = std::fs::read_dir(&dir) else { return out };
    for e in rd.flatten() {
        let raw = e.file_name().to_string_lossy().to_string();
        let (name, enabled) = match raw.strip_suffix(".disabled") {
            Some(base) => (base.to_string(), false),
            None => (raw.clone(), true),
        };
        if !name.ends_with(".jar") {
            continue;
        }
        let Ok(meta) = e.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        out.push(Jar { file: name, path: e.path(), enabled, size: meta.len() });
    }
    out
}

/// Verdict for one file, from the three sources in order of authority: the
/// block list decides, then the catalogues vouch, then the jar itself is read.
fn verdict_for(
    jar: &Jar,
    sha1: String,
    blocked: Option<&String>,
    catalog: Option<&str>,
    title: String,
    inspected: Inspection,
) -> ModVerdict {
    let (reasons, strong) = inspected;
    if let Some(why) = blocked {
        return ModVerdict {
            file: jar.file.clone(),
            title,
            verdict: "blocked".into(),
            reasons: vec![why.clone()],
            sha1,
            source: String::new(),
            enabled: jar.enabled,
            size: jar.size,
        };
    }
    // A catalogue match proves the bytes are the ones thousands of players got
    // from the same page — it does not prove the mod is harmless, so strong
    // findings still surface.
    let known = catalog.unwrap_or("");
    let verdict = if strong >= 2 || (strong >= 1 && known.is_empty() && reasons.len() >= 2) {
        "suspicious"
    } else if known.is_empty() {
        "unknown"
    } else {
        "ok"
    };
    let mut reasons = reasons;
    if verdict == "unknown" {
        reasons.insert(0, "Этого файла нет ни в Modrinth, ни в CurseForge — проверь, откуда он".into());
    }
    ModVerdict {
        file: jar.file.clone(),
        title,
        verdict: verdict.into(),
        reasons,
        sha1,
        source: known.to_string(),
        enabled: jar.enabled,
        size: jar.size,
    }
}

pub async fn scan_safety(profile: String) -> Result<SafetyReport, String> {
    let jars = jars_of(&profile);
    if jars.is_empty() {
        return Ok(SafetyReport { profile, checked_at: now_secs(), ..Default::default() });
    }
    let manifest = load_content_manifest(&profile);
    let metas = local_meta_map(&profile, "mod");

    let files: Vec<(String, std::path::PathBuf)> = jars.iter().map(|j| (j.file.clone(), j.path.clone())).collect();
    let scanned: Vec<(Option<String>, Option<String>, Inspection, bool)> =
        tauri::async_runtime::spawn_blocking(move || {
            files
                .iter()
                .map(|(name, p)| (file_sha1(p), own_mod_sha256(name, p), inspect_jar(p), patches_millida(p)))
                .collect()
        })
        .await
        .map_err(|e| format!("фоновая задача прервалась: {e}"))?;

    let hashes: Vec<String> = scanned.iter().filter_map(|(h, ..)| h.clone()).collect();
    // The sha1 hashes of your jars go to Modrinth to find out if the file is known.
    let known_remote = versions_by_hash(&hashes).await;
    let official = official_jar_sha256s().await;
    let (blocked, note) = match blocklist().await {
        Ok(map) => (map, String::new()),
        Err(e) => (built_in_reasons(), format!("Список вредоносных файлов недоступен ({}) — проверка шла по каталогам и содержимому", e)),
    };

    let mut report = SafetyReport { profile: profile.clone(), checked_at: now_secs(), note, ..Default::default() };
    let patch_reason = MILLIDA_PATCH.to_string();
    for (jar, (sha1, own, inspected, patch)) in jars.iter().zip(scanned) {
        let sha1 = sha1.unwrap_or_default().to_ascii_lowercase();
        let entry = manifest.iter().find(|e| e.kind == "mod" && e.file_name == jar.file);
        let catalog = if known_remote.contains_key(&sha1) {
            Some("modrinth")
        } else if is_official(own.as_deref(), &official) {
            Some(MILLIDA_SOURCE)
        } else if entry.map(|e| !e.sha1.is_empty() && e.sha1.eq_ignore_ascii_case(&sha1)).unwrap_or(false) {
            Some(if entry.map(|e| e.project_id.starts_with("cf:")).unwrap_or(false) { "curseforge" } else { "modrinth" })
        } else {
            None
        };
        let title = entry
            .map(|e| e.title.clone())
            .filter(|t| !t.is_empty())
            .or_else(|| metas.get(&jar.file).map(|m| m.title.clone()).filter(|t| !t.is_empty()))
            .unwrap_or_else(|| jar.file.clone());
        let why = blocked.get(&sha1).or(patch.then_some(&patch_reason));
        let v = verdict_for(jar, sha1.clone(), why, catalog, title, inspected);
        report.add(v);
    }
    report.worst_first();
    Ok(report)
}

impl SafetyReport {
    fn add(&mut self, v: ModVerdict) {
        match v.verdict.as_str() {
            "blocked" => self.blocked += 1,
            "suspicious" => self.suspicious += 1,
            "unknown" => self.unknown += 1,
            _ => self.ok += 1,
        }
        self.checked += 1;
        self.items.push(v);
    }

    /// Worst first: a report opens on what needs a decision.
    fn worst_first(&mut self) {
        let rank = |v: &str| match v {
            "blocked" => 0,
            "suspicious" => 1,
            "unknown" => 2,
            _ => 3,
        };
        self.items.sort_by_key(|i| (rank(&i.verdict), i.title.to_lowercase()));
    }
}

const MAX_PICKED_FILES: usize = 50;

/// sha1, CurseForge fingerprint, sha256 of a file named like our mod, jar findings, the system antivirus
/// and whether it patches our mod, per picked file.
type PickedScan = (Option<String>, Option<u32>, Option<String>, Inspection, AvVerdict, bool);

/// The system antivirus outranks every other source: a hit is "blocked" even
/// for a catalogue file, because a catalogue only proves where the bytes came from.
fn with_antivirus(mut v: ModVerdict, av: &AvVerdict) -> ModVerdict {
    if let AvVerdict::Threat(name) = av {
        v.verdict = "blocked".into();
        v.reasons.insert(0, format!("Антивирус Windows нашёл угрозу: {name}"));
    }
    v
}

/// Checks files the player picks in the system dialog, outside any build: the
/// block list, Modrinth and CurseForge, the jar itself and, on Windows, Defender.
/// The paths come from the dialog the core opened, never from the webview.
pub async fn scan_picked_files() -> Result<Option<SafetyReport>, String> {
    let picked = pick_files(
        dialog()
            .add_filter(crate::engine::ui("Моды и архивы"), &["jar", "zip", "litemod"])
            .set_title(crate::engine::ui("Какие файлы проверить")),
    )
    .await;
    let Some(paths) = picked.filter(|p| !p.is_empty()) else { return Ok(None) };
    if paths.len() > MAX_PICKED_FILES {
        return Err(format!("За раз можно проверить до {MAX_PICKED_FILES} файлов"));
    }
    let jars: Vec<Jar> = paths
        .into_iter()
        .filter_map(|path| {
            let meta = std::fs::metadata(&path).ok().filter(|m| m.is_file())?;
            let file = path.file_name()?.to_string_lossy().to_string();
            Some(Jar { file, path, enabled: true, size: meta.len() })
        })
        .collect();

    let files: Vec<(String, std::path::PathBuf)> = jars.iter().map(|j| (j.file.clone(), j.path.clone())).collect();
    let scanned: Vec<PickedScan> = tauri::async_runtime::spawn_blocking(move || {
        files
            .iter()
            .map(|(name, p)| {
                (file_sha1(p), fingerprint_file(p), own_mod_sha256(name, p), inspect_jar(p), defender::scan_file(p), patches_millida(p))
            })
            .collect()
    })
    .await
    .map_err(|e| format!("фоновая задача прервалась: {e}"))?;

    let hashes: Vec<String> = scanned.iter().filter_map(|(h, ..)| h.as_ref().map(|h| h.to_ascii_lowercase())).collect();
    let prints: Vec<u32> = scanned.iter().filter_map(|(_, p, ..)| *p).collect();
    let mut notes: Vec<String> = vec![];
    let modrinth = match versions_by_hash_checked(&hashes).await {
        Ok(found) => found,
        Err(e) => {
            notes.push(format!("Modrinth не ответил ({e}) — файлы оттуда могли попасть в неизвестные"));
            HashMap::new()
        }
    };
    let curseforge: std::collections::HashSet<u32> = cf_by_fingerprint(&prints)
        .await
        .iter()
        .filter_map(|m| m["file"]["fileFingerprint"].as_u64().map(|v| v as u32))
        .collect();
    let blocked = match blocklist().await {
        Ok(map) => map,
        Err(e) => {
            notes.push(format!("Список вредоносных файлов недоступен ({e})"));
            built_in_reasons()
        }
    };
    if let Some(AvVerdict::Unavailable(why)) = scanned.iter().map(|(.., av, _)| av).find(|av| matches!(av, AvVerdict::Unavailable(_))) {
        notes.push(why.clone());
    }
    let official = official_jar_sha256s().await;

    let mut report = SafetyReport { checked_at: now_secs(), note: notes.join("
"), ..Default::default() };
    let patch_reason = MILLIDA_PATCH.to_string();
    for (jar, (sha1, print, own, inspected, av, patch)) in jars.iter().zip(scanned) {
        let sha1 = sha1.unwrap_or_default().to_ascii_lowercase();
        let catalog = if modrinth.contains_key(&sha1) {
            Some("modrinth")
        } else if print.is_some_and(|p| curseforge.contains(&p)) {
            Some("curseforge")
        } else if is_official(own.as_deref(), &official) {
            Some(MILLIDA_SOURCE)
        } else {
            None
        };
        let why = blocked.get(&sha1).or(patch.then_some(&patch_reason));
        let v = verdict_for(jar, sha1.clone(), why, catalog, jar.file.clone(), inspected);
        report.add(with_antivirus(v, &av));
    }
    report.worst_first();
    Ok(Some(report))
}

/// Turns off every file the scan refused to vouch for. Blocked and suspicious
/// only: "unknown" is most of a hand-assembled build.
pub fn quarantine(profile: &str, files: Vec<String>) -> Result<u32, String> {
    let mut done = 0;
    for name in files {
        let file = safe_file_name(&name)?;
        toggle_content(profile, "mod", &file, false)?;
        done += 1;
    }
    Ok(done)
}

pub(crate) fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn jar(file: &str) -> Jar {
        Jar { file: file.into(), path: std::path::PathBuf::from(file), enabled: true, size: 1024 }
    }

    #[test]
    fn the_system_antivirus_outranks_the_catalogues() {
        let cases: [(&str, Option<&str>, AvVerdict, &str, &str); 4] = [
            ("sodium.jar", Some("modrinth"), AvVerdict::Clean, "ok", "a clean scan does not change a catalogue verdict"),
            (
                "sodium.jar",
                Some("modrinth"),
                AvVerdict::Threat("Trojan:Java/Fractureiser.A".into()),
                "blocked",
                "a catalogue only proves where the bytes came from: an infected upload is still infected",
            ),
            ("custom.jar", None, AvVerdict::Threat("X".into()), "blocked", "an unknown file with a hit is dangerous, not merely unknown"),
            (
                "custom.jar",
                None,
                AvVerdict::Unavailable("off".into()),
                "unknown",
                "a missing antivirus is not evidence either way and must not read as clean",
            ),
        ];
        for (file, catalog, av, want, why) in cases {
            let v = with_antivirus(verdict_for(&jar(file), "aa".into(), None, catalog, file.into(), (vec![], 0)), &av);
            assert_eq!(v.verdict, want, "{why}");
            if want == "blocked" {
                assert!(v.reasons[0].starts_with("Антивирус Windows нашёл угрозу"), "the player must see why: {:?}", v.reasons);
            }
        }
    }

    /// input -> verdict. The whole point of the report is that a player can act
    /// on it, which only works while "opasno" is rare and means something.
    #[test]
    fn verdicts_separate_a_finding_from_an_unknown_file() {
        struct Case {
            file: &'static str,
            catalog: Option<&'static str>,
            reasons: Vec<String>,
            strong: u32,
            want: &'static str,
            why: &'static str,
        }
        let cases: [Case; 5] = [
            Case {
                file: "sodium.jar",
                catalog: Some("modrinth"),
                reasons: vec![],
                strong: 0,
                want: "ok",
                why: "файл из каталога без находок",
            },
            Case {
                file: "custom.jar",
                catalog: None,
                reasons: vec![],
                strong: 0,
                want: "unknown",
                why: "самосбор — не обвинение, просто неизвестен",
            },
            Case {
                file: "loader.jar",
                catalog: None,
                reasons: vec!["грузит классы в обход загрузчика модов".into(), "тянет код с pastebin".into()],
                strong: 2,
                want: "suspicious",
                why: "два сильных признака — это уже находка",
            },
            Case {
                file: "helper.jar",
                catalog: Some("modrinth"),
                reasons: vec!["запускает сторонние процессы".into()],
                strong: 0,
                want: "ok",
                why: "один слабый признак у файла из каталога — обычный мод",
            },
            Case {
                file: "weird.jar",
                catalog: None,
                reasons: vec!["В архиве лежит класс под видом ресурса".into(), "Внутри лежит ещё один jar".into()],
                strong: 1,
                want: "suspicious",
                why: "сильный признак у файла вне каталогов",
            },
        ];
        for case in cases {
            let v = verdict_for(
                &jar(case.file),
                "a".repeat(40),
                None,
                case.catalog,
                case.file.into(),
                (case.reasons, case.strong),
            );
            assert_eq!(
                v.verdict, case.want,
                "{} должен получить «{}», получил «{}». Зачем случай закреплён: {}",
                case.file, case.want, v.verdict, case.why,
            );
        }
    }

    /// The block list is the only source that can condemn a file outright, and
    /// it must win over a catalogue match: a compromised release is exactly the
    /// case where the catalogue still serves the file.
    #[test]
    fn block_list_beats_a_catalogue_match() {
        let why = "Заражён fractureiser".to_string();
        let v = verdict_for(&jar("sodium.jar"), "b".repeat(40), Some(&why), Some("modrinth"), "Sodium".into(), (vec![], 0));
        assert_eq!(v.verdict, "blocked");
        assert_eq!(v.reasons, vec![why]);
    }

    /// jar contents -> reasons. Fabric API ships dozens of module jars inside,
    /// and the report listed «Внутри лежит ещё один jar» once per module.
    #[test]
    fn repeated_findings_are_reported_once_with_a_count() {
        use std::io::Write;
        let class = [0xCA, 0xFE, 0xBA, 0xBE, 0, 0];
        let jar_bytes: &[u8] = b"PK\x03\x04inner";
        struct Case {
            name: &'static str,
            entries: Vec<(String, Vec<u8>)>,
            want: Vec<&'static str>,
            want_strong: u32,
            why: &'static str,
        }
        let meta = ("fabric.mod.json".to_string(), b"{}".to_vec());
        let cases = [
            Case {
                name: "fabric-api",
                entries: std::iter::once(meta.clone())
                    .chain((0..40).map(|i| (format!("META-INF/jars/module-{}.jar", i), jar_bytes.to_vec())))
                    .collect(),
                want: vec!["Внутри лежат вложенные jar — 40 шт."],
                want_strong: 0,
                why: "сорок модулей — одна строка, а не сорок",
            },
            Case {
                name: "one-nested",
                entries: vec![meta.clone(), ("META-INF/jars/lib.jar".into(), jar_bytes.to_vec())],
                want: vec!["Внутри лежит ещё один jar"],
                want_strong: 0,
                why: "одиночный вложенный jar описан как раньше",
            },
            Case {
                name: "two-disguised",
                entries: vec![meta.clone(), ("a.png".into(), class.to_vec()), ("b.png".into(), class.to_vec())],
                want: vec!["В архиве лежат классы под видом ресурсов — 2 шт."],
                want_strong: 1,
                why: "два одинаковых признака — не два независимых, иначе мод сразу «подозрительный»",
            },
        ];
        let dir = std::env::temp_dir().join(format!("millida-safety-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for case in cases {
            let path = dir.join(format!("{}.jar", case.name));
            {
                let f = std::fs::File::create(&path).unwrap();
                let mut z = zip::ZipWriter::new(f);
                for (name, body) in &case.entries {
                    z.start_file(name.as_str(), zip::write::SimpleFileOptions::default()).unwrap();
                    z.write_all(body).unwrap();
                }
                z.finish().unwrap();
            }
            let (reasons, strong) = inspect_jar(&path);
            assert_eq!(reasons, case.want, "{}: причины {:?}; {}", case.name, reasons, case.why);
            assert_eq!(strong, case.want_strong, "{}: сильных признаков {}; {}", case.name, strong, case.why);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 21.11: the report called our own mod «Неизвестный» and told players to
    /// check where it came from, because it lives on neither Modrinth nor CurseForge.
    #[test]
    fn our_mod_is_vouched_for_by_its_signed_hash_not_its_name() {
        let dir = std::env::temp_dir().join(format!("millida-safety-own-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ours = dir.join("ours.jar");
        let fake = dir.join("fake.jar");
        std::fs::write(&ours, b"signed release").unwrap();
        std::fs::write(&fake, b"something else").unwrap();
        let official: std::collections::HashSet<String> = [sha256_hex(b"signed release")].into_iter().collect();
        let cases: [(&str, &Path, &str, &str); 4] = [
            ("millida-mod-fabric-1.21.11-0.2.51.jar", ours.as_path(), "ok", "the released jar is ours, not an unknown file"),
            ("Millida-Mod-Fabric-1.21.11-0.2.51.jar", ours.as_path(), "ok", "a renamed case on Windows is still the same file"),
            ("millida-mod-fabric-1.21.11-0.2.51.jar", fake.as_path(), "unknown", "a file named like ours with other bytes is not vouched for"),
            ("other.jar", ours.as_path(), "unknown", "only files named like our mod are hashed for this check"),
        ];
        for (name, path, want, why) in cases {
            let own = own_mod_sha256(name, path);
            let catalog = is_official(own.as_deref(), &official).then_some(MILLIDA_SOURCE);
            let v = verdict_for(&jar(name), "c".repeat(40), None, catalog, name.into(), (vec![], 0));
            assert_eq!(v.verdict, want, "{name}: {why}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// jar contents -> is it an add-on that patches our mod. 27.11: a public unlocker
    /// declared `"depends": {"millida": "*"}` and mixed into our ownership checks.
    #[test]
    fn add_ons_of_our_mod_are_told_from_our_mod_and_from_strangers() {
        use std::io::Write;
        let class = vec![0xCA, 0xFE, 0xBA, 0xBE, 0, 0];
        type Entries = Vec<(&'static str, Vec<u8>)>;
        let cases: [(&str, Entries, bool, &str); 7] = [
            (
                "unlocker",
                vec![
                    ("fabric.mod.json", br#"{"id":"millidaunlocker","depends":{"fabricloader":">=0.16","millida":"*"}}"#.to_vec()),
                    ("com/example/EntitlementsMixin.class", class.clone()),
                ],
                true,
                "the unlocker as published",
            ),
            (
                "renamed",
                vec![("fabric.mod.json", br#"{"id":"totally-not-it","suggests":{"millida":"*"}}"#.to_vec())],
                true,
                "a new id does not hide the dependency",
            ),
            (
                "quilt",
                vec![("quilt.mod.json", br#"{"quilt_loader":{"id":"x","depends":[{"id":"millida"}]}}"#.to_vec())],
                true,
                "Quilt lists dependencies as an array",
            ),
            (
                "forge",
                vec![("META-INF/mods.toml", b"[[mods]]\nmodId=\"addon\"\n[[dependencies.addon]]\n    modId = \"millida\"\n".to_vec())],
                true,
                "Forge names the dependency in its own section",
            ),
            (
                "ours",
                vec![
                    ("fabric.mod.json", br#"{"id":"millida","depends":{"millida":"*"}}"#.to_vec()),
                    ("net/millida/core/MillidaCore.class", class.clone()),
                ],
                false,
                "our own jar, whatever version, is never turned off by this",
            ),
            (
                "sodium",
                vec![("fabric.mod.json", br#"{"id":"sodium","depends":{"minecraft":"*"}}"#.to_vec())],
                false,
                "an ordinary mod",
            ),
            (
                "lookalike",
                vec![("fabric.mod.json", br#"{"id":"x","depends":{"millida-ish":"*"}}"#.to_vec())],
                false,
                "only the exact id of our mod counts",
            ),
        ];
        let dir = std::env::temp_dir().join(format!("millida-safety-addon-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for (name, entries, want, why) in cases {
            let path = dir.join(format!("{name}.jar"));
            {
                let mut z = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
                for (entry, body) in &entries {
                    z.start_file(*entry, zip::write::SimpleFileOptions::default()).unwrap();
                    z.write_all(body).unwrap();
                }
                z.finish().unwrap();
            }
            assert_eq!(patches_millida(&path), want, "{name}: {why}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_class_under_a_png_name_is_a_finding() {
        assert!(disguised_class("assets/mod/logo.png", &[0xCA, 0xFE, 0xBA, 0xBE, 0, 0]));
        assert!(!disguised_class("assets/mod/logo.png", b"\x89PNG\r\n\x1a\n"), "настоящая картинка находкой не является");
        assert!(!disguised_class("mod/Main.class", &[0xCA, 0xFE, 0xBA, 0xBE]), "обычный класс лежит под своим именем");
    }
}
