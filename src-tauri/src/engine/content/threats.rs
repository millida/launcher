// Mod files known to be harmful never start. Right before the game process the files in `mods/` are compared with a list of
// sha1 sums: the one built in here and the one the Millida server keeps (launcher/mod-blocklist). A match is moved out of the
// build into the launcher's quarantine folder, not deleted, and the launch is refused until the player has read the warning.
//
// Only the sum decides, never a name: a false alarm would cost a player a mod. The size is looked at first, so a build
// without such a file costs one directory listing and no reading at all. Where the server names a file without its size,
// the sums of the build's mods are noted in the background of the launch and answer from then on. The launch waits
// neither for that nor for the network: the copy of the list on the disk (or the built-in one) answers.
use super::localmeta::{file_stamp, read_file_meta};
use super::safety::{blocklist_cache, blocklist_url, now_secs};
use crate::engine::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

/// Files that fetch foreign code and run it in the game's process: sha1 and size.
const BUILT_IN: [(&str, u64); 3] = [
    ("571610335a2f154cb14d7e6a8d33b45a1224a56e", 892_522),
    ("9199cf8e72fb25e4e925de9a527d8d3090b2c710", 894_169),
    ("92a5b9cbace3848da3f94459888919cce9504635", 904_178),
];

const LIST_TTL: Duration = Duration::from_secs(30 * 60);
/// Old Forge keeps jars in `mods/1.12.2/`, some packs one folder deeper.
const DEPTH: u8 = 3;
/// The sums noted so far are saved after this many files: a launch that overtakes the reading uses what is there.
const NOTE_EVERY: usize = 32;

/// The sums to look for. `sizeless`: the server named a file whose size nobody knows.
#[derive(Default)]
struct Wanted {
    sums: HashSet<String>,
    sizes: HashSet<u64>,
    sizeless: bool,
}

impl Wanted {
    fn built_in() -> Wanted {
        let mut w = Wanted::default();
        for (sha1, size) in BUILT_IN {
            w.sums.insert(sha1.to_string());
            w.sizes.insert(size);
        }
        w
    }

    fn with_list(mut self, list: &Value) -> Wanted {
        for item in list["items"].as_array().into_iter().flatten() {
            let Some(sha1) = item["sha1"].as_str().map(str::to_ascii_lowercase) else { continue };
            if sha1.len() != 40 || !sha1.bytes().all(|b| b.is_ascii_hexdigit()) || !self.sums.insert(sha1) {
                continue;
            }
            match item["size"].as_u64() {
                Some(size) => {
                    self.sizes.insert(size);
                }
                None => self.sizeless = true,
            }
        }
        self
    }
}

/// The reasons shown by the mod check window for the files of the built-in list.
pub(super) fn built_in_reasons() -> HashMap<String, String> {
    BUILT_IN.iter().map(|(sha1, _)| (sha1.to_string(), "Файл в списке вредоносных".to_string())).collect()
}

fn wanted_now() -> Wanted {
    let list = std::fs::read(blocklist_cache()).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).unwrap_or_default();
    Wanted::built_in().with_list(&list)
}

/// The start of a launch: asks the server for its list once in a while and, for the files it names without a size, notes
/// the sums of the build's mods. Both go on by themselves.
pub(crate) fn prepare_threat_check(profile: &str) {
    let cache = blocklist_cache();
    if !copy_is_fresh(&cache, LIST_TTL) {
        refresh_in_background(&blocklist_url(), &cache);
    }
    let profile = profile.to_string();
    drop(tauri::async_runtime::spawn_blocking(move || {
        if wanted_now().sizeless {
            note_build(&profile);
        }
    }));
}

fn files_under(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let Ok(kind) = e.file_type() else { continue };
        if kind.is_dir() {
            if depth > 1 {
                files_under(&e.path(), depth - 1, out);
            }
        } else {
            out.push(e.path());
        }
    }
}

