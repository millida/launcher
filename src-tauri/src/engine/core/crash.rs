// Launcher crash reports: writes a panic or a hang into the crashes folder in the launcher data and reads it at the next start.
// The report text has the version, OS, CPU architecture, the place in the code and the stack. No network here.
use serde::Serialize;
use std::path::PathBuf;

use crate::engine::data_dir;

#[derive(Serialize)]
pub struct CrashEntry {
    pub file: String,
    /// "panic" | "freeze" | "page".
    pub kind: String,
    pub message: String,
    pub details: String,
}

pub(crate) fn crash_dir() -> PathBuf {
    data_dir().join("crashes")
}

/// Persists panics to disk so the next launch can report them.
pub fn install_panic_hook(version: String) {
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let dir = crash_dir();
        let _ = std::fs::create_dir_all(&dir);
        let when = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let msg = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "паника без сообщения".to_string());
        let place = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let body = format!(
            "millida-launcher {}\nos: {} {}\nместо: {}\nсообщение: {}\n\n{}",
            version,
            std::env::consts::OS,
            std::env::consts::ARCH,
            place,
            msg,
            std::backtrace::Backtrace::force_capture()
        );
        let _ = std::fs::write(dir.join(format!("crash-{}.log", when)), body);
        #[cfg(windows)]
        if webview_failed_to_open(&msg) {
            webview_failure_box(&msg);
        } else if failed_to_start(&msg) {
            start_failure_box(&msg, &dir);
        }
        prev(info);
    }));
}

/// Tauri builds the window from its config before any of our code runs, and a
/// WebView2 that does not start (runtime missing or broken, its data folder
/// locked, a policy) ends in a panic there. With no console the process just
/// vanished: players saw «the launcher does not open» and wrote that WebView2
/// was installed. Failures of that start are told to the player (WebView2 with
/// its own page); panics once the launcher is up stay in the crash folder.
#[cfg(any(windows, test))]
fn failed_to_start(msg: &str) -> bool {
    msg.starts_with("Failed to setup app") || msg.starts_with("error while running tauri application")
}

#[cfg(any(windows, test))]
fn webview_failed_to_open(msg: &str) -> bool {
    failed_to_start(msg) && msg.to_lowercase().contains("webview")
}

/// One box per process, YES/NO; `true` = the player pressed YES.
#[cfg(windows)]
fn failure_box(text: &str) -> bool {
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_ICONERROR, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
    static SHOWN: AtomicBool = AtomicBool::new(false);
    if SHOWN.swap(true, Ordering::SeqCst) {
        return false;
    }
    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
    let (body, title) = (wide(text), wide("Millida Launcher"));
    let answer = unsafe { MessageBoxW(std::ptr::null_mut(), body.as_ptr(), title.as_ptr(), MB_YESNO | MB_ICONERROR | MB_SETFOREGROUND | MB_TOPMOST) };
    answer == IDYES
}

