// The launcher is starting and an update it already downloaded and checked waits on disk (second review, 27.10.2026,
// finding С1). Installing it now takes seconds, with no network, before the window has been shown; living on the old
// version until the player happens to press «Выход» took weeks for anyone who keeps the launcher in the tray.
//
// Not when the player came to play (a millida:// link, `--launch`, `--repair`): that start waits for nobody. Not for the
// copy an update has just started, not in a debug build, and not after two tries at the same version (silentupdate.rs).
// A start at login comes back to the tray; any other start comes back with its window.
use tauri::{AppHandle, Manager};

/// The start was for a game: a deep link, or a flag that launches or repairs a build.
fn for_game(args: &[String]) -> bool {
    args.iter().any(|a| a.starts_with("millida:")) || crate::cli::parse(args).is_some()
}

/// Called once from `setup`. On Windows the window says «Обновляем…» until the installer closes this copy (27.12.2026: for
/// ten seconds and more nothing was on the screen but the installer). Elsewhere, and at login, the window is hidden at
/// once so nothing flashes before the process ends. It is shown again if the install did not go through.
pub fn run(app: &AppHandle, just_updated: bool) {
    if cfg!(debug_assertions) {
        return;
    }
    let Some(tries) = crate::engine::waiting_tries(app) else { return };
    let args: Vec<String> = std::env::args().skip(1).collect();
    let by_os = crate::commands::system::started_by_os();
    let facts = crate::engine::StartFacts { by_os, macos: cfg!(target_os = "macos"), for_game: for_game(&args), just_updated, tries };
    let Some(restart) = crate::engine::start_install(facts) else { return };
    let seen = cfg!(windows) && restart == crate::engine::Restart::Show;
    if let Some(w) = app.get_webview_window(crate::background::MAIN).filter(|_| !seen) {
        let _ = w.hide();
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let screen = seen.then(|| tauri::async_runtime::spawn(update_screen(app.clone())));
        crate::engine::refresh_staged(&app).await;
        let probe = app.clone();
        // The signature check reads the whole installer: not on the event thread.
        let started = tauri::async_runtime::spawn_blocking(move || crate::engine::install_staged_quietly(&probe, restart)).await;
        if started.as_ref().is_ok_and(|s| *s) {
            crate::background::send_perf(&app, vec![crate::background::install_event("start", 0)]);
            if crate::engine::installer_holds() {
                eprintln!("[update] the install at start did not go through: {}", crate::engine::outlive_installer(&app).await);
                drop_screen(&app, screen);
                return;
            }
            crate::mark_exiting();
            tokio::time::sleep(std::time::Duration::from_millis(600)).await;
            app.exit(0);
            return;
        }
        if let Err(e) = started {
            eprintln!("[update] the install at start was interrupted: {e}");
        }
        drop_screen(&app, screen);
        // Started at login the window was meant to stay hidden anyway; otherwise the player is waiting for it.
        if !by_os {
            let h = app.clone();
            let queued = app.run_on_main_thread(move || crate::tray::show_main(&h));
            if let Err(e) = queued {
                eprintln!("[update] the window was not shown after the install did not start: {e}");
            }
        }
    });
}

/// The page is still loading: the screen (public/boot.js) is asked for until it is there, and after a reload again.
async fn update_screen(app: AppHandle) {
    loop {
        if let Some(w) = app.get_webview_window(crate::background::MAIN) {
            let _ = w.eval("window.__updScreen&&!document.getElementById('upd')&&window.__updScreen(true)");
        }
        tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    }
}

fn drop_screen(app: &AppHandle, screen: Option<tauri::async_runtime::JoinHandle<()>>) {
    let Some(screen) = screen else { return };
    screen.abort();
    if let Some(w) = app.get_webview_window(crate::background::MAIN) {
        let _ = w.eval("window.__updScreen&&window.__updScreen(false)");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    /// args -> did the player come to play.
    #[test]
    fn a_link_or_a_launch_flag_is_a_start_for_a_game() {
        assert!(for_game(&args(&["millida://join/abc"])));
        assert!(for_game(&args(&["--autostart", "millida://pack/x"])));
        assert!(for_game(&args(&["--launch", "My pack"])));
        assert!(for_game(&args(&["--repair=Survival"])));
        assert!(!for_game(&args(&[])));
        assert!(!for_game(&args(&["--autostart"])), "a start at login is not for a game");
        assert!(!for_game(&args(&["--launch"])), "a flag without a build does nothing, so it is not a game either");
    }
}
