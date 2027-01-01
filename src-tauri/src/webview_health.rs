// Watches WebView2 on Windows: if it died from lack of memory, reloads the page (at most 3 times) and remembers the reason.
// The reason goes to telemetry only if statistics are on. No disk, no network.
//! Survival of the webview's render process.
//!
//! When Windows runs out of memory — a modded game holding a large heap next to
//! the launcher is the usual way there — WebView2 kills the render process and
//! paints its own error page ("Код ошибки: Out of Memory") over the whole
//! window. Nothing in the app is running at that point: the launcher looks
//! frozen and dead until it is restarted by hand.
//!
//! Two things happen here. The failure is caught and the page reloaded, so the
//! launcher comes back on its own, and the reason is kept for the fresh page to
//! report — without it there is no way to tell a memory leak in the UI from a
//! machine that simply ran dry.
//!
//! WebKitGTK leaves a dead web process to the application as well, and the window
//! stays black. On macOS WKWebView reloads the page itself.

#[cfg(any(target_os = "windows", target_os = "linux"))]
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WebviewFailure {
    pub kind: String,
    pub reason: String,
    /// Memory the machine had left when the process died, in MB.
    pub free_mb: u64,
    pub total_mb: u64,
    pub reloaded: bool,
}

static LAST: Mutex<Option<WebviewFailure>> = Mutex::new(None);
#[cfg(any(target_os = "windows", target_os = "linux"))]
static RELOADS: AtomicU32 = AtomicU32::new(0);

/// A page that dies again the moment it loads would otherwise reload forever and
/// keep the machine under the very pressure that killed it. After this many
/// tries the error page stays up and the player restarts the launcher.
#[cfg(any(target_os = "windows", target_os = "linux", test))]
const MAX_RELOADS: u32 = 3;

#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn should_reload(already: u32) -> bool {
    already < MAX_RELOADS
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn record(failure: WebviewFailure) {
    *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(failure);
}

