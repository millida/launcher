// Game launch: builds the Java command line, starts the process, watches it and analyzes crashes.
// Almost no network here: only the mod token and the paid modpack key from the Millida API, and the data of
// the Millida skin server if that account is selected. Writes the launch log and crash snapshots to the modpack folder.
use super::gameserver::track_server_hop;
use super::own_mod_trial::{Ending, Run, Verdict};
use super::pipeline::AuthSource;
use crate::engine::*;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

/// Running games: profile name -> JVM process pid.
pub static RUNNING: Mutex<Vec<(String, u32)>> = Mutex::new(Vec::new());

const EXIT_POLL: std::time::Duration = std::time::Duration::from_secs(2);
const EARLY_POLL: std::time::Duration = std::time::Duration::from_millis(200);
const EARLY_POLL_WINDOW: std::time::Duration = std::time::Duration::from_secs(10);
/// A game that ends sooner than this after its start did not start: the failure is shown as
/// that, with what the JVM printed, not as a crash of a session.
const EARLY_EXIT_SECS: u64 = 8;
const PLAYTIME_FLUSH: std::time::Duration = std::time::Duration::from_secs(60);
/// Сколько секунд сессии считается доказательством, что сборка открылась.
/// Полторы минуты — это дальше загрузки модов и окна входа; всё, что короче,
/// одинаково похоже и на запуск, и на вылет на середине загрузки.
pub(super) const LAUNCH_CHECK_ALIVE: u64 = 90;

/// Pids killed on user request: a non-zero exit code for them is not a crash.
static STOPPED: Mutex<Vec<u32>> = Mutex::new(Vec::new());

pub(super) fn was_stopped(pid: u32) -> bool {
    if let Ok(mut v) = STOPPED.lock() {
        if let Some(i) = v.iter().position(|id| *id == pid) {
            v.remove(i);
            return true;
        }
    }
    false
}

pub fn running_games() -> Vec<String> {
    RUNNING.lock().map(|v| v.iter().map(|(p, _)| p.clone()).collect()).unwrap_or_default()
}

fn forget_running(pid: u32) {
    if let Ok(mut v) = RUNNING.lock() {
        v.retain(|(_, id)| *id != pid);
    }
}

/// Windows needs taskkill /T to take down the whole JVM process tree; elsewhere
/// SIGTERM lets the game save the world before exiting.
pub fn stop_game(profile: Option<&str>) -> Result<(), String> {
    end_game(profile, true)
}

/// Closes the game the way the player would: without /F taskkill posts a close
/// request to the game window, and the game saves the world before it exits.
pub(crate) fn ask_game_to_close(profile: &str) -> Result<(), String> {
    end_game(Some(profile), false)
}

fn end_game(profile: Option<&str>, force: bool) -> Result<(), String> {
    let pids: Vec<u32> = RUNNING
        .lock()
        .map(|v| {
            v.iter()
                .filter(|(p, _)| profile.map(|f| f == p).unwrap_or(true))
                .map(|(_, id)| *id)
                .collect()
        })
        .unwrap_or_default();
    if pids.is_empty() {
        return Err("Запущенной игры нет".into());
    }
    for pid in pids {
        if let Ok(mut v) = STOPPED.lock() {
            v.push(pid);
        }
        #[cfg(windows)]
        {
            // Stops only the game process we started ourselves (pid from the RUNNING list), with its child processes.
            let mut cmd = Command::new("taskkill");
            quiet(&mut cmd);
            cmd.args(["/PID", &pid.to_string(), "/T"]);
            if force {
                cmd.arg("/F");
            }
            cmd.status().map_err(|e| e.to_string())?;
        }
        #[cfg(not(windows))]
        {
            let _ = force;
            // The same on macOS and Linux: ask the game to quit (SIGTERM), the pid comes from our own list.
            let mut cmd = Command::new("kill");
            cmd.args(["-TERM", &pid.to_string()]);
            cmd.status().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

const HUNG_REASON: &str = "Окно игры перестало отвечать, и Windows её закрыла.";

/// The logs and reports that lay in the build's folder when the game was started: they belong to earlier
/// runs. Reading one as the reason THIS run died is how a week-old crash report kept taking a mod out of
/// a build that had nothing to do with the crash.
///
/// Files are compared, not clocks. Until 24.12.2026 a report up to thirty seconds older than the launch
/// counted as its own: whoever crashed, pressed a repair and started again at once was shown the old crash
/// once more after a good game, 7,900 times in a week, and our mod was switched off for 178 of them.
#[derive(Default)]
pub(crate) struct Earlier(std::collections::HashMap<PathBuf, (u64, std::time::SystemTime)>);

fn stamp(path: &Path) -> Option<(u64, std::time::SystemTime)> {
    let md = std::fs::metadata(path).ok()?;
    Some((md.len(), md.modified().ok()?))
}

impl Earlier {
    fn in_folder(game_dir: &Path) -> Self {
        let files = |dir: &Path| std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect::<Vec<_>>();
        let reports = files(&game_dir.join(CRASH_REPORTS));
        let native = files(game_dir).into_iter().filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with(HS_ERR)));
        let found = reports.into_iter().chain(native).chain([game_dir.join(LATEST_LOG)]);
        Self(found.filter_map(|p| stamp(&p).map(|was| (p, was))).collect())
    }

    /// Still the file it was before the start.
    fn has(&self, path: &Path) -> bool {
        self.0.get(path).is_some_and(|was| stamp(path).as_ref() == Some(was))
    }
}

/// Game logs are not required to be UTF-8: on a Russian Windows the JVM prints
/// in the console code page, and strict decoding threw the whole file away —
/// the crash dialog then had nothing to name a culprit from.
pub(crate) fn decode_log_bytes(raw: &[u8]) -> String {
    match std::str::from_utf8(raw) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::WINDOWS_1251.decode(raw).0.into_owned(),
    }
}

pub(super) fn read_log_file(path: &Path) -> Option<String> {
    std::fs::read(path).ok().map(|b| decode_log_bytes(&b))
}

fn newest_of_this_run(dir: &Path, earlier: &Earlier, name_starts: &str) -> Option<PathBuf> {
    let mut newest: Option<(PathBuf, std::time::SystemTime)> = None;
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        if !e.file_name().to_string_lossy().starts_with(name_starts) {
            continue;
        }
        let p = e.path();
        if earlier.has(&p) {
            continue;
        }
        let mt = e.metadata().and_then(|md| md.modified()).unwrap_or(std::time::UNIX_EPOCH);
        if newest.as_ref().map(|(_, t)| mt > *t).unwrap_or(true) {
            newest = Some((p, mt));
        }
    }
    newest.map(|(p, _)| p)
}

fn newest_crash_report(game_dir: &Path, earlier: &Earlier) -> Option<PathBuf> {
    newest_of_this_run(&game_dir.join(CRASH_REPORTS), earlier, "")
}

/// A JVM that dies inside a native library (video driver, LWJGL) writes no crash
/// report and no last log line — the only trace is hs_err_pid<pid>.log next to
/// the game. Without it such a launch looks like "no evidence at all" and any
/// unrelated keyword in an old log becomes the verdict.
fn native_crash_log(game_dir: &Path, earlier: &Earlier) -> Option<String> {
    let p = newest_of_this_run(game_dir, earlier, HS_ERR)?;
    read_log_file(&p).map(|text| fatal_error_report(&text).to_string())
}

const HS_ERR_PROCESS_SECTION: &str = "---------------  P R O C E S S  ---------------";

fn fatal_error_report(text: &str) -> &str {
    text.find(HS_ERR_PROCESS_SECTION).map_or(text, |i| &text[..i])
}

#[cfg(test)]
pub(crate) fn crash_text(game_dir: &Path, earlier: &Earlier) -> String {
    evidence_text(&crash_evidence(game_dir, earlier))
}

pub(super) const LAUNCH_CAPTURE: &str = "logs/launcher-latest.log";
const LATEST_LOG: &str = "logs/latest.log";
const CRASH_REPORTS: &str = "crash-reports";
const HS_ERR: &str = "hs_err_pid";

type Evidence = Vec<(&'static str, String)>;

/// Captured stdout plus the game's own latest.log, the newest crash report and a
/// JVM fatal-error log — all of them only if written by THIS launch. Fabric and
/// Quilt report mod resolution and mixin failures only in latest.log.
fn crash_evidence(game_dir: &Path, earlier: &Earlier) -> Evidence {
    let latest = game_dir.join(LATEST_LOG);
    [
        // Emptied by the launcher before every start.
        (LAUNCH_CAPTURE, read_log_file(&game_dir.join(LAUNCH_CAPTURE))),
        (LATEST_LOG, if earlier.has(&latest) { None } else { read_log_file(&latest) }),
        (CRASH_REPORTS, newest_crash_report(game_dir, earlier).and_then(|p| read_log_file(&p))),
        (HS_ERR, native_crash_log(game_dir, earlier)),
    ]
    .into_iter()
    .filter_map(|(name, text)| text.map(|t| (name, t)))
    .collect()
}

/// A library ended the process past Java: no report of the game, none of the JVM. Whatever error the
/// log holds, the game survived it.
fn died_outside_java(exit: &str, evidence: &Evidence) -> bool {
    super::winfault::native_exit(exit) && !evidence.iter().any(|(name, _)| matches!(*name, "crash-reports" | "hs_err_pid"))
}

fn evidence_text(evidence: &Evidence) -> String {
    let mut text = String::new();
    for (name, part) in evidence {
        if *name != LAUNCH_CAPTURE {
            text.push('\n');
        }
        text.push_str(part);
    }
    text
}

/// Share log keeps the last SHARE_LOG_MAX_BYTES and drops the head: four parts under this cap
/// fit whole, so the launcher capture is never the part that gets cut away.
const SNAPSHOT_PART_MAX: usize = 448 * 1024;
const CRASH_SNAPSHOTS_KEPT: usize = 10;
const CRASH_SNAPSHOT_PREFIX: &str = "crash-";

fn tail_within(text: &str, max: usize) -> &str {
    if text.len() <= max {
        return text;
    }
    let start = (text.len() - max..text.len()).find(|i| text.is_char_boundary(*i)).unwrap_or(text.len());
    &text[start..]
}

fn snapshot_body(evidence: &Evidence) -> String {
    if evidence.is_empty() {
        return "[игра не оставила лога за этот запуск]\n".into();
    }
    let mut out = String::new();
    for (name, part) in evidence {
        let kept = tail_within(part, SNAPSHOT_PART_MAX);
        out.push_str(&format!("===== {} =====\n", name));
        if kept.len() < part.len() {
            out.push_str(&format!("[показаны последние {} КБ из {} КБ]\n", kept.len() / 1024, part.len() / 1024));
        }
        out.push_str(kept);
        out.push('\n');
    }
    out
}

/// `snapshot_body` read back. The first lines of a part that was cut are the middle of something and are left out.
fn evidence_of(snapshot: &str) -> Evidence {
    let mut evidence: Evidence = vec![];
    let mut cut = false;
    for line in snapshot.lines() {
        let named = line.strip_prefix("===== ").and_then(|l| l.strip_suffix(" ====="));
        if let Some(name) = named.and_then(|n| [LAUNCH_CAPTURE, LATEST_LOG, CRASH_REPORTS, HS_ERR].into_iter().find(|known| *known == n)) {
            evidence.push((name, String::new()));
            cut = false;
            continue;
        }
        let Some((_, part)) = evidence.last_mut() else { continue };
        if part.is_empty() && line.starts_with("[показаны последние ") {
            cut = true;
            continue;
        }
        cut = cut && !line.starts_with('[');
        if !cut {
            part.push_str(line);
            part.push('\n');
        }
    }
    evidence
}

fn snapshot_name(launch_id: &str) -> String {
    format!("{}{}.log", CRASH_SNAPSHOT_PREFIX, launch_id)
}

/// The crashed launch's own evidence, frozen under its launch id. The share
/// button used to upload launcher-latest.log, which the next start of the same
/// build overwrites: support got the healthy relaunch instead of the crash.
fn save_crash_snapshot(game_dir: &Path, launch_id: &str, evidence: &Evidence) -> Result<String, String> {
    let rel = format!("logs/{}", snapshot_name(launch_id));
    let path = game_dir.join(&rel);
    std::fs::write(&path, snapshot_body(evidence)).map_err(|e| io_fail("Снимок лога вылета", &path, &e))?;
    prune_crash_snapshots(&game_dir.join("logs"), CRASH_SNAPSHOTS_KEPT);
    Ok(rel)
}

fn prune_crash_snapshots(logs: &Path, keep: usize) {
    let Ok(dir) = std::fs::read_dir(logs) else { return };
    let mut snaps: Vec<(PathBuf, std::time::SystemTime)> = dir
        .flatten()
        .filter(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            n.starts_with(CRASH_SNAPSHOT_PREFIX) && n.ends_with(".log")
        })
        .map(|e| (e.path(), e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH)))
        .collect();
    snaps.sort_by_key(|s| std::cmp::Reverse(s.1));
    for (p, _) in snaps.into_iter().skip(keep) {
        // Deletes only old crash snapshots crash-snapshot*.log in logs/ of this modpack, keeps a few fresh ones.
        let _ = std::fs::remove_file(p);
    }
}

/// What the page is told when Play is pressed for a build that is not launched again.
/// `focused`: its game is running and the window was brought forward. `running`: it is running
/// but there is no window to raise yet (or the system refused). `starting`: its first start is
/// still under way. None of them is an error.
pub const OUTCOME_FOCUSED: &str = "focused";
pub const OUTCOME_RUNNING: &str = "running";
pub const OUTCOME_STARTING: &str = "starting";

/// A second JVM of a running build overwrites its logs and remaps into the
/// same folders; the crash of the first one then reads the second one's log.
fn running_pid(running: &[(String, u32)], profile: &str) -> Option<u32> {
    running.iter().find(|(p, _)| p == profile).map(|(_, pid)| *pid)
}

/// The build whose game has this process id; without an id, the only one running. The id comes from a
/// millida:// link any web page can open, so only a game started from this launcher counts and a window
/// of some other program is never raised.
pub fn running_profile(pid: Option<u32>) -> Option<String> {
    RUNNING.lock().ok().and_then(|v| profile_of(&v, pid))
}

fn profile_of(running: &[(String, u32)], pid: Option<u32>) -> Option<String> {
    match (pid, running) {
        (Some(pid), _) => running.iter().find(|(_, id)| *id == pid).map(|(p, _)| p.clone()),
        (None, [(only, _)]) => Some(only.clone()),
        (None, _) => None,
    }
}

/// Play on a build that is already running does not start another copy: the window of the
/// running one comes forward. `look_beyond_memory` also looks for a game started before the
/// launcher restarted, which costs a scan of the process list.
pub fn bring_running_forward(profile: &str, look_beyond_memory: bool) -> Option<String> {
    let known = RUNNING.lock().ok().and_then(|v| running_pid(&v, profile));
    let pid = known.or_else(|| look_beyond_memory.then(|| game_pid_elsewhere(&profile_dir(profile))).flatten())?;
    let raised = super::gamewin::bring_to_front(pid);
    Some(if raised { OUTCOME_FOCUSED } else { OUTCOME_RUNNING }.to_string())
}

/// Play on a build whose game is already up: raises its window. A game found only by its command line
/// (started before the launcher restarted) joins RUNNING on the way, so Stop can end it and its exit
/// clears the Stop button (reports 13.11.2026: a red Stop for a game the core could neither stop nor
/// see end).
pub(crate) fn bring_forward_or_adopt(app: &AppHandle, profile: &str) -> Option<String> {
    let known = RUNNING.lock().ok().and_then(|v| running_pid(&v, profile));
    let pid = match known {
        Some(pid) => pid,
        None => {
            let pid = game_pid_elsewhere(&profile_dir(profile))?;
            adopt_running(app, profile, pid);
            pid
        }
    };
    let raised = super::gamewin::bring_to_front(pid);
    Some(if raised { OUTCOME_FOCUSED } else { OUTCOME_RUNNING }.to_string())
}

/// How often an adopted game is looked for in the process list.
const ADOPTED_POLL: std::time::Duration = std::time::Duration::from_secs(2);

fn adopt_running(app: &AppHandle, profile: &str, pid: u32) {
    if let Ok(mut v) = RUNNING.lock() {
        if v.iter().any(|(_, id)| *id == pid) {
            return;
        }
        v.push((profile.to_string(), pid));
    }
    let (app, profile) = (app.clone(), profile.to_string());
    std::thread::spawn(move || loop {
        std::thread::sleep(ADOPTED_POLL);
        if !pid_alive(pid) {
            forget_running(pid);
            crate::background::emit_main(&app, "game-exit", profile);
            return;
        }
    });
}

fn pid_alive(pid: u32) -> bool {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    let id = Pid::from_u32(pid);
    sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[id]), true, ProcessRefreshKind::nothing());
    sys.process(id).is_some()
}

/// RUNNING lives in memory, so a game started before the launcher restarted is
/// missing from it while it still holds the jars of its build open. The system
/// process list remembers it by the command line the launcher gave it.
fn game_pid_elsewhere(game_dir: &Path) -> Option<u32> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always),
    );
    sys.processes().values().find_map(|p| {
        if !is_game_process_name(&p.name().to_string_lossy()) {
            return None;
        }
        let args: Vec<String> = p.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect();
        runs_in(game_dir, &args).then(|| p.pid().as_u32())
    })
}

/// Only the command line is proof. The working folder is inherited by any java
/// a mod spawns from the game, which can outlive the game, and matching on it
/// refused the relaunch for seconds after the game had exited or crashed.
fn runs_in(game_dir: &Path, args: &[String]) -> bool {
    let named = args
        .iter()
        .position(|a| a == "--gameDir")
        .and_then(|i| args.get(i + 1))
        .is_some_and(|dir| same_dir(Path::new(dir), game_dir));
    named || args.iter().any(|a| argfile_of(game_dir, a))
}

fn argfile_of(game_dir: &Path, arg: &str) -> bool {
    let Some(path) = arg.strip_prefix('@').map(Path::new) else { return false };
    path.file_name().is_some_and(|n| n == ARGFILE_NAME)
        && path.parent().is_some_and(|dir| same_dir(dir, game_dir) || same_dir(dir, &ansi_safe_path(game_dir)))
}

fn same_dir(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        let text = p.to_string_lossy().replace('\\', "/");
        let text = text.trim_end_matches('/').to_string();
        if cfg!(windows) {
            text.to_lowercase()
        } else {
            text
        }
    };
    norm(a) == norm(b)
}

pub(super) const LOG_DRAIN_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

/// The crash stack is the last thing the JVM prints: the readers get a moment
/// to write it out, bounded because a child process may still hold the pipe.
pub(super) fn wait_log_readers(readers: &[Arc<std::sync::atomic::AtomicBool>], limit: std::time::Duration) {
    let deadline = std::time::Instant::now() + limit;
    while !readers.iter().all(|d| d.load(std::sync::atomic::Ordering::Relaxed)) && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
}

/// Frame the JVM died in, e.g. "C  [nvoglv64.dll+0x9a1b30]" — the one line of a
/// hs_err log that says whose fault it was.
fn problematic_frame(text: &str) -> Option<String> {
    let i = text.find("# Problematic frame:")?;
    text[i..]
        .lines()
        .nth(1)
        .map(|l| l.trim_start_matches('#').trim().to_string())
        .filter(|l| !l.is_empty())
}

/// Video driver libraries the JVM can die inside, by vendor. Matched against the
/// problematic frame only, so a substring cannot collide with a file path
/// elsewhere in the log. Naming the vendor turns "обнови драйвер" into an
/// instruction the player can actually follow.
///
/// The empty vendor covers the API layers themselves: the frame proves the crash
/// is in graphics, but not whose driver is behind it.
const GPU_DRIVER_FRAMES: [(&str, &[&str]); 4] = [
    ("AMD", &["atio", "atig6", "amdvlk", "amdxc", "aticfx", "amdxx"]),
    ("NVIDIA", &["nvoglv", "nvwgf2um", "nvd3dum", "nvcuda", "nvapi64", "nvgpucomp"]),
    // One OpenGL library per generation: 2,900 crashes in thirty days on Haswell to Rocket Lake were
    // told «Java аварийно завершилась» because only the ninth was listed (24.12.2026).
    ("Intel", &["igdumdim", "ig7icd", "ig75icd", "ig8icd", "ig9icd", "ig11icd", "ig12icd", "igxelpicd", "igxelpgicd", "igxehpgicd", "igvk", "igdusc", "igc64", "igc-default64"]),
    ("", &["opengl32", "vulkan-1", "libgl", "lwjgl_opengl"]),
];

/// Vendor of the video driver the JVM died in, `Some("")` when only the graphics
/// API layer is named. `None` — the crash is not in a video driver.
pub(super) fn gpu_driver_vendor(frame: &str) -> Option<&'static str> {
    let low = frame.to_lowercase();
    GPU_DRIVER_FRAMES
        .iter()
        .find(|(_, libs)| libs.iter().any(|l| low.contains(l)))
        .map(|(vendor, _)| *vendor)
}

const HS_ERR_FRAME_SECTIONS: [&str; 2] = ["native frames:", "java frames:"];

fn own_mod_in_native_stack(text: &str) -> bool {
    let mut in_frames = false;
    for line in text.lines() {
        let low = line.trim().to_lowercase();
        if HS_ERR_FRAME_SECTIONS.iter().any(|s| low.starts_with(s)) {
            in_frames = true;
        } else if low.is_empty() {
            in_frames = false;
        } else if in_frames && super::crashcause::OWN_MOD.packages.iter().any(|p| low.contains(p)) {
            return true;
        }
    }
    false
}

/// True only when the injected skin mod is the one that failed: its code at the
/// top of a real (not WARN) stack, its mixin, or the loader naming it.
///
/// Matching the bare name anywhere in the log blamed the mod for every crash in
/// a build that merely had it installed — the loader's "Loading N mods" table
/// names it on every single launch. The build then lost its skins and kept
/// crashing for the original, still undiagnosed reason.
fn skin_mod_implicated(text: &str) -> bool {
    super::crashcause::mod_implicated(text, &super::crashcause::SKIN_MOD)
}

/// Наш собственный мод — виновник, а не свидетель.
///
/// Имя мода стоит в каждом запуске в списке загруженных, а его логгер пишет о
/// своих сетевых неудачах под WARN — ни то ни другое вылетом не является.
/// Улики перечислены в `crashcause::mod_evidence`. Отдельно ловится
/// UnsupportedClassVersionError: так выглядит мод, собранный под Java новее
/// игры, и это единственная поломка, которая валит ВСЕ модовые сборки сразу
/// (16.09.2026).
fn own_mod_evidence(text: &str) -> Option<String> {
    super::crashcause::mod_evidence(text, &super::crashcause::OWN_MOD)
}

/// Кого из наших модов винить в вылете, и какие чужие моды назвал загрузчик.
pub(crate) struct Blame {
    pub skin: bool,
    pub own: bool,
    /// The line of the log that says it of our own mod.
    pub own_told: String,
    pub others: Vec<ModFault>,
}

/// Загрузчик отказался собрать моды: ни один мод до своего кода не дошёл, и
/// винить наши моды можно только если отказ назвал их самих. Так 25.09.2026
/// walkers без craftedcore обернулся «мод скинов не ужился» — у игрока забрали
/// скины, а причину спрятали.
pub(crate) fn blame(text: &str) -> Blame {
    let faults = mod_faults(text);
    let is_own = |f: &ModFault| f.name.eq_ignore_ascii_case("millida");
    let is_skin = |f: &ModFault| f.name.to_lowercase().replace(' ', "") == "customskinloader";
    let resolved = faults.is_empty();
    let own_told = if faults.iter().any(is_own) { Some("refused by the loader".to_string()) } else if resolved { own_mod_evidence(text) } else { None };
    Blame {
        skin: faults.iter().any(is_skin) || (resolved && skin_mod_implicated(text)),
        own: own_told.is_some(),
        own_told: own_told.unwrap_or_default(),
        others: faults.into_iter().filter(|f| !is_own(f) && !is_skin(f)).collect(),
    }
}

fn crash_blame(evidence: &Evidence, text: &str, cause: &str) -> Blame {
    let report = evidence.iter().find(|(name, _)| *name == "crash-reports");
    let mut result = blame(report.map(|(_, report)| report.as_str()).unwrap_or(text));
    if server_list_encoding_error(cause)
        || evidence.iter().any(|(name, _)| *name == "hs_err_pid")
    {
        result.own = false;
        result.skin = false;
    }
    result
}

fn server_list_encoding_error(cause: &str) -> bool {
    cause.contains("UTFDataFormatException: malformed input around byte")
}

/// Our mod goes back into a build it was taken out of for nothing: the log of that crash is still
/// there, and by today's rules it does not name the mod. Once for a file of the mod, so that a build
/// it does break is not started with it over and over. A verdict of the trial launch and the
/// player's own switch are left alone.
pub(super) async fn return_wrongly_quarantined_mod(profile: &str) -> Result<(), String> {
    let off = super::switches::off(super::switches::OWN_MOD_RETURN);
    give_back(quarantined_for_nothing(profile), off, || return_quarantined_mod(profile)).await
}

/// The list of switches is asked only when there is something to give back, and while it says no
/// nothing is written down: the build keeps its one return for later.
async fn give_back(due: bool, off: impl std::future::Future<Output = bool>, back: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    if !due || off.await {
        return Ok(());
    }
    back()
}

fn quarantined_for_nothing(profile: &str) -> bool {
    let Ok(quarantined_at) = std::fs::metadata(quarantine_file(profile)).and_then(|m| m.modified()) else { return false };
    // A newer file of the mod may be in the build by now, and then there is nothing to give back.
    let gone = quarantined_mod_version(profile).is_some();
    if !gone || !millida_mod_wanted(profile) || super::own_mod_trial::found_guilty(profile) || quarantine_returned_before(profile) {
        return false;
    }
    crash_at_quarantine(&profile_dir(profile), quarantined_at).is_some_and(|crash| !own_mod_named_by(&crash))
}

fn own_mod_named_by(crash: &Evidence) -> bool {
    let text = evidence_text(crash);
    crash_blame(crash, &text, &super::crashcause::crash_cause(&text)).own
}

/// The crash the mod was taken out for: its snapshot is written right after the quarantine.
fn crash_at_quarantine(game_dir: &Path, quarantined_at: std::time::SystemTime) -> Option<Evidence> {
    let entries = std::fs::read_dir(game_dir.join("logs")).ok()?;
    let snapshot = entries.flatten().filter_map(|entry| {
        let name = entry.file_name();
        let name = name.to_str()?;
        if !name.starts_with(CRASH_SNAPSHOT_PREFIX) || !name.ends_with(".log") {
            return None;
        }
        let delay = entry.metadata().ok()?.modified().ok()?.duration_since(quarantined_at).ok()?;
        (delay <= std::time::Duration::from_secs(15)).then(|| (delay, entry.path()))
    }).min_by_key(|(delay, _)| *delay);
    snapshot.and_then(|(_, path)| read_log_file(&path)).map(|body| evidence_of(&body)).filter(|crash| !crash.is_empty())
}

/// A mod the loader refused to load. `wrong_version` — the unmet requirement is
/// the game itself, i.e. the jar is built for another version; `old_loader` —
/// it is the loader, so the build's loader is older than the mod needs.
#[derive(PartialEq, Debug)]
pub(crate) struct ModFault {
    pub(crate) name: String,
    pub(crate) wrong_version: bool,
    pub(crate) old_loader: bool,
    pub(crate) other_java: bool,
}

