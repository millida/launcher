// Settings shared between builds: options.txt, the in-game server list, resource packs and shader packs, each by its own switch.
// The shared copy lives in the "common" folder of the game root; a build takes it before the game starts and gives its changes back after the game closes. No network.
use super::fpsboost::{decode_options, encode_options, settings_of, Options};
use crate::engine::*;
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy, Default, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CommonShare {
    #[serde(default)]
    pub options: bool,
    #[serde(default)]
    pub servers: bool,
    #[serde(default)]
    pub resourcepacks: bool,
    #[serde(default)]
    pub shaderpacks: bool,
}

const KEY: &str = "commonShare";
const OPTIONS: &str = "options.txt";
const SERVERS: &str = "servers.dat";

/// Two builds closing at once would both write the shared copy.
static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn common_dir() -> PathBuf {
    game_root().join("common")
}

pub(crate) fn common_servers_file() -> PathBuf {
    common_dir().join(SERVERS)
}

/// The launcher's switch «Синхронизировать настройки между версиями», on until the player turns it off.
const SYNC_PREF: &str = "m-sync-options";

fn sync_options_everywhere() -> bool {
    crate::engine::ui_pref(SYNC_PREF).map(|v| v.trim() != "0").unwrap_or(true)
}

/// A build the player never set up shares its options.txt while the launcher's switch is on;
/// the build's own switches, once touched, win over it.
fn state_of(saved: &Value, everywhere: bool) -> CommonShare {
    if saved.is_null() {
        return CommonShare { options: everywhere, ..CommonShare::default() };
    }
    serde_json::from_value(saved.clone()).unwrap_or_default()
}

pub fn common_share_state(profile: &str) -> CommonShare {
    state_of(&settings_of(profile)[KEY], sync_options_everywhere())
}

/// A catalogue pack whose author tuned options and packs keeps its own.
fn shares(profile: &str) -> Option<CommonShare> {
    let s = common_share_state(profile);
    (s != CommonShare::default() && fps_boost_applicable(profile)).then_some(s)
}

/// The shared options.txt this build takes before every start, when it shares
/// options at all. The graphics presets tune and restore it with the build's own
/// file: otherwise the shared copy would overwrite the preset on the next start.
pub(super) fn shared_options_path(profile: &str) -> Option<PathBuf> {
    shares(profile).filter(|s| s.options).map(|_| common_dir().join(OPTIONS))
}

/// Key bindings changed format in 1.13: numbers before, names after. A binding
/// in the other format would make the old game stop reading the file.
fn same_shape(a: &str, b: &str) -> bool {
    let numeric = |v: &str| v.trim_start_matches('-').chars().all(|c| c.is_ascii_digit());
    numeric(a) == numeric(b)
}

/// The build's own keys win where the game version disagrees on meaning; every
/// other key comes from the shared copy. `version` names the file format and
/// always stays the build's.
fn options_into_build(build: &mut Vec<(String, String)>, shared: &[(String, String)]) {
    for (k, v) in shared {
        if k == "version" {
            continue;
        }
        match build.iter_mut().find(|(bk, _)| bk == k) {
            Some(row) => {
                if !k.starts_with("key_") || same_shape(&row.1, v) {
                    row.1 = v.clone();
                }
            }
            None if !k.starts_with("key_") => build.push((k.clone(), v.clone())),
            None => {}
        }
    }
}

/// The shared copy keeps keys of every version it has seen, so a 1.12 build
/// closing does not erase what a 1.21 build set. With `base` (the build's file as
/// the last sync left it) only the keys the game changed since go back: the rest
/// may be older than what another build gave the shared copy meanwhile.
fn options_into_shared(shared: &mut Vec<(String, String)>, build: &[(String, String)], base: Option<&[(String, String)]>) {
    for (k, v) in build {
        if k == "version" {
            continue;
        }
        if base.is_some_and(|b| b.iter().any(|(bk, bv)| bk == k && bv == v)) {
            continue;
        }
        match shared.iter_mut().find(|(sk, _)| sk == k) {
            Some(row) => row.1 = v.clone(),
            None => shared.push((k.clone(), v.clone())),
        }
    }
}

