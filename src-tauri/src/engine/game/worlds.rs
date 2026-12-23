// List of worlds in a modpack and deleting one world when the player asks. Only files in the saves/ folder of this modpack.
use crate::engine::*;
use std::path::PathBuf;
use tauri::AppHandle;

#[derive(serde::Serialize)]
pub struct WorldEntry { pub name: String, pub folder: String, pub last_played: u64 }

pub fn list_worlds(profile: &str) -> Vec<WorldEntry> {
    let saves = profile_dir(profile).join("saves");
    let mut out = vec![];
    if let Ok(rd) = std::fs::read_dir(&saves) {
        for e in rd.flatten() {
            if !e.path().is_dir() { continue }
            let folder = e.file_name().to_string_lossy().to_string();
            let lp = e.path().join("level.dat").metadata().ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs()).unwrap_or(0);
            out.push(WorldEntry { name: folder.clone(), folder, last_played: lp });
        }
    }
    out.sort_by_key(|w| std::cmp::Reverse(w.last_played));
    out
}

/// The folder name comes over IPC, so the path is built via safe_child only.
pub fn delete_world(profile: &str, folder: &str) -> Result<(), String> {
    let name = safe_file_name(folder)?;
    let dir = safe_child(&profile_dir(profile).join("saves"), &name)?;
    if !dir.is_dir() { return Err("Мир не найден".into()); }
    // Deletes the world the player picked. The path is built with safe_child, it cannot leave saves/.
    std::fs::remove_dir_all(&dir).map_err(|e| format!("Мир занят другой программой: {}", e))?;
    manifest_remove(profile, "world", &name);
    Ok(())
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct ServerEntry { pub name: String, pub ip: String }

pub(crate) fn servers_file(profile: &str) -> PathBuf { profile_dir(profile).join("millida-servers.json") }

pub fn list_servers(profile: &str) -> Vec<ServerEntry> {
    std::fs::read(servers_file(profile)).ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

#[cfg(test)]
#[test]
fn unreadable_local_servers_are_never_replaced_with_an_empty_list() {
    let path = std::env::temp_dir().join(format!("millida-invalid-servers-{}.json", std::process::id()));
    std::fs::write(&path, b"[{").unwrap();
    assert!(edit_servers(&path, |list| list.clear()).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), b"[{");
    std::fs::remove_file(path).unwrap();
}

fn edit_servers(path: &std::path::Path, edit: impl FnOnce(&mut Vec<ServerEntry>)) -> Result<Vec<ServerEntry>, String> {
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = match std::fs::read(path) {
        Ok(data) => serde_json::from_slice(&data).map_err(|e| e.to_string())?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(e.to_string()),
    };
    edit(&mut list);
    write_json_atomic(path, &list)?;
    Ok(list)
}

/// Dedup by name as well as by address: a hosting server keeps its name while
/// its address follows the entry it is routed through (PL, MSK, direct), and
/// matching on the address alone left one duplicate per route in the list.
pub fn add_server(profile: &str, name: String, ip: String) -> Result<Vec<ServerEntry>, String> {
    edit_servers(&servers_file(profile), |all| {
        let same_name = !name.trim().is_empty();
        all.retain(|s| s.ip != ip && !(same_name && s.name == name));
        all.insert(0, ServerEntry { name, ip });
    })
}

pub fn remove_server(profile: &str, ip: &str) -> Result<Vec<ServerEntry>, String> {
    edit_servers(&servers_file(profile), |all| all.retain(|s| s.ip != ip))
}

/// Pins a server to the first slot of the in-game servers.dat list, keeping the
/// player's other entries and creating the file when missing.
pub fn pin_server_dat(profile: &str, name: &str, ip: &str, auto_add: bool, replaces: &[ServerEntry]) -> Result<(), String> {
    if ip.trim().is_empty() { return Ok(()); }
    let path = profile_dir(profile).join("servers.dat");
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load_server_file(&path)?.unwrap_or_default();
    pin_record(&mut list, name, ip, auto_add, &server_records(replaces))?;
    write_bytes_atomic(&path, &write_servers(&list)?)
}

fn server_records(entries: &[ServerEntry]) -> Vec<ServerRecord> {
    entries.iter().map(|e| ServerRecord::new(&e.name, &e.ip)).collect()
}

pub fn unpin_server_dat(profile: &str, expired: &[ServerEntry]) -> Result<(), String> {
    if expired.is_empty() { return Ok(()); }
    let path = profile_dir(profile).join("servers.dat");
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Some(mut list) = load_server_file(&path)? else { return Ok(()) };
    if list.is_empty() { return Ok(()); }
    let before = list.len();
    expire_records(&mut list, &server_records(expired));
    if list.len() == before { return Ok(()); }
    write_bytes_atomic(&path, &write_servers(&list)?)
}

pub fn unpin_paid_server_dat(profile: &str, paid: &[ServerEntry]) -> Result<(), String> {
    let path = profile_dir(profile).join("servers.dat");
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Some(mut list) = load_server_file(&path)? else { return Ok(()) };
    let before = list.len();
    drop_paid_records(&mut list, &server_records(paid));
    if list.len() == before { return Ok(()); }
    write_bytes_atomic(&path, &write_servers(&list)?)
}

/// Quick Play (MC 1.20+): launch straight into a world or server.
pub async fn quick_play(
    app: AppHandle,
    profile: String,
    nick: String,
    ram_mb: u32,
    world: Option<String>,
    server: Option<String>,
    auth: Option<AuthArgs>,
) -> Result<String, String> {
    let p = load_profiles().into_iter().find(|x| x.name == profile)
        .ok_or("Сборка не найдена")?;
    // both go onto the game's command line (`--quickPlaySingleplayer`,
    // `--server`): a newline or other control character there would split
    // one argument into several once the line goes through an argfile
    let world = world.map(|w| w.trim().to_string()).filter(|w| !w.is_empty());
    let server = server.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    if world.as_deref().is_some_and(|w| !cmdline_text_ok(w, 128)) {
        return Err("Некорректное имя мира".into());
    }
    if server.as_deref().is_some_and(|s| !cmdline_text_ok(s, 255) || s.starts_with('-')) {
        return Err("Некорректный адрес сервера".into());
    }
    let quick = QuickTarget { world, server };
    install_and_launch_into(app, p.version.clone(), nick, p.fabric, ram_mb, profile, super::pipeline::AuthSource::Account(auth), quick).await
}