/// Mods a loader refused to load over an unmet requirement: the requiring
/// mod, and whether the requirement is the game or the loader itself. Fabric,
/// Quilt, Forge and NeoForge all print one line per requirement, and that line
/// is the only place the player learns WHICH jar to update — the lines are read
/// by `crashcause::loader_findings`, the single parser of loader refusals.
pub(crate) fn mod_faults(text: &str) -> Vec<ModFault> {
    mod_faults_from(super::crashcause::loader_findings(text))
}

fn mod_faults_from(findings: Vec<super::crashcause::LoaderFinding>) -> Vec<ModFault> {
    let mut out: Vec<ModFault> = vec![];
    for finding in findings {
        let super::crashcause::LoaderFinding::Requires { by, dep, .. } = finding else { continue };
        let old_loader = super::crashfix::is_loader_id(&dep.id);
        let other_java = dep.id == "java";
        let wrong_version = super::crashcause::is_platform_id(&dep.id) && !old_loader && !other_java;
        let fault = ModFault { name: by.name, wrong_version, old_loader, other_java };
        match out.iter_mut().find(|f| f.name == fault.name) {
            Some(seen) if seen.other_java => *seen = fault,
            Some(_) => {}
            None => out.push(fault),
        }
    }
    out
}

fn wrong_game_files(text: &str) -> Vec<String> {
    super::crashcause::loader_findings(text)
        .into_iter()
        .filter_map(|f| match f {
            super::crashcause::LoaderFinding::WrongGame { file } => Some(file),
            _ => None,
        })
        .collect()
}

fn wrong_loader_file(text: &str) -> Option<String> {
    super::crashcause::loader_findings(text).into_iter().find_map(|f| match f {
        super::crashcause::LoaderFinding::WrongLoader { file, .. } => Some(file),
        _ => None,
    })
}

const FAULT_NAMES_SHOWN: usize = 3;

const OTHER_JAVA_REASON: &str = "Нужна другая версия Java для этой сборки.";

fn fault_list(faults: &[&ModFault]) -> String {
    let names: Vec<&str> = faults.iter().take(FAULT_NAMES_SHOWN).map(|f| f.name.as_str()).collect();
    let list = names.join(", ");
    if faults.len() > names.len() {
        return format!("{} и ещё {}", list, faults.len() - names.len());
    }
    list
}

/// Verdict for a resolution failure: name the jars, then say what to do with them.
fn mod_fault_reason(faults: &[ModFault]) -> String {
    let wrong_version: Vec<&ModFault> = faults.iter().filter(|f| f.wrong_version).collect();
    let list = fault_list(&faults.iter().filter(|f| !f.other_java).collect::<Vec<_>>());
    if !wrong_version.is_empty() {
        format!(
            "Моды собраны под другую версию игры: {}. Обнови их до версии сборки или убери из папки mods.",
            fault_list(&wrong_version)
        )
    } else if list.is_empty() {
        OTHER_JAVA_REASON.into()
    } else if faults.iter().any(|f| f.old_loader) {
        format!(
            "Модам нужен загрузчик новее, чем в сборке: {}. Обнови загрузчик в настройках сборки или убери эти моды.",
            list
        )
    } else {
        format!("Модам не хватает зависимостей: {}. Установи то, что они требуют, или убери их.", list)
    }
}

/// The requiring mod named alone reads as the missing one, and a dependency that
/// is installed in the wrong version reads as absent. Each requirement is named
/// as requiring mod → what it needs, with the version that is in the way.
fn missing_deps_reason(text: &str) -> Option<String> {
    let mut items: Vec<String> = vec![];
    for finding in super::crashcause::loader_findings(text) {
        let super::crashcause::LoaderFinding::Requires { by, dep, present, .. } = finding else { continue };
        if super::crashcause::is_platform_id(&dep.id) {
            continue;
        }
        let item = match present {
            Some(v) => format!("{} → {} (стоит {}, нужна другая версия)", by.name, dep.name, v),
            None => format!("{} → {}", by.name, dep.name),
        };
        if !items.contains(&item) {
            items.push(item);
        }
    }
    if items.is_empty() {
        return None;
    }
    let mut list = items.iter().take(FAULT_NAMES_SHOWN).cloned().collect::<Vec<_>>().join(", ");
    if items.len() > FAULT_NAMES_SHOWN {
        list = format!("{} и ещё {}", list, items.len() - FAULT_NAMES_SHOWN);
    }
    Some(format!("Модам не хватает зависимостей: {}. Установи то, что они требуют, или убери их.", list))
}

const CERTIFICATE_REJECTION_MARKERS: [&str; 4] =
    ["pkix path", "certification path", "certificate_unknown", "sslhandshakeexception"];

/// Only the loaders' own refusal lines: Forge prints "fmlcore-….jar is missing
/// mods.toml file" on every healthy start, so a loose "missing mods" match
/// labelled almost every Forge crash as a missing dependency.
const MISSING_DEPENDENCY_MARKERS: [&str; 4] = [
    "mandatory dependencies",
    "missingmodsexception",
    ", which is missing!",
    "but only the wrong version is present",
];

fn loader_reported_missing_dependency(low: &str) -> bool {
    low.lines()
        .filter(|l| !super::crashcause::is_recommendation(l))
        .any(|l| MISSING_DEPENDENCY_MARKERS.iter().any(|m| l.contains(m)))
}

/// The machine ran out of commit memory, not the game out of heap: the JVM
/// prints a bare "java.lang.OutOfMemoryError" next to these lines, so they must
/// be checked first. Raising -Xmx here reserves even more and crashes sooner.
const SYSTEM_MEMORY_MARKERS: [&str; 4] = [
    "native memory allocation",
    "insufficient memory for the java runtime environment",
    "could not reserve enough space",
    "paging file is too small",
];

pub(crate) const SYSTEM_MEMORY_REASON: &str = "Компьютеру не хватило памяти: её заняли другие программы. Закрой браузер и запусти игру снова.";

fn system_memory_exhausted(low: &str) -> bool {
    SYSTEM_MEMORY_MARKERS.iter().any(|m| low.contains(m))
}

fn auth_server_certificate_rejected(low: &str) -> bool {
    low.contains("failed to fetch metadata") && CERTIFICATE_REJECTION_MARKERS.iter().any(|m| low.contains(m))
}

pub(crate) const APP_CONTROL_REASON: &str = "Windows заблокировала библиотеку одного из модов (Интеллектуальное управление приложениями), поэтому моды не загрузились, хотя все они на месте. Открой «Безопасность Windows» → «Управление приложениями и браузером» → «Интеллектуальное управление приложениями», выключи его и запусти игру снова.";

fn app_control_blocked(low: &str) -> bool {
    low.lines().any(|l| {
        l.contains("unsatisfiedlinkerror")
            && (l.contains("политика управления приложениями заблокировала")
                || l.contains("application control policy has blocked")
                // LWJGL prints the number alone: ERROR_SYSTEM_INTEGRITY_POLICY_VIOLATION.
                || l.contains("(error code = 4551)"))
    })
}

const DISK_FULL_REASON: &str = "На диске с игрой кончилось место, и она не смогла записать свои файлы. Освободи пару гигабайт и запусти игру снова.";

/// What Windows, in the languages of our players, and Linux and macOS say when there is no room left. Only the exception
/// that ended the game counts: a mod may fail to write its cache and go on. 35 computers in three days of December 2026
/// were told to read the log.
fn disk_full(cause: &str) -> bool {
    const SAID: [&str; 8] = [
        "not enough space on the disk",
        "no space left on device",
        "za mało miejsca na dysku",
        "nicht genügend speicherplatz",
        "nicht genug speicherplatz",
        "espacio en disco insuficiente",
        "espace insuffisant sur le disque",
        "diskte yeterli yer yok",
    ];
    let low = cause.to_lowercase();
    SAID.iter().any(|s| low.contains(s)) || low.contains("недостаточно места на диске") || low.contains("недостатньо місця на диску")
}

/// Methods of `ResourceLocation` that came with 1.21 and that Forge put into 1.20.1: the first in 47.3.19, the rest in
/// 47.3.30 (its changelog, #10241 and #10428). A mod built with a fresh Forge calls them, a build pinned to an older one
/// dies on «NoSuchMethodError», and the mod was called one for another game: 43 computers and 124 crashes in 60 hours of
/// 26–28.12.2026.
const FORGE_BACKPORTS: [&str; 3] = ["resourcelocation.parse(", "resourcelocation.fromnamespaceandpath(", "resourcelocation.withdefaultnamespace("];
pub(crate) const FORGE_WITH_BACKPORTS: &str = "[47.3.30,)";

/// The jar that called such a method on a Forge that has none, as the stack names it.
pub(crate) fn needs_newer_forge(text: &str) -> Option<String> {
    const NOT_MODS: [&str; 7] = ["client-", "forge-", "fmlcore", "fmlloader", "javafmllanguage", "modlauncher", "eventbus"];
    let mut lines = text.lines().skip_while(|l| {
        let low = l.to_lowercase();
        !(low.contains("nosuchmethoderror") && FORGE_BACKPORTS.iter().any(|m| low.contains(m)))
    });
    lines.next()?;
    let low = text.to_lowercase();
    if low.contains("neoforge") {
        return None;
    }
    if let Some(version) = low.split("fml.forgeversion, ").nth(1).and_then(|v| v.split([',', ']']).next()) {
        if super::super::content::version_satisfies(version.trim(), FORGE_WITH_BACKPORTS) {
            return None;
        }
    }
    lines.take_while(|l| l.trim_start().starts_with("at ")).find_map(|l| {
        let jar = l.rsplit('[').find_map(|part| part.split_once(".jar").map(|(name, _)| name))?;
        let known = jar.to_lowercase();
        (!NOT_MODS.iter().any(|p| known.starts_with(p))).then(|| format!("{jar}.jar"))
    })
}

/// No mod is named: there is none to install, and «Установи arcania» sent players looking for it. The next start usually goes through.
pub(crate) const PACK_STOPPED_REASON: &str = "Arcania остановила запуск";
pub(crate) const MOD_OFFLINE_REASON: &str = "Моду не удалось скачать файл из интернета: соединение не установилось или оборвалось. Сам мод исправен, обновлять или отключать его не нужно. Проверь интернет, включи или выключи VPN и запусти игру ещё раз.";

const HEAP_EXHAUSTION_MARKERS: [&str; 3] = ["outofmemoryerror", "java heap space", "gc overhead limit exceeded"];

fn java_heap_exhausted(low: &str) -> bool {
    HEAP_EXHAUSTION_MARKERS.iter().any(|m| low.contains(m))
}

const VIDEO_MEMORY_MARKERS: [&str; 4] = ["gpuoutofmemoryexception", "gl_out_of_memory", "vk_error_out_of_device_memory", "opengl driver has encountered an out of memory"];

pub(crate) const VIDEO_MEMORY_REASON: &str = "Видеокарте не хватило своей памяти: игра просила больше, чем на ней есть. Оперативная память тут ни при чём, прибавлять её не нужно. Уменьши дальность прорисовки, убери тяжёлые ресурспаки и шейдеры и запусти игру снова.";

fn video_memory_exhausted(low: &str) -> bool {
    low.lines().any(|l| !l.contains("static final") && VIDEO_MEMORY_MARKERS.iter().any(|m| l.contains(m)))
}

const FROZEN_NVIDIA_REASON: &str = "Игра упала внутри драйвера видеокарты. Для этой видеокарты новых драйверов больше не выходит: установленный уже последний, и обновлять его бесполезно. Убери шейдеры, снизь настройки графики, а если это ноутбук — в настройках сборки переключи видеокарту.";

const FROZEN_NVIDIA_VULKAN_REASON: &str = "Игра упала внутри драйвера видеокарты. Для этой видеокарты новых драйверов больше не выходит, а эта версия игры рисует через Vulkan, с которым её последний драйвер не справляется. Выбери для сборки версию 1.21.x — она рисует через OpenGL и на этой видеокарте работает.";

fn runs_on_frozen_nvidia(text: &str) -> bool {
    text.lines().any(|l| {
        let low = l.to_lowercase();
        low.contains("nvidia")
            && ["geforce", "quadro", "titan"].iter().any(|m| low.contains(m))
            && super::gpu::nvidia_driver_frozen(l)
    })
}

/// Вердикт о вылете: текст игроку, хвост лога, стабильный класс для
/// телеметрии и сырая строка-причина (маскируется перед отправкой).
pub(crate) struct CrashVerdict {
    pub reason: String,
    pub tail: String,
    pub kind: &'static str,
    pub cause: String,
}

/// Отказ открыть окно — только по строкам, которые это и говорят, и только
/// если игра до окна не дошла. Голое «glfw» есть в любом отчёте о вылете
/// посреди игры: 112 из 344 «видеокарта не открыла окно» случились после
/// десяти минут игры (25.09.2026).
const GLES_WINDOW_FAILURE: &str = "could not create gles window surface";
const WINDOW_FAILURE_MARKERS: [&str; 13] = [
    "failed to create a glfw window with any profile",
    "vulkan loader library is missing",
    "failed to create window",
    "could not create the display window",
    GLES_WINDOW_FAILURE,
    "pixel format",
    "no opengl",
    "glfw error 65542",
    "glfw error 65543",
    "wglcreatecontext",
    "could not create context",
    "failed to initialize glfw",
    "opengl version is not supported",
];

const WINDOW_FAILURE_REASON: &str = "Игра не смогла открыть окно. Проверь, можно ли обновить драйвер видеокарты.";
const WAYLAND_GL_REASON: &str = "Игра не смогла открыть окно OpenGL. Попробуй войти в сеанс X11 или обновить драйвер видеокарты.";
const GRAPHICS_API_REASON: &str = "Игра вылетела при обращении к графической библиотеке. Проверь, можно ли обновить драйвер видеокарты.";

fn window_failure_reason(low: &str) -> &'static str {
    // The launcher may already have selected XWayland for the game. A separate X11
    // session is a troubleshooting option, not proof that Wayland caused the crash.
    if cfg!(target_os = "linux")
        && low.contains(GLES_WINDOW_FAILURE)
        && std::env::var("WAYLAND_DISPLAY").is_ok_and(|v| !v.trim().is_empty())
    {
        WAYLAND_GL_REASON
    } else {
        WINDOW_FAILURE_REASON
    }
}

fn window_failed(low: &str) -> bool {
    !super::crashcause::startup_finished(low) && WINDOW_FAILURE_MARKERS.iter().any(|m| low.contains(m))
}

const GRAPHICS_START_MARKERS: [&str; 2] = ["backend library: lwjgl", "trying gl version"];

const DISCRETE_FALLBACK_REASON: &str = "Игра закрылась, пока открывала окно. Лаунчер переключил сборку на встроенную видеокарту — запусти игру ещё раз. Вернуть прежний выбор можно в настройках сборки, пункт «Видеокарта».";

const FALLBACK_UNDONE_REASON: &str = "Игра закрылась и на встроенной видеокарте. Лаунчер вернул выбор «Авто».";

fn gpu_retry_verdict(kind: &'static str, reason: &str, retry_kind: &'static str, retry_reason: &str) -> (&'static str, String) {
    if matches!(kind, "gpu" | "gpu_driver" | "amd_driver" | "gpu_legacy") {
        (kind, format!("{reason}; {retry_reason}"))
    } else {
        (retry_kind, retry_reason.to_string())
    }
}

/// The integrated card was the launcher's choice after a crash, not the player's
/// (`set_profile_gpu` clears it). A build that crashes the same way on it gets
/// its card back: a one-off crash of a heavy pack used to leave a laptop with an
/// RTX on its integrated card for good, at a fraction of the FPS (11.11.2026).
pub const GPU_FALLBACK_KEY: &str = "gpuFallback";

/// `true`: the launcher moved the build to the integrated card. `false`: it did, the
/// build crashed the same way there and got "Auto" back — the card was not the cause,
/// so the launcher does not move it again: «Auto → integrated → Auto» went round on
/// every start. Unset: nothing tried (the player's own choice clears it).
fn gpu_fallback_state(settings: &serde_json::Value) -> Option<bool> {
    settings[GPU_FALLBACK_KEY].as_bool()
}

/// A weak or outdated second card can take the process down while the game
/// creates its window, with no Java exception at all: the log just stops.
fn died_bringing_up_graphics(kind: &str, cause: &str, text: &str) -> bool {
    let low = text.to_lowercase();
    if super::crashcause::startup_finished(&low) {
        return false;
    }
    match kind {
        "gpu" | "gpu_driver" | "amd_driver" | "gpu_legacy" => true,
        // Not "jvm_fatal": a JVM that died inside a video driver is already "gpu_driver",
        // so a fatal error in any other library says the card is not the cause.
        "unknown" | "native" if super::winfault::frame_in(text).is_none() => {
            GRAPHICS_START_MARKERS.iter().any(|m| low.contains(m))
                && !cause.split(" | ").any(super::crashcause::is_exception_line)
        }
        _ => false,
    }
}

const MIXIN_VERDICT_MARKERS: [&str; 4] = ["mixin apply failed", "mixin apply for mod ", "mixinapplyerror", "mixintransformererror"];

const LINKAGE_MARKERS: [&str; 4] = ["nosuchmethoderror", "noclassdeffounderror", "nosuchfielderror", "incompatibleclasschangeerror"];

/// Code of the game, its loader or its API: a mod that cannot link against it was
/// built for another game version. Anything else is another mod or a library,
/// and updating mods "to the build's version" does not help there.
const GAME_PACKAGES: [&str; 8] =
    ["net.minecraft", "net/minecraft", "com.mojang", "com/mojang", "net.fabricmc", "net/fabricmc", "net.neoforged", "net/neoforged"];

fn links_into_game(line: &str) -> bool {
    GAME_PACKAGES.iter().any(|p| line.contains(p))
}

const API_MISMATCH_GAME_REASON: &str =
    "Один из модов собран под другую версию игры: он зовёт код, которого в ней нет. Обнови моды сборки под её версию.";

const API_MISMATCH_LIBRARY_REASON: &str = "Один из модов зовёт код другого мода или библиотеки, которого нет в установленной версии: версии модов не сходятся между собой. Обнови мод из конца лога вместе с модами, от которых он зависит, или убери его.";

/// ModLauncher before 8.1.3 (Forge 1.16.x before 36.2.26, all of 1.16.4 and older on
/// ModLauncher) calls a JDK-internal constructor that Java 8u321 removed. The crash read
/// as «mod versions disagree» and sent the player after mods (Daniil1111, 07.12.2026).
fn old_modlauncher_on_new_java8(low: &str) -> bool {
    low.contains("nosuchmethoderror") && low.contains("manifestentryverifier") && low.contains("securejarhandler")
}

pub(crate) const OLD_MODLAUNCHER_JAVA8_REASON: &str = "Эта версия Forge не работает с Java 8 новее 8u312: загрузчик зовёт код, который из Java убрали. Нажми «Поставить Java 8u312» — лаунчер скачает подходящую Java, и сборка запустится на ней. Ещё можно обновить Forge сборки (для 1.16.5 — 36.2.26 или новее).";

const SODIUM_NEOFORGE_REASON: &str =
    "Sodium не работает с этой версией NeoForge (26.3.0.65 и новее): игра падает на старте. Отключи Sodium кнопкой ниже — без него сборка запустится.";

/// Every Sodium for 26.3 hooks this NeoForge method, which NeoForge 26.3.0.65
/// removed; offering another Sodium version only repeats the crash.
fn sodium_hook_gone_from_neoforge(low: &str) -> bool {
    low.contains("critical injection failure") && low.contains("extractvisibleblockentities$neoforge")
}

#[cfg(test)]
pub(crate) fn analyze_crash(game_dir: &Path, earlier: &Earlier) -> (String, String) {
    let v = crash_verdict(&crash_text(game_dir, earlier));
    (v.reason, v.tail)
}

/// A resource pack made for 1.21.9+ (pack.mcmeta without pack_format) in an older game: the next
/// launch switches it off (resourcepack_guard), so nothing else of the build is touched for it.
const RESOURCE_PACK_REASON: &str = "Ресурспак сборки сделан для новой версии игры и не загружается. Перед следующим запуском лаунчер его выключит — запусти игру ещё раз.";

fn unreadable_resource_pack(text: &str) -> bool {
    super::crashcause::died_of(text, "no key pack_format")
}

pub(crate) fn crash_verdict(text: &str) -> CrashVerdict {
    let low = text.to_lowercase();
    // "Problematic frame" is written by nothing but a JVM fatal-error log, so it
    // stands on its own: a truncated hs_err (the header cut off by a rotating
    // tail, a report the player pasted from the middle) must still be diagnosed.
    let fatal_jvm = low.contains("a fatal error has been detected by the java runtime")
        || low.contains("# problematic frame:");
    let gpu_vendor = fatal_jvm
        .then(|| problematic_frame(text))
        .flatten()
        .and_then(|f| gpu_driver_vendor(&f));
    let findings = super::crashcause::loader_findings(text);
    let missing_minecraft = findings.contains(&super::crashcause::LoaderFinding::MissingMinecraft);
    let package_clash = findings.iter().find_map(|f| match f {
        super::crashcause::LoaderFinding::PackageClash { a, b, .. } => Some((a.clone(), b.clone())),
        _ => None,
    });
    let failed_to_load = findings.iter().find_map(|f| match f {
        super::crashcause::LoaderFinding::FailedToLoad { by } => Some(by.name.clone()),
        _ => None,
    });
    let stopped = super::crashcause::stopped_by_pack(&findings);
    let faults = mod_faults_from(findings);
    let wrong_game = wrong_game_files(text);
    let verdict = |reason: String, kind: &'static str| CrashVerdict {
        reason,
        tail: crash_tail(text),
        kind,
        cause: super::crashcause::crash_cause(text),
    };
    let (reason, kind): (&str, &'static str) = if unreadable_resource_pack(text) {
        (RESOURCE_PACK_REASON, "resourcepack")
    } else if auth_server_certificate_rejected(&low) {
        ("Java этой сборки не доверяет сертификату сервера входа Millida, поэтому игра закрылась на старте. Чаще всего сертификат подменяет антивирус с проверкой защищённых соединений (Kaspersky, ESET, Dr.Web, AdGuard) — выключи в нём проверку HTTPS. Если на компьютере старая версия Java, поставь свежую кнопкой ниже.", "auth_cert")
    } else if system_memory_exhausted(&low) {
        (SYSTEM_MEMORY_REASON, "system_memory")
    } else if disk_full(&super::crashcause::crash_cause(text)) {
        (DISK_FULL_REASON, "disk_full")
    } else if app_control_blocked(&low) {
        (APP_CONTROL_REASON, "app_control")
    } else if video_memory_exhausted(&low) {
        (VIDEO_MEMORY_REASON, "gpu_memory")
    } else if java_heap_exhausted(&low) {
        ("Не хватило оперативной памяти. Добавь ОЗУ в настройках сборки.", "oom")
    } else if low.contains("unsupportedclassversionerror") || low.contains("class file version") || low.contains("compiled by a more recent version of the java") {
        (OTHER_JAVA_REASON, "java_version")
    } else if gpu_vendor == Some("NVIDIA") && runs_on_frozen_nvidia(text) {
        let reason = if low.contains("using graphics backend vulkan") { FROZEN_NVIDIA_VULKAN_REASON } else { FROZEN_NVIDIA_REASON };
        return verdict(reason.to_string(), "gpu_legacy");
    } else if gpu_vendor == Some("") && window_failed(&low) {
        (window_failure_reason(&low), "gpu")
    } else if let Some(vendor) = gpu_vendor.filter(|_| !own_mod_in_native_stack(text)) {
        if vendor.is_empty() {
            (GRAPHICS_API_REASON, "gpu")
        } else {
            let kind = if vendor == "AMD" { "amd_driver" } else { "gpu_driver" };
            return verdict(driver_crash_reason(vendor), kind);
        }
    } else if fatal_jvm {
        ("Java аварийно завершилась. Отчёт hs_err_pid лежит в папке сборки — пришли его в поддержку.", "jvm_fatal")
    } else if missing_minecraft {
        ("Загрузчик не нашёл Minecraft. Нажми «Починить сборку», чтобы проверить файлы игры.", "corrupt_files")
    } else if super::crashfix::renderer_missing(&low) {
        (super::crashfix::RENDERER_MISSING_REASON, "missing_renderer")
    } else if stopped {
        (PACK_STOPPED_REASON, "pack_stopped")
    } else if !faults.is_empty() {
        let kind = if faults.iter().any(|f| f.wrong_version) {
            "wrong_mc"
        } else if faults.iter().any(|f| f.old_loader) {
            "old_loader"
        } else if faults.iter().all(|f| f.other_java) {
            "java_version"
        } else {
            "missing_deps"
        };
        let reason = if kind == "missing_deps" { missing_deps_reason(text).unwrap_or_else(|| mod_fault_reason(&faults)) } else { mod_fault_reason(&faults) };
        return verdict(reason, kind);
    } else if loader_reported_missing_dependency(&low) {
        ("Не хватает зависимости одного из модов.", "missing_deps")
    } else if let Some(file) = wrong_game.first() {
        let reason = if wrong_game.len() > 1 {
            format!(
                "Мод собран под другую версию игры: {} и ещё {}. Поставь его версию под игру сборки или убери из папки mods.",
                file,
                wrong_game.len() - 1
            )
        } else {
            format!("Мод собран под другую версию игры: {}. Поставь его версию под игру сборки или убери из папки mods.", file)
        };
        return verdict(reason, "wrong_mc");
    } else if let Some(file) = wrong_loader_file(text) {
        return verdict(format!("В папке mods лежит мод для другого загрузчика: {}. Поставь версию под загрузчик сборки или убери его.", file), "wrong_loader");
    } else if let Some((a, b)) = package_clash {
        return verdict(format!("Моды «{}» и «{}» не могут стоять вместе: в них одна и та же часть.", a, b), "conflict");
    } else if super::crashcause::mod_lost_the_network(text) {
        (MOD_OFFLINE_REASON, "network")
    } else if low.contains("duplicate mod")
        || low.contains("incompatible mods found")
        || low.contains("incompatible mod set")
        || low.contains("incompatibilities between mods")
        || low.contains("present in multiple files")
    {
        ("Конфликт модов — есть дубли или несовместимые моды.", "conflict")
    } else if sodium_hook_gone_from_neoforge(&low) {
        (SODIUM_NEOFORGE_REASON, "mixin")
    } else if old_modlauncher_on_new_java8(&low) {
        (OLD_MODLAUNCHER_JAVA8_REASON, "java_version")
    } else if super::crashfix::refused_java_level(text).is_some() {
        (API_MISMATCH_GAME_REASON, "api_mismatch")
    } else if let Some(name) = needs_newer_forge(text) {
        return verdict(mod_fault_reason(&[ModFault { name, wrong_version: false, old_loader: true, other_java: false }]), "old_loader");
    } else if super::crashcause::mixin_failed_fatally(text, &MIXIN_VERDICT_MARKERS) {
        ("Один из модов не подошёл к этой версии игры (ошибка миксина).", "mixin")
    } else if let Some(line) = super::crashcause::fatal_line_with(text, &LINKAGE_MARKERS) {
        // Загрузчик пропустил мод, а код внутри него зовёт то, чего в этой версии
        // игры уже нет. Так падает сборка, перенесённая на другую версию, — часто
        // не на запуске, а при входе на сервер, когда мод впервые доходит до дела.
        let reason = if links_into_game(&line) { API_MISMATCH_GAME_REASON } else { API_MISMATCH_LIBRARY_REASON };
        (reason, "api_mismatch")
    } else if window_failed(&low) {
        (window_failure_reason(&low), "gpu")
    } else if let Some((reason, kind)) = frequent_cause(&low) {
        (reason, kind)
    } else if let Some(name) = failed_to_load {
        return verdict(format!("Мод «{}» не смог запуститься, и загрузчик остановил игру.", name), "mod_loading");
    } else if text.trim().is_empty() {
        ("Игра закрылась без единой строчки в логе — чаще всего её закрыл антивирус. Добавь папку игры в исключения.", "no_log")
    } else {
        ("Игра вылетела. Загляни в лог — там причина.", "unknown")
    };
    verdict(reason.to_string(), kind)
}

