// The way back from an update that does not open (27.12.2026).
//
// A patch update renames the running exe aside and puts the new one in its place (selfdelta.rs). If the new one then
// crashes at start, the player is left without a launcher, and only the copy lying next to it could help. So the new copy
// is started not by the launcher that leaves but by that old copy: run with `--watch-update` it opens no window, starts
// the new exe and waits for its page to say it is ready. A new exe that cannot be started, or ends with an error before
// its page was ready, is moved away, the old one takes its name back and opens, and the version is not offered again.
//
// Only an error ends in a way back. A copy closed by the player, a slow computer and a window rescue that starts the
// launcher again (webview_health.rs) end this watch without touching anything.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use super::paths::data_dir;
use super::selfupdate::{Restart, TRAY_START_ARG};

pub(crate) const WATCH_ARG: &str = "--watch-update";
/// The file the new copy writes when its page is ready; a copy started again by a rescue inherits it.
const READY_ENV: &str = "MILLIDA_UPDATE_READY";
/// The page of a slow computer with a cold disk opens within a few minutes, or nobody waits for it any more.
const PATIENCE: Duration = Duration::from_secs(10 * 60);
/// A copy that ended without an error may be a rescue starting the launcher again.
const RESCUE: Duration = Duration::from_secs(120);
const LEAVES: Duration = Duration::from_secs(30);
const NOTE_FILE: &str = "update-rollback.json";

/// What the next start of the old version knows about the version that did not open.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Rollback {
    pub version: String,
    pub why: String,
    /// Sent with the statistics already.
    #[serde(default)]
    pub told: bool,
}

#[derive(Debug, PartialEq, Eq)]
enum Verdict {
    Opened,
    /// Closed by the player, or still opening after all this time: nothing to undo.
    Left,
    Broken(String),
}

pub(crate) struct Watch {
    pub target: PathBuf,
    pub old_pid: u32,
    pub version: String,
    pub restart: Restart,
}

impl Watch {
    /// The quick swap that starts the watcher exists only on Windows (selfdelta.rs).
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub(crate) fn args(&self) -> Vec<String> {
        let tray = if self.restart == Restart::Tray { "tray" } else { "show" };
        vec![WATCH_ARG.into(), self.old_pid.to_string(), self.version.clone(), tray.into(), self.target.to_string_lossy().into_owned()]
    }

    fn parse(args: &[String]) -> Option<Watch> {
        let [flag, pid, version, restart, target] = args else { return None };
        if flag != WATCH_ARG {
            return None;
        }
        let restart = if restart == "tray" { Restart::Tray } else { Restart::Show };
        Some(Watch { target: target.into(), old_pid: pid.parse().ok()?, version: version.clone(), restart })
    }
}

/// `true`: this process was the watcher and is done; `run` must return.
pub fn watch_update() -> bool {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) != Some(WATCH_ARG) {
        return false;
    }
    let (Some(watch), Ok(me)) = (Watch::parse(&args), std::env::current_exe()) else { return true };
    wait_gone(watch.old_pid);
    follow(&watch, &me, &data_dir(), Pace { tick: Duration::from_millis(250), patience: PATIENCE, rescue: RESCUE });
    true
}

struct Pace {
    tick: Duration,
    patience: Duration,
    rescue: Duration,
}

fn follow(watch: &Watch, prev: &Path, dir: &Path, pace: Pace) {
    let ready = dir.join(format!("update-ready-{}", std::process::id()));
    let _ = std::fs::create_dir_all(dir);
    let _ = std::fs::remove_file(&ready);
    let mut cmd = Command::new(&watch.target);
    if watch.restart == Restart::Tray {
        cmd.arg(TRAY_START_ARG);
    }
    cmd.env(READY_ENV, &ready);
    super::proc::quiet(&mut cmd);
    let verdict = look_after(cmd, &ready, &pace);
    let _ = std::fs::remove_file(&ready);
    let Verdict::Broken(why) = verdict else { return };
    if let Err(e) = put_back(&watch.target, prev) {
        eprintln!("[update] the old launcher was not put back: {e}");
        return;
    }
    note_in(dir, &Rollback { version: watch.version.clone(), why, told: false });
    let mut old = Command::new(&watch.target);
    if watch.restart == Restart::Tray {
        old.arg(TRAY_START_ARG);
    }
    super::proc::quiet(&mut old);
    if let Err(e) = old.spawn() {
        eprintln!("[update] the old launcher is back in place but did not start: {e}");
    }
}

