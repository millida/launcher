// Hands of the Milli helper on this PC: read and edit text configs of a modpack (options.txt and config/), keep a diary, make modpack snapshots.
// Paths and edits come from a model on the server, so the zone is narrow: only options.txt and text files in config/ inside the modpack, no jars and no worlds.
//! Milli's hands on the player's PC: text configs of a build, a diary, build
//! snapshots and the list of world backups.
//!
//! Paths and edits are produced by a language model on the server, so the
//! command surface is narrow: only `options.txt` and text files under `config/`
//! are readable or writable, never jars, worlds or anything outside the build.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::engine::*;

const MAX_TEXT_BYTES: u64 = 512 * 1024;
const MAX_PATHS_PER_CALL: usize = 32;
const MAX_LISTED_FILES: usize = 2000;
const MAX_LIST_DEPTH: usize = 8;
const MAX_NOTE_BYTES: usize = 2 * 1024 * 1024;
const MAX_LABEL_CHARS: usize = 60;
const KEEP_AUTO_SNAPSHOTS: usize = 10;
const KEEP_MANUAL_SNAPSHOTS: usize = 20;
const CONFIG_EXTS: [&str; 11] = ["toml", "json", "json5", "properties", "cfg", "txt", "yaml", "yml", "snbt", "conf", "ini"];
/// Folders a snapshot captures, with the extensions of files it may hard-link
/// there. Only archives the game never rewrites are linked: Iris keeps shader
/// settings as `<pack>.txt` next to the zip and rewrites them in place.
const SNAPSHOT_DIRS: [(&str, &[&str]); 4] = [
    ("mods", &["jar", "disabled"]),
    ("config", &[]),
    ("resourcepacks", &["zip"]),
    ("shaderpacks", &["zip"]),
];
/// What a snapshot written before `dirs` existed holds. Restoring one must not
/// touch folders it never captured, or the player's packs would be wiped.
const LEGACY_SNAPSHOT_DIRS: [&str; 2] = ["mods", "config"];
/// Chromium of the Millida mod's in-game browser: MCEF Modern unpacks it into
/// `config/mcef-modern`, CinemaMod MCEF into `mods/mcef-libraries`. Hundreds of
/// megabytes per snapshot that the mod downloads again by itself, and no part
/// of the player's setup, so snapshots leave it out and a restore keeps it.
const SNAPSHOT_SKIP: [&str; 2] = ["config/mcef-modern", "mods/mcef-libraries"];
const OPTIONS: &str = "options.txt";

// One lock for every mutating call: a restore racing a snapshot or a write
// would capture or overwrite a half-swapped build.
static LOCK: Mutex<()> = Mutex::new(());

