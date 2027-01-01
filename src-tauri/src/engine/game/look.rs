// What the game looks like, carried into a new build: the shaders that were on and the resource packs of the build
// played last. After a normal exit they are kept in common/look (hard links, no second copy on the disk); a build the
// player starts for the first time takes them. A ready pack keeps what its author set. The switch is the one of the
// settings: «Синхронизировать настройки между версиями». Iris and Sodium come from Modrinth when the build has none.
use super::common_share::{look_dir, shares_options};
use super::fpsboost::{decode_options, patch, profile_version, read_options, settings_of, version_key, write_options};
use super::options_fit::{changed_by_author, someones, AUTHOR_KEY};
use crate::engine::*;
use serde_json::Value;
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

const FILE: &str = "look.json";
const SHADERS: &str = "shaderpacks";
const PACKS: &str = "resourcepacks";
const PACK_LIST: &str = "resourcePacks";
/// Packs the player agreed to have on although the game calls them made for another version.
const AGREED_LIST: &str = "incompatibleResourcePacks";
/// The first resource pack format (1.21.9) a game reads without «pack_format».
const RANGES_SINCE: u64 = 69;
const CONFIGS: [&str; 2] = ["iris.properties", "oculus.properties"];
/// Settings of the shader loader that go with the pack.
const SHADER_PROPS: [&str; 2] = ["maxShadowRenderDistance", "colorSpace"];
/// A game closed sooner than this says nothing about the shaders being bearable.
const PLAYED_SECS: u64 = 60;
/// Iris and Sodium are a few megabytes; a dead network must not hold the start longer.
const SHADERS_BUDGET: std::time::Duration = std::time::Duration::from_secs(40);
const MCMETA_MAX: u64 = 64 * 1024;

/// Where a pack keeps the options.txt its own mod puts in place when there is none: YOSBR, Modpack Defaults, Default
/// Options. Eighteen of the ninety-two most downloaded packs do it this way (01.01.2027).
const AUTHOR_DEFAULTS: [&str; 3] = ["config/yosbr/options.txt", "config/modpack_defaults/options.txt", "config/defaultoptions/options.txt"];

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct Look {
    /// The game version the packs were on in.
    version: String,
    /// The shader pack, `None` while shaders are off.
    shader: Option<String>,
    props: BTreeMap<String, String>,
    /// Resource packs from the bottom of the list to the top, by file name.
    packs: Vec<String>,
}

/// Whose settings a build starts with for the first time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum First {
    /// It was started before, or shares nothing.
    No,
    /// The player's own build.
    Own,
    /// A ready pack, or a build brought with its settings.
    Author,
}

/// Said before anything is written into the build for this start.
pub(super) fn first_start(profile: &str) -> First {
    let dir = profile_dir(profile);
    if !shares_options(profile) || super::common_share::last_shared(&dir).is_some() || dir.join("logs/latest.log").exists() {
        return First::No;
    }
    let settings = settings_of(profile);
    let pack = ["modpackSlug", "cfModpackId", "ftbPackId"].iter().any(|k| !settings[*k].is_null())
        || catalog_pack_settings(&settings)
        || came_as_pack(profile);
    if pack {
        if let Err(e) = put_author_defaults(&dir) {
            eprintln!("[look] {profile}: {e}");
        }
    }
    let options = std::fs::read(dir.join("options.txt")).ok().map(|b| decode_options(&b).rows);
    let theirs = options.as_deref().is_some_and(|rows| someones(rows) || (pack && !rows.is_empty()));
    if theirs {
        let changed = changed_by_author(options.as_deref().unwrap_or_default());
        patch(profile, vec![(AUTHOR_KEY, Value::from(changed))]);
    }
    if theirs || pack {
        First::Author
    } else {
        First::Own
    }
}

