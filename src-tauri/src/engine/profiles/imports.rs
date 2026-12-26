// Search and import of modpacks from other launchers (Prism, MultiMC, Modrinth App, TLauncher, plain .minecraft). Looks in their folders and on other disks
// three levels deep, and only reads folder names and version.json. Accounts and tokens of other launchers are not read.
// Only a path the launcher found itself or the player picked in a dialog is copied into the Millida folder.
use crate::engine::*;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Clone, serde::Serialize)]
pub struct FoundInstance {
    pub name: String,
    pub version: String,
    pub loader: String,
    pub path: String,
    pub source: String,
    /// The instance lives in its own folder of a launcher Millida can take it
    /// from whole (see `move_source_kind`), not in a shared .minecraft.
    pub movable: bool,
}

/// A spinning HDD with a full drive can walk for minutes; the user is waiting on
/// a modal, so the sweep stops with whatever it found by then.
const VOLUME_BUDGET: Duration = Duration::from_secs(12);
const CACHE_TTL: Duration = Duration::from_secs(300);

static CACHE: Mutex<Option<(Instant, Vec<FoundInstance>)>> = Mutex::new(None);

/// Paths the core itself surfaced — a `scan_imports` result or a native dialog
/// pick. `import_instance` accepts nothing else: an arbitrary path from the
/// webview would pull any directory on disk into the game root.
static VOUCHED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

pub(crate) fn vouch(path: &Path) {
    let mut list = VOUCHED.lock().unwrap_or_else(|e| e.into_inner());
    if !list.iter().any(|p| p == path) {
        list.push(path.to_path_buf());
    }
}

fn vouch_all(found: &[FoundInstance]) {
    let mut list = VOUCHED.lock().unwrap_or_else(|e| e.into_inner());
    for item in found {
        let p = PathBuf::from(&item.path);
        if !list.iter().any(|k| k == &p) {
            list.push(p);
        }
    }
}

pub(crate) fn vouched_paths() -> Vec<PathBuf> {
    VOUCHED.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

pub(crate) fn is_vouched(path: &Path) -> bool {
    VOUCHED.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|p| p == path)
}

fn fresh(stamp: Instant, now: Instant) -> bool {
    now.duration_since(stamp) < CACHE_TTL
}

pub(crate) fn home() -> PathBuf { dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")) }

pub(crate) fn launcher_roots() -> Vec<(&'static str, PathBuf)> {
    let h = home();
    let app = if cfg!(target_os = "macos") { h.join("Library/Application Support") }
              else if cfg!(target_os = "windows") { std::env::var("APPDATA").map(PathBuf::from).unwrap_or(h.join("AppData/Roaming")) }
              else { h.join(".local/share") };
    let mut roots = vec![
        ("PrismLauncher", app.join("PrismLauncher/instances")),
        ("MultiMC", app.join("MultiMC/instances")),
        ("ATLauncher", app.join("ATLauncher/instances")),
        ("GDLauncher", app.join("gdlauncher_next/instances")),
        ("CurseForge", h.join("curseforge/minecraft/Instances")),
        ("Modrinth App", app.join("com.modrinth.theseus/profiles")),
        ("Modrinth App", app.join("ModrinthApp/profiles")),
    ];
    for (label, data, cfg) in [("PrismLauncher", "PrismLauncher", "prismlauncher.cfg"), ("MultiMC", "MultiMC", "multimc.cfg")] {
        let base = app.join(data);
        let Some(dir) = std::fs::read_to_string(base.join(cfg)).ok().and_then(|t| configured_instance_dir(&t, &base)) else { continue };
        if !roots.iter().any(|(_, p)| *p == dir) {
            roots.push((label, dir));
        }
    }
    roots
}

/// Prism and MultiMC let the player keep instances anywhere: the folder is the
/// `InstanceDir` key of the launcher config, absolute or relative to its data
/// folder. Builds moved off the default place were not found at all.
pub(crate) fn configured_instance_dir(cfg: &str, base: &Path) -> Option<PathBuf> {
    let raw = cfg.lines().find_map(|l| l.trim().strip_prefix("InstanceDir="))?.trim().trim_matches('"');
    if raw.is_empty() {
        return None;
    }
    let p = PathBuf::from(raw);
    Some(if p.is_absolute() { p } else { base.join(p) })
}

/// Launchers sharing a single .minecraft: each entry in versions/ acts as a profile.
pub(crate) fn dot_minecraft_roots() -> Vec<(&'static str, PathBuf)> {
    let h = home();
    let app = if cfg!(target_os = "macos") { h.join("Library/Application Support") }
              else if cfg!(target_os = "windows") { std::env::var("APPDATA").map(PathBuf::from).unwrap_or(h.join("AppData/Roaming")) }
              else { h.clone() };
    let dot = if cfg!(target_os = "macos") { app.join("minecraft") } else { app.join(".minecraft") };
    vec![
        ("TLauncher / Minecraft", dot),
        ("TL Legacy", app.join(".tlauncher/legacy/Minecraft/game")),
        ("TLauncher", app.join(".minecraft_tlauncher")),
    ]
}

/// Launchers are often installed off the system drive, so scan mounted volumes.
fn volume_roots() -> Vec<PathBuf> {
    let mut out = vec![];
    #[cfg(target_os = "windows")]
    {
        let sys = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into()).to_uppercase();
        for letter in b'A'..=b'Z' {
            let d = format!("{}:", letter as char);
            if d == sys { continue }
            let p = PathBuf::from(format!("{}\\", d));
            if std::fs::read_dir(&p).is_ok() { out.push(p) }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        for base in ["/Volumes", "/media", "/mnt", "/run/media"] {
            let Ok(rd) = std::fs::read_dir(base) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                if !p.is_dir() { continue }
                if std::fs::read_dir(p.join("Users")).is_ok() || std::fs::read_dir(&p).is_ok() { out.push(p) }
            }
        }
    }
    out
}

fn skip_dir(name: &str) -> bool {
    let l = name.to_lowercase();
    l.starts_with('$')
        || l.starts_with('.') && l != ".minecraft" && !l.starts_with(".tlauncher") && l != ".local"
        || matches!(l.as_str(),
            "windows" | "program files" | "program files (x86)" | "programdata" | "node_modules"
            | "system volume information" | "recovery" | "appdata" | "temp" | "tmp"
            | "windows.old" | "perflogs" | "onedrive" | "steamapps" | "workshop")
}

fn root_kind(name: &str) -> Option<(&'static str, bool)> {
    let l = name.to_lowercase();
    match l.as_str() {
        ".minecraft" | "minecraft" | ".minecraft_tlauncher" => Some(("Minecraft на диске", true)),
        "instances" => Some(("Другой лаунчер", false)),
        "prismlauncher" | "multimc" | "atlauncher" | "gdlauncher_next" | "modrinthapp"
        | "com.modrinth.theseus" | "curseforge" | "tlauncher" | ".tlauncher" => Some(("Лаунчер на диске", false)),
        _ => None,
    }
}

/// Shallow volume walk, 3 levels deep. Returns (source, root, is_shared_dot_minecraft).
fn scan_volume(root: &Path, depth: usize, deadline: Instant, out: &mut Vec<(String, PathBuf, bool)>) {
    if depth > 3 || out.len() > 64 || Instant::now() >= deadline { return }
    let Ok(rd) = std::fs::read_dir(root) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if !e.file_type().map(|t| t.is_dir()).unwrap_or(false) { continue }
        let name = e.file_name().to_string_lossy().to_string();
        if skip_dir(&name) { continue }
        match root_kind(&name) {
            Some((src, is_dot)) if is_dot => out.push((src.to_string(), p.clone(), true)),
            Some((src, _)) => {
                for sub in ["instances", "Instances", "profiles", "minecraft/Instances"] {
                    let c = p.join(sub);
                    if c.is_dir() { out.push((src.to_string(), c, false)) }
                }
                if name.eq_ignore_ascii_case("instances") { out.push((src.to_string(), p.clone(), false)) }
                if p.join("versions").is_dir() { out.push((src.to_string(), p.clone(), true)) }
            }
            None => scan_volume(&p, depth + 1, deadline, out),
        }
    }
}

type SourceRoots = Vec<(String, PathBuf)>;

fn extra_roots() -> (SourceRoots, SourceRoots) {
    let mut found = vec![];
    let deadline = Instant::now() + VOLUME_BUDGET;
    for vol in volume_roots() { scan_volume(&vol, 1, deadline, &mut found) }
    let mut dots = vec![];
    let mut insts = vec![];
    for (src, path, is_dot) in found {
        if is_dot { dots.push((src, path)) } else { insts.push((src, path)) }
    }
    (dots, insts)
}

/// Some launchers keep instance metadata in their own database, so version and
/// loader are recovered from the launch log, Fabric remappedJars and version json.
pub(crate) fn detect_from_game_dir(dir: &Path) -> Option<(String, String)> {
    if let Ok(log) = std::fs::read_to_string(dir.join("logs/latest.log")) {
        for line in log.lines().take(80) {
            if let Some(rest) = line.split("--fml.mcVersion, ").nth(1) {
                let ver = rest.split([',', ']']).next().unwrap_or("").trim();
                if is_release_version(ver) {
                    let loader = if line.contains("neoForgeVersion") || line.contains("net.neoforged") { "neoforge" } else { "forge" };
                    return Some((ver.to_string(), loader.to_string()));
                }
            }
            if let Some(rest) = line.split("Loading Minecraft ").nth(1) {
                let ver = rest.split_whitespace().next().unwrap_or("").to_string();
                let loader = if rest.contains("Quilt") { "quilt" }
                    else if rest.contains("Fabric") { "fabric" }
                    else { "vanilla" };
                if !ver.is_empty() { return Some((ver, loader.to_string())) }
            }
            if line.contains("NeoForge") && line.contains("Minecraft") {
                if let Some(v) = line.split("Minecraft ").nth(1).and_then(|r| r.split_whitespace().next()) {
                    return Some((v.to_string(), "neoforge".into()));
                }
            }
            if line.contains("Forge mod loading") || line.contains("MinecraftForge") {
                if let Some(v) = line.split("Minecraft ").nth(1).and_then(|r| r.split_whitespace().next()) {
                    return Some((v.to_string(), "forge".into()));
                }
            }
        }
    }
    if let Ok(rd) = std::fs::read_dir(dir.join(".fabric/remappedJars")) {
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if let Some(rest) = name.strip_prefix("minecraft-") {
                let ver = rest.split('-').next().unwrap_or("").to_string();
                if !ver.is_empty() { return Some((ver, "fabric".into())) }
            }
        }
    }
    // versions/<id>/<id>.json is authoritative even if the game never ran
    if let Ok(rd) = std::fs::read_dir(dir.join("versions")) {
        for e in rd.flatten() {
            let p = e.path();
            if !p.is_dir() { continue }
            let id = e.file_name().to_string_lossy().to_string();
            let Ok(txt) = std::fs::read_to_string(p.join(format!("{}.json", id))) else { continue };
            let Ok(v) = serde_json::from_str::<Value>(&txt) else { continue };
            let ver = game_version_of(&id, &v);
            if ver.is_empty() { continue }
            let loader = match loader_from_version_json(&v) {
                Some(l) => l,
                None => loader_from_id(&id),
            };
            return Some((ver, loader));
        }
    }
    None
}