/// Частые вылеты, которые раньше оседали в «unknown» (разбор 30.11.2026: ~9 тыс. игроков за 3 дня
/// из 18 тыс. с вылетом). Каждая запись — признак в логе, текст игроку и стабильный класс. Слова в тексте
/// подобраны под `crashfix::diagnose`: «оператив» даёт кнопку памяти, «Java … верси» — кнопку Java,
/// «драйвер видеокарты» — ссылку на сайт производителя, а у повреждённых файлов главной остаётся «Починить сборку».
const FREQUENT_CAUSES: [(&[&str], &str, &str); 8] = [
    (
        &["zip end header not found", "invalid or corrupt jarfile", "zip file is empty"],
        "Файл игры или мода повреждён (обрыв загрузки или сбой диска). Нажми «Починить сборку» — лаунчер проверит файлы и перекачает битые.",
        "corrupt_files",
    ),
    (
        &["headlessexception"],
        "У этой Java нет графической части (headless), и окно игры она открыть не может. Поставь обычную Java нужной версии кнопкой ниже.",
        "java_headless",
    ),
    (
        &["unable to create openal context", "failed to open openal device"],
        "Игре не удалось включить звук: в Windows не выбрано устройство вывода звука или оно занято. Подключи наушники или колонки, выбери их в настройках звука Windows и запусти игру снова.",
        "audio",
    ),
    (
        &["installed intel graphics driver is not compatible"],
        super::driveradvice::INTEL_DRIVER_REASON,
        "gpu_driver",
    ),
    (
        &["vk_error_device_lost"],
        "Драйвер видеокарты не справился с Vulkan. Перейди на OpenGL кнопкой ниже.",
        "gpu_driver",
    ),
    (
        &["failed to complete gpu fence"],
        "Видеокарта не справилась с кадром. Обнови драйвер видеокарты до последней версии, а если это ноутбук — в настройках сборки переключи видеокарту.",
        "gpu_driver",
    ),
    (
        &["detected that a single server tick took too long"],
        "Игра зависла: один шаг мира тянулся слишком долго, и она закрылась сама. Чаще всего не хватает оперативной памяти или сборка слишком тяжёлая — добавь памяти в настройках сборки.",
        "watchdog",
    ),
    (
        &["mod loading has failed", "modloadingexception"],
        "Загрузчик не смог запустить моды сборки. Выключи виновный мод кнопкой ниже или убери моды, добавленные последними.",
        "mod_loading",
    ),
];

const VOICE_MOD_MARKS: [&str; 4] = ["plasmovoice", "su.plo.voice", "[voicechat]", "de.maxhenkel.voicechat"];

fn audio_failed(low: &str, marks: &[&str]) -> bool {
    !low.contains("sound engine started")
        && low.lines().any(|l| marks.iter().any(|m| l.contains(m)) && !VOICE_MOD_MARKS.iter().any(|v| l.contains(v)))
}

fn frequent_cause(low: &str) -> Option<(&'static str, &'static str)> {
    FREQUENT_CAUSES
        .iter()
        .find(|(marks, _, kind)| if *kind == "audio" { audio_failed(low, marks) } else { marks.iter().any(|m| low.contains(m)) })
        .map(|(_, reason, kind)| (*reason, *kind))
}

const TAIL_LINES: usize = 18;

pub(super) fn crash_tail(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(TAIL_LINES)..].join("\n")
}

/// The one crash the player can fix themselves, and the only one where naming the
/// vendor changes what they do: an access violation inside the video driver is
/// almost always an outdated driver, and on a laptop the other card often works
/// straight away.
fn driver_crash_reason(vendor: &str) -> String {
    let whose = format!("видеокарты {vendor}");
    format!(
        "Игра упала внутри драйвера {} — сама игра тут ни при чём. Обнови драйвер видеокарты до последней версии, \
         а если это ноутбук — в настройках сборки переключи видеокарту.",
        whose
    )
}

/// Game output is emitted to the webview in batches: mod loaders dump thousands
/// of lines at startup and one event per line stalls the UI thread.
const LOG_FLUSH_MS: u64 = 120;
/// The console view keeps only the last 800 lines, so older batched lines are
/// dropped; the full output still goes to the log file.
const LOG_BATCH_MAX: usize = 800;

/// Mojang's log4j config makes the game print every message as an XML event.
/// Parse it back into the plain `[thread/LEVEL]: message` form of latest.log.
#[derive(Default)]
struct Log4jFilter {
    head: String,
    cdata: bool,
    buf: String,
}

fn xml_attr(line: &str, name: &str) -> String {
    let key = format!("{}=\"", name);
    line.find(&key)
        .map(|i| &line[i + key.len()..])
        .and_then(|rest| rest.find('"').map(|e| rest[..e].to_string()))
        .unwrap_or_default()
}

impl Log4jFilter {
    fn feed(&mut self, raw: &str) -> Vec<String> {
        let line = raw.trim_end_matches(['\r', '\n']);
        if self.cdata {
            if let Some(end) = line.find("]]>") {
                self.buf.push_str(&line[..end]);
                self.cdata = false;
                return self.flush();
            }
            self.buf.push_str(line);
            self.buf.push('\n');
            return vec![];
        }
        let t = line.trim_start();
        if !t.starts_with("<log4j:") && !t.starts_with("</log4j:") {
            return vec![line.to_string()];
        }
        if t.starts_with("<log4j:Event") {
            let thread = xml_attr(t, "thread");
            let level = xml_attr(t, "level");
            self.head = match (thread.is_empty(), level.is_empty()) {
                (true, true) => String::new(),
                (true, false) => format!("[{}]: ", level),
                (false, true) => format!("[{}]: ", thread),
                _ => format!("[{}/{}]: ", thread, level),
            };
            if !t.contains("<![CDATA[") {
                return vec![];
            }
        }
        if let Some(i) = t.find("<![CDATA[") {
            let rest = &t[i + "<![CDATA[".len()..];
            if let Some(end) = rest.find("]]>") {
                self.buf.push_str(&rest[..end]);
                return self.flush();
            }
            self.buf.push_str(rest);
            self.buf.push('\n');
            self.cdata = true;
        }
        vec![]
    }

    fn flush(&mut self) -> Vec<String> {
        let body = std::mem::take(&mut self.buf);
        let head = self.head.clone();
        body.lines()
            .enumerate()
            .map(|(i, l)| if i == 0 { format!("{}{}", head, l) } else { l.to_string() })
            .collect()
    }
}

pub(super) fn spawn_log_reader(
    reader: Box<dyn std::io::Read + Send>,
    file: Arc<Mutex<std::fs::File>>,
    app: AppHandle,
    server: ServerSlot,
) -> Arc<std::sync::atomic::AtomicBool> {
    spawn_log_reader_probed(reader, file, app, server, None)
}

/// The same reader, and every line it sees is also shown to `probe`, which notes the moment the
/// game says it made its window.
pub(super) fn spawn_log_reader_probed(
    reader: Box<dyn std::io::Read + Send>,
    file: Arc<Mutex<std::fs::File>>,
    app: AppHandle,
    server: ServerSlot,
    probe: Option<Arc<super::launch_perf::WindowProbe>>,
) -> Arc<std::sync::atomic::AtomicBool> {
    let batch: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let done = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let finished = done.clone();

    let (b, d, a) = (batch.clone(), done.clone(), app.clone());
    std::thread::spawn(move || {
        use std::sync::atomic::Ordering;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(LOG_FLUSH_MS));
            let lines = b.lock().map(|mut v| std::mem::take(&mut *v)).unwrap_or_default();
            if !lines.is_empty() {
                // The screen gets only masked lines; the file on disk was written raw.
                let shown = super::livelog::publish_live_log(&a, &lines);
                let _ = a.emit("game-log", shown);
            }
            if d.load(Ordering::Relaxed) {
                break;
            }
        }
    });

    let app_hop = app.clone();
    std::thread::spawn(move || {
        use std::io::{BufRead, Write};
        let mut buf = std::io::BufReader::new(reader);
        let mut raw: Vec<u8> = Vec::new();
        let mut filter = Log4jFilter::default();
        let mut kick = super::session_kick::KickWatch::default();
        loop {
            raw.clear();
            // read_until, not read_line: a single byte the console code page
            // wrote instead of UTF-8 used to abort the reader for the whole
            // session, so a Russian mod name silently ended the log.
            match buf.read_until(b'\n', &mut raw) {
                Ok(0) => break,
                Ok(_) => {
                    let line = decode_log_bytes(&raw);
                    let out = filter.feed(&line);
                    if out.is_empty() {
                        continue;
                    }
                    if let Ok(mut f) = file.lock() {
                        for l in &out {
                            let _ = f.write_all(l.as_bytes());
                            let _ = f.write_all(b"\n");
                        }
                    }
                    for l in &out {
                        if let Some(probe) = &probe {
                            probe.feed(l);
                        }
                        if let Some(addr) = kick.feed(l) {
                            crate::background::emit_main(&app_hop, "session-kicked", addr);
                        }
                        track_server_hop(l, &server, &app_hop);
                    }
                    if let Ok(mut v) = batch.lock() {
                        for l in out {
                            if v.len() >= LOG_BATCH_MAX {
                                v.remove(0);
                            }
                            v.push(l);
                        }
                    }
                }
                Err(_) => break,
            }
        }
        done.store(true, std::sync::atomic::Ordering::Relaxed);
    });
    finished
}

/// User-selected Java for a profile, then the Java chosen in settings for every
/// build; a missing or no longer allowed path falls back to the bundled JRE. The
/// setting is re-checked here because the file on disk may have been written by
/// an older build that did not validate it.
/// Java version the user pinned for this build by number. The runtime is fetched
/// at launch rather than resolved to a path once, so removing it in settings
/// reinstalls it instead of silently dropping the build back to the automatic
/// major.
pub fn profile_java_major(profile: &str) -> Option<u64> {
    std::fs::read(profile_dir(profile).join("millida-settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|s| s["javaMajor"].as_u64())
        .filter(|m| JAVA_MAJORS.contains(m))
}

pub fn profile_java(profile: &str) -> Option<PathBuf> {
    let own = std::fs::read(profile_dir(profile).join("millida-settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|s| {
            s["javaPath"]
                .as_str()
                .map(str::trim)
                .filter(|p| !p.is_empty() && java_path_allowed(Path::new(p)))
                .map(PathBuf::from)
        });
    own.or_else(default_java)
}

/// The single answer to "which Java does this build run on": a pinned version
/// number first — fetched here, so a runtime removed in settings comes back
/// instead of silently downgrading the build — then a chosen path, then the
/// automatic major from the version metadata.
pub(crate) async fn resolve_profile_java(app: &AppHandle, profile: &str) -> Result<Option<PathBuf>, String> {
    match profile_java_major(profile) {
        Some(m) => Ok(Some(ensure_java_vendor(app, m, profile_java_vendor(profile)).await?)),
        None => Ok(profile_java(profile)),
    }
}

/// `resolve_profile_java` without the download: the lobby prepares a build only with the Java
/// that is already on this computer.
pub(crate) fn profile_java_present(profile: &str) -> Result<Option<PathBuf>, String> {
    match profile_java_major(profile) {
        Some(m) => java_vendor_present(m, profile_java_vendor(profile)).map(Some).ok_or_else(|| NOT_READY.to_string()),
        None => Ok(profile_java(profile)),
    }
}

/// JVM flags that hand the JVM something to execute: native/Java agents, hooks
/// fired on VM errors, and options that decide which classes get loaded.
///
/// This black list only guards flags from our own API (pack launch tokens) and
/// from loader version jsons. Flags a player or a shared build can write go
/// through the white list in `user_jvm_arg_allowed`.
const BLOCKED_JVM_PREFIXES: &[&str] = &[
    "-javaagent",
    "-agentlib",
    "-agentpath",
    "-xrun",
    "-xbootclasspath",
    "-xx:onerror",
    "-xx:onoutofmemoryerror",
    "-xx:abortvmonexception",
    "-xx:vmoptionsfile",
    "-xx:flightrecorderoptions",
    "--class-path=",
    "--module-path=",
    "--upgrade-module-path=",
    "--patch-module=",
    // not code by themselves, but each one redirects what the game loads or
    // where the JVM writes: a log4j config with a JNDI appender, an extra mod
    // folder, native libraries from anywhere, arbitrary file writes
    "-djava.library.path",
    "-dlog4j.configurationfile",
    "-dlog4j2.configurationfile",
    "-dfabric.addmods",
    "-dfabric.loadmods",
    "-djava.system.class.loader",
    "-djava.security.manager",
    "-djava.security.policy",
    "-djdk.attach.allowattachself",
    "-xx:heapdumppath",
    "-xx:errorfile",
    "-xx:logfile",
    "-xx:startflightrecording",
    "-xlog",
    "-xloggc",
    "-xshare:",
    "-xx:sharedarchivefile",
];

/// Same idea, but for flags whose value is a separate token: matching them by
/// prefix would also reject unrelated options starting with the same letters.
const BLOCKED_JVM_EXACT: &[&str] = &[
    "-cp",
    "-classpath",
    "--class-path",
    "-p",
    "--module-path",
    "--upgrade-module-path",
    "--patch-module",
];

/// Everything the JVM would treat as an argument file (`@file`) or as the main
/// class is rejected as well: only real flags belong in this setting.
pub fn jvm_arg_allowed(arg: &str) -> bool {
    let a = arg.trim();
    if !a.starts_with('-') {
        return false;
    }
    let low = a.to_ascii_lowercase();
    !BLOCKED_JVM_EXACT.contains(&low.as_str()) && !BLOCKED_JVM_PREFIXES.iter().any(|p| low.starts_with(p))
}

/// `-XX:+Name` / `-XX:-Name` switches a player may set: GC choice and the
/// tuning switches from the popular guides (Aikar, Obydux, ZGC/Shenandoah
/// guides). Anything not listed is refused rather than guessed about.
const USER_XX_BOOL: &[&str] = &[
    "UseG1GC", "UseZGC", "ZGenerational", "UseShenandoahGC", "UseParallelGC", "UseSerialGC",
    "UseConcMarkSweepGC", "UseParNewGC", "ParallelRefProcEnabled", "UnlockExperimentalVMOptions",
    "UnlockDiagnosticVMOptions", "DisableExplicitGC", "ExplicitGCInvokesConcurrent", "AlwaysPreTouch",
    "PerfDisableSharedMem", "UseLargePages", "UseTransparentHugePages", "UseStringDeduplication",
    "UseCompressedOops", "UseCompressedClassPointers", "UseNUMA", "UseFastUnorderedTimeStamps",
    "UseVectorCmov", "UseCriticalJavaThreadPriority", "OmitStackTraceInFastThrow", "UseAdaptiveSizePolicy",
    "UseCondCardMark", "UseFPUForSpilling", "AggressiveOpts", "DisableAttachMechanism",
    "UseDynamicNumberOfGCThreads", "ZUncommit", "ZProactive", "ShenandoahUncommit", "UseJVMCICompiler",
    "EnableJVMCI", "EagerJVMCI", "UseCodeCacheFlushing", "SegmentedCodeCache", "TieredCompilation",
    "UseTLAB", "ResizeTLAB", "UseCMSInitiatingOccupancyOnly", "CMSParallelRemarkEnabled",
    "UseLoopPredicate", "RangeCheckElimination", "EliminateLocks", "DoEscapeAnalysis",
    "OptimizeStringConcat", "UseStringCache", "UseCompressedStrings",
    "UseXMMForArrayCopy", "UseThreadPriorities", "UseBiasedLocking", "UseAES", "UseAESIntrinsics",
    "UseSHA", "UseFMA", "UseNewLongLShift", "UseXmmI2D", "UseXmmI2F", "UseXmmLoadAndClearUpper",
    "UseXmmRegToRegMoveAll", "UseInlineCaches", "UseVectorizedMismatchIntrinsic", "UseTypeProfile",
    "UseJVMCINativeLibrary", "AlwaysActAsServerClassMachine", "UseFastJNIAccessors",
    // Флаги JIT из гайдов по FPS (Obydux, GraalVM): фильтр 24.09 молча их выкидывал.
    "UseFastStosb", "OptimizeFill", "UseSuperWord", "AlignVector", "UseLargePagesInMetaspace",
    "EnableJVMCIProduct",
];

/// `-XX:Name=<number>` (or a bare word such as a Shenandoah mode) a player may set.
const USER_XX_VALUE: &[&str] = &[
    "MaxGCPauseMillis", "G1NewSizePercent", "G1MaxNewSizePercent", "G1HeapRegionSize", "G1ReservePercent",
    "G1HeapWastePercent", "G1MixedGCCountTarget", "InitiatingHeapOccupancyPercent",
    "G1MixedGCLiveThresholdPercent", "G1RSetUpdatingPauseTimePercent", "G1ConcRefinementThreads",
    "G1SATBBufferEnqueueingThresholdPercent", "G1ConcMarkStepDurationMillis", "G1ConcRSHotCardLimit",
    "G1ConcRefinementServiceIntervalMillis", "G1PeriodicGCInterval", "SurvivorRatio", "MaxTenuringThreshold",
    "ParallelGCThreads", "ConcGCThreads", "ReservedCodeCacheSize", "MaxMetaspaceSize", "MetaspaceSize",
    "CICompilerCount", "NmethodSweepActivity", "LargePageSizeInBytes", "AllocatePrefetchStyle",
    "ThreadPriorityPolicy", "SoftRefLRUPolicyMSPerMB", "MaxInlineLevel", "MaxInlineSize", "FreqInlineSize",
    "InlineSmallCode", "MaxNodeLimit", "NodeLimitFudgeFactor", "LoopUnrollLimit", "ZCollectionInterval",
    "ZAllocationSpikeTolerance", "ZUncommitDelay", "ShenandoahGCMode", "ShenandoahGCHeuristics",
    "CMSInitiatingOccupancyFraction", "NewRatio", "NewSize", "MaxNewSize", "MaxDirectMemorySize",
    "TrimNativeHeapInterval", "GCTimeRatio", "AutoBoxCacheMax", "UseAVX", "UseSSE", "MaxRAMPercentage",
    "InitialRAMPercentage", "MinRAMPercentage", "MaxHeapFreeRatio", "MinHeapFreeRatio", "ThreadStackSize",
    "CompileThreshold", "Tier4InvocationThreshold", "MaxRAM", "SoftMaxHeapSize",
    "NonNMethodCodeHeapSize", "ProfiledCodeHeapSize", "NonProfiledCodeHeapSize", "JVMCIThreads",
];

/// `-D` properties a player may set: encodings, the well-known Forge/FML and
/// networking switches, Log4Shell mitigation, locale. Properties that make the
/// game load something (log4j config files, extra mod folders, native library
/// paths, class loaders) are exactly what a malicious share would use.
const USER_D_PROPS: &[&str] = &[
    "file.encoding", "sun.jnu.encoding", "sun.stdout.encoding", "sun.stderr.encoding", "stdout.encoding",
    "stderr.encoding", "fml.ignoreInvalidMinecraftCertificates", "fml.ignorePatchDiscrepancies",
    "fml.earlyprogresswindow", "fml.readTimeout", "fml.loginTimeout", "java.net.preferIPv4Stack",
    "java.net.preferIPv6Addresses", "java.net.useSystemProxies", "log4j2.formatMsgNoLookups",
    "user.language", "user.country", "user.region", "java.awt.headless", "sun.java2d.opengl",
    "sun.java2d.d3d", "sun.java2d.noddraw", "org.lwjgl.opengl.Display.allowSoftwareOpenGL",
    "org.lwjgl.util.NoChecks", "java.util.concurrent.ForkJoinPool.common.parallelism", "sun.rmi.dgc.server.gcInterval",
    "sun.rmi.dgc.client.gcInterval", "jdk.gamemode", "forge.logging.console.level", "forge.logging.markers",
    "fabric.skipMcProvider", "sodium.checks.issue2561", "mixin.env.disableRefMap",
];

fn size_value_ok(v: &str) -> bool {
    let digits = v.trim_end_matches(['k', 'K', 'm', 'M', 'g', 'G', 't', 'T']);
    !digits.is_empty() && digits.len() <= 12 && v.len() - digits.len() <= 1 && digits.bytes().all(|b| b.is_ascii_digit())
}

/// Numbers, sizes (`8M`) and bare words (`generational`, `adaptive`): nothing
/// that can name a file.
fn xx_value_ok(v: &str) -> bool {
    size_value_ok(v)
        || (v.len() <= 32 && !v.is_empty() && v.bytes().all(|b| b.is_ascii_alphabetic()))
        || (v.len() <= 16 && v.parse::<f64>().is_ok() && v.bytes().all(|b| b.is_ascii_digit() || b == b'.'))
}

fn d_value_ok(v: &str) -> bool {
    v.len() <= 64 && v.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// White list for flags a player (or a shared build, or a stored setting) can
/// write: heap and stack sizes, listed `-XX` GC/performance options, listed
/// `-D` properties and `--add-opens/--add-exports`. Everything else — agents,
/// hooks, file-writing and file-loading options — is refused.
pub fn user_jvm_arg_allowed(arg: &str) -> bool {
    let a = arg.trim();
    if a != arg || a.is_empty() {
        return false;
    }
    for x in ["-Xmx", "-Xms", "-Xss", "-Xmn"] {
        if let Some(v) = a.strip_prefix(x) {
            // A heap size without a unit is bytes to the JVM: -Xmx4096 stops it at start.
            let heap = x == "-Xmx" || x == "-Xms";
            return size_value_ok(v) && (!heap || v.ends_with(|c: char| c.is_ascii_alphabetic()));
        }
    }
    if let Some(rest) = a.strip_prefix("-XX:") {
        if let Some(name) = rest.strip_prefix('+').or_else(|| rest.strip_prefix('-')) {
            return USER_XX_BOOL.contains(&name);
        }
        if let Some((name, v)) = rest.split_once('=') {
            return USER_XX_VALUE.contains(&name) && xx_value_ok(v);
        }
        return false;
    }
    if let Some(rest) = a.strip_prefix("-D") {
        let (name, v) = rest.split_once('=').unwrap_or((rest, ""));
        return USER_D_PROPS.contains(&name) && d_value_ok(v);
    }
    for x in ["--add-opens=", "--add-exports="] {
        if let Some(v) = a.strip_prefix(x) {
            let Some((what, to)) = v.split_once('=') else { return false };
            return !what.is_empty()
                && what.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'/'))
                && !to.is_empty()
                && to.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b',' | b'-'));
        }
    }
    false
}

/// The first argument the launcher refuses to pass on, if any.
pub fn rejected_jvm_arg(raw: &str) -> Option<String> {
    raw.split_whitespace().find(|a| !user_jvm_arg_allowed(a)).map(str::to_string)
}

pub fn sanitize_jvm_args(raw: &str) -> Vec<String> {
    raw.split_whitespace().filter(|a| user_jvm_arg_allowed(a)).map(str::to_string).collect()
}

/// Flags whose value is the next token in a loader json (Forge 1.17+ lays out
/// its module path this way).
const LOADER_VALUE_FLAGS: &[&str] = &["-p", "--module-path", "--add-modules", "--add-opens", "--add-exports", "--add-reads"];
/// Flags dropped together with their value token.
const LOADER_DROP_WITH_VALUE: &[&str] = &["-cp", "-classpath", "--class-path", "--upgrade-module-path", "--patch-module"];

/// `arguments.jvm` of a non-Mojang version json (Fabric/Quilt meta, a Forge
/// installer's profile). The black list applies; the module-path flags Forge
/// needs are kept together with their value, and a bare token is only accepted
/// as such a value — anywhere else the JVM would take it as the main class.
pub(crate) fn filter_loader_jvm_args(list: Vec<String>) -> Vec<String> {
    let mut out = Vec::with_capacity(list.len());
    let mut expect_value = false;
    let mut skip_value = false;
    for a in list {
        if skip_value {
            skip_value = false;
            if !a.starts_with('-') {
                continue;
            }
        }
        if expect_value {
            expect_value = false;
            if !a.starts_with('-') && !a.starts_with('@') {
                out.push(a);
                continue;
            }
        }
        let low = a.to_ascii_lowercase();
        if LOADER_VALUE_FLAGS.contains(&low.as_str()) {
            out.push(a);
            expect_value = true;
        } else if LOADER_DROP_WITH_VALUE.contains(&low.as_str()) {
            skip_value = true;
        } else if jvm_arg_allowed(&a) {
            out.push(a);
        }
    }
    if expect_value {
        // a value flag at the very end has no value: drop it
        out.pop();
    }
    out
}

/// The uuid the game is started with: the account's own whenever it is known,
/// even when its session could not be had, otherwise the offline uuid derived
/// from the nick. Worlds key quests, advancements and LAN inventories by uuid.
pub(super) fn session_uuid(auth: &Auth, nick: &str) -> String {
    if !auth.uuid.is_empty() { auth.uuid.clone() } else { offline_uuid(nick) }
}

/// The same account without a usable session: the game starts offline yet stays
/// the same player in every world.
pub(crate) fn offline_keeping_uuid(auth: &Auth) -> Auth {
    Auth { uuid: auth.uuid.clone(), ..Auth::default() }
}

/// Builds jvm+game arguments from the version json, expanding `${...}` placeholders.
#[cfg(test)]
#[allow(clippy::too_many_arguments)]
pub(crate) fn build_args(
    v: &Value,
    main_class: &str,
    classpath: &[PathBuf],
    nick: &str,
    game_dir: &Path,
    assets_root: &Path,
    natives_dir: &Path,
    libraries_dir: &Path,
    auth: &Auth,
) -> Vec<String> {
    build_args_on(v, main_class, classpath, nick, game_dir, assets_root, natives_dir, libraries_dir, auth, &Platform::host())
}