/// A start that failed without a panic, in the same shape as a panic report: the next page that opens sends it.
fn record_start_failure(prefix: &str, place: &str, step: u32, message: &str, details: &str) {
    let dir = crash_dir();
    let when = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let body = format!(
        "millida-launcher {}\nos: {} {}\nместо: {}\nсообщение: {}\n\n{}",
        env!("MILLIDA_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        place,
        message,
        details
    );
    let written = std::fs::create_dir_all(&dir).and_then(|()| std::fs::write(dir.join(format!("{prefix}{when}-{step}.log")), body));
    if let Err(e) = written {
        eprintln!("[crash] the failed start was not recorded: {e}");
    }
}

#[cfg(windows)]
pub fn record_unopened(done: u32, reason: &str) {
    record_start_failure(
        "crash-",
        "webview_health::recover_unopened",
        done,
        &format!("main window was not created (retry {done}): {reason}"),
        reason,
    );
}

/// The window opened but its page never said it was ready: what the page and WebView2 managed goes along.
pub fn record_page_failure(step: u32, report: &str) {
    let first = report.lines().find(|l| l.starts_with("page error: ")).unwrap_or("no page error was caught");
    record_start_failure(
        PAGE_PREFIX,
        "selfheal: the page did not report ready",
        step,
        &format!("launcher page did not start (step {step}): {first}"),
        report,
    );
}

const PAGE_PREFIX: &str = "page-";

/// The rescue tried a clean profile and a start without the GPU, and the page still did not start. A reinstall puts
/// back the same files, so the box asks for the crash file instead of sending the player to the download page.
#[cfg(windows)]
pub(crate) fn page_failure_box(report: &str) {
    let detail: String = report.chars().take(600).collect();
    let text = [PAGE_FAILED_RU, PAGE_FAILED_EN, detail.as_str()].join("\n\n");
    if failure_box(&text) {
        crate::engine::open_path(&crash_dir().to_string_lossy());
    }
}

#[cfg(windows)]
const PAGE_FAILED_RU: &str = "Лаунчер не смог открыть окно: страница не загрузилась ни с чистым профилем WebView2, ни без видеоускорения.\n\nПереустановка это не исправит. Пришли в поддержку файл из папки отчётов: по нему мы найдём причину.\n\nОткрыть папку отчётов?";
#[cfg(windows)]
const PAGE_FAILED_EN: &str = "The launcher could not open its window: the page did not load with a clean WebView2 profile or without graphics acceleration. Reinstalling will not fix it. Send the file from the crash folder to support so we can find the cause. Open the crash folder?";

#[cfg(windows)]
pub(crate) fn webview_failure_box(msg: &str) {
    let detail: String = msg.chars().take(400).collect();
    // Both languages at once: the page and its translations are exactly what did not start.
    let text = [WEBVIEW_FAILED_RU, WEBVIEW_FAILED_EN, detail.as_str()].join("\n\n");
    if failure_box(&text) {
        let _ = crate::engine::open_external(WEBVIEW2_PAGE);
    }
}

/// Any other failure before the window: the process used to vanish with only a file in the crash folder, and the
/// player saw «nothing happens» (report of 14.11.2026). YES opens that folder for the support chat.
#[cfg(windows)]
fn start_failure_box(msg: &str, dir: &std::path::Path) {
    let detail: String = msg.chars().take(400).collect();
    let text = [START_FAILED_RU, START_FAILED_EN, detail.as_str()].join("\n\n");
    if failure_box(&text) {
        crate::engine::open_path(&dir.to_string_lossy());
    }
}

#[cfg(windows)]
const START_FAILED_RU: &str = "Лаунчер не смог запуститься.\n\nЧто поможет:\n1. Перезагрузи компьютер и запусти лаунчер ещё раз.\n2. Установи Microsoft Visual C++ Redistributable (x64) с сайта Microsoft.\n3. Не помогло — пришли в поддержку файл из папки отчётов.\n\nОткрыть папку отчётов?";
#[cfg(windows)]
const START_FAILED_EN: &str = "The launcher could not start. Restart the computer and try again; if it repeats, send the file from the crash folder to support. Open the crash folder?";

#[cfg(windows)]
const WEBVIEW2_PAGE: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";
#[cfg(windows)]
const WEBVIEW_FAILED_RU: &str = "Лаунчер не смог открыть окно: не запустился компонент Microsoft WebView2.\n\nЧто поможет:\n1. Перезагрузи компьютер и запусти лаунчер ещё раз.\n2. Переустанови WebView2 Runtime с сайта Microsoft.\n\nОткрыть страницу загрузки WebView2?";
#[cfg(windows)]
const WEBVIEW_FAILED_EN: &str = "The launcher could not open its window: Microsoft WebView2 did not start. Restart the computer or reinstall the WebView2 Runtime. Open the download page?";

/// A frozen interface leaves no other trace: the process is alive and nothing
/// panics, so the freeze is written where the next launch already looks. It is
/// written the moment the threshold is crossed (the player may kill the window
/// next) and rewritten under the same stamp once the thread answers, with the
/// full length. Returns the stamp to pass back for that rewrite.
pub fn record_freeze(stamp: u64, stalled: std::time::Duration, recovered: bool) -> u64 {
    let stamp = if stamp == 0 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    } else {
        stamp
    };
    let dir = crash_dir();
    if std::fs::create_dir_all(&dir).is_err() {
        return stamp;
    }
    let body = format!(
        "millida-launcher {}\nos: {} {}\nместо: главный поток\nсообщение: интерфейс не отвечал {} с\nитог: {}\n",
        env!("MILLIDA_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        stalled.as_secs(),
        if recovered { "отвис сам" } else { "висел на момент записи" },
    );
    let _ = std::fs::write(dir.join(format!("{}{}.log", FREEZE_PREFIX, stamp)), body);
    stamp
}

const FREEZE_PREFIX: &str = "freeze-";

/// "freeze" for a hung UI thread, "panic" for everything else. A freeze is not
/// a crash: the launcher kept running, and reporting it as RustPanic mixed the
/// two in one list.
fn entry_kind(file: &str) -> &'static str {
    if file.starts_with(FREEZE_PREFIX) {
        "freeze"
    } else if file.starts_with(PAGE_PREFIX) {
        "page"
    } else {
        "panic"
    }
}