/// Reported once: the page that reads it is the one that survived the crash.
#[tauri::command]
pub fn take_webview_failure() -> Option<WebviewFailure> {
    LAST.lock().unwrap_or_else(|e| e.into_inner()).take()
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn free_and_total_mb() -> (u64, u64) {
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    (sys.available_memory() / 1024 / 1024, sys.total_memory() / 1024 / 1024)
}

static UNOPENED: Mutex<Option<String>> = Mutex::new(None);

pub fn unopened() -> Option<String> {
    UNOPENED.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[cfg(any(target_os = "windows", test))]
const NO_RUNTIME: &str = "webview runtime";

/// The switches wry passes on its own: the variable below replaces them, so a retry repeats them.
#[cfg(any(target_os = "windows", test))]
const WRY_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";
#[cfg(any(target_os = "windows", test))]
const NO_GPU: &str = "--disable-gpu";
#[cfg(any(target_os = "windows", test))]
const FOLDER_PREFIX: &str = "webview-";

#[cfg(any(target_os = "windows", test))]
#[derive(Debug, PartialEq, Eq)]
struct OpenTry {
    number: u32,
    folder: String,
    no_gpu: bool,
}

/// The ladder both a window that was not created and a page that never started climb: first a profile nobody used
/// (a damaged WebView2 profile survives any reinstall, it lives beside the data), then a fresh one without the GPU.
/// Every step gets a new folder, so a profile kept from an earlier rescue is never the one tried again.
#[cfg(any(target_os = "windows", test))]
fn next_open_try(done: u32, reason: &str, stamp: u64, back: Option<String>) -> Option<OpenTry> {
    if reason.contains(NO_RUNTIME) {
        return None;
    }
    match done {
        // The video card was only being tried again: back to the profile that works without it, with everything in it.
        0 if back.is_some() => back.map(|folder| OpenTry { number: 1, folder, no_gpu: true }),
        0 => Some(OpenTry { number: 1, folder: format!("{FOLDER_PREFIX}fresh-{stamp}"), no_gpu: false }),
        1 => Some(OpenTry { number: 2, folder: format!("{FOLDER_PREFIX}nogpu-{stamp}"), no_gpu: true }),
        _ => None,
    }
}

#[cfg(any(target_os = "windows", test))]
fn browser_args(no_gpu: bool) -> String {
    if no_gpu {
        format!("{NO_GPU} {WRY_ARGS}")
    } else {
        WRY_ARGS.to_string()
    }
}

/// The profile and GPU switch a rescue found working. Kept for the following starts: without it every start would
/// spend a minute on the broken profile first. The GPU switch does not stay for good: a new build tries the GPU again,
/// and so does the same build once the pause is over or the player asks for it in the settings.
#[cfg(any(target_os = "windows", test))]
#[derive(serde::Serialize, serde::Deserialize, Debug, Default, Clone, PartialEq, Eq)]
struct SavedMode {
    version: String,
    folder: String,
    no_gpu: bool,
    /// When the window last failed to open with the GPU, Unix seconds. 0: try it at the next start.
    #[serde(default)]
    failed_at: u64,
    /// Failures in a row. A window that does not open costs the player a minute, so every next pause is longer.
    #[serde(default)]
    failures: u32,
    /// The version that tried the GPU last. `version` cannot tell it: it says whether the profile was settled.
    #[serde(default)]
    tried: String,
}

#[cfg(any(target_os = "windows", test))]
const GPU_PAUSE_S: u64 = 3 * 24 * 3600;
/// 3, 6, 12 and then 24 days.
#[cfg(any(target_os = "windows", test))]
const GPU_PAUSE_DOUBLINGS: u32 = 3;

#[cfg(any(target_os = "windows", test))]
fn gpu_due(saved: &SavedMode, now: u64) -> bool {
    let pause = GPU_PAUSE_S << saved.failures.saturating_sub(1).min(GPU_PAUSE_DOUBLINGS);
    // A clock that was ahead when the failure was written down must not keep the GPU off for years.
    now < saved.failed_at || now - saved.failed_at >= pause
}

/// What a start applies from the saved mode: the folder always, the GPU switch until it is time to try the GPU again.
#[cfg(any(target_os = "windows", test))]
fn mode_for_start(saved: &SavedMode, version: &str, now: u64) -> (String, bool) {
    let known = saved.version == version || saved.tried == version;
    (saved.folder.clone(), saved.no_gpu && known && !gpu_due(saved, now))
}

/// Written before the window opens with the GPU: a player who closes the blank window instead of waiting for the
/// rescue must not meet it again at the next start. A window that opens wipes it.
#[cfg(any(target_os = "windows", test))]
fn before_try(saved: &SavedMode, version: &str, now: u64) -> SavedMode {
    SavedMode { failed_at: now, failures: saved.failures.saturating_add(1), tried: version.to_string(), ..saved.clone() }
}

/// What to keep once the page came up. `None`: nothing to change.
#[cfg(any(target_os = "windows", test))]
fn mode_after_start(saved: Option<&SavedMode>, rescued: Option<(&str, bool)>, running_no_gpu: bool, version: &str, now: u64) -> Option<SavedMode> {
    if let Some((folder, no_gpu)) = rescued {
        let kept = SavedMode { version: version.to_string(), folder: folder.to_string(), ..Default::default() };
        if !no_gpu {
            return Some(kept);
        }
        // A try that brought us here is counted already (`before_try`).
        let failures = saved.filter(|s| s.no_gpu).map_or(1, |s| s.failures.max(1));
        return Some(SavedMode { no_gpu, failed_at: now, failures, tried: version.to_string(), ..kept });
    }
    let saved = saved?;
    // The window opened with the GPU on: the emergency switch is not needed any more.
    if saved.no_gpu && !running_no_gpu {
        // The version stays: it says whether the profile was settled (window_carry.rs).
        return Some(SavedMode { version: saved.version.clone(), folder: saved.folder.clone(), ..Default::default() });
    }
    None
}

#[cfg(target_os = "windows")]
const OPEN_TRY_VAR: &str = "MILLIDA_WEBVIEW_TRY";
#[cfg(target_os = "windows")]
const FOLDER_VAR: &str = "WEBVIEW2_USER_DATA_FOLDER";
#[cfg(target_os = "windows")]
const ARGS_VAR: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";

/// Tauri's app_local_data_dir, known before the app exists.
#[cfg(target_os = "windows")]
fn local_dir() -> Option<std::path::PathBuf> {
    dirs::data_local_dir().map(|d| d.join("net.millida.launcher"))
}

#[cfg(target_os = "windows")]
fn mode_file() -> std::path::PathBuf {
    crate::engine::data_dir().join("webview-mode.json")
}

#[cfg(target_os = "windows")]
fn saved_mode() -> Option<SavedMode> {
    let text = std::fs::read_to_string(mode_file()).ok()?;
    serde_json::from_str::<SavedMode>(&text).ok().filter(|m| m.folder.starts_with(FOLDER_PREFIX) && !m.folder.contains(['/', '\\']))
}

#[cfg(target_os = "windows")]
fn tries_done() -> u32 {
    std::env::var(OPEN_TRY_VAR).ok().and_then(|n| n.parse::<u32>().ok()).unwrap_or(0)
}

#[cfg(target_os = "windows")]
fn running_no_gpu() -> bool {
    std::env::var(ARGS_VAR).is_ok_and(|a| a.split_whitespace().any(|x| x == NO_GPU))
}

#[cfg(target_os = "windows")]
fn running_folder() -> Option<String> {
    let path = std::path::PathBuf::from(std::env::var_os(FOLDER_VAR)?);
    path.file_name().map(|n| n.to_string_lossy().to_string())
}

/// Before the builder: a profile (and, on that version, the GPU switch) a past rescue found working. Not inside a
/// retry, which brings its own, and not when someone set the variables by hand.
#[cfg(target_os = "windows")]
pub fn apply_saved_mode() {
    if std::env::var_os(OPEN_TRY_VAR).is_some() || std::env::var_os(FOLDER_VAR).is_some() {
        return;
    }
    let (Some(saved), Some(local)) = (saved_mode(), local_dir()) else { return };
    let (folder, no_gpu) = mode_for_start(&saved, env!("MILLIDA_VERSION"), unix_now());
    if saved.no_gpu && !no_gpu {
        *held(&GPU_TRY) = Some(before_try(&saved, env!("MILLIDA_VERSION"), unix_now()));
    }
    // Looked at before the window opens its storage and makes the dates useless.
    if crate::window_carry::from_before(&saved.version) {
        let (usual, rescue) = (crate::window_carry::last_opened(&local), crate::window_carry::last_opened(&local.join(&folder)));
        *held(&UNSETTLED) = Some(Unsettled { saved, usual, rescue });
    }
    std::env::set_var(FOLDER_VAR, local.join(folder));
    if no_gpu {
        std::env::set_var(ARGS_VAR, browser_args(true));
    }
    MODE_APPLIED.store(true, std::sync::atomic::Ordering::SeqCst);
}

/// The WebView2 variables of this process were set by the launcher (a saved mode or a rescue step), not by hand.
#[cfg(target_os = "windows")]
static MODE_APPLIED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(not(target_os = "windows"))]
pub fn apply_saved_mode() {}

/// The profile folder and browser switches of this process when they are not the usual ones. The window is closed in
/// the tray and built again on the way back: it has to come up on the same profile, or it is a launcher with other data.
#[cfg(target_os = "windows")]
static KEPT: Mutex<Option<(std::path::PathBuf, Option<String>)>> = Mutex::new(None);

#[cfg(target_os = "windows")]
pub fn kept_profile() -> Option<(std::path::PathBuf, Option<String>)> {
    held(&KEPT).clone()
}

#[cfg(target_os = "windows")]
fn held<T>(slot: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    slot.lock().unwrap_or_else(|e| e.into_inner())
}

/// A rescue profile of an older version, whose windows from the tray came up on the usual one (window_carry.rs).
#[cfg(target_os = "windows")]
struct Unsettled {
    saved: SavedMode,
    usual: Option<std::time::SystemTime>,
    rescue: Option<std::time::SystemTime>,
}

#[cfg(target_os = "windows")]
static UNSETTLED: Mutex<Option<Unsettled>> = Mutex::new(None);
/// The folder this page is asked to give its values from.
#[cfg(target_os = "windows")]
static LEAVING: Mutex<Option<String>> = Mutex::new(None);
#[cfg(target_os = "windows")]
static CARRYING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(target_os = "windows")]
fn tell(app: &tauri::AppHandle, state: &str) {
    crate::background::send_perf(app, vec![serde_json::json!({ "data": { "what": "webview_profile", "state": state } })]);
}