/// `build_args` for the given system: its rules pick the arguments, its separator joins the classpath.
#[allow(clippy::too_many_arguments)]
pub(crate) fn build_args_on(
    v: &Value,
    main_class: &str,
    classpath: &[PathBuf],
    nick: &str,
    game_dir: &Path,
    assets_root: &Path,
    natives_dir: &Path,
    libraries_dir: &Path,
    auth: &Auth,
    platform: &Platform,
) -> Vec<String> {
    let sep = platform.path_sep();
    let cp = classpath
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(sep);
    let primary_jar = classpath.last().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    // Online session needs user_type=msa; offline mode expects a name-derived
    // uuid, token "0" and user_type=legacy.
    let online = !auth.token.is_empty();
    let uuid = session_uuid(auth, nick);
    // The Microsoft token goes only into the arguments of the game itself (like in any launcher). Offline mode puts "0".
    let token = if online { auth.token.clone() } else { "0".to_string() };
    let user_type = if online { "msa" } else { "legacy" };
    let xuid = if auth.xuid.is_empty() { "0".to_string() } else { auth.xuid.clone() };
    // 1.7.6-1.8.9 pass `--userProperties ${user_properties}` and hand the value
    // straight to Gson: an unexpanded placeholder is a syntax error that kills
    // the game before the window opens. 1.6.4 and older want `${auth_session}`
    // and `${game_assets}` instead, and 1.5.2 has no named argument for the
    // nickname at all — a missed placeholder there becomes the player's name.
    let session = format!("token:{}:{}", token, uuid);
    // Only a virtual asset index has a laid-out directory; newer versions read
    // the object store and never reference `${game_assets}`.
    let game_assets = v["millidaGameAssets"]
        .as_str()
        .map(String::from)
        .unwrap_or_else(|| assets_root.to_string_lossy().to_string());
    let subst = |s: &str| -> String {
        s.replace("${auth_player_name}", nick)
            .replace("${user_properties}", "{}")
            .replace("${user_property_map}", "{}")
            .replace("${auth_session}", &session)
            .replace("${game_assets}", &game_assets)
            .replace("${profile_name}", "Millida")
            .replace("${version_name}", v["id"].as_str().unwrap_or(""))
            .replace("${game_directory}", &game_dir.to_string_lossy())
            .replace("${assets_root}", &assets_root.to_string_lossy())
            .replace("${assets_index_name}", v["assetIndex"]["id"].as_str().unwrap_or(""))
            .replace("${auth_uuid}", &uuid)
            .replace("${auth_access_token}", &token)
            .replace("${clientid}", "millida")
            .replace("${auth_xuid}", &xuid)
            .replace("${user_type}", user_type)
            .replace("${version_type}", v["type"].as_str().unwrap_or("release"))
            .replace("${natives_directory}", &natives_dir.to_string_lossy())
            .replace("${library_directory}", &libraries_dir.to_string_lossy())
            .replace("${classpath_separator}", sep)
            .replace("${primary_jar}", &primary_jar)
            .replace("${launcher_name}", "MillidaLauncher")
            .replace("${launcher_version}", "0.1")
            .replace("${classpath}", &cp)
    };
    let mut args: Vec<String> = vec![];
    let collect = |list: &Value, args: &mut Vec<String>| {
        if let Some(arr) = list.as_array() {
            for a in arr {
                if let Some(s) = a.as_str() {
                    args.push(subst(s));
                } else if rules_allow_on(&a["rules"], platform) {
                    if let Some(s) = a["value"].as_str() {
                        args.push(subst(s));
                    } else if let Some(vals) = a["value"].as_array() {
                        for s in vals {
                            args.push(subst(s.as_str().unwrap_or("")));
                        }
                    }
                }
            }
        }
    };
    // 1.13+ has an `arguments` object; <=1.12 only has the `minecraftArguments`
    // string and no jvm arguments at all, so classpath/natives are passed manually.
    // loader jvm arguments come from a json the launcher did not write
    let loader_jvm = |fj: &Value, args: &mut Vec<String>| {
        let mut raw = vec![];
        collect(&fj["jvm"], &mut raw);
        args.extend(filter_loader_jvm_args(raw));
    };
    if v["arguments"].is_object() {
        collect(&v["arguments"]["jvm"], &mut args);
        if let Some(fj) = v.get("fabricArguments") {
            loader_jvm(fj, &mut args);
        }
        args.push(main_class.to_string());
        collect(&v["arguments"]["game"], &mut args);
        if let Some(fj) = v.get("fabricArguments") {
            collect(&fj["game"], &mut args);
        }
    } else {
        args.push(format!("-Djava.library.path={}", natives_dir.to_string_lossy()));
        args.push("-cp".into());
        args.push(cp.clone());
        if let Some(fj) = v.get("fabricArguments") {
            loader_jvm(fj, &mut args);
        }
        args.push(main_class.to_string());
        let mc_args = v["minecraftArguments"].as_str().unwrap_or("");
        for tok in mc_args.split_whitespace() {
            args.push(subst(tok));
        }
        if let Some(fj) = v.get("fabricArguments") {
            collect(&fj["game"], &mut args);
        }
    }
    args
}

/// Waits for a started game to exit, crediting playtime while it runs, then
/// closes the session: the build stops counting as running, the window hears
/// `game-exit` and the launcher comes back from the tray. `before_release`
/// runs while the build still counts as running: a relaunch is refused until
/// then, so it cannot overwrite this launch's logs mid-read.
pub(super) fn watch_session<T>(
    child: &mut std::process::Child,
    start: std::time::Instant,
    pid: u32,
    pname: &str,
    server_now: &ServerSlot,
    app: &AppHandle,
    before_release: impl FnOnce(&std::io::Result<std::process::ExitStatus>) -> T,
) -> (std::io::Result<std::process::ExitStatus>, T, u64) {
    let mut written = 0u64;
    let mut new_session = true;
    // Hours belong to the server the player was on while they were ticking,
    // so a hop flushes what is owed before the address changes.
    let mut here = current_server(server_now);
    let mut server_session = here.is_some();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Ok(s),
            Err(e) => break Err(e),
            Ok(None) => {}
        }
        // The first seconds are polled quickly: a game that dies at once is reported at once.
        std::thread::sleep(if start.elapsed() < EARLY_POLL_WINDOW { EARLY_POLL } else { EXIT_POLL });
        let elapsed = start.elapsed().as_secs();
        let now_here = current_server(server_now);
        let hopped = now_here != here;
        if elapsed - written >= PLAYTIME_FLUSH.as_secs() || (hopped && elapsed > written) {
            record_playtime(pname, elapsed - written, here.as_deref(), new_session, server_session);
            written = elapsed;
            new_session = false;
            server_session = false;
        }
        if hopped {
            server_session = now_here.is_some();
            here = now_here;
        }
    };
    share_common_after_exit(pname);
    super::look::remember_after_exit(pname, status.as_ref().is_ok_and(|s| s.success()), start.elapsed().as_secs());
    let held = before_release(&status);
    forget_running(pid);
    apply_pending_content(pname);
    let elapsed = start.elapsed().as_secs();
    if elapsed > written || new_session || server_session {
        record_playtime(pname, elapsed - written, here.as_deref(), new_session, server_session);
    }
    // Без окна (выгружено на время игры) событие ждёт новую страницу.
    crate::background::emit_main(app, "game-exit", pname.to_string());
    crate::engine::world_backups_after_exit(app, pname, elapsed);
    let waker = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        crate::tray::restore_after_game(&waker);
    });
    (status, held, elapsed)
}

/// `ram_mb` of 0 means auto.
pub async fn install_and_launch(
    app: AppHandle,
    version_id: String,
    nick: String,
    with_fabric: bool,
    ram_mb: u32,
    auth: Auth,
) -> Result<String, String> {
    install_and_launch_in(app, version_id, nick, with_fabric, ram_mb, "default".into(), auth).await
}

pub async fn install_and_launch_in(
    app: AppHandle,
    version_id: String,
    nick: String,
    with_fabric: bool,
    ram_mb: u32,
    profile: String,
    auth: Auth,
) -> Result<String, String> {
    install_and_launch_into(app, version_id, nick, with_fabric, ram_mb, profile, AuthSource::Ready(auth), QuickTarget::default()).await
}

/// Play for the account the window named: its session is issued next to the install instead of
/// before it (the Millida session alone could take up to 12 s).
pub async fn launch_with_account(
    app: AppHandle,
    version_id: String,
    nick: String,
    with_fabric: bool,
    ram_mb: u32,
    profile: String,
    auth: Option<AuthArgs>,
) -> Result<String, String> {
    install_and_launch_into(app, version_id, nick, with_fabric, ram_mb, profile, AuthSource::Account(auth), QuickTarget::default()).await
}

/// World and server the game opens straight into (Quick Play).
#[derive(Default)]
pub(crate) struct QuickTarget {
    pub world: Option<String>,
    pub server: Option<String>,
}

/// Plan → Prepare → Start → Watch (pipeline/mod.rs), with the launch's timings around it.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn install_and_launch_into(
    app: AppHandle,
    version_id: String,
    nick: String,
    with_fabric: bool,
    ram_mb: u32,
    profile: String,
    auth: AuthSource,
    quick: QuickTarget,
) -> Result<String, String> {
    let perf = super::launch_perf::LaunchPerf::new(super::launch_perf::take_launch_prep(&profile));
    let reporter = app.clone();
    prepare_threat_check(&profile);
    super::account_switch::remember(&profile, &version_id, &nick, with_fabric, ram_mb, &auth, &quick);
    let ask = super::pipeline::LaunchAsk { version_id, nick, with_fabric, ram_mb, profile, auth, quick };
    // Boxed: this future is the biggest of the launcher, and carried by value through every caller it left a worker
    // thread without stack, so the launcher died when a server was joined from it (01.01.2027, unoptimized build).
    let launch = Box::pin(super::pipeline::launch(app, ask, perf.clone()));
    let res = super::launch_perf::scope(perf.clone(), launch).await;
    // Only a real start or a real failure is worth a timing: raising an open window or a
    // cancel by the player says nothing about how fast the launch is.
    match &res {
        Ok(done) if done == "started" => super::launch_perf::report(&reporter, &perf, true),
        Err(e) if e != LAUNCH_CANCELLED => super::launch_perf::report(&reporter, &perf, false),
        _ => {}
    }
    res
}

/// What the Start step runs: the command line the plan made and what goes around the process.
pub(crate) struct StartSpec {
    pub profile: String,
    pub nick: String,
    pub game_dir: PathBuf,
    /// Everything after `java`, already fitted to the chosen Java.
    pub args: Vec<String>,
    /// What the game process finds in its environment from the launcher (plan::game_env).
    pub env: Vec<(&'static str, String)>,
    pub java: PathBuf,
    pub java_major: Option<u32>,
    pub settings: Value,
    pub own_mod: bool,
    pub own_mod_jar: String,
    /// The game goes without our mod to find out whether it is what crashes the build.
    pub own_mod_trial: bool,
    pub quick_server: Option<String>,
    /// Slug of a paid pack whose access is rechecked while it runs.
    pub pack_watch: Option<String>,
    /// authlib-injector's jar, held open while the game runs.
    pub agent: Option<Arc<GameAgent>>,
    /// The game's channel back to the account list; closes with the game.
    pub bridge: Option<crate::engine::AccountBridge>,
}

/// Start: the command line goes to Java (through an argument file when Windows would not take it
/// whole), the process starts, and Watch follows it from there.
pub(crate) async fn start_game(app: AppHandle, spec: StartSpec, perf: &super::launch_perf::LaunchPerf) -> Result<String, String> {
    // Boxed: the launch future is already near the stack of a worker thread.
    Box::pin(refuse_known_threats(&spec.profile)).await?;
    let StartSpec { profile, nick, game_dir, mut args, env, java, java_major, settings, own_mod, own_mod_jar, own_mod_trial, quick_server, pack_watch, agent, bridge } = spec;
    // Captured separately from the game's own log: it also covers crashes that
    // happen before the game logger is initialized.
    let logs = game_dir.join("logs");
    std::fs::create_dir_all(&logs).ok();
    let log_path = logs.join("launcher-latest.log");
    ansi_safe_args(&mut args, &[game_dir.clone(), game_root(), data_dir()], java_major);
    /*
     * Сборка со своим classpath не влезает в командную строку Windows: четыреста
     * jar дают 80 000 символов при пределе в 32 767, и процесс не стартует
     * вовсе. Длинный запуск уезжает в файл аргументов, короткий идёт как шёл —
     * файл на каждый обычный старт был бы лишней записью на диск.
     */
    let argfile = if args_need_file(&args) {
        Some(write_argfile(&game_dir, &args)?)
    } else if super::short_line::wanted(&super::gpu::adapter_names(), java_major) && !super::switches::off(super::switches::SHORT_LINE).await {
        let file = super::short_line::argfile(&game_dir, &args);
        if file.is_some() {
            perf.fix("args");
        }
        file
    } else {
        None
    };
    // Файл аргументов убирается при любом выходе из запуска, в том числе по
    // ошибке: в нём ключ подписи сборки.
    let _argfile_guard = ArgfileGuard(argfile.clone());
    let gpu = GpuPref::parse(settings["gpu"].as_str().unwrap_or("auto"));
    let gpu_fallback = gpu_fallback_state(&settings);
    // Only our mod has the island that reads it, and the key changes every launch.
    // With the music off the socket still carries the island's clip notices.
    let music = settings["gameMedia"].as_bool() != Some(false);
    // The socket also carries the mod's frame reports for the lag helper, so
    // it is up for every game with our mod, not only for music and clips.
    let (lag_watch, media) = if own_mod {
        let (watch, sink) = LagWatch::new(&app, &profile);
        (Some(watch), super::now_playing::MediaLink::start_watched(music, Some(sink)))
    } else {
        (None, None)
    };
    let hooks = super::linux_tools::with_linux_tools(&profile, super::launch_hooks::launch_hooks(&profile));
    let build = |exe: &Path| -> Command {
        // Starts Java from the launcher folder (or the one the player picked) with the ready command line,
        // through the wrapper the player confirmed for this build, if any.
        let mut cmd = super::launch_hooks::game_command(&hooks, &ansi_safe_path(exe));
        crate::engine::core::outside_appimage(&mut cmd);
        super::launch_hooks::apply_env(&hooks, &mut cmd);
        // CREATE_NO_WINDOW on Windows, otherwise every launch pops a console window.
        quiet(&mut cmd);
        apply_gpu_pref(&mut cmd, exe, gpu);
        apply_display_backend(&mut cmd);
        match &argfile {
            Some(path) => {
                // The Intel driver looks for this one in the command line itself.
                cmd.args(args.iter().filter(|a| a.starts_with("-XX:HeapDumpPath=MojangTricks")));
                cmd.arg(super::ansi_path::argfile_arg(path));
            }
            None => {
                cmd.args(&args);
            }
        }
        cmd.current_dir(&game_dir)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        // Токен мод берёт из окружения запуска: в свой файл настроек он его не
        // пишет, а файл настроек игроки пересылают вместе со сборкой. Это узкий
        // токен мода, не токен аккаунта (plan::game_env).
        for (key, value) in &env {
            cmd.env(key, value);
        }
        if let Some(link) = &media {
            link.apply(&mut cmd);
        }
        cmd
    };
    // Одна повторная попытка: занятый антивирусом java.exe — через паузу,
    // пропавшая Java — после установки своей.
    super::launch_hooks::run_pre_launch(&hooks, &game_dir, &profile).await?;
    let mut java = java;
    let mut retried = false;
    let (child, start, start_wall, earlier, server_now, readers, window_probe) = loop {
        grant_java_microphone(&java).await;
        let log_file = std::fs::File::create(&log_path).map_err(|e| io_fail("Лог запуска", &log_path, &e))?;
        let start = std::time::Instant::now();
        let earlier = Earlier::in_folder(&game_dir);
        // Wall clock too: Instant has no common ground with a file timestamp.
        let start_wall = std::time::SystemTime::now();
        let exe = branded_java(&java);
        // The game process starts here.
        let spawned = match build(&exe).spawn() {
            Ok(c) => Ok(c),
            // Копию java.exe под нашим именем антивирус блокирует чаще
            // оригинала: без неё теряется только метка в Discord.
            Err(_) if exe != java => build(&java).spawn(),
            Err(e) => Err(e),
        };
        let mut child = match spawned {
            Ok(c) => c,
            Err(e) => {
                if !retried && spawn_missing(&e) {
                    if let Some(fresh) = replace_missing_java(&app, &java).await {
                        java = fresh?;
                        retried = true;
                        continue;
                    }
                }
                if !retried && spawn_blocked(&e) {
                    retried = true;
                    tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                    continue;
                }
                return Err(spawn_failure(&e, &java));
            }
        };
        if cancelled() {
            let _ = child.kill();
            return Err("Запуск отменён".into());
        }
        super::livelog::reset_live_log(&profile, &nick);
        let _ = app.emit("game-log-start", &profile);
        let log_file = Arc::new(Mutex::new(log_file));
        let server_now: ServerSlot = Arc::new(Mutex::new(quick_server.as_deref().map(canon_addr)));
        let window_probe = super::launch_perf::WindowProbe::new();
        window_probe.note_cds(args.iter().any(|a| a == super::cds::AUTO_FLAG));
        let mut readers = Vec::new();
        if let Some(o) = child.stdout.take() {
            readers.push(spawn_log_reader_probed(Box::new(o), log_file.clone(), app.clone(), server_now.clone(), Some(window_probe.clone())));
        }
        if let Some(e) = child.stderr.take() {
            readers.push(spawn_log_reader_probed(Box::new(e), log_file.clone(), app.clone(), server_now.clone(), Some(window_probe.clone())));
        }
        // No pause here to see whether the JVM dies at once: the page hears "started" right
        // away, and a game that exits within seconds is reported by the watcher below, the same
        // way as any other crash (with the launcher's capture of the JVM's own output).
        break (child, start, start_wall, earlier, server_now, readers, window_probe);
    };
    super::goodrun::note_launch(&profile, super::goodrun::loader_build_in(&args));
    watch_game(Watch {
        app: app.clone(),
        profile,
        nick,
        game_dir,
        java,
        child,
        start,
        start_wall,
        earlier,
        server_now,
        readers,
        window_probe,
        hooks,
        own_mod_jar,
        own_mod_trial,
        gpu,
        gpu_fallback,
        lag_watch,
        media,
        agent,
        pack_watch,
        bridge,
    }, perf);
    emit(&app, "launch", 100.0, "Игра запущена");
    Ok("started".into())
}

/// A started game and what watches it.
struct Watch {
    app: AppHandle,
    profile: String,
    nick: String,
    game_dir: PathBuf,
    java: PathBuf,
    child: std::process::Child,
    start: std::time::Instant,
    start_wall: std::time::SystemTime,
    earlier: Earlier,
    server_now: ServerSlot,
    readers: Vec<Arc<std::sync::atomic::AtomicBool>>,
    window_probe: Arc<super::launch_perf::WindowProbe>,
    hooks: super::launch_hooks::LaunchHooks,
    own_mod_jar: String,
    own_mod_trial: bool,
    gpu: GpuPref,
    /// What the launcher already did with the card after a crash (`gpu_fallback_state`).
    gpu_fallback: Option<bool>,
    lag_watch: Option<LagWatch>,
    media: Option<super::now_playing::MediaLink>,
    agent: Option<Arc<GameAgent>>,
    pack_watch: Option<String>,
    bridge: Option<crate::engine::AccountBridge>,
}

/// What this session says about our mod in a build that keeps crashing (own_mod_trial.rs). The
/// window hears the verdict: it goes to the statistics, and the player is told of a mod switched off.
fn judge_own_mod(app: &AppHandle, profile: &str, jar: &str, trial: bool, ending: Ending, secs: u64, mods: &[String]) {
    // The file of our mod would not leave the folder (the game holds it): that launch proved nothing.
    let trial = trial && !mods.iter().any(|m| is_millida_mod_file(m));
    let run = Run { jar, trial, ending, secs, mods: super::own_mod_trial::others_of(mods) };
    let Some(verdict) = super::own_mod_trial::own_mod_trial_after(profile, &run) else { return };
    if verdict == Verdict::Guilty {
        // Told by the window now, with a way back: the next launch does not say it again.
        let _ = take_no_mod_notice(profile, NoMod::Quarantine);
    }
    let kind = if let Ending::Crash(kind) = ending { kind } else { "" };
    crate::background::emit_main(
        app,
        "own-mod-trial",
        serde_json::json!({ "profile": profile, "result": verdict.code(), "kind": kind }),
    );
}

/// Watch: the game counts as running, its window is timed, its playtime is credited, and when it
/// exits a crash is read, explained and sent to the window.
fn watch_game(w: Watch, perf: &super::launch_perf::LaunchPerf) {
    let Watch { app, profile, nick, game_dir, java, mut child, start, start_wall, earlier, server_now, readers, window_probe, hooks, own_mod_jar, own_mod_trial, gpu, gpu_fallback, lag_watch, media, agent, pack_watch, bridge } = w;
    let launch_id = format!(
        "{}-{}",
        start_wall.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0),
        child.id()
    );
    let pname = profile.clone();
    let app2 = app.clone();
    let gdir = game_dir.clone();
    let crash_nick = nick.clone();
    let post_exit = hooks.clone();
    let early_java = java.clone();
    let pid = child.id();
    let fixes = perf.fixes();
    if let Ok(mut v) = RUNNING.lock() {
        v.push((profile.clone(), pid));
    }
    super::launch_perf::watch_window(app.clone(), profile.clone(), pid, window_probe, perf);
    if let Some(slug) = pack_watch {
        tauri::async_runtime::spawn(watch_pack_access(app.clone(), profile.clone(), slug, pid));
    }
    let rewind = crate::engine::rewind::game(&app, pid, &profile, media.as_ref().map(|m| m.notices()));
    if let Some(watch) = &lag_watch {
        watch.bind(pid, media.as_ref().map(|m| m.notices()));
    }
    std::thread::spawn(move || {
        let _lag_watch = lag_watch;
        let _media = media;
        let _rewind = rewind;
        let _agent = agent;
        let _bridge = bridge;
        let mods_at_start = super::goodrun::enabled_mod_files(&pname);
        let (status, evidence, elapsed) = watch_session(&mut child, start, pid, &pname, &server_now, &app2, |status| {
            let Ok(s) = status else { return Evidence::new() };
            wait_log_readers(&readers, LOG_DRAIN_WAIT);
            let mut found = crash_evidence(&gdir, &earlier);
            if died_outside_java(&super::earlyexit::exit_of(s), &found) {
                found.extend(super::winfault::of_process(pid).map(|f| (super::winfault::EVIDENCE, super::winfault::text_of(&f))));
            }
            found
        });
        super::launch_hooks::run_post_exit(&post_exit, &gdir, &pname);
        /*
         * Итог для проверочной версии. Успехом считается либо чистый выход,
         * либо живая сессия: игрок закрывает окно кнопкой, и код возврата в
         * этот момент не говорит ничего, а полторы минуты в игре говорят всё.
         * Отправка живёт в своей задаче: поток выхода не должен ждать сеть.
         */
        let log_text = evidence_text(&evidence);
        let crashed = match &status {
            Ok(s) => {
                // A fatal error of Java itself (hs_err) stays a crash even on the way out: its file names the cause.
                let java_died = evidence.iter().any(|(name, _)| *name == "hs_err_pid");
                super::crashcause::reports_crash(&log_text)
                    || (!s.success() && !super::crashcause::died_while_quitting(&log_text) && (java_died || !super::crashcause::closed_by_the_player(&log_text)))
            }
            Err(_) => false,
        };
        // The JVM refused its class archive: the next launch goes without it, and stays without it.
        if crashed && super::cds::failure_in(&log_text) {
            crate::engine::merge_settings(&pname, serde_json::Map::from_iter([("cdsBroken".to_string(), Value::Bool(true))]));
        }
        let review_ok = (status.is_ok() && !crashed) || elapsed >= LAUNCH_CHECK_ALIVE;
        if review_ok && !crashed && elapsed >= super::goodrun::GOOD_RUN_SECS {
            super::goodrun::record_good_run(&pname, &mods_at_start);
        }
        if review_ok {
            let checked = pname.clone();
            tauri::async_runtime::spawn(async move {
                report_review_launch(&checked, true, &format!("сессия {} с", elapsed)).await;
            });
        }
        let judge = |ending: Ending| judge_own_mod(&app2, &pname, &own_mod_jar, own_mod_trial, ending, elapsed, &mods_at_start);
        if was_stopped(pid) {
            judge(Ending::Stopped);
            return;
        }
        if status.is_ok() && !crashed {
            judge(Ending::Quit);
        }
        if !crashed && matches!(&status, Ok(s) if s.success()) {
            super::mod_changes::relaunch_for_mod_changes(&app2, &pname);
        }
        if crashed {
            let verdict = crash_verdict(&log_text);
            let (mut reason, tail, mut kind) = (verdict.reason, verdict.tail, verdict.kind);
            let memory = matches!(kind, "system_memory" | "oom").then(super::sysmem::SystemMemory::now);
            if let Some(told) = memory.as_ref().filter(|_| kind == "system_memory").and_then(super::sysmem::reason) {
                reason = told;
            }
            let exit = status.as_ref().map(super::earlyexit::exit_of).unwrap_or_default();
            let hs_text = evidence.iter().find(|(n, _)| *n == "hs_err_pid").map(|(_, t)| t.as_str());
            let has_report = hs_text.is_some() || super::crashcause::reports_crash(&log_text);
            let hung = super::earlyexit::hung(&exit, has_report);
            let killed = super::earlyexit::closed_from_outside(&exit, has_report, &log_text);
            let Blame { skin: skin_blamed, own: own_blamed, own_told, others } = crash_blame(&evidence, &log_text, &verdict.cause);
            // A resource pack stopped the game: our mods in its stack only loaded it, and taking our
            // cosmetics away for it fixed nothing (477 installs on 1.21.1 NeoForge in December).
            // Neither is any stack in the log of a hung game the reason it hung, or of a killed one the
            // reason it ended.
            let outside_java = died_outside_java(&exit, &evidence);
            let fault = super::winfault::frame_in(&log_text);
            let (skin_blamed, own_blamed) = if kind == "resourcepack" || hung || killed || outside_java { (false, false) } else { (skin_blamed, own_blamed) };
            if outside_java && super::winfault::from_the_log(kind) {
                match fault.and_then(gpu_driver_vendor) {
                    Some("") => (reason, kind) = (GRAPHICS_API_REASON.to_string(), "gpu"),
                    Some(vendor) => (reason, kind) = (driver_crash_reason(vendor), if vendor == "AMD" { "amd_driver" } else { "gpu_driver" }),
                    None => (reason, kind) = (super::winfault::reason(fault), "native"),
                }
            }
            // What the launcher has just done with the card by itself.
            let mut moved_card: Option<&str> = None;
            let java_damaged = (corrupted_class_library(&log_text) || runtime_data_missing(&log_text)) && java_replaceable(&early_java);
            if java_damaged {
                let (repair_app, bin) = (app2.clone(), early_java.clone());
                tauri::async_runtime::spawn(async move {
                    if !running_games().is_empty() || launch_underway() {
                        return;
                    }
                    if let Err(e) = replace_damaged_java(&repair_app, &bin).await {
                        eprintln!("[java] replace damaged runtime: {}", e);
                    }
                });
                reason = "Java распаковалась не полностью — попробуй запустить ещё раз".into();
                kind = "java_repaired";
            }
            // The injected skin mod must never break a profile permanently: if
            // the crash actually implicates it, remove it and say so. Anything
            // weaker than "implicates" costs the player their skins for nothing.
            else if skin_blamed && drop_custom_skin_loader(&pname) {
                if others.is_empty() {
                    reason = "Мод скинов Millida не ужился со сборкой — мы его убрали. Запусти игру ещё раз.".into();
                    kind = "skin_mod";
                } else {
                    reason = mod_fault_reason(&others);
                }
            }
            // Наш мод ставится принудительно, и сломанный выпуск иначе делает
            // сборку неиграбельной навсегда: вернуть её игрок не может ничем.
            // Под карантин попадает конкретная версия — следующая поставится
            // сама, и косметика вернётся без его участия.
            else if own_blamed {
                let jar = own_mod_jar.clone();
                if !jar.is_empty() && quarantine_millida_mod(&pname, &jar) {
                    if others.is_empty() {
                        reason =
                            "Косметика Millida не запустилась на этой сборке — мы её отключили. Запусти игру ещё раз, а мы починим и вернём её сами."
                                .into();
                        kind = "own_mod";
                    } else {
                        // Наш мод убран молча: игроку нужны чужие моды, которые
                        // и держат сборку.
                        reason = mod_fault_reason(&others);
                    }
                }
            }
            else if gpu_fallback.is_none() && auto_runs_on_discrete(gpu) && died_bringing_up_graphics(kind, &verdict.cause, &log_text) && super::gpu::has_integrated_and_discrete(&super::gpu::adapter_names()) {
                let mut patch = serde_json::Map::new();
                patch.insert("gpu".into(), serde_json::json!(GpuPref::Integrated.as_str()));
                patch.insert(GPU_FALLBACK_KEY.into(), serde_json::json!(true));
                merge_settings(&pname, patch);
                (kind, reason) = gpu_retry_verdict(kind, &reason, "gpu_fallback", DISCRETE_FALLBACK_REASON);
                moved_card = Some(DISCRETE_FALLBACK_REASON);
            }
            else if gpu_fallback == Some(true) && gpu == GpuPref::Integrated && died_bringing_up_graphics(kind, &verdict.cause, &log_text) {
                let mut patch = serde_json::Map::new();
                patch.insert("gpu".into(), serde_json::json!(GpuPref::Auto.as_str()));
                patch.insert(GPU_FALLBACK_KEY.into(), serde_json::json!(false));
                merge_settings(&pname, patch);
                (kind, reason) = gpu_retry_verdict(kind, &reason, "gpu_fallback_undone", FALLBACK_UNDONE_REASON);
                moved_card = Some(FALLBACK_UNDONE_REASON);
            }
            // The game died within seconds of starting. The page was told "started" before this
            // could be known, so the failure to start is told here, from the launcher's capture
            // of the JVM's own output (it is part of `log_text`).
            if hung && matches!(kind, "unknown" | "no_log") {
                reason = HUNG_REASON.into();
                kind = "hang";
            } else if elapsed < EARLY_EXIT_SECS && (matches!(kind, "unknown" | "no_log" | "jvm_fatal") || (kind == "native" && fault.is_none())) {
                if broken_runtime(&log_text) {
                    // Parts of the Java runtime are missing: it is put back for the next try.
                    let (repair_app, bin) = (app2.clone(), early_java.clone());
                    tauri::async_runtime::spawn(async move {
                        let _ = reinstall_managed_java(&repair_app, &bin).await;
                    });
                    reason = "Java распаковалась не полностью — попробуй запустить ещё раз".into();
                    kind = "java_repaired";
                } else {
                    let said = early_exit_message(status.as_ref().ok().and_then(|s| s.code()), &log_text);
                    reason = said.lines().next().unwrap_or_default().to_string();
                    kind = "early_exit";
                }
            }
            let driver_frame = hs_text.and_then(problematic_frame).or_else(|| fault.map(str::to_string)).or_else(|| problematic_frame(&log_text));
            let driver_again = super::driveradvice::told_before(&reason, kind, driver_frame.as_deref()).then(|| {
                // The launcher has just changed the card itself: that is this crash's answer, the rest waits for the next one.
                let untouched = moved_card.is_none();
                reason = moved_card.unwrap_or(super::driveradvice::AGAIN_REASON).to_string();
                super::crashfix::DriverAgain {
                    other_card: if untouched && gpu_fallback.is_none() { super::driveradvice::other_card(gpu, &super::gpu::adapter_names(), kind, driver_frame.as_deref()) } else { None },
                    on_vulkan: untouched && log_text.to_lowercase().contains("using graphics backend vulkan"),
                    latest_mods: untouched,
                }
            });
            let home = dirs::home_dir().map(|h| h.to_string_lossy().into_owned());
            // Nothing in the log explains a hang or a death outside Java: neither the statistics nor the fixes may take a line of it for the cause.
            let blamed_log = if matches!(kind, "hang" | "native") { "" } else { log_text.as_str() };
            let cause = if blamed_log.is_empty() { String::new() } else { super::crashcause::scrub_cause(&verdict.cause, home.as_deref(), &crash_nick) };
            let stack = super::crashcause::scrub_cause(&super::crashcause::crash_stack(blamed_log), home.as_deref(), &crash_nick);
            let mixin = (kind == "mixin")
                .then(|| super::crashcause::mixin_told(blamed_log, &cause))
                .flatten()
                .map(|t| super::crashcause::scrub_cause(&t, home.as_deref(), &crash_nick))
                .unwrap_or_default();
            let native_frame = hs_text
                .map(super::earlyexit::native_frame_line)
                .or_else(|| fault.map(|f| format!("Windows | {f}")))
                .map(|t| super::crashcause::scrub_cause(&t, home.as_deref(), &crash_nick))
                .unwrap_or_default();
            let freeze_file = gdir.join(super::earlyexit::FREEZE_FILE);
            let fresh = std::fs::metadata(&freeze_file).and_then(|m| m.modified()).is_ok_and(|at| at >= start_wall);
            let freeze = (kind == "hang" && fresh)
                .then(|| read_log_file(&freeze_file))
                .flatten()
                .and_then(|t| super::earlyexit::freeze_in(&t))
                .map(|f| {
                    let clean = |s: &str| super::crashcause::scrub_cause(s, home.as_deref(), &crash_nick);
                    super::earlyexit::Freeze { at: clean(&f.at), stack: clean(&f.stack), detail: f.detail }
                });
            let log_file = save_crash_snapshot(&gdir, &launch_id, &evidence)
                .map_err(|e| eprintln!("[crash] {}", e))
                .ok();
            crate::background::emit_main(
                &app2,
                "game-crash",
                diagnose(&pname, &reason, &tail, blamed_log).with_driver_again(driver_again).classified(kind, cause).with_stack(stack).with_log_file(log_file)
                    .with_mod_jar(&own_mod_jar)
                    .with_freeze(freeze)
                    .with_memory(memory)
                    .with_blame(if own_blamed { super::crashcause::scrub_cause(&own_told, home.as_deref(), &crash_nick) } else { mixin })
                    .with_exit(exit)
                    .with_fixes(fixes)
                    .with_run(elapsed, native_frame)
                    .with_row(super::goodrun::note_crash(&pname, elapsed)),
            );
            judge(if killed { Ending::Killed } else { Ending::Crash(kind) });
            if !review_ok {
                let checked = pname.clone();
                let why = reason.clone();
                tauri::async_runtime::spawn(async move {
                    report_review_launch(&checked, false, &why).await;
                });
            }
        }
    });

}

