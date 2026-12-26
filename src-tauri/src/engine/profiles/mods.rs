// List of mods in a modpack (reading metadata from jars), turning on and off, deleting. Works only in the mods/ folder of this modpack.
use crate::engine::*;

#[derive(Clone, serde::Serialize)]
pub struct ModFile {
    pub name: String,
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub project_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub version_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub icon_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub mc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub loader: Option<String>,
    /// Every loader the file answers for: a multi-loader release carries several,
    /// and showing only the first one labels it as foreign to the build it runs on.
    #[serde(skip_serializing_if = "Vec::is_empty")] pub loaders: Vec<String>,
    pub size: u64,
    pub scanned: bool,
    /// Когда файл появился в сборке (секунды Unix, время изменения файла): сортировка
    /// «Сначала новые» и метка «Новый» на странице сборки.
    #[serde(skip_serializing_if = "Option::is_none")] pub added: Option<u64>,
    /// The player pinned this version: «Обновить всё» and auto-updates pass it by.
    #[serde(skip_serializing_if = "std::ops::Not::not")] pub locked: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")] pub tags: Vec<String>,
    /// "pack" when the pack shipped the file, "manual" when the player added it.
    #[serde(skip_serializing_if = "Option::is_none")] pub origin: Option<String>,
    /// What waits for the running game to close: "on", "off" or "delete".
    #[serde(skip_serializing_if = "Option::is_none")] pub pending: Option<String>,
}

fn author_name(entry: &ContentEntry) -> Option<String> {
    entry.project_id.starts_with("cf:").then(|| entry.author.clone())
}

pub fn list_content(profile: &str, kind: &str) -> Vec<ModFile> {
    apply_pending_content(profile);
    let dir = profile_dir(profile).join(content_dir(kind));
    let manifest = load_content_manifest(profile);
    let local = local_meta_map(profile, kind);
    let runs = build_runs(&ctx_of(profile, kind));
    let mut out = vec![];
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            if !e.path().is_file() { continue }
            let raw = e.file_name().to_string_lossy().to_string();
            let (name, enabled) = match raw.strip_suffix(".disabled") {
                Some(base) => (base.to_string(), false),
                None => (raw.clone(), true),
            };
            if !(name.ends_with(".jar") || name.ends_with(".zip") || name.ends_with(".litemod")) { continue }
            let meta = manifest.iter().find(|m| m.kind == kind && m.file_name == name);
            let emb = local.get(&name);
            // catalog metadata wins over what the jar declares
            let pick = |from_manifest: Option<String>, from_file: Option<String>| {
                from_manifest
                    .filter(|x: &String| !x.is_empty())
                    .or_else(|| from_file.filter(|x: &String| !x.is_empty()))
            };
            out.push(ModFile {
                name: name.clone(),
                enabled,
                project_id: pick(meta.map(|m| m.project_id.clone()), None),
                version_number: pick(meta.map(|m| m.version_number.clone()), emb.map(|m| m.version.clone())),
                title: pick(meta.map(|m| m.title.clone()), emb.map(|m| m.title.clone())),
                icon_url: pick(meta.map(|m| m.icon_url.clone()), emb.map(|m| m.icon.clone())),
                author: pick(meta.and_then(author_name), emb.map(|m| m.authors.clone())),
                description: pick(meta.map(|m| m.description.clone()), emb.map(|m| m.description.clone())),
                mc: emb.map(|m| declared_game(m, &runs).to_string()).filter(|x| !x.is_empty()),
                loader: emb.map(|m| m.loader.clone()).filter(|x| !x.is_empty()),
                loaders: emb.map(|m| m.loaders.clone()).unwrap_or_default(),
                size: e.metadata().map(|m| m.len()).unwrap_or(0),
                scanned: emb.is_some(),
                added: e
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs()),
                locked: false,
                tags: vec![],
                origin: None,
                pending: None,
            });
        }
    }
    out.sort_by_key(|a| a.title.clone().unwrap_or_else(|| a.name.clone()).to_lowercase());
    annotate_content(profile, kind, &mut out);
    out
}
pub fn list_mods(profile: &str) -> Vec<ModFile> { list_content(profile, "mod") }