/// The page is up: settles which profile a PC with two of them goes on with. Without an answer nothing changes and the
/// next start asks again. `window-profile` in `launcherOff` leaves everything as it was.
#[cfg(target_os = "windows")]
pub fn settle_profile(app: &tauri::AppHandle) {
    use std::sync::atomic::Ordering;
    use tauri::Manager;
    if CARRYING.swap(false, Ordering::SeqCst) {
        crate::window_carry::finish();
    }
    if RESCUED.swap(false, Ordering::SeqCst) {
        tell(app, "rescued");
    }
    match GPU_TRIED.swap(0, Ordering::SeqCst) {
        1 => tell(app, "gpu_back"),
        2 => tell(app, "gpu_failed_again"),
        _ => {}
    }
    let Some(old) = held(&UNSETTLED).take() else { return };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if crate::engine::window_profile_off().await {
            return;
        }
        if crate::window_carry::usual_in_use(old.usual, old.rescue) {
            *held(&LEAVING) = Some(old.saved.folder);
            if let Some(Err(e)) = app.get_webview_window("main").map(|w| w.eval(crate::window_carry::give_script())) {
                eprintln!("[webview] the page was not asked for its values: {e}");
            }
            return;
        }
        let Some(local) = local_dir() else { return };
        let settled = SavedMode { version: env!("MILLIDA_VERSION").to_string(), folder: old.saved.folder, ..Default::default() };
        if let Err(e) = crate::engine::write_json_atomic(&mode_file(), &settled) {
            eprintln!("[webview] the profile was not settled: {e}");
            return;
        }
        *held(&KEPT) = Some((local.join(&settled.folder), None));
        tell(&app, "kept");
    });
}

#[cfg(not(target_os = "windows"))]
pub fn settle_profile(_app: &tauri::AppHandle) {}