/// Quick Play appeared in 23w14a (1.20); older clients ignore the flag and open
/// the title screen, so they get the pre-1.20 `--server`/`--port` pair instead.
pub(super) fn quick_play_supported(mc_version: &str) -> bool {
    let v = mc_version.trim();
    let b = v.as_bytes();
    if b.len() >= 6 && b[..2].iter().all(u8::is_ascii_digit) && b[2] == b'w' && b[3..5].iter().all(u8::is_ascii_digit) {
        let year: u32 = v[..2].parse().unwrap_or(0);
        let week: u32 = v[3..5].parse().unwrap_or(0);
        return (year, week) >= (23, 14);
    }
    if !v.starts_with(|c: char| c.is_ascii_digit()) {
        return false;
    }
    let mut nums = v.split(['.', '-', ' ', '_']).map(|p| p.parse::<u32>().ok());
    match (nums.next().flatten(), nums.next().flatten()) {
        (Some(1), Some(minor)) => minor >= 20,
        (Some(major), _) => major >= 2,
        _ => false,
    }
}

/// Splits `host[:port]` and `[ipv6]:port`; a bare IPv6 address has no port.
fn split_server_addr(addr: &str) -> (String, u16) {
    const DEFAULT_PORT: u16 = 25565;
    let a = addr.trim();
    if let Some(rest) = a.strip_prefix('[') {
        if let Some((host, tail)) = rest.split_once(']') {
            let port = tail.strip_prefix(':').and_then(|p| p.parse().ok()).filter(|p| *p > 0).unwrap_or(DEFAULT_PORT);
            return (host.to_string(), port);
        }
    }
    match a.rsplit_once(':') {
        Some((host, port)) if !host.contains(':') => {
            (host.to_string(), port.parse().ok().filter(|p| *p > 0).unwrap_or(DEFAULT_PORT))
        }
        _ => (a.to_string(), DEFAULT_PORT),
    }
}

/// Pre-1.17 clients connect to the `--server`/`--port` pair directly and never
/// look up `_minecraft._tcp`, so a server that lives only behind SRV (no A
/// record) is unreachable from them unless the launcher resolves it first, the
/// way their own multiplayer screen does.
pub(crate) async fn server_join_target(mc_version: &str, addr: &str) -> String {
    if quick_play_supported(mc_version) {
        return addr.to_string();
    }
    resolve_srv(addr).await
}

pub(crate) fn server_join_args(mc_version: &str, addr: &str) -> Vec<String> {
    if quick_play_supported(mc_version) {
        return vec!["--quickPlayMultiplayer".into(), addr.to_string()];
    }
    let (host, port) = split_server_addr(addr);
    vec!["--server".into(), host, "--port".into(), port.to_string()]
}

#[cfg(test)]
mod tests {
    /// Daniil1111, 07.12.2026: Forge 35.1.29 (ModLauncher 8.0.6) on Java 8u514.
    #[test]
    fn old_modlauncher_on_new_java8_is_named_as_java_not_as_mods() {
        let log = "[main/ERROR]: Exception in thread \"main\" java.lang.NoSuchMethodError: sun.security.util.ManifestEntryVerifier.<init>(Ljava/util/jar/Manifest;)V\n\tat cpw.mods.modlauncher.SecureJarHandler.createCodeSource(SecureJarHandler.java:66)\n\tat cpw.mods.modlauncher.TransformingClassLoader$DelegatedClassLoader.findClass(TransformingClassLoader.java:265)";
        let v = crash_verdict(log);
        assert_eq!(v.kind, "java_version", "{}", v.reason);
        assert!(v.reason.contains("8u312"), "{}", v.reason);
    }

    use super::*;

    /// FreshLX in Avaloria (1.21.1 NeoForge, December 2026): the cause is the pack, not the mods in its stack.
    #[test]
    fn a_resource_pack_for_newer_versions_is_its_own_crash() {
        let log = "[12:00:00] [Render thread/ERROR] [minecraft/Minecraft]: Unreported exception\n\
            com.google.gson.JsonParseException: No key pack_format in MapLike[{\"description\":\"§a■ 1.9.2 : All Extensions§8\\n■ By FreshLX\",\"min_format\":34}]\n\
            \tat net.minecraft.server.packs.metadata.pack.PackMetadataSection.lambda$static$0(PackMetadataSection.java:20)\n\
            \tat net.millida.mod.hud.ResourceReload.apply(ResourceReload.java:12)\n";
        let v = crash_verdict(log);
        assert_eq!(v.kind, "resourcepack", "{}", v.reason);
        assert_eq!(v.reason, RESOURCE_PACK_REASON);
        let skipped = "[12:00:00] [Worker/WARN]: Failed to read pack: No key pack_format in MapLike[{}]\n\
            java.lang.OutOfMemoryError: Java heap space\n";
        assert_ne!(crash_verdict(skipped).kind, "resourcepack", "a pack skipped with a warning is not why the game stopped");
        let caught = "[12:00:00] [Worker-Main-1/ERROR] [minecraft/AbstractPackResources]: Couldn't load pack metadata\n\
            com.google.gson.JsonParseException: No key pack_format in MapLike[{\"min_format\":34}]\n\
            \tat net.minecraft.server.packs.AbstractPackResources.getMetadataFromStream(AbstractPackResources.java:40)\n";
        assert_eq!(crash_verdict(caught).kind, "unknown", "a caught error alone does not explain a later death");
        let unhandled = caught.replace("Couldn't load pack metadata", "Unhandled game exception");
        assert_eq!(crash_verdict(&unhandled).kind, "resourcepack", "nobody caught this one");
        let heap = format!("{caught}[12:09:00] [Render thread/ERROR]: Game ran out\njava.lang.OutOfMemoryError: Java heap space\n");
        assert_eq!(crash_verdict(&heap).kind, "oom", "the caught pack error must not hide the real reason");
        let report = "---- Minecraft Crash Report ----\nDescription: Initializing game\n\n\
            java.lang.IllegalStateException: reload failed\n\tat net.minecraft.client.main.Main.main(Main.java:1)\n\
            Caused by: com.google.gson.JsonParseException: No key pack_format in MapLike[{}]\n\n\
            A detailed walkthrough of the error, its code path and all known details is as follows:\n";
        assert_eq!(crash_verdict(report).kind, "resourcepack", "the crash report names the pack");
    }

    #[test]
    fn changing_the_gpu_keeps_a_confirmed_driver_crash_diagnosis() {
        let (kind, reason) = gpu_retry_verdict("amd_driver", "Сбой в драйвере AMD.", "gpu_fallback_undone", FALLBACK_UNDONE_REASON);
        assert_eq!(kind, "amd_driver");
        assert!(reason.starts_with("Сбой в драйвере AMD."));
        assert!(reason.contains(FALLBACK_UNDONE_REASON));
        assert_eq!(gpu_retry_verdict("unknown", "Неизвестный вылет", "gpu_fallback", DISCRETE_FALLBACK_REASON).0, "gpu_fallback");
    }

    /// The version's own `arguments.jvm` is the source of truth for what the game needs: 26.3 asks
    /// for `-XX:StackShadowPages=32` (without it the game dies), 26.1 dropped
    /// `--sun-misc-unsafe-memory-access`. Whatever the manifest lists must stand on the command
    /// line unchanged and in order; the launcher only substitutes its placeholders, adds its own
    /// flags next to them, and takes out what the chosen Java cannot read.
    #[test]
    fn the_versions_own_jvm_arguments_reach_the_command_line_intact() {
        let manifest = |extra: Vec<Value>| {
            let mut jvm = vec![
                serde_json::json!("-Djava.library.path=${natives_directory}"),
                serde_json::json!("-Dminecraft.launcher.brand=${launcher_name}"),
                serde_json::json!("-XX:StackShadowPages=32"),
                serde_json::json!({"rules": [{"action": "allow", "os": {"name": "osx"}}], "value": ["-XstartOnFirstThread"]}),
                serde_json::json!({"rules": [{"action": "allow", "os": {"name": "windows"}}], "value": "-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump"}),
                serde_json::json!("-cp"),
                serde_json::json!("${classpath}"),
            ];
            jvm.extend(extra);
            serde_json::json!({
                "id": "26.3", "type": "release",
                "arguments": { "jvm": jvm, "game": ["--username", "${auth_player_name}", "--version", "${version_name}"] },
            })
        };
        let cp = vec![PathBuf::from("/g/libraries/a.jar"), PathBuf::from("/g/versions/26.3/26.3.jar")];
        let build = |v: &Value| {
            build_args(v, "net.minecraft.client.main.Main", &cp, "Steve", Path::new("/g/profiles/p"), Path::new("/g/assets"), Path::new("/g/natives"), Path::new("/g/libraries"), &Auth::default())
        };
        let own = |args: &[String]| -> Vec<String> { args.iter().filter(|a| *a != "-XX:+IgnoreUnrecognizedVMOptions").cloned().collect() };

        let args = build(&manifest(vec![]));
        let main_at = args.iter().position(|a| a == "net.minecraft.client.main.Main").expect("the main class follows the jvm arguments");
        let jvm = &args[..main_at];
        assert!(jvm.contains(&"-XX:StackShadowPages=32".to_string()), "the argument 26.3 cannot start without: {jvm:?}");
        assert!(jvm.contains(&"-Djava.library.path=/g/natives".to_string()), "placeholders are filled: {jvm:?}");
        assert_eq!(&args[main_at + 1..], ["--username", "Steve", "--version", "26.3"], "the game arguments follow, filled");
        let applies_here = if cfg!(target_os = "windows") {
            "-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump"
        } else if cfg!(target_os = "macos") {
            "-XstartOnFirstThread"
        } else {
            "-XX:StackShadowPages=32"
        };
        assert!(jvm.contains(&applies_here.to_string()), "an argument gated to this system stays: {jvm:?}");

        // On the way to the process the list passes the chosen Java's filter and the path fixer.
        let mut fitted = args.clone();
        fit_jvm_args(&mut fitted, Some(25));
        ansi_safe_args(&mut fitted, &[PathBuf::from("/g/profiles/p")], Some(25));
        assert_eq!(own(&fitted), args, "on Java 25 nothing the manifest lists is lost, reordered or rewritten");

        // The older line asks for the flag 26.1 removed: kept on a Java that knows it, taken out on one that does not.
        let old = build(&manifest(vec![serde_json::json!("--sun-misc-unsafe-memory-access=allow")]));
        let mut on25 = old.clone();
        fit_jvm_args(&mut on25, Some(25));
        assert!(on25.contains(&"--sun-misc-unsafe-memory-access=allow".to_string()), "Java 25 reads it");
        let mut on21 = old.clone();
        fit_jvm_args(&mut on21, Some(21));
        assert!(!on21.contains(&"--sun-misc-unsafe-memory-access=allow".to_string()), "Java 21 stops on it: {on21:?}");
        assert!(on21.contains(&"-XX:StackShadowPages=32".to_string()), "and the rest of the manifest is untouched there too");
    }

    #[test]
    fn the_account_uuid_survives_a_missing_session() {
        let millida = "c6d9db59f6fc4b81a447cd6b60936a6f";
        let with = |token: &str, uuid: &str| Auth { token: token.into(), uuid: uuid.into(), ..Auth::default() };
        let cases: Vec<(Auth, &str, String, &str)> = vec![
            (with("t", millida), "BrainMcpe55", millida.into(), "a live session plays as the account"),
            (with("", millida), "BrainMcpe55", millida.into(), "a session that did not arrive in time must not turn the player into someone else in every world"),
            (offline_keeping_uuid(&with("t", millida)), "BrainMcpe55", millida.into(), "losing authlib-injector keeps the account uuid too"),
            (Auth::default(), "BrainMcpe55", offline_uuid("BrainMcpe55"), "an offline account plays with the uuid every offline server derives from its nick"),
        ];
        for (auth, nick, want, why) in cases {
            assert_eq!(session_uuid(&auth, nick), want, "{why}");
        }
        let dropped = offline_keeping_uuid(&with("t", millida));
        assert!(dropped.token.is_empty() && dropped.yggdrasil.is_empty(), "the fallback must really be offline: no token, no agent");
    }

    /// (game version, address) -> join arguments. Older clients ignore Quick
    /// Play and drop the player on the title screen instead of the server.
    #[test]
    fn server_join_args_match_the_client() {
        let qp = |a: &str| vec!["--quickPlayMultiplayer".to_string(), a.to_string()];
        let legacy = |h: &str, p: &str| vec!["--server".to_string(), h.to_string(), "--port".to_string(), p.to_string()];
        let cases: Vec<(&str, &str, Vec<String>, &str)> = vec![
            ("1.20", "mc.example.net", qp("mc.example.net"), "1.20 is the first release with Quick Play"),
            ("1.21.4", "mc.example.net:25570", qp("mc.example.net:25570"), "Quick Play takes the address as is"),
            ("1.20-pre1", "a.net", qp("a.net"), "1.20 pre-releases already have it"),
            ("26.1", "a.net", qp("a.net"), "year-based numbering is newer than 1.x"),
            ("26.1-snapshot-3", "a.net", qp("a.net"), "year-based snapshots"),
            ("23w14a", "a.net", qp("a.net"), "the snapshot that introduced Quick Play"),
            ("24w14potato", "a.net", qp("a.net"), "later weekly snapshots"),
            ("23w13a", "a.net", legacy("a.net", "25565"), "one week before Quick Play"),
            ("1.19.4", "a.net", legacy("a.net", "25565"), "last release without Quick Play"),
            ("1.12.2", "a.net:25570", legacy("a.net", "25570"), "port goes to its own flag"),
            ("1.7.10", "a.net:notaport", legacy("a.net", "25565"), "garbage port falls back to the default"),
            ("1.16.5", "[2001:db8::1]:25570", legacy("2001:db8::1", "25570"), "bracketed IPv6 with port"),
            ("1.16.5", "[2001:db8::1]", legacy("2001:db8::1", "25565"), "bracketed IPv6 without port"),
            ("1.16.5", "2001:db8::1", legacy("2001:db8::1", "25565"), "bare IPv6 has no port to split off"),
            ("b1.7.3", "a.net", legacy("a.net", "25565"), "beta versions predate Quick Play"),
            ("rd-132211", "a.net", legacy("a.net", "25565"), "pre-classic versions predate Quick Play"),
        ];
        for (version, addr, want, why) in cases {
            assert_eq!(server_join_args(version, addr), want, "{version} {addr}: {why}");
        }
    }

    fn legacy_args_of(mc_args: &str, extra: Value) -> Vec<String> {
        let mut v = serde_json::json!({
            "id": "1.7.10",
            "type": "release",
            "assetIndex": { "id": "1.7.10" },
            "minecraftArguments": mc_args,
        });
        if let Some(obj) = extra.as_object() {
            for (k, val) in obj {
                v[k] = val.clone();
            }
        }
        build_args(
            &v,
            "net.minecraft.client.main.Main",
            &[PathBuf::from("client.jar")],
            "Steve",
            Path::new("/games/build"),
            Path::new("/games/assets"),
            Path::new("/games/natives"),
            Path::new("/games/libraries"),
            &Auth::default(),
        )
    }

    /// вход -> вердикт. Every placeholder the released legacy argument strings
    /// actually use. 1.7.6-1.8.9 hand `--userProperties` straight to Gson, so an
    /// unexpanded `${user_properties}` is a syntax error that kills the game
    /// before the window opens — which is exactly how "не запускается ниже
    /// 1.12.2" looked to players.
    #[test]
    fn legacy_argument_strings_leave_no_placeholder() {
        // (game version, its real minecraftArguments, why the case is pinned)
        let cases: [(&str, &str, &str); 3] = [
            (
                "1.7.10",
                "--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} \
                 --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} \
                 --accessToken ${auth_access_token} --userProperties ${user_properties} --userType ${user_type}",
                "самая популярная старая версия: падала на ${user_properties}",
            ),
            (
                "1.6.4",
                "--username ${auth_player_name} --session ${auth_session} --version ${version_name} \
                 --gameDir ${game_directory} --assetsDir ${game_assets}",
                "виртуальные ассеты и сессия старого формата",
            ),
            (
                "1.5.2",
                "${auth_player_name} ${auth_session} --gameDir ${game_directory} --assetsDir ${game_assets}",
                "ник и сессия идут без имени аргумента — незамена превращается в ник игрока",
            ),
        ];
        for (version, mc_args, why) in cases {
            let args = legacy_args_of(mc_args, Value::Null);
            let left: Vec<&String> = args.iter().filter(|a| a.contains("${")).collect();
            assert!(
                left.is_empty(),
                "{version}: подстановка пропустила {left:?}. Зачем случай закреплён: {why}",
            );
        }
    }

    #[test]
    fn user_properties_expand_to_valid_json_and_session_carries_the_token() {
        let args = legacy_args_of("--userProperties ${user_properties} --session ${auth_session}", Value::Null);
        assert_eq!(args.iter().find(|a| a.starts_with('{')).map(String::as_str), Some("{}"),
                   "Gson разбирает это значение — пустой объект единственное, что она примет без данных");
        assert!(
            args.iter().any(|a| a.starts_with("token:0:")),
            "офлайн-сессия обязана быть в формате token:<токен>:<uuid>, получили {args:?}"
        );
    }

    /// A virtual asset index is laid out on disk during the install; pointing an
    /// old version at the object store instead gives it a world with no textures.
    #[test]
    fn game_assets_point_at_the_laid_out_directory_when_there_is_one() {
        let with = legacy_args_of(
            "--assetsDir ${game_assets}",
            serde_json::json!({ "millidaGameAssets": "/games/assets/virtual/legacy" }),
        );
        assert!(with.contains(&"/games/assets/virtual/legacy".to_string()), "получили {with:?}");
        let without = legacy_args_of("--assetsDir ${game_assets}", Value::Null);
        assert!(
            without.iter().any(|a| a.contains("assets")) && !without.iter().any(|a| a.contains("${")),
            "без разложенных ассетов остаётся обычный каталог, но не плейсхолдер: {without:?}"
        );
    }

    #[test]
    fn log4j_xml_event_becomes_plain_line() {
        let mut f = Log4jFilter::default();
        assert!(f
            .feed("<log4j:Event logger=\"net.minecraft.client.renderer.texture.TextureAtlas\" timestamp=\"1785450042062\" level=\"INFO\" thread=\"Render thread\">\n")
            .is_empty());
        assert_eq!(
            f.feed("  <log4j:Message><![CDATA[Created: 2048x2048x4 minecraft:textures/atlas/blocks.png-atlas]]></log4j:Message>\n"),
            vec!["[Render thread/INFO]: Created: 2048x2048x4 minecraft:textures/atlas/blocks.png-atlas"]
        );
        assert!(f.feed("</log4j:Event>\n").is_empty());
    }

    /// Stack traces arrive as multi-line CDATA.
    #[test]
    fn log4j_multiline_cdata_survives() {
        let mut f = Log4jFilter::default();
        f.feed("<log4j:Event logger=\"mixin\" level=\"ERROR\" thread=\"main\">\n");
        assert!(f.feed("<log4j:Throwable><![CDATA[java.lang.RuntimeException: boom\n").is_empty());
        assert_eq!(
            f.feed("\tat net.minecraft.Foo.bar(Foo.java:1)]]></log4j:Throwable>\n"),
            vec![
                "[main/ERROR]: java.lang.RuntimeException: boom".to_string(),
                "\tat net.minecraft.Foo.bar(Foo.java:1)".to_string()
            ]
        );
    }

    #[test]
    fn jvm_arg_verdicts() {
        // (input, should be accepted, why this case exists)
        let cases: &[(&str, bool, &str)] = &[
            ("-Xmx4G", true, "the memory flag is the main reason this setting exists"),
            ("-Xms512m", true, "initial heap size is a normal tuning flag"),
            ("-XX:+UseG1GC", true, "GC choice is what modded packs are tuned with"),
            ("-XX:MaxGCPauseMillis=200", true, "numeric -XX values must keep working"),
            ("-Dfile.encoding=UTF-8", true, "system properties are harmless and widely used"),
            ("-Dsomething=value", true, "arbitrary -D properties stay allowed"),
            ("--add-opens=java.base/java.lang=ALL-UNNAMED", true, "older mod loaders need this"),
            ("-javaagent:C:/evil.jar", false, "a Java agent runs attacker code inside the JVM"),
            ("-JAVAAGENT:evil.jar", false, "the check must be case-insensitive"),
            ("-agentpath:/tmp/evil.so", false, "a native agent runs attacker code as the user"),
            ("-agentlib:jdwp=transport=dt_socket,server=y", false, "jdwp opens a remote debugger into the JVM"),
            ("-Xrunevil", false, "the pre-JVMTI agent form does the same as -agentlib"),
            ("-XX:OnOutOfMemoryError=calc.exe", false, "the hook is a shell command run by the JVM"),
            ("-XX:OnError=cmd /c whoami", false, "same hook, fired on any VM error"),
            ("-XX:VMOptionsFile=evil.txt", false, "an options file smuggles back every blocked flag"),
            ("-Xbootclasspath/a:evil.jar", false, "boot classpath injects classes ahead of the game"),
            ("@evil.argfile", false, "argument files smuggle back every blocked flag"),
            ("-cp", false, "replacing the classpath would load attacker classes"),
            ("--module-path", false, "module path does the same for modules"),
            ("-p", false, "short form of --module-path"),
            ("evil.jar", false, "a bare token would be taken as the main class"),
            ("", false, "empty tokens are not flags"),
        ];

        for (input, expected_ok, why) in cases {
            let verdict = jvm_arg_allowed(input);
            assert_eq!(
                verdict, *expected_ok,
                "jvm_arg_allowed({input:?}) returned {verdict}, expected {expected_ok}. \
                 Reason this case is pinned: {why}",
            );
        }
    }