/// A running JVM keeps every loaded jar open, and Windows refuses to rename or
/// delete an open file. Refusing up front says what to do; the raw OS text did
/// not — and it arrived as an unhandled rejection, so nothing said it at all.
pub(crate) fn assert_not_running(profile: &str, then: &str) -> Result<(), String> {
    if running_games().iter().any(|p| p == profile) {
        return Err(format!("Сборка сейчас запущена — закрой игру и {}", then));
    }
    Ok(())
}

/// One wording for every file conflict here. While there were two, one path
/// explained the cause and the other handed the player Windows' own sentence.
fn file_busy(e: std::io::Error) -> String {
    format!("Файл занят другой программой — закрой игру и папку сборки, затем повтори: {}", e)
}

pub fn toggle_content(profile: &str, kind: &str, name: &str, enable: bool) -> Result<(), String> {
    // name arrives over IPC: reject anything but a plain file name
    let file = safe_file_name(name)?;
    // A running JVM holds its jars open, so the switch waits for the game to close.
    if running_games().iter().any(|p| p == profile) {
        return queue_toggle(profile, kind, &file, enable);
    }
    let dir = profile_dir(profile).join(content_dir(kind));
    let on = safe_child(&dir, &file)?;
    let off = safe_child(&dir, &format!("{}.disabled", file))?;
    if enable && kind == "mod" {
        forget_kept_off(profile, if off.exists() { &off } else { &on }, &file);
    }
    let (from, to) = if enable { (off, on) } else { (on, off) };
    if from.exists() { std::fs::rename(&from, &to).map_err(file_busy)?; }
    if kind == "mod" && is_injected_skin_mod(&file) {
        set_skin_mod(profile, enable)?;
    }
    Ok(())
}
/// Loader ids a mod file answers for: its own id and what it provides.
fn mod_ids_of(path: &std::path::Path, file: &str) -> Vec<String> {
    let m = read_file_meta(path, "mod", file);
    std::iter::once(m.mod_id).chain(m.provides).filter(|id| !id.is_empty()).collect()
}

/// Switching a mod on ends «switched off on purpose»: launch repair may look after it again.
fn forget_kept_off(profile: &str, path: &std::path::Path, file: &str) {
    if kept_off_mod_ids(profile).is_empty() || !path.exists() {
        return;
    }
    let _ = set_kept_off_mod_ids(profile, &mod_ids_of(path, file), false);
}

/// The player switched these mods off although other enabled mods need them
/// («Выключить только этот»): launch must not install a copy back.
pub fn keep_mods_off(profile: &str, names: &[String]) -> Result<(), String> {
    let dir = profile_dir(profile).join(content_dir("mod"));
    let mut ids: Vec<String> = vec![];
    for name in names {
        let file = safe_file_name(name)?;
        let on = safe_child(&dir, &file)?;
        let off = safe_child(&dir, &format!("{}.disabled", file))?;
        let path = if off.exists() { off } else { on };
        if path.exists() {
            ids.extend(mod_ids_of(&path, &file));
        }
    }
    set_kept_off_mod_ids(profile, &ids, true)
}

/// The launch refused a build because «A» needs a removed mod: switches off the enabled mods the
/// error named, by title, file name or mod id. Returns how many it switched off.
pub fn disable_mods_named(profile: &str, names: &[String]) -> Result<u32, String> {
    let dir = profile_dir(profile).join(content_dir("mod"));
    let files: Vec<String> = std::fs::read_dir(&dir)
        .map(|rd| rd.flatten().map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| !n.to_ascii_lowercase().ends_with(".disabled")).collect())
        .unwrap_or_default();
    let mut off = 0;
    for file in files {
        let m = read_file_meta(&dir.join(&file), "mod", &file);
        let hit = names.iter().any(|n| {
            n.eq_ignore_ascii_case(&file) || (!m.title.is_empty() && n.eq_ignore_ascii_case(&m.title)) || (!m.mod_id.is_empty() && n.eq_ignore_ascii_case(&m.mod_id))
        });
        if hit {
            toggle_mod(profile, &file, false)?;
            off += 1;
        }
    }
    Ok(off)
}