/// The mod of the pack leaves an options.txt that is there alone, and the launcher writes one before the start: the
/// author's settings never came. They are put in place first.
fn put_author_defaults(build: &Path) -> std::io::Result<()> {
    let own = build.join("options.txt");
    if std::fs::read(&own).is_ok_and(|b| someones(&decode_options(&b).rows)) {
        return Ok(());
    }
    match AUTHOR_DEFAULTS.iter().map(|rel| build.join(rel)).find(|p| p.is_file()) {
        Some(from) => std::fs::copy(from, own).map(|_| ()),
        None => Ok(()),
    }
}

fn plain_name(name: &str) -> bool {
    !name.is_empty() && !name.contains(['/', '\\', ':']) && !name.contains("..")
}

/// `resourcePacks` holds «file/Name.zip» since 1.13 and the bare name before it. What the game and the mods bring
/// themselves has no file.
fn pack_files(list: &str, dir: &Path) -> Vec<String> {
    let entries: Vec<String> = serde_json::from_str(list).unwrap_or_default();
    entries
        .into_iter()
        .map(|e| e.strip_prefix("file/").map(str::to_string).unwrap_or(e))
        .filter(|n| plain_name(n) && dir.join(n).exists())
        .collect()
}

/// A file goes as a hard link, a folder file by file.
fn bring(from: &Path, to: &Path) -> std::io::Result<()> {
    if to.exists() {
        return Ok(());
    }
    if from.is_dir() {
        std::fs::create_dir_all(to)?;
        for e in std::fs::read_dir(from)?.flatten() {
            if !e.file_type()?.is_symlink() {
                bring(&e.path(), &to.join(e.file_name()))?;
            }
        }
        return Ok(());
    }
    std::fs::hard_link(from, to).or_else(|_| std::fs::copy(from, to).map(|_| ()))
}

/// Keeps in `store/<folder>` exactly `names`, taken from `from`.
fn keep_only(from: &Path, store: &Path, names: &[String]) -> std::io::Result<()> {
    std::fs::create_dir_all(store)?;
    for e in std::fs::read_dir(store)?.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !names.contains(&name) {
            // Only links of ours in common/look: the player's files stay in the build they came from.
            let _ = if e.path().is_dir() { std::fs::remove_dir_all(e.path()) } else { std::fs::remove_file(e.path()) };
        }
    }
    for name in names {
        bring(&from.join(name), &store.join(name))?;
    }
    Ok(())
}

fn shader_in(build: &Path) -> Option<(Option<String>, BTreeMap<String, String>)> {
    let text = CONFIGS.iter().find_map(|c| std::fs::read_to_string(build.join("config").join(c)).ok())?;
    let get = |k: &str| super::shaders::property_of(&text, k).filter(|v| !v.is_empty());
    let on = get("enableShaders").as_deref() == Some("true");
    let pack = get("shaderPack").map(|p| unescape_property(&p)).filter(|p| on && plain_name(p) && build.join(SHADERS).join(p).exists());
    let props = SHADER_PROPS.iter().filter_map(|k| Some((k.to_string(), get(k)?))).collect();
    Some((pack, props))
}

fn read_look(store: &Path) -> Option<Look> {
    serde_json::from_slice(&std::fs::read(store.join(FILE)).ok()?).ok()
}

/// The build as it was closed -> what the next new one starts with. A build without a shader loader says nothing
/// about shaders, and one without a pack list nothing about packs: what was known of them stays.
fn remember_in(build: &Path, version: &str, store: &Path) -> Result<(), String> {
    let err = |e: std::io::Error| e.to_string();
    let mut look = read_look(store).unwrap_or_default();
    if let Some((pack, props)) = shader_in(build) {
        let names: Vec<String> = pack.iter().cloned().collect();
        keep_only(&build.join(SHADERS), &store.join(SHADERS), &names).map_err(err)?;
        if let Some(p) = &pack {
            // The player's settings of the pack itself. The loader writes this file in place, so it is a copy.
            let own = format!("{p}.txt");
            let from = build.join(SHADERS).join(&own);
            if from.is_file() {
                std::fs::copy(from, store.join(SHADERS).join(own)).map_err(err)?;
            }
        }
        look.shader = pack;
        look.props = props;
    }
    let options = std::fs::read(build.join("options.txt")).map(|b| decode_options(&b).rows).unwrap_or_default();
    if let Some((_, list)) = options.iter().find(|(k, _)| k == PACK_LIST) {
        look.packs = pack_files(list, &build.join(PACKS));
        look.version = version.to_string();
        keep_only(&build.join(PACKS), &store.join(PACKS), &look.packs).map_err(err)?;
    }
    write_json_atomic(&store.join(FILE), &look)
}