/// Main class and libraries identify the loader regardless of the folder name.
pub(crate) fn loader_from_version_json(v: &Value) -> Option<String> {
    let main = v["mainClass"].as_str().unwrap_or("").to_lowercase();
    let libs = v["libraries"].as_array().map(|a| a.iter()
        .filter_map(|l| l["name"].as_str()).collect::<Vec<_>>().join(" ").to_lowercase())
        .unwrap_or_default();
    let hay = format!("{} {}", main, libs);
    if hay.contains("neoforged") || hay.contains("neoforge") { return Some("neoforge".into()) }
    if hay.contains("quiltmc") || hay.contains("quilt") { return Some("quilt".into()) }
    if hay.contains("fabricmc") || hay.contains("fabric") { return Some("fabric".into()) }
    if hay.contains("minecraftforge") || hay.contains("fmlclient") || hay.contains("bootstraplauncher") {
        return Some("forge".into())
    }
    None
}

pub(crate) fn loader_from_mods_dir(dir: &Path) -> Option<String> {
    let mods = dir.join("mods");
    let Ok(rd) = std::fs::read_dir(&mods) else { return None };
    let mut votes: std::collections::HashMap<&'static str, usize> = std::collections::HashMap::new();
    let mut seen = 0;
    for e in rd.flatten() {
        if seen >= 60 { break }
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()).map(|x| !x.eq_ignore_ascii_case("jar")).unwrap_or(true) { continue }
        seen += 1;
        if let Some(l) = loader_from_mod_jar(&p) { *votes.entry(l).or_default() += 1; }
    }
    votes.into_iter().max_by_key(|(_, n)| *n).map(|(l, _)| l.to_string())
}

fn loader_from_mod_jar(jar: &Path) -> Option<&'static str> {
    let f = std::fs::File::open(jar).ok()?;
    let mut zip = zip::ZipArchive::new(f).ok()?;
    if zip.by_name("META-INF/neoforge.mods.toml").is_ok() { return Some("neoforge") }
    if let Ok(mut e) = zip.by_name("META-INF/mods.toml") {
        let mut s = String::new();
        use std::io::Read;
        // Earlier NeoForge mods still used mods.toml. Match the loader dependency,
        // since descriptions, URLs and dependency names can also mention NeoForge.
        let legacy_neo = e.read_to_string(&mut s).ok().and_then(|_| s.parse::<toml::Table>().ok())
            .and_then(|manifest| manifest.get("dependencies").and_then(toml::Value::as_table).map(|deps| {
                deps.values().filter_map(toml::Value::as_array).flatten().any(|entry| {
                    entry.get("modId").and_then(toml::Value::as_str) == Some("neoforge")
                })
            })).unwrap_or(false);
        return Some(if legacy_neo { "neoforge" } else { "forge" });
    }
    if zip.by_name("quilt.mod.json").is_ok() { return Some("quilt") }
    if zip.by_name("fabric.mod.json").is_ok() { return Some("fabric") }
    if zip.by_name("mcmod.info").is_ok() { return Some("forge") }
    None
}

pub(crate) fn loader_from_id(id: &str) -> String {
    let l = id.to_lowercase();
    if l.contains("neoforge") { "neoforge".into() }
    else if l.contains("fabric") { "fabric".into() }
    else if l.contains("quilt") { "quilt".into() }
    else if l.contains("forge") { "forge".into() }
    else { "vanilla".into() }
}

/// Extracts the plain game version out of ids like "1.20.1-forge-47.2.0".
///
/// Returns empty when neither value carries a game version: TLauncher names a
/// modpack's version folder after the pack («NightfallCraft - The Casket of
/// Reveries -2.2.9.7»), and taking that name for the game version gave a build
/// that every launch refused with «Версия … не найдена».
pub(crate) fn base_version(id: &str, inherits: &str) -> String {
    if !inherits.is_empty() {
        return snapshot_like(inherits).or_else(|| mc_token(inherits)).unwrap_or_else(|| inherits.to_string());
    }
    snapshot_like(id).or_else(|| mc_token(id)).unwrap_or_default()
}

const FIRST_YEAR_RELEASE: u32 = 26;

/// Year-based releases can not be newer than next year. The bound keeps loader
/// builds that share the shape out: «1.19.2-forge-43.2.14» must read as 1.19.2.
fn newest_year_release() -> u32 {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let year = (1970 + secs / 31_556_952) % 100;
    (year as u32 + 1).max(FIRST_YEAR_RELEASE + 1)
}

/// A release number of the game: the old `1.N` / `1.N.M` or the year-based
/// `26.N` / `26.N.M` that followed 1.21.11.
pub(crate) fn is_release_version(s: &str) -> bool {
    let nums: Vec<&str> = s.split('.').collect();
    if !(2..=3).contains(&nums.len()) || !nums.iter().all(|n| (1..=2).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit())) {
        return false;
    }
    if nums[0] == "1" {
        return true;
    }
    let year = nums[0].parse::<u32>().unwrap_or(0);
    let drop = nums[1].parse::<u32>().unwrap_or(0);
    (FIRST_YEAR_RELEASE..=newest_year_release()).contains(&year) && drop >= 1
}

/// The longest release number in free text.
fn mc_token(s: &str) -> Option<String> {
    let mut best: Option<String> = None;
    for part in s.split(|c: char| !(c.is_ascii_digit() || c == '.')) {
        let part = part.trim_matches('.');
        if is_release_version(part) && best.as_ref().is_none_or(|b| part.len() > b.len()) {
            best = Some(part.to_string());
        }
    }
    best
}

/// Game versions without a `1.N` in them: snapshots and the old eras.
fn snapshot_like(s: &str) -> Option<String> {
    let s = s.trim();
    if s.is_empty() || s.len() > 32 || !s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')) {
        return None;
    }
    let b = s.as_bytes();
    let weekly = b.len() >= 6
        && b[..2].iter().all(u8::is_ascii_digit)
        && b[2] == b'w'
        && b[3..5].iter().all(u8::is_ascii_digit)
        && b[5].is_ascii_lowercase();
    let old = ["b1.", "a1.", "c0.", "rd-", "inf-"].iter().any(|p| s.starts_with(p));
    (weekly || old).then(|| s.to_string())
}

/// The game version a full version json was built on, read from what the
/// loader itself put there: its libraries and its `--fml.mcVersion`.
fn version_from_meta(meta: &Value) -> Option<String> {
    if let Some(v) = meta["jar"].as_str().and_then(mc_token) {
        return Some(v);
    }
    if let Some(args) = meta["arguments"]["game"].as_array() {
        let flat: Vec<&str> = args.iter().filter_map(|a| a.as_str()).collect();
        if let Some(i) = flat.iter().position(|a| *a == "--fml.mcVersion") {
            if let Some(v) = flat.get(i + 1).and_then(|v| mc_token(v)) {
                return Some(v);
            }
        }
    }
    for lib in meta["libraries"].as_array().into_iter().flatten() {
        let name = lib["name"].as_str().unwrap_or("");
        let mut it = name.split(':');
        let (Some(group), Some(artifact), Some(ver)) = (it.next(), it.next(), it.next()) else { continue };
        match (group, artifact) {
            ("net.minecraftforge", "forge" | "fmlloader" | "fmlcore" | "minecraftforge")
            | ("net.fabricmc", "intermediary")
            | ("org.quiltmc", "hashed")
            | ("net.minecraft", "client") => {
                if let Some(v) = mc_token(ver) {
                    return Some(v);
                }
            }
            ("net.neoforged", "neoforge") => {
                if let Some(v) = neoforge_game_version(ver) {
                    return Some(v);
                }
            }
            _ => {}
        }
    }
    None
}

/// Game version of a `versions/<id>/<id>.json`: its parent, then what the
/// loader wrote into it, then the folder name. Empty when none of them knows.
pub(crate) fn game_version_of(id: &str, meta: &Value) -> String {
    let inherits = meta["inheritsFrom"].as_str().unwrap_or("").trim();
    if let Some(v) = snapshot_like(inherits).or_else(|| mc_token(inherits)) {
        return v;
    }
    if let Some(v) = version_from_meta(meta) {
        return v;
    }
    base_version(id, "")
}

/// Game version a build was made for, voted by the names of its mods:
/// «zmedievalmusic-1.20.1-2.2.jar», «caelus-forge-3.2.0+1.20.1.jar». Used to
/// mend builds imported before the version folder name stopped being taken for
/// the game version — their original folder is gone, their mods are not.
pub(crate) fn version_from_mod_names(dir: &Path) -> Option<String> {
    let rd = std::fs::read_dir(dir.join("mods")).ok()?;
    let mut votes: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_lowercase();
        let Some(stem) = name.strip_suffix(".jar") else { continue };
        if let Some(v) = mc_token(stem) {
            *votes.entry(v).or_default() += 1;
        }
    }
    let mut ranked: Vec<(String, usize)> = votes.into_iter().collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let (top, n) = ranked.first()?.clone();
    let second = ranked.get(1).map(|x| x.1).unwrap_or(0);
    (n >= 3 && n >= second * 2).then_some(top)
}

/// Whether a stored game version can be one at all. A name with spaces or
/// non-Latin letters is a pack title that got into the version field.
pub(crate) fn version_is_plausible(v: &str) -> bool {
    v == "latest" || mc_token(v).is_some() || snapshot_like(v).is_some()
}

