//! One line about how the window is drawn on Linux: package, session, WebKit, renderer, driver, cards, and how many
//! starts in a row died before the window settled. It goes into the `perf` event `linux_window` (TELEMETRY.md) and the
//! support report. Nothing here names the person or the computer.

/// Facts the line is made of; reading them is kept apart from wording them.
#[cfg(any(target_os = "linux", test))]
#[derive(Default)]
struct Facts {
    appimage: bool,
    flatpak: bool,
    wayland: bool,
    backend: Option<String>,
    desktop: Option<String>,
    webkit: Option<String>,
    renderer_off: bool,
    shared_memory: bool,
    compositing_off: bool,
    nvidia: Option<String>,
    cards: Vec<String>,
    unopened: u32,
}

/// Keeps a value from the environment to one short word.
#[cfg(any(target_os = "linux", test))]
fn word(value: &str) -> String {
    value.chars().filter(|c| c.is_ascii_alphanumeric() || ".:-_".contains(*c)).take(24).collect()
}

#[cfg(any(target_os = "linux", test))]
fn line(f: &Facts) -> String {
    let package = if f.flatpak { "flatpak" } else if f.appimage { "appimage" } else { "system" };
    // GTK takes Wayland when it is there, unless GDK_BACKEND says otherwise.
    let drawn = match f.backend.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
        Some(b) => word(b),
        None => if f.wayland { "wayland" } else { "x11" }.to_string(),
    };
    let renderer = if f.compositing_off {
        "no-compositing"
    } else if f.renderer_off {
        "off"
    } else if f.shared_memory {
        "shm"
    } else {
        "gpu"
    };
    let mut parts = vec![
        format!("package={package}"),
        format!("session={}", if f.wayland { "wayland" } else { "x11" }),
        format!("backend={drawn}"),
        format!("renderer={renderer}"),
    ];
    let mut add = |key: &str, value: Option<String>| {
        if let Some(v) = value.filter(|v| !v.is_empty()) {
            parts.push(format!("{key}={v}"));
        }
    };
    add("desktop", f.desktop.as_deref().map(word));
    add("webkit", f.webkit.as_deref().map(word));
    add("nvidia", f.nvidia.as_deref().map(word));
    add("cards", Some(f.cards.iter().take(4).map(|c| word(c)).collect::<Vec<_>>().join(",")));
    parts.push(format!("unopened={}", f.unopened));
    parts.join(" ")
}

#[cfg(target_os = "linux")]
mod live {
    use super::Facts;
    use std::sync::atomic::{AtomicU32, Ordering};

    static UNOPENED: AtomicU32 = AtomicU32::new(0);

    fn marker() -> std::path::PathBuf {
        crate::engine::data_dir().join("window-starts")
    }

    /// WebKit dies on its first frames, after the page script has already run: only a window that lives this long counts.
    const SETTLED: std::time::Duration = std::time::Duration::from_secs(15);

    /// The window is about to open. The number is what earlier starts left behind: a window that lives on removes it.
    pub fn opening() {
        let before = std::fs::read_to_string(marker()).ok().and_then(|s| s.trim().parse::<u32>().ok()).unwrap_or(0);
        UNOPENED.store(before, Ordering::SeqCst);
        let _ = std::fs::write(marker(), before.saturating_add(1).to_string());
    }

    /// The page script ran.
    pub fn opened() {
        std::thread::spawn(|| {
            std::thread::sleep(SETTLED);
            forget();
        });
    }

    /// The person closed the launcher, or it lived on: this start was fine.
    pub fn forget() {
        let _ = std::fs::remove_file(marker());
    }

    fn painting_marker() -> std::path::PathBuf {
        crate::engine::data_dir().join("painting-crash")
    }

    pub fn note_painting_crash(version: &str) {
        let _ = std::fs::write(painting_marker(), version);
    }

    pub fn painting_crash() -> Option<String> {
        std::fs::read_to_string(painting_marker()).ok()
    }

    fn set(name: &str) -> Option<String> {
        std::env::var(name).ok().filter(|v| !v.trim().is_empty())
    }

