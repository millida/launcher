// A resource pack made for 1.21.9+ (pack.mcmeta with min_format/max_format and no pack_format) is
// skipped by an older game with an error in the log: «JsonParseException: No key pack_format». In the
// Avaloria pack (1.21.1 NeoForge) that line stood as the cause of other crashes; by itself it never
// ended a game (logs and 14 days of crashes, checked 25.12.2026). Before each launch such packs are
// switched off in options.txt, once: the game does not read them anyway, and the player is told why.
use std::io::Read;
use std::path::Path;

use serde_json::Value;

use super::fpsboost::{read_options, version_key, write_options};

/// The keys of options.txt that list resource packs by their entry («file/FreshLX.zip»).
const PACK_LISTS: [&str; 2] = ["resourcePacks", "incompatibleResourcePacks"];
/// pack.mcmeta is a few lines; a bigger one is not read.
const MCMETA_MAX: u64 = 64 * 1024;

/// pack_format stopped being required in 1.21.9 (min_format/max_format took over); before it a pack
/// without it does not load. Snapshots and unknown versions are left alone.
fn needs_pack_format(game_version: &str) -> bool {
    match version_key(game_version) {
        Some((1, minor, patch)) => minor < 21 || (minor == 21 && patch < 9),
        _ => false,
    }
}

/// The «pack» section is there and has no pack_format: the pack is for newer versions. A file that is
/// not JSON or has no «pack» at all is not judged here.
fn lacks_pack_format(mcmeta: &str) -> bool {
    let Ok(v) = serde_json::from_str::<Value>(mcmeta.trim_start_matches('\u{feff}')) else {
        return false;
    };
    v.get("pack").is_some_and(|p| p.is_object() && p.get("pack_format").is_none())
}

/// The folder or archive name of a pack entry the player added; built-in and mod packs have none.
fn pack_file(entry: &str) -> Option<&str> {
    let name = entry.strip_prefix("file/")?;
    let safe = !name.is_empty() && !name.contains("..") && !name.starts_with(['/', '\\']) && !name.contains(':');
    safe.then_some(name)
}

/// pack.mcmeta of a pack in resourcepacks/: a folder or a zip archive.
pub(super) fn read_mcmeta(dir: &Path, name: &str) -> Option<String> {
    let path = dir.join(name);
    let mut text = String::new();
    if path.is_dir() {
        std::fs::File::open(path.join("pack.mcmeta")).ok()?.take(MCMETA_MAX).read_to_string(&mut text).ok()?;
    } else {
        let mut zip = zip::ZipArchive::new(std::fs::File::open(&path).ok()?).ok()?;
        let entry = zip.by_name("pack.mcmeta").ok()?;
        entry.take(MCMETA_MAX).read_to_string(&mut text).ok()?;
    }
    Some(text)
}

/// The name a player knows the pack by: the file without its extension.
fn shown_name(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".zip") {
        name[..name.len() - 4].to_string()
    } else {
        name.to_string()
    }
}

/// Entries of `rows` to switch off, by the pack.mcmeta `mcmeta_of` reads for a file name.
fn unreadable(rows: &[(String, String)], mcmeta_of: &dyn Fn(&str) -> Option<String>) -> Vec<String> {
    let Some((_, list)) = rows.iter().find(|(k, _)| k == "resourcePacks") else {
        return vec![];
    };
    let Ok(entries) = serde_json::from_str::<Vec<String>>(list) else {
        return vec![];
    };
    entries
        .into_iter()
        .filter(|e| pack_file(e.as_str()).and_then(mcmeta_of).is_some_and(|m| lacks_pack_format(&m)))
        .collect()
}

/// `rows` without `off` in either pack list; a list that cannot be read stays as it is.
fn without(rows: &mut [(String, String)], off: &[String]) {
    for (key, value) in rows.iter_mut() {
        if !PACK_LISTS.contains(&key.as_str()) {
            continue;
        }
        if let Ok(entries) = serde_json::from_str::<Vec<String>>(value) {
            let kept: Vec<String> = entries.into_iter().filter(|e| !off.contains(e)).collect();
            if let Ok(text) = serde_json::to_string(&kept) {
                *value = text;
            }
        }
    }
}

