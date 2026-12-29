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
//! macOS and Linux keep their own recovery: WKWebView and WebKitGTK reload the
//! page themselves after a web process dies.

#[cfg(target_os = "windows")]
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
#[cfg(target_os = "windows")]
static RELOADS: AtomicU32 = AtomicU32::new(0);

/// A page that dies again the moment it loads would otherwise reload forever and
/// keep the machine under the very pressure that killed it. After this many
/// tries the error page stays up and the player restarts the launcher.
#[cfg(any(target_os = "windows", test))]
const MAX_RELOADS: u32 = 3;

#[cfg(any(target_os = "windows", test))]
fn should_reload(already: u32) -> bool {
    already < MAX_RELOADS
}

#[cfg(any(target_os = "windows", test))]
fn record(failure: WebviewFailure) {
    *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(failure);
}

/// Reported once: the page that reads it is the one that survived the crash.
#[tauri::command]
pub fn take_webview_failure() -> Option<WebviewFailure> {
    LAST.lock().unwrap_or_else(|e| e.into_inner()).take()
}

#[cfg(target_os = "windows")]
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
fn next_open_try(done: u32, reason: &str, stamp: u64) -> Option<OpenTry> {
    if reason.contains(NO_RUNTIME) {
        return None;
    }
    match done {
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
/// spend a minute on the broken profile first. The GPU switch is tied to the version: a new build tries the GPU again.
#[cfg(any(target_os = "windows", test))]
#[derive(serde::Serialize, serde::Deserialize, Debug, Default, Clone, PartialEq, Eq)]
struct SavedMode {
    version: String,
    folder: String,
    no_gpu: bool,
}

/// What a start applies from the saved mode: the folder always, the GPU switch only on the version that needed it.
#[cfg(any(target_os = "windows", test))]
fn mode_for_start(saved: &SavedMode, version: &str) -> (String, bool) {
    (saved.folder.clone(), saved.no_gpu && saved.version == version)
}

/// What to keep once the page came up. `None`: nothing to change.
#[cfg(any(target_os = "windows", test))]
fn mode_after_start(saved: Option<&SavedMode>, rescued: Option<(&str, bool)>, running_no_gpu: bool, version: &str) -> Option<SavedMode> {
    if let Some((folder, no_gpu)) = rescued {
        return Some(SavedMode { version: version.to_string(), folder: folder.to_string(), no_gpu });
    }
    let saved = saved?;
    // A new build opened with the GPU on: the emergency switch is not needed any more.
    if saved.no_gpu && !running_no_gpu {
        // The version stays: it says whether the profile was settled (window_carry.rs).
        return Some(SavedMode { no_gpu: false, ..saved.clone() });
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
    let (folder, no_gpu) = mode_for_start(&saved, env!("MILLIDA_VERSION"));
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
        let settled = SavedMode { version: env!("MILLIDA_VERSION").to_string(), folder: old.saved.folder, no_gpu: false };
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
    if let Some(mode) = mode_after_start(saved.as_ref(), rescued.as_deref().map(|f| (f, no_gpu)), no_gpu, env!("MILLIDA_VERSION")) {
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
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (Some(next), Some(local)) = (next_open_try(done, reason, stamp), local_dir()) else { return false };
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

#[cfg(not(target_os = "windows"))]
pub fn watch(_window: &tauri::WebviewWindow) {}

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
        let first = next_open_try(0, broken, 100).expect("first retry");
        let second = next_open_try(first.number, broken, 200).expect("second retry");
        assert_eq!((first.number, first.no_gpu), (1, false), "сначала чистый профиль с видеокартой: без GPU окно медленнее");
        assert_eq!((second.number, second.no_gpu), (2, true), "без GPU — только когда чистый профиль не помог");
        assert_ne!(first.folder, second.folder);
        assert!(first.folder.starts_with(FOLDER_PREFIX) && second.folder.starts_with(FOLDER_PREFIX), "чужие папки уборка не трогает только по этому префиксу");
        assert_ne!(
            next_open_try(0, broken, 300).map(|t| t.folder),
            Some(first.folder.clone()),
            "каждая попытка берёт новую папку: профиль, сохранённый прошлым спасением, мог испортиться сам"
        );
        assert_eq!(next_open_try(second.number, broken, 300), None);
        assert_eq!(next_open_try(0, missing, 100), None);
        assert!(browser_args(true).contains(NO_GPU) && browser_args(true).contains(WRY_ARGS));
        assert!(!browser_args(false).contains(NO_GPU), "переменная заменяет ключи wry, поэтому они повторяются, а GPU не выключается зря");
    }

    /// The emergency mode must not stick: the GPU switch lives only on the version that needed it, the profile stays.
    #[test]
    fn the_gpu_switch_lasts_one_version_and_the_profile_stays() {
        let saved = SavedMode { version: "2.11.0".into(), folder: "webview-nogpu-1".into(), no_gpu: true };
        assert_eq!(mode_for_start(&saved, "2.11.0"), ("webview-nogpu-1".to_string(), true));
        assert_eq!(mode_for_start(&saved, "2.12.0"), ("webview-nogpu-1".to_string(), false), "новая версия сначала пробует видеокарту");

        struct Case<'a> {
            why: &'a str,
            saved: Option<&'a SavedMode>,
            rescued: Option<(&'a str, bool)>,
            running_no_gpu: bool,
            want: Option<SavedMode>,
        }
        let cases = [
            Case {
                why: "спасение запоминает профиль и ключ",
                saved: None,
                rescued: Some(("webview-fresh-5", false)),
                running_no_gpu: false,
                want: Some(SavedMode { version: "2.12.0".into(), folder: "webview-fresh-5".into(), no_gpu: false }),
            },
            Case {
                why: "новая версия открылась с GPU: аварийный режим снят",
                saved: Some(&saved),
                rescued: None,
                running_no_gpu: false,
                want: Some(SavedMode { version: "2.11.0".into(), folder: "webview-nogpu-1".into(), no_gpu: false }),
            },
            Case { why: "та же версия без GPU: ничего не меняется", saved: Some(&saved), rescued: None, running_no_gpu: true, want: None },
            Case { why: "обычный запуск без спасения: файла нет и не будет", saved: None, rescued: None, running_no_gpu: false, want: None },
        ];
        for c in &cases {
            assert_eq!(mode_after_start(c.saved, c.rescued, c.running_no_gpu, "2.12.0"), c.want, "{}", c.why);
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
