// The WebCaptcha ticket of the current minute for requests to /v3. A hidden window of its own solves it:
// it lives apart from the launcher window, so tickets keep coming while the launcher sits in the tray or
// steps aside for the game, and nothing is ever shown to the player. That window loads our solver page and
// has no IPC at all (no capability names it); the page reports each ticket by navigating to the report
// path, and the core reads the address and cancels the navigation. The solver runs only while the server
// routes this launcher to /v3; a request never waits for it: without a fresh ticket it goes to /v2.
use std::sync::{LazyLock, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::{watch, Notify};

use super::{api_v3, wait_api_v3};

pub const CAPTCHA_HEADER: &str = "X-Captcha-Token";
pub const CAPTCHA_TICKET_MAX: usize = 4096;
/// The refusal code of /v3 for a missing, spent or expired ticket.
pub const CAPTCHA_REFUSED_CODE: &str = "CAPTCHA_REQUIRED";
/// The refusal code of /v3 while its captcha keys are not set.
pub const CAPTCHA_UNCONFIGURED_CODE: &str = "CAPTCHA_UNCONFIGURED";

const SOLVER_LABEL: &str = "captcha";
const SOLVER_URL: &str = "https://api.millida.net/v3/captcha/solver";
const SOLVER_HOST: &str = "api.millida.net";
const SOLVER_PATH: &str = "/v3/captcha/solver";
const REPORT_PATH: &str = "/v3/captcha/ticket";
const SOLVE_CALL: &str = "window.__millidaSolve&&window.__millidaSolve()";

const ROTATE_EVERY: Duration = Duration::from_secs(60);
const SOLVE_WAIT: Duration = Duration::from_secs(60);
const RETRY_AFTER_FAILURE: Duration = Duration::from_secs(60);
/// The server keeps a verified ticket good for three minutes; one is never sent older than this.
const TICKET_FRESH_FOR: Duration = Duration::from_secs(150);

#[derive(Clone)]
struct Held {
    ticket: String,
    at: Instant,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static TICKET: OnceLock<watch::Sender<Option<Held>>> = OnceLock::new();
static SOLVE_NOW: LazyLock<Notify> = LazyLock::new(Notify::new);

fn channel() -> &'static watch::Sender<Option<Held>> {
    TICKET.get_or_init(|| watch::channel(None).0)
}

/// A ticket comes from a page of third-party code, so it goes into a header only as one bounded token of
/// URL-safe characters: anything else could split the header or smuggle another one.
pub fn captcha_ticket_header(raw: &str) -> Result<&str, String> {
    let ticket = raw.trim();
    let shaped = !ticket.is_empty()
        && ticket.len() <= CAPTCHA_TICKET_MAX
        && ticket.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '~' | '+' | '/' | '=' | ':'));
    if shaped { Ok(ticket) } else { Err("bad captcha".into()) }
}

fn fresh(held: &Option<Held>) -> Option<String> {
    held.as_ref().filter(|h| h.at.elapsed() < TICKET_FRESH_FOR).map(|h| h.ticket.clone())
}

/// The fresh ticket for a request to /v3, or None at once (a solve is asked for): the request then goes to
/// /v2 instead of waiting, so a slow or broken captcha never holds the player.
pub fn captcha_ticket_ready() -> Option<String> {
    let ticket = fresh(&channel().borrow());
    if ticket.is_none() {
        SOLVE_NOW.notify_one();
    }
    ticket
}

/// The server refused this ticket: it is dropped so no other request carries it, and a new solve starts.
pub fn captcha_ticket_refused(spent: &str) {
    channel().send_if_modified(|held| {
        if held.as_ref().is_some_and(|h| h.ticket == spent) {
            *held = None;
            true
        } else {
            false
        }
    });
    SOLVE_NOW.notify_one();
}

fn accept_ticket(raw: &str) {
    let Ok(ticket) = captcha_ticket_header(raw) else {
        eprintln!("[captcha] the solver reported a malformed ticket ({} chars)", raw.len());
        return;
    };
    channel().send_replace(Some(Held { ticket: ticket.to_string(), at: Instant::now() }));
}

fn is_solver_page(url: &url::Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some(SOLVER_HOST) && url.path() == SOLVER_PATH
}

fn is_report(url: &url::Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some(SOLVER_HOST) && url.path() == REPORT_PATH
}

/// The solver window may stay on its page and report; any other navigation is refused.
fn on_solver_navigation(url: &url::Url) -> bool {
    if is_report(url) {
        for (key, value) in url.query_pairs() {
            match key.as_ref() {
                "t" => accept_ticket(&value),
                "e" => eprintln!("[captcha] the solver failed: {}", value.chars().take(200).collect::<String>()),
                _ => {}
            }
        }
        return false;
    }
    is_solver_page(url)
}