pub fn read_crashes() -> Vec<CrashEntry> {
    let mut out = vec![];
    let Ok(rd) = std::fs::read_dir(crash_dir()) else { return out };
    for e in rd.flatten() {
        let p = e.path();
        if p.extension().map(|x| x != "log").unwrap_or(true) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&p) else { continue };
        let message = text
            .lines()
            .find(|l| l.starts_with("сообщение: "))
            .map(|l| l.trim_start_matches("сообщение: ").to_string())
            .unwrap_or_else(|| "паника лаунчера".to_string());
        let file = p.file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
        out.push(CrashEntry {
            kind: entry_kind(&file).to_string(),
            file,
            message,
            details: text.chars().take(4000).collect(),
        });
    }
    out
}

pub fn clear_crashes() {
    // Cleans our own crashes folder when the user asks.
    let _ = std::fs::remove_dir_all(crash_dir());
}

#[cfg(test)]
mod tests {
    use super::{entry_kind, failed_to_start, webview_failed_to_open};

    #[test]
    fn a_freeze_is_not_reported_as_a_panic() {
        assert_eq!(entry_kind("freeze-1790329325.log"), "freeze");
        assert_eq!(entry_kind("crash-1790329325.log"), "panic");
        assert_eq!(entry_kind("page-1790329325-0.log"), "page", "страница, что не открылась, — не паника ядра: иначе её не отличить в отчётах");
    }

    #[test]
    fn only_a_webview_that_did_not_open_the_window_asks_the_player() {
        let cases = [
            ("Failed to setup app: error encountered during setup hook: WebView2 error: WindowsError(0x80070005)", true),
            ("error while running tauri application: Runtime(CreateWebview(WebView2Error(...)))", true),
            ("Failed to setup app: error encountered during setup hook: tray icon", false),
            ("called `Option::unwrap()` on a `None` value in webview_health", false),
        ];
        for (msg, want) in cases {
            assert_eq!(webview_failed_to_open(msg), want, "{msg}");
        }
    }

    #[test]
    fn any_failure_before_the_window_is_told_and_a_later_panic_is_not() {
        let cases = [
            ("Failed to setup app: error encountered during setup hook: tray icon", true),
            ("error while running tauri application: Runtime(CreateWindow)", true),
            ("called `Option::unwrap()` on a `None` value in webview_health", false),
        ];
        for (msg, want) in cases {
            assert_eq!(failed_to_start(msg), want, "{msg}");
        }
    }
}