pub fn toggle_mod(profile: &str, name: &str, enable: bool) -> Result<(), String> { toggle_content(profile, "mod", name, enable) }

pub fn delete_content(profile: &str, kind: &str, name: &str) -> Result<(), String> {
    let file = safe_file_name(name)?;
    if running_games().iter().any(|p| p == profile) {
        return queue_delete(profile, kind, &file);
    }
    let dir = profile_dir(profile).join(content_dir(kind));
    for cand in [safe_child(&dir, &file)?, safe_child(&dir, &format!("{}.disabled", file))?] {
        if cand.exists() {
            // The player deleted a mod: delete the file itself or its .disabled version, the path goes through safe_child inside mods/.
            std::fs::remove_file(&cand).map_err(file_busy)?;
        }
    }
    manifest_remove(profile, kind, &file);
    if kind == "mod" && is_injected_skin_mod(&file) {
        note_skin_mod_removed(profile);
    } else if kind == "mod" && is_custom_skin_loader_jar(&file) {
        note_csl_removed(profile);
    }
    Ok(())
}

/// Deletion from the UI carries the player's intent. Internal cleanup uses
/// delete_content directly and must not suppress future dependency repair.
pub fn delete_content_user(profile: &str, kind: &str, name: &str) -> Result<(), String> {
    let file = safe_file_name(name)?;
    let ids = if kind == "mod" {
        scan_local_meta(profile, kind, false).into_iter()
            .find(|m| m.file_name == file)
            .map(|m| std::iter::once(m.mod_id).chain(m.provides).filter(|id| !id.is_empty()).collect::<Vec<_>>())
            .unwrap_or_default()
    } else { Vec::new() };
    delete_content(profile, kind, &file)?;
    if kind == "mod" {
        remember_removed_mod_ids(profile, &ids)?;
        // A catalogue update replaces the author's complete mods folder. A
        // previous opt-in to automatic updates must not undo this deletion.
        if pack_auto_update(profile).on {
            set_pack_auto_update(profile, false)?;
        }
    }
    Ok(())
}
pub fn delete_mod(profile: &str, name: &str) -> Result<(), String> { delete_content(profile, "mod", name) }

/// Files first, list second: a build that vanished from the list while its
/// folder survived came back — worlds, mods and playtime included — as soon as
/// the name was reused.
pub fn delete_profile(name: &str) -> Result<Vec<Profile>, String> {
    assert_not_running(name, "удали ещё раз")?;
    let dir = profile_dir(name);
    if dir.exists() {
        // The player deleted the whole modpack: delete its folder (it is not running, checked above).
        std::fs::remove_dir_all(&dir).map_err(|e| format!(
            "Не удалось удалить файлы сборки: {}. Закрой игру и папку сборки в проводнике, затем повтори", e
        ))?;
    }
    let mut all = load_profiles();
    all.retain(|p| p.name != name);
    save_profiles(&all)?;
    forget_profile_side_data(name);
    Ok(all)
}

/// Playtime and groups live outside the profile folder and are keyed by name, so
/// a rebuilt profile with the same name inherited them.
fn forget_profile_side_data(name: &str) {
    forget_pack_launch(name);
    set_profile_group(name, "");
    forget_playtime(name);
    forget_build_shortcuts(name);
}

pub fn open_profile_folder(name: &str) -> Result<(), FolderOpenError> {
    open_folder(&profile_dir(name))
}

#[cfg(test)]
mod author_tests {
    use super::*;

    #[test]
    fn a_modrinth_user_id_is_not_shown_as_the_author() {
        let entry = |project: &str, author: &str| ContentEntry { project_id: project.into(), author: author.into(), ..Default::default() };
        let cases = [
            (entry("AANobbMI", "TEZXhE2U"), None, "Modrinth versions carry the uploader's id, the jar names the author"),
            (entry("cf:238222", "mezz"), Some("mezz".to_string()), "CurseForge gives a name"),
        ];
        for (entry, want, why) in cases {
            assert_eq!(author_name(&entry), want, "{why}");
        }
    }
}