/// A build whose version field holds a pack title instead of a game version
/// (imported from TLauncher before `base_version` stopped taking the folder
/// name). The version is recovered from its mods and saved; if the mods do not
/// tell it, the player gets told what to do instead of «Версия … не найдена».
pub fn mend_profile_version(p: &mut Profile) -> Result<(), String> {
    // a native catalogue game has no Minecraft version to recover
    if version_is_plausible(&p.version) || p.version == NATIVE_GAME_VERSION {
        return Ok(());
    }
    let Some(v) = version_from_mod_names(&profile_dir(&p.name)) else {
        return Err(format!(
            "Сборка «{}» не знает свою версию Minecraft — в ней записано «{}». Открой настройки сборки и выбери версию игры или импортируй её заново",
            p.name,
            p.version.chars().take(64).collect::<String>()
        ));
    };
    p.version = v;
    let mut all = load_profiles();
    if let Some(x) = all.iter_mut().find(|x| x.name == p.name) {
        x.version = p.version.clone();
        save_profiles(&all)?;
    }
    Ok(())
}

/// A moved instance is gone from its launcher; the next scan must not offer it.
pub(crate) fn forget_scan() {
    *CACHE.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

pub fn scan_imports() -> Vec<FoundInstance> {
    {
        let hit = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((stamp, list)) = hit.as_ref() {
            if fresh(*stamp, Instant::now()) {
                let list = list.clone();
                vouch_all(&list);
                return list;
            }
        }
    }
    let out = walk_imports();
    *CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), out.clone()));
    vouch_all(&out);
    out
}

fn walk_imports() -> Vec<FoundInstance> {
    let (extra_dots, extra_insts) = extra_roots();
    let dots: Vec<(String, PathBuf)> = dot_minecraft_roots().into_iter()
        .map(|(s, p)| (s.to_string(), p)).chain(extra_dots).collect();
    let insts: Vec<(String, PathBuf)> = launcher_roots().into_iter()
        .map(|(s, p)| (s.to_string(), p)).chain(extra_insts).collect();
    let mut out = walk_roots(dots, insts);
    out.extend(super::client_imports::client_mod_instances());
    out
}

/// Builds in a folder the player pointed at when the automatic search found
/// nothing: read it as a .minecraft (versions/), as a folder of instances,
/// and as one instance on its own. Found paths are vouched like scan results,
/// so import_instance accepts them.
pub fn scan_import_dir(dir: &Path) -> Vec<FoundInstance> {
    let src = "Папка".to_string();
    if looks_like_game_dir(dir) && version_folder_is_game_dir(dir) {
        if let Some(found) = read_version_dir(dir, dir, &src) {
            let out = vec![found];
            vouch_all(&out);
            return out;
        }
    }
    let mut out = walk_roots(vec![(src.clone(), dir.to_path_buf())], vec![(src.clone(), dir.to_path_buf())]);
    if let Some(parent) = dir.parent() {
        for f in walk_roots(vec![], vec![(src.clone(), parent.to_path_buf())]) {
            if Path::new(&f.path) == dir && !out.iter().any(|x| x.path == f.path) {
                out.push(f);
            }
        }
    }
    vouch_all(&out);
    out
}

fn walk_roots(dots: SourceRoots, insts: SourceRoots) -> Vec<FoundInstance> {
    let mut out: Vec<FoundInstance> = vec![];
    // Legacy Launcher with separate folders keeps every game folder under home/
    let homes: SourceRoots = dots.iter().map(|(src, root)| (src.clone(), root.join("home"))).collect();
    for (src, root) in dots {
        official_profile_dirs(&root, &src, &mut out);
        let versions = root.join("versions");
        let Ok(rd) = std::fs::read_dir(&versions) else { continue };
        for e in rd.flatten() {
            let dir = e.path();
            if !dir.is_dir() { continue }
            // a version that runs in its own folder keeps its mods, configs and
            // packs there: the shared root holds another build's files, or none
            let home = if version_folder_is_game_dir(&dir) { &dir } else { &root };
            let Some(found) = read_version_dir(&dir, home, &src) else { continue };
            if out.iter().any(|x: &FoundInstance| x.name == found.name && x.path == found.path) { continue }
            out.push(found);
        }
    }
    for (src, root) in insts.into_iter().chain(homes) {
        let Ok(rd) = std::fs::read_dir(&root) else { continue };
        for e in rd.flatten() {
            let dir = e.path();
            if !dir.is_dir() { continue }
            let Some(found) = read_instance_dir(&dir, &src) else { continue };
            if out.iter().any(|x: &FoundInstance| x.path == found.path) { continue }
            out.push(found);
        }
    }
    out
}

fn read_version_dir(dir: &Path, home: &Path, source: &str) -> Option<FoundInstance> {
    let id = dir.file_name()?.to_string_lossy().into_owned();
    let json = dir.join(format!("{id}.json"));
    if !json.is_file() { return None }
    let meta = std::fs::read_to_string(&json).ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok()).unwrap_or(Value::Null);
    let mut version = game_version_of(&id, &meta);
    let from_own_files = version.is_empty() && home == dir;
    let mut logged_loader = None;
    if from_own_files {
        if let Some(v) = version_from_mod_names(dir) {
            version = v;
        } else if let Some((v, l)) = detect_from_game_dir(dir) {
            version = v;
            logged_loader = Some(l);
        }
    }
    if version.is_empty() { return None }
    let mut loader = loader_from_id(&id);
    if loader == "vanilla" {
        if let Some(detected) = loader_from_version_json(&meta) {
            loader = detected;
        } else if from_own_files || meta["inheritsFrom"].as_str().is_some_and(|parent| !parent.is_empty()) {
            // A shared .minecraft can hold mods for a different version.
            loader = loader_from_mods_dir(home).or(logged_loader).unwrap_or(loader);
        }
    }
    Some(FoundInstance { name: id, version, loader, path: home.to_string_lossy().into_owned(), source: source.into(), movable: false })
}

fn looks_like_game_dir(dir: &Path) -> bool {
    std::fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink())
        && ["mods", "config", "saves", "resourcepacks", "options.txt"].iter().any(|n| dir.join(n).exists())
}

/// Installations of the official launcher with a game directory of their own:
/// their mods, configs and packs are there, not in the shared .minecraft.
fn official_profile_dirs(root: &Path, src: &str, out: &mut Vec<FoundInstance>) {
    for file in ["launcher_profiles.json", "launcher_profiles_microsoft_store.json"] {
        let Some(doc) = std::fs::read_to_string(root.join(file)).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) else { continue };
        let Some(profiles) = doc["profiles"].as_object() else { continue };
        for p in profiles.values() {
            let Some(raw) = p["gameDir"].as_str().map(str::trim).filter(|s| !s.is_empty()) else { continue };
            let dir = PathBuf::from(raw);
            if !dir.is_absolute() || dir == root || !looks_like_game_dir(&dir) { continue }
            let path = dir.to_string_lossy().to_string();
            if out.iter().any(|x| x.path == path) { continue }
            let id = p["lastVersionId"].as_str().unwrap_or("");
            let meta = if check_version_id(id).is_ok() {
                std::fs::read_to_string(root.join("versions").join(id).join(format!("{}.json", id))).ok()
                    .and_then(|t| serde_json::from_str::<Value>(&t).ok())
                    .unwrap_or(Value::Null)
            } else {
                Value::Null
            };
            let mut version = if meta.is_null() { String::new() } else { game_version_of(id, &meta) };
            let mut loader = loader_from_version_json(&meta).unwrap_or_else(|| loader_from_id(id));
            if version.is_empty() {
                if let Some((v, l)) = detect_from_game_dir(&dir) {
                    version = v;
                    if loader == "vanilla" { loader = l }
                }
            }
            if loader == "vanilla" {
                if let Some(l) = loader_from_mods_dir(&dir) { loader = l }
            }
            if version.is_empty() { continue }
            let folder = dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let name: String = p["name"].as_str().map(str::trim).filter(|n| !n.is_empty()).unwrap_or(folder.as_str())
                .chars().filter(|c| !c.is_control()).take(64).collect();
            out.push(FoundInstance { name, version, loader, path, source: src.to_string(), movable: false });
        }
    }
}

/// One instance folder of a launcher that keeps each build apart (Prism,
/// MultiMC, CurseForge, Modrinth App…): name, game version and loader.
pub(crate) fn read_instance_dir(dir: &Path, src: &str) -> Option<FoundInstance> {
    let name = dir.file_name()?.to_string_lossy().to_string();
    let mut version = String::new();
    let mut loader = "vanilla".to_string();
    if let Ok(txt) = std::fs::read_to_string(dir.join("mmc-pack.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&txt) {
            for c in v["components"].as_array().cloned().unwrap_or_default() {
                match c["uid"].as_str().unwrap_or("") {
                    "net.minecraft" => version = c["version"].as_str().unwrap_or("").to_string(),
                    "net.fabricmc.fabric-loader" => loader = "fabric".into(),
                    "org.quiltmc.quilt-loader" => loader = "quilt".into(),
                    "net.minecraftforge" => loader = "forge".into(),
                    "net.neoforged" => loader = "neoforge".into(),
                    _ => {}
                }
            }
        }
    }
    if version.is_empty() {
        if let Ok(txt) = std::fs::read_to_string(dir.join("profile.json")) {
            if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                version = v["metadata"]["game_version"].as_str()
                    .or(v["game_version"].as_str())
                    .unwrap_or("").to_string();
                let ml = v["metadata"]["loader"].as_str()
                    .or(v["loader"].as_str())
                    .unwrap_or("").to_lowercase();
                if !ml.is_empty() && ml != "vanilla" { loader = loader_from_id(&ml) }
            }
        }
    }
    if version.is_empty() {
        for f in ["minecraftinstance.json", "instance.json", "config.json", "manifest.json"] {
            if let Ok(txt) = std::fs::read_to_string(dir.join(f)) {
                if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                    version = v["gameVersion"].as_str()
                        .or(v["baseModLoader"]["minecraftVersion"].as_str())
                        .or(v["minecraft"]["version"].as_str())
                        .or(v["loaderVersion"]["minecraftVersion"].as_str())
                        // ATLauncher writes a version-json shaped instance.json,
                        // where the version sits in inheritsFrom/id
                        .or(v["inheritsFrom"].as_str())
                        .or(v["launcher"]["version"].as_str())
                        .or(v["id"].as_str())
                        .unwrap_or("").to_string();
                    let ml = v["baseModLoader"]["name"].as_str()
                        .or(v["loaderVersion"]["loaderType"].as_str())
                        .or(v["launcher"]["loaderVersion"]["type"].as_str())
                        .or(v["minecraft"]["modLoaders"][0]["id"].as_str()).unwrap_or("").to_lowercase();
                    if ml.contains("fabric") { loader = "fabric".into() }
                    else if ml.contains("quilt") { loader = "quilt".into() }
                    else if ml.contains("neoforge") { loader = "neoforge".into() }
                    else if ml.contains("forge") { loader = "forge".into() }
                    if !version.is_empty() {
                        if loader == "vanilla" { loader = loader_from_id(&version) }
                        version = base_version(&version, "");
                        break
                    }
                }
            }
        }
    }
    let game = instance_game_dir(dir).unwrap_or_else(|| dir.to_path_buf());
    if version.is_empty() {
        if let Some((v, l)) = detect_from_game_dir(&game) {
            version = v;
            if loader == "vanilla" { loader = l }
        }
    }
    // launcher manifests often omit the loader, the mods do not
    if loader == "vanilla" {
        if let Some(l) = loader_from_mods_dir(&game) { loader = l }
    }
    if version.is_empty() { return None }
    let path = dir.to_string_lossy().to_string();
    let movable = move_source_kind(dir).is_some();
    Some(FoundInstance { name, version, loader, path, source: src.to_string(), movable })
}

