// Remembers where the main window was and how big, and keeps it on a real screen.
// A new start (or a window rebuilt after an unload) opens at the size the player left it; with nothing saved, or a saved place that
// no screen has any more (another monitor, another scale, a resolution change), it opens at 75% of the work area, centred.
// Reads and writes one small file in the launcher folder. No network.
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};

/// The window's own minimum (tauri.conf.json minWidth / minHeight), in logical pixels.
const MIN_W: f64 = 980.0;
const MIN_H: f64 = 640.0;
/// A start window never grows past this (logical): 75% of a 5K screen is not a launcher.
const MAX_W: f64 = 1600.0;
const MAX_H: f64 = 1000.0;
const SHARE: f64 = 0.75;
/// A resize or a drag is a burst of events; the file is written once it has settled.
const SETTLE: Duration = Duration::from_millis(700);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// One screen as the window system reports it: the work area (without the taskbar and the menu bar) in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Screen {
    pub area: Rect,
    pub scale: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Saved {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    /// Scale of the screen the rectangle was measured on: with another scale now, the size follows the logical size.
    pub scale: f64,
    #[serde(default)]
    pub maximized: bool,
}

fn px(logical: f64, scale: f64) -> u32 {
    (logical * scale).round().max(1.0) as u32
}

/// Fits a size into the screen: not below the window's minimum, not above the work area.
fn fit_size(w: u32, h: u32, s: &Screen) -> (u32, u32) {
    let (min_w, min_h) = (px(MIN_W, s.scale).min(s.area.w), px(MIN_H, s.scale).min(s.area.h));
    (w.clamp(min_w, s.area.w.max(min_w)), h.clamp(min_h, s.area.h.max(min_h)))
}

fn centred(w: u32, h: u32, s: &Screen) -> Rect {
    let x = s.area.x + ((s.area.w.saturating_sub(w)) / 2) as i32;
    let y = s.area.y + ((s.area.h.saturating_sub(h)) / 2) as i32;
    Rect { x, y, w, h }
}

/// A start with nothing to restore: 75% of the work area, within the launcher's own limits, centred.
pub fn default_rect(s: &Screen) -> Rect {
    let w = ((s.area.w as f64 * SHARE).round() as u32).min(px(MAX_W, s.scale));
    let h = ((s.area.h as f64 * SHARE).round() as u32).min(px(MAX_H, s.scale));
    let (w, h) = fit_size(w, h, s);
    centred(w, h, s)
}

fn contains(r: &Rect, x: i64, y: i64) -> bool {
    x >= r.x as i64 && y >= r.y as i64 && x < r.x as i64 + r.w as i64 && y < r.y as i64 + r.h as i64
}

/// The saved rectangle on a screen that still exists, or None (the caller starts from the default).
/// None when the saved values are nonsense, or the window's centre is on no screen now. Otherwise the size is converted to the
/// scale of that screen, kept inside it, and the position is pulled in so the whole window is visible.
pub fn restore_rect(saved: &Saved, screens: &[Screen]) -> Option<Rect> {
    if saved.w == 0 || saved.h == 0 || !(saved.scale.is_finite() && saved.scale > 0.0) {
        return None;
    }
    let cx = saved.x as i64 + saved.w as i64 / 2;
    let cy = saved.y as i64 + saved.h as i64 / 2;
    let screen = screens.iter().find(|s| contains(&s.area, cx, cy))?;
    let ratio = screen.scale / saved.scale;
    let (w, h) = fit_size((saved.w as f64 * ratio).round() as u32, (saved.h as f64 * ratio).round() as u32, screen);
    let max_x = screen.area.x as i64 + screen.area.w as i64 - w as i64;
    let max_y = screen.area.y as i64 + screen.area.h as i64 - h as i64;
    let x = (saved.x as i64).clamp(screen.area.x as i64, max_x.max(screen.area.x as i64)) as i32;
    let y = (saved.y as i64).clamp(screen.area.y as i64, max_y.max(screen.area.y as i64)) as i32;
    Some(Rect { x, y, w, h })
}

fn file() -> std::path::PathBuf {
    crate::engine::data_dir().join("window-state.json")
}