/// The page gave its values. They are on disk before the saved mode goes, so the next window is the usual one.
#[cfg(target_os = "windows")]
pub fn leave_profile(app: &tauri::AppHandle, data: std::collections::BTreeMap<String, String>) -> Result<(), String> {
    let folder = held(&LEAVING).clone().ok_or("nobody asked this window for its values")?;
    crate::window_carry::put(&folder, data)?;
    match std::fs::remove_file(mode_file()) {
        Ok(()) => tell(app, "returned"),
        // The same page again, on its way out.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(format!("the saved mode was not removed: {e}")),
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn leave_profile(_app: &tauri::AppHandle, _data: std::collections::BTreeMap<String, String>) -> Result<(), String> {
    Err("Windows only".into())
}

/// For the next window of the usual profile: the script that brings the values in, once.
#[cfg(target_os = "windows")]
pub fn carried_values() -> Option<String> {
    // The page that was left is gone: a late answer of it must not replace what the new window is about to read.
    *held(&LEAVING) = None;
    let script = crate::window_carry::take_script()?;
    CARRYING.store(true, std::sync::atomic::Ordering::SeqCst);
    Some(script)
}

#[cfg(target_os = "windows")]
static RESCUED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// A window that ran without the GPU was tried with it: 1 it opened, 2 it did not and is back without it.
#[cfg(target_os = "windows")]
static GPU_TRIED: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

/// What to write down once a window is really being opened with the GPU: a second start that only wakes the running copy
/// up, or a start into the tray, tries nothing.
#[cfg(target_os = "windows")]
static GPU_TRY: Mutex<Option<SavedMode>> = Mutex::new(None);

#[cfg(target_os = "windows")]
fn note_gpu_try() {
    let Some(mode) = held(&GPU_TRY).take() else { return };
    if let Err(e) = crate::engine::write_json_atomic(&mode_file(), &mode) {
        eprintln!("[webview] the try was not written down: {e}");
    }
}

#[cfg(target_os = "windows")]
fn unix_now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The player asks for the video card back: the next start tries it, and a window that does not open returns to the
/// mode it runs in now.
#[cfg(target_os = "windows")]
pub fn ask_for_gpu() -> Result<(), String> {
    let saved = saved_mode().filter(|m| m.no_gpu).ok_or("the video card is on already")?;
    crate::engine::write_json_atomic(&mode_file(), &SavedMode { failed_at: 0, ..saved })
}

#[cfg(not(target_os = "windows"))]
pub fn ask_for_gpu() -> Result<(), String> {
    Err("Windows only".into())
}

/// The profile to go back to when the window failed only because the GPU was tried again.
#[cfg(target_os = "windows")]
fn mode_to_go_back_to() -> Option<String> {
    let saved = saved_mode().filter(|m| m.no_gpu && !running_no_gpu())?;
    (running_folder().as_deref() == Some(saved.folder.as_str())).then_some(saved.folder)
}

/// A copy started by another one that has just ended: its WebView2 may still be closing, and one profile cannot be open
/// with two different sets of switches (0x8007139F). The browser holds `lockfile` in the profile while it lives.
#[cfg(target_os = "windows")]
pub fn wait_for_profile() {
    const SHARING_VIOLATION: i32 = 32;
    let Some(folder) = std::env::var_os(FOLDER_VAR).map(std::path::PathBuf::from) else { return };
    let lock = folder.join("EBWebView").join("lockfile");
    for _ in 0..50 {
        if !std::fs::File::open(&lock).is_err_and(|e| e.raw_os_error() == Some(SHARING_VIOLATION)) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

/// The page reported ready. Keeps what got it there, drops the profiles earlier rescues left, and tells the page
/// whether it runs without the GPU.
#[cfg(target_os = "windows")]
pub fn page_came_up() -> bool {
    // Once per process: a page reloaded after a renderer crash reports ready again, after the variables are gone.
    static NO_GPU: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *NO_GPU.get_or_init(|| {
        let no_gpu = running_no_gpu();
        keep_working_mode(no_gpu);
        no_gpu
    })
}

#[cfg(target_os = "windows")]
fn keep_working_mode(no_gpu: bool) {
    let in_rescue = tries_done() > 0;
    let rescued = if in_rescue { running_folder() } else { None };
    let saved = saved_mode();
    if let Some(mode) = mode_after_start(saved.as_ref(), rescued.as_deref().map(|f| (f, no_gpu)), no_gpu, env!("MILLIDA_VERSION"), unix_now()) {
        if let Some(before) = saved.as_ref().filter(|s| s.no_gpu && s.folder == mode.folder) {
            eprintln!("[webview] the GPU was tried again after {} failures, off now: {}", before.failures, mode.no_gpu);
            GPU_TRIED.store(if mode.no_gpu { 2 } else { 1 }, std::sync::atomic::Ordering::SeqCst);
        }
        if let Err(e) = crate::engine::write_json_atomic(&mode_file(), &mode) {
            eprintln!("[webview] the working mode was not saved: {e}");
        }
    }
    let keep = running_folder();
    RESCUED.store(in_rescue, std::sync::atomic::Ordering::SeqCst);
    // The WebView2 of this process is up and has read them. Children (the relaunch after an update, the game)
    // must not inherit ours: a new version takes the saved mode and tries the GPU again (mode_for_start).
    // Variables the player set by hand are left alone.
    std::env::remove_var(OPEN_TRY_VAR);
    if in_rescue || MODE_APPLIED.load(std::sync::atomic::Ordering::SeqCst) {
        // Not yet for a profile that is still to be settled: its windows from the tray go on as they did.
        if let Some(folder) = std::env::var_os(FOLDER_VAR).filter(|_| held(&UNSETTLED).is_none()) {
            *held(&KEPT) = Some((folder.into(), std::env::var(ARGS_VAR).ok()));
        }
        std::env::remove_var(FOLDER_VAR);
        std::env::remove_var(ARGS_VAR);
    }
    std::thread::spawn(move || drop_unused_profiles(keep.as_deref()));
}

#[cfg(not(target_os = "windows"))]
pub fn page_came_up() -> bool {
    false
}

/// Profiles of rescues that are not in use: a WebView2 profile weighs tens of megabytes.
#[cfg(target_os = "windows")]
fn drop_unused_profiles(keep: Option<&str>) {
    let Some(local) = local_dir() else { return };
    let Ok(entries) = std::fs::read_dir(&local) else { return };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with(FOLDER_PREFIX) && Some(name.as_str()) != keep && !crate::window_carry::left_lately(&name) && e.path().is_dir() {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

/// 0x80070002 (file not found) with the Runtime installed: the loader follows a registry entry to files that are
/// not there, while msedgewebview2.exe sits in its version folder (Glicio, 2.19.0, 158.0.4370.61). The retry then
/// names that folder itself, the newest one that has the browser, so the registry is not asked.
#[cfg(target_os = "windows")]
const BROWSER_FOLDER_VAR: &str = "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER";

#[cfg(any(target_os = "windows", test))]
fn runtime_not_found(reason: &str) -> bool {
    reason.to_ascii_lowercase().contains("0x80070002")
}

#[cfg(any(target_os = "windows", test))]
fn newest_runtime_in(application: &std::path::Path) -> Option<std::path::PathBuf> {
    let version = |name: &str| -> Option<Vec<u32>> {
        let parts: Option<Vec<u32>> = name.split('.').map(|p| p.parse().ok()).collect();
        parts.filter(|p| p.len() == 4)
    };
    std::fs::read_dir(application)
        .ok()?
        .flatten()
        .filter_map(|e| {
            let v = version(&e.file_name().to_string_lossy())?;
            e.path().join("msedgewebview2.exe").is_file().then(|| (v, e.path()))
        })
        .max_by(|a, b| a.0.cmp(&b.0))
        .map(|(_, p)| p)
}

#[cfg(target_os = "windows")]
fn installed_runtime_folder() -> Option<std::path::PathBuf> {
    ["ProgramFiles(x86)", "ProgramFiles"]
        .iter()
        .filter_map(std::env::var_os)
        .find_map(|root| newest_runtime_in(&std::path::Path::new(&root).join("Microsoft").join("EdgeWebView").join("Application")))
}

/// Wry caches only whether the version probe succeeded. By setup the original HRESULT
/// is lost and "webview runtime not found" skips the retry, so resolve the folder first.
#[cfg(target_os = "windows")]
pub fn prepare_runtime() {
    let folder_set = std::env::var_os(BROWSER_FOLDER_VAR).is_some();
    if let Some(folder) = runtime_before_setup(folder_set, tauri::webview_version, installed_runtime_folder) {
        std::env::set_var(BROWSER_FOLDER_VAR, folder);
    }
}

#[cfg(any(target_os = "windows", test))]
fn runtime_before_setup<E: std::fmt::Display>(
    folder_set: bool,
    version: impl FnOnce() -> Result<String, E>,
    find: impl FnOnce() -> Option<std::path::PathBuf>,
) -> Option<std::path::PathBuf> {
    if folder_set || !version().is_err_and(|e| runtime_not_found(&e.to_string())) {
        return None;
    }
    find()
}

/// Starts the next step of the ladder in a new process. `false`: the steps are spent or the start failed.
#[cfg(target_os = "windows")]
fn start_next_try(reason: &str) -> bool {
    let done = tries_done();
    let (Some(next), Some(local)) = (next_open_try(done, reason, unix_now(), mode_to_go_back_to()), local_dir()) else { return false };
    let mut vars: Vec<(&str, std::ffi::OsString)> = vec![
        (OPEN_TRY_VAR, next.number.to_string().into()),
        (FOLDER_VAR, local.join(&next.folder).into_os_string()),
        (ARGS_VAR, browser_args(next.no_gpu).into()),
    ];
    if runtime_not_found(reason) && std::env::var_os(BROWSER_FOLDER_VAR).is_none() {
        if let Some(folder) = installed_runtime_folder() {
            vars.push((BROWSER_FOLDER_VAR, folder.into_os_string()));
        }
    }
    match crate::engine::relaunch_now(&vars) {
        Ok(()) => true,
        Err(e) => {
            eprintln!("[webview] the retry did not start: {e}");
            false
        }
    }
}

/// The window is there but its page never reported ready. Writes what is known to the crash folder and moves to
/// the next step. `true`: a new process took over and this one must end.
#[cfg(target_os = "windows")]
pub fn retry_page() -> bool {
    let report = page_report();
    crate::engine::record_page_failure(tries_done(), &report);
    start_next_try(&report)
}

/// macOS and Linux have no profile to swap: the failure is only written down for support.
#[cfg(not(target_os = "windows"))]
pub fn retry_page() -> bool {
    crate::engine::record_page_failure(0, &page_report());
    false
}

/// Every step was tried and the page still did not start.
#[cfg(target_os = "windows")]
pub fn page_steps_spent() -> bool {
    tries_done() >= 2
}

#[cfg(not(target_os = "windows"))]
pub fn page_steps_spent() -> bool {
    false
}

/// What the page managed before it went quiet: its first script runs before the bundle (public/boot.js).
static PAGE_ALIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static PAGE_ERRORS: Mutex<Vec<String>> = Mutex::new(Vec::new());
const PAGE_ERRORS_KEPT: usize = 5;

/// From public/boot.js: `None` when the page's first script runs, a text for every error before the interface.
#[tauri::command]
pub fn page_boot_note(text: Option<String>) {
    #[cfg(target_os = "linux")]
    if !page_alive() {
        crate::linux_window::opened();
    }
    PAGE_ALIVE.store(true, std::sync::atomic::Ordering::SeqCst);
    let Some(text) = text else { return };
    let mut errors = PAGE_ERRORS.lock().unwrap_or_else(|e| e.into_inner());
    if errors.len() < PAGE_ERRORS_KEPT {
        errors.push(text.chars().take(500).collect());
    }
}

pub fn page_alive() -> bool {
    PAGE_ALIVE.load(std::sync::atomic::Ordering::SeqCst)
}

/// One paragraph for the crash file and the error box: enough to tell a page that never loaded from a script that
/// fell over, and both from a WebView2 process that died.
pub fn page_report() -> String {
    let mut lines = vec![format!(
        "page script ran: {}",
        if PAGE_ALIVE.load(std::sync::atomic::Ordering::SeqCst) { "yes" } else { "no" }
    )];
    for e in PAGE_ERRORS.lock().unwrap_or_else(|e| e.into_inner()).iter() {
        lines.push(format!("page error: {e}"));
    }
    if let Some(f) = LAST.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        lines.push(format!("webview process failed: {} / {} (free {} of {} MB)", f.kind, f.reason, f.free_mb, f.total_mb));
    }
    #[cfg(target_os = "windows")]
    lines.push(format!(
        "step {} of 2, profile {}, gpu {}",
        tries_done(),
        running_folder().unwrap_or_else(|| "EBWebView".into()),
        if running_no_gpu() { "off" } else { "on" }
    ));
    lines.join("\n")
}

/// Tokens that may carry a user name or a folder: a path-like word is cut down to its last segment.
pub fn scrub(text: &str) -> String {
    text.split_whitespace()
        .map(|w| {
            let looks_like_path = w.contains(":\\") || w.starts_with("/Users/") || w.starts_with("/home/");
            if looks_like_path { w.rsplit(['\\', '/']).next().unwrap_or("?").to_string() } else { w.to_string() }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Telemetry detail of a blank window: what the page managed (no personal data: paths are cut, texts are short).
pub fn page_detail() -> serde_json::Value {
    let errors: Vec<String> = PAGE_ERRORS.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let failed: Vec<String> = errors
        .iter()
        .filter_map(|e| e.strip_prefix("failed to load "))
        .map(|u| scrub(u).chars().take(120).collect())
        .collect();
    let other: Vec<String> = errors.iter().filter(|e| !e.starts_with("failed to load ")).take(3).map(|e| scrub(e).chars().take(200).collect()).collect();
    let process = LAST.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|f| format!("{} / {}", f.kind, f.reason));
    serde_json::json!({
        "pageScriptRan": PAGE_ALIVE.load(std::sync::atomic::Ordering::SeqCst),
        "failedResources": failed,
        "pageErrors": other,
        "processFailure": process,
        "webview": tauri::webview_version().ok(),
    })
}

#[cfg(target_os = "windows")]
static OPEN_ERROR: Mutex<Option<String>> = Mutex::new(None);

#[cfg(target_os = "windows")]
struct OpenErrorLog;

#[cfg(target_os = "windows")]
impl log::Log for OpenErrorLog {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.level() == log::Level::Error && metadata.target().starts_with("tauri_runtime_wry")
    }

    fn log(&self, record: &log::Record) {
        if self.enabled(record.metadata()) {
            let text = record.args().to_string();
            *OPEN_ERROR.lock().unwrap_or_else(|e| e.into_inner()) = Some(text);
        }
    }

    fn flush(&self) {}
}

#[cfg(target_os = "windows")]
pub fn catch_open_errors() {
    if log::set_logger(&OpenErrorLog).is_ok() {
        log::set_max_level(log::LevelFilter::Error);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn catch_open_errors() {}

#[cfg(not(target_os = "windows"))]
pub fn recover_unopened(_app: &tauri::AppHandle) {}

#[cfg(target_os = "windows")]
pub fn recover_unopened(app: &tauri::AppHandle) {
    use tauri::Manager;

    note_gpu_try();
    if app.get_webview_window("main").is_some_and(|w| w.hwnd().is_ok()) {
        return;
    }
    let reason = OPEN_ERROR
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .unwrap_or_else(|| "the webview window was not created".to_string());
    crate::engine::record_unopened(tries_done(), &reason);
    *UNOPENED.lock().unwrap_or_else(|e| e.into_inner()) = Some(reason.clone());
    if start_next_try(&reason) {
        std::process::exit(0);
    }
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn watch(_window: &tauri::WebviewWindow) {}

#[cfg(target_os = "linux")]
pub fn watch(window: &tauri::WebviewWindow) {
    use tauri::Manager;
    use webkit2gtk::{WebProcessTerminationReason, WebViewExt};

    let version = window.app_handle().package_info().version.to_string();
    let _ = window.with_webview(move |webview| {
        webview.inner().connect_web_process_terminated(move |page, reason| {
            let reason = match reason {
                WebProcessTerminationReason::TerminatedByApi => return,
                WebProcessTerminationReason::ExceededMemoryLimit => "out_of_memory",
                _ => {
                    crate::linux_window::note_painting_crash(&version);
                    "crashed"
                }
            };
            let already = RELOADS.load(Ordering::Relaxed);
            let reload = should_reload(already);
            let (free_mb, total_mb) = free_and_total_mb();
            record(WebviewFailure { kind: "render".into(), reason: reason.into(), free_mb, total_mb, reloaded: reload });
            if reload {
                RELOADS.store(already + 1, Ordering::Relaxed);
                page.reload();
            }
        });
    });
}

#[cfg(not(target_os = "windows"))]
pub fn set_low_memory(_window: &tauri::WebviewWindow, _on: bool) {}

#[cfg(not(target_os = "windows"))]
pub fn set_suspended(_window: &tauri::WebviewWindow, _on: bool) {}

#[cfg(target_os = "windows")]
fn kind_name(kind: webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PROCESS_FAILED_KIND) -> &'static str {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    match kind {
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => "browser",
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => "render",
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => "render_hung",
        COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED => "frame_render",
        COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED => "gpu",
        COREWEBVIEW2_PROCESS_FAILED_KIND_UTILITY_PROCESS_EXITED => "utility",
        _ => "other",
    }
}

#[cfg(target_os = "windows")]
fn reason_name(reason: webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PROCESS_FAILED_REASON) -> &'static str {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    match reason {
        COREWEBVIEW2_PROCESS_FAILED_REASON_OUT_OF_MEMORY => "out_of_memory",
        COREWEBVIEW2_PROCESS_FAILED_REASON_CRASHED => "crashed",
        COREWEBVIEW2_PROCESS_FAILED_REASON_TERMINATED => "terminated",
        COREWEBVIEW2_PROCESS_FAILED_REASON_LAUNCH_FAILED => "launch_failed",
        COREWEBVIEW2_PROCESS_FAILED_REASON_UNRESPONSIVE => "unresponsive",
        COREWEBVIEW2_PROCESS_FAILED_REASON_PROFILE_DELETED => "profile_deleted",
        _ => "unexpected",
    }
}

#[cfg(target_os = "windows")]
pub fn watch(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2ProcessFailedEventArgs2, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
    };
    use webview2_com::ProcessFailedEventHandler;
    use windows::core::Interface;

    // unsafe: subscribe to the WebView2 event "page process crashed".
    let _ = window.with_webview(|webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else { return };
        let mut token = Default::default();
        let handler = ProcessFailedEventHandler::create(Box::new(move |sender, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = Default::default();
            args.ProcessFailedKind(&mut kind)?;
            let mut reason = Default::default();
            if let Ok(args2) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
                args2.Reason(&mut reason)?;
            }
            // The browser process taking the whole webview with it cannot be
            // reloaded from inside it, and a hung renderer often comes back on
            // its own — reloading it would throw away a page that is still there.
            let recoverable = kind != COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                && kind != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE;
            let already = RELOADS.load(Ordering::Relaxed);
            let reload = recoverable && should_reload(already);
            let (free_mb, total_mb) = free_and_total_mb();
            record(WebviewFailure {
                kind: kind_name(kind).to_string(),
                reason: reason_name(reason).to_string(),
                free_mb,
                total_mb,
                reloaded: reload,
            });
            if reload {
                RELOADS.store(already + 1, Ordering::Relaxed);
                if let Some(core) = sender.as_ref() {
                    let _ = core.Reload();
                }
            }
            Ok(())
        }));
        let _ = core.add_ProcessFailed(&handler, &mut token);
    });
}

/// Lets WebView2 trade speed for memory while the launcher is out of sight — the
/// game is what needs the machine then, and the caches the webview keeps for a
/// window nobody is looking at are what it gives up.
#[cfg(target_os = "windows")]
pub fn set_low_memory(window: &tauri::WebviewWindow, on: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows::core::Interface;

    let _ = window.with_webview(move |webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else { return };
        let Ok(core) = core.cast::<ICoreWebView2_19>() else { return };
        let level = if on {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let _ = core.SetMemoryUsageTargetLevel(level);
    });
}

/// A window parked in the tray while an install finishes: WebView2 stops its
/// timers and animations and hands the renderer's memory back (TrySuspend needs
/// IsVisible=false first). Microsoft advises against combining it with the LOW
/// memory level, so the level goes back to normal here.
#[cfg(target_os = "windows")]
pub fn set_suspended(window: &tauri::WebviewWindow, on: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL};
    use webview2_com::TrySuspendCompletedHandler;
    use windows::core::Interface;

    let _ = window.with_webview(move |webview| unsafe {
        let controller = webview.controller();
        let Ok(core) = controller.CoreWebView2() else { return };
        if let Ok(c19) = core.cast::<ICoreWebView2_19>() {
            let _ = c19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
        }
        let Ok(core3) = core.cast::<ICoreWebView2_3>() else { return };
        if on {
            let _ = controller.SetIsVisible(false);
            let handler = TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(())));
            let _ = core3.TrySuspend(&handler);
        } else {
            // Becoming visible resumes it as well; Resume covers a show that skipped that.
            let _ = core3.Resume();
            let _ = controller.SetIsVisible(true);
        }
    });
}

