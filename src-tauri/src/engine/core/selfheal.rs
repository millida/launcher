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
/// Time for the blank-window event to leave before a heal step may end the process.
const BLANK_SEND: Duration = Duration::from_millis(800);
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
    // This copy opened its page, so the one a patch update left beside it (`.millida-prev`) is no longer needed.
    // Deleted at the start before, it left nothing to go back to when the new exe was the one that did not open.
    static LEFTOVERS: std::sync::Once = std::sync::Once::new();
    LEFTOVERS.call_once(|| {
        std::thread::spawn(super::selfdelta::clean_leftovers);
    });
}

fn frontend_ready() -> bool {
    FRONTEND_UP.load(Ordering::SeqCst)
}

/// A white or black window that never ran the page (15.12.2026: 67 players reported one, telemetry had no trace of it).
fn blank_event(unopened: bool, steps_spent: bool) -> serde_json::Value {
    serde_json::json!({ "data": { "what": "webview_blank", "unopened": unopened, "stepsSpent": steps_spent, "graceS": BOOT_GRACE.as_secs() } })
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
    #[cfg(target_os = "macos")]
    super::selfupdate::sweep_retired_bundles();

    let app = app.clone();
    let unopened = crate::webview_health::unopened();
    tauri::async_runtime::spawn(async move {
        if unopened.is_none() {
            tokio::time::sleep(BOOT_GRACE).await;
            if frontend_ready() {
                return;
            }
        }
        // Counted, not guessed from missing screen views: one event per start whose page never came up.
        crate::background::send_perf(&app, vec![blank_event(unopened.is_some(), crate::webview_health::page_steps_spent())]);
        tokio::time::sleep(BLANK_SEND).await;
        match heal(&app, unopened.is_some()).await {
            // The installer needs this process gone: otherwise it hits locked
            // files and on unix the new copy never starts.
            Ok(true) => app.exit(0),
            Ok(false) => {}
            Err(_) if frontend_ready() => {}
            Err(e) => match unopened {
                Some(reason) => tell_unopened(&app, reason).await,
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
    fn the_blank_event_says_what_happened() {
        let e = blank_event(true, false);
        assert_eq!(e["data"]["what"], "webview_blank");
        assert_eq!(e["data"]["unopened"], true);
        assert_eq!(e["data"]["stepsSpent"], false);
        assert_eq!(e["data"]["graceS"], BOOT_GRACE.as_secs());
        assert!(BLANK_SEND < Duration::from_secs(2), "the event must not hold a heal for long");
    }
}