fn solver_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(SOLVER_LABEL) {
        return Ok(w);
    }
    let url = url::Url::parse(SOLVER_URL).map_err(|e| e.to_string())?;
    WebviewWindowBuilder::new(app, SOLVER_LABEL, WebviewUrl::External(url))
        .title("Millida")
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .inner_size(320.0, 240.0)
        .on_navigation(on_solver_navigation)
        .build()
        .map_err(|e| e.to_string())
}

fn close_solver(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(SOLVER_LABEL) {
        if let Err(e) = w.destroy() {
            eprintln!("[captcha] the solver window was not closed: {e}");
        }
    }
}

async fn solve_once(app: &AppHandle) -> bool {
    let mut rx = channel().subscribe();
    rx.borrow_and_update();
    let window = match solver_window(app) {
        Ok(w) => w,
        Err(e) => {
            eprintln!("[captcha] the solver window was not built: {e}");
            return false;
        }
    };
    // A freshly built page solves on load by itself; the call covers every later round.
    if let Err(e) = window.eval(SOLVE_CALL) {
        eprintln!("[captcha] the solver was not asked: {e}");
    }
    let got = tokio::time::timeout(SOLVE_WAIT, rx.wait_for(|held| fresh(held).is_some())).await;
    matches!(got, Ok(Ok(_)))
}

/// While the server routes this launcher to /v3: one solve a minute, and at once when a request finds no
/// fresh ticket. Routed back to /v2: the window is closed and the ticket forgotten until the next switch.
/// A solver that brought nothing is rebuilt: its page may have come from a broken edge answer.
pub fn start_captcha_solver(app: &AppHandle) {
    if APP.set(app.clone()).is_err() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            if !api_v3() {
                close_solver(&app);
                channel().send_replace(None);
                wait_api_v3(true).await;
                continue;
            }
            let pause = if solve_once(&app).await {
                ROTATE_EVERY
            } else {
                close_solver(&app);
                RETRY_AFTER_FAILURE
            };
            tokio::select! {
                _ = tokio::time::sleep(pause) => {}
                _ = SOLVE_NOW.notified() => {}
                _ = wait_api_v3(false) => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_single_token_captcha_ticket_reaches_the_header() {
        let overlong = "a".repeat(CAPTCHA_TICKET_MAX + 1);
        let longest = "a".repeat(CAPTCHA_TICKET_MAX);
        type Case<'a> = (&'a str, Option<&'a str>, &'a str);
        let cases: [Case; 7] = [
            ("rtc_92a1~e1f3.07ae", Some("rtc_92a1~e1f3.07ae"), "a signed ticket passes as the widget gave it"),
            ("  abc==  ", Some("abc=="), "surrounding spaces are not part of the ticket"),
            (longest.as_str(), Some(longest.as_str()), "a ticket at the size limit still passes"),
            ("", None, "an empty ticket means the check did not finish; the server must not see a blank header"),
            ("abc\r\nX-Evil: 1", None, "a page value must never become a header of its own"),
            ("abc def", None, "a space is never part of a ticket"),
            (overlong.as_str(), None, "an overlong value is refused"),
        ];
        for (input, want, why) in cases {
            assert_eq!(captcha_ticket_header(input).ok(), want, "{:?}: {}", input, why);
        }
    }

    #[test]
    fn a_stale_ticket_is_never_sent() {
        let now = Some(Held { ticket: "t".into(), at: Instant::now() });
        assert_eq!(fresh(&now).as_deref(), Some("t"), "a ticket of this minute goes out");
        if let Some(at) = Instant::now().checked_sub(TICKET_FRESH_FOR + Duration::from_secs(1)) {
            let stale = Some(Held { ticket: "t".into(), at });
            assert_eq!(fresh(&stale), None, "past its window the server would refuse it and the request would be lost");
        }
        assert_eq!(fresh(&None), None, "no ticket yet means none is sent");
    }

    #[test]
    fn the_solver_window_goes_nowhere_but_its_page() {
        let cases: &[(&str, bool, &str)] = &[
            ("https://api.millida.net/v3/captcha/solver", true, "its own page loads"),
            ("https://api.millida.net/v3/captcha/ticket?t=abc", false, "a report is read and cancelled, the page stays"),
            ("https://api.millida.net/v2/friends", false, "no other API page opens in a window without IPC rules of its own"),
            ("https://evil.example/v3/captcha/solver", false, "a third-party script cannot lead the window elsewhere"),
            ("http://api.millida.net/v3/captcha/solver", false, "never over plain HTTP"),
        ];
        for (u, allowed, why) in cases {
            assert_eq!(on_solver_navigation(&url::Url::parse(u).unwrap()), *allowed, "{u}: {why}");
        }
    }
}