/// After the game closed by itself.
pub(super) fn remember_after_exit(profile: &str, normally: bool, played_secs: u64) {
    if !normally || played_secs < PLAYED_SECS || !shares_options(profile) {
        return;
    }
    if let Err(e) = remember_in(&profile_dir(profile), &profile_version(profile), &look_dir()) {
        eprintln!("[look] {profile}: {e}");
    }
}

/// Nothing is remembered yet (the first start of this launcher version): the build played last tells.
fn known_look(for_profile: &str) -> Option<Look> {
    let store = look_dir();
    if let Some(look) = read_look(&store) {
        return Some(look);
    }
    let played = |p: &Profile| std::fs::metadata(profile_dir(&p.name).join("logs/latest.log")).and_then(|m| m.modified()).ok();
    let last = load_profiles()
        .into_iter()
        .filter(|p| p.name != for_profile && shares_options(&p.name))
        .filter_map(|p| played(&p).map(|at| (at, p)))
        .max_by_key(|(at, _)| *at)?
        .1;
    if let Err(e) = remember_in(&profile_dir(&last.name), &last.version, &store) {
        eprintln!("[look] {}: {e}", last.name);
    }
    read_look(&store)
}

/// The shader pack lying in the build already: the player put it there for this very build.
fn own_shader(build: &Path) -> Option<String> {
    std::fs::read_dir(build.join(SHADERS))
        .ok()?
        .flatten()
        .filter(|e| e.path().is_dir() || e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("zip")))
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
}

/// Before the mods of a new build are looked over. True when the build starts with shaders.
pub(super) async fn shaders_into_new(app: &AppHandle, profile: &str) -> bool {
    let build = profile_dir(profile);
    let Some(look) = known_look(profile) else { return false };
    let Some(theirs) = look.shader else { return false };
    if shader_in(&build).is_some_and(|(pack, _)| pack.is_some()) {
        return false;
    }
    if !super::shaders::shaders_state(profile).supported {
        return false;
    }
    let mine = own_shader(&build);
    let brought = mine.is_none().then(|| theirs.clone());
    let pack = match mine {
        Some(own) => own,
        None => {
            let from = look_dir().join(SHADERS);
            let to = build.join(SHADERS);
            let own = format!("{theirs}.txt");
            let came = std::fs::create_dir_all(&to).and_then(|()| bring(&from.join(&theirs), &to.join(&theirs))).and_then(|()| {
                if from.join(&own).is_file() && !to.join(&own).exists() {
                    std::fs::copy(from.join(&own), to.join(&own))?;
                }
                Ok(())
            });
            if let Err(e) = came {
                eprintln!("[look] {profile}: {e}");
                return false;
            }
            theirs
        }
    };
    let why = match tokio::time::timeout(SHADERS_BUDGET, super::shaders::shaders_on_with(app, profile, &pack, &look.props)).await {
        Ok(Ok(_)) => return true,
        Ok(Err(e)) => e,
        Err(_) => "shaders did not arrive in time".into(),
    };
    eprintln!("[look] {profile}: {why}");
    if let Some(name) = brought {
        // A pack nothing can show: only the link made above goes, the player's file is in the build it came from.
        let at = build.join(SHADERS).join(&name);
        let _ = if at.is_dir() { std::fs::remove_dir_all(&at) } else { std::fs::remove_file(&at) };
    }
    false
}