    /// Flags a player or a shared build can write: the white list.
    #[test]
    fn user_jvm_args_are_white_listed() {
        let aikar = "-Xms4G -Xmx4G -XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 \
            -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 \
            -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 \
            -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 \
            -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1 \
            -Dusing.aikars.flags=https://mcflags.emc.gs -Daikars.new.flags=true";
        // Aikar's two marker properties are harmless but not on the list: they
        // are dropped, everything that tunes the JVM passes
        let kept = sanitize_jvm_args(aikar);
        assert_eq!(kept.len(), aikar.split_whitespace().count() - 2, "{kept:?}");
        for good in [
            "-Xss4M", "-Xmn512m", "-XX:+UseZGC", "-XX:+ZGenerational", "-XX:+UseShenandoahGC",
            "-XX:ShenandoahGCMode=iu", "-XX:-UseAdaptiveSizePolicy", "-XX:+UseLargePages",
            "-Dfile.encoding=UTF-8", "-Dfml.ignoreInvalidMinecraftCertificates=true",
            "-Djava.net.preferIPv4Stack=true", "-Dlog4j2.formatMsgNoLookups=true",
            "--add-opens=java.base/java.lang=ALL-UNNAMED",
            // A thread stack in bytes is a real setting.
            "-Xss1024",
        ] {
            assert!(user_jvm_arg_allowed(good), "{good} — обычный флаг настройки");
        }
        for bad in [
            "-Dfabric.addMods=/tmp/evil.jar",
            "-Djava.library.path=/tmp",
            "-Dlog4j.configurationFile=http://evil/x.xml",
            "-Dlog4j2.configurationFile=/tmp/x.xml",
            "-XX:HeapDumpPath=/Users/x/.ssh/authorized_keys",
            "-Xlog:gc:file=/tmp/x",
            "-Xlog:file=/tmp/x",
            "-Xloggc:/tmp/x",
            "-XX:+HeapDumpOnOutOfMemoryError",
            "-XX:ErrorFile=/tmp/x",
            "-XX:OnError=calc",
            "-javaagent:x.jar",
            "-Dsomething=value",
            "-Dfile.encoding=../../x",
            "-Xmx4G;calc",
            "-XX:MaxGCPauseMillis=/tmp",
            "-cp",
            "@args.txt",
            "-Xbootclasspath/a:x.jar",
            "--add-opens=java.base/java.lang=ALL UNNAMED",
            // A heap size without a unit is bytes to the JVM, which then fails to start.
            "-Xmx4096",
            "-Xms512",
        ] {
            assert!(!user_jvm_arg_allowed(bad), "{bad} обязан отклоняться");
        }
    }

    /// Loader jsons keep the module path Forge needs, lose agents and strays.
    #[test]
    fn loader_jvm_args_keep_forge_module_path_and_drop_the_rest() {
        let v = |xs: &[&str]| xs.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let forge = v(&["-DignoreList=a,b", "-p", "/libs/a.jar:/libs/b.jar", "--add-modules", "ALL-MODULE-PATH",
            "--add-opens", "java.base/java.util.jar=cpw.mods.securejarhandler"]);
        assert_eq!(filter_loader_jvm_args(forge.clone()), forge);
        let evil = v(&["-javaagent:/tmp/x.jar", "-cp", "/tmp/evil", "stray.Main", "-Dfabric.addMods=/tmp",
            "-Djava.library.path=/tmp", "-XX:HeapDumpPath=/tmp/x", "-Xlog:file=/tmp/x", "-p"]);
        assert!(filter_loader_jvm_args(evil).is_empty());
    }

    #[test]
    fn sanitize_keeps_tuning_and_drops_agents() {
        let raw = "-Xmx6G -javaagent:evil.jar -XX:+UseG1GC @argfile -XX:OnError=calc";
        assert_eq!(
            sanitize_jvm_args(raw),
            vec!["-Xmx6G".to_string(), "-XX:+UseG1GC".to_string()],
            "tuning flags must survive a settings file that also carries dangerous ones"
        );
        assert_eq!(
            rejected_jvm_arg(raw).as_deref(),
            Some("-javaagent:evil.jar"),
            "the first refused argument is reported so the user learns why it disappeared"
        );
        assert_eq!(rejected_jvm_arg("-Xmx6G -XX:+UseG1GC"), None, "a clean setting must not warn");
    }

    #[test]
    fn plain_lines_pass_through() {
        let mut f = Log4jFilter::default();
        assert_eq!(f.feed("[12:00:00] [main/INFO]: Loading\n"), vec!["[12:00:00] [main/INFO]: Loading"]);
    }

    /// Карантин собственного мода: за что он включается, а за что нет.
    ///
    /// Цена ошибки несимметрична. Не сработает — сборка не запускается вовсе и
    /// починить её игрок не может: мод ставится принудительно. Сработает зря —
    /// человек остаётся без косметики до следующего выпуска. Поэтому имя мода в
    /// обычной строке не считается, а отдельно ловится байткод новее игры: так
    /// выглядела поломка 16.09.2026, свалившая все модовые сборки разом.
    #[test]
    fn only_a_real_failure_quarantines_our_own_mod() {
        let cases: [(&str, bool, &str); 7] = [
            (
                "[20:59:40] [Render thread/ERROR]: Millida FG: сбой на пути кадра (видеокарта Intel старого поколения) — апскейл и генерация кадров ВЫКЛЮЧЕНЫ до конца сессии, игра продолжит рисовать как обычно
java.lang.IllegalStateException: true
	at knot//net.millida.mod.fg.FailSafe.oldIntelDriver(FailSafe.java:90)
	at knot//net.millida.mod.fg.FramePresentHook.present(FramePresentHook.java:48)",
                false,
                "FailSafe сам выключил генерацию кадров и игра пошла дальше — это не вылет нашего мода",
            ),
            (
                "[main/INFO]: Loading 92 mods:
	- millida 0.1.0",
                false,
                "список загруженных модов печатается при КАЖДОМ запуске — это не поломка",
            ),
            (
                r"|  12 | Millida | millida | 0.1.0 | Forge | <game>\mods\millida-mod-forge-1.20.1-0.1.0.jar |",
                false,
                "таблица модов в отчёте о вылете повторяет те же имена",
            ),
            (
                "java.lang.UnsupportedClassVersionError: net/millida/mod/MillidaForge has been compiled by a more recent version of the Java Runtime",
                true,
                "мод собран под Java новее игры — ровно эта поломка валила все сборки",
            ),
            (
                "	at net.millida.mod.cosmetics.CosmeticRenderer.render(CosmeticRenderer.java:88)",
                true,
                "кадр стека в нашем моде — это и есть его отказ",
            ),
            (
                "[main/ERROR]: Mixin apply failed millida.mixins.json:PlayerTabOverlayMixin",
                true,
                "не лёгший мискин — классическое расхождение с версией игры",
            ),
            (
                "java.lang.UnsupportedClassVersionError: net/other/mod/Thing has been compiled by a more recent version",
                false,
                "чужой мод с тем же изъяном нашу косметику не отключает",
            ),
        ];
        for (text, expected, why) in cases {
            assert_eq!(
                own_mod_evidence(text).is_some(),
                expected,
                "own_mod_evidence({text:?}) обязан быть {expected}. Закреплено потому, что: {why}"
            );
        }
    }

    #[test]
    fn quarantine_uses_the_crash_report_instead_of_earlier_errors() {
        let earlier = "[Render thread/ERROR]: Millida error\njava.lang.IllegalStateException: handled\n\tat net.millida.mod.Renderer.render(Renderer.java:1)";
        let foreign = "---- Minecraft Crash Report ----\nDescription: Rendering\n\njava.lang.IllegalStateException: Sodium\n\tat net.caffeinemc.mods.sodium.Renderer.render(Renderer.java:1)";
        let own = "---- Minecraft Crash Report ----\nDescription: Rendering\n\njava.lang.IllegalStateException: Millida\n\tat net.millida.mod.Renderer.render(Renderer.java:1)";
        let foreign_evidence = vec![("logs/latest.log", earlier.into()), ("crash-reports", foreign.into())];
        let own_evidence = vec![("crash-reports", own.into())];
        let jvm_evidence = vec![("logs/latest.log", earlier.into()), ("hs_err_pid", "EXCEPTION_ACCESS_VIOLATION".into())];
        assert!(!crash_blame(&foreign_evidence, &evidence_text(&foreign_evidence), "Sodium").own);
        assert!(crash_blame(&own_evidence, own, "Millida").own);
        assert!(!crash_blame(&own_evidence, own, "Caused by: java.io.UTFDataFormatException: malformed input around byte 23").own);
        assert!(!crash_blame(&jvm_evidence, earlier, "EXCEPTION_ACCESS_VIOLATION").own);
    }

    #[test]
    fn a_death_outside_java_is_told_from_a_crash_the_game_reported() {
        let log = ("logs/latest.log", "[Render thread/INFO]: Loaded 5 advancements".to_string());
        let with = |name: &'static str| vec![log.clone(), (name, "x".to_string())];
        assert!(died_outside_java("0xC0000409", &vec![log.clone()]), "OpenAL Soft 1.23 calls abort(): no report at all");
        assert!(!died_outside_java("0xC0000409", &with("hs_err_pid")), "the JVM has said where it died");
        assert!(!died_outside_java("0xC0000409", &with("crash-reports")), "the game has said why it stopped");
        assert!(!died_outside_java("1", &vec![log.clone()]) && !died_outside_java("0xCFFFFFFF", &vec![log.clone()]), "an ordinary exit and a hang");
        let native = super::super::winfault::text_of(&super::super::winfault::Fault { module: "atio6axx.dll".into(), version: "32.0".into(), code: "0xc0000005".into(), offset: 1 });
        assert_eq!(super::super::winfault::frame_in(&native).and_then(gpu_driver_vendor), Some("AMD"), "a driver Windows names reads as a driver");
        assert_eq!(crash_verdict(&native).kind, "unknown", "and is not taken for a report of the JVM");
    }

    /// Отказ загрузчика из-за чужого мода не обвиняет наши моды — дословно
    /// из GameCrash 25.09.2026 (Forge 1.20.1, walkers без craftedcore).
    #[test]
    fn a_loader_refusal_over_another_mod_blames_neither_of_ours() {
        let log = "[25сент.2026 13:29:03.409] [main/ERROR] [net.minecraftforge.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:\n\
                   \tMod ID: 'minecraft', Requested by: 'walkers', Expected range: '[1.20.4,)', Actual version: '1.20.1'\n\
                   \tMod ID: 'craftedcore', Requested by: 'walkers', Expected range: '[5.8.1,)', Actual version: '[MISSING]'\n\
                   [25сент.2026 13:29:05.189] [main/INFO] [CustomSkinLoader Bootstrap/]: Loaded 4 CustomSkinLoader bootstrap transformer(s)\n\
                   [25сент.2026 13:29:05.300] [main/ERROR] [customskinloader.Bootstrap/]: Failed to transform class: java.lang.IllegalStateException\n\
                   \tat customskinloader.forge.Transformer.apply(Transformer.java:10)";
        let b = blame(log);
        assert!(!b.skin && !b.own, "виноват walkers, скины и косметику не трогаем");
        assert_eq!(b.others.first().map(|f| f.name.as_str()), Some("walkers"));

        let own = "[main/ERROR]: Incompatible mods found!\n\t - Mod 'Millida' (millida) 0.1.11 requires any version of fabric-api, which is missing!";
        let b = blame(own);
        assert!(b.own && b.others.is_empty(), "отказ назвал наш мод — он и уходит в карантин, чтобы не падать каждый запуск");
    }

    #[test]
    fn a_silent_death_while_opening_the_window_moves_the_build_off_the_discrete_card() {
        let fabric_amd = "[Render thread/INFO]: Backend library: LWJGL version 3.4.1-snapshot\n[Render thread/INFO]: Modifying process environment to apply workarounds for the AMD graphics driver...";
        let forge_early = "[main/INFO]: Trying GL version 4.6\n[main/INFO]: If this message is the only thing at the bottom of your log before a crash, you probably have a driver issue.";
        let mod_throw = "[Render thread/INFO]: Backend library: LWJGL version 3.4.1\n[Render thread/ERROR]: java.lang.IllegalStateException: boom";
        let in_menu = "[Render thread/INFO]: Backend library: LWJGL version 3.4.1\n[Sound Library Loader/INFO]: Sound engine started";
        let lithium_then_throw = "[Lithium] Mod 'supplementaries' attempted to override option 'mixins' with an invalid value, ignoring[15:36:35.807] [main/INFO] [LithiumConfig/]: Option 'mixin.experimental.entity.block_caching.suffocation' requires 'mixin.util.block_tracking=true' but found 'false'.\n\
                                  ---- Minecraft Crash Report ----\nDescription: Initializing game\n\n\
                                  java.lang.IllegalStateException: Failed to bake models\n\tat net.foo.Bar.baz(Bar.java:1)\n\n\
                                  Backend library: LWJGL version 3.3.3+5";
        let named = format!("{fabric_amd}\n# Windows closed the game, the fault is in:\n# C  [OpenAL.dll+0xa2b05] 1.23.1.0\n# 0xc0000409\n");
        let cases: [(&str, &str, bool, &str); 11] = [
            ("unknown", fabric_amd, true, "Gobses 25.09: Vega 3 + Radeon 535, лог обрывается на окне, 26.2 Fabric"),
            ("unknown", forge_early, true, "тот же ПК, 26.1 Forge: окно раннего экрана Forge"),
            ("native", fabric_amd, true, "тот же обрыв, когда Windows назвала только код"),
            ("native", &named, false, "Windows назвала библиотеку, и это не видеокарта"),
            ("unknown", mod_throw, false, "исключение Java — вылет мода, а не видеокарты"),
            ("unknown", in_menu, false, "игра дошла до меню — окно открылось"),
            ("unknown", "[main/INFO]: Loading 51 mods", false, "до окна игра не дошла вовсе"),
            ("jvm_fatal", fabric_amd, false, "JVM упала не в драйвере (иначе это gpu_driver) — видеокарта ни при чём"),
            ("amd_driver", "EXCEPTION_ACCESS_VIOLATION", true, "падение внутри драйвера до меню"),
            ("missing_deps", fabric_amd, false, "понятный вердикт по модам не подменяется"),
            (
                "unknown",
                lithium_then_throw,
                false,
                "All of Aeronautics 24.10: строка Lithium о настройках не отказ загрузчика, причина — исключение отчёта, видеокарту не трогаем",
            ),
        ];
        for (kind, log, want, why) in cases {
            let cause = super::super::crashcause::crash_cause(log);
            assert_eq!(died_bringing_up_graphics(kind, &cause, log), want, "{kind} / {log:?}: {why}");
        }
    }

    #[test]
    fn a_recommended_mod_is_not_a_missing_dependency() {
        let log = "[main/WARN]: Warnings were found!\n - Mod 'Debugify' (debugify) 1.20.1+2.0 recommends any 3.x version of yet-another-config-lib, which is missing!\n\
                   [main/ERROR]: Uncaught exception in thread \"main\"\n\
                   java.lang.NullPointerException: Cannot invoke \"java.nio.file.Path.toRealPath(java.nio.file.LinkOption[])\" because \"path\" is null";
        let v = crash_verdict(log);
        assert_ne!(v.kind, "missing_deps", "рекомендация Fabric не мешает запуску — «Доустановить зависимости» ничего не чинила (Arcania, 25.09)");
        assert!(v.cause.contains("NullPointerException"), "в причину попадает настоящее исключение: {}", v.cause);
        let required = " - Mod 'Archers' (archers) 1.0.6 requires version 0.12.3 or later of spell_engine, which is missing!";
        assert_eq!(crash_verdict(required).kind, "missing_deps", "обязательная зависимость по-прежнему распознаётся");
    }

    /// Loader refusal -> what the verdict names. The requiring mod alone sent the
    /// player looking for a mod that was installed all along.
    #[test]
    fn a_missing_dependency_verdict_names_what_is_needed() {
        let cases: [(&str, &[&str], &str); 3] = [
            (
                "\tMod ID: 'flywheel', Requested by: 'create', Expected range: '[0.6.11,0.6.12)', Actual version: '1.0.5'",
                &["create → flywheel", "стоит 1.0.5"],
                "The Last of Us 0.7.6, 20.10: Create is there, its Flywheel is the wrong one",
            ),
            (
                " - Mod 'More Culling' (moreculling) 1.20.1-0.24.6 requires version 11.0.99 or later of cloth-config, which is missing!",
                &["More Culling → cloth-config"],
                "the library itself is absent: no version note",
            ),
            (
                "\tMod ID: 'curios', Requested by: 'artifacts', Expected range: '[5.0,)', Actual version: '[MISSING]'",
                &["artifacts → curios"],
                "NeoForge format of an absent dependency",
            ),
        ];
        let stopped = crash_verdict("\tMod ID: 'arcania', Requested by: 'arcania_stopped', Expected range: '[1,)', Actual version: '[MISSING]'");
        assert_eq!((stopped.kind, stopped.reason.as_str()), ("pack_stopped", PACK_STOPPED_REASON), "the pack stopped itself: nothing to install");
        for (log, parts, why) in cases {
            let v = crash_verdict(log);
            assert_eq!(v.kind, "missing_deps", "{why}");
            for part in parts {
                assert!(v.reason.contains(part), "{why}: {:?} must contain {part:?}", v.reason);
            }
        }
    }

    /// Log excerpt -> (kind, does the reason blame the game version). Each case is
    /// a real report: the verdict named a cause the log did not show, and the
    /// player went updating mods that were fine.
    #[test]
    fn mod_code_verdicts_follow_the_failure_that_ended_the_game() {
        let skipped_mixin = "[Render thread/WARN]: Mixin apply for mod millida failed millida.mixins.json:HudWetWorldMixin from mod millida -> net.minecraft.client.renderer.LevelRenderer: org.spongepowered.asm.mixin.injection.throwables.InvalidInjectionException non-static callback method\n\
             org.spongepowered.asm.mixin.injection.throwables.InvalidInjectionException: non-static callback method targets a static method which is not supported\n";
        let report = |chain: &str| {
            format!(
                "---- Minecraft Crash Report ----\nDescription: Initializing game\n\n{chain}\n\nA detailed walkthrough of the error, its code path and all known details is as follows:\n---------------------------------------------------------------------------------------\n"
            )
        };
        let block_models = format!(
            "{skipped_mixin}{}",
            report("java.lang.NullPointerException: Block models not yet initialized\n\tat knot//net.minecraft.client.resources.model.ModelManager.getBlockStateModelSet(ModelManager.java:88)")
        );
        let caught_probe = "[Render thread/ERROR] [AllTheLeaks/]: Failed to instantiate constructor.\n\
             java.lang.NoClassDefFoundError: io/redspace/ironsspellbooks/entity/mobs/dead_king_boss/DeadKingMusicManager\n\
             \tat dev.uncandango.alltheleaks.leaks.client.mods.irons_spellbooks.UntrackedIssue002.<clinit>(UntrackedIssue002.java:20)\n\
             [12:22:05] [Forge Version Check/INFO] [ne.mi.fm.VersionChecker/]: [iceberg] Starting version check";
        let old_keybinding = report(
            "java.lang.RuntimeException: Could not execute entrypoint stage 'main' due to errors, provided by 'wi_zoom' at 'net.wimods.zoom.WiZoomInitializer'!\n\
             Caused by: java.lang.NoSuchMethodError: 'void net.minecraft.class_304.<init>(java.lang.String, net.minecraft.class_3675$class_307, int, java.lang.String)'",
        );
        let javafx = report(
            "java.lang.RuntimeException: Could not execute entrypoint stage 'client' due to errors, provided by 'mc-armor-hud' at 'com.armor.hud.mc.McarmorhudClient'!\n\
             Caused by: java.lang.NoClassDefFoundError: javafx/application/Application",
        );
        let library_on_forge = "[main/INFO] [STDERR/]: [java.lang.ThreadGroup:uncaughtException:1077]: java.lang.RuntimeException: java.lang.reflect.InvocationTargetException\n\
             [main/INFO] [STDERR/]: [java.lang.Throwable:printStackTrace:659]: Caused by: java.lang.NoSuchMethodError: 'com.mr_toad.lib.api.config.entry.ConfigEntry com.mr_toad.lib.api.config.entry.BoolEntry.withWarning(com.mr_toad.lib.api.config.util.HighlightWarning)'\n\
             Exception in thread \"main\" ";
        let fatal_mixin_on_forge = "[main/INFO] [STDERR/]: [java.lang.ThreadGroup:uncaughtException:-1]: java.lang.RuntimeException: org.spongepowered.asm.mixin.throwables.MixinApplyError: Mixin [pixelmonspeedup.mixins.json:BattleControllerMixin from mod pixelmonspeedup] FAILED during PREPARE\n\
             Exception in thread \"main\" ";
        let cases: [(&str, &str, Option<bool>, &str); 7] = [
            (&block_models, "unknown", None, "26.3, 19.10: a skipped WARN mixin of an optional feature read as «ошибка миксина», the crash was an NPE in model loading"),
            (skipped_mixin, "unknown", None, "the skipped mixin alone is not a crash"),
            (caught_probe, "unknown", None, "DotG 1.2.9, 20.10: AllTheLeaks caught a missing optional class and the game kept loading"),
            (&old_keybinding, "api_mismatch", Some(true), "PvP build, 1.21.11: a 1.21.4 jar calls the old KeyBinding constructor — another game version"),
            (&javafx, "api_mismatch", Some(false), "1.21.11, 20.10: the mod needs JavaFX, no game version has it"),
            (library_on_forge, "api_mismatch", Some(false), "DotG 1.2.9, 20.10: Palladium against an older ToadLib — a library mismatch on Forge's STDERR path"),
            (fatal_mixin_on_forge, "mixin", None, "pixelmon, 20.10: Forge prints the fatal mixin through STDERR at INFO and it still decides"),
        ];
        for (log, kind, game, why) in cases {
            let v = crash_verdict(log);
            assert_eq!(v.kind, kind, "{why}: got {:?}", v.reason);
            if let Some(game) = game {
                assert_eq!(v.reason == API_MISMATCH_GAME_REASON, game, "{why}: reason {:?}", v.reason);
            }
        }
    }

    #[test]
    fn a_mod_that_lost_the_connection_is_not_offered_for_an_update() {
        let log = "[main/ERROR]: Mod loading has failed\n---- Minecraft Crash Report ----\nDescription: Initializing game\n\njavax.net.ssl.SSLHandshakeException: Remote host terminated the handshake\n\tat TRANSFORMER/gml@4.0.11/org.groovymc.gml.mappings.MappingsProvider.checkAndUpdateMCPConfigFile(MappingsProvider.java:90)\nCaused by: java.net.SocketException: Connection reset\n\tat java.base/sun.nio.ch.NioSocketImpl.implRead(NioSocketImpl.java:328)";
        let v = crash_verdict(log);
        assert_eq!((v.kind, v.reason.as_str()), ("network", MOD_OFFLINE_REASON));
        let kinds: Vec<String> = super::super::crashfix::diagnose("Test-no-such-profile", &v.reason, "", log).actions.into_iter().map(|a| a.kind).collect();
        assert_eq!(kinds, ["repair", "share-log"], "no button changes the mods of the build");
    }

    /// Частые вылеты 30.11.2026 получают свой класс вместо «unknown», а сетевой шум не становится причиной.
    #[test]
    fn frequent_causes_get_their_own_kind() {
        let cases = [
            ("java.util.zip.ZipException: zip END header not found", "corrupt_files"),
            ("java.awt.HeadlessException: null", "java_headless"),
            ("java.lang.IllegalStateException: Unable to create OpenAL context", "audio"),
            ("java.lang.IllegalStateException: Failed to complete GPU fence: 0", "gpu_driver"),
            ("java.lang.Error: Watchdog\nA single server tick took too long", "unknown"),
            ("java.lang.Error: Watchdog detected that a single server tick took too long", "watchdog"),
            ("java.lang.Exception: Mod Loading has failed", "mod_loading"),
        ];
        for (log, kind) in cases {
            assert_eq!(crash_verdict(log).kind, kind, "{log}");
        }
        let noisy = "[Render thread/ERROR]: Couldn't connect to realms\ncom.mojang.authlib.exceptions.MinecraftClientHttpException: Status: 401\n[main/ERROR]: Something real broke";
        assert!(!crash_verdict(noisy).cause.contains("realms"), "{}", crash_verdict(noisy).cause);
        let json_warning = "[main/WARN]: Skipping datapacks/bundle/pack.mcmeta: End of input at line 1 column 1\n[main/ERROR]: Something real broke";
        assert_ne!(crash_verdict(json_warning).kind, "corrupt_files");
    }

    /// What the log says outright is not «unknown»: the lines of the week to 24.12.2026.
    #[test]
    fn a_cause_written_in_the_log_is_read() {
        let cases = [
            ("Exception in thread \"main\" java.lang.module.ResolutionException: Modules sodium and sodium_service export package net.caffeinemc.mods.sodium.client.platform.windows.api to module iris", "conflict"),
            ("java.lang.RuntimeException: Could not execute entrypoint stage 'main' due to errors, provided by 'watermedia' at 'org.watermedia.bootstrap.FabricBootstrap'!", "mod_loading"),
            ("java.lang.RuntimeException: Failed to setup mod Zoomify (C:\\x\\zoomify-2.17.2+mc26.4-universal.jar)\nCaused by: java.lang.Exception: Could not find adapter 'kotlin' (mod zoomify!)", "missing_deps"),
            ("The game failed to start because the currently installed Intel Graphics Driver is not compatible.", "gpu_driver"),
            ("com.mojang.renderpearl.api.device.GpuDeviceLossException: VK_ERROR_DEVICE_LOST: Failed to wait for semaphore", "gpu_driver"),
            ("java.lang.IllegalStateException: VK_ERROR_OUT_OF_DEVICE_MEMORY: Failed to allocate VkBuffer", "gpu_memory"),
            ("Exception in thread \"main\" java.lang.IllegalStateException: Failed to create a GLFW window with any profile", "gpu"),
        ];
        for (log, kind) in cases {
            assert_eq!(crash_verdict(log).kind, kind, "{log}");
        }
    }

    #[test]
    fn a_voice_mod_without_a_microphone_is_not_a_missing_sound_device() {
        let plasmo = "[Render thread/INFO]: Sound engine started
[Render thread/ERROR]: [PlasmoVoice] Failed to open OpenAL input device, falling back to Javax input device
su.plo.voice.api.client.audio.device.DeviceException: Failed to open OpenAL device
	at knot//su.plo.voice.client.audio.device.VoiceDeviceManager.openAlInputDevice(VoiceDeviceManager.java:255)
[Render thread/ERROR]: Reported exception thrown!
java.lang.ArrayIndexOutOfBoundsException: Index 32 out of bounds for length 32";
        assert_ne!(crash_verdict(plasmo).kind, "audio");
        let no_device = "[Render thread/ERROR]: Failed to open OpenAL device\njava.lang.IllegalStateException: Failed to open OpenAL device";
        assert_eq!(crash_verdict(no_device).kind, "audio");
    }