/// Which packs are switched on names files of one build. Handed to a build without those files, the
/// list is emptied by the game («Removed resource pack … it doesn't seem to exist anymore»), and the
/// emptied one came back to the first build: packs switched themselves off in both. Every build has
/// shared its options since 08.12.2026, the first complaints are of 10.12.
const PACK_LISTS: [&str; 2] = ["resourcePacks", "incompatibleResourcePacks"];

/// The rows that travel between builds: the pack lists only together with the packs themselves.
fn travelling(rows: &[(String, String)], packs_shared: bool) -> Vec<(String, String)> {
    rows.iter().filter(|(k, _)| packs_shared || !PACK_LISTS.contains(&k.as_str())).cloned().collect()
}

fn read_opts(path: &Path) -> Option<Options> {
    std::fs::read(path).ok().map(|b| decode_options(&b))
}

/// The build's options as the last sync left them, next to the build's own file.
fn options_base(build: &Path) -> PathBuf {
    build.with_file_name("millida-common-options.txt")
}

/// When this build last took the shared options or gave its own, `None` if it never did.
pub(super) fn last_shared(build: &Path) -> Option<std::time::SystemTime> {
    mtime(&options_base(&build.join(OPTIONS)))
}

fn sync_options(build: &Path, shared: &Path, into_build: bool, packs_shared: bool) -> Result<(), String> {
    let base_path = options_base(build);
    let base = read_opts(&base_path);
    let base_rows = base.as_ref().map(|b| b.rows.as_slice());
    if into_build {
        // A game whose exit the launcher did not see (closed, crashed, restarted while it ran)
        // never gave its options back, and the next start poured the shared copy over what the
        // player had changed: «graphics settings are not saved» (11.11.2026). What the game changed
        // since the last sync goes back first. Not the whole file: a build that was merely newer
        // than the shared copy put its stale keys over every other build's (13.11.2026).
        if let (Some(base_rows), Some(own)) = (base_rows, read_opts(build)) {
            if own.rows != base_rows {
                let mut dst = read_opts(shared).unwrap_or(Options { rows: vec![], bytewise: own.bytewise });
                options_into_shared(&mut dst.rows, &travelling(&own.rows, packs_shared), Some(base_rows));
                write_bytes_atomic(shared, &encode_options(&dst))?;
            }
        }
        let Some(src) = read_opts(shared) else { return Ok(()) };
        let mut dst = read_opts(build).unwrap_or(Options { rows: vec![], bytewise: src.bytewise });
        options_into_build(&mut dst.rows, &travelling(&src.rows, packs_shared));
        let body = encode_options(&dst);
        write_bytes_atomic(build, &body)?;
        write_bytes_atomic(&base_path, &body)
    } else {
        let Some(src) = read_opts(build) else { return Ok(()) };
        let mut dst = read_opts(shared).unwrap_or(Options { rows: vec![], bytewise: src.bytewise });
        options_into_shared(&mut dst.rows, &travelling(&src.rows, packs_shared), base_rows);
        write_bytes_atomic(shared, &encode_options(&dst))?;
        write_bytes_atomic(&base_path, &encode_options(&src))
    }
}

fn mtime(p: &Path) -> Option<std::time::SystemTime> {
    std::fs::metadata(p).and_then(|m| m.modified()).ok()
}

/// Shared entries first, then the build's own that the shared list lacks.
fn union_servers(first: &[ServerRecord], then: &[ServerRecord]) -> Vec<ServerRecord> {
    let mut out = first.to_vec();
    for s in then {
        if !out.iter().any(|o| o.ip == s.ip) {
            out.push(s.clone());
        }
    }
    out
}

