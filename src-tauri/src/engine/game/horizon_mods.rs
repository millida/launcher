// Mods for Horizon (Rust): the catalogue lives in src/data/horizon-mods.json (the same file the window reads),
// files go to the build's own Horizon home (`<build>/horizon/`), where the game looks for `horizon-mods/*.hmod`
// and switches mods on in `horizon-mods.txt` (docs/mods.md of github.com/horizon-rust/horizon).
// The window names only a build and a catalogue id: addresses, sizes and hashes come from the pinned file below.
use super::horizon::HORIZON_GAME_VERSION;
use crate::engine::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const CATALOG: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/data/horizon-mods.json"));
/// The content-mod API line this Horizon release reads (`api` of horizon-mod.toml).
const MOD_API: &str = "0.2";
const MODS_DIR: &str = "horizon-mods";
const NATIVE_DIR: &str = "horizon-native-mods";
const SWITCHES: &str = "horizon-mods.txt";
const RECORD: &str = "millida-horizon-mods.json";
const FILE_HOST: &str = "https://github.com/";

fn catalogue() -> Vec<Value> {
    serde_json::from_str::<Value>(CATALOG)
        .ok()
        .and_then(|v| v.get("mods").and_then(Value::as_array).cloned())
        .unwrap_or_default()
}

fn entry(id: &str) -> Option<Value> {
    catalogue().into_iter().find(|m| m["id"].as_str() == Some(id))
}

fn home_of(profile: &str) -> Result<PathBuf, String> {
    let p = load_profiles().into_iter().find(|p| p.name == profile).ok_or("Сборка не найдена")?;
    if p.version != HORIZON_GAME_VERSION || p.loader_id() != "vanilla" {
        return Err("Моды Horizon ставятся только в сборку Horizon: Minecraft 26.3 без загрузчика".into());
    }
    Ok(profile_dir(profile).join("horizon"))
}

fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn plain_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

fn record_path(home: &Path) -> PathBuf {
    home.join(RECORD)
}