/// Where a Prism or MultiMC instance keeps the game: `.minecraft`, or
/// `minecraft` when only that one exists — the order both launchers use, so an
/// empty leftover `minecraft/` beside the real `.minecraft/` is not taken for
/// the build. A link, or a folder that resolves outside the instance, is not
/// a game folder: following it would copy whatever it points at.
pub(crate) fn instance_game_dir(dir: &Path) -> Option<PathBuf> {
    [".minecraft", "minecraft"].iter().map(|d| dir.join(d)).find(|p| {
        std::fs::symlink_metadata(p).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink()) && is_inside(dir, p)
    })
}

fn has_game_dir_entry(dir: &Path) -> bool {
    [".minecraft", "minecraft"].iter().any(|d| std::fs::symlink_metadata(dir.join(d)).is_ok())
}

/// Regenerated by the game or the loader on the next start, or owned by the
/// source launcher; carrying them over only costs disk and time.
const SKIPPED_ON_IMPORT: [&str; 9] = [
    "logs",
    "crash-reports",
    ".cache",
    ".fabric",
    ".mixin.out",
    "webcache",
    "webcache2",
    "instance.cfg",
    "mmc-pack.json",
];

/// What a shared .minecraft gives to one build. Its other entries belong to
/// the launcher that owns it — versions, libraries, assets, runtimes and the
/// account files with sign-in tokens — and must not end up in a build.
const SHARED_ROOT_KEPT: [&str; 13] = [
    "mods",
    "config",
    "defaultconfigs",
    "saves",
    "resourcepacks",
    "shaderpacks",
    "datapacks",
    "kubejs",
    "scripts",
    "options.txt",
    "optionsof.txt",
    "optionsshaders.txt",
    "servers.dat",
];

/// The launcher's own part of a shared .minecraft or of a version folder:
/// the game, its libraries and runtimes, which Millida downloads itself, and
/// `home/` of Legacy Launcher, where every entry is a build found separately.
const LAUNCHER_OWNED: [&str; 16] = [
    "versions", "libraries", "assets", "runtime", "bin", "natives", "home", "jre", "java", "cache", "updates",
    "launcher", "installer", "temp", "tmp", "debug",
];

/// Folders that mods keep their content and progress in outside `config/`:
/// gun packs of TACZ and Flan's, maps and waypoints, schematics. Losing them
/// makes their items vanish from the worlds, so they are offered already picked.
const KNOWN_MOD_DATA: [&str; 17] = [
    "tacz", "flan", "flansmod", "journeymap", "xaerowaypoints", "xaeroworldmap", "xaerominimap", "voxelmap",
    "schematics", "figura", "customnpcs", "mts", "openloader", "global_packs", "emotes", "fancymenu_data", "local",
];

/// Account files of the launcher that owns a shared folder carry sign-in
/// tokens; whatever their exact name, they never reach a build.
fn is_foreign_launcher_file(low: &str) -> bool {
    low.starts_with("launcher_")
        || low.starts_with("tlauncher")
        || ["account", "credential", "token", "session"].iter().any(|w| low.contains(w))
}

/// A game folder the launcher's own infrastructure lives in next to the game
/// files: a shared .minecraft, or a client folder with its versions inside.
fn is_shared_root(game: &Path) -> bool {
    ["versions", "libraries", "assets"].iter().any(|d| game.join(d).is_dir())
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum GameLayout<'a> {
    /// A folder of one build (Prism, MultiMC, a client folder): all of it is the build.
    Instance,
    /// `versions/<id>/` of TLauncher running the game in place: the build and
    /// the version files the launcher put beside it.
    VersionFolder(&'a str),
    /// A .minecraft shared by every version of its launcher.
    SharedRoot,
}

fn layout_of(game: &Path) -> GameLayout<'_> {
    if is_shared_root(game) {
        return GameLayout::SharedRoot;
    }
    match game.file_name().and_then(|n| n.to_str()) {
        Some(id) if is_version_folder(game) => GameLayout::VersionFolder(id),
        _ => GameLayout::Instance,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum EntryFate {
    Copy,
    /// A folder of a shared .minecraft that is neither the game's nor the
    /// launcher's: most often a mod's data, possibly another build's. The
    /// player decides.
    Offer,
    Drop,
}

fn entry_fate(name: &str, layout: GameLayout, is_dir: bool) -> EntryFate {
    let low = name.to_ascii_lowercase();
    if is_launcher_service_file(&low) || SKIPPED_ON_IMPORT.contains(&low.as_str()) {
        return EntryFate::Drop;
    }
    let launchers = LAUNCHER_OWNED.contains(&low.as_str()) || is_foreign_launcher_file(&low);
    match layout {
        GameLayout::Instance => EntryFate::Copy,
        GameLayout::VersionFolder(id) => {
            let version_file = low == format!("{}.json", id.to_ascii_lowercase()) || (!is_dir && low.ends_with(".jar"));
            if launchers || version_file { EntryFate::Drop } else { EntryFate::Copy }
        }
        GameLayout::SharedRoot if SHARED_ROOT_KEPT.contains(&low.as_str()) => EntryFate::Copy,
        GameLayout::SharedRoot if launchers || low.starts_with('.') || !is_dir => EntryFate::Drop,
        GameLayout::SharedRoot => EntryFate::Offer,
    }
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct ImportExtra {
    pub name: String,
    pub bytes: u64,
    pub suggested: bool,
}

#[derive(Clone, serde::Serialize)]
pub struct ImportedInstance {
    pub profile: Profile,
    /// Folders of the source that stayed where they were, for the player to know before entering a world.
    pub left_behind: Vec<String>,
}

/// Links are not followed, as in the copy itself: a size must not count what
/// the import would never take.
fn tree_bytes(path: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return 0 };
    if meta.file_type().is_symlink() {
        return 0;
    }
    if !meta.is_dir() {
        return meta.len();
    }
    std::fs::read_dir(path).map(|rd| rd.flatten().map(|e| tree_bytes(&e.path())).sum()).unwrap_or(0)
}

fn is_suggested_extra(name: &str) -> bool {
    KNOWN_MOD_DATA.contains(&name.to_ascii_lowercase().as_str())
}

fn offered_names(game: &Path) -> Vec<String> {
    let layout = layout_of(game);
    let Ok(rd) = std::fs::read_dir(game) else { return Vec::new() };
    let mut out: Vec<String> = rd
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            let meta = std::fs::symlink_metadata(e.path()).ok()?;
            let offered = !meta.file_type().is_symlink() && entry_fate(&name, layout, meta.is_dir()) == EntryFate::Offer;
            offered.then_some(name)
        })
        .collect();
    out.sort_by_key(|n| (!is_suggested_extra(n), n.to_lowercase()));
    out
}

fn source_game_dir(src: &Path) -> Result<PathBuf, String> {
    match instance_game_dir(src) {
        Some(g) => Ok(g),
        None if has_game_dir_entry(src) => Err("Папка игры этой сборки — ссылка на другое место на диске. Millida по ссылкам не копирует: открой сборку в её лаунчере и укажи обычную папку".into()),
        None => Ok(src.to_path_buf()),
    }
}

/// Folders of a shared .minecraft the import asks about, with their size.
/// Empty for a build in a folder of its own: it is carried over whole.
pub fn import_extras(path: String) -> Result<Vec<ImportExtra>, String> {
    let src = PathBuf::from(&path);
    if !is_vouched(&src) {
        return Err("Импортировать можно только сборку из списка найденных или выбранную в проводнике".into());
    }
    let game = source_game_dir(&src)?;
    Ok(offered_names(&game)
        .into_iter()
        .map(|name| ImportExtra { bytes: tree_bytes(&game.join(&name)), suggested: is_suggested_extra(&name), name })
        .collect())
}

/// A folder of `versions/` holds the version json under its own name. Some
/// launchers (TLauncher modpacks, per-version folders) run the game right
/// there, so the jar, json and natives sit beside the build's own files.
fn is_version_folder(dir: &Path) -> bool {
    dir.file_name().is_some_and(|id| dir.join(format!("{}.json", id.to_string_lossy())).is_file())
}

fn version_folder_is_game_dir(dir: &Path) -> bool {
    is_version_folder(dir) && ["mods", "config", "saves", "resourcepacks"].iter().any(|d| dir.join(d).is_dir())
}

/// `except` names top-level entries the caller brings in some other way.
pub(crate) fn copy_game_files(game: &Path, dst: &Path, except: &[&str]) -> Result<usize, String> {
    copy_game_files_with(game, dst, except, &[]).map(|c| c.copied)
}

struct GameCopy {
    copied: usize,
    left_behind: Vec<String>,
}