/// The shared list is the truth, so a server removed in one build stays
/// removed. The one exception is a build file newer than the shared one: a
/// server was pinned to it just now for a quick join, and it must survive.
fn servers_into_build(build: &Path, shared: &Path) -> Result<(), String> {
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let build_before = mtime(build);
    let shared_before = mtime(shared);
    let Some(shared_list) = load_server_file(shared)? else { return Ok(()) };
    let own = load_server_file(build)?.unwrap_or_default();
    let fresher = matches!((build_before, shared_before), (Some(b), Some(s)) if b > s)
        || mtime(build) != build_before || mtime(shared) != shared_before;
    let list = if fresher { union_servers(&own, &shared_list) } else { shared_list };
    write_bytes_atomic(build, &write_servers(&list)?)
}

fn servers_into_shared(build: &Path, shared: &Path) -> Result<(), String> {
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Some(list) = load_server_file(build)? else { return Ok(()) };
    let shared_before = mtime(shared);
    let existing = load_server_file(shared)?.unwrap_or_default();
    let list = if mtime(shared) != shared_before { union_servers(&list, &existing) } else { list };
    write_bytes_atomic(shared, &write_servers(&list)?)
}

/// Packs only ever join: one the player deletes in a build is not deleted from
/// the others, because a missing pack in one build is not a wish to lose it everywhere.
fn link_missing(from: &Path, to: &Path) -> Result<(), String> {
    let Ok(rd) = std::fs::read_dir(from) else { return Ok(()) };
    std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
    for e in rd.flatten() {
        let src = e.path();
        let name = e.file_name();
        let dst = to.join(&name);
        if dst.exists() || std::fs::symlink_metadata(&src).is_ok_and(|m| m.file_type().is_symlink()) {
            continue;
        }
        if src.is_dir() {
            link_missing(&src, &dst)?;
        } else if std::fs::hard_link(&src, &dst).is_err() {
            std::fs::copy(&src, &dst).map_err(|e| format!("{}: {}", name.to_string_lossy(), e))?;
        }
    }
    Ok(())
}

fn sync(profile: &str, s: CommonShare, into_build: bool) -> Result<(), String> {
    let build = profile_dir(profile);
    let shared = common_dir();
    std::fs::create_dir_all(&shared).map_err(|e| e.to_string())?;
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if s.options {
        sync_options(&build.join(OPTIONS), &shared.join(OPTIONS), into_build, s.resourcepacks)?;
    }
    if s.servers {
        if into_build {
            servers_into_build(&build.join(SERVERS), &shared.join(SERVERS))?;
        } else {
            servers_into_shared(&build.join(SERVERS), &shared.join(SERVERS))?;
        }
    }
    for (on, dir) in [(s.resourcepacks, "resourcepacks"), (s.shaderpacks, "shaderpacks")] {
        if !on {
            continue;
        }
        if into_build {
            link_missing(&shared.join(dir), &build.join(dir))?;
        } else {
            link_missing(&build.join(dir), &shared.join(dir))?;
        }
    }
    Ok(())
}

/// Before the game starts: the build takes what other builds shared. A failure
/// costs only the shared settings, never the launch.
pub(crate) fn share_common_before_launch(profile: &str) {
    if let Some(s) = shares(profile) {
        if let Err(e) = sync(profile, s, true) {
            eprintln!("[common] {}: {}", profile, e);
        }
    }
}

/// Language codes were `ru_RU` until 1.11 and `ru_ru` after. A pre-1.11 game reads
/// `/lang/<code>.lang` as written and a lowercase region finds nothing: 1.3.1 dies on
/// start with an NPE in StringTranslate (TheAeron, 07.12.2026). The lowercase code
/// arrives from a newer build through the shared options, a copied options.txt or a
/// pack. A release older than 1.11 gets the region upper-cased before it starts.
fn lang_case_matters(game_version: &str) -> bool {
    let mut parts = game_version.split('.');
    let major = parts.next().and_then(|m| m.parse::<u32>().ok());
    // "8-pre1" of a pre-release still names minor 8.
    let minor = parts.next().and_then(|m| m.split(|c: char| !c.is_ascii_digit()).next()).and_then(|m| m.parse::<u32>().ok());
    matches!((major, minor), (Some(1), Some(minor)) if minor < 11)
}