fn load() -> Option<Saved> {
    serde_json::from_str(&std::fs::read_to_string(file()).ok()?).ok()
}

fn screens_of(window: &WebviewWindow) -> Vec<Screen> {
    window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let wa = m.work_area();
            Screen { area: Rect { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height }, scale: m.scale_factor() }
        })
        .collect()
}

/// The screen the window starts on: the one it is on, else the primary one.
fn start_screen(window: &WebviewWindow, screens: &[Screen]) -> Option<Screen> {
    let on = window.current_monitor().ok().flatten().or_else(|| window.primary_monitor().ok().flatten())?;
    let wa = on.work_area();
    let area = Rect { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height };
    screens.iter().copied().find(|s| s.area == area).or(Some(Screen { area, scale: on.scale_factor() }))
}

/// At the start of a window (the first one and every one rebuilt after an unload): size and place from the saved state, or the default.
pub fn restore(window: &WebviewWindow) {
    let screens = screens_of(window);
    let saved = load();
    let rect = saved.as_ref().and_then(|s| restore_rect(s, &screens)).or_else(|| start_screen(window, &screens).map(|s| default_rect(&s)));
    if let Some(r) = rect {
        let _ = window.set_size(PhysicalSize::new(r.w, r.h));
        let _ = window.set_position(PhysicalPosition::new(r.x, r.y));
    }
    // Maximized (or full screen) comes back maximized, only when the rectangle was a real one: the bounds under it are the restore size.
    if saved.is_some_and(|s| s.maximized) && rect.is_some() {
        let _ = window.maximize();
    }
}

static GENERATION: AtomicU64 = AtomicU64::new(0);

fn save_now(window: &WebviewWindow) {
    // A hidden window (in the tray) or a minimized one reports places like -32000: nothing to remember from it.
    if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false);
    let previous = load();
    let next = if maximized {
        // The bounds of the normal window stay as they were: the maximized rectangle is the screen, not the player's choice.
        match previous {
            Some(p) => Saved { maximized: true, ..p },
            None => return,
        }
    } else {
        let (Ok(pos), Ok(size), Ok(scale)) = (window.outer_position(), window.inner_size(), window.scale_factor()) else { return };
        Saved { x: pos.x, y: pos.y, w: size.width, h: size.height, scale, maximized: false }
    };
    if previous != Some(next) {
        let _ = crate::engine::write_json_atomic(&file(), &next);
    }
}