/// `extras` are the offered folders of a shared .minecraft the player chose to take.
fn copy_game_files_with(game: &Path, dst: &Path, except: &[&str], extras: &[String]) -> Result<GameCopy, String> {
    let layout = layout_of(game);
    let rd = std::fs::read_dir(game).map_err(|e| format!("Не удалось прочитать папку сборки: {}", e))?;
    let mut copied = 0;
    let mut left_behind = Vec::new();
    for entry in rd {
        let entry = entry.map_err(|e| format!("Не удалось прочитать папку сборки: {}", e))?;
        let Some(name) = entry.file_name().to_str().map(str::to_string) else { continue };
        if except.iter().any(|x| x.eq_ignore_ascii_case(&name)) {
            continue;
        }
        let src = entry.path();
        // a symlink is not followed: `mods` pointing at ~/.ssh would otherwise
        // copy the target into the game folder (copy_overrides skips nested ones)
        let Ok(meta) = std::fs::symlink_metadata(&src) else { continue };
        if meta.file_type().is_symlink() {
            continue;
        }
        match entry_fate(&name, layout, meta.is_dir()) {
            EntryFate::Copy => {}
            EntryFate::Offer if extras.contains(&name) => {}
            EntryFate::Offer => {
                left_behind.push(name);
                continue;
            }
            EntryFate::Drop => continue,
        }
        let Ok(to) = safe_join(dst, &name) else { continue };
        let r = if meta.is_dir() {
            std::fs::create_dir_all(&to).and_then(|_| copy_overrides(&src, &to))
        } else if meta.is_file() {
            copy_replacing(&src, &to).map(|_| ())
        } else {
            continue;
        };
        r.map_err(|e| format!("Не удалось скопировать {}: {}", name, e))?;
        copied += 1;
    }
    left_behind.sort_by_key(|n| n.to_lowercase());
    Ok(GameCopy { copied, left_behind })
}

/// Per-instance settings of Prism and MultiMC that Millida has a place for:
/// memory, Java arguments and window size. Each counts only when the instance
/// overrides the launcher-wide value, as it does in Prism itself.
#[derive(Default, Debug, PartialEq)]
pub(crate) struct InstanceCfg {
    pub(crate) ram_mb: Option<u32>,
    pub(crate) jvm_args: Option<String>,
    pub(crate) window: Option<(u32, u32)>,
}

/// Qt writes a value with spaces or commas in quotes, escaping `"` and `\`.
fn ini_value(raw: &str) -> String {
    let v = raw.trim();
    let Some(inner) = v.strip_prefix('"').and_then(|x| x.strip_suffix('"')) else { return v.to_string() };
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(n) = chars.next() {
                out.push(n);
            }
        } else {
            out.push(c);
        }
    }
    out
}

pub(crate) fn parse_instance_cfg(text: &str) -> InstanceCfg {
    let mut kv: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else { continue };
        kv.insert(k.trim().to_string(), ini_value(v));
    }
    let on = |k: &str| kv.get(k).is_some_and(|v| v.eq_ignore_ascii_case("true"));
    let num = |k: &str| kv.get(k).and_then(|v| v.trim().parse::<u32>().ok());
    let ram_mb = if on("OverrideMemory") { num("MaxMemAlloc").filter(|m| (512..=65536).contains(m)) } else { None };
    let jvm_args = if on("OverrideJavaArgs") {
        kv.get("JvmArgs").map(|a| sanitize_jvm_args(a).join(" ")).filter(|a| !a.is_empty())
    } else {
        None
    };
    let window = if on("OverrideWindow") {
        match (num("MinecraftWinWidth"), num("MinecraftWinHeight")) {
            (Some(w), Some(h)) if (1..=16384).contains(&w) && (1..=16384).contains(&h) => Some((w, h)),
            _ => None,
        }
    } else {
        None
    };
    InstanceCfg { ram_mb, jvm_args, window }
}

/// Carries the instance settings into the new build. Java arguments go
/// through the same filter as the ones typed into the settings screen: a file
/// of another launcher is not trusted to put anything on a JVM command line.
pub(crate) fn apply_instance_cfg(instance_dir: &Path, profile: &str) {
    let cfg_path = instance_dir.join("instance.cfg");
    if !std::fs::symlink_metadata(&cfg_path).is_ok_and(|m| m.is_file()) {
        return;
    }
    let Ok(text) = std::fs::read_to_string(&cfg_path) else { return };
    let cfg = parse_instance_cfg(&text);
    let mut patch = serde_json::Map::new();
    if let Some(ram) = cfg.ram_mb {
        patch.insert("ramMb".into(), serde_json::json!(ram));
    }
    if let Some(args) = cfg.jvm_args {
        patch.insert("jvmArgs".into(), serde_json::json!(args));
    }
    if let Some((w, h)) = cfg.window {
        patch.insert("width".into(), serde_json::json!(w));
        patch.insert("height".into(), serde_json::json!(h));
    }
    if !patch.is_empty() {
        merge_settings(profile, patch);
    }
}

pub fn import_instance(path: String, name: String, version: String, loader: String) -> Result<Profile, String> {
    import_found(path, name, version, loader, None).map(|r| r.profile)
}

/// `extras` is the player's pick among `import_extras`; without a pick the
/// folders of known mods are taken, as the list offers them.
pub fn import_found(
    path: String,
    name: String,
    version: String,
    loader: String,
    extras: Option<Vec<String>>,
) -> Result<ImportedInstance, String> {
    let src = PathBuf::from(&path);
    if !is_vouched(&src) {
        return Err("Импортировать можно только сборку из списка найденных или выбранную в проводнике".into());
    }
    check_version_id(&version)?;
    if !["vanilla", "fabric", "quilt", "forge", "neoforge"].contains(&loader.as_str()) {
        return Err("Неизвестный загрузчик сборки".into());
    }
    if super::client_imports::is_client_mods_dir(&src) {
        let profile = import_client_mods(&src, &name, version)?;
        return Ok(ImportedInstance { profile, left_behind: Vec::new() });
    }
    let game = source_game_dir(&src)?;
    let offered = offered_names(&game);
    let extras = match extras {
        Some(picked) => {
            if let Some(bad) = picked.iter().find(|n| !offered.contains(n)) {
                return Err(format!("Эту папку нельзя перенести: {}", bad));
            }
            picked
        }
        None => offered.into_iter().filter(|n| is_suggested_extra(n)).collect(),
    };
    let nm = unique_profile_name(&name);
    let dst = profile_dir(&nm);
    std::fs::create_dir_all(&dst).map_err(|e| e.to_string())?;
    let left_behind = match copy_game_files_with(&game, &dst, &[], &extras) {
        Ok(GameCopy { copied: 0, .. }) => {
            // Import failed: delete the half-copied folder of the new modpack inside the launcher data. The source is not touched.
            let _ = std::fs::remove_dir_all(&dst);
            return Err("В выбранной папке нет файлов игры (mods, config, saves…)".into());
        }
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dst);
            return Err(e);
        }
        Ok(c) => c.left_behind,
    };
    let loader = if loader == "vanilla" { loader_from_mods_dir(&dst).unwrap_or(loader) } else { loader };
    let loader_version = if loader == "vanilla" { None } else { loader_version_of(&src).filter(|v| check_loader_version(v).is_ok()) };
    let prof = Profile { name: nm, version, fabric: loader == "fabric", loader: Some(loader), loader_version, icon: None };
    // The copy takes minutes: the list is read after it, not before, or a build saved meanwhile (an
    // install next to this one, the window's list adopting folders) is written over (27.11.2026).
    let mut all = load_profiles();
    all.retain(|p| p.name != prof.name);
    all.insert(0, prof.clone());
    if let Err(e) = save_profiles(&all) {
        let _ = std::fs::remove_dir_all(&dst);
        return Err(e);
    }
    if game != src {
        apply_instance_cfg(&src, &prof.name);
    }
    Ok(ImportedInstance { profile: prof, left_behind })
}

fn import_client_mods(src: &Path, name: &str, version: String) -> Result<Profile, String> {
    let mut all = load_profiles();
    let nm = unique_profile_name(name);
    let dst = profile_dir(&nm);
    std::fs::create_dir_all(&dst).map_err(|e| e.to_string())?;
    match super::client_imports::copy_client_mods(src, &dst) {
        Ok(0) => {
            let _ = std::fs::remove_dir_all(&dst);
            return Err("В папке модов нет ни одного .jar".into());
        }
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dst);
            return Err(e);
        }
        Ok(_) => {}
    }
    let prof = Profile { name: nm, version, fabric: true, loader: Some("fabric".into()), loader_version: None, icon: None };
    all.insert(0, prof.clone());
    if let Err(e) = save_profiles(&all) {
        let _ = std::fs::remove_dir_all(&dst);
        return Err(e);
    }
    Ok(prof)
}