fn legacy_lang(code: &str) -> Option<String> {
    let (lang, region) = code.split_once('_')?;
    let fixed = region.to_ascii_uppercase();
    (fixed != region && !lang.is_empty() && region.chars().all(|c| c.is_ascii_alphanumeric())).then(|| format!("{}_{}", lang, fixed))
}

fn legacy_lang_in(options: &Path) -> Result<bool, String> {
    let Some(mut opts) = read_opts(options) else { return Ok(false) };
    let mut changed = false;
    for (k, v) in opts.rows.iter_mut() {
        if k == "lang" {
            if let Some(fixed) = legacy_lang(v) {
                *v = fixed;
                changed = true;
            }
        }
    }
    if changed {
        write_bytes_atomic(options, &encode_options(&opts))?;
    }
    Ok(changed)
}

/// Before the game starts, after the shared options came in. Never stops the launch.
pub(crate) fn fit_lang_to_version(profile: &str, game_version: &str) {
    if !lang_case_matters(game_version) {
        return;
    }
    if let Err(e) = legacy_lang_in(&profile_dir(profile).join(OPTIONS)) {
        eprintln!("[lang] {}: {}", profile, e);
    }
}

pub(crate) fn share_common_after_exit(profile: &str) {
    if let Some(s) = shares(profile) {
        if let Err(e) = sync(profile, s, false) {
            eprintln!("[common] {}: {}", profile, e);
        }
    }
}

/// Turning a switch on: the first build seeds the shared copy with its own
/// settings; a build joining later takes the shared ones, and its servers and
/// packs are added to the shared copy rather than lost.
pub fn set_common_share(profile: &str, next: CommonShare) -> Result<CommonShare, String> {
    if !load_profiles().iter().any(|p| p.name == profile) {
        return Err("Сборка не найдена".into());
    }
    if !fps_boost_applicable(profile) {
        return Err("Настройки этой сборки подобрал автор — делить их с другими нельзя".into());
    }
    let before = common_share_state(profile);
    let fresh = CommonShare {
        options: next.options && !before.options,
        servers: next.servers && !before.servers,
        resourcepacks: next.resourcepacks && !before.resourcepacks,
        shaderpacks: next.shaderpacks && !before.shaderpacks,
    };
    if fresh != CommonShare::default() {
        let shared = common_dir();
        let build = profile_dir(profile);
        let seeded = |f: &str| shared.join(f).exists();
        if fresh.servers && seeded(SERVERS) {
            let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let _servers = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let mine = load_server_file(&build.join(SERVERS))?.unwrap_or_default();
            let theirs = load_server_file(&shared.join(SERVERS))?.unwrap_or_default();
            write_bytes_atomic(&shared.join(SERVERS), &write_servers(&union_servers(&theirs, &mine))?)?;
        }
        if fresh.options {
            // A snapshot from an earlier time this build shared: what the player changed while
            // the switch was off would go back as fresh changes.
            let _ = std::fs::remove_file(options_base(&build.join(OPTIONS)));
        }
        let first_out = CommonShare { options: fresh.options && !seeded(OPTIONS), servers: fresh.servers && !seeded(SERVERS), ..fresh };
        sync(profile, first_out, false)?;
        sync(profile, fresh, true)?;
    }
    let mut patch = serde_json::Map::new();
    patch.insert(KEY.into(), serde_json::to_value(next).unwrap_or(Value::Null));
    merge_settings(profile, patch);
    Ok(next)
}

