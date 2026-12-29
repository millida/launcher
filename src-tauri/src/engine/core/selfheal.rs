// Self-heal: if the UI did not come up 60 seconds after start, the launcher downloads a newer build itself and runs the installer, at most three times.
// With no newer build, Windows restarts the window with a clean WebView2 profile and then without the GPU (webview_health.rs).
// The installer goes through the same signature check as a normal update. The attempt counter is stored in selfheal.json.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

use super::paths::{data_dir, is_flatpak, write_json_atomic};
use super::selfupdate::{fallback_latest, fallback_stage, is_newer, run_installer, FallbackUpdate};

// Native recovery path: the normal updater runs inside the webview, so a broken
// webview leaves no way to update. The core watches for a startup signal from
// the frontend and, if it never arrives, fetches and verifies the signed
// manifest itself without any JS involved.

// Must exceed the slowest frontend boot: firing on a healthy launcher is worse
// than a missed recovery.
const BOOT_GRACE: Duration = Duration::from_secs(60);
/// Started with the system and still in the tray: the disk is busy with the logon and nobody looks at the window, so a
/// page that is only slow is not taken for a broken one. The usual minute counts from the moment the window is shown.
const HIDDEN_GRACE: Duration = Duration::from_secs(240);
/// Time for the blank-window event to leave before a heal step may end the process.
const BLANK_SEND: Duration = Duration::from_millis(800);
/// After the quiet reload: how long the page gets to report ready before the in-window restart button appears.
const RELOAD_GRACE: Duration = Duration::from_secs(20);
const UNOPENED_LOOKUP: Duration = Duration::from_secs(10);
const MAX_ATTEMPTS: u32 = 3;
const DOWNLOAD_PAGE: &str = "https://millida.net/launcher";
const DOWNLOAD_BUTTON: &str = concat!("Скачать", " / Download");
const CLOSE_BUTTON: &str = concat!("Закрыть", " / Close");

static FRONTEND_UP: AtomicBool = AtomicBool::new(false);

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct HealState {
    version: String,
    attempts: u32,
    last: u64,
}

fn state_file() -> std::path::PathBuf {
    data_dir().join("selfheal.json")
}