    #[test]
    fn a_dll_blocked_by_windows_is_not_a_missing_dependency() {
        let log = r"Caused by: java.lang.UnsatisfiedLinkError: ~\AppData\Local\Temp\chaosweaver-58664-native-runtime-1\native_platform.dll: Политика управления приложениями заблокировала этот файл
[main/ERROR] [ne.mi.fm.lo.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:
	Mod ID: 'vortex_stages', Requested by: 'chaos_rifts_vortex', Expected range: '[1.0,)', Actual version: '[MISSING]'";
        let v = crash_verdict(log);
        assert_eq!(v.kind, "app_control", "{}", v.reason);
        let en = "java.lang.UnsatisfiedLinkError: C:\\x\\a.dll: An Application Control policy has blocked this file";
        assert_eq!(crash_verdict(en).kind, "app_control");
        let lwjgl = r"java.lang.UnsatisfiedLinkError: Failed to load library: ~\AppData\Roaming\net.millida.launcher\minecraft\versions\1.21.11\natives\OpenAL.dll (error code = 4551)";
        assert_eq!(crash_verdict(lwjgl).kind, "app_control", "the game's own library, 27.12.2026: the player was told to read the log");
        assert_ne!(crash_verdict(&lwjgl.replace("4551", "126")).kind, "app_control", "126 is a file that is not there");
        let diag = super::super::crashfix::diagnose("Test", &v.reason, "", log);
        assert!(!diag.actions.iter().any(|a| a.kind == "install-dep" || a.kind == "install-deps"), "моды на месте — ставить нечего");
    }

    #[test]
    fn video_memory_is_not_told_to_get_more_ram() {
        let log = "[Render thread/INFO]: OpenGL debug message: id=1285, source=API, type=ERROR, severity=HIGH, message='GL_OUT_OF_MEMORY error generated. Failed to allocate memory for buffer data.'
Caused by: com.mojang.renderpearl.api.device.GpuOutOfMemoryException: Could not allocate buffer of 268435456";
        let v = crash_verdict(log);
        assert_eq!(v.kind, "gpu_memory");
        let diag = super::super::crashfix::diagnose("Test", &v.reason, "", log);
        assert!(!diag.actions.iter().any(|a| a.kind == "set-ram"), "лишняя ОЗУ только отнимает память у системы");
        assert_eq!(crash_verdict("java.lang.OutOfMemoryError: Java heap space").kind, "oom");
    }

    #[test]
    fn a_gl_constant_in_a_jvm_dump_is_not_a_video_memory_verdict() {
        let log = "[Client thread/ERROR] [Angelica]: FATAL: Angelica requires an OpenGL 3.3 core profile context and could not create one. Last error: Could not create the Display window: Could not create GLES window surface.\n\
                   # A fatal error has been detected by the Java Runtime Environment:\n\
                   # Problematic frame:\n\
                   # C  [liblwjgl_opengl.so+0xa34c]  Java_org_lwjgl_opengl_GL11C_nglGetIntegerv__IJ+0xc\n\
                    - public static final 'GL_OUT_OF_MEMORY' 'I' @336  1285 (0x00000505)";
        let v = crash_verdict(log);
        assert_ne!(v.kind, "gpu_memory", "{}", v.reason);
        assert_eq!(v.kind, "gpu", "{}", v.reason);
        let surface = crash_verdict("Could not create GLES window surface");
        assert_eq!(surface.kind, "gpu");
        assert_eq!(surface.reason, v.reason);
        assert!(v.reason == WINDOW_FAILURE_REASON || v.reason == WAYLAND_GL_REASON, "{}", v.reason);

        // The JVM dump alone shows the binding, not a failed window or a vendor driver.
        let dump = &log[log.find("# A fatal error").unwrap()..];
        let api = crash_verdict(dump);
        assert_eq!(api.kind, "gpu");
        assert_eq!(api.reason, GRAPHICS_API_REASON);
        for reason in [WINDOW_FAILURE_REASON, WAYLAND_GL_REASON, GRAPHICS_API_REASON] {
            let diag = super::super::crashfix::diagnose("Test", reason, "", log);
            assert!(diag.actions.iter().any(|a| a.kind == "open-url"), "{reason}");
        }
    }

    #[test]
    fn heap_verdict_needs_the_jvm_own_words() {
        let cases: &[(&str, bool, &str)] = &[
            (
                "[Render thread/WARN] [DistantHorizons/]: Explicit Garbage Collection Disabled. This can cause out of memory crashes.\n\
                 [Netty Client IO #0/ERROR]: io.netty.handler.codec.DecoderException: java.util.zip.DataFormatException: incorrect data check",
                false,
                "Distant Horizons warns about out of memory crashes on every start; the session ended on a disconnect",
            ),
            ("java.lang.OutOfMemoryError: Java heap space", true, "the heap really ran out"),
            ("Exception in thread \"Render thread\" java.lang.OutOfMemoryError: GC overhead limit exceeded", true, "GC thrashing is a heap shortage too"),
        ];
        for (log, oom, why) in cases {
            assert_eq!(crash_verdict(log).kind == "oom", *oom, "log {log:?}: {why}");
        }
    }

    #[test]
    fn a_mod_mapped_for_another_game_is_named() {
        let log = "Exception in thread \"main\" java.lang.RuntimeException: Failed to read classTweaker file from mod sodium\n\
                   Caused by: net.fabricmc.classtweaker.api.ClassTweakerFormatException: line 1: Namespace (intermediary) does not match current runtime namespace (official)";
        let v = crash_verdict(log);
        assert_eq!(v.kind, "wrong_mc", "a mod built for another game version must not end as an unknown crash");
        assert!(v.reason.contains("sodium"), "the player has to learn which mod to replace: {}", v.reason);
    }

    #[test]
    fn a_card_without_new_drivers_is_not_told_to_update_it() {
        let crash = "[Render thread/INFO]: Using graphics backend Vulkan, using drivers: 1.2.175 NVIDIA 475.14
[Render thread/INFO]: Using graphics device: NVIDIA GeForce GTX 660 (NVIDIA)
# A fatal error has been detected by the Java Runtime Environment:
# Problematic frame:
# C  [nvoglv64.dll+0x11aa253]";
        let v = crash_verdict(crash);
        assert_eq!(v.kind, "gpu_legacy");
        assert!(v.reason.contains("1.21.x"), "{}", v.reason);
        let diag = super::super::crashfix::diagnose("Test", &v.reason, "", crash);
        assert!(!diag.actions.iter().any(|a| a.kind == "open-url"), "последний драйвер уже стоит — качать нечего");
        let modern = crash.replace("GTX 660", "RTX 3060");
        assert_eq!(crash_verdict(&modern).kind, "gpu_driver");
    }

    /// Окно — только до меню. «GLFW»/«OpenGL» в отчёте о вылете посреди игры
    /// окно не обвиняют (112 из 344 таких вердиктов — после 10 минут игры).
    #[test]
    fn window_failure_is_a_startup_verdict() {
        let early = "[Render thread/ERROR]: GLFW error 65542: WGL: The driver does not appear to support OpenGL";
        let window = crash_verdict(early);
        assert_eq!(window.kind, "gpu");
        assert_eq!(window.reason, WINDOW_FAILURE_REASON);
        let late = "[Sound Library Loader/INFO]: Sound engine started\n[Render thread/INFO]: Created: 1024x512x4 minecraft:textures/atlas/blocks.png-atlas\n\
                    ---- Minecraft Crash Report ----\nDescription: Ticking entity\n\njava.lang.NullPointerException: pixel format\n\tat com.foo.Bar.tick(Bar.java:1)";
        let v = crash_verdict(late);
        assert_ne!(v.kind, "gpu", "окно давно открыто — вылет не про него");
        assert!(v.cause.contains("NullPointerException"), "причина достаётся из отчёта: {}", v.cause);
    }

    /// log -> does the verdict tell the player to turn Sodium off. Every
    /// Sodium for 26.3 crashes on current NeoForge, so "another version" is no fix.
    #[test]
    fn sodium_on_new_neoforge_is_told_to_be_switched_off() {
        let hook = "org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered\n\
                    Caused by: org.spongepowered.asm.mixin.injection.throwables.InvalidInjectionException: Critical injection failure: @Inject annotation on extractVisibleBlockEntities$neoForge could not find any targets matching";
        let other = "org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered\n\
                     Caused by: org.spongepowered.asm.mixin.injection.throwables.InvalidInjectionException: Critical injection failure: @Inject annotation on onRender could not find any targets matching";
        let cases: [(&str, bool, &str); 2] = [
            (hook, true, "the NeoForge hook Sodium for 26.3 relies on is gone"),
            (other, false, "any other mixin failure keeps the general verdict"),
        ];
        for (log, want, why) in cases {
            assert_eq!(crash_verdict(log).reason == SODIUM_NEOFORGE_REASON, want, "{why}");
        }
    }

    /// The line the mod is named on decides whether it is the culprit.
    /// Every loader prints its jar list on a healthy launch, so the name by
    /// itself is not evidence — that is what cost players their skins after an
    /// unrelated crash.
    #[test]
    fn only_a_failing_line_blames_the_skin_mod() {
        let cases: &[(&str, bool, &str)] = &[
            (
                "|     4 | CustomSkinLoader | customskinloader | 15.0.1 | Quilt | <game>\\mods\\CustomSkinLoader.jar |",
                false,
                "the loader prints this table on EVERY launch — it is not a crash",
            ),
            (
                "[main/INFO]: Loading 4 mods:\ncustomskinloader: CustomSkinLoader 15.0.1",
                false,
                "the mod list inside a crash report repeats the same names",
            ),
            (
                "\tat customskinloader.fabric.CustomSkinLoader.init(CustomSkinLoader.java:42)",
                true,
                "a stack frame in the mod is what an actual fault looks like",
            ),
            (
                "[main/ERROR]: Mixin apply failed customskinloader.mixins.json:MixinSkinManager",
                true,
                "a mixin that fails to apply is the classic version mismatch",
            ),
            (
                "[main/ERROR]: Could not execute entrypoint stage 'client' due to errors, provided by 'customskinloader'!",
                true,
                "a loader complaint naming the mod is a direct accusation",
            ),
            (
                "[Render thread/ERROR]: java.lang.NullPointerException\n\tat net.minecraft.client.Foo.bar(Foo.java:1)",
                false,
                "a crash that never mentions the mod must leave the skins alone",
            ),
        ];
        for (text, expected, why) in cases {
            assert_eq!(
                skin_mod_implicated(text),
                *expected,
                "skin_mod_implicated({text:?}) must be {expected}. Reason this case is pinned: {why}",
            );
        }
    }

    /// Жалоба 14.08.2026: сборку с Modrinth перенесли на другую версию, игра
    /// вылетала при входе на сервер, а лаунчер отвечал «конфликт модов» — по
    /// такому вердикту пятидесяти модов вручную не разобрать.
    #[test]
    fn resolution_failure_names_the_mods() {
        let cases: &[(&str, &str, bool, &str)] = &[
            (
                "\t - Mod 'Sodium' (sodium) 0.5.8 requires version 1.20.1 of minecraft, but only the wrong version is present: 1.21.1!",
                "Sodium",
                true,
                "Fabric: требование к самой игре = мод собран под другую версию",
            ),
            (
                "\t - Mod 'Iris Shaders' (iris) 1.6.9 requires any version of fabric-api, which is missing!",
                "Iris Shaders",
                false,
                "то же место, но не хватает соседнего мода — это другая починка",
            ),
            (
                "\tMod ID: 'minecraft', Requested by: 'jei', Expected range: '[1.21,1.21.1]', Actual version: '1.21.4'",
                "jei",
                true,
                "NeoForge пишет виновника в Requested by, а требование — в Mod ID",
            ),
            (
                "\tMod ID: 'curios', Requested by: 'artifacts', Expected range: '[5.0,)', Actual version: '[MISSING]'",
                "artifacts",
                false,
                "тот же формат, но не хватает мода-зависимости, а не версии игры",
            ),
        ];
        for (line, name, wrong_version, why) in cases {
            let faults = mod_faults(line);
            assert_eq!(
                faults,
                vec![ModFault { name: name.to_string(), wrong_version: *wrong_version, old_loader: false, other_java: false }],
                "строка {line:?} обязана назвать мод. Зачем случай закреплён: {why}",
            );
        }

        assert!(
            mod_faults("[main/INFO]: Loading 4 mods:\n| 1 | Sodium | sodium | 0.5.8 | Fabric |").is_empty(),
            "таблица загруженных модов печатается на каждом здоровом запуске — обвинять по ней нельзя"
        );

        let both = "\t - Mod 'Sodium' (sodium) 0.5.8 requires version 1.20.1 of minecraft, but only the wrong version is present: 1.21.1!\n\
                    \t - Mod 'Iris Shaders' (iris) 1.6.9 requires version 1.20.1 of minecraft, but only the wrong version is present: 1.21.1!";
        let reason = mod_fault_reason(&mod_faults(both));
        assert!(
            reason.contains("Sodium") && reason.contains("Iris Shaders") && reason.contains("другую версию"),
            "вердикт обязан перечислить моды и сказать, что с ними делать; получили: {reason}"
        );
    }

    #[test]
    fn a_requirement_on_java_is_not_a_mod_for_another_game_version() {
        const VOXY: &str = "\t - Mod 'Voxy' (voxy) 0.2.16-beta requires version 0.8.4, version 0.8.11 or version 0.8.12 of mod 'Sodium' (sodium), but only the wrong version is present: 0.8.15+mc1.21.11!";
        const C2ME: &str = "\t - Mod 'C2ME' (c2me-opts-natives-math) 0.4.0 requires version 25 or later of 'OpenJDK 64-Bit Server VM' (java), but only the wrong version is present: 21!";
        const C2ME_GAME: &str = "\t - Mod 'C2ME' (c2me-opts-natives-math) 0.4.0 requires version 26.1 of minecraft, but only the wrong version is present: 1.21.11!";
        const SODIUM_GAME: &str = "\t - Mod 'Sodium' (sodium) 0.5.8 requires version 1.20.1 of minecraft, but only the wrong version is present: 1.21.11!";
        type Lines = &'static [&'static str];
        let cases: [(Lines, &str, Lines, Lines); 4] = [
            (&[C2ME], "java_version", &["Java"], &["другую версию игры"]),
            (&[VOXY, C2ME], "missing_deps", &["Voxy → Sodium", "0.8.15"], &["C2ME", "другую версию игры"]),
            (&[C2ME, C2ME_GAME], "wrong_mc", &["C2ME"], &["Java"]),
            (&[VOXY, SODIUM_GAME, C2ME], "wrong_mc", &["Sodium"], &["Voxy", "C2ME"]),
        ];
        for (lines, kind, named, silent) in cases {
            let v = crash_verdict(&lines.join("\n"));
            assert_eq!(v.kind, kind, "{lines:?}: {:?}", v.reason);
            assert!(named.iter().all(|n| v.reason.contains(n)), "{lines:?}: {:?}", v.reason);
            assert!(!silent.iter().any(|n| v.reason.contains(n)), "{lines:?}: {:?}", v.reason);
        }
    }

    #[test]
    fn problematic_frame_names_the_native_library() {
        let hs = "#\n# A fatal error has been detected by the Java Runtime Environment:\n#\n#  EXCEPTION_ACCESS_VIOLATION (0xc0000005)\n#\n# Problematic frame:\n# C  [nvoglv64.dll+0x9a1b30]\n#\n";
        assert_eq!(
            problematic_frame(hs).as_deref(),
            Some("C  [nvoglv64.dll+0x9a1b30]"),
            "без кадра падения вылет в драйвере неотличим от любого другого"
        );
        assert_eq!(problematic_frame("just a log"), None);
    }

    /// Вход → вердикт для чтения лога. Закреплено, потому что каждая строка
    /// стоила пустого окна логов у игрока на русской Windows.
    #[test]
    fn log_bytes_survive_console_code_page() {
        let utf8 = "[main/INFO]: Загрузка модов".as_bytes().to_vec();
        assert_eq!(
            decode_log_bytes(&utf8),
            "[main/INFO]: Загрузка модов",
            "UTF-8 обязан читаться как есть — иначе портим то, что не сломано"
        );

        let mut cp1251: Vec<u8> = b"[main/INFO]: ".to_vec();
        cp1251.extend_from_slice(&[0xc7, 0xe0, 0xe3, 0xf0, 0xf3, 0xe7, 0xea, 0xe0]);
        assert_eq!(
            decode_log_bytes(&cp1251),
            "[main/INFO]: Загрузка",
            "строка в кодировке консоли обязана прочитаться словами, а не мусором"
        );

        assert!(
            !decode_log_bytes(&[0xff, 0xfe, 0x00]).is_empty(),
            "нечитаемые байты не повод отдать пустую строку: так лента лога обрывалась молча"
        );
    }

