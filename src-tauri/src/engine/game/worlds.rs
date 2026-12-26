// List of worlds in a modpack and deleting one world when the player asks. Only files in the saves/ folder of this modpack.
use crate::engine::*;
use std::path::{Path, PathBuf};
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
fn forgetting_auto_servers_rewrites_only_a_file_that_had_them() {
    let dir = std::env::temp_dir().join(format!("millida-forget-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("servers.dat");
    let none = |_: &str| false;
    let offer = [ServerRecord::new("Offer", "paid.example")];
    assert!(forget_in_file(&path, &offer, &[], &none).unwrap().is_empty(), "a build that has no list yet does not get one");
    assert!(!path.exists());

    let own = write_servers(&[ServerRecord::new("Mine", "own.example")]).unwrap();
    std::fs::write(&path, &own).unwrap();
    assert!(forget_in_file(&path, &offer, &[], &none).unwrap().is_empty());
    assert_eq!(std::fs::read(&path).unwrap(), own, "a list with nothing of ours is left byte for byte");

    let mixed = write_servers(&[ServerRecord::new("Offer", "paid.example"), ServerRecord::new("Mine", "own.example")]).unwrap();
    std::fs::write(&path, mixed).unwrap();
    assert_eq!(forget_in_file(&path, &offer, &[], &none).unwrap(), ["paid.example"]);
    assert_eq!(std::fs::read(&path).unwrap(), own, "only the auto-added entry is gone");
    std::fs::remove_dir_all(dir).unwrap();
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
/// player's other entries and creating the file when missing. `true` — the player already had this address.
pub fn pin_server_dat(profile: &str, name: &str, ip: &str, auto_add: bool, replaces: &[ServerEntry]) -> Result<bool, String> {
    if ip.trim().is_empty() { return Ok(false); }
    let path = profile_dir(profile).join("servers.dat");
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load_server_file(&path)?.unwrap_or_default();
    let players = pin_record(&mut list, name, ip, auto_add, &server_records(replaces))?;
    write_bytes_atomic(&path, &write_servers(&list)?)?;
    Ok(players)
}

/// When the build was played last: the game writes its log on every run. The time of servers.dat
/// says nothing, the launcher rewrites it in every build at once.
fn played_at(profile: &str) -> Option<std::time::SystemTime> {
    std::fs::metadata(profile_dir(profile).join("logs").join("latest.log")).and_then(|m| m.modified()).ok()
}

/// A new build takes the server list of the build played last. Packs whose author ships a list of
/// their own are not a source. A failure costs only the list, never the build.
pub fn carry_servers_into_new(profile: &str) {
    let mut played: Vec<(std::time::SystemTime, String)> = load_profiles()
        .into_iter()
        .filter(|p| p.name != profile && fps_boost_applicable(&p.name))
        .filter_map(|p| played_at(&p.name).map(|t| (t, p.name)))
        .collect();
    played.sort_by_key(|(t, _)| std::cmp::Reverse(*t));
    let sources: Vec<PathBuf> = played.iter().map(|(_, name)| profile_dir(name).join("servers.dat")).collect();
    if let Err(e) = seed_server_file(&profile_dir(profile).join("servers.dat"), &sources) {
        eprintln!("[servers] {}: {}", profile, e);
    }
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

/// A server switched-off auto-add took out of the list of a build; `profile` is empty for the list the builds share.
#[derive(serde::Serialize)]
pub struct ForgottenServer {
    pub profile: String,
    pub ip: String,
}

/// Takes the auto-added servers the player never joined out of every build and out of the shared list, see
/// `forget_auto_records`. An unreadable list does not stop the others; its error is returned when nothing was taken out.
pub fn forget_auto_servers(written: &[ServerEntry], listed: &[ServerEntry]) -> Result<Vec<ForgottenServer>, String> {
    let seen = visited_servers();
    let visited = |ip: &str| seen.contains(&canon_addr(ip));
    let (written, listed) = (server_records(written), server_records(listed));
    let mut files = vec![(String::new(), common_servers_file())];
    files.extend(load_profiles().into_iter().map(|p| (p.name.clone(), profile_dir(&p.name).join("servers.dat"))));
    let mut out = Vec::new();
    let mut failed = None;
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    for (profile, path) in files {
        match forget_in_file(&path, &written, &listed, &visited) {
            Ok(gone) => out.extend(gone.into_iter().map(|ip| ForgottenServer { profile: profile.clone(), ip })),
            Err(e) if failed.is_none() => failed = Some(e),
            Err(_) => {}
        }
    }
    match failed {
        Some(e) if out.is_empty() => Err(e),
        _ => Ok(out),
    }
}

fn forget_in_file(
    path: &Path,
    written: &[ServerRecord],
    listed: &[ServerRecord],
    visited: &dyn Fn(&str) -> bool,
) -> Result<Vec<String>, String> {
    let Some(before) = load_server_file(path)? else { return Ok(Vec::new()) };
    let mut list = before.clone();
    forget_auto_records(&mut list, written, listed, visited);
    if list.len() == before.len() { return Ok(Vec::new()); }
    write_bytes_atomic(path, &write_servers(&list)?)?;
    Ok(before.into_iter().filter(|s| !list.contains(s)).map(|s| s.ip).collect())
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