/// Sums of files read before, `path|size|mtime` → sha1.
type Memo = HashMap<String, String>;

fn memo_file(profile: &str) -> PathBuf {
    profile_dir(profile).join("millida-threat-scan.json")
}

fn memo_of(profile: &str) -> Memo {
    std::fs::read(memo_file(profile)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// Every file of `mods` with its key in the memo and its size.
fn keyed(mods: &Path) -> Vec<(PathBuf, String, u64)> {
    let mut files = vec![];
    files_under(mods, DEPTH, &mut files);
    let key = |path: &Path, size: u64, mtime: u64| format!("{}|{}|{}", path.strip_prefix(mods).unwrap_or(path).to_string_lossy(), size, mtime);
    files
        .into_iter()
        .map(|path| {
            let (size, mtime) = file_stamp(&path);
            let key = key(&path, size, mtime);
            (path, key, size)
        })
        .collect()
}

/// Reads the files `memo` does not know, one after another: the game is starting on the same disk. Entries of files that
/// are gone are dropped. Returns how many were read.
fn note_sums(mods: &Path, memo: &mut Memo, mut save: impl FnMut(&Memo)) -> usize {
    let files = keyed(mods);
    let present: HashSet<&String> = files.iter().map(|(_, key, _)| key).collect();
    memo.retain(|key, _| present.contains(key));
    let mut read = 0;
    for (path, key, _) in &files {
        if memo.contains_key(key) {
            continue;
        }
        if let Some(sha1) = file_sha1(path) {
            memo.insert(key.clone(), sha1);
            read += 1;
            if read % NOTE_EVERY == 0 {
                save(memo);
            }
        }
    }
    if read % NOTE_EVERY != 0 {
        save(memo);
    }
    read
}

/// Builds whose sums are being noted right now.
static NOTING: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn note_build(profile: &str) {
    {
        let mut busy = NOTING.lock().unwrap_or_else(|e| e.into_inner());
        if busy.iter().any(|p| p == profile) {
            return;
        }
        busy.push(profile.to_string());
    }
    let file = memo_file(profile);
    note_sums(&profile_dir(profile).join("mods"), &mut memo_of(profile), |memo| write_json_quiet(&file, memo));
    NOTING.lock().unwrap_or_else(|e| e.into_inner()).retain(|p| p != profile);
}

#[derive(Debug, PartialEq, Eq)]
struct Found {
    path: PathBuf,
    sha1: String,
}

/// The harmful files among `mods`, and how many files had to be read to tell. Only a file of a wanted size, or one whose
/// noted sum is wanted, is read: what it is must not rest on a note lying next to it.
fn look(mods: &Path, wanted: &Wanted, memo: &Memo) -> (Vec<Found>, usize) {
    let mut found = vec![];
    let mut read = 0;
    for (path, key, size) in keyed(mods) {
        if !wanted.sizes.contains(&size) && !memo.get(&key).is_some_and(|sha1| wanted.sums.contains(sha1)) {
            continue;
        }
        read += 1;
        match file_sha1(&path) {
            Some(sha1) if wanted.sums.contains(&sha1) => found.push(Found { path, sha1 }),
            Some(_) => {}
            None => eprintln!("[threats] {} could not be read", path.display()),
        }
    }
    (found, read)
}

/// A harmful file taken out of a build. The launch is refused until the player has read about it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
struct Notice {
    profile: String,
    name: String,
    sha1: String,
    at: u64,
    read: bool,
}

static NOTICES: Mutex<()> = Mutex::new(());

fn quarantine_folder() -> PathBuf {
    data_dir().join("quarantine")
}

fn notices_in(folder: &Path) -> Vec<Notice> {
    std::fs::read(folder.join("notices.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// The name says what it is and no loader opens it.
fn move_out(path: &Path, sha1: &str, folder: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(folder)?;
    let to = folder.join(format!("{sha1}.virus"));
    if std::fs::rename(path, &to).is_ok() {
        return Ok(());
    }
    // The build is on another disk.
    std::fs::copy(path, &to)?;
    std::fs::remove_file(path)
}

fn refusal(names: &[String]) -> String {
    match names {
        [one] => format!("В моде «{}» нашли вирус. Мод убран из сборки, игра не запущена", one),
        many => format!("В модах «{}» нашли вирус. Моды убраны из сборки, игра не запущена", many.join("», «")),
    }
}

/// Moves the found files out and refuses the launch while a warning of this build is unread. A file the player was already
/// told about (a pack update brought it back) is moved out again without another refusal.
fn settle(profile: &str, found: Vec<Found>, folder: &Path, mut name_of: impl FnMut(&Found) -> String) -> Result<(), String> {
    let _one = NOTICES.lock().unwrap_or_else(|e| e.into_inner());
    let mut notices = notices_in(folder);
    let before = notices.clone();
    let mut stuck = None;
    for f in &found {
        let name = name_of(f);
        if let Err(e) = move_out(&f.path, &f.sha1, folder) {
            eprintln!("[threats] {} was not moved out: {e}", f.path.display());
            let file = f.path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            stuck = Some(format!("В моде «{}» нашли вирус, а убрать его не вышло. Удали файл {} из папки mods", name, file));
        }
        eprintln!("[threats] {} ({}) is on the list of harmful files", f.path.display(), f.sha1);
        if !notices.iter().any(|n| n.profile == profile && n.sha1 == f.sha1) {
            notices.push(Notice { profile: profile.to_string(), name, sha1: f.sha1.clone(), at: now_secs(), read: false });
        }
    }
    if notices != before {
        write_json_quiet(&folder.join("notices.json"), &notices);
    }
    if let Some(text) = stuck {
        return Err(text);
    }
    let names: Vec<String> = notices.iter().filter(|n| n.profile == profile && !n.read).map(|n| n.name.clone()).collect();
    if names.is_empty() {
        Ok(())
    } else {
        Err(refusal(&names))
    }
}

fn mark_read(profile: &str, folder: &Path) -> Result<(), String> {
    let _one = NOTICES.lock().unwrap_or_else(|e| e.into_inner());
    let mut notices = notices_in(folder);
    if !notices.iter().any(|n| n.profile == profile && !n.read) {
        return Ok(());
    }
    notices.iter_mut().filter(|n| n.profile == profile).for_each(|n| n.read = true);
    write_json_atomic(&folder.join("notices.json"), &notices)
}

/// The build whose launch was refused last: the window shows the refusal without knowing where it came from.
static REFUSED: Mutex<String> = Mutex::new(String::new());

/// The player has read the warning on the screen: that build may start again.
pub fn threats_read() -> Result<(), String> {
    let profile = REFUSED.lock().unwrap_or_else(|e| e.into_inner()).clone();
    mark_read(&profile, &quarantine_folder())
}

/// The title the player knows the mod by, and its entry out of the build's list: a file that is gone must not come back
/// as «missing».
fn strike_off(profile: &str, path: &Path) -> String {
    let raw = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let file = raw.strip_suffix(".disabled").unwrap_or(&raw).to_string();
    let listed = load_content_manifest(profile).into_iter().find(|e| e.kind == "mod" && e.file_name == file).map(|e| e.title);
    let own = read_file_meta(path, "mod", &file);
    manifest_remove(profile, "mod", &file);
    named(listed.filter(|t| !t.is_empty()).unwrap_or(own.title), &own.version, file)
}

/// With the version: an honest mod may carry the same title, and only this file of it is the harmful one.
fn named(title: String, version: &str, file: String) -> String {
    match (title.is_empty(), version.is_empty() || title.contains(version)) {
        (true, _) => file,
        (false, true) => title,
        (false, false) => format!("{title} {version}"),
    }
}

/// The last step before the game process: whatever puts files into the build has finished by now.
pub(crate) async fn refuse_known_threats(profile: &str) -> Result<(), String> {
    let profile = profile.to_string();
    let checked = tauri::async_runtime::spawn_blocking(move || {
        let wanted = wanted_now();
        let memo = if wanted.sizeless { memo_of(&profile) } else { Memo::new() };
        let (found, _) = look(&profile_dir(&profile).join("mods"), &wanted, &memo);
        let settled = settle(&profile, found, &quarantine_folder(), |f| strike_off(&profile, &f.path));
        if settled.is_err() {
            *REFUSED.lock().unwrap_or_else(|e| e.into_inner()) = profile;
        }
        settled
    })
    .await;
    // A check that fell over says nothing about the build, so it does not hold the game back.
    checked.unwrap_or_else(|e| {
        eprintln!("[threats] the check did not finish: {e}");
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Dir(PathBuf);

    impl Dir {
        fn new(name: &str) -> Dir {
            let dir = std::env::temp_dir().join(format!("millida-threats-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("mods")).unwrap();
            Dir(dir)
        }

        fn mods(&self) -> PathBuf {
            self.0.join("mods")
        }

        fn put(&self, file: &str, body: &[u8]) -> PathBuf {
            let path = self.mods().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, body).unwrap();
            path
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn sum(body: &[u8]) -> String {
        use sha1::Digest;
        sha1::Sha1::digest(body).iter().map(|b| format!("{b:02x}")).collect()
    }

    const BAD: &[u8] = b"fetches foreign code";

    fn wanted(size: Option<u64>) -> Wanted {
        let mut item = json!({ "sha1": sum(BAD).to_uppercase(), "reason": "r" });
        if let Some(size) = size {
            item["size"] = json!(size);
        }
        Wanted::default().with_list(&json!({ "items": [item] }))
    }

    fn names(found: &[Found]) -> Vec<String> {
        let mut out: Vec<String> = found.iter().map(|f| f.path.file_name().unwrap().to_string_lossy().to_string()).collect();
        out.sort();
        out
    }

    #[test]
    fn only_the_sum_decides_whatever_the_file_is_called() {
        let d = Dir::new("sum");
        d.put("innocent-name.jar", BAD);
        d.put("switched-off.jar.disabled", BAD);
        d.put("1.12.2/deep.jar", BAD);
        d.put("same-size.jar", &vec![b'x'; BAD.len()]);
        d.put("other.jar", b"a mod");
        let (found, read) = look(&d.mods(), &wanted(Some(BAD.len() as u64)), &Memo::new());
        assert_eq!(names(&found), ["deep.jar", "innocent-name.jar", "switched-off.jar.disabled"]);
        assert_eq!(read, 4, "a file of another size is not read");
    }

    #[test]
    fn a_big_build_without_such_a_file_is_not_read_at_all() {
        let d = Dir::new("big");
        for i in 0..300 {
            d.put(&format!("mod-{i}.jar"), format!("mod number {i}").as_bytes());
        }
        let started = std::time::Instant::now();
        let (found, read) = look(&d.mods(), &Wanted::built_in(), &Memo::new());
        assert!(found.is_empty());
        assert_eq!(read, 0);
        assert!(started.elapsed() < Duration::from_millis(200), "{:?}", started.elapsed());
    }

    #[test]
    fn a_file_named_without_a_size_never_holds_the_launch() {
        let d = Dir::new("memo");
        for i in 0..70 {
            d.put(&format!("mod-{i}.jar"), format!("mod number {i}").as_bytes());
        }
        d.put("c.jar", BAD);
        let mut memo = Memo::new();
        assert_eq!(look(&d.mods(), &wanted(None), &memo), (vec![], 0), "nothing is noted yet: the launch does not read");

        let mut saved = 0;
        assert_eq!(note_sums(&d.mods(), &mut memo, |_| saved += 1), 71);
        assert_eq!(saved, 3, "a launch that overtakes the reading finds a part of the notes");
        let (found, read) = look(&d.mods(), &wanted(None), &memo);
        assert_eq!((names(&found), read), (vec!["c.jar".to_string()], 1), "only the match is read again");

        std::fs::remove_file(d.mods().join("c.jar")).unwrap();
        assert_eq!(note_sums(&d.mods(), &mut memo, |_| {}), 0, "nothing changed since");
        assert_eq!(memo.len(), 70, "a file that is gone leaves no note");
    }

    #[test]
    fn a_note_alone_does_not_condemn_a_file() {
        let d = Dir::new("note");
        d.put("a.jar", b"an honest mod");
        let (_, key, _) = keyed(&d.mods()).remove(0);
        let memo = Memo::from([(key, sum(BAD))]);
        assert_eq!(look(&d.mods(), &wanted(None), &memo), (vec![], 1));
    }

    #[test]
    fn the_launch_is_refused_until_the_warning_is_read_and_the_file_is_kept() {
        let d = Dir::new("refuse");
        let folder = d.0.join("quarantine");
        let path = d.put("mod.jar", BAD);
        let hit = || vec![Found { path: path.clone(), sha1: sum(BAD) }];
        let title = |_: &Found| "Nice Mod".to_string();

        let refused = settle("A", hit(), &folder, title).unwrap_err();
        assert_eq!(refused, "В моде «Nice Mod» нашли вирус. Мод убран из сборки, игра не запущена");
        assert!(!path.exists());
        assert_eq!(std::fs::read(folder.join(format!("{}.virus", sum(BAD)))).unwrap(), BAD, "moved, not deleted");
        assert_eq!(settle("A", vec![], &folder, title).unwrap_err(), refused, "still unread");
        assert_eq!(settle("B", vec![], &folder, title), Ok(()), "another build is not held back");

        mark_read("A", &folder).unwrap();
        assert_eq!(settle("A", vec![], &folder, title), Ok(()));
        // A pack update brought the same file back: out again, but the player already knows.
        std::fs::write(&path, BAD).unwrap();
        assert_eq!(settle("A", hit(), &folder, title), Ok(()));
        assert!(!path.exists());
    }

    #[test]
    fn a_broken_answer_of_the_server_leaves_the_built_in_list() {
        for list in [Value::Null, json!({}), json!({ "items": "no" }), json!({ "items": [{ "sha1": 5 }, { "sha1": "short" }, {}] })] {
            let w = Wanted::built_in().with_list(&list);
            assert_eq!((w.sums.len(), w.sizeless), (BUILT_IN.len(), false), "{list}");
        }
        let known = Wanted::built_in().with_list(&json!({ "items": [{ "sha1": BUILT_IN[0].0 }] }));
        assert!(!known.sizeless, "the size of a built-in file is known");
    }

    #[test]
    fn the_warning_names_the_version_of_the_file() {
        let cases = [
            ("Nice Mod", "1.2.1+1.21.11", "Nice Mod 1.2.1+1.21.11"),
            ("Nice Mod 1.2.1", "1.2.1", "Nice Mod 1.2.1"),
            ("Nice Mod", "", "Nice Mod"),
            ("", "1.2.1", "nice.jar"),
        ];
        for (title, version, want) in cases {
            assert_eq!(named(title.to_string(), version, "nice.jar".to_string()), want);
        }
    }

    #[test]
    fn several_mods_are_named_together() {
        let d = Dir::new("many");
        let folder = d.0.join("quarantine");
        let found = vec![Found { path: d.put("a.jar", b"1"), sha1: sum(b"1") }, Found { path: d.put("b.jar", b"2"), sha1: sum(b"2") }];
        let refused = settle("A", found, &folder, |f| f.path.file_stem().unwrap().to_string_lossy().to_string()).unwrap_err();
        assert_eq!(refused, "В модах «a», «b» нашли вирус. Моды убраны из сборки, игра не запущена");
    }
}