fn read_record(home: &Path) -> serde_json::Map<String, Value> {
    std::fs::read(record_path(home))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

fn write_record(home: &Path, rec: &serde_json::Map<String, Value>) -> Result<(), String> {
    let path = record_path(home);
    let body = serde_json::to_vec_pretty(&Value::Object(rec.clone())).map_err(|e| e.to_string())?;
    std::fs::write(&path, body).map_err(|e| io_fail("Моды Horizon", &path, &e))
}

/// `horizon-mods.txt` holds `mod.<id>:true|false` lines among the game's own; only the one line changes.
fn set_switch(home: &Path, id: &str, on: Option<bool>) -> Result<(), String> {
    let path = home.join(SWITCHES);
    let key = format!("mod.{}:", id);
    let old = std::fs::read_to_string(&path).unwrap_or_default();
    let mut lines: Vec<String> = old.lines().filter(|l| !l.starts_with(&key)).map(str::to_string).collect();
    if let Some(on) = on {
        lines.push(format!("{}{}", key, on));
    }
    let mut body = lines.join("\n");
    if !body.is_empty() {
        body.push('\n');
    }
    std::fs::write(&path, body).map_err(|e| io_fail("Моды Horizon", &path, &e))
}

fn switched_on(home: &Path, id: &str) -> bool {
    let key = format!("mod.{}:", id);
    std::fs::read_to_string(home.join(SWITCHES))
        .map(|t| t.lines().any(|l| l.trim() == format!("{}true", key)))
        .unwrap_or(false)
}

/// Where each file of an entry goes, relative to the build's Horizon home.
fn target_of(id: &str, file: &Value) -> Option<String> {
    match file["role"].as_str()? {
        "content" => Some(format!("{}/{}.hmod", MODS_DIR, id)),
        "native" => {
            let nid = file["id"].as_str().filter(|n| plain_id(n))?;
            Some(format!("{}/{}.hnmod", NATIVE_DIR, nid))
        }
        _ => None,
    }
}

fn compatible(e: &Value) -> Result<(), String> {
    if e["status"].as_str() != Some("ready") {
        return Err("Этот мод ещё не вышел".into());
    }
    if e["game"].as_str() != Some(HORIZON_GAME_VERSION) {
        return Err("Мод сделан не для Minecraft 26.3".into());
    }
    if e["api"].as_str() != Some(MOD_API) {
        return Err("Мод сделан для другой версии Horizon".into());
    }
    Ok(())
}

pub fn horizon_mods_state(profile: &str) -> Result<Value, String> {
    let home = home_of(profile)?;
    let rec = read_record(&home);
    let mut out = Vec::new();
    for (id, v) in rec.iter() {
        if !home.join(MODS_DIR).join(format!("{}.hmod", id)).is_file() {
            continue;
        }
        out.push(json!({
            "id": id,
            "version": v["version"].as_str().unwrap_or(""),
            "enabled": switched_on(&home, id),
        }));
    }
    Ok(json!({ "installed": out }))
}

pub async fn horizon_mod_install(profile: String, id: String) -> Result<Value, String> {
    let home = home_of(&profile)?;
    let e = entry(&id).ok_or("Такого мода нет в каталоге")?;
    compatible(&e)?;
    let files = e["files"].as_array().ok_or("Запись каталога повреждена")?.clone();
    if !files.iter().any(|f| f["role"].as_str() == Some("content")) {
        return Err("Запись каталога повреждена".into());
    }
    for f in &files {
        let rel = target_of(&id, f).ok_or("Запись каталога повреждена")?;
        let url = f["url"].as_str().unwrap_or_default();
        let sha = f["sha256"].as_str().unwrap_or_default();
        let size = f["size"].as_u64().unwrap_or(0);
        if !url.starts_with(FILE_HOST) || !is_hex64(sha) || size == 0 {
            return Err("Запись каталога повреждена".into());
        }
        let dest = home.join(&rel);
        if let Some(dir) = dest.parent() {
            std::fs::create_dir_all(dir).map_err(|e| io_fail("Моды Horizon", dir, &e))?;
        }
        download_checked(url, &dest, Some(Sum::Sha256(sha)), Some(size))
            .await
            .map_err(|e| format!("Не удалось скачать мод: {}", e))?;
    }
    set_switch(&home, &id, Some(true))?;
    let mut rec = read_record(&home);
    rec.insert(id.clone(), json!({ "version": e["version"].as_str().unwrap_or("") }));
    write_record(&home, &rec)?;
    horizon_mods_state(&profile)
}

pub fn horizon_mod_remove(profile: &str, id: &str) -> Result<Value, String> {
    let home = home_of(profile)?;
    let e = entry(id).ok_or("Такого мода нет в каталоге")?;
    for f in e["files"].as_array().cloned().unwrap_or_default() {
        if let Some(rel) = target_of(id, &f) {
            let path = home.join(rel);
            if path.is_file() {
                std::fs::remove_file(&path).map_err(|e| io_fail("Моды Horizon", &path, &e))?;
            }
        }
    }
    set_switch(&home, id, None)?;
    let mut rec = read_record(&home);
    rec.remove(id);
    write_record(&home, &rec)?;
    horizon_mods_state(profile)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pinned_catalogue_is_well_formed() {
        let all = catalogue();
        assert!(!all.is_empty());
        for e in all {
            let id = e["id"].as_str().unwrap();
            assert!(plain_id(id));
            if e["status"].as_str() == Some("ready") {
                assert!(compatible(&e).is_ok());
                for f in e["files"].as_array().unwrap() {
                    assert!(target_of(id, f).is_some());
                    assert!(f["url"].as_str().unwrap().starts_with(FILE_HOST));
                    assert!(is_hex64(f["sha256"].as_str().unwrap()));
                    assert!(f["size"].as_u64().unwrap() > 0);
                }
            }
        }
    }

    #[test]
    fn a_soon_entry_does_not_install() {
        let e = entry("create").unwrap();
        assert!(compatible(&e).is_err());
    }
}