#[tauri::command]
pub fn set_webview_low_memory(app: tauri::AppHandle, on: bool) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        set_low_memory(&w, on);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Recovery has to stop somewhere: a page that dies on every load would
    /// otherwise reload in a loop and hold the machine down instead of letting
    /// the player see what happened.
    #[test]
    fn reloads_are_capped() {
        for already in 0..MAX_RELOADS {
            assert!(
                should_reload(already),
                "{already}-я перезагрузка должна пройти: лаунчер обязан подняться сам, \
                 пока попытки не исчерпаны",
            );
        }
        assert!(
            !should_reload(MAX_RELOADS),
            "после {MAX_RELOADS} перезагрузок подряд страница падает снова и снова — \
             дальше цикл только держит машину под той же нехваткой памяти",
        );
    }

    #[test]
    fn a_runtime_the_registry_cannot_find_is_named_by_its_folder() {
        assert!(runtime_not_found("failed to create webview: WebView2 error: WindowsError(0x80070002)"));
        assert!(!runtime_not_found("WindowsError(0x8007139F)"));
        let app = std::env::temp_dir().join(format!("millida-webview-runtime-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&app);
        for (dir, exe) in [("120.0.2210.91", true), ("158.0.4370.61", true), ("159.0.1.1", false), ("SetupMetrics", false)] {
            std::fs::create_dir_all(app.join(dir)).unwrap();
            if exe {
                std::fs::write(app.join(dir).join("msedgewebview2.exe"), b"").unwrap();
            }
        }
        assert_eq!(newest_runtime_in(&app), Some(app.join("158.0.4370.61")), "the newest folder that has the browser");
        assert_eq!(newest_runtime_in(&app.join("none")), None);
        let _ = std::fs::remove_dir_all(&app);
    }

    #[test]
    fn a_failed_version_probe_can_find_the_runtime_before_setup() {
        let missing = || Err("WebView2 error: WindowsError(0x80070002)");
        let installed = || Some(std::path::PathBuf::from("158.0.4370.61"));
        let no_search = || -> Option<std::path::PathBuf> { panic!("unexpected runtime folder search") };

        assert_eq!(runtime_before_setup(false, missing, installed), installed());
        assert_eq!(runtime_before_setup(false, missing, || None), None);
        assert_eq!(runtime_before_setup(true, missing, no_search), None);
        assert_eq!(runtime_before_setup(false, || Ok::<_, &str>("158.0.4370.61".into()), no_search), None);
        assert_eq!(runtime_before_setup(false, || Err("WindowsError(0x80070005)"), no_search), None);
    }

    #[test]
    fn an_unopened_window_is_retried_twice_and_only_with_a_runtime() {
        let broken = "failed to create webview: WebView2 error: WindowsError(0x8007139F)";
        let missing = "Could not find the webview runtime, make sure it is installed";
        let first = next_open_try(0, broken, 100, None).expect("first retry");
        let second = next_open_try(first.number, broken, 200, None).expect("second retry");
        assert_eq!((first.number, first.no_gpu), (1, false), "сначала чистый профиль с видеокартой: без GPU окно медленнее");
        assert_eq!((second.number, second.no_gpu), (2, true), "без GPU — только когда чистый профиль не помог");
        assert_ne!(first.folder, second.folder);
        assert!(first.folder.starts_with(FOLDER_PREFIX) && second.folder.starts_with(FOLDER_PREFIX), "чужие папки уборка не трогает только по этому префиксу");
        assert_ne!(
            next_open_try(0, broken, 300, None).map(|t| t.folder),
            Some(first.folder.clone()),
            "каждая попытка берёт новую папку: профиль, сохранённый прошлым спасением, мог испортиться сам"
        );
        assert_eq!(next_open_try(second.number, broken, 300, None), None);
        assert_eq!(next_open_try(0, missing, 100, None), None);
        assert!(browser_args(true).contains(NO_GPU) && browser_args(true).contains(WRY_ARGS));
        assert!(!browser_args(false).contains(NO_GPU), "переменная заменяет ключи wry, поэтому они повторяются, а GPU не выключается зря");
    }

    const DAY: u64 = 24 * 3600;
    const NOW: u64 = 1_798_500_000;

    fn no_gpu_mode(failed_at: u64, failures: u32) -> SavedMode {
        SavedMode { version: "2.34.0".into(), folder: "webview-nogpu-1".into(), no_gpu: true, failed_at, failures, tried: "2.34.0".into() }
    }

    /// 29.12.2026: the emergency mode stayed until the next version, however long that took.
    #[test]
    fn the_gpu_is_tried_again_after_a_pause_that_grows() {
        let cases = [
            (no_gpu_mode(NOW, 1), "2.34.0", NOW + 3 * DAY - 1, true, "within three days it stays off"),
            (no_gpu_mode(NOW, 1), "2.34.0", NOW + 3 * DAY, false, "three days later it is tried"),
            (no_gpu_mode(NOW, 2), "2.34.0", NOW + 3 * DAY, true, "the second failure waits six days"),
            (no_gpu_mode(NOW, 2), "2.34.0", NOW + 6 * DAY, false, "and then tries"),
            (no_gpu_mode(NOW, 40), "2.34.0", NOW + 24 * DAY, false, "the pause never grows past 24 days"),
            (no_gpu_mode(NOW, 1), "2.35.0", NOW + 60, false, "a new version tries at once"),
            (no_gpu_mode(0, 1), "2.34.0", NOW, false, "the player asked for it"),
            (no_gpu_mode(NOW + 900 * DAY, 1), "2.34.0", NOW, false, "the clock was set to another year"),
        ];
        for (saved, version, now, off, why) in cases {
            assert_eq!(mode_for_start(&saved, version, now), ("webview-nogpu-1".to_string(), off), "{why}: the profile stays either way");
        }
        // 2.35.0 tried and the player closed the blank window: the next start of 2.35.0 does not try again.
        let burnt = before_try(&no_gpu_mode(NOW, 1), "2.35.0", NOW + 60);
        assert_eq!((burnt.version.as_str(), burnt.failures), ("2.34.0", 2), "the version keeps its own meaning");
        assert!(mode_for_start(&burnt, "2.35.0", NOW + 120).1, "off until the pause is over");
        assert!(!mode_for_start(&burnt, "2.35.0", NOW + 60 + 6 * DAY).1);
        let old: SavedMode = serde_json::from_str(r#"{"version":"2.33.0","folder":"webview-nogpu-1","no_gpu":true}"#).expect("a file of an older launcher");
        assert_eq!((old.failed_at, old.failures), (0, 0));
    }

    /// A failed try costs one restart and no data: not a fresh empty profile, as in a first rescue.
    #[test]
    fn a_failed_try_returns_to_the_profile_that_works() {
        let back = Some("webview-nogpu-1".to_string());
        let first = next_open_try(0, "page script ran: no", 100, back.clone()).expect("back");
        assert_eq!(first, OpenTry { number: 1, folder: "webview-nogpu-1".into(), no_gpu: true });
        let second = next_open_try(first.number, "page script ran: no", 200, None).expect("last step");
        assert!(second.no_gpu && second.folder != first.folder, "that profile did not open either: a fresh one is left");
        assert_eq!(next_open_try(0, "webview runtime not found", 100, back), None);
    }

    #[test]
    fn what_a_start_leaves_for_the_next_one() {
        let saved = no_gpu_mode(NOW - 60, 2);
        let kept = |folder: &str, no_gpu, failed_at, failures| {
            let tried = if no_gpu { "2.34.0".into() } else { String::new() };
            Some(SavedMode { version: "2.34.0".into(), folder: folder.into(), no_gpu, failed_at, failures, tried })
        };
        // saved, rescue (folder, without the GPU), runs without the GPU, what is written
        let cases = [
            (None, Some(("webview-fresh-5", false)), false, kept("webview-fresh-5", false, 0, 0), "a clean profile was enough"),
            (None, Some(("webview-nogpu-5", true)), true, kept("webview-nogpu-5", true, NOW, 1), "only without the GPU: the pause starts"),
            (Some(&saved), Some(("webview-nogpu-1", true)), true, kept("webview-nogpu-1", true, NOW, 2), "tried again and failed: counted once, before the try"),
            (Some(&saved), None, false, kept("webview-nogpu-1", false, 0, 0), "opened with the GPU: the emergency mode is over"),
            (Some(&saved), None, true, None, "still waiting: nothing changes"),
            (None, None, false, None, "an ordinary start writes nothing"),
        ];
        for (saved, rescued, running_no_gpu, want, why) in cases {
            assert_eq!(mode_after_start(saved, rescued, running_no_gpu, "2.34.0", NOW), want, "{why}");
        }
    }

    #[test]
    fn failure_is_reported_once() {
        record(WebviewFailure {
            kind: "render".into(),
            reason: "out_of_memory".into(),
            free_mb: 120,
            total_mb: 8192,
            reloaded: true,
        });
        assert!(
            take_webview_failure().is_some(),
            "первая страница после падения должна получить причину — иначе о падении \
             никто не узнает",
        );
        assert!(
            take_webview_failure().is_none(),
            "причина отдаётся один раз: иначе каждая перезагрузка UI слала бы один и тот же \
             отчёт заново",
        );
    }
}

#[cfg(test)]
mod detail_tests {
    use super::scrub;

    #[test]
    fn paths_lose_their_folders() {
        assert_eq!(scrub("error at C:\\Users\\Ivan\\app\\x.js:3"), "error at x.js:3");
        assert_eq!(scrub("failed to load tauri://localhost/assets/a.js"), "failed to load tauri://localhost/assets/a.js");
        assert_eq!(scrub("see /Users/ivan/dev/x.js"), "see x.js");
    }
}