fn locked() -> std::sync::MutexGuard<'static, ()> {
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Serialize, Clone, Debug)]
pub struct LocalFileMeta {
    pub path: String,
    pub size: u64,
    pub mtime: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct LocalFileText {
    pub path: String,
    pub size: u64,
    pub mtime: u64,
    pub text: Option<String>,
    pub exists: bool,
    pub sha1: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct LocalFileEdit {
    pub path: String,
    pub text: Option<String>,
    pub expect: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct MilliSnap {
    pub id: String,
    pub label: String,
    pub at: u64,
    pub bytes: u64,
    pub disk: u64,
    pub files: u32,
    pub mods: u32,
    pub auto: bool,
    #[serde(default = "legacy_snapshot_dirs")]
    pub dirs: Vec<String>,
}

fn legacy_snapshot_dirs() -> Vec<String> {
    LEGACY_SNAPSHOT_DIRS.iter().map(|d| d.to_string()).collect()
}

#[derive(Serialize, Clone, Debug)]
pub struct WorldBackup {
    pub file: String,
    pub world: String,
    pub at: u64,
    pub bytes: u64,
}

fn milli_dir(pdir: &Path) -> PathBuf {
    pdir.join(".milli")
}

fn snaps_dir(pdir: &Path) -> PathBuf {
    milli_dir(pdir).join("snapshots")
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn mtime_secs(md: &std::fs::Metadata) -> u64 {
    md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

pub(super) fn sha1_hex(bytes: &[u8]) -> String {
    use sha1::Digest as _;
    sha1::Sha1::digest(bytes).iter().map(|b| format!("{:02x}", b)).collect()
}

fn existing_build(pdir: &Path) -> Result<(), String> {
    if pdir.is_dir() {
        return Ok(());
    }
    Err("Сборка не найдена на диске: выбери её в списке ещё раз".into())
}

/// The only gate for Milli's file paths: `options.txt` or a text config under
/// `config/`. Returns the normalized relative path and the resolved target.
pub(crate) fn milli_file_path(pdir: &Path, rel: &str) -> Result<(String, PathBuf), String> {
    let norm = rel.replace('\\', "/");
    let norm = norm.trim_start_matches("./").to_string();
    if norm == OPTIONS {
        return Ok((norm, safe_join(pdir, OPTIONS)?));
    }
    let Some(inner) = norm.strip_prefix("config/") else {
        return Err(format!("Милли правит только options.txt и папку config, а не «{}»", rel));
    };
    let ext = Path::new(inner).extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    if !CONFIG_EXTS.contains(&ext.as_str()) {
        return Err(format!("«{}» — не текстовый конфиг, Милли его не трогает", rel));
    }
    let target = safe_join(&pdir.join("config"), inner)?;
    Ok((norm, target))
}

fn read_one(pdir: &Path, rel: &str) -> Result<LocalFileText, String> {
    let (path, target) = milli_file_path(pdir, rel)?;
    let Ok(md) = std::fs::metadata(&target) else {
        return Ok(LocalFileText { path, size: 0, mtime: 0, text: None, exists: false, sha1: String::new() });
    };
    if !md.is_file() {
        return Err(format!("«{}» — папка, а не файл", rel));
    }
    let size = md.len();
    let mtime = mtime_secs(&md);
    if size > MAX_TEXT_BYTES {
        return Ok(LocalFileText { path, size, mtime, text: None, exists: true, sha1: String::new() });
    }
    let bytes = std::fs::read(&target).map_err(|e| io_fail("Чтение конфига", &target, &e))?;
    let sha1 = sha1_hex(&bytes);
    let text = String::from_utf8(bytes).ok();
    Ok(LocalFileText { path, size, mtime, text, exists: true, sha1 })
}

pub fn milli_files_read(pdir: &Path, paths: &[String]) -> Result<Vec<LocalFileText>, String> {
    if paths.len() > MAX_PATHS_PER_CALL {
        return Err(format!("Слишком много файлов за раз: {} из {}", paths.len(), MAX_PATHS_PER_CALL));
    }
    paths.iter().map(|p| read_one(pdir, p)).collect()
}

pub fn milli_files_list(pdir: &Path) -> Vec<LocalFileMeta> {
    let mut out = Vec::new();
    if let Ok(md) = std::fs::metadata(pdir.join(OPTIONS)) {
        if md.is_file() {
            out.push(LocalFileMeta { path: OPTIONS.into(), size: md.len(), mtime: mtime_secs(&md) });
        }
    }
    let root = pdir.join("config");
    let mut stack = vec![(root.clone(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            if out.len() >= MAX_LISTED_FILES {
                return out;
            }
            let Ok(ft) = e.file_type() else { continue };
            let p = e.path();
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                if depth + 1 < MAX_LIST_DEPTH {
                    stack.push((p, depth + 1));
                }
                continue;
            }
            let Ok(rel) = p.strip_prefix(pdir) else { continue };
            let rel = rel.to_string_lossy().replace('\\', "/");
            if milli_file_path(pdir, &rel).is_err() {
                continue;
            }
            let Ok(md) = e.metadata() else { continue };
            out.push(LocalFileMeta { path: rel, size: md.len(), mtime: mtime_secs(&md) });
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

/// All edits are validated and checked against `expect` before the first byte
/// is written, so a stale edit never leaves the build half-changed.
pub fn milli_files_write(pdir: &Path, edits: &[LocalFileEdit]) -> Result<Vec<LocalFileText>, String> {
    existing_build(pdir)?;
    if edits.len() > MAX_PATHS_PER_CALL {
        return Err(format!("Слишком много файлов за раз: {} из {}", edits.len(), MAX_PATHS_PER_CALL));
    }
    let _g = locked();
    let mut plan = Vec::with_capacity(edits.len());
    for e in edits {
        let (_, target) = milli_file_path(pdir, &e.path)?;
        if let Some(t) = &e.text {
            if t.len() as u64 > MAX_TEXT_BYTES {
                return Err(format!("«{}» больше {} КБ — такой конфиг Милли не пишет", e.path, MAX_TEXT_BYTES / 1024));
            }
        }
        if let Some(want) = &e.expect {
            let now = read_one(pdir, &e.path)?;
            let same = if want.is_empty() { !now.exists } else { now.exists && now.sha1.eq_ignore_ascii_case(want) };
            if !same {
                return Err(format!("«{}» изменился, пока Милли его правила: попроси её ещё раз", e.path));
            }
        }
        plan.push((e, target));
    }
    for (e, target) in &plan {
        match &e.text {
            Some(t) => write_bytes_atomic(target, t.as_bytes())?,
            // A Milli edit can delete a config. The path is already checked: inside the modpack, only config/ and options.txt.
            None => match std::fs::remove_file(target) {
                Ok(()) => {}
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                Err(err) => return Err(io_fail("Удаление конфига", target, &err)),
            },
        }
    }
    plan.iter().map(|(e, _)| read_one(pdir, &e.path)).collect()
}

fn note_path(pdir: &Path, name: &str) -> Result<PathBuf, String> {
    let ok = !name.is_empty() && name.len() <= 32 && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_');
    if !ok {
        return Err(format!("Недопустимое имя заметки «{}»", name));
    }
    Ok(milli_dir(pdir).join("notes").join(format!("{}.json", name)))
}

pub fn milli_note_read(pdir: &Path, name: &str) -> Result<Option<String>, String> {
    let p = note_path(pdir, name)?;
    match std::fs::read_to_string(&p) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(io_fail("Чтение дневника Милли", &p, &e)),
    }
}

pub fn milli_note_write(pdir: &Path, name: &str, text: &str) -> Result<(), String> {
    existing_build(pdir)?;
    let p = note_path(pdir, name)?;
    if text.len() > MAX_NOTE_BYTES {
        return Err("Дневник Милли слишком большой для записи".into());
    }
    let _g = locked();
    write_bytes_atomic(&p, text.as_bytes())
}

fn snap_id_ok(id: &str) -> bool {
    id.len() >= 2 && id.len() <= 32 && id.starts_with('s') && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

fn snap_dir(pdir: &Path, id: &str) -> Result<PathBuf, String> {
    if !snap_id_ok(id) {
        return Err(format!("Недопустимый снимок «{}»", id));
    }
    Ok(snaps_dir(pdir).join(id))
}

fn new_snap_id(pdir: &Path) -> String {
    let base = now_secs();
    let mut n = 0u32;
    loop {
        let id = format!("s{}{}", radix36(base), radix36(n as u64));
        if !snaps_dir(pdir).join(&id).exists() {
            return id;
        }
        n += 1;
    }
}

fn radix36(mut v: u64) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if v == 0 {
        return "0".into();
    }
    let mut out = Vec::new();
    while v > 0 {
        out.push(DIGITS[(v % 36) as usize]);
        v /= 36;
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

#[derive(Default)]
struct CopyStats {
    bytes: u64,
    disk: u64,
    files: u32,
}

/// Jars and pack archives are hard-linked: the dedup store already shares them
/// between builds and the game never writes into them. Everything else is
/// copied, because the game rewrites it in place and a link would carry that
/// edit into the snapshot. A failed link falls back to a copy.
fn mirror_tree(src: &Path, dst: &Path, link_exts: &[&str], skip: &[PathBuf], stats: &mut CopyStats) -> Result<(), String> {
    std::fs::create_dir_all(dst).map_err(|e| io_fail("Снимок сборки", dst, &e))?;
    let rd = std::fs::read_dir(src).map_err(|e| io_fail("Снимок сборки", src, &e))?;
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let from = e.path();
        let to = dst.join(e.file_name());
        if ft.is_dir() {
            if !skip.contains(&from) {
                mirror_tree(&from, &to, link_exts, skip, stats)?;
            }
            continue;
        }
        let len = e.metadata().map(|m| m.len()).unwrap_or(0);
        let linkable = from.extension().and_then(|x| x.to_str()).is_some_and(|x| link_exts.iter().any(|l| x.eq_ignore_ascii_case(l)));
        if linkable && std::fs::hard_link(&from, &to).is_ok() {
            stats.bytes += len;
            stats.files += 1;
            continue;
        }
        std::fs::copy(&from, &to).map_err(|err| io_fail("Снимок сборки", &from, &err))?;
        stats.bytes += len;
        stats.disk += len;
        stats.files += 1;
    }
    Ok(())
}

fn count_mods(dir: &Path) -> u32 {
    std::fs::read_dir(dir)
        .map(|rd| rd.flatten().filter(|e| e.file_name().to_string_lossy().to_ascii_lowercase().ends_with(".jar")).count() as u32)
        .unwrap_or(0)
}

/// Manifest entries (`millida-content.json`) of the content kinds whose folder
/// is one of `dirs`. Kept as raw JSON so fields a newer launcher added survive.
fn owned_entries(entries: Vec<serde_json::Value>, dirs: &[&str]) -> Vec<serde_json::Value> {
    entries.into_iter().filter(|e| dirs.contains(&content_dir(e["kind"].as_str().unwrap_or("")))).collect()
}

/// `Ok(None)` for a file that is not there; an unreadable one is an error, so
/// the caller can tell "no entries" from "do not touch".
fn read_manifest(path: &Path) -> Result<Option<Vec<serde_json::Value>>, String> {
    match std::fs::read(path) {
        Ok(raw) => serde_json::from_slice(&raw).map(Some).map_err(|e| format!("{}: {}", path.display(), e)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(io_fail("Снимок сборки", path, &e)),
    }
}

/// The manifest after a restore: entries of the restored kinds come from the
/// snapshot, everything else (datapacks, worlds) stays as the build has it.
fn merged_manifest(live: Vec<serde_json::Value>, snap: Vec<serde_json::Value>, dirs: &[&str]) -> Vec<serde_json::Value> {
    let mut out: Vec<serde_json::Value> = live.into_iter().filter(|e| !dirs.contains(&content_dir(e["kind"].as_str().unwrap_or("")))).collect();
    out.extend(owned_entries(snap, dirs));
    out
}

fn read_meta(dir: &Path) -> Option<MilliSnap> {
    let raw = std::fs::read(dir.join("meta.json")).ok()?;
    serde_json::from_slice(&raw).ok()
}

pub fn milli_snapshots(pdir: &Path) -> Vec<MilliSnap> {
    let mut out: Vec<MilliSnap> = std::fs::read_dir(snaps_dir(pdir))
        .map(|rd| {
            rd.flatten()
                .filter(|e| snap_id_ok(&e.file_name().to_string_lossy()))
                .filter_map(|e| read_meta(&e.path()))
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| b.id.cmp(&a.id)));
    out
}

type SnapDir = (&'static str, &'static [&'static str]);

fn capture(pdir: &Path, label: &str, auto: bool) -> Result<MilliSnap, String> {
    let id = new_snap_id(pdir);
    let dir = snaps_dir(pdir).join(&id);
    capture_to(pdir, &dir, &SNAPSHOT_DIRS, true, label, auto)
}

/// Captures `folders` of the build (and `options.txt` with `options`) into `dir`, which takes the
/// place of what was there only when the new capture is complete.
fn capture_to(pdir: &Path, dir: &Path, folders: &[SnapDir], options: bool, label: &str, auto: bool) -> Result<MilliSnap, String> {
    let id = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let beside = dir.parent().unwrap_or(pdir);
    let staging = beside.join(format!(".{}-part", id));
    // The snapshot draft is deleted before a new one is made: the .part folder inside this modpack.
    let _ = std::fs::remove_dir_all(&staging);
    let mut stats = CopyStats::default();
    let skip = snapshot_skip(pdir);
    let built = (|| -> Result<(), String> {
        for (d, link_exts) in folders {
            let src = pdir.join(d);
            if src.is_dir() {
                mirror_tree(&src, &staging.join(d), link_exts, &skip, &mut stats)?;
            }
        }
        let opts = pdir.join(OPTIONS);
        if options && opts.is_file() {
            std::fs::create_dir_all(&staging).map_err(|e| io_fail("Снимок сборки", &staging, &e))?;
            let len = std::fs::copy(&opts, staging.join(OPTIONS)).map_err(|e| io_fail("Снимок сборки", &opts, &e))?;
            stats.bytes += len;
            stats.disk += len;
            stats.files += 1;
        }
        // An unreadable manifest is left out: the restore then keeps whatever
        // the build has, as it does for a snapshot from before manifests.
        let live = {
            let _m = manifest_guard();
            read_manifest(&pdir.join(CONTENT_MANIFEST))
        };
        if let Ok(entries) = live {
            let dirs: Vec<&str> = folders.iter().map(|(d, _)| *d).collect();
            let part = owned_entries(entries.unwrap_or_default(), &dirs);
            std::fs::create_dir_all(&staging).map_err(|e| io_fail("Снимок сборки", &staging, &e))?;
            let path = staging.join(CONTENT_MANIFEST);
            write_json_atomic(&path, &part)?;
            let len = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            stats.bytes += len;
            stats.disk += len;
        }
        Ok(())
    })();
    if let Err(e) = built {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(e);
    }
    let label: String = label.trim().chars().filter(|c| !c.is_control()).take(MAX_LABEL_CHARS).collect();
    let snap = MilliSnap {
        id,
        label: if label.is_empty() { "Снимок".into() } else { label },
        at: now_secs(),
        bytes: stats.bytes,
        disk: stats.disk,
        files: stats.files,
        mods: count_mods(&staging.join("mods")),
        auto,
        dirs: folders.iter().map(|(d, _)| d.to_string()).collect(),
    };
    let finished = write_json_atomic(&staging.join("meta.json"), &snap).and_then(|_| {
        let _ = std::fs::remove_dir_all(dir);
        std::fs::rename(&staging, dir).map_err(|e| io_fail("Снимок сборки", dir, &e))
    });
    if let Err(e) = finished {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(e);
    }
    Ok(snap)
}

fn snapshot_skip(pdir: &Path) -> Vec<PathBuf> {
    SNAPSHOT_SKIP.iter().map(|rel| pdir.join(rel)).collect()
}

fn take_snapshot(pdir: &Path, label: &str, auto: bool) -> Result<MilliSnap, String> {
    let snap = capture(pdir, label, auto)?;
    prune(pdir);
    Ok(snap)
}

fn prune(pdir: &Path) {
    let all = milli_snapshots(pdir);
    for (auto, keep) in [(true, KEEP_AUTO_SNAPSHOTS), (false, KEEP_MANUAL_SNAPSHOTS)] {
        for s in all.iter().filter(|s| s.auto == auto).skip(keep) {
            // Keeps 10 automatic and 20 manual snapshots, deletes the extra old ones.
            let _ = std::fs::remove_dir_all(snaps_dir(pdir).join(&s.id));
        }
    }
}

pub fn milli_snapshot(pdir: &Path, label: &str, auto: bool) -> Result<MilliSnap, String> {
    existing_build(pdir)?;
    let _g = locked();
    take_snapshot(pdir, label, auto)
}

/// Captures the current state first and returns it, so "undo the rollback" is
/// itself a restore. The live folders are swapped only after the snapshot's
/// copy is fully staged; a failed swap puts the old folder back.
pub fn milli_snapshot_restore(pdir: &Path, id: &str) -> Result<MilliSnap, String> {
    existing_build(pdir)?;
    let src = snap_dir(pdir, id)?;
    let Some(meta) = read_meta(&src) else {
        return Err("Этого снимка уже нет: обнови список".into());
    };
    let _g = locked();
    // Pruning waits until the swap is over: the extra "before" capture could
    // otherwise evict the very snapshot being restored.
    let before = capture(pdir, "Перед откатом", true)?;
    let restored = swap_in_snapshot(pdir, &src, &meta);
    prune(pdir);
    restored.map(|()| before)
}

fn good_dir(pdir: &Path) -> PathBuf {
    milli_dir(pdir).join("good")
}

/// The mods of the build as they are now, kept as the ones the game last ran well with. One copy
/// per build, apart from the snapshots the player sees: pruning those must never take it away.
pub(crate) fn keep_good_mods(pdir: &Path) -> Result<(), String> {
    existing_build(pdir)?;
    let _g = locked();
    capture_to(pdir, &good_dir(pdir), &SNAPSHOT_DIRS[..1], false, "Последний удачный запуск", true).map(|_| ())
}

/// The mods folder of that copy; `None` until the build has had a good launch.
pub(crate) fn good_mods_dir(pdir: &Path) -> Option<PathBuf> {
    let dir = good_dir(pdir);
    read_meta(&dir).map(|_| dir.join("mods"))
}

/// Puts those mods back. The mods the build had are captured first: the returned snapshot is the way
/// back. Settings, packs and worlds are not touched.
pub(crate) fn restore_good_mods(pdir: &Path) -> Result<MilliSnap, String> {
    existing_build(pdir)?;
    let src = good_dir(pdir);
    let meta = read_meta(&src).ok_or("Удачных запусков у сборки ещё не было")?;
    let _g = locked();
    let dir = snaps_dir(pdir).join(new_snap_id(pdir));
    let before = capture_to(pdir, &dir, &SNAPSHOT_DIRS[..1], false, "Перед откатом", true)?;
    let restored = swap_in_snapshot(pdir, &src, &meta);
    prune(pdir);
    restored.map(|()| before)
}

/// Only folders the snapshot recorded are replaced, and only names the core
/// knows: `meta.json` sits on disk and may come from an older launcher.
fn swap_in_snapshot(pdir: &Path, src: &Path, meta: &MilliSnap) -> Result<(), String> {
    let dirs: Vec<(&'static str, &'static [&'static str])> =
        SNAPSHOT_DIRS.into_iter().filter(|(d, _)| meta.dirs.iter().any(|m| m == d)).collect();
    let work = milli_dir(pdir).join("restore");
    let _ = std::fs::remove_dir_all(&work);
    let staged = work.join("new");
    let trash = work.join("old");
    let mut stats = CopyStats::default();
    for (d, link_exts) in &dirs {
        let from = src.join(d);
        let to = staged.join(d);
        if from.is_dir() {
            mirror_tree(&from, &to, link_exts, &[], &mut stats)?;
        } else {
            std::fs::create_dir_all(&to).map_err(|e| io_fail("Откат сборки", &to, &e))?;
        }
    }
    std::fs::create_dir_all(&trash).map_err(|e| io_fail("Откат сборки", &trash, &e))?;
    let mut swapped: Vec<&str> = Vec::new();
    for &(d, _) in &dirs {
        let live = pdir.join(d);
        let had_live = live.exists();
        if had_live {
            if let Err(e) = std::fs::rename(&live, trash.join(d)) {
                undo_swap(pdir, &trash, &swapped);
                return Err(format!("{}. Закрой игру и попробуй ещё раз", io_fail("Откат сборки", &live, &e)));
            }
        }
        if let Err(e) = std::fs::rename(staged.join(d), &live) {
            if had_live {
                let _ = std::fs::rename(trash.join(d), &live);
            }
            undo_swap(pdir, &trash, &swapped);
            return Err(format!("{}. Закрой игру и попробуй ещё раз", io_fail("Откат сборки", &live, &e)));
        }
        swapped.push(d);
    }
    keep_browser_engine(pdir, &trash);
    let opts = src.join(OPTIONS);
    if opts.is_file() {
        let bytes = std::fs::read(&opts).map_err(|e| io_fail("Откат сборки", &opts, &e))?;
        write_bytes_atomic(&pdir.join(OPTIONS), &bytes)?;
    }
    // A snapshot without a readable manifest part predates it: the build's
    // manifest is left exactly as it is.
    if let Ok(Some(snap_entries)) = read_manifest(&src.join(CONTENT_MANIFEST)) {
        let names: Vec<&str> = dirs.iter().map(|(d, _)| *d).collect();
        let live_path = pdir.join(CONTENT_MANIFEST);
        let _m = manifest_guard();
        // A live manifest that no longer parses has nothing worth keeping, but
        // one that cannot be read must not be overwritten blind.
        let live: Vec<serde_json::Value> = match std::fs::read(&live_path) {
            Ok(raw) => serde_json::from_slice(&raw).unwrap_or_default(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(io_fail("Откат сборки", &live_path, &e)),
        };
        write_json_atomic(&live_path, &merged_manifest(live, snap_entries, &names))?;
    }
    let _ = std::fs::remove_dir_all(&work);
    Ok(())
}

/// Moves the browser engine of the replaced folders back into the build, unless
/// the restored snapshot (an older one) brought its own. A failed move only
/// costs a download: the mod fetches the engine again.
fn keep_browser_engine(pdir: &Path, trash: &Path) {
    for rel in SNAPSHOT_SKIP {
        let (old, live) = (trash.join(rel), pdir.join(rel));
        if !old.is_dir() || live.exists() {
            continue;
        }
        if let Some(parent) = live.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::rename(&old, &live);
    }
}

fn undo_swap(pdir: &Path, trash: &Path, swapped: &[&str]) {
    for d in swapped {
        let live = pdir.join(d);
        let _ = std::fs::remove_dir_all(&live);
        let _ = std::fs::rename(trash.join(d), &live);
    }
}

pub fn milli_snapshot_delete(pdir: &Path, id: &str) -> Result<(), String> {
    let dir = snap_dir(pdir, id)?;
    let _g = locked();
    // The player deletes their own modpack snapshot.
    match std::fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(io_fail("Удаление снимка", &dir, &e)),
    }
}

/// Backups are written by `backup_world` as `<world>-<unix secs>.zip`.
pub fn milli_world_backups(pdir: &Path) -> Vec<WorldBackup> {
    let mut out: Vec<WorldBackup> = std::fs::read_dir(crate::engine::backups_in(pdir))
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let file = e.file_name().to_string_lossy().to_string();
                    let stem = file.strip_suffix(".zip")?;
                    let (world, ts) = stem.rsplit_once('-')?;
                    let at = ts.parse::<u64>().ok()?;
                    let bytes = e.metadata().ok()?.len();
                    Some(WorldBackup { file: file.clone(), world: world.to_string(), at, bytes })
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by_key(|b| std::cmp::Reverse(b.at));
    out
}

enum OptRule {
    Int(i64, i64),
    Num(f64, f64),
    Enum(&'static [&'static str]),
}

/// Same whitelist as `CONFIG_RULES` in the launcher's bench tabs: the server
/// may only suggest these keys, and the core re-checks them.
fn opt_rule(key: &str) -> Option<OptRule> {
    const BOOL: &[&str] = &["true", "false"];
    Some(match key {
        "renderDistance" => OptRule::Int(2, 32),
        "simulationDistance" => OptRule::Int(5, 32),
        "maxFps" => OptRule::Int(10, 260),
        "graphicsMode" => OptRule::Int(0, 2),
        "particles" => OptRule::Int(0, 2),
        "biomeBlendRadius" => OptRule::Int(0, 7),
        "mipmapLevels" => OptRule::Int(0, 4),
        "renderClouds" => OptRule::Enum(&["true", "fast", "false"]),
        "entityShadows" | "ao" | "enableVsync" => OptRule::Enum(BOOL),
        "entityDistanceScaling" => OptRule::Num(0.5, 5.0),
        "lang" => OptRule::Enum(&["ru_ru", "en_us", "uk_ua"]),
        _ => return None,
    })
}

fn opt_value(key: &str, raw: &str) -> Option<String> {
    let v = raw.trim().trim_matches('"').to_ascii_lowercase();
    match opt_rule(key)? {
        OptRule::Enum(values) => values.contains(&v.as_str()).then_some(v),
        OptRule::Int(lo, hi) => v.parse::<i64>().ok().filter(|n| (lo..=hi).contains(n)).map(|n| n.to_string()),
        OptRule::Num(lo, hi) => v.parse::<f64>().ok().filter(|n| n.is_finite() && *n >= lo && *n <= hi).map(|n| n.to_string()),
    }
}

#[derive(Deserialize, Clone, Debug)]
pub struct MilliShader {
    pub loader: String,
    pub file: String,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct MilliOptionsReport {
    pub written: Vec<String>,
    pub kept: Vec<String>,
    pub rejected: Vec<String>,
    pub shader: bool,
}

fn escape_property(v: &str) -> String {
    let mut out = String::with_capacity(v.len());
    for c in v.chars() {
        // Java reads the file byte by byte: anything outside ASCII («§», Cyrillic) goes as its code.
        if !c.is_ascii() {
            for unit in c.encode_utf16(&mut [0; 2]) {
                out.push_str(&format!("\\u{unit:04X}"));
            }
            continue;
        }
        if matches!(c, '\\' | ':' | '=' | '#' | '!') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// A value of a Java properties file as it was before `escape_property` or Java itself wrote it.
pub(crate) fn unescape_property(v: &str) -> String {
    let mut units: Vec<u16> = Vec::with_capacity(v.len());
    let mut chars = v.chars();
    while let Some(c) = chars.next() {
        let c = if c != '\\' {
            c
        } else {
            match chars.next() {
                Some('u') => {
                    let code: String = chars.by_ref().take(4).collect();
                    units.extend(u16::from_str_radix(&code, 16).ok());
                    continue;
                }
                Some('t') => '\t',
                Some(other) => other,
                None => break,
            }
        };
        units.extend_from_slice(c.encode_utf16(&mut [0; 2]));
    }
    String::from_utf16_lossy(&units)
}

pub(crate) fn set_property(text: &str, key: &str, value: &str) -> String {
    let line = format!("{}={}", key, escape_property(value));
    let mut found = false;
    let mut out: Vec<String> = text
        .lines()
        .map(|l| {
            let k = l.split(['=', ':']).next().unwrap_or("").trim();
            if !found && k == key {
                found = true;
                line.clone()
            } else {
                l.to_string()
            }
        })
        .collect();
    if !found {
        out.push(line);
    }
    out.join("\n") + "\n"
}

/// Graphics of a freshly built pack. A key the player already has in
/// options.txt is kept: Milli suggests defaults, it does not override choices.
pub fn apply_milli_options(
    pdir: &Path,
    options: &std::collections::BTreeMap<String, String>,
    shader: Option<&MilliShader>,
) -> Result<MilliOptionsReport, String> {
    existing_build(pdir)?;
    let _g = locked();
    let mut report = MilliOptionsReport::default();
    let opts_path = pdir.join(OPTIONS);
    let current = match std::fs::read_to_string(&opts_path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(io_fail("Чтение options.txt", &opts_path, &e)),
    };
    let present: std::collections::HashSet<&str> = current.lines().filter_map(|l| l.split_once(':').map(|(k, _)| k)).collect();
    let mut add = String::new();
    for (k, raw) in options {
        let Some(v) = opt_value(k, raw) else {
            report.rejected.push(k.clone());
            continue;
        };
        if present.contains(k.as_str()) {
            report.kept.push(k.clone());
            continue;
        }
        let v = if k == "renderClouds" { format!("\"{}\"", v) } else { v };
        add.push_str(&format!("{}:{}\n", k, v));
        report.written.push(k.clone());
    }
    if !add.is_empty() {
        let mut text = current.clone();
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&add);
        write_bytes_atomic(&opts_path, text.as_bytes())?;
    }
    if let Some(sh) = shader {
        let name = match sh.loader.as_str() {
            "iris" => "iris.properties",
            "oculus" => "oculus.properties",
            other => return Err(format!("Неизвестный загрузчик шейдеров «{}»", other)),
        };
        let pack = safe_child(&pdir.join("shaderpacks"), &sh.file)?;
        if !pack.exists() {
            return Err(format!("Шейдер «{}» не скачался: включи его в настройках видео", sh.file));
        }
        let path = pdir.join("config").join(name);
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let text = set_property(&set_property(&text, "enableShaders", "true"), "shaderPack", &sh.file);
        write_bytes_atomic(&path, text.as_bytes())?;
        report.shader = true;
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// options from the model: (key, value, outcome). Unknown keys and
    /// out-of-range values are refused, never clamped into something else.
    #[test]
    fn milli_options_whitelist() {
        let cases: [(&str, &str, Option<&str>, &str); 9] = [
            ("renderDistance", "12", Some("12"), "plain int"),
            ("renderDistance", "64", None, "beyond the game's slider"),
            ("lang", "RU_RU", Some("ru_ru"), "case from the model"),
            ("renderClouds", "\"fast\"", Some("fast"), "quoted as newer versions write it"),
            ("entityDistanceScaling", "1.25", Some("1.25"), "float"),
            ("entityDistanceScaling", "NaN", None, "not a number"),
            ("resourcePacks", "[\"x\"]", None, "not in the whitelist"),
            ("fullscreen", "true", None, "not in the whitelist"),
            ("maxFps", "1e3", None, "exponent is not an int"),
        ];
        for (k, v, want, why) in cases {
            assert_eq!(opt_value(k, v).as_deref(), want, "{k}={v}: {why}");
        }
    }

    #[test]
    fn milli_options_keep_player_values_and_enable_shader() {
        let pdir = tmp("opts");
        std::fs::create_dir_all(pdir.join("shaderpacks")).unwrap();
        std::fs::write(pdir.join("shaderpacks/Comp=v5.zip"), "z").unwrap();
        std::fs::write(pdir.join(OPTIONS), "renderDistance:8\n").unwrap();
        let mut opts = std::collections::BTreeMap::new();
        opts.insert("renderDistance".to_string(), "16".to_string());
        opts.insert("lang".to_string(), "ru_ru".to_string());
        opts.insert("fullscreen".to_string(), "true".to_string());
        let r = apply_milli_options(&pdir, &opts, Some(&MilliShader { loader: "iris".into(), file: "Comp=v5.zip".into() })).unwrap();
        assert_eq!(
            (r.written, r.kept, r.rejected, r.shader),
            (vec!["lang".to_string()], vec!["renderDistance".to_string()], vec!["fullscreen".to_string()], true)
        );
        assert_eq!(std::fs::read_to_string(pdir.join(OPTIONS)).unwrap(), "renderDistance:8\nlang:ru_ru\n", "the player's render distance must survive");
        let props = std::fs::read_to_string(pdir.join("config/iris.properties")).unwrap();
        assert!(props.contains("enableShaders=true"), "shader must be switched on");
        assert!(props.contains("shaderPack=Comp\\=v5.zip"), "'=' in a shader name must be escaped for java properties");
        let bad = apply_milli_options(&pdir, &Default::default(), Some(&MilliShader { loader: "iris".into(), file: "../x.zip".into() }));
        assert!(bad.is_err(), "a shader name with a path must be refused");
    }

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join("millida-milli-local-test").join(name);
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    /// Path gate: (input, allowed, why the case is pinned). Every "false" here
    /// is a file a prompt-injected model must never be able to touch.
    #[test]
    fn only_options_and_text_configs_are_reachable() {
        let pdir = tmp("gate");
        let cases: [(&str, bool, &str); 14] = [
            ("options.txt", true, "graphics settings live here"),
            ("./options.txt", true, "a leading ./ is the same file"),
            ("config/sodium-options.json", true, "mod config"),
            ("config\\iris.properties", true, "Windows separators from the model"),
            ("config/sub/dir/a.toml", true, "nested mod config"),
            ("mods/sodium.jar", false, "jars are executable code"),
            ("config/evil.jar", false, "a jar dropped into config is still code"),
            ("config/../mods/x.toml", false, "climbing out of config"),
            ("../other/options.txt", false, "climbing out of the build"),
            ("/etc/passwd", false, "absolute path"),
            ("C:/Windows/win.ini", false, "drive path"),
            ("saves/world/level.dat", false, "worlds are not Milli's"),
            ("config/con.txt", false, "Windows reserved name"),
            ("config/", false, "empty file name"),
        ];
        for (input, allowed, why) in cases {
            assert_eq!(milli_file_path(&pdir, input).is_ok(), allowed, "{input}: {why}");
        }
    }

    /// A write against a file that changed since it was read must fail and
    /// leave every file as it was, including the ones earlier in the batch.
    #[test]
    fn stale_expect_rejects_the_whole_batch() {
        let pdir = tmp("stale");
        std::fs::write(pdir.join(OPTIONS), "fov:0.0\n").unwrap();
        let read = milli_files_read(&pdir, &["options.txt".into()]).unwrap();
        let sha = read[0].sha1.clone();
        std::fs::write(pdir.join(OPTIONS), "fov:0.5\n").unwrap();
        let edits = vec![
            LocalFileEdit { path: "config/a.toml".into(), text: Some("x=1".into()), expect: Some(String::new()) },
            LocalFileEdit { path: "options.txt".into(), text: Some("fov:1.0\n".into()), expect: Some(sha) },
        ];
        assert!(milli_files_write(&pdir, &edits).is_err(), "a stale sha1 must refuse the batch");
        assert!(!pdir.join("config/a.toml").exists(), "nothing from a refused batch may land on disk");
        assert_eq!(std::fs::read_to_string(pdir.join(OPTIONS)).unwrap(), "fov:0.5\n", "the player's newer edit must survive");
    }

    #[test]
    fn write_then_delete_round_trip() {
        let pdir = tmp("roundtrip");
        let put = milli_files_write(&pdir, &[LocalFileEdit { path: "config/b.json".into(), text: Some("{}".into()), expect: Some(String::new()) }]).unwrap();
        assert!(put[0].exists && put[0].sha1.len() == 40, "a written file must report its new sha1 for the undo step");
        let gone = milli_files_write(&pdir, &[LocalFileEdit { path: "config/b.json".into(), text: None, expect: Some(put[0].sha1.clone()) }]).unwrap();
        assert!(!gone[0].exists, "text null is the undo of a created file and must delete it");
    }

    #[test]
    fn listing_skips_binaries_and_other_folders() {
        let pdir = tmp("list");
        std::fs::create_dir_all(pdir.join("config/deep")).unwrap();
        std::fs::create_dir_all(pdir.join("mods")).unwrap();
        std::fs::write(pdir.join(OPTIONS), "a:b").unwrap();
        std::fs::write(pdir.join("config/deep/c.toml"), "").unwrap();
        std::fs::write(pdir.join("config/blob.bin"), "").unwrap();
        std::fs::write(pdir.join("mods/m.jar"), "").unwrap();
        let paths: Vec<String> = milli_files_list(&pdir).into_iter().map(|f| f.path).collect();
        assert_eq!(paths, vec!["config/deep/c.toml".to_string(), "options.txt".to_string()], "the list is what Milli may edit, nothing else");
    }

    #[test]
    fn note_names_cannot_escape() {
        let pdir = tmp("notes");
        for bad in ["", "../x", "a/b", "Diary", "a.b", &"x".repeat(33)] {
            assert!(note_path(&pdir, bad).is_err(), "note name {bad:?} must be refused");
        }
        milli_note_write(&pdir, "diary", "{\"v\":1}").unwrap();
        assert_eq!(milli_note_read(&pdir, "diary").unwrap().as_deref(), Some("{\"v\":1}"));
        assert_eq!(milli_note_read(&pdir, "missing").unwrap(), None, "a missing note is empty, not an error");
    }

    /// Snapshot, break the build, restore: mods, configs and options.txt come
    /// back, and the returned "before" snapshot holds the broken state so the
    /// rollback itself can be undone.
    #[test]
    fn restore_brings_the_build_back_and_is_undoable() {
        let pdir = tmp("restore");
        std::fs::create_dir_all(pdir.join("mods")).unwrap();
        std::fs::create_dir_all(pdir.join("config")).unwrap();
        std::fs::write(pdir.join("mods/good.jar"), "good").unwrap();
        std::fs::write(pdir.join("config/c.toml"), "v=1").unwrap();
        std::fs::write(pdir.join(OPTIONS), "fov:0.0").unwrap();
        let snap = milli_snapshot(&pdir, "До", false).unwrap();
        assert_eq!((snap.mods, snap.files), (1, 3), "snapshot must count what it captured");

        std::fs::remove_file(pdir.join("mods/good.jar")).unwrap();
        std::fs::write(pdir.join("mods/bad.jar"), "bad").unwrap();
        std::fs::write(pdir.join("config/c.toml"), "v=2").unwrap();
        std::fs::write(pdir.join(OPTIONS), "fov:1.0").unwrap();

        let before = milli_snapshot_restore(&pdir, &snap.id).unwrap();
        assert!(pdir.join("mods/good.jar").exists() && !pdir.join("mods/bad.jar").exists(), "mods must match the snapshot exactly");
        assert_eq!(std::fs::read_to_string(pdir.join("config/c.toml")).unwrap(), "v=1");
        assert_eq!(std::fs::read_to_string(pdir.join(OPTIONS)).unwrap(), "fov:0.0");
        assert!(before.auto, "the pre-restore capture is automatic");

        milli_snapshot_restore(&pdir, &before.id).unwrap();
        assert!(pdir.join("mods/bad.jar").exists(), "restoring the 'before' snapshot must undo the rollback");
        assert!(!milli_dir(&pdir).join("restore").exists(), "staging must be cleaned up");
    }

    /// The updated Sodium broke the build: the old jar and its record come back although the update
    /// deleted them, settings stay as the player has them, and the undo returns the update.
    #[test]
    fn the_mods_that_worked_come_back_and_nothing_else_moves() {
        let pdir = tmp("good");
        assert!(good_mods_dir(&pdir).is_none(), "no good launch yet");
        assert!(restore_good_mods(&pdir).is_err());
        std::fs::create_dir_all(pdir.join("mods")).unwrap();
        std::fs::create_dir_all(pdir.join("config")).unwrap();
        std::fs::write(pdir.join("mods/sodium-1.jar"), "1").unwrap();
        std::fs::write(pdir.join("config/c.toml"), "v=1").unwrap();
        std::fs::write(pdir.join(CONTENT_MANIFEST), serde_json::to_vec(&[manifest_entry("mod", "sodium-1.jar", "v1")]).unwrap()).unwrap();
        keep_good_mods(&pdir).unwrap();
        keep_good_mods(&pdir).unwrap();
        assert!(milli_snapshots(&pdir).is_empty(), "the kept copy is not one of the player's snapshots");

        std::fs::remove_file(pdir.join("mods/sodium-1.jar")).unwrap();
        std::fs::write(pdir.join("mods/sodium-2.jar"), "2").unwrap();
        std::fs::write(pdir.join("config/c.toml"), "v=2").unwrap();
        std::fs::write(pdir.join(OPTIONS), "fov:1.0").unwrap();
        std::fs::write(pdir.join(CONTENT_MANIFEST), serde_json::to_vec(&[manifest_entry("mod", "sodium-2.jar", "v2")]).unwrap()).unwrap();

        let before = restore_good_mods(&pdir).unwrap();
        assert_eq!(std::fs::read_to_string(pdir.join("mods/sodium-1.jar")).unwrap(), "1");
        assert!(!pdir.join("mods/sodium-2.jar").exists());
        assert_eq!(manifest_files(&pdir), [("mod".to_string(), "sodium-1.jar".to_string(), "v1".to_string())]);
        assert_eq!(std::fs::read_to_string(pdir.join("config/c.toml")).unwrap(), "v=2", "settings are not a mod");
        assert_eq!(std::fs::read_to_string(pdir.join(OPTIONS)).unwrap(), "fov:1.0");

        milli_snapshot_restore(&pdir, &before.id).unwrap();
        assert!(pdir.join("mods/sodium-2.jar").exists() && !pdir.join("mods/sodium-1.jar").exists());
        assert_eq!(std::fs::read_to_string(pdir.join(OPTIONS)).unwrap(), "fov:1.0", "the undo is about the mods alone");
        assert!(good_mods_dir(&pdir).unwrap().join("sodium-1.jar").exists(), "the good copy outlives both");
    }

    /// (folder, why it stays out). Pinned because each is hundreds of megabytes
    /// of Chromium that the mod downloads itself and a snapshot copies in full.
    #[test]
    fn snapshots_leave_the_browser_engine_out_and_restores_keep_it() {
        let cases: [(&str, &str); 2] = [
            ("config/mcef-modern", "MCEF Modern unpacks Chromium next to its config"),
            ("mods/mcef-libraries", "CinemaMod MCEF unpacks Chromium inside mods"),
        ];
        assert_eq!(SNAPSHOT_SKIP.to_vec(), cases.map(|(rel, _)| rel).to_vec(), "every skipped folder needs a pinned reason");
        let pdir = tmp("browser-engine");
        std::fs::create_dir_all(pdir.join("config/mcef-modern/jcef")).unwrap();
        std::fs::create_dir_all(pdir.join("mods/mcef-libraries/windows_amd64")).unwrap();
        std::fs::write(pdir.join("config/mcef-modern/jcef/libcef.dll"), "chromium").unwrap();
        std::fs::write(pdir.join("mods/mcef-libraries/windows_amd64/libcef.dll"), "chromium").unwrap();
        std::fs::write(pdir.join("config/mcef-modern.json"), "{}").unwrap();
        std::fs::write(pdir.join("mods/good.jar"), "good").unwrap();
        let snap = milli_snapshot(&pdir, "Без браузера", false).unwrap();
        let kept = snaps_dir(&pdir).join(&snap.id);
        for (rel, why) in cases {
            assert!(!kept.join(rel).exists(), "{rel} must stay out of the snapshot: {why}");
        }
        assert!(kept.join("config/mcef-modern.json").exists(), "only the engine folder is skipped, not configs that share its name");
        assert_eq!((snap.mods, snap.files), (1, 2), "the engine is not counted as captured");

        std::fs::write(pdir.join("mods/bad.jar"), "bad").unwrap();
        milli_snapshot_restore(&pdir, &snap.id).unwrap();
        assert!(!pdir.join("mods/bad.jar").exists(), "the restore still replaces mods");
        for (rel, why) in cases {
            assert!(pdir.join(rel).join(if rel.starts_with("config") { "jcef/libcef.dll" } else { "windows_amd64/libcef.dll" }).exists(),
                "a restore must not delete {rel}, or the browser downloads again: {why}");
        }
    }

    /// Resource and shader packs ride along with the mods. The shader settings
    /// file is rewritten in place by Iris, so it must be a copy: a link would
    /// let the live edit leak into the snapshot.
    #[test]
    fn packs_are_captured_and_restored() {
        let pdir = tmp("packs");
        std::fs::create_dir_all(pdir.join("resourcepacks")).unwrap();
        std::fs::create_dir_all(pdir.join("shaderpacks")).unwrap();
        std::fs::write(pdir.join("resourcepacks/Faithful.zip"), "rp").unwrap();
        std::fs::write(pdir.join("shaderpacks/BSL.zip"), "sh").unwrap();
        std::fs::write(pdir.join("shaderpacks/BSL.zip.txt"), "shadow=on").unwrap();
        let snap = milli_snapshot(&pdir, "С паками", false).unwrap();
        assert_eq!(snap.dirs, vec!["mods", "config", "resourcepacks", "shaderpacks"], "a new snapshot must record every folder it owns");

        std::fs::write(pdir.join("shaderpacks/BSL.zip.txt"), "shadow=off").unwrap();
        let kept = snaps_dir(&pdir).join(&snap.id).join("shaderpacks/BSL.zip.txt");
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), "shadow=on", "shader settings must be copied, not linked");

        std::fs::remove_file(pdir.join("resourcepacks/Faithful.zip")).unwrap();
        std::fs::write(pdir.join("resourcepacks/Other.zip"), "x").unwrap();
        milli_snapshot_restore(&pdir, &snap.id).unwrap();
        assert!(pdir.join("resourcepacks/Faithful.zip").exists() && !pdir.join("resourcepacks/Other.zip").exists(), "resource packs must match the snapshot");
        assert_eq!(std::fs::read_to_string(pdir.join("shaderpacks/BSL.zip.txt")).unwrap(), "shadow=on");
    }

    /// (meta.json as written, folders a restore may replace, why). A snapshot
    /// from before `dirs` existed captured only mods and config; restoring it
    /// must leave the player's packs alone instead of swapping in empty folders.
    #[test]
    fn a_legacy_snapshot_never_touches_folders_it_did_not_capture() {
        let pdir = tmp("legacy");
        std::fs::create_dir_all(pdir.join("mods")).unwrap();
        std::fs::create_dir_all(pdir.join("resourcepacks")).unwrap();
        std::fs::create_dir_all(pdir.join("shaderpacks")).unwrap();
        std::fs::write(pdir.join("mods/new.jar"), "new").unwrap();
        std::fs::write(pdir.join("resourcepacks/Mine.zip"), "rp").unwrap();
        std::fs::write(pdir.join("shaderpacks/Mine.zip"), "sh").unwrap();
        let old = snaps_dir(&pdir).join("sold1");
        std::fs::create_dir_all(old.join("mods")).unwrap();
        std::fs::write(old.join("mods/old.jar"), "old").unwrap();
        std::fs::write(
            old.join("meta.json"),
            r#"{"id":"sold1","label":"Старый","at":1,"bytes":3,"disk":3,"files":1,"mods":1,"auto":false}"#,
        )
        .unwrap();

        let listed = milli_snapshots(&pdir);
        assert_eq!(listed.len(), 1, "an old meta.json must still parse");
        assert_eq!(listed[0].dirs, vec!["mods", "config"], "a missing dirs field means mods and config only");

        milli_snapshot_restore(&pdir, "sold1").unwrap();
        assert!(pdir.join("mods/old.jar").exists() && !pdir.join("mods/new.jar").exists(), "mods still come back from an old snapshot");
        assert!(pdir.join("resourcepacks/Mine.zip").exists(), "an old snapshot must not wipe resource packs it never saw");
        assert!(pdir.join("shaderpacks/Mine.zip").exists(), "an old snapshot must not wipe shader packs it never saw");
    }

    /// Unknown names in `dirs` come from a file on disk and must never turn
    /// into a folder the restore replaces.
    #[test]
    fn restore_ignores_folders_the_core_does_not_own() {
        let pdir = tmp("foreign");
        std::fs::create_dir_all(pdir.join("saves/World")).unwrap();
        std::fs::write(pdir.join("saves/World/level.dat"), "w").unwrap();
        let snap = snaps_dir(&pdir).join("sforeign");
        std::fs::create_dir_all(&snap).unwrap();
        std::fs::write(
            snap.join("meta.json"),
            r#"{"id":"sforeign","label":"x","at":1,"bytes":0,"disk":0,"files":0,"mods":0,"auto":false,"dirs":["saves","../x"]}"#,
        )
        .unwrap();
        milli_snapshot_restore(&pdir, "sforeign").unwrap();
        assert!(pdir.join("saves/World/level.dat").exists(), "worlds are never part of a snapshot restore");
    }

    /// Restoring the oldest automatic snapshot when the auto quota is full:
    /// the "before" capture must not prune the snapshot being restored.
    #[test]
    fn restoring_the_oldest_auto_snapshot_survives_the_quota() {
        let pdir = tmp("quota");
        std::fs::create_dir_all(pdir.join("mods")).unwrap();
        std::fs::write(pdir.join("mods/first.jar"), "1").unwrap();
        let oldest = milli_snapshot(&pdir, "Первый", true).unwrap();
        std::fs::write(pdir.join("mods/later.jar"), "2").unwrap();
        for _ in 1..KEEP_AUTO_SNAPSHOTS {
            milli_snapshot(&pdir, "Ещё", true).unwrap();
        }
        assert!(milli_snapshots(&pdir).iter().any(|s| s.id == oldest.id), "the quota holds exactly ten automatic snapshots");
        milli_snapshot_restore(&pdir, &oldest.id).expect("the oldest auto snapshot must still restore");
        assert!(!pdir.join("mods/later.jar").exists(), "the build must be back at the oldest state");
        assert_eq!(milli_snapshots(&pdir).iter().filter(|s| s.auto).count(), KEEP_AUTO_SNAPSHOTS, "the quota is enforced after the restore");
    }

    fn manifest_entry(kind: &str, file: &str, version: &str) -> serde_json::Value {
        serde_json::json!({ "kind": kind, "file_name": file, "project_id": "p-".to_string() + file, "version_id": version })
    }

    fn manifest_files(pdir: &Path) -> Vec<(String, String, String)> {
        let raw = std::fs::read(pdir.join(CONTENT_MANIFEST)).unwrap();
        let list: Vec<serde_json::Value> = serde_json::from_slice(&raw).unwrap();
        let mut out: Vec<(String, String, String)> = list
            .iter()
            .map(|e| (e["kind"].as_str().unwrap().to_string(), e["file_name"].as_str().unwrap().to_string(), e["version_id"].as_str().unwrap().to_string()))
            .collect();
        out.sort();
        out
    }

    /// After «Обновить всё» and a rollback the catalogue must know the old jar
    /// again, while datapacks and worlds added since keep their entries:
    /// (kind, file, version) left in the manifest.
    #[test]
    fn restore_swaps_manifest_entries_of_the_restored_kinds_only() {
        let pdir = tmp("manifest");
        std::fs::create_dir_all(pdir.join("mods")).unwrap();
        std::fs::write(pdir.join("mods/sodium-1.jar"), "1").unwrap();
        let before = [manifest_entry("mod", "sodium-1.jar", "v1"), manifest_entry("datapack", "dp.zip", "d1")];
        std::fs::write(pdir.join(CONTENT_MANIFEST), serde_json::to_vec(&before).unwrap()).unwrap();
        let snap = milli_snapshot(&pdir, "До обновления", true).unwrap();

        std::fs::remove_file(pdir.join("mods/sodium-1.jar")).unwrap();
        std::fs::write(pdir.join("mods/sodium-2.jar"), "2").unwrap();
        let after = [
            manifest_entry("mod", "sodium-2.jar", "v2"),
            manifest_entry("datapack", "dp.zip", "d1"),
            manifest_entry("datapack", "added.zip", "d2"),
            manifest_entry("world", "World", "w1"),
            manifest_entry("resourcepack", "rp.zip", "r1"),
        ];
        std::fs::write(pdir.join(CONTENT_MANIFEST), serde_json::to_vec(&after).unwrap()).unwrap();

        milli_snapshot_restore(&pdir, &snap.id).unwrap();
        let want: Vec<(String, String, String)> = [
            ("datapack", "added.zip", "d2", "a datapack added after the snapshot is not the snapshot's to drop"),
            ("datapack", "dp.zip", "d1", "datapack entries stay as the build has them"),
            ("mod", "sodium-1.jar", "v1", "the mod entry comes back with the old jar"),
            ("world", "World", "w1", "world entries stay as the build has them"),
        ]
        .iter()
        .map(|(k, f, v, _)| (k.to_string(), f.to_string(), v.to_string()))
        .collect();
        assert_eq!(
            manifest_files(&pdir),
            want,
            "restored kinds (mods, resource packs) must match the snapshot: sodium-2 and rp.zip are gone, the rest is untouched"
        );
    }

    /// A snapshot written before the manifest was captured must leave the
    /// manifest byte for byte as it was.
    #[test]
    fn a_snapshot_without_a_manifest_leaves_it_alone() {
        let pdir = tmp("manifest-legacy");
        std::fs::create_dir_all(pdir.join("mods")).unwrap();
        let live = serde_json::to_vec(&[manifest_entry("mod", "new.jar", "v2"), manifest_entry("datapack", "dp.zip", "d1")]).unwrap();
        std::fs::write(pdir.join(CONTENT_MANIFEST), &live).unwrap();
        let old = snaps_dir(&pdir).join("soldm");
        std::fs::create_dir_all(old.join("mods")).unwrap();
        std::fs::write(old.join("mods/old.jar"), "old").unwrap();
        std::fs::write(
            old.join("meta.json"),
            r#"{"id":"soldm","label":"Старый","at":1,"bytes":3,"disk":3,"files":1,"mods":1,"auto":false}"#,
        )
        .unwrap();
        milli_snapshot_restore(&pdir, "soldm").unwrap();
        assert!(pdir.join("mods/old.jar").exists(), "the folders still come back");
        assert_eq!(std::fs::read(pdir.join(CONTENT_MANIFEST)).unwrap(), live, "no manifest in the snapshot means the manifest is not touched");
    }

    #[test]
    fn snapshot_ids_are_validated() {
        let pdir = tmp("ids");
        for bad in ["", "s", "../s1", "S1", "s1/..", "x123"] {
            assert!(snap_dir(&pdir, bad).is_err(), "snapshot id {bad:?} must be refused");
        }
    }

    #[test]
    fn world_backups_parse_world_and_time() {
        let pdir = tmp("wb");
        std::fs::create_dir_all(pdir.join("backups")).unwrap();
        std::fs::write(pdir.join("backups/My-World-1700000000.zip"), "z").unwrap();
        std::fs::write(pdir.join("backups/junk.zip"), "z").unwrap();
        let list = milli_world_backups(&pdir);
        assert_eq!(list.len(), 1, "names without a timestamp are not backups");
        assert_eq!((list[0].world.as_str(), list[0].at), ("My-World", 1_700_000_000), "a dash inside the world name must stay in the name");
    }
}