fn look_after(mut cmd: Command, ready: &Path, pace: &Pace) -> Verdict {
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) => return Verdict::Broken(format!("spawn {}", e.raw_os_error().unwrap_or(-1))),
    };
    let began = Instant::now();
    let mut left: Option<Instant> = None;
    loop {
        // The end first, the mark second: a copy that got ready and crashed right after has opened all the same.
        let end = child.try_wait();
        if ready.exists() {
            return Verdict::Opened;
        }
        match end {
            Ok(Some(status)) if !status.success() => return Verdict::Broken(format!("exit {}", status.code().unwrap_or(-1))),
            Ok(Some(_)) => {
                left.get_or_insert_with(Instant::now);
            }
            Ok(None) | Err(_) => {}
        }
        if left.is_some_and(|at| at.elapsed() >= pace.rescue) || began.elapsed() >= pace.patience {
            return Verdict::Left;
        }
        std::thread::sleep(pace.tick);
    }
}

/// The new exe steps aside and the old one, which runs this very code, takes its name back. Windows lets both be renamed.
pub(crate) fn put_back(target: &Path, prev: &Path) -> Result<(), String> {
    let bad = bad_path(target);
    let _ = std::fs::remove_file(&bad);
    // A scanner may still hold the file it has just killed.
    let mut last = String::new();
    for _ in 0..20 {
        match std::fs::rename(target, &bad) {
            Ok(()) => {
                return std::fs::rename(prev, target).map_err(|e| {
                    let _ = std::fs::rename(&bad, target);
                    format!("{}: {}", prev.display(), e)
                });
            }
            // An antivirus took the new exe away altogether.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return std::fs::rename(prev, target).map_err(|e| format!("{}: {}", prev.display(), e));
            }
            Err(e) => last = format!("{}: {}", target.display(), e),
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    Err(last)
}

fn beside(target: &Path, tail: &str) -> PathBuf {
    let stem = target.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    target.with_file_name(format!("{stem}.{tail}.exe"))
}

/// Where the replaced exe waits. An ordinary program name: it is started from there.
pub(crate) fn prev_path(target: &Path) -> PathBuf {
    beside(target, "prev")
}

pub(crate) fn bad_path(target: &Path) -> PathBuf {
    beside(target, "bad")
}

fn wait_gone(pid: u32) {
    let pid = sysinfo::Pid::from_u32(pid);
    let mut sys = sysinfo::System::new();
    let began = Instant::now();
    while began.elapsed() < LEAVES {
        sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
        if sys.process(pid).is_none() {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// The page is up (selfheal.rs): the old copy may go.
pub(crate) fn tell_ready() {
    let Some(path) = std::env::var_os(READY_ENV) else { return };
    std::env::remove_var(READY_ENV);
    if let Err(e) = std::fs::write(&path, b"1") {
        eprintln!("[update] the watcher was not told that the page is up: {e}");
    }
}

fn note_in(dir: &Path, note: &Rollback) {
    if let Err(e) = std::fs::write(dir.join(NOTE_FILE), serde_json::to_vec(note).unwrap_or_default()) {
        eprintln!("[update] the version that did not open was not noted: {e}");
    }
}

fn read_in(dir: &Path) -> Option<Rollback> {
    serde_json::from_slice(&std::fs::read(dir.join(NOTE_FILE)).ok()?).ok()
}

/// The version that did not open here. It is not offered again: the next one is.
pub fn rolled_back() -> Option<String> {
    read_in(&data_dir()).map(|note| note.version)
}

/// The same, once, for the statistics.
pub fn rollback_to_tell() -> Option<Rollback> {
    let dir = data_dir();
    let note = read_in(&dir).filter(|n| !n.told)?;
    note_in(&dir, &Rollback { told: true, ..note.clone() });
    Some(note)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_watcher_reads_what_the_leaving_launcher_wrote() {
        for restart in [Restart::Show, Restart::Tray] {
            let w = Watch { target: "C:\\Мои программы\\millida-launcher.exe".into(), old_pid: 77, version: "2.29.10".into(), restart };
            let back = Watch::parse(&w.args()).unwrap();
            assert_eq!((back.target, back.old_pid, back.version, back.restart), (w.target, 77, "2.29.10".into(), restart));
        }
        assert!(Watch::parse(&["--autostart".into()]).is_none());
        assert!(Watch::parse(&[WATCH_ARG.into(), "x".into()]).is_none());
    }

    #[test]
    fn the_replaced_exe_keeps_a_program_name() {
        let target = Path::new("/apps/millida-launcher.exe");
        assert_eq!(prev_path(target), Path::new("/apps/millida-launcher.prev.exe"));
        assert_eq!(bad_path(target), Path::new("/apps/millida-launcher.bad.exe"));
    }

    /// Scripts stand in for the two versions: the new one does `new`, the old one leaves a mark when it is opened again.
    #[cfg(unix)]
    fn update(name: &str, new: &str) -> (String, bool, Option<Rollback>, bool) {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("millida-watch-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("millida-launcher.exe");
        let prev = prev_path(&target);
        let opened = dir.join("old-opened");
        for (path, body) in [(&prev, format!("#!/bin/sh\n# old\necho 1 > '{}'\n", opened.display())), (&target, format!("#!/bin/sh\n# new\n{new}\n"))] {
            std::fs::write(path, body).unwrap();
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        if new == "absent" {
            std::fs::remove_file(&target).unwrap();
        }
        let watch = Watch { target: target.clone(), old_pid: 0, version: "2.29.10".into(), restart: Restart::Show };
        follow(&watch, &prev, &dir, Pace { tick: Duration::from_millis(20), patience: Duration::from_millis(1500), rescue: Duration::from_millis(300) });
        std::thread::sleep(Duration::from_millis(300));
        let body = std::fs::read_to_string(&target).unwrap_or_default();
        let which = if body.contains("# old") { "old" } else { "new" };
        let out = (which.to_string(), opened.exists(), read_in(&dir), prev.exists());
        let _ = std::fs::remove_dir_all(&dir);
        out
    }

    #[cfg(unix)]
    #[test]
    fn a_version_that_does_not_open_gives_its_place_back() {
        let ready = "echo 1 > \"$MILLIDA_UPDATE_READY\"";
        for (name, new, why) in [("crash", "exit 3", "exit 3"), ("slow-crash", "sleep 0.3; exit 1", "exit 1"), ("absent", "absent", "spawn 2")] {
            let (which, opened, note, _) = update(name, new);
            assert_eq!((which.as_str(), opened), ("old", true), "{name}: the old launcher is in its place and open");
            assert_eq!(note, Some(Rollback { version: "2.29.10".into(), why: why.into(), told: false }), "{name}");
        }
        for (name, new) in [
            ("opened", format!("{ready}; sleep 0.2")),
            ("opened-then-crashed", format!("{ready}; exit 5")),
            ("closed-by-the-player", "exit 0".into()),
            ("rescue", format!("(sleep 0.15; {ready}) & exit 0")),
            ("still-opening", "sleep 3".into()),
        ] {
            let (which, opened, note, prev) = update(name, &new);
            assert_eq!((which.as_str(), opened, note, prev), ("new", false, None, true), "{name}: nothing is undone");
        }
    }
}