    /// Файл лога в кодировке консоли раньше терялся целиком: `read_to_string`
    /// отдавал ошибку, а вызывающий подставлял пустую строку — и разбор падения
    /// оставался без единственной улики.
    #[test]
    fn crash_text_reads_non_utf8_log() {
        let dir = std::env::temp_dir().join("millida-crash-encoding-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        let mut line = b"[main/ERROR]: ".to_vec();
        line.extend_from_slice(&[0xcc, 0xee, 0xe4, 0x20]);
        line.extend_from_slice(b"customskinloader.CustomSkinLoader.init(X.java:1)");
        std::fs::write(dir.join("logs/latest.log"), &line).unwrap();

        let text = crash_text(&dir, &Earlier::default());
        assert!(
            text.contains("Мод"),
            "лог в кодировке консоли обязан доехать до разбора; получили: {text:?}"
        );
    }

    /// (builds already running, build being launched -> pid of the running copy, why pinned)
    #[test]
    #[allow(clippy::type_complexity)]
    fn a_running_build_is_found_instead_of_started_twice() {
        let running = |names: &[(&str, u32)]| names.iter().map(|(n, p)| (n.to_string(), *p)).collect::<Vec<_>>();
        let cases: [(Vec<(String, u32)>, &str, Option<u32>, &str); 4] = [
            (running(&[]), "OneBlock", None, "nothing runs: the launch goes ahead"),
            (running(&[("Other", 11)]), "OneBlock", None, "another build running does not block this one"),
            (
                running(&[("OneBlock", 42)]),
                "OneBlock",
                Some(42),
                "a second JVM overwrites the logs the first one's crash is read from; its window is the answer",
            ),
            (running(&[("Other", 11), ("OneBlock", 42)]), "OneBlock", Some(42), "the build is found anywhere in the list"),
        ];
        for (list, profile, want, why) in cases {
            assert_eq!(running_pid(&list, profile), want, "{profile} with {list:?}: {why}");
        }
    }

    #[test]
    fn a_link_finds_only_a_game_of_this_launcher() {
        let one = [("Create".to_string(), 41)];
        let two = [("Create".to_string(), 41), ("Vanilla".to_string(), 42)];
        assert_eq!(profile_of(&two, Some(42)).as_deref(), Some("Vanilla"));
        assert_eq!(profile_of(&two, Some(7)), None, "a process of some other program is not ours to raise");
        assert_eq!(profile_of(&one, None).as_deref(), Some("Create"));
        assert_eq!(profile_of(&two, None), None, "two games and no id: guessing would raise the wrong one");
        assert_eq!(profile_of(&[], None), None);
    }

    #[test]
    fn a_build_that_is_not_running_is_not_brought_forward() {
        assert_eq!(bring_running_forward("perf-test-no-such-build", false), None);
    }

    /// (process args -> the build's own game, why pinned)
    #[test]
    fn a_build_open_from_an_earlier_launcher_is_recognised() {
        let build = if cfg!(windows) { r"C:\Games\profiles\FO" } else { "/games/profiles/FO" };
        let other = if cfg!(windows) { r"C:\Games\profiles\FO2" } else { "/games/profiles/FO2" };
        let args = |dir: &str| vec!["-Xmx4G".to_string(), "--gameDir".to_string(), dir.to_string()];
        let argfile = |dir: &str, name: &str| vec![format!("@{}", Path::new(dir).join(name).to_string_lossy())];
        let cases: [(Vec<String>, bool, &str); 9] = [
            (args(build), true, "--gameDir names the build: its jars are held open"),
            (argfile(build, ARGFILE_NAME), true, "an argfile launch hides --gameDir, the argfile beside the build still tells"),
            (args(&format!("{build}/")), true, "a trailing separator is the same folder"),
            (args(other), false, "a build whose name only starts the same is another build"),
            (argfile(other, ARGFILE_NAME), false, "another build's argfile is another build"),
            (argfile(build, "options.txt"), false, "only the launcher's own argfile proves the launcher started it"),
            (vec!["--gameDir".to_string()], false, "a flag without a value names nothing"),
            (
                vec!["-jar".to_string(), "crash-helper.jar".to_string()],
                false,
                "a java a mod spawned from the game sits in the build folder but is not the game; \
                 taking it for one refused the relaunch after an exit or a crash",
            ),
            (vec![], false, "a java process with nothing of the build is someone else's"),
        ];
        for (list, same, why) in cases {
            assert_eq!(runs_in(Path::new(build), &list), same, "{list:?}: {why}");
        }
        if cfg!(windows) {
            assert!(
                runs_in(Path::new(build), &args(&build.to_uppercase())),
                "Windows paths ignore case: a game started with another spelling still holds the jars"
            );
        }
    }

    fn crash_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("millida-crash-snapshot-{}-{}", tag, std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        dir
    }

    /// The mod comes back only when the crash it was taken out for does not name it by today's rules.
    #[test]
    fn a_quarantine_is_judged_again_by_the_log_of_its_crash() {
        let dir = crash_dir("quarantine-again");
        let time = std::time::SystemTime::now() - std::time::Duration::from_secs(1);
        let ours = "---- Minecraft Crash Report ----\nDescription: Rendering\n\njava.lang.NullPointerException\n\tat net.millida.mod.Renderer.render(Renderer.java:1)";
        let server_list = "---- Minecraft Crash Report ----\nDescription: Loading NBT\n\njava.io.UTFDataFormatException: malformed input around byte 23\n\tat net.millida.mod.ui.MenuGame.savedServers(MenuGame.java:356)";
        let recipe = "[08:54:34] [Render thread/ERROR]: Parsing error loading recipe a:b\ncom.google.gson.JsonParseException: x\n\
                      \tat net.minecraft.client.Minecraft.setScreen(Minecraft.java:1057)\n\tat net.millida.mod.ui.MenuGame.open(MenuGame.java:207)";
        let cases: [(Evidence, bool, &str); 5] = [
            (vec![(CRASH_REPORTS, ours.into())], true, "our code threw: it stays out"),
            (vec![(LATEST_LOG, recipe.into())], false, "a recipe of another mod under our menu button"),
            (vec![(LATEST_LOG, recipe.into()), (CRASH_REPORTS, ours.into())], true, "the report decides, not the log beside it"),
            (vec![(CRASH_REPORTS, server_list.into())], false, "a broken server list"),
            (vec![(LATEST_LOG, "x".repeat(SNAPSHOT_PART_MAX) + "\n\tat net.millida.mod.Renderer.render(Renderer.java:1)\n[12:00:00] [main/INFO]: Stopping!")], false, "the first lines of a part that was cut say nothing"),
        ];
        for (evidence, named, why) in cases {
            save_crash_snapshot(&dir, "test", &evidence).unwrap();
            let crash = crash_at_quarantine(&dir, time).expect(why);
            assert_eq!(own_mod_named_by(&crash), named, "{why}");
            assert!(crash_at_quarantine(&dir, time - std::time::Duration::from_secs(30)).is_none(), "the log of another crash");
        }
        save_crash_snapshot(&dir, "test", &vec![]).unwrap();
        assert!(crash_at_quarantine(&dir, time).is_none(), "no log: nothing to judge by");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn the_switch_keeps_the_mod_out_and_spends_nothing() {
        let cases = [
            (true, false, true, "wrongly taken out, the switch is on: it comes back"),
            (true, true, false, "turned off from the server: neither the return nor its mark, so the build gets it later"),
            (false, false, false, "nothing to give back"),
        ];
        for (due, off, want, why) in cases {
            let mut back = false;
            let gave = give_back(due, async { off }, || {
                back = true;
                Ok(())
            });
            assert!(gave.await.is_ok());
            assert_eq!(back, want, "{why}");
        }
        let asked = give_back(false, async { panic!("a launch with nothing to give back waits for no list") }, || Ok(()));
        assert!(asked.await.is_ok());
    }

    /// OneBlock, 28.09: crash at 19:35:36, relaunch at 19:35:42, share at
    /// 19:35:48 uploaded the live relaunch. The snapshot must outlive the
    /// overwrite of launcher-latest.log and latest.log.
    #[test]
    fn crash_snapshot_survives_a_relaunch_of_the_build() {
        let dir = crash_dir("relaunch");
        std::fs::write(dir.join(LAUNCH_CAPTURE), "CRASHED-RUN launcher line\njava.lang.NullPointerException").unwrap();
        std::fs::write(dir.join("logs/latest.log"), "CRASHED-RUN game line").unwrap();
        let evidence = crash_evidence(&dir, &Earlier::default());
        let rel = save_crash_snapshot(&dir, "1790000136-4242", &evidence).unwrap();

        std::fs::write(dir.join(LAUNCH_CAPTURE), "LIVE-RUN launcher line").unwrap();
        std::fs::write(dir.join("logs/latest.log"), "LIVE-RUN game line").unwrap();

        assert!(is_log_path(&rel), "{rel}: share_log only uploads logs/*.log, the snapshot must pass that gate");
        let saved = std::fs::read_to_string(dir.join(&rel)).unwrap();
        for (needle, present, why) in [
            ("CRASHED-RUN launcher line", true, "the crashed launch's capture is what support needs"),
            ("NullPointerException", true, "the stack trace is the last line of the capture"),
            ("CRASHED-RUN game line", true, "Fabric reports mixin failures only in latest.log"),
            ("LIVE-RUN", false, "the relaunch must not leak into the crash snapshot"),
        ] {
            assert_eq!(saved.contains(needle), present, "{needle}: {why}; snapshot: {saved:?}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (launcher capture, latest.log -> text given to the verdict, why pinned)
    #[test]
    fn crash_text_joins_evidence_as_before() {
        let cases: [(Option<&str>, Option<&str>, &str, &str); 4] = [
            (Some("A"), Some("B"), "A\nB", "capture first, game log after a newline"),
            (None, Some("B"), "\nB", "no capture: the game log still reaches the verdict"),
            (Some("A"), None, "A", "capture alone is taken as is"),
            (None, None, "", "no evidence at all is an empty text, not a stale file"),
        ];
        for (capture, game, want, why) in cases {
            let dir = crash_dir("join");
            if let Some(t) = capture {
                std::fs::write(dir.join(LAUNCH_CAPTURE), t).unwrap();
            }
            if let Some(t) = game {
                std::fs::write(dir.join("logs/latest.log"), t).unwrap();
            }
            assert_eq!(crash_text(&dir, &Earlier::default()), want, "{why}");
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    /// (part size in bytes -> cut, why pinned). Cyrillic makes every other byte
    /// a non-boundary: a byte slice there panics the exit thread.
    #[test]
    fn crash_snapshot_is_capped_and_keeps_the_tail() {
        let cases: [(usize, bool, &str); 3] = [
            (1000, false, "a small log goes whole"),
            (SNAPSHOT_PART_MAX, false, "exactly at the cap is not cut"),
            (SNAPSHOT_PART_MAX * 3, true, "a long session keeps its end, where the crash is"),
        ];
        for (size, cut, why) in cases {
            let mut part = "ж".repeat((size - "TAIL-MARK".len()) / 2);
            part.push_str("TAIL-MARK");
            let body = snapshot_body(&vec![(LAUNCH_CAPTURE, part.clone())]);
            assert!(body.contains("TAIL-MARK"), "{why}: the tail must survive");
            assert!(body.len() <= SNAPSHOT_PART_MAX + 256, "{why}: {} bytes exceed the cap", body.len());
            assert_eq!(body.contains("показаны последние"), cut, "{why}: a cut must be announced");
        }
        let four: Evidence = ["a", "b", "c", "d"].iter().map(|_| (LAUNCH_CAPTURE, "x".repeat(SNAPSHOT_PART_MAX * 2))).collect();
        assert!(
            snapshot_body(&four).len() < SHARE_LOG_MAX_BYTES,
            "share log drops the head past SHARE_LOG_MAX_BYTES: the launcher capture would be lost"
        );
    }

    #[test]
    fn old_crash_snapshots_are_pruned_and_other_logs_kept() {
        let dir = crash_dir("prune");
        let logs = dir.join("logs");
        let base = std::time::SystemTime::now() - std::time::Duration::from_secs(1000);
        for i in 0..(CRASH_SNAPSHOTS_KEPT + 3) {
            let p = logs.join(snapshot_name(&format!("{}-1", i)));
            std::fs::write(&p, "x").unwrap();
            let f = std::fs::File::options().write(true).open(&p).unwrap();
            f.set_modified(base + std::time::Duration::from_secs(i as u64)).unwrap();
        }
        std::fs::write(dir.join(LAUNCH_CAPTURE), "live").unwrap();
        std::fs::write(logs.join("latest.log"), "live").unwrap();
        prune_crash_snapshots(&logs, CRASH_SNAPSHOTS_KEPT);
        for i in 0..(CRASH_SNAPSHOTS_KEPT + 3) {
            let kept = logs.join(snapshot_name(&format!("{}-1", i))).exists();
            assert_eq!(kept, i >= 3, "snapshot {i}: the newest {CRASH_SNAPSHOTS_KEPT} stay, older ones go");
        }
        assert!(dir.join(LAUNCH_CAPTURE).exists(), "pruning must never touch the live capture");
        assert!(logs.join("latest.log").exists(), "pruning must never touch the game's own log");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Crashed, moved More Culling to the version that fits, started again six seconds later and played
    /// for six minutes: the quit was shown as the same crash.
    #[test]
    fn the_report_of_the_crash_before_a_quick_restart_is_not_this_launchs() {
        for name in ["crash-reports/crash-1.txt", "hs_err_pid42.log", "logs/latest.log"] {
            let dir = crash_dir("quick-restart");
            std::fs::create_dir_all(dir.join("crash-reports")).unwrap();
            std::fs::write(dir.join(name), "java.lang.NoSuchMethodError: getWrapper()").unwrap();
            let earlier = Earlier::in_folder(&dir);
            assert_eq!(crash_text(&dir, &earlier).trim(), "", "{name}: the crash the player had just repaired");
            std::fs::write(dir.join(name), "java.lang.NoSuchMethodError: another()").unwrap();
            assert!(crash_text(&dir, &earlier).contains("another"), "{name}: written over by this launch, whatever the clock says");
            let _ = std::fs::remove_dir_all(&dir);
        }
        let dir = crash_dir("quick-restart-new");
        std::fs::create_dir_all(dir.join("crash-reports")).unwrap();
        let old = dir.join("crash-reports/crash-1.txt");
        std::fs::write(&old, "old").unwrap();
        let earlier = Earlier::in_folder(&dir);
        let new = dir.join("crash-reports/crash-2.txt");
        std::fs::write(&new, "new").unwrap();
        // The clock of the computer went back an hour while the game ran.
        let back = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        std::fs::File::options().write(true).open(&new).unwrap().set_modified(back).unwrap();
        assert_eq!(crash_text(&dir, &earlier).trim(), "new", "a report that was not there before is this launch's");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A crash report left by an earlier run is not evidence about this launch.
    /// Reading it is exactly how a stale CustomSkinLoader crash kept removing the
    /// mod from a build whose current crash had another cause.
    #[test]
    fn stale_evidence_is_not_read() {
        let dir = std::env::temp_dir().join("millida-crash-freshness-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("crash-reports")).unwrap();
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        let stale = dir.join("crash-reports/crash-old.txt");
        std::fs::write(
            &stale,
            "---- Minecraft Crash Report ----\nDescription: Initializing game\n\njava.lang.NullPointerException\n\tat customskinloader.CustomSkinLoader.init(X.java:1)",
        )
        .unwrap();
        std::fs::write(dir.join("logs/latest.log"), "[main/INFO]: Loading 3 mods").unwrap();

        // Файлы лежали в папке ещё до запуска.
        let text = crash_text(&dir, &Earlier::in_folder(&dir));
        assert!(
            text.trim().is_empty(),
            "логи и отчёты старше запуска обязаны игнорироваться, иначе прошлый вылет объявляется причиной нового; получили: {text:?}"
        );
        assert!(
            !skin_mod_implicated(&text),
            "мод скинов нельзя обвинять по чужому отчёту — именно так сборка теряла скины и продолжала падать"
        );

        let text_now = crash_text(&dir, &Earlier::default());
        assert!(
            skin_mod_implicated(&text_now),
            "свежий отчёт с кадром в моде обязан читаться, иначе мы перестанем чинить реальный конфликт"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (кадр падения → вендор, зачем случай закреплён)
    #[test]
    fn driver_frames_are_recognised_by_vendor() {
        let cases: &[(&str, Option<&str>, &str)] = &[
            (
                "C  [atio6axx.dll+0x196200]",
                Some("AMD"),
                "реальный отчёт игрока 09.08.2026: OpenGL-драйвер AMD, MC 1.21.11",
            ),
            ("C  [nvoglv64.dll+0x9a1b30]", Some("NVIDIA"), "тот же вылет на карте NVIDIA"),
            ("C  [igdumdim64.dll+0x1234]", Some("Intel"), "встроенная графика Intel"),
            ("C  [ig11icd64.dll+0x452fb0]", Some("Intel"), "Ice Lake: читалось как поломка Java"),
            ("C  [ig75icd64.dll+0x10]", Some("Intel"), "Haswell: читалось как поломка Java"),
            ("C  [igxelpicd64.dll+0x10]", Some("Intel"), "Tiger Lake"),
            ("C  [opengl32.dll+0x10]", Some(""), "слой API назван, вендор — нет"),
            ("V  [jvm.dll+0x5f0a2b]", None, "падение в самой JVM драйвером не является"),
            (
                "j  net.minecraft.client.Minecraft.run()V+12",
                None,
                "кадр в коде игры не должен отправлять игрока обновлять драйвер",
            ),
        ];
        for (frame, expected, why) in cases {
            assert_eq!(
                gpu_driver_vendor(frame),
                *expected,
                "gpu_driver_vendor({frame:?}) должен вернуть {expected:?}. Зачем случай закреплён: {why}",
            );
        }
    }

    #[test]
    fn native_driver_crash_gets_its_own_reason() {
        let dir = std::env::temp_dir().join("millida-crash-hserr-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        // Дословно из отчёта игрока (09.08.2026, сборка «vvvv», MC 1.21.11).
        std::fs::write(
            dir.join("hs_err_pid16520.log"),
            "#\n# A fatal error has been detected by the Java Runtime Environment:\n#\n\
             #  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ff93c726200, pid=16520, tid=17728\n#\n\
             # JRE version: OpenJDK Runtime Environment Temurin-25.0.4+7\n# Problematic frame:\n\
             # C  [atio6axx.dll+0x196200]\n#\n",
        )
        .unwrap();

        let (reason, _) = analyze_crash(&dir, &Earlier::default());
        assert!(
            reason.contains("драйвер") && reason.contains("AMD"),
            "вылет в atio6axx.dll обязан читаться как драйвер AMD, иначе игрок опять услышит «виноват мод скинов»; получили: {reason}"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_driver_crash_under_our_mod_frames_is_not_sent_to_the_driver() {
        let hs_err = |frames: &str| {
            format!(
                "#\n# A fatal error has been detected by the Java Runtime Environment:\n#\n\
                 #  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ff9a1b2c3d4, pid=4242, tid=777\n#\n\
                 # Problematic frame:\n# C  [amdvlk64.dll+0x5c3d4]\n#\n\n\
                 Native frames: (J=compiled Java code, j=interpreted, Vv=VM code, C=native code)\n\
                 C  [amdvlk64.dll+0x5c3d4]\n{frames}\n\n\
                 siginfo: EXCEPTION_ACCESS_VIOLATION (0xc0000005), reading address 0x0000000000000000\n"
            )
        };
        let warn = "[Render thread/WARN] [net.millida.mod.net.SkinFetch/]: Could not fetch skin\n";
        let cases: [(String, &str, &str); 3] = [
            (
                hs_err("J 18342 c2 net.millida.mod.menu.MenuWorld.render(Lcom/mojang/blaze3d/vertex/PoseStack;F)V (412 bytes)\nj  net.millida.mod.menu.MenuBackdrop.draw()V+31"),
                "jvm_fatal",
                "вылет шёл из кода нашего мода: совет обновить драйвер AMD отправлял игрока чинить не то",
            ),
            (
                hs_err("j  net.minecraft.client.renderer.GameRenderer.render(FJZ)V+120"),
                "amd_driver",
                "без наших кадров вылет в драйвере по-прежнему читается как драйвер",
            ),
            (
                format!("{warn}{}", hs_err("j  net.minecraft.client.renderer.GameRenderer.render(FJZ)V+120")),
                "amd_driver",
                "наш мод в обычном логе — свидетель, а не участник вылета",
            ),
        ];
        for (text, kind, why) in cases {
            let v = crash_verdict(&text);
            assert_eq!(v.kind, kind, "{why}; причина: {}", v.reason);
        }
    }

    #[test]
    fn jvm_history_in_hs_err_is_not_crash_evidence() {
        let process_section = "---------------  P R O C E S S  ---------------\n\
             Internal exceptions (10 events):\n\
             Event: 3.412 Thread 0x000001d2 Exception <a 'java/lang/NoSuchMethodError'{0x00000007}: 'java.lang.Object java.lang.invoke.DirectMethodHandle$Holder.invokeStatic(java.lang.Object, java.lang.Object)'> (0x00000007) thrown [s\\src\\hotspot\\share\\interpreter\\linkResolver.cpp, line 773]\n\
             Event: 3.518 Thread 0x000001d2 Exception <a 'java/lang/ClassNotFoundException'{0x00000008}: net/millida/mod/compat/Probe> (0x00000008) thrown [s\\src\\hotspot\\share\\classfile\\systemDictionary.cpp, line 312]\n\
             Dynamic libraries:\n0x00007ff6 C:\\Windows\\SYSTEM32\\glfw.dll\n";
        let cases: &[(&str, &str, &str)] = &[
            (
                "C  [atio6axx.dll+0x196200]",
                "AMD",
                "вылет в драйвере AMD на свежей сборке NeoForge 1.21.1 (Supra_hab, 19.09.2026) читался как «мод собран под другую версию» из-за NoSuchMethodError в истории JVM",
            ),
            (
                "V  [jvm.dll+0x5f0a2b]",
                "Java аварийно",
                "падение в самой JVM без драйвера — отчёт hs_err нужен поддержке, а не поиск мода",
            ),
        ];
        for (frame, expected, why) in cases {
            let dir = std::env::temp_dir().join(format!("millida-hserr-history-{}", frame.len()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("logs")).unwrap();
            std::fs::write(
                dir.join("logs/latest.log"),
                "[main/INFO]: ModLauncher running\n[main/WARN]: Skipping optional integration: java.lang.NoClassDefFoundError: dev/emi/emi/api/EmiPlugin",
            )
            .unwrap();
            std::fs::write(
                dir.join("hs_err_pid4242.log"),
                format!(
                    "#\n# A fatal error has been detected by the Java Runtime Environment:\n#\n\
                     #  EXCEPTION_ACCESS_VIOLATION (0xc0000005)\n#\n# Problematic frame:\n# {frame}\n#\n{process_section}"
                ),
            )
            .unwrap();

            let (reason, _) = analyze_crash(&dir, &Earlier::default());
            let text = crash_text(&dir, &Earlier::default());
            let _ = std::fs::remove_dir_all(&dir);

            assert!(
                reason.contains(expected),
                "кадр {frame:?}: вердикт обязан содержать {expected:?}, получили {reason:?}. Зачем случай закреплён: {why}"
            );
            assert!(
                own_mod_evidence(&text).is_none(),
                "кадр {frame:?}: промах поиска класса мода в истории JVM не повод отправлять косметику в карантин. Зачем случай закреплён: {why}"
            );
        }
    }

    /// Тот же отчёт не должен по пути превратиться в обвинение мода скинов:
    /// именно так игрок и потерял скины, ни разу не узнав про драйвер.
    #[test]
    fn a_driver_crash_never_costs_the_player_their_skins() {
        let log = "[main/INFO]: Loading 4 mods:\n\
                   |     4 | CustomSkinLoader | customskinloader | 15.0.1 | Quilt | mods\\CustomSkinLoader.jar |\n\
                   [Render thread/INFO]: Backend library: LWJGL version 3.4.1+2\n\
                   # Problematic frame:\n# C  [atio6axx.dll+0x196200]";
        assert!(
            !skin_mod_implicated(log),
            "мод назван только в таблице загрузки — трогать его нельзя, вылет в драйвере видеокарты"
        );
    }

    #[test]
    fn rejected_auth_server_certificate_gets_its_own_reason() {
        let cases: &[(&str, bool, &str)] = &[
            (
                "[authlib-injector] [INFO] Authentication server: https://api.millida.net/v2/yggdrasil\n\
                 [authlib-injector] [ERROR] Failed to fetch metadata: javax.net.ssl.SSLHandshakeException: sun.security.validator.ValidatorException: PKIX path building failed: sun.security.provider.certpath.SunCertPathBuilderException: unable to find valid certification path to requested target",
                true,
                "дословно из заявки игрока (1.16.5 Fabric на Java 8): агент закрывает JVM через секунды, а окно вылета отвечало «Загляни в лог»",
            ),
            (
                "[authlib-injector] [ERROR] Failed to fetch metadata: javax.net.ssl.SSLHandshakeException: (certificate_unknown) PKIX path building failed",
                true,
                "так тот же отказ пишет Java 11 и новее",
            ),
            (
                "[authlib-injector] [ERROR] Failed to fetch metadata: java.net.UnknownHostException: api.millida.net",
                false,
                "нет связи с сервером — это не сертификат, и совет выключить проверку HTTPS увёл бы игрока не туда",
            ),
            (
                "[main/WARN]: Update check failed: javax.net.ssl.SSLHandshakeException: PKIX path building failed",
                false,
                "мод не проверил своё обновление — игре это не мешает, причину вылета надо искать дальше",
            ),
        ];
        for (i, (log, expected, why)) in cases.iter().enumerate() {
            let dir = std::env::temp_dir().join(format!("millida-crash-auth-cert-{i}"));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("logs")).unwrap();
            std::fs::write(dir.join("logs/launcher-latest.log"), log).unwrap();

            let (reason, _) = analyze_crash(&dir, &Earlier::default());
            let _ = std::fs::remove_dir_all(&dir);

            assert_eq!(
                reason.contains("сертификату сервера входа"),
                *expected,
                "лог {log:?}: получили {reason:?}. Зачем случай закреплён: {why}"
            );
            if *expected {
                let diag = diagnose("Test", &reason, "", log);
                assert!(
                    diag.actions.iter().any(|a| a.kind == "install-java"),
                    "кнопка «Поставить Java» — починка в один клик для устаревшей Java 8: она скачивает свежую и закрепляет её за сборкой, поэтому вердикт обязан её показывать"
                );
            }
        }
    }

    #[test]
    fn system_memory_exhaustion_is_not_a_heap_verdict() {
        const HEAP: &str = "Не хватило оперативной памяти. Добавь ОЗУ в настройках сборки.";
        let cases: &[(&str, &str, &str)] = &[
            (
                "[Server thread/WARN] [mixin/]: Method overwrite conflict for removeIf\n\
                 java.lang.OutOfMemoryError\n#\n\
                 # There is insufficient memory for the Java Runtime Environment to continue.\n\
                 # Native memory allocation (malloc) failed to allocate 1107856 bytes. Error detail: Chunk::new",
                SYSTEM_MEMORY_REASON,
                "заявка hnophen 23.09 (Biohazard, 16 ГБ): ставил 12, 10, 8, 4 ГБ — окно каждый раз советовало добавить ОЗУ, а кончилась память Windows",
            ),
            (
                "Error occurred during initialization of VM\nCould not reserve enough space for 12582912KB object heap",
                SYSTEM_MEMORY_REASON,
                "JVM не смогла даже зарезервировать кучу — совет прибавить ОЗУ повторяет ту же ошибку",
            ),
            (
                "# Native memory allocation (mmap) failed to map 268435456 bytes. Error detail: G1 virtual space\n\
                 # The paging file is too small for this operation to complete",
                SYSTEM_MEMORY_REASON,
                "так пишет Windows с выключенным файлом подкачки",
            ),
            (
                "[Server thread/ERROR]: Encountered an unexpected exception\njava.lang.OutOfMemoryError: Java heap space",
                HEAP,
                "настоящая нехватка кучи — тут прибавка ОЗУ и есть лечение",
            ),
        ];
        for (i, (log, expected, why)) in cases.iter().enumerate() {
            let dir = std::env::temp_dir().join(format!("millida-crash-system-memory-{i}"));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("logs")).unwrap();
            std::fs::write(dir.join("logs/launcher-latest.log"), log).unwrap();

            let (reason, _) = analyze_crash(&dir, &Earlier::default());
            let _ = std::fs::remove_dir_all(&dir);

            assert_eq!(&reason, expected, "лог {log:?}. Зачем случай закреплён: {why}");
            let offers_more_ram = diagnose("Test", &reason, "", log).actions.iter().any(|a| a.kind == "set-ram");
            assert_eq!(
                offers_more_ram,
                *expected == HEAP,
                "кнопка «Выделить N ГБ» уместна только при нехватке кучи; при нехватке памяти Windows она ускоряет следующий вылет. Зачем случай закреплён: {why}"
            );
        }
    }

    #[test]
    fn a_full_disk_is_named_only_when_it_ended_the_game() {
        let report = |said: &str| format!("---- Minecraft Crash Report ----\nDescription: Exception in server tick loop\n\njava.io.IOException: {said}\n\tat java.base/sun.nio.ch.FileDispatcherImpl.write0(Native Method)\n");
        for said in ["Недостаточно места на диске", "There is not enough space on the disk", "No space left on device"] {
            assert_eq!(crash_verdict(&report(said)).kind, "disk_full", "{said}");
        }
        let survived = "[Worker-1/WARN]: cache not written: java.io.IOException: No space left on device\n[Render thread/INFO]: Setting user\n---- Minecraft Crash Report ----\nDescription: Ticking entity\n\njava.lang.NullPointerException: Ticking entity\n\tat com.example.Mob.tick(Mob.java:1)\n";
        assert_ne!(crash_verdict(survived).kind, "disk_full", "the game went on after it");
    }

    #[test]
    fn a_method_only_a_newer_forge_has_asks_for_that_forge() {
        let log = |forge: &str, method: &str, jar: &str| {
            format!(
                "ModLauncher running: args [--version, 1.20.1-forge-{forge}, --launchTarget, forgeclient, --fml.forgeVersion, {forge}, --fml.mcVersion, 1.20.1]\n\
                 ---- Minecraft Crash Report ----\nDescription: Initializing game\n\n\
                 java.lang.NoSuchMethodError: 'net.minecraft.resources.ResourceLocation net.minecraft.resources.ResourceLocation.{method}(java.lang.String)'\n\
                 \tat com.example.mod.Ids.<clinit>(Ids.java:12) ~[{jar}%23213!/:?] {{re:classloading}}\n\
                 \tat net.minecraftforge.fml.javafmlmod.FMLModContainer.constructMod(FMLModContainer.java:70) ~[javafmllanguage-1.20.1-47.2.0.jar%23200!/:?] {{}}\n"
            )
        };
        let v = crash_verdict(&log("47.2.0", "parse", "moonlight-1.20-2.16.jar"));
        assert_eq!(v.kind, "old_loader", "{}", v.reason);
        assert!(v.reason.contains("moonlight-1.20-2.16.jar"), "{}", v.reason);
        for (forge, method, jar, why) in [
            ("47.3.30", "parse", "moonlight-1.20-2.16.jar", "this Forge has them all: the fault is elsewhere"),
            ("47.4.10", "fromNamespaceAndPath", "moonlight-1.20-2.16.jar", "numbers, not letters"),
            ("47.2.0", "getPath", "moonlight-1.20-2.16.jar", "an ordinary mismatch"),
            ("47.2.0", "parse", "client-1.20.1-20230612.114412-srg.jar", "no mod in the stack: nobody to name"),
        ] {
            assert_ne!(crash_verdict(&log(forge, method, jar)).kind, "old_loader", "{why}");
        }
    }

    #[test]
    fn a_requirement_on_the_loader_asks_for_a_newer_loader() {
        let cases: &[(&str, &str, &str)] = &[
            (
                "net.minecraftforge.fml.common.MissingModsException: Mod ic2 (IndustrialCraft 2) requires [forge@[14.23.5.2847,)]",
                "old_loader",
                "Forge 1.12 требует от мода Forge новее: это не «мод под другую версию игры», а старый загрузчик сборки",
            ),
            (
                "\t - Mod 'Sodium' (sodium) 0.6.0 requires version 0.16.0 or later of fabricloader, but only the wrong version is present: 0.15.11!",
                "old_loader",
                "Fabric: требование к fabricloader чинится обновлением загрузчика, а не заменой мода",
            ),
            (
                "\t - Mod 'Sodium' (sodium) 0.5.8 requires version 1.20.1 of minecraft, but only the wrong version is present: 1.21.1!",
                "wrong_mc",
                "требование к самой игре по-прежнему «мод под другую версию игры»",
            ),
        ];
        for (log, kind, why) in cases {
            let v = crash_verdict(log);
            assert_eq!(v.kind, *kind, "лог {log:?}: вердикт {:?}. Зачем случай закреплён: {why}", v.reason);
        }
    }

    #[test]
    fn missing_dependency_verdict_needs_the_loader_refusal() {
        const VERDICT: &str = "Не хватает зависимости одного из модов.";
        let cases: &[(&str, bool, &str)] = &[
            (
                "[main/WARN] [net.minecraftforge.fml.loading.moddiscovery.ModFileParser/LOADING]: Mod file C:\\Users\\Nest\\AppData\\Roaming\\net.millida.launcher\\minecraft\\libraries\\net\\minecraftforge\\fmlcore\\1.20.1-47.4.10\\fmlcore-1.20.1-47.4.10.jar is missing mods.toml file\n\
                 [main/INFO] [cpw.mods.modlauncher.LaunchServiceHandler/MODLAUNCHER]: Launching target 'forgeclient' with arguments\n\
                 [Render thread/INFO] [minecraft/Minecraft]: Backend library: LWJGL version 3.3.1",
                false,
                "заявка 21.09 (Immortal): Forge пишет «is missing mods.toml file» на каждом здоровом запуске — 1104 вылета Forge за два дня получили ложный вердикт",
            ),
            (
                "[main/INFO]: Loading 258 mods, requires Java 17\n[Render thread/INFO]: Mod 'create' registered 412 blocks",
                false,
                "слова requires и mod в обычных строках загрузки — это не отказ загрузчика",
            ),
            (
                "[main/ERROR] [net.minecraftforge.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:",
                true,
                "отказ Forge/NeoForge 1.13+, у которого хвост лога срезал строки с именами модов: заголовка достаточно для вердикта",
            ),
        ];
        for (i, (log, expected, why)) in cases.iter().enumerate() {
            let dir = std::env::temp_dir().join(format!("millida-crash-missing-dep-{i}"));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("logs")).unwrap();
            std::fs::write(dir.join("logs/launcher-latest.log"), log).unwrap();

            let (reason, _) = analyze_crash(&dir, &Earlier::default());
            let _ = std::fs::remove_dir_all(&dir);

            assert_eq!(
                reason == VERDICT,
                *expected,
                "лог {log:?}: получили {reason:?}. Зачем случай закреплён: {why}"
            );
        }
    }

    #[test]
    fn a_mod_conflict_verdict_needs_the_loader_refusal() {
        let oneblock = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/oneblock-rfb-sdl3-native-crash.txt"));
        let cases: &[(&str, bool, &str)] = &[
            (
                oneblock,
                false,
                "OneBlock 28.09: нативный вылет в SDL3.dll назывался «Конфликт модов» из-за INFO-строки Angelica «other incompatible mods (if present)» — так помечен каждый вылет OneBlock в телеметрии",
            ),
            (
                "[main/ERROR]: Incompatible mods found!\n\t - Mod 'a' (a) 1.0 is incompatible with mod 'b' (b)",
                true,
                "отказ Fabric Loader из-за несовместимых модов",
            ),
            (
                "net.fabricmc.loader.impl.FormattedException: Mod resolution encountered an incompatible mod set!",
                true,
                "отказ Fabric Loader старых версий",
            ),
            (
                "[main/ERROR]: Found a duplicate mod: jei",
                true,
                "дубль мода в папке mods",
            ),
        ];
        for (log, expected, why) in cases {
            let verdict = crash_verdict(log);
            assert_eq!(
                verdict.kind == "conflict",
                *expected,
                "получили вердикт {:?} ({}). Зачем случай закреплён: {why}",
                verdict.reason,
                verdict.kind,
            );
        }
    }

    /// log -> the jar the crash window names. A mod for a newer game used to end
    /// as «Загляни в лог»: Forge reports it as a missing language provider, not
    /// as a game version, and the window had no file to name.
    #[test]
    fn a_mod_for_a_newer_game_is_named() {
        let cases: &[(&str, Option<&str>, &str)] = &[
            (
                "[main/ERROR] [ne.mi.fm.lo.LanguageLoadingProvider/LOADING]: Missing language javafml version [66,) wanted by xaerominimap-forge-26.3-26.6.0.jar, found 47\n[Render thread/FATAL] [ne.mi.fm.ModLoader/CORE]: Error during pre-loading phase",
                Some("xaerominimap-forge-26.3-26.6.0.jar"),
                "Xaero's Minimap для 26.3 в сборке Forge 1.20.1 — отчёт тестировщика 14.10",
            ),
            (
                "net.minecraftforge.fml.ModLoadingException: Mod File mods/xaerolib-forge-26.3-1.7.17.jar needs language provider javafml:66 or above to load",
                Some("xaerolib-forge-26.3-1.7.17.jar"),
                "та же поломка второй строкой лога, путь до файла отрезается",
            ),
            ("[main/INFO]: Found language provider javafml, version 47", None, "обычная строка загрузки — не поломка"),
        ];
        for (log, file, why) in cases {
            let verdict = crash_verdict(log);
            match file {
                Some(file) => {
                    assert_eq!(verdict.kind, "wrong_mc", "вердикт {:?}. Зачем случай закреплён: {why}", verdict.reason);
                    assert!(verdict.reason.contains(file), "окно должно назвать {file}, а пишет {:?}. Зачем: {why}", verdict.reason);
                }
                None => assert_ne!(verdict.kind, "wrong_mc", "вердикт {:?}. Зачем случай закреплён: {why}", verdict.reason),
            }
        }
    }
}