fn load_state(version: &str) -> HealState {
    let st: HealState = std::fs::read_to_string(state_file())
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    // The counter is version-scoped: a new build starts from zero.
    if st.version == version {
        st
    } else {
        HealState { version: version.to_string(), ..Default::default() }
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Called once the frontend runs its own code; also resets the attempt counter.
pub fn mark_frontend_ready() {
    FRONTEND_UP.store(true, Ordering::SeqCst);
    let _ = std::fs::remove_file(state_file());
    super::updatewatch::tell_ready();
    // This copy opened its page, so the one a patch update left beside it is no longer needed.
    // Deleted at the start before, it left nothing to go back to when the new exe was the one that did not open.
    static LEFTOVERS: std::sync::Once = std::sync::Once::new();
    LEFTOVERS.call_once(|| {
        std::thread::spawn(super::selfdelta::clean_leftovers);
    });
}

fn frontend_ready() -> bool {
    FRONTEND_UP.load(Ordering::SeqCst)
}

/// `seen`: how long the window has been in front of the player; `None` while it stays in the tray.
fn grace_over(total: Duration, seen: Option<Duration>) -> bool {
    total >= HIDDEN_GRACE || seen.is_some_and(|s| s >= BOOT_GRACE)
}

/// Waits for the page's ready signal. `None`: it came; otherwise how long the wait was.
async fn wait_for_page(app: &AppHandle) -> Option<Duration> {
    let started = tokio::time::Instant::now();
    let mut seen = (!crate::commands::system::started_by_os()).then_some(started);
    loop {
        if frontend_ready() {
            return None;
        }
        if seen.is_none() && crate::tray::main_visible(app) {
            seen = Some(tokio::time::Instant::now());
        }
        if grace_over(started.elapsed(), seen.map(|s| s.elapsed())) {
            return Some(started.elapsed());
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

/// A white or black window that never ran the page (15.12.2026: 67 players reported one, telemetry had no trace of it).
fn blank_event(unopened: bool, steps_spent: bool, waited: Duration) -> serde_json::Value {
    serde_json::json!({ "data": { "what": "webview_blank", "unopened": unopened, "stepsSpent": steps_spent, "graceS": waited.as_secs() } })
}

/// What is known about a blank window besides "it was blank" (no personal data).
fn blank_detail(recovered_by_reload: bool, online: bool) -> serde_json::Value {
    let mut data = crate::webview_health::page_detail();
    data["what"] = "webview_blank_detail".into();
    data["reloaded"] = true.into();
    data["recoveredByReload"] = recovered_by_reload.into();
    // The page itself is bundled (tauri://), so index.html is loaded when `pageScriptRan` is true; this is the internet.
    data["online"] = online.into();
    serde_json::json!({ "data": data })
}

async fn network_up() -> bool {
    matches!(
        tokio::time::timeout(Duration::from_secs(3), tokio::net::TcpStream::connect(("millida.net", 443))).await,
        Ok(Ok(_))
    )
}

/// What the blank-window path does next, given how many quiet reloads were made and whether the page came up.
#[derive(Debug, PartialEq)]
enum BlankStep {
    Done,
    QuietReload,
    RestartButton,
}

fn next_blank_step(reloads_done: u32, page_up: bool) -> BlankStep {
    if page_up {
        BlankStep::Done
    } else if reloads_done == 0 {
        BlankStep::QuietReload
    } else {
        BlankStep::RestartButton
    }
}

/// Reloads the page once and waits for its ready signal. `true`: the page came up.
async fn quiet_reload(app: &AppHandle) -> bool {
    use tauri::Manager;
    if next_blank_step(0, frontend_ready()) != BlankStep::QuietReload {
        return frontend_ready();
    }
    let Some(window) = app.get_webview_window("main") else { return false };
    if window.reload().is_err() {
        return false;
    }
    let deadline = tokio::time::Instant::now() + RELOAD_GRACE;
    while tokio::time::Instant::now() < deadline {
        if frontend_ready() {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    frontend_ready()
}

// Plain DOM and inline styles: it has to work where the bundle and its translations did not load.
const RESTART_OVERLAY_JS: &str = r#"(function(){
if(document.getElementById('m-blank-restart'))return;
var ru=/^ru|^uk|^be/i.test(navigator.language||'');
var box=document.createElement('div');box.id='m-blank-restart';
box.style.cssText='position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#14161a;color:#fff;font:600 18px system-ui,sans-serif';
var t=document.createElement('div');t.textContent=ru?'Не открылось':'Did not open';
var b=document.createElement('button');b.textContent=ru?'Перезапустить':'Restart';
b.style.cssText='padding:10px 22px;border:0;border-radius:0;clip-path:polygon(5px 0,calc(100% - 5px) 0,calc(100% - 5px) 5px,100% 5px,100% calc(100% - 5px),calc(100% - 5px) calc(100% - 5px),calc(100% - 5px) 100%,5px 100%,5px calc(100% - 5px),0 calc(100% - 5px),0 5px,5px 5px);background:#4ade80;color:#0b0d10;font:700 15px system-ui,sans-serif;cursor:pointer';
b.onclick=function(){try{window.__TAURI_INTERNALS__.invoke('plugin:process|restart')}catch(e){}};
box.appendChild(t);box.appendChild(b);document.documentElement.appendChild(box);
var w=setInterval(function(){var r=document.getElementById('root');if(r&&r.childElementCount>0){clearInterval(w);box.remove()}},1000);
})()"#;

/// In-window «did not open · restart». `false`: no window to put it in.
fn show_restart_overlay(app: &AppHandle) -> bool {
    use tauri::Manager;
    if frontend_ready() {
        return true;
    }
    app.get_webview_window("main").is_some_and(|w| w.eval(RESTART_OVERLAY_JS).is_ok())
}

pub fn arm_selfheal(app: &AppHandle) {
    // Flatpak updates itself; in dev the frontend is served by Vite; autotests
    // never open the frontend at all.
    if is_flatpak() || cfg!(debug_assertions) || std::env::var_os("MILLIDA_AUTOTEST").is_some() {
        return;
    }
    if std::env::var_os("MILLIDA_NO_SELFHEAL").is_some() {
        return;
    }
    // Local test builds (version 99.x, see BUILDING.md) never update and have nothing to reinstall from the
    // update server: self-heal would only show the "download from the website" dialog to the tester.
    if is_test_build(&app.package_info().version.to_string()) {
        return;
    }
    #[cfg(target_os = "macos")]
    super::selfupdate::sweep_retired_bundles();

    let app = app.clone();
    let unopened = crate::webview_health::unopened();
    tauri::async_runtime::spawn(async move {
        let mut waited = Duration::ZERO;
        if unopened.is_none() {
            let Some(w) = wait_for_page(&app).await else { return };
            waited = w;
        }
        // Counted, not guessed from missing screen views: one event per start whose page never came up.
        crate::background::send_perf(&app, vec![blank_event(unopened.is_some(), crate::webview_health::page_steps_spent(), waited)]);
        tokio::time::sleep(BLANK_SEND).await;
        // One quiet reload of the page first: most blank windows are a chunk or a script that failed once.
        if unopened.is_none() {
            let recovered = quiet_reload(&app).await;
            crate::background::send_perf(&app, vec![blank_detail(recovered, network_up().await)]);
            if recovered {
                return;
            }
        }
        match heal(&app, unopened.is_some()).await {
            // The installer needs this process gone: otherwise it hits locked
            // files and on unix the new copy never starts.
            Ok(true) => app.exit(0),
            Ok(false) => {}
            Err(_) if frontend_ready() => {}
            Err(e) => match unopened {
                Some(reason) => tell_unopened(&app, reason).await,
                // The window exists: say it inside it, with one button. A native dialog only if even that cannot be shown.
                None if crate::webview_health::page_alive() && show_restart_overlay(&app) => {}
                None if crate::webview_health::page_steps_spent() => tell_page_failed(&app, e).await,
                None => offer_manual_download(&e).await,
            },
        }
    });
}

#[cfg(windows)]
async fn tell_unopened(app: &AppHandle, reason: String) {
    if let Err(e) = tokio::task::spawn_blocking(move || super::crash::webview_failure_box(&reason)).await {
        eprintln!("[selfheal] the failure box was interrupted: {e}");
    }
    app.exit(1);
}

#[cfg(not(windows))]
async fn tell_unopened(_app: &AppHandle, reason: String) {
    offer_manual_download(&reason).await;
}

#[cfg(windows)]
async fn tell_page_failed(app: &AppHandle, report: String) {
    if let Err(e) = tokio::task::spawn_blocking(move || super::crash::page_failure_box(&report)).await {
        eprintln!("[selfheal] the failure box was interrupted: {e}");
    }
    app.exit(1);
}

#[cfg(not(windows))]
async fn tell_page_failed(_app: &AppHandle, report: String) {
    offer_manual_download(&report).await;
}

async fn latest_release(app: &AppHandle, unopened: bool) -> Result<Option<FallbackUpdate>, String> {
    if !unopened {
        return fallback_latest(app).await;
    }
    match tokio::time::timeout(UNOPENED_LOOKUP, fallback_latest(app)).await {
        Ok(found) => found,
        Err(e) => Err(e.to_string()),
    }
}

// Automatic reinstall without asking the user. Runs only when the window never came alive. The update signature is checked in fallback_stage.
async fn heal(app: &AppHandle, unopened: bool) -> Result<bool, String> {
    let version = app.package_info().version.to_string();
    let mut st = load_state(&version);
    if st.attempts >= MAX_ATTEMPTS {
        return Err(format!(
            "лаунчер {} не запускается, и переустановка это не вылечила ({} попытки)",
            version, st.attempts
        ));
    }

    let found = latest_release(app, unopened).await;
    // The window is there but its page never started, and no newer build is waiting: a reinstall puts back the same
    // files and keeps the same WebView2 profile (reports of 09–11.2026, «на сервере обновлений та же версия»). A clean
    // profile, then a start without the GPU, run in a new process instead; this one ends for it.
    let newer = matches!(&found, Ok(Some(u)) if is_newer(&u.version, &version));
    if !unopened && !newer {
        // A slow machine may have opened the page while the manifest was read: a restart would throw it away.
        if frontend_ready() {
            return Ok(false);
        }
        if crate::webview_health::retry_page() {
            std::process::exit(0);
        }
        if crate::webview_health::page_steps_spent() {
            return Err(crate::webview_health::page_report());
        }
    }
    let upd = found?.ok_or_else(|| "обновление недоступно".to_string())?;
    // Reinstalling the same version is allowed once: it repairs a corrupted
    // install but cannot fix a broken release.
    if !is_newer(&upd.version, &version) && (unopened || st.attempts > 0) {
        return Err(format!("на сервере обновлений та же версия {}", upd.version));
    }

    // Persisted before installing so the next boot knows this attempt happened
    // even if the launcher fails to open again.
    st.attempts += 1;
    st.last = now();
    let _ = write_json_atomic(&state_file(), &st);

    let file = fallback_stage(app, &upd).await?;
    // The frontend may have come up while the download ran; never replace the
    // binary under a working session.
    if frontend_ready() {
        return Ok(false);
    }
    run_installer(&file, true)
}

/// Version major 99 and above: a local test build (src/lib/festive.ts TEST_BUILD_MAJOR).
fn is_test_build(version: &str) -> bool {
    version.trim().trim_start_matches('v').split('.').next().and_then(|m| m.parse::<u64>().ok()).is_some_and(|m| m >= 99)
}

/// Last resort when recovery failed: a native system dialog, since the webview
/// is exactly what is broken.
// If healing did not work, we show the normal window that offers to open the launcher download page on millida.net.
async fn offer_manual_download(reason: &str) {
    // The translations arrive from the webview, which is the part that failed, so the dialog speaks both languages.
    let text = format!(
        "Лаунчер не смог открыться и не сумел обновиться сам ({}).\n\nСкачай свежую версию с сайта и поставь поверх — сборки, миры и аккаунты останутся на месте.",
        reason
    ) + "\n\nThe launcher could not open and could not update itself.\n\nDownload the latest version from the website and install it over the current one: your builds, worlds and accounts stay in place.";
    let answer = rfd::AsyncMessageDialog::new()
        .set_title("Millida Launcher")
        .set_description(&text)
        .set_level(rfd::MessageLevel::Error)
        .set_buttons(rfd::MessageButtons::OkCancelCustom(DOWNLOAD_BUTTON.into(), CLOSE_BUTTON.into()))
        .show()
        .await;
    let go = match &answer {
        rfd::MessageDialogResult::Ok => true,
        rfd::MessageDialogResult::Custom(b) => b == DOWNLOAD_BUTTON,
        _ => false,
    };
    if go {
        let _ = crate::engine::open_external(DOWNLOAD_PAGE);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_builds_skip_self_heal() {
        assert!(is_test_build("99.0.4"));
        assert!(is_test_build("v99.1.0"));
        assert!(!is_test_build("2.21.12"));
        assert!(!is_test_build("garbage"));
    }

    #[test]
    fn first_blank_is_a_quiet_reload_then_the_button() {
        assert_eq!(next_blank_step(0, false), BlankStep::QuietReload);
        assert_eq!(next_blank_step(1, false), BlankStep::RestartButton);
        assert_eq!(next_blank_step(0, true), BlankStep::Done);
        assert_eq!(next_blank_step(3, true), BlankStep::Done);
    }

    #[test]
    fn a_window_in_the_tray_is_given_more_time_than_one_on_the_screen() {
        let s = Duration::from_secs;
        let cases = [
            (s(59), Some(s(59)), false, "on the screen for under a minute"),
            (s(60), Some(s(60)), true, "a minute in front of the player is enough"),
            (s(120), None, false, "a slow logon: nobody waits for the window"),
            (s(130), Some(s(10)), false, "just opened from the tray: its minute starts now"),
            (s(240), None, true, "a page that never comes up is still rescued"),
        ];
        for (total, seen, over, why) in cases {
            assert_eq!(grace_over(total, seen), over, "{why}");
        }
    }

    #[test]
    fn the_overlay_restarts_through_the_allowed_plugin_command() {
        assert!(RESTART_OVERLAY_JS.contains("plugin:process|restart"));
        assert!(!RESTART_OVERLAY_JS.contains("fetch("), "no network from the failure screen");
    }

    #[test]
    fn the_blank_event_says_what_happened() {
        let e = blank_event(true, false, Duration::from_secs(61));
        assert_eq!(e["data"]["what"], "webview_blank");
        assert_eq!(e["data"]["unopened"], true);
        assert_eq!(e["data"]["stepsSpent"], false);
        assert_eq!(e["data"]["graceS"], 61);
        assert!(BLANK_SEND < Duration::from_secs(2), "the event must not hold a heal for long");
    }
}