#[cfg(test)]
mod tests {

    /// saved switches, launcher switch -> what the build shares.
    #[test]
    fn untouched_builds_follow_the_launcher_switch() {
        let none = serde_json::Value::Null;
        assert!(super::state_of(&none, true).options, "a build never set up shares options while the switch is on");
        assert!(!super::state_of(&none, false).options, "the switch off leaves it alone");
        assert!(!super::state_of(&none, true).servers, "only options follow the switch");
        let own = serde_json::json!({"options": false, "servers": true});
        assert!(!super::state_of(&own, true).options, "a build's own choice wins");
        assert!(super::state_of(&own, true).servers);
    }
    use super::*;

    /// TheAeron, 07.12.2026: 1.3.1 with `lang:ru_ru` crashed on start, `ru_RU` runs.
    #[test]
    fn old_releases_get_the_old_language_code() {
        for (v, old) in [("1.3.1", true), ("1.10.2", true), ("1.7.10", true), ("1.11", false), ("1.21.4", false), ("26.3", false), ("b1.7.3", false), ("12w30a", false), ("1.8-pre1", true)] {
            assert_eq!(lang_case_matters(v), old, "{v}");
        }
        assert_eq!(legacy_lang("ru_ru").as_deref(), Some("ru_RU"));
        assert_eq!(legacy_lang("en_us").as_deref(), Some("en_US"));
        assert_eq!(legacy_lang("ru_RU"), None, "already right");
        assert_eq!(legacy_lang("lolcat"), None);

        let dir = std::env::temp_dir().join(format!("millida-legacy-lang-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("options.txt");
        std::fs::write(&f, "music:1.0\nlang:ru_ru\nfov:0.0\n").unwrap();
        assert!(legacy_lang_in(&f).unwrap());
        let body = std::fs::read_to_string(&f).unwrap();
        assert!(body.contains("lang:ru_RU") && body.contains("music:1.0") && body.contains("fov:0.0"), "{body}");
        assert!(!legacy_lang_in(&f).unwrap(), "a second start changes nothing");
        assert!(!legacy_lang_in(&dir.join("none.txt")).unwrap(), "no file, nothing to do");
    }

    /// The game closed while the launcher was not watching: its options were not
    /// handed back, and the next start must not put the old shared ones over them.
    /// Only what that game changed goes back: the other keys of the shared copy
    /// may be newer, set by another build since.
    #[test]
    fn a_missed_exit_hands_back_only_what_the_game_changed() {
        let dir = std::env::temp_dir().join(format!("millida-common-missed-exit-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (build, shared) = (dir.join("options.txt"), dir.join("shared-options.txt"));
        let read = |p: &Path| std::fs::read_to_string(p).unwrap();
        std::fs::write(&shared, "renderDistance:8\nfov:0.5\n").unwrap();
        sync_options(&build, &shared, true, false).unwrap();
        assert!(read(&build).contains("renderDistance:8"), "the build takes the shared copy");
        // The game changes the render distance and closes unseen; another build changes fov meanwhile.
        std::fs::write(&build, "renderDistance:16\nfov:0.5\n").unwrap();
        std::fs::write(&shared, "renderDistance:8\nfov:0.9\n").unwrap();
        sync_options(&build, &shared, true, false).unwrap();
        assert!(read(&build).contains("renderDistance:16"), "the build keeps what the game wrote last");
        assert!(read(&shared).contains("renderDistance:16"), "and the shared copy learns it");
        assert!(read(&shared).contains("fov:0.9") && read(&build).contains("fov:0.9"), "another build's newer fov is not overwritten");
        // Nothing changed in the game: the shared copy wins whatever the file times say.
        std::fs::write(&shared, "renderDistance:12\nfov:0.9\n").unwrap();
        sync_options(&build, &shared, true, false).unwrap();
        assert!(read(&build).contains("renderDistance:12"));
        // A normal exit gives back only the changed keys too.
        std::fs::write(&build, "renderDistance:12\nfov:0.7\n").unwrap();
        std::fs::write(&shared, "renderDistance:6\nfov:0.9\n").unwrap();
        sync_options(&build, &shared, false, false).unwrap();
        assert!(read(&shared).contains("fov:0.7") && read(&shared).contains("renderDistance:6"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Chat 39827 and 39873 (10.12.2026), 41622 (19.12.2026): resource packs switched themselves off
    /// after another build was played. Two builds are played in turn, each with a pack of its own.
    #[test]
    fn a_pack_list_stays_with_the_build_that_has_the_packs() {
        // (packs shared too, pack line of the second build, pack line of the first one after both were played, why)
        let cases = [
            (false, "resourcePacks:[\"file/Second.zip\"]", "resourcePacks:[\"file/First.zip\"]", "only the options are shared: each build keeps its own packs"),
            (true, "resourcePacks:[\"file/First.zip\"]", "resourcePacks:[\"file/First.zip\"]", "the packs themselves are shared: the choice goes with them"),
        ];
        for (n, (packs_shared, second_packs, first_packs, why)) in cases.into_iter().enumerate() {
            let dir = std::env::temp_dir().join(format!("millida-common-pack-list-{}-{}", n, std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            for d in ["first", "second", "shared"] {
                std::fs::create_dir_all(dir.join(d)).unwrap();
            }
            let file = |d: &str| dir.join(d).join(OPTIONS);
            let read = |d: &str| std::fs::read_to_string(file(d)).unwrap();
            std::fs::write(file("first"), "fov:0.5\nresourcePacks:[\"file/First.zip\"]\n").unwrap();
            std::fs::write(file("second"), "fov:0.1\nresourcePacks:[\"file/Second.zip\"]\n").unwrap();
            sync_options(&file("first"), &file("shared"), false, packs_shared).unwrap();
            sync_options(&file("second"), &file("shared"), true, packs_shared).unwrap();
            assert!(read("second").contains("fov:0.5"), "a plain setting still travels: {why}");
            assert!(read("second").contains(second_packs), "{why}: {}", read("second"));
            sync_options(&file("second"), &file("shared"), false, packs_shared).unwrap();
            sync_options(&file("first"), &file("shared"), true, packs_shared).unwrap();
            assert!(read("first").contains(first_packs), "{why}: {}", read("first"));
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    /// The first build, the second one, the first again, and what the game does to a list on the way:
    /// it throws out the files it does not have and writes the list back.
    #[test]
    fn packs_stay_on_after_a_visit_to_another_build() {
        let dir = std::env::temp_dir().join(format!("millida-common-visit-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let shared = dir.join("shared").join(OPTIONS);
        std::fs::create_dir_all(dir.join("shared")).unwrap();
        for (build, packs) in [("first", ["Titles.zip", "Fresh.zip"]), ("second", ["Own.zip", "Fresh.zip"])] {
            std::fs::create_dir_all(dir.join(build).join("resourcepacks")).unwrap();
            for p in packs {
                std::fs::write(dir.join(build).join("resourcepacks").join(p), "").unwrap();
            }
        }
        let first = "resourcePacks:[\"vanilla\",\"file/Titles.zip\",\"file/Fresh.zip\"]";
        let second = "resourcePacks:[\"vanilla\",\"file/Own.zip\"]";
        std::fs::write(dir.join("first").join(OPTIONS), format!("fov:0.5\n{first}\n")).unwrap();
        std::fs::write(dir.join("second").join(OPTIONS), format!("fov:0.1\n{second}\n")).unwrap();
        // A list another build left there before the fix.
        std::fs::write(&shared, "fov:0.9\nresourcePacks:[]\n").unwrap();
        let play = |build: &str| {
            let own = dir.join(build).join(OPTIONS);
            sync_options(&own, &shared, true, false).unwrap();
            let mut opts = read_opts(&own).unwrap();
            for (_, value) in opts.rows.iter_mut().filter(|(k, _)| k == "resourcePacks") {
                let mut on: Vec<String> = serde_json::from_str(value).unwrap();
                on.retain(|e| e.strip_prefix("file/").is_none_or(|n| dir.join(build).join("resourcepacks").join(n).exists()));
                *value = serde_json::to_string(&on).unwrap();
            }
            std::fs::write(&own, encode_options(&opts)).unwrap();
            sync_options(&own, &shared, false, false).unwrap();
            std::fs::read_to_string(&own).unwrap()
        };
        for (build, want) in [("first", first), ("second", second), ("first", first), ("second", second), ("first", first)] {
            let got = play(build);
            assert!(got.contains(want), "{build}: {got}");
            assert!(got.contains("fov:0.9"), "a plain setting still travels: {got}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A shared copy written before the fix still carries a list of another build.
    #[test]
    fn an_old_shared_pack_list_is_not_handed_out() {
        let shared = rows(&[("fov", "0.5"), ("resourcePacks", "[]"), ("incompatibleResourcePacks", "[]")]);
        assert_eq!(travelling(&shared, false), rows(&[("fov", "0.5")]));
        assert_eq!(travelling(&shared, true), shared);
    }

    fn rows(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    fn get<'a>(r: &'a [(String, String)], k: &str) -> Option<&'a str> {
        r.iter().find(|(a, _)| a == k).map(|(_, v)| v.as_str())
    }

    /// shared options -> what a 1.12 build takes. A binding in the other
    /// format or the file's own version would break the old game.
    #[test]
    fn an_old_build_takes_only_what_it_can_read() {
        let mut build = rows(&[("version", "1343"), ("key_key.jump", "57"), ("fov", "0.0")]);
        let shared = rows(&[("version", "3955"), ("key_key.jump", "key.keyboard.space"), ("fov", "0.5"), ("lang", "ru_ru"), ("key_key.new", "key.keyboard.x")]);
        options_into_build(&mut build, &shared);
        assert_eq!(get(&build, "version"), Some("1343"), "the file format stays the build's");
        assert_eq!(get(&build, "key_key.jump"), Some("57"), "a named binding must not land in a numeric-binding game");
        assert_eq!(get(&build, "fov"), Some("0.5"), "a plain setting is shared");
        assert_eq!(get(&build, "lang"), Some("ru_ru"), "a key the build lacked is added");
        assert_eq!(get(&build, "key_key.new"), None, "a binding the build never had is left to the game");
    }

    /// The shared copy keeps every version's keys and the newest value.
    #[test]
    fn the_shared_copy_collects_from_every_build() {
        let mut shared = rows(&[("version", "3955"), ("key_key.jump", "key.keyboard.space"), ("fov", "0.5")]);
        options_into_shared(&mut shared, &rows(&[("version", "1343"), ("key_key.jump", "57"), ("fov", "0.9")]), None);
        assert_eq!(get(&shared, "version"), Some("3955"), "version is never copied");
        assert_eq!(get(&shared, "fov"), Some("0.9"), "the last closed build wins");
        assert_eq!(get(&shared, "key_key.jump"), Some("57"), "bindings are kept as written; builds filter them on the way in");
    }

    #[test]
    fn a_shared_server_list_keeps_its_order_and_adds_only_new_addresses() {
        let s = |n: &str, ip: &str| ServerRecord::new(n, ip);
        let out = union_servers(&[s("A", "a.net"), s("B", "b.net")], &[s("B2", "b.net"), s("C", "c.net")]);
        let ips: Vec<&str> = out.iter().map(|x| x.ip.as_str()).collect();
        assert_eq!(ips, vec!["a.net", "b.net", "c.net"], "one entry per address, the first list first");
        assert_eq!(out[1].name, "B", "the first list's name for a shared address wins");
    }
}