/// The resource pack format of a game: its own file says it since 1.14.
fn format_of_game(version: &str, client: &Path) -> Option<u64> {
    let from_jar = || {
        let mut zip = zip::ZipArchive::new(std::fs::File::open(client).ok()?).ok()?;
        let mut text = String::new();
        zip.by_name("version.json").ok()?.take(MCMETA_MAX).read_to_string(&mut text).ok()?;
        let v: Value = serde_json::from_str(&text).ok()?;
        let p = &v["pack_version"];
        p.as_u64().or_else(|| p["resource"].as_u64()).or_else(|| p["resource_major"].as_u64())
    };
    from_jar().or_else(|| match version_key(version)? {
        (1, 6..=8, _) => Some(1),
        (1, 9..=10, _) => Some(2),
        (1, 11..=12, _) => Some(3),
        (1, 13..=14, _) => Some(4),
        _ => None,
    })
}

/// «pack_format», the «supported_formats» of 1.20.2+ and the «min_format»/«max_format» of 1.21.9+. An older game does
/// not open a pack without «pack_format» at all, whatever range it names.
fn made_for(mcmeta: &str, format: u64) -> bool {
    let Ok(v) = serde_json::from_str::<Value>(mcmeta.trim_start_matches('\u{feff}')) else { return false };
    let p = &v["pack"];
    let major = |v: &Value| v.as_u64().or_else(|| v[0].as_u64());
    let between = |a: Option<u64>, b: Option<u64>| matches!((a, b), (Some(a), Some(b)) if (a..=b).contains(&format));
    let s = &p["supported_formats"];
    if format < RANGES_SINCE && major(&p["pack_format"]).is_none() {
        return false;
    }
    major(&p["pack_format"]) == Some(format)
        || s.as_u64() == Some(format)
        || between(s[0].as_u64(), s[1].as_u64())
        || between(s["min_inclusive"].as_u64(), s["max_inclusive"].as_u64())
        || between(major(&p["min_format"]), major(&p["max_format"]))
}

/// The list line with `names` on top of what is on already. `shown` is the list of the packs in use: it starts with
/// the game's own.
fn with_packs(list: Option<&str>, names: &[String], version: &str, shown: bool) -> Option<String> {
    let bare = version_key(version).is_some_and(|v| v < (1, 13, 0));
    let mut on: Vec<String> = list.and_then(|l| serde_json::from_str(l).ok()).unwrap_or_default();
    if on.is_empty() && !bare && shown {
        on.push("vanilla".into());
    }
    for n in names {
        let entry = if bare { n.clone() } else { format!("file/{n}") };
        if !on.contains(&entry) {
            on.push(entry);
        }
    }
    serde_json::to_string(&on).ok()
}

/// After the game's files are in place: the client says which packs it reads. How many packs came.
pub(super) fn packs_into_new(profile: &str, version: &str) -> usize {
    match packs_into(&profile_dir(profile), known_look(profile), &look_dir(), version, &client_jar(version)) {
        Ok(names) if names.is_empty() => 0,
        Ok(names) => {
            let Ok(mut opts) = read_options(profile) else { return 0 };
            // In both lists: a game that does not read the range of a pack takes it out of the first one unless the
            // second one has it too, and one that finds the pack its own clears the second list itself.
            for key in [PACK_LIST, AGREED_LIST] {
                let row = opts.rows.iter().position(|(k, _)| k == key);
                let Some(list) = with_packs(row.map(|i| opts.rows[i].1.as_str()), &names, version, key == PACK_LIST) else { return 0 };
                match row {
                    Some(i) => opts.rows[i].1 = list,
                    None => opts.rows.push((key.into(), list)),
                }
            }
            if let Err(e) = write_options(profile, &opts) {
                eprintln!("[look] {profile}: {e}");
                return 0;
            }
            names.len()
        }
        Err(e) => {
            eprintln!("[look] {profile}: {e}");
            0
        }
    }
}

fn client_jar(version: &str) -> PathBuf {
    game_root().join("versions").join(version).join(format!("{version}.jar"))
}

