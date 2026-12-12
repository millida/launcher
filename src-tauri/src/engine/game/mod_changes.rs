// Mod changes the in-game mod manager queued in <build>/millida/mod-changes.json: applied to mods/ before
// every launch of the build, and after a clean exit that asked for it the same build starts again at once.
// Touches only that file and the mods/ folder of the build, through the same calls as the launcher's mod list.
use super::account_switch::{last_launch, LaunchedAs};
use super::launch::{install_and_launch_into, quick_play_supported, QuickTarget};
use super::pipeline::AuthSource;
use crate::engine::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

const VERSION: u64 = 1;
const DISABLED: &str = ".disabled";
const RELAUNCH_MAX_AGE_MS: i64 = 2 * 60 * 1000;
// The game and the launcher read one clock, but a clock corrected between the click and the exit
// must not cancel the relaunch the player asked for.
const RELAUNCH_MAX_AHEAD_MS: i64 = 60 * 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum OpKind {
    Enable,
    Disable,
    Remove,
}

impl OpKind {
    fn parse(raw: &str) -> Option<OpKind> {
        match raw {
            "enable" => Some(OpKind::Enable),
            "disable" => Some(OpKind::Disable),
            "remove" => Some(OpKind::Remove),
            _ => None,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            OpKind::Enable => "enable",
            OpKind::Disable => "disable",
            OpKind::Remove => "remove",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Op {
    kind: OpKind,
    /// The file in mods/ as the mod named it.
    file: String,
    /// The same file without `.disabled`: the name the launcher's mod list knows it by.
    base: String,
}

impl Op {
    fn to_json(&self) -> Value {
        json!({ "op": self.kind.as_str(), "file": self.file })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Join {
    Server(String),
    World(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Relaunch {
    at: Option<i64>,
    join: Option<Join>,
}

#[derive(Debug)]
struct Changes {
    ops: Vec<Op>,
    relaunch: Option<Relaunch>,
}

#[derive(Debug)]
enum Queue {
    Absent,
    /// A file this launcher does not understand: it is left as it is for a launcher that does.
    Foreign(String),
    Ready(Changes),
}

fn queue_file(game_dir: &Path) -> PathBuf {
    game_dir.join("millida").join("mod-changes.json")
}

fn mods_dir(game_dir: &Path) -> PathBuf {
    game_dir.join(content_dir("mod"))
}

fn plain_name(name: &str) -> Result<String, String> {
    let checked = safe_file_name(name)?;
    if checked != name {
        return Err(format!("{:?}: spaces around the name", name));
    }
    Ok(checked)
}

fn check_op(kind: &str, file: &str) -> Result<Op, String> {
    let kind = OpKind::parse(kind).ok_or_else(|| format!("unknown op {:?}", kind))?;
    let file = plain_name(file)?;
    let base = match (kind, file.strip_suffix(DISABLED)) {
        (OpKind::Enable, None) => return Err(format!("{:?}: only a .disabled file can be enabled", file)),
        (OpKind::Disable, Some(_)) => return Err(format!("{:?}: the file is already disabled", file)),
        (_, Some(base)) => base.to_string(),
        (_, None) => file.clone(),
    };
    plain_name(&base)?;
    Ok(Op { kind, file, base })
}

fn parse_op(raw: &Value) -> Result<Op, String> {
    let kind = raw["op"].as_str().ok_or("no op field")?;
    let file = raw["file"].as_str().ok_or("no file field")?;
    check_op(kind, file)
}

fn parse_join(raw: &Value) -> Option<Join> {
    match raw["type"].as_str() {
        Some("server") => raw["address"].as_str().map(|a| Join::Server(a.to_string())),
        Some("world") => raw["name"].as_str().map(|n| Join::World(n.to_string())),
        _ => None,
    }
}

fn parse_queue(text: &str) -> Queue {
    let root: Value = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(e) => return Queue::Foreign(format!("not JSON: {}", e)),
    };
    match root["v"].as_u64() {
        Some(VERSION) => {}
        other => return Queue::Foreign(format!("version {:?}", other)),
    }
    let mut ops = Vec::new();
    for raw in root["ops"].as_array().map(Vec::as_slice).unwrap_or_default() {
        match parse_op(raw) {
            Ok(op) => ops.push(op),
            Err(why) => eprintln!("[mod-changes] operation skipped: {}", why),
        }
    }
    let relaunch = root["relaunch"]
        .as_object()
        .map(|r| Relaunch { at: r.get("at").and_then(Value::as_i64), join: r.get("join").and_then(parse_join) });
    Queue::Ready(Changes { ops, relaunch })
}

fn read_queue(game_dir: &Path) -> Queue {
    let path = queue_file(game_dir);
    match std::fs::read_to_string(&path) {
        Ok(text) => parse_queue(&text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Queue::Absent,
        Err(e) => Queue::Foreign(format!("unreadable: {}", e)),
    }
}

/// The file the op acts on exists in mods/; a missing one is a change already made or never needed.
fn op_target_present(mods: &Path, op: &Op) -> bool {
    safe_child(mods, &op.file).is_ok_and(|p| p.is_file())
}

/// Applies the ops and leaves only the failed ones queued, so they are tried again at the next launch.
/// True when the queue is consumed: removed, or rewritten without its relaunch request.
fn apply_ops(game_dir: &Path, ops: &[Op], act: &mut dyn FnMut(&Op) -> Result<(), String>) -> bool {
    let mods = mods_dir(game_dir);
    let mut failed = Vec::new();
    for op in ops {
        if !op_target_present(&mods, op) {
            continue;
        }
        if let Err(e) = act(op) {
            eprintln!("[mod-changes] {} {}: {}", op.kind.as_str(), op.file, e);
            failed.push(op.to_json());
        }
    }
    let path = queue_file(game_dir);
    let done = if failed.is_empty() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())
    } else {
        write_json_atomic(&path, &json!({ "v": VERSION, "relaunch": Value::Null, "ops": failed }))
    };
    match done {
        Ok(()) => true,
        Err(e) => {
            eprintln!("[mod-changes] queue not updated: {}", e);
            false
        }
    }
}

/// The launcher's own mod list does the change, so its view of the build stays the same as after a click.
fn launcher_act(profile: &str) -> impl FnMut(&Op) -> Result<(), String> + '_ {
    move |op: &Op| match op.kind {
        OpKind::Enable => toggle_content(profile, "mod", &op.base, true),
        OpKind::Disable => toggle_content(profile, "mod", &op.base, false),
        OpKind::Remove => delete_content_user(profile, "mod", &op.base),
    }
}

/// Before a launch of the build: what the mod manager queued goes into mods/.
pub(crate) fn apply_queued_mod_changes(profile: &str) {
    let game_dir = profile_dir(profile);
    match read_queue(&game_dir) {
        Queue::Absent => {}
        Queue::Foreign(why) => eprintln!("[mod-changes] left untouched ({})", why),
        Queue::Ready(changes) => {
            apply_ops(&game_dir, &changes.ops, &mut launcher_act(profile));
        }
    }
}

fn relaunch_fresh(at: i64, now: i64) -> bool {
    let age = now.saturating_sub(at);
    (-RELAUNCH_MAX_AHEAD_MS..=RELAUNCH_MAX_AGE_MS).contains(&age)
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

/// Where the relaunched game opens: the server as the shortcuts pass it (old versions get `--server`
/// from the same place), a world only where Quick Play exists and the save is really there.
fn quick_target(join: Option<&Join>, mc_version: &str, saves: &Path) -> QuickTarget {
    match join {
        Some(Join::Server(addr)) => {
            let addr = addr.trim();
            if cmdline_text_ok(addr, 255) && !addr.starts_with('-') {
                QuickTarget { world: None, server: Some(addr.to_string()) }
            } else {
                QuickTarget::default()
            }
        }
        Some(Join::World(name)) => {
            let usable = quick_play_supported(mc_version)
                && cmdline_text_ok(name, 128)
                && plain_name(name).is_ok()
                && safe_child(saves, name).is_ok_and(|p| p.is_dir());
            QuickTarget { world: if usable { Some(name.clone()) } else { None }, server: None }
        }
        None => QuickTarget::default(),
    }
}

/// After a clean exit of the build: when the mod manager asked for a quick relaunch a moment ago, its
/// changes are applied and the build starts again as the player started it.
pub(crate) fn relaunch_for_mod_changes(app: &AppHandle, profile: &str) {
    let game_dir = profile_dir(profile);
    let changes = match read_queue(&game_dir) {
        Queue::Ready(changes) => changes,
        Queue::Absent => return,
        Queue::Foreign(why) => {
            eprintln!("[mod-changes] left untouched ({})", why);
            return;
        }
    };
    let Some(relaunch) = changes.relaunch.as_ref() else { return };
    if !relaunch.at.is_some_and(|at| relaunch_fresh(at, now_ms())) {
        return;
    }
    let Some(last) = last_launch(profile) else { return };
    let LaunchedAs::Window(account) = last.account.clone() else { return };
    if !apply_ops(&game_dir, &changes.ops, &mut launcher_act(profile)) {
        return;
    }
    let mc_version = load_profiles()
        .into_iter()
        .find(|p| p.name == profile)
        .map(|p| p.version)
        .unwrap_or_else(|| last.version_id.clone());
    let quick = quick_target(relaunch.join.as_ref(), &mc_version, &game_dir.join(content_dir("world")));
    let account_id = account.as_ref().and_then(|a| a.account_id.clone()).unwrap_or_default();
    let (app, profile) = (app.clone(), profile.to_string());
    tauri::async_runtime::spawn(async move {
        let started = begin_launch()
            .run(install_and_launch_into(
                app.clone(),
                last.version_id,
                last.nick,
                last.with_fabric,
                last.ram_mb,
                profile.clone(),
                AuthSource::Account(account),
                quick,
            ))
            .await;
        // The window learns of a game the core started on its own the way it does after an account switch.
        match started {
            Ok(_) => crate::background::emit_main(&app, "accounts:switched", json!({ "profile": profile, "id": account_id })),
            Err(e) => crate::background::emit_main(&app, "accounts:switch-failed", json!({ "profile": profile, "error": e })),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempBuild(PathBuf);

    impl TempBuild {
        fn new(tag: &str) -> TempBuild {
            let dir = std::env::temp_dir().join(format!("millida-mod-changes-{}-{}", tag, std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("mods")).expect("mods dir");
            std::fs::create_dir_all(dir.join("millida")).expect("millida dir");
            TempBuild(dir)
        }

        fn mod_file(&self, name: &str) -> PathBuf {
            self.0.join("mods").join(name)
        }

        fn put(&self, name: &str) {
            std::fs::write(self.mod_file(name), b"jar").expect("mod file");
        }

        fn queue(&self, body: &Value) {
            std::fs::write(queue_file(&self.0), body.to_string()).expect("queue file");
        }
    }

    impl Drop for TempBuild {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn fs_act(mods: PathBuf, broken: &'static str) -> impl FnMut(&Op) -> Result<(), String> {
        move |op: &Op| {
            if op.file == broken {
                return Err("busy".into());
            }
            let from = mods.join(&op.file);
            let done = match op.kind {
                OpKind::Enable => std::fs::rename(&from, mods.join(&op.base)),
                OpKind::Disable => std::fs::rename(&from, mods.join(format!("{}{}", op.base, DISABLED))),
                OpKind::Remove => std::fs::remove_file(&from),
            };
            done.map_err(|e| e.to_string())
        }
    }

    fn ops_of(b: &TempBuild) -> Vec<Op> {
        match read_queue(&b.0) {
            Queue::Ready(c) => c.ops,
            other => panic!("queue should be readable, got {:?}", other),
        }
    }

    #[test]
    fn op_names_are_plain_file_names_only() {
        let cases: [(&str, &str, Option<&str>, &str); 16] = [
            ("disable", "sodium-fabric-0.6.jar", Some("sodium-fabric-0.6.jar"), "the ordinary switch-off"),
            ("enable", "iris-1.8.jar.disabled", Some("iris-1.8.jar"), "the ordinary switch-on strips the suffix"),
            ("remove", "old-mod-1.0.jar", Some("old-mod-1.0.jar"), "removing an enabled mod"),
            ("remove", "old-mod-1.0.jar.disabled", Some("old-mod-1.0.jar"), "removing a switched-off mod"),
            ("enable", "iris-1.8.jar", None, "nothing to strip: the mod is already on"),
            ("disable", "iris-1.8.jar.disabled", None, "already off: a second suffix would hide the mod from the list"),
            ("disable", "../evil.jar", None, "traversal out of mods/"),
            ("disable", "sub/evil.jar", None, "a path, not a file name"),
            ("disable", r"sub\evil.jar", None, "a Windows path, not a file name"),
            ("remove", "C:evil.jar", None, "a drive-relative path"),
            ("remove", "/etc/passwd", None, "an absolute path"),
            ("remove", "nul.jar", None, "a reserved Windows device name"),
            ("remove", " evil.jar", None, "padding would name another file once trimmed"),
            ("enable", ".disabled", None, "an empty name under the suffix"),
            ("remove", "..", None, "the parent directory itself"),
            ("rename", "a.jar", None, "an operation the contract does not have"),
        ];
        for (kind, file, want, why) in cases {
            let got = check_op(kind, file);
            assert_eq!(got.as_ref().ok().map(|op| op.base.as_str()), want, "{} {:?}: {} (got {:?})", kind, file, why, got);
        }
    }

    #[test]
    fn ops_are_applied_and_the_queue_is_removed() {
        let b = TempBuild::new("apply");
        b.put("sodium.jar");
        b.put("iris.jar.disabled");
        b.put("old.jar");
        b.queue(&json!({ "v": 1, "ops": [
            { "op": "disable", "file": "sodium.jar" },
            { "op": "enable", "file": "iris.jar.disabled" },
            { "op": "remove", "file": "old.jar" },
            { "op": "remove", "file": "never-there.jar" },
            { "op": "disable", "file": "../outside.jar" },
        ] }));
        let ops = ops_of(&b);
        assert_eq!(ops.len(), 4, "the unsafe op is dropped while reading, the rest are kept");
        assert!(apply_ops(&b.0, &ops, &mut fs_act(b.0.join("mods"), "")));
        assert!(b.mod_file("sodium.jar.disabled").is_file() && !b.mod_file("sodium.jar").exists(), "disable appends .disabled");
        assert!(b.mod_file("iris.jar").is_file() && !b.mod_file("iris.jar.disabled").exists(), "enable strips .disabled");
        assert!(!b.mod_file("old.jar").exists(), "remove deletes the file");
        assert!(!queue_file(&b.0).exists(), "a fully applied queue must not be applied again at the next launch");
    }

    #[test]
    fn a_failed_op_stays_queued_for_the_next_launch_without_the_relaunch() {
        let b = TempBuild::new("retry");
        b.put("busy.jar");
        b.put("free.jar");
        b.queue(&json!({
            "v": 1,
            "relaunch": { "at": 1, "join": null },
            "ops": [{ "op": "disable", "file": "busy.jar" }, { "op": "disable", "file": "free.jar" }],
        }));
        let ops = ops_of(&b);
        assert!(apply_ops(&b.0, &ops, &mut fs_act(b.0.join("mods"), "busy.jar")));
        assert!(b.mod_file("free.jar.disabled").is_file(), "one failure must not stop the other ops");
        match read_queue(&b.0) {
            Queue::Ready(c) => {
                assert_eq!(c.ops.iter().map(|o| o.file.as_str()).collect::<Vec<_>>(), ["busy.jar"], "only the failed op is retried");
                assert!(c.relaunch.is_none(), "a queue asks for one relaunch only");
            }
            other => panic!("the failed op must stay queued, got {:?}", other),
        }
        assert!(apply_ops(&b.0, &ops_of(&b), &mut fs_act(b.0.join("mods"), "")));
        assert!(b.mod_file("busy.jar.disabled").is_file() && !queue_file(&b.0).exists(), "the retry finishes the job");
    }

    #[test]
    fn a_queue_of_another_version_is_left_untouched() {
        let b = TempBuild::new("foreign");
        let body = json!({ "v": 2, "ops": [{ "op": "remove", "file": "a.jar" }] });
        b.queue(&body);
        assert!(matches!(read_queue(&b.0), Queue::Foreign(_)), "a newer format must not be half-understood");
        assert!(matches!(parse_queue("{ broken"), Queue::Foreign(_)));
        assert!(matches!(read_queue(&b.0.join("nowhere")), Queue::Absent));
        apply_queued_mod_changes_in_test(&b.0);
        assert_eq!(std::fs::read_to_string(queue_file(&b.0)).ok(), Some(body.to_string()), "the file stays for a launcher that knows it");
    }

    fn apply_queued_mod_changes_in_test(game_dir: &Path) {
        if let Queue::Ready(c) = read_queue(game_dir) {
            apply_ops(game_dir, &c.ops, &mut fs_act(mods_dir(game_dir), ""));
        }
    }

    #[test]
    fn relaunch_is_honoured_only_shortly_after_the_click() {
        let now = 1_765_000_000_000i64;
        let cases = [
            (now, true, "written right before the exit"),
            (now - RELAUNCH_MAX_AGE_MS, true, "exactly two minutes old"),
            (now - RELAUNCH_MAX_AGE_MS - 1, false, "older than two minutes: the player has moved on"),
            (now + RELAUNCH_MAX_AHEAD_MS, true, "a clock a minute ahead"),
            (now + RELAUNCH_MAX_AHEAD_MS + 1, false, "too far in the future to be this click"),
            (0, false, "a zero timestamp"),
            (i64::MIN, false, "garbage must not overflow into a match"),
        ];
        for (at, want, why) in cases {
            assert_eq!(relaunch_fresh(at, now), want, "{}", why);
        }
    }

    #[test]
    fn join_targets_follow_the_game_version() {
        let b = TempBuild::new("join");
        let saves = b.0.join("saves");
        std::fs::create_dir_all(saves.join("My World")).expect("save");
        let server = Join::Server("mc.example.net:25565".into());
        let world = Join::World("My World".into());

        let t = quick_target(Some(&server), "1.21.1", &saves);
        assert_eq!(t.server.as_deref(), Some("mc.example.net:25565"));
        assert_eq!(super::super::launch::server_join_args("1.21.1", "mc.example.net:25565"), ["--quickPlayMultiplayer", "mc.example.net:25565"]);
        let old = quick_target(Some(&server), "1.16.5", &saves);
        assert_eq!(old.server.as_deref(), Some("mc.example.net:25565"), "old versions join through --server, built from the same target");
        assert_eq!(super::super::launch::server_join_args("1.16.5", "mc.example.net:25565"), ["--server", "mc.example.net", "--port", "25565"]);
        assert!(quick_target(Some(&Join::Server("--demo".into())), "1.21.1", &saves).server.is_none(), "an address must not become a flag");

        assert_eq!(quick_target(Some(&world), "1.20.1", &saves).world.as_deref(), Some("My World"));
        assert!(quick_target(Some(&world), "1.19.4", &saves).world.is_none(), "before 1.20 the game has no Quick Play: plain launch");
        assert!(quick_target(Some(&Join::World("Gone".into())), "1.21", &saves).world.is_none(), "a world that is not in saves/");
        assert!(quick_target(Some(&Join::World("../My World".into())), "1.21", &saves).world.is_none(), "a path out of saves/");
        let none = quick_target(None, "1.21", &saves);
        assert!(none.world.is_none() && none.server.is_none(), "join null is a plain launch");
    }
}