/// Keeps the file up to date while the window lives. Called with the window from `attach_main`.
pub fn watch(app: &AppHandle, window: &WebviewWindow) {
    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
            let id = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
            let h = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(SETTLE);
                if GENERATION.load(Ordering::SeqCst) != id {
                    return;
                }
                if let Some(w) = h.get_webview_window("main") {
                    save_now(&w);
                }
            });
        }
        WindowEvent::CloseRequested { .. } => {
            if let Some(w) = handle.get_webview_window("main") {
                save_now(&w);
            }
            // The installer has the new exe ready and asks this copy to close (installer-hooks.nsh): at once, not into the tray.
            if crate::engine::installer_holds() {
                crate::mark_exiting();
                handle.exit(0);
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(x: i32, y: i32, w: u32, h: u32, scale: f64) -> Screen {
        Screen { area: Rect { x, y, w, h }, scale }
    }

    const FHD: fn() -> Screen = || screen(0, 0, 1920, 1040, 1.0);

    #[test]
    fn the_default_is_three_quarters_of_the_work_area_and_centred() {
        let r = default_rect(&screen(0, 0, 1600, 860, 1.0));
        assert_eq!((r.w, r.h), (1200, 645));
        assert_eq!(r.x, 200);
    }

    #[test]
    fn a_big_screen_does_not_make_a_giant_window() {
        let r = default_rect(&screen(0, 0, 3840, 2100, 1.0));
        assert_eq!((r.w, r.h), (1600, 1000));
        assert_eq!(r.x, (3840 - 1600) / 2);
    }

    #[test]
    fn a_small_screen_gets_the_minimum_not_less() {
        let r = default_rect(&screen(0, 0, 1280, 720, 1.0));
        assert!(r.w >= 980 && r.h >= 640, "{r:?}");
        assert!(r.w <= 1280 && r.h <= 720, "{r:?}");
    }

    #[test]
    fn a_screen_smaller_than_the_minimum_is_filled_not_overflowed() {
        let r = default_rect(&screen(0, 0, 800, 600, 1.0));
        assert_eq!((r.w, r.h), (800, 600));
    }

    #[test]
    fn a_scaled_screen_keeps_the_logical_limits() {
        let r = default_rect(&screen(0, 0, 3840, 2100, 2.0));
        assert!(r.w >= 1960 && r.h >= 1280, "the minimum is 980x640 logical: {r:?}");
        assert!(r.w <= 3200 && r.h <= 2000, "{r:?}");
    }

    #[test]
    fn a_saved_window_on_a_live_screen_comes_back_as_it_was() {
        let saved = Saved { x: 100, y: 80, w: 1300, h: 800, scale: 1.0, maximized: false };
        assert_eq!(restore_rect(&saved, &[FHD()]), Some(Rect { x: 100, y: 80, w: 1300, h: 800 }));
    }

    #[test]
    fn a_window_whose_monitor_is_gone_starts_from_the_default() {
        let saved = Saved { x: 2100, y: 100, w: 1200, h: 760, scale: 1.0, maximized: false };
        assert_eq!(restore_rect(&saved, &[FHD()]), None, "the second monitor was unplugged");
    }

    #[test]
    fn the_second_monitor_still_there_keeps_its_window() {
        let saved = Saved { x: 2100, y: 100, w: 1200, h: 760, scale: 1.0, maximized: false };
        let two = [FHD(), screen(1920, 0, 1920, 1040, 1.0)];
        assert_eq!(restore_rect(&saved, &two), Some(Rect { x: 2100, y: 100, w: 1200, h: 760 }));
    }

    #[test]
    fn a_window_hanging_over_the_edge_is_pulled_in() {
        let saved = Saved { x: 1000, y: 500, w: 1200, h: 760, scale: 1.0, maximized: false };
        let got = restore_rect(&saved, &[FHD()]).unwrap();
        assert_eq!((got.x, got.y), (720, 280));
        assert!(got.x + got.w as i32 <= 1920 && got.y + got.h as i32 <= 1040, "{got:?}");
    }

    #[test]
    fn a_window_bigger_than_the_screen_is_shrunk_to_it() {
        let saved = Saved { x: 0, y: 0, w: 2500, h: 1500, scale: 1.0, maximized: false };
        let got = restore_rect(&saved, &[FHD()]).unwrap();
        assert_eq!((got.w, got.h), (1920, 1040));
    }

    #[test]
    fn a_scale_change_keeps_the_logical_size() {
        // Measured at 1x, now the same screen is 2x: the window stays 1200x760 logical, i.e. twice the pixels.
        let saved = Saved { x: 100, y: 100, w: 1200, h: 760, scale: 1.0, maximized: false };
        let got = restore_rect(&saved, &[screen(0, 0, 3840, 2100, 2.0)]).unwrap();
        assert_eq!((got.w, got.h), (2400, 1520));
    }

    #[test]
    fn nonsense_is_dropped() {
        for saved in [
            Saved { x: 0, y: 0, w: 0, h: 760, scale: 1.0, maximized: false },
            Saved { x: 0, y: 0, w: 1200, h: 760, scale: 0.0, maximized: false },
            Saved { x: 0, y: 0, w: 1200, h: 760, scale: f64::NAN, maximized: false },
            Saved { x: -32000, y: -32000, w: 1200, h: 760, scale: 1.0, maximized: false },
        ] {
            assert_eq!(restore_rect(&saved, &[FHD()]), None, "{saved:?}");
        }
    }

    #[test]
    fn an_old_file_without_the_maximized_flag_still_reads() {
        let saved: Saved = serde_json::from_str(r#"{"x":1,"y":2,"w":1200,"h":760,"scale":1.0}"#).unwrap();
        assert!(!saved.maximized);
    }
}