/// Puts the fitting packs into the build and names them. A build that already has packs of its own keeps to them.
fn packs_into(build: &Path, look: Option<Look>, store: &Path, version: &str, client: &Path) -> Result<Vec<String>, String> {
    let Some(look) = look.filter(|l| !l.packs.is_empty()) else { return Ok(vec![]) };
    let to = build.join(PACKS);
    if std::fs::read_dir(&to).is_ok_and(|mut d| d.next().is_some()) {
        return Ok(vec![]);
    }
    let format = format_of_game(version, client);
    let from = store.join(PACKS);
    let fits = |name: &String| {
        look.version == version
            || format.is_some_and(|f| super::resourcepack_guard::read_mcmeta(&from, name).is_some_and(|m| made_for(&m, f)))
    };
    let names: Vec<String> = look.packs.iter().filter(|n| from.join(n).exists() && fits(n)).cloned().collect();
    if !names.is_empty() {
        std::fs::create_dir_all(&to).map_err(|e| e.to_string())?;
        for n in &names {
            bring(&from.join(n), &to.join(n)).map_err(|e| e.to_string())?;
        }
    }
    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("millida-look-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn put(path: PathBuf, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn pack(path: PathBuf, mcmeta: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut zip = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        zip.start_file("pack.mcmeta", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut zip, mcmeta.as_bytes()).unwrap();
        zip.finish().unwrap();
    }

    #[test]
    fn a_new_build_takes_the_packs_that_suit_its_version() {
        let dir = temp("packs");
        let (old, store, client) = (dir.join("old"), dir.join("look"), dir.join("client.jar"));
        pack(old.join("resourcepacks/Exact.zip"), r#"{"pack":{"pack_format":46,"description":""}}"#);
        pack(old.join("resourcepacks/Range.zip"), r#"{"pack":{"pack_format":34,"supported_formats":[34,99],"description":""}}"#);
        pack(old.join("resourcepacks/New.zip"), r#"{"pack":{"min_format":[69,0],"max_format":[80,0],"description":""}}"#);
        pack(old.join("resourcepacks/Off.zip"), r#"{"pack":{"pack_format":75,"description":""}}"#);
        put(old.join("options.txt"), "resourcePacks:[\"vanilla\",\"mod_resources\",\"file/Exact.zip\",\"file/Range.zip\",\"file/New.zip\",\"file/Gone.zip\"]\n");
        remember_in(&old, "1.21.4", &store).unwrap();
        let mut zip = zip::ZipWriter::new(std::fs::File::create(&client).unwrap());
        zip.start_file("version.json", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut zip, br#"{"pack_version":{"resource_major":75,"resource_minor":0}}"#).unwrap();
        zip.finish().unwrap();

        let look = read_look(&store);
        assert_eq!(look.as_ref().unwrap().packs, ["Exact.zip", "Range.zip", "New.zip"], "on in the build and still there");
        let same = packs_into(&dir.join("same"), look.clone(), &store, "1.21.4", &client).unwrap();
        assert_eq!(same, ["Exact.zip", "Range.zip", "New.zip"], "the same version: everything the player had on");
        let newer = packs_into(&dir.join("newer"), look.clone(), &store, "1.21.11", &client).unwrap();
        assert_eq!(newer, ["Range.zip", "New.zip"], "another version: only the packs made for it");
        assert!(dir.join("newer/resourcepacks/New.zip").is_file());
        put(dir.join("busy/resourcepacks/Own.zip"), "");
        assert!(packs_into(&dir.join("busy"), look, &store, "1.21.4", &client).unwrap().is_empty(), "the build has its own");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_pack_with_colours_in_its_name_is_found() {
        let dir = temp("name");
        let name = "Шейдер §4v5=1.zip";
        put(dir.join("shaderpacks").join(name), "x");
        put(dir.join("config/iris.properties"), &set_property("enableShaders=true\n", "shaderPack", name));
        let text = std::fs::read_to_string(dir.join("config/iris.properties")).unwrap();
        assert!(text.is_ascii(), "{text}");
        assert_eq!(shader_in(&dir).unwrap().0.as_deref(), Some(name));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_list_is_written_the_way_the_version_reads_it() {
        let names = ["A.zip".to_string()];
        assert_eq!(with_packs(None, &names, "1.21.4", true).unwrap(), r#"["vanilla","file/A.zip"]"#);
        assert_eq!(with_packs(Some(r#"["vanilla","fabric"]"#), &names, "1.21.4", true).unwrap(), r#"["vanilla","fabric","file/A.zip"]"#);
        assert_eq!(with_packs(None, &names, "1.8.9", true).unwrap(), r#"["A.zip"]"#);
        assert_eq!(with_packs(None, &names, "1.20.1", false).unwrap(), r#"["file/A.zip"]"#);
    }

    #[test]
    fn a_range_is_no_use_to_a_game_that_does_not_open_the_pack() {
        let ranged = r#"{"pack":{"min_format":15,"max_format":99,"description":""}}"#;
        assert!(made_for(ranged, 75), "1.21.11 reads the range");
        assert!(!made_for(ranged, 15), "1.20.1 wants pack_format");
        let both = r#"{"pack":{"pack_format":34,"supported_formats":{"min_inclusive":15,"max_inclusive":46},"description":""}}"#;
        assert!(made_for(both, 15) && made_for(both, 46) && !made_for(both, 75));
    }

    #[test]
    fn a_pack_that_carries_its_options_aside_starts_with_them() {
        let dir = temp("defaults");
        put(dir.join("options.txt"), "renderDistance:12\nentityShadows:false\n");
        put(dir.join("config/yosbr/options.txt"), "renderDistance:8\nresourcePacks:[\"file/Author.zip\"]\n");
        put_author_defaults(&dir).unwrap();
        let read = || std::fs::read_to_string(dir.join("options.txt")).unwrap();
        assert!(read().contains("Author.zip"), "over the graphics the launcher picked for the PC");
        put(dir.join("options.txt"), "version:4671\nrenderDistance:16\n");
        put_author_defaults(&dir).unwrap();
        assert!(read().contains("renderDistance:16"), "never over a file with someone's settings");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn shaders_are_remembered_only_while_they_are_on() {
        let dir = temp("shaders");
        let (build, store) = (dir.join("build"), dir.join("look"));
        put(build.join("shaderpacks/BSL.zip"), "x");
        put(build.join("shaderpacks/BSL.zip.txt"), "SHADOW=2\n");
        put(build.join("config/iris.properties"), "shaderPack=BSL.zip\nenableShaders=true\nmaxShadowRenderDistance=24\n");
        remember_in(&build, "1.21.11", &store).unwrap();
        let look = read_look(&store).unwrap();
        assert_eq!(look.shader.as_deref(), Some("BSL.zip"));
        assert_eq!(look.props.get("maxShadowRenderDistance").map(String::as_str), Some("24"));
        assert_eq!(std::fs::read_to_string(store.join("shaderpacks/BSL.zip.txt")).unwrap(), "SHADOW=2\n");
        // The pack's settings changed in the game must not reach the kept copy through a link.
        put(build.join("shaderpacks/BSL.zip.txt"), "SHADOW=1\n");
        assert_eq!(std::fs::read_to_string(store.join("shaderpacks/BSL.zip.txt")).unwrap(), "SHADOW=2\n");
        // A build without a shader loader has nothing to say about shaders.
        put(dir.join("plain/options.txt"), "fov:0.5\n");
        remember_in(&dir.join("plain"), "1.21.11", &store).unwrap();
        assert_eq!(read_look(&store).unwrap().shader.as_deref(), Some("BSL.zip"));
        put(build.join("config/iris.properties"), "shaderPack=BSL.zip\nenableShaders=false\n");
        remember_in(&build, "1.21.11", &store).unwrap();
        assert_eq!(read_look(&store).unwrap().shader, None, "switched off by the player");
        assert!(!store.join("shaderpacks/BSL.zip").exists());
        assert!(build.join("shaderpacks/BSL.zip").exists(), "the player's file stays in its build");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