    /// `10de:2504:nvidia` for every card: vendor, model and kernel driver, as the system lists them.
    fn cards() -> Vec<String> {
        let Ok(dir) = std::fs::read_dir("/sys/class/drm") else { return Vec::new() };
        let mut found: Vec<String> = dir
            .flatten()
            .filter(|e| e.file_name().to_str().and_then(|n| n.strip_prefix("card")).is_some_and(|n| n.bytes().all(|b| b.is_ascii_digit())))
            .filter_map(|e| {
                let device = e.path().join("device");
                let id = |file: &str| std::fs::read_to_string(device.join(file)).ok().map(|s| s.trim().trim_start_matches("0x").to_string());
                let driver = std::fs::read_link(device.join("driver")).ok().and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()));
                Some(format!("{}:{}:{}", id("vendor")?, id("device")?, driver.unwrap_or_default()))
            })
            .collect();
        found.sort();
        found.dedup();
        found
    }

    pub fn facts() -> Facts {
        Facts {
            appimage: set("APPIMAGE").is_some(),
            flatpak: crate::engine::is_flatpak(),
            wayland: set("WAYLAND_DISPLAY").is_some(),
            backend: set("GDK_BACKEND"),
            desktop: set("XDG_CURRENT_DESKTOP"),
            webkit: tauri::webview_version().ok(),
            renderer_off: set("WEBKIT_DISABLE_DMABUF_RENDERER").is_some_and(|v| v != "0"),
            shared_memory: set("WEBKIT_DMABUF_RENDERER_FORCE_SHM").is_some_and(|v| v != "0"),
            compositing_off: set("WEBKIT_DISABLE_COMPOSITING_MODE").is_some_and(|v| v != "0"),
            nvidia: std::fs::read_to_string("/sys/module/nvidia/version").ok().map(|s| s.trim().to_string()),
            cards: cards(),
            unopened: UNOPENED.load(Ordering::SeqCst),
        }
    }
}

#[cfg(target_os = "linux")]
pub use live::{forget, note_painting_crash, opened, opening, painting_crash};

/// The line for this machine; `None` everywhere but Linux.
pub fn describe() -> Option<String> {
    #[cfg(target_os = "linux")]
    return Some(line(&live::facts()));
    #[cfg(not(target_os = "linux"))]
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_line_names_package_session_renderer_driver_and_cards() {
        let f = Facts {
            wayland: true,
            desktop: Some("Hyprland".into()),
            webkit: Some("2.54.5".into()),
            shared_memory: true,
            nvidia: Some("565.77".into()),
            cards: vec!["10de:2504:nvidia".into(), "8086:a780:i915".into()],
            unopened: 2,
            ..Facts::default()
        };
        assert_eq!(
            line(&f),
            "package=system session=wayland backend=wayland renderer=shm desktop=Hyprland webkit=2.54.5 nvidia=565.77 cards=10de:2504:nvidia,8086:a780:i915 unopened=2"
        );
    }

    #[test]
    fn an_appimage_moved_to_xwayland_says_so() {
        let f = Facts { appimage: true, wayland: true, backend: Some("x11".into()), shared_memory: true, ..Facts::default() };
        assert_eq!(line(&f), "package=appimage session=wayland backend=x11 renderer=shm unopened=0");
    }

    #[test]
    fn a_renderer_turned_off_is_visible_whoever_did_it() {
        let off = |f: Facts| line(&f).split(' ').find(|p| p.starts_with("renderer=")).map(str::to_string);
        assert_eq!(off(Facts { renderer_off: true, ..Facts::default() }).as_deref(), Some("renderer=off"));
        assert_eq!(off(Facts { compositing_off: true, renderer_off: true, ..Facts::default() }).as_deref(), Some("renderer=no-compositing"));
        assert_eq!(off(Facts::default()).as_deref(), Some("renderer=gpu"));
    }

    #[test]
    fn values_from_the_environment_stay_one_short_word() {
        let f = Facts { desktop: Some("ubuntu:GNOME /home/someone and a long tail of text".into()), ..Facts::default() };
        let said = line(&f);
        assert!(said.contains(" desktop=ubuntu:GNOMEhomesomeonea "), "{said}");
        assert_eq!(said.split(' ').count(), 6, "{said}");
    }
}