/// Switches off the enabled resource packs this game version cannot read and returns their names.
pub(crate) fn switch_off_unreadable(profile: &str, game_dir: &Path, game_version: &str) -> Vec<String> {
    if !needs_pack_format(game_version) {
        return vec![];
    }
    let Ok(mut opts) = read_options(profile) else {
        return vec![];
    };
    let dir = game_dir.join("resourcepacks");
    let off = unreadable(&opts.rows, &|name: &str| read_mcmeta(&dir, name));
    if off.is_empty() {
        return vec![];
    }
    without(&mut opts.rows, &off);
    if write_options(profile, &opts).is_err() {
        return vec![];
    }
    off.iter().filter_map(|e| pack_file(e.as_str())).map(shown_name).collect()
}

/// The one-time notice of the launch: «Ресурспак «FreshLX» не подходит к этой версии игры — выключили его».
pub(crate) fn switched_off_notice(names: &[String]) -> String {
    if names.len() == 1 {
        format!("Ресурспак «{}» не подходит к этой версии игры — выключили его", names[0])
    } else {
        format!("Ресурспаки «{}» не подходят к этой версии игры — выключили их", names.join("», «"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRESHLX: &str = r#"{"pack":{"description":"§a■ 1.9.2 : All Extensions§8\n■ By FreshLX","min_format":34,"max_format":75}}"#;
    const OLD: &str = r#"{"pack":{"pack_format":34,"description":"Faithful"}}"#;

    #[test]
    fn only_versions_before_1_21_9_need_pack_format() {
        for (v, want) in [("1.21.1", true), ("1.20.1", true), ("1.7.10", true), ("1.21.8", true), ("1.21.9", false), ("1.21.11", false), ("26.3", false), ("25w31a", false)] {
            assert_eq!(needs_pack_format(v), want, "{v}");
        }
    }

    #[test]
    fn a_pack_section_without_pack_format_is_for_newer_versions() {
        assert!(lacks_pack_format(FRESHLX));
        assert!(lacks_pack_format(&format!("\u{feff}{FRESHLX}")), "a BOM does not hide it");
        assert!(!lacks_pack_format(OLD));
        assert!(!lacks_pack_format("{\"filter\":{}}"), "no pack section: not ours to judge");
        assert!(!lacks_pack_format("not json"), "a broken file is not judged");
    }

    #[test]
    fn only_the_unreadable_pack_leaves_both_lists() {
        let mut rows = vec![
            ("lang".to_string(), "ru_ru".to_string()),
            ("resourcePacks".to_string(), r#"["vanilla","file/FreshLX 1.9.2.zip","file/Faithful","fabric"]"#.to_string()),
            ("incompatibleResourcePacks".to_string(), r#"["file/FreshLX 1.9.2.zip"]"#.to_string()),
        ];
        let mcmeta = |name: &str| match name {
            "FreshLX 1.9.2.zip" => Some(FRESHLX.to_string()),
            "Faithful" => Some(OLD.to_string()),
            _ => None,
        };
        let off = unreadable(&rows, &mcmeta);
        assert_eq!(off, vec!["file/FreshLX 1.9.2.zip".to_string()]);
        without(&mut rows, &off);
        assert_eq!(rows[1].1, r#"["vanilla","file/Faithful","fabric"]"#);
        assert_eq!(rows[2].1, "[]");
        assert_eq!(rows[0].1, "ru_ru", "other keys stay as they are");
        assert_eq!(shown_name("FreshLX 1.9.2.zip"), "FreshLX 1.9.2");
    }

    #[test]
    fn an_entry_never_reaches_outside_resourcepacks() {
        for entry in ["file/../options.txt", "file//etc/passwd", "file/C:\\x.zip", "vanilla", "file/"] {
            assert_eq!(pack_file(entry), None, "{entry}");
        }
        assert_eq!(pack_file("file/FreshLX.zip"), Some("FreshLX.zip"));
    }

    #[test]
    fn the_notice_names_the_packs() {
        assert_eq!(switched_off_notice(&["FreshLX".into()]), "Ресурспак «FreshLX» не подходит к этой версии игры — выключили его");
        assert_eq!(switched_off_notice(&["A".into(), "B".into()]), "Ресурспаки «A», «B» не подходят к этой версии игры — выключили их");
    }
}