fn offline_nick_ok(nick: &str) -> bool {
    (3..=16).contains(&nick.len()) && nick.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// TLauncher keeps its accounts next to the game: the selected one first, any
/// other account after it. Only an offline-shaped name is taken, never a token.
pub(crate) fn nick_from_tl_profiles(raw: &str) -> Option<String> {
    let doc: Value = serde_json::from_str(raw).ok()?;
    let accounts = doc["accounts"].as_object()?;
    let name_of = |a: &Value| -> Option<String> {
        ["displayName", "username"]
            .iter()
            .filter_map(|k| a[*k].as_str())
            .map(str::trim)
            .find(|n| offline_nick_ok(n))
            .map(String::from)
    };
    let selected = doc["selectedAccountUUID"].as_str().and_then(|id| accounts.get(id)).and_then(name_of);
    selected.or_else(|| accounts.values().find_map(name_of))
}

pub(crate) fn nick_from_tl_properties(raw: &str) -> Option<String> {
    raw.lines()
        .filter_map(|l| l.split_once('='))
        .find(|(k, _)| k.trim() == "login.account")
        .map(|(_, v)| v.trim().to_string())
        .filter(|n| offline_nick_ok(n))
}

/// The nick the player had in TLauncher, so moving over keeps their name on
/// servers and the worlds that belong to it.
pub fn tlauncher_nick() -> Option<String> {
    let roots = dot_minecraft_roots();
    let from_profiles = roots.iter().find_map(|(_, dir)| {
        let raw = std::fs::read_to_string(dir.join("TlauncherProfiles.json")).ok()?;
        nick_from_tl_profiles(&raw)
    });
    from_profiles.or_else(|| {
        let tl = roots.first()?.1.parent()?.join(".tlauncher");
        ["tlauncher-2.0.properties", "legacy/Minecraft/tlauncher.properties"]
            .iter()
            .find_map(|f| std::fs::read_to_string(tl.join(f)).ok().and_then(|raw| nick_from_tl_properties(&raw)))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// prismlauncher.cfg -> instances folder. A build kept outside the default
    /// folder must still be offered for import.
    #[test]
    fn instance_dir_comes_from_the_launcher_config() {
        let base = Path::new("/data/PrismLauncher");
        assert_eq!(
            configured_instance_dir("[General]\nInstanceDir=instances\n", base),
            Some(base.join("instances")),
            "relative InstanceDir lives inside the launcher data folder",
        );
        let abs = if cfg!(windows) { r"D:\Games\Prism" } else { "/games/prism" };
        assert_eq!(
            configured_instance_dir(&format!("InstanceDir={}\n", abs), base),
            Some(PathBuf::from(abs)),
            "an absolute InstanceDir is used as is",
        );
        assert_eq!(configured_instance_dir("Language=ru\n", base), None, "no key means the default folder only");
        assert_eq!(configured_instance_dir("InstanceDir=\n", base), None, "an empty key is not the data folder itself");
    }

    /// age -> verdict. The disk sweep is expensive enough that reopening the
    /// import dialog must reuse it, but a drive plugged in meanwhile has to show
    /// up without restarting the launcher.
    #[test]
    fn scan_cache_expires_after_its_ttl() {
        let now = Instant::now();
        let cases: [(Duration, bool); 4] = [
            (Duration::from_secs(0), true),
            (Duration::from_secs(60), true),
            (CACHE_TTL - Duration::from_secs(1), true),
            (CACHE_TTL + Duration::from_secs(1), false),
        ];
        for (age, want) in cases {
            let stamp = now - age;
            assert_eq!(
                fresh(stamp, now),
                want,
                "a scan {age:?} old must be {}: the dialog reuses whatever this says is fresh",
                if want { "reused" } else { "redone" },
            );
        }
    }

    /// A volume walk that ignores the deadline is what froze the window: the
    /// budget has to be small enough that a user waits seconds, not minutes.
    #[test]
    fn volume_budget_stays_within_what_a_user_will_wait() {
        assert!(
            VOLUME_BUDGET <= Duration::from_secs(20),
            "a {VOLUME_BUDGET:?} sweep is longer than anyone waits on a modal",
        );
    }

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join("millida-imports-test").join(name);
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    fn jar_with(dir: &Path, file: &str, entry: &str, body: &str) {
        let f = std::fs::File::create(dir.join(file)).unwrap();
        let mut z = zip::ZipWriter::new(f);
        z.start_file(entry, zip::write::SimpleFileOptions::default()).unwrap();
        use std::io::Write;
        z.write_all(body.as_bytes()).unwrap();
        z.finish().unwrap();
    }

    /// TLauncher называет папку версии модпака его заголовком. Раньше имя
    /// уходило в версию игры целиком, и каждый запуск NightfallCraft падал с
    /// «Версия NightfallCraft - … -2.2.9.7 не найдена» (21% запусков сборки).
    #[test]
    fn a_pack_titled_version_folder_is_not_a_game_version() {
        let id = "NightfallCraft - The Casket of Reveries The Casket of Reveries -2.2.9.7";
        assert_eq!(base_version(id, ""), "", "заголовок сборки — не версия игры");
        let forge = serde_json::json!({
            "id": id,
            "mainClass": "cpw.mods.bootstraplauncher.BootstrapLauncher",
            "arguments": { "game": ["--launchTarget", "forgeclient", "--fml.mcVersion", "1.20.1", "--fml.forgeVersion", "47.3.0"] },
            "libraries": [{ "name": "net.minecraftforge:fmlloader:1.20.1-47.3.0" }]
        });
        assert_eq!(game_version_of(id, &forge), "1.20.1");
        let by_lib = serde_json::json!({ "libraries": [{ "name": "net.minecraftforge:forge:1.20.1-47.3.0:universal" }] });
        assert_eq!(game_version_of(id, &by_lib), "1.20.1");
        let neo = serde_json::json!({ "libraries": [{ "name": "net.neoforged:neoforge:21.1.77" }] });
        assert_eq!(game_version_of("My Pack", &neo), "1.21.1");
        let neo0 = serde_json::json!({ "libraries": [{ "name": "net.neoforged:neoforge:21.0.167" }] });
        assert_eq!(game_version_of("My Pack", &neo0), "1.21");
        assert_eq!(game_version_of(id, &serde_json::json!({})), "", "ничего не известно — сборка не предлагается");
        assert_eq!(game_version_of("x", &serde_json::json!({ "inheritsFrom": "1.20.1-forge-47.3.0" })), "1.20.1");
    }

    /// Обычные имена папок и старые версии читаются как раньше.
    #[test]
    fn ordinary_version_ids_still_resolve() {
        assert_eq!(base_version("1.20.1-forge-47.2.0", ""), "1.20.1");
        assert_eq!(base_version("fabric-loader-0.16.9-1.21.1", ""), "1.21.1");
        assert_eq!(base_version("Forge 1.12.2", ""), "1.12.2");
        assert_eq!(base_version("anything", "1.19.2"), "1.19.2");
        assert_eq!(base_version("24w14a", ""), "24w14a");
        assert_eq!(base_version("b1.7.3", ""), "b1.7.3");
        assert!(version_is_plausible("1.20.1"));
        assert!(version_is_plausible("latest"));
        assert!(version_is_plausible("1.21-pre1"));
        assert!(!version_is_plausible("NightfallCraft - The Casket of Reveries The Casket of Reveries -2.2.9.7"));
        assert!(!version_is_plausible("Arcania Origins Arcania Origins"));
        assert!(!version_is_plausible("arcaniaaa"));
    }

    /// вход -> вердикт. После 1.21.11 игра нумеруется по годам (26.1, 26.2).
    /// В 2.0.0 проверка версии знала только «1.N», и каждый запуск сборки на
    /// 26.x падал с «Сборка … не знает свою версию Minecraft» — 4,6 тыс.
    /// запусков у сотни игроков за три дня.
    #[test]
    fn year_based_game_versions_are_versions() {
        let plausible: [(&str, bool, &str); 10] = [
            ("26.2", true, "Fabulously Optimized, OptiPVP — релиз по годам"),
            ("26.1.2", true, "патч по годам"),
            ("26.3", true, "свежий дроп"),
            ("26.1-snapshot-7", true, "снапшот новой нумерации"),
            ("26.2-rc-1", true, "кандидат новой нумерации"),
            ("1.21.11", true, "старая нумерация не потерялась"),
            ("26.0", false, "дропов с нулём не бывает — это сборка загрузчика"),
            ("15.0.0", false, "номер самой сборки, а не игры"),
            ("47.2.0", false, "сборка Forge"),
            ("Fabulously Optimized", false, "заголовок, а не версия"),
        ];
        for (v, want, why) in plausible {
            assert_eq!(version_is_plausible(v), want, "{}: {}", v, why);
        }
        let parsed: [(&str, &str, &str); 7] = [
            ("OptiPVP 26.2 OpenGL 26.2-OpenGL-1.1", "26.2", "версия игры в заголовке сборки"),
            ("fabric-loader-0.18.1-26.2", "26.2", "папка Fabric на новой версии"),
            ("26.1.2-forge-62.0.3", "26.1.2", "папка Forge на новой версии"),
            ("1.19.2-forge-43.2.14", "1.19.2", "сборка Forge длиннее версии игры, но не версия"),
            ("1.16.5-forge-36.2.39", "1.16.5", "сборка Forge 36.x не читается как год"),
            ("1.20-forge-46.0.14", "1.20", "короткая версия игры рядом с длинной сборкой"),
            ("Fabulously Optimized 15.0.0-alpha.3", "", "номер сборки — не версия игры"),
        ];
        for (id, want, why) in parsed {
            assert_eq!(base_version(id, ""), want, "{}: {}", id, why);
        }
        let neo = serde_json::json!({ "libraries": [{ "name": "net.neoforged:neoforge:26.2.0.83" }] });
        assert_eq!(game_version_of("My Pack", &neo), "26.2", "NeoForge по годам, а не 1.26.2");
    }

    /// Уже импортированные сборки чинятся по именам модов: папки TLauncher
    /// у игрока может не остаться, а моды лежат в самой сборке.
    #[test]
    fn mods_vote_for_the_game_version() {
        let dir = tmp("mod-vote");
        std::fs::create_dir_all(dir.join("mods")).unwrap();
        for f in [
            "zmedievalmusic-1.20.1-2.2.jar",
            "caelus-forge-3.2.0+1.20.1.jar",
            "jei-1.20.1-forge-15.3.0.4.jar",
            "somemod-1.0.3.jar",
            "config.txt",
        ] {
            std::fs::write(dir.join("mods").join(f), b"").unwrap();
        }
        assert_eq!(version_from_mod_names(&dir).as_deref(), Some("1.20.1"));
        let few = tmp("mod-vote-few");
        std::fs::create_dir_all(few.join("mods")).unwrap();
        std::fs::write(few.join("mods").join("a-1.20.1.jar"), b"").unwrap();
        assert_eq!(version_from_mod_names(&few), None, "одного мода мало, чтобы решать за игрока");
    }

    fn put(root: &Path, rel: &str) {
        let p = root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, rel.as_bytes()).unwrap();
    }

    /// file in the instance -> carried over or not. Импорт из Prism переносил
    /// только белый список папок: миры, defaultconfigs, servers.dat, kubejs и
    /// scripts терялись, и сборка на KubeJS запускалась без своих рецептов.
    #[test]
    fn prism_import_carries_the_whole_game_folder_but_caches() {
        let inst = tmp("prism-whole");
        let game = inst.join(".minecraft");
        let cases: [(&str, bool, &str); 17] = [
            ("mods/sodium.jar", true, "моды"),
            ("saves/World/level.dat", true, "мир игрока не восстановить"),
            ("config/jei.toml", true, "конфиги модов"),
            ("defaultconfigs/ftbquests.snbt", true, "конфиги по умолчанию новых миров"),
            ("options.txt", true, "настройки игры"),
            ("servers.dat", true, "список серверов"),
            ("kubejs/server_scripts/recipes.js", true, "рецепты сборки на KubeJS"),
            ("scripts/crafttweaker.zs", true, "скрипты CraftTweaker"),
            ("resourcepacks/pack.zip", true, "ресурспаки"),
            ("shaderpacks/bsl.zip", true, "шейдеры"),
            ("journeymap/data/mp/waypoints.json", true, "данные модов, о которых мы не знаем"),
            ("logs/latest.log", false, "логи пересоздаются игрой"),
            ("crash-reports/crash.txt", false, "старые вылеты чужого лаунчера"),
            (".cache/x.bin", false, "кэш"),
            (".fabric/remappedJars/a.jar", false, "кэш Fabric пересобирается загрузчиком"),
            ("millida-settings.json", false, "служебный файл Millida с JVM-флагами"),
            ("config/millida-pack-launch.json", false, "служебный файл Millida на любой глубине"),
        ];
        for (rel, _, _) in cases {
            put(&game, rel);
        }
        put(&inst, "minecraft/leftover.txt");
        assert_eq!(instance_game_dir(&inst), Some(game.clone()), "Prism берёт .minecraft, когда рядом лежит и minecraft/");
        let dst = tmp("prism-whole-dst");
        copy_game_files(&game, &dst, &[]).unwrap();
        for (rel, want, why) in cases {
            assert_eq!(dst.join(rel).is_file(), want, "{}: {}", rel, why);
        }
    }

    /// Общая .minecraft чужого лаунчера: берём только файлы игры. Остальное —
    /// версии, библиотеки и файлы аккаунтов с токенами входа.
    #[test]
    fn shared_minecraft_gives_only_game_files() {
        let game = tmp("shared-root");
        let cases: [(&str, bool, &str); 8] = [
            ("mods/a.jar", true, "моды"),
            ("saves/W/level.dat", true, "миры"),
            ("kubejs/startup_scripts/a.js", true, "KubeJS"),
            ("servers.dat", true, "список серверов"),
            ("defaultconfigs/a.toml", true, "конфиги по умолчанию"),
            ("versions/1.20.1/1.20.1.json", false, "версии принадлежат лаунчеру"),
            ("launcher_accounts.json", false, "токены входа в чужой лаунчер"),
            ("assets/indexes/5.json", false, "ассеты скачиваются заново"),
        ];
        for (rel, _, _) in cases {
            put(&game, rel);
        }
        let dst = tmp("shared-root-dst");
        copy_game_files(&game, &dst, &[]).unwrap();
        for (rel, want, why) in cases {
            assert_eq!(dst.join(rel).is_file(), want, "{}: {}", rel, why);
        }
    }

    /// Папки модов в общей .minecraft (паки оружия TACZ и Flan's) не входили в
    /// список файлов игры и молча оставались у старого лаунчера: предметы из
    /// этих паков исчезали из мира. Теперь их предлагают, а не выбрасывают.
    #[test]
    fn shared_minecraft_offers_mod_folders_and_reports_the_rest() {
        let game = tmp("shared-extras");
        for rel in [
            "mods/tacz.jar",
            "tacz/gunpack/a.zip",
            "Flan/content.zip",
            "screenshots/1.png",
            "versions/1.20.1/1.20.1.json",
            "home/Other/mods/a.jar",
            "TLauncher/cache.bin",
            ".tlauncher/x.json",
            "launcher_accounts.json",
            "usercache.json",
        ] {
            put(&game, rel);
        }
        assert_eq!(
            offered_names(&game),
            vec!["Flan".to_string(), "tacz".to_string(), "screenshots".to_string()],
            "предлагаются только папки вне игры и вне лаунчера, известные моды первыми"
        );

        let dst = tmp("shared-extras-dst");
        let copy = copy_game_files_with(&game, &dst, &[], &["tacz".to_string()]).unwrap();
        assert!(dst.join("tacz/gunpack/a.zip").is_file(), "выбранная папка мода переносится");
        assert!(!dst.join("Flan").exists(), "невыбранная остаётся на месте");
        assert_eq!(copy.left_behind, vec!["Flan".to_string(), "screenshots".to_string()], "о каждой невыбранной папке игроку сообщают");

        let cases: [(&str, bool, EntryFate, &str); 9] = [
            ("tacz", true, EntryFate::Offer, "данные мода — решает игрок"),
            ("saves", true, EntryFate::Copy, "файлы игры берутся всегда"),
            ("versions", true, EntryFate::Drop, "версии принадлежат лаунчеру"),
            ("home", true, EntryFate::Drop, "в home/ Legacy Launcher лежат другие сборки"),
            ("TLauncher", true, EntryFate::Drop, "папка самого лаунчера"),
            ("accounts", true, EntryFate::Drop, "токены входа ни под каким именем"),
            (".tlauncher", true, EntryFate::Drop, "скрытые служебные папки"),
            ("usercache.json", false, EntryFate::Drop, "одиночные файлы общей папки — кэш игры и лаунчера"),
            ("logs", true, EntryFate::Drop, "логи пересоздаются"),
        ];
        for (name, is_dir, want, why) in cases {
            assert_eq!(entry_fate(name, GameLayout::SharedRoot, is_dir), want, "{}: {}", name, why);
        }
    }

    /// Выбор игрока проверяется по тому, что ядро предложило само: имя из
    /// вебвью не должно увести в сборку версии, библиотеки или файлы аккаунтов.
    #[test]
    fn a_pick_outside_the_offer_is_refused() {
        let game = tmp("shared-pick");
        put(&game, "versions/1.20.1/1.20.1.json");
        put(&game, "tacz/a.zip");
        put(&game, "libraries/x.jar");
        vouch(&game);
        let path = game.to_string_lossy().to_string();
        for bad in ["libraries", "versions", "../secret", "launcher_accounts.json"] {
            let r = import_found(path.clone(), "Pick".into(), "1.20.1".into(), "forge".into(), Some(vec![bad.to_string()]));
            assert!(r.is_err(), "«{}» не предлагался и не может быть перенесён", bad);
        }
        let listed: Vec<(String, bool)> = import_extras(path).unwrap().into_iter().map(|e| (e.name, e.suggested)).collect();
        assert_eq!(listed, vec![("tacz".to_string(), true)], "TACZ предлагается уже отмеченным");
    }

    /// Сборка TLauncher живёт прямо в versions/<имя>/. Импорт брал общую
    /// .minecraft, и сборка приезжала без своих конфигов и ресурспаков.
    #[test]
    fn a_version_folder_with_its_own_game_files_is_the_build() {
        let root = tmp("tl-pack");
        let pack = root.join("versions").join("Pack");
        let cases: [(&str, bool, &str); 11] = [
            ("mods/a.jar", true, "моды сборки"),
            ("config/jei.toml", true, "конфиги сборки"),
            ("resourcepacks/pack.zip", true, "ресурспаки сборки"),
            ("saves/W/level.dat", true, "миры сборки"),
            ("options.txt", true, "настройки игры, в них включённые ресурспаки"),
            ("tacz/gunpack/a.zip", true, "паки оружия TACZ: без них предметы исчезают из мира"),
            ("Flan/content.zip", true, "паки Flan's"),
            ("Pack.jar", false, "клиент версии скачивается заново"),
            ("natives/lwjgl.dll", false, "нативные библиотеки чужого лаунчера"),
            ("TLauncherAdditional.json", false, "служебный файл чужого лаунчера"),
            ("launcher_accounts.json", false, "токены входа"),
        ];
        for (rel, _, _) in cases {
            put(&pack, rel);
        }
        std::fs::write(pack.join("Pack.json"), br#"{"id":"Pack","inheritsFrom":"1.20.1"}"#).unwrap();
        put(&root, "config/foreign.toml");
        std::fs::create_dir_all(root.join("versions/1.20.1")).unwrap();
        std::fs::write(root.join("versions/1.20.1/1.20.1.json"), br#"{"id":"1.20.1"}"#).unwrap();

        let found = walk_roots(vec![("t".to_string(), root.clone())], vec![]);
        let path_of = |name: &str| found.iter().find(|f| f.name == name).map(|f| PathBuf::from(&f.path));
        assert_eq!(path_of("Pack"), Some(pack.clone()), "сборка со своими файлами импортируется из своей папки");
        assert_eq!(path_of("1.20.1"), Some(root.clone()), "версия без своих файлов по-прежнему берёт общую папку");
        let direct = scan_import_dir(&pack);
        assert_eq!(direct.len(), 1);
        assert_eq!((&direct[0].name[..], &direct[0].version[..]), ("Pack", "1.20.1"));
        assert_eq!(Path::new(&direct[0].path), pack);

        let dst = tmp("tl-pack-dst");
        copy_game_files(&pack, &dst, &[]).unwrap();
        for (rel, want, why) in cases {
            assert_eq!(dst.join(rel).is_file(), want, "{}: {}", rel, why);
        }
        assert!(!dst.join("Pack.json").exists(), "описание версии чужого лаунчера в сборку не едет");
        assert!(!dst.join("config/foreign.toml").exists(), "конфиги общей папки принадлежат другой сборке");
    }

    #[test]
    fn a_version_folder_whose_json_hides_the_game_version_reads_its_own_files() {
        let root = tmp("tl-unnamed");
        let by_mods = root.join("versions").join("create33");
        put(&by_mods, "config/create-common.toml");
        put(&by_mods, "defaultconfigs/create-server.toml");
        for jar in ["create-1.20.1-0.5.1.f.jar", "createbigcannons-5.8.2-mc.1.20.1-forge.jar", "jei-1.20.1-forge-15.3.0.4.jar"] {
            put(&by_mods, &format!("mods/{jar}"));
        }
        std::fs::write(by_mods.join("create33.json"), br#"{"id":"create33","mainClass":"cpw.mods.bootstraplauncher.BootstrapLauncher"}"#).unwrap();

        let forge_log = "[20Dec2026 20:15:01.123] [main/INFO] [cpw.mods.modlauncher.Launcher/MODLAUNCHER]: ModLauncher running: args [--username, Player, --version, Pack2, --launchTarget, forgeclient, --fml.forgeVersion, 47.2.0, --fml.mcVersion, 1.20.1, --fml.forgeGroup, net.minecraftforge, --fml.mcpVersion, 20230612.114412]\n";
        let by_log = root.join("versions").join("Pack2");
        put(&by_log, "config/jei.toml");
        put(&by_log, "logs/latest.log");
        std::fs::write(by_log.join("logs/latest.log"), forge_log).unwrap();
        std::fs::write(by_log.join("Pack2.json"), br#"{"id":"Pack2"}"#).unwrap();

        let shared = root.join("versions").join("Mystery");
        std::fs::create_dir_all(&shared).unwrap();
        std::fs::write(shared.join("Mystery.json"), br#"{"id":"Mystery"}"#).unwrap();

        let direct = scan_import_dir(&by_mods);
        assert_eq!(direct.len(), 1, "папка версии TLauncher со своими модами — сборка, даже если json не называет версию игры");
        assert_eq!((&direct[0].name[..], &direct[0].version[..], &direct[0].loader[..]), ("create33", "1.20.1", "forge"));
        assert_eq!(Path::new(&direct[0].path), by_mods);

        let found = walk_roots(vec![("t".to_string(), root.clone())], vec![]);
        let of = |name: &str| found.iter().find(|f| f.name == name).map(|f| (f.version.clone(), f.loader.clone()));
        assert_eq!(of("create33"), Some(("1.20.1".to_string(), "forge".to_string())), "автопоиск видит ту же сборку, что и выбор папки");
        assert_eq!(of("Pack2"), Some(("1.20.1".to_string(), "forge".to_string())), "без модов версию и загрузчик называет latest.log");
        assert_eq!(of("Mystery"), None, "папка версии без своих файлов не угадывается по чужой общей папке");
    }

    #[test]
    fn a_modlauncher_log_names_the_game_version_and_loader() {
        #[allow(clippy::type_complexity)]
        let cases: [(&str, &str, Option<(&str, &str)>, &str); 3] = [
            ("forge", "ModLauncher running: args [--fml.forgeVersion, 47.2.0, --fml.mcVersion, 1.20.1, --fml.forgeGroup, net.minecraftforge]", Some(("1.20.1", "forge")), "Forge пишет версию игры только в аргументах ModLauncher"),
            ("neo", "ModLauncher running: args [--fml.neoForgeVersion, 21.1.77, --fml.fmlVersion, 4.0.31, --fml.mcVersion, 1.21.1]", Some(("1.21.1", "neoforge")), "NeoForge отличается от Forge своим аргументом версии"),
            ("bad", "ModLauncher running: args [--fml.mcVersion, ${version_name}]", None, "подстановка, а не версия, не принимается"),
        ];
        for (name, line, want, why) in cases {
            let dir = tmp(&format!("modlauncher-log-{name}"));
            put(&dir, "logs/latest.log");
            std::fs::write(dir.join("logs/latest.log"), format!("{line}\n")).unwrap();
            let got = detect_from_game_dir(&dir);
            assert_eq!(got.as_ref().map(|(v, l)| (v.as_str(), l.as_str())), want, "{name}: {why}");
        }
    }

    /// Профиль официального лаунчера со своей папкой игры и папка home/ у
    /// Legacy Launcher: файлы сборки лежат там, а не в общей .minecraft.
    #[test]
    fn builds_kept_outside_the_shared_root_are_found_where_they_live() {
        let root = tmp("own-dirs");
        let own = tmp("own-dirs-profile");
        let empty = tmp("own-dirs-empty");
        put(&own, "config/jei.toml");
        put(&own, "resourcepacks/pack.zip");
        put(&own, "options.txt");
        std::fs::create_dir_all(root.join("versions/1.20.1-forge-47.2.0")).unwrap();
        std::fs::write(
            root.join("versions/1.20.1-forge-47.2.0/1.20.1-forge-47.2.0.json"),
            br#"{"id":"1.20.1-forge-47.2.0","inheritsFrom":"1.20.1"}"#,
        )
        .unwrap();
        let profiles = serde_json::json!({ "profiles": {
            "a": { "name": "Моя сборка", "lastVersionId": "1.20.1-forge-47.2.0", "gameDir": own.to_string_lossy() },
            "b": { "name": "Пустая", "lastVersionId": "1.20.1-forge-47.2.0", "gameDir": empty.to_string_lossy() },
            "c": { "name": "Обычная", "lastVersionId": "1.20.1-forge-47.2.0" },
        }});
        std::fs::write(root.join("launcher_profiles.json"), profiles.to_string()).unwrap();
        put(&root, "home/Fabric 1.20.1/mods/a.jar");
        put(&root, "home/Fabric 1.20.1/config/x.toml");
        std::fs::create_dir_all(root.join("home/Fabric 1.20.1/logs")).unwrap();
        std::fs::write(root.join("home/Fabric 1.20.1/logs/latest.log"), "[main/INFO]: Loading Minecraft 1.20.1 with Fabric Loader 0.15.11\n").unwrap();

        let found = walk_roots(vec![("t".to_string(), root.clone())], vec![]);
        let by_path = |p: &Path| found.iter().find(|f| Path::new(&f.path) == p);
        let prof = by_path(&own).expect("профиль со своей папкой игры предлагается из неё, иначе конфиги и ресурспаки остаются у старого лаунчера");
        assert_eq!((prof.name.as_str(), prof.version.as_str(), prof.loader.as_str()), ("Моя сборка", "1.20.1", "forge"));
        assert!(by_path(&empty).is_none(), "папка без файлов игры — не сборка");
        let home = by_path(&root.join("home/Fabric 1.20.1")).expect("папка из home/ — отдельная сборка со своими модами и конфигами");
        assert_eq!((home.version.as_str(), home.loader.as_str()), ("1.20.1", "fabric"));
    }

    /// Папка игры-ссылка не считается папкой игры: иначе импорт скопировал бы
    /// то, куда она ведёт (домашнюю папку, ключи).
    #[cfg(unix)]
    #[test]
    fn a_linked_game_folder_is_not_followed() {
        let inst = tmp("linked-game");
        let outside = tmp("linked-game-outside");
        put(&outside, "secret.txt");
        std::os::unix::fs::symlink(&outside, inst.join(".minecraft")).unwrap();
        assert_eq!(instance_game_dir(&inst), None, "ссылка наружу — не папка игры");
        assert!(has_game_dir_entry(&inst), "импорт обязан отказать, а не копировать саму папку инстанса");
    }

    /// instance.cfg -> what the build gets. Настройка переносится, только если
    /// в Prism она переопределена у сборки, а аргументы Java проходят тот же
    /// фильтр, что и введённые в настройках.
    #[test]
    fn instance_cfg_carries_overridden_memory_args_and_window() {
        let cases: [(&str, InstanceCfg, &str); 6] = [
            (
                "[General]\nOverrideMemory=true\nMaxMemAlloc=6144\nMinMemAlloc=512\n",
                InstanceCfg { ram_mb: Some(6144), ..Default::default() },
                "память сборки",
            ),
            (
                "OverrideMemory=false\nMaxMemAlloc=6144\n",
                InstanceCfg::default(),
                "без переопределения это общая настройка Prism, а не сборки",
            ),
            (
                "OverrideMemory=true\nMaxMemAlloc=128\n",
                InstanceCfg::default(),
                "128 МБ игру не запустят — не переносим",
            ),
            (
                "OverrideJavaArgs=true\nJvmArgs=\"-XX:+UseG1GC -javaagent:evil.jar -Dfile.encoding=UTF-8\"\n",
                InstanceCfg { jvm_args: Some("-XX:+UseG1GC -Dfile.encoding=UTF-8".into()), ..Default::default() },
                "агент Java — запуск чужого кода, остальное переносится",
            ),
            (
                "OverrideWindow=true\nMinecraftWinWidth=1600\nMinecraftWinHeight=900\n",
                InstanceCfg { window: Some((1600, 900)), ..Default::default() },
                "размер окна",
            ),
            (
                "OverrideJavaArgs=true\nJvmArgs=-javaagent:x.jar\n",
                InstanceCfg::default(),
                "ничего допустимого — поле не пишется пустым",
            ),
        ];
        for (text, want, why) in cases {
            assert_eq!(parse_instance_cfg(text), want, "{}", why);
        }
    }

    #[test]
    fn version_json_reveals_loader_when_folder_name_lies() {
        let fabric = serde_json::json!({
            "mainClass": "net.fabricmc.loader.impl.launch.knot.KnotClient",
            "libraries": [{ "name": "net.fabricmc:fabric-loader:0.16.9" }]
        });
        assert_eq!(loader_from_version_json(&fabric).as_deref(), Some("fabric"));
        let neo = serde_json::json!({
            "mainClass": "cpw.mods.bootstraplauncher.BootstrapLauncher",
            "libraries": [{ "name": "net.neoforged.fancymodloader:loader:4.0.24" }]
        });
        assert_eq!(loader_from_version_json(&neo).as_deref(), Some("neoforge"));
        let vanilla = serde_json::json!({
            "mainClass": "net.minecraft.client.main.Main",
            "libraries": [{ "name": "org.lwjgl:lwjgl:3.3.3" }]
        });
        assert_eq!(loader_from_version_json(&vanilla), None);
    }

    #[test]
    fn mods_folder_reveals_loader() {
        let dir = tmp("mods-fabric");
        let mods = dir.join("mods");
        std::fs::create_dir_all(&mods).unwrap();
        jar_with(&mods, "sodium.jar", "fabric.mod.json", "{\"id\":\"sodium\"}");
        jar_with(&mods, "lithium.jar", "fabric.mod.json", "{\"id\":\"lithium\"}");
        assert_eq!(loader_from_mods_dir(&dir).as_deref(), Some("fabric"));

        let dir = tmp("mods-neoforge");
        let mods = dir.join("mods");
        std::fs::create_dir_all(&mods).unwrap();
        jar_with(&mods, "jei.jar", "META-INF/mods.toml", "modLoader=\"javafml\"\n[[mods]]\nmodId=\"jei\"\ndescription=\"Also available for NeoForge\"\n[[dependencies.jei]]\nmodId=\"forge\"");
        assert_eq!(loader_from_mods_dir(&dir).as_deref(), Some("forge"));
        jar_with(&mods, "legacy-neo.jar", "META-INF/mods.toml", "modLoader=\"javafml\"\n[[dependencies.example]]\nmodId=\"neoforge\"");
        assert_eq!(loader_from_mod_jar(&mods.join("legacy-neo.jar")), Some("neoforge"));

        let dir = tmp("mods-empty");
        std::fs::create_dir_all(dir.join("mods")).unwrap();
        assert_eq!(loader_from_mods_dir(&dir), None);
    }

    /// TLauncher files -> the nick a moving player keeps. A token or a broken
    /// name must never become an account name.
    #[test]
    fn the_tlauncher_nick_comes_from_its_own_files() {
        let table: [(&str, Option<&str>, &str); 5] = [
            (r#"{"accounts":{"a":{"username":"Other"},"b":{"displayName":"Steve_2"}},"selectedAccountUUID":"b"}"#, Some("Steve_2"), "the selected account wins"),
            (r#"{"accounts":{"a":{"username":"Alex"}},"selectedAccountUUID":"gone"}"#, Some("Alex"), "a stale selection falls back to any account"),
            (r#"{"accounts":{"a":{"username":"bad nick!"}}}"#, None, "a name the game would refuse is not taken"),
            (r#"{"clientToken":"x"}"#, None, "no accounts, no nick"),
            ("not json", None, "a broken file is ignored"),
        ];
        for (raw, want, why) in table {
            assert_eq!(nick_from_tl_profiles(raw).as_deref(), want, "{why}");
        }
        assert_eq!(nick_from_tl_properties("a=b
login.account = Notch
").as_deref(), Some("Notch"), "the properties file names the last login");
        assert_eq!(nick_from_tl_properties("login.account=").as_deref(), None, "an empty login is not a nick");
    }
}
