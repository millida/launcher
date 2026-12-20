// The addresses of the Millida API in order of preference. One of them can lie under a DDoS while the other
// answers: the list is the single place to add a third address. The account token goes only to addresses of
// this list (`alternates` never produces anything else), so every caller that adds it stays inside it.
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Order of attempts. A new address is one more line here (and in `connect-src` of tauri.conf.json).
pub(crate) const API_ORIGINS: [&str; 2] = ["https://api.millida.net", "https://api.millida.trade"];

/// How long the connection to one address may take before the next one is tried.
pub(crate) const API_CONNECT: Duration = Duration::from_secs(5);

/// An address that had to take over is kept this long, then the first one is asked again.
pub(crate) const REMEMBER: Duration = Duration::from_secs(10 * 60);

/// The wait of one attempt that is not the last: the next address must still fit in the caller's patience.
pub(crate) const FIRST_ATTEMPT: Duration = Duration::from_secs(8);

static TAKEN_OVER: Mutex<Option<(usize, Instant)>> = Mutex::new(None);

/// Statuses that mean "this address did not reach the service": the shield or the edge in front of it failed.
pub(crate) fn failover_status(status: u16) -> bool {
    matches!(status, 502 | 503 | 504 | 521..=523)
}

/// The origin of the list `url` starts with, and the rest of the address after it. A look-alike
/// (`api.millida.net.evil.example`, `api.millida.net@evil.example`) is not an origin of the list.
fn split_origin(url: &str) -> Option<(usize, &str)> {
    API_ORIGINS.iter().enumerate().find_map(|(i, origin)| {
        let rest = url.strip_prefix(origin)?;
        matches!(rest.chars().next(), None | Some('/' | '?' | '#')).then_some((i, rest))
    })
}

/// Whether the address is one of ours: only such an address may receive the account token.
pub(crate) fn is_api_url(url: &str) -> bool {
    split_origin(url).is_some()
}

/// The part after `/v2` for an address of ours on any origin of the list.
pub(crate) fn route_of(url: &str) -> Option<&str> {
    split_origin(url)?.1.strip_prefix("/v2")
}

fn active_at(now: Instant, memory: Option<(usize, Instant)>) -> usize {
    memory.filter(|(_, since)| now.saturating_duration_since(*since) < REMEMBER).map_or(0, |(i, _)| i)
}

fn active() -> usize {
    active_at(Instant::now(), *TAKEN_OVER.lock().unwrap_or_else(|e| e.into_inner()))
}

/// Which origin is first in line now.
pub(crate) fn active_is_first() -> bool {
    active() == 0
}

/// The same address on every origin of the list, the remembered one first. An address outside the list stays alone.
pub(crate) fn alternates_at(url: &str, first: usize) -> Vec<String> {
    let Some((_, rest)) = split_origin(url) else { return vec![url.to_string()] };
    let head = first.min(API_ORIGINS.len() - 1);
    let mut order: Vec<usize> = vec![head];
    order.extend((0..API_ORIGINS.len()).filter(|i| *i != head));
    order.into_iter().map(|i| format!("{}{}", API_ORIGINS[i], rest)).collect()
}

pub(crate) fn alternates(url: &str) -> Vec<String> {
    alternates_at(url, active())
}

/// Remembers the origin that answered when it is not the one already first in line. A success of the one in
/// line changes nothing: the memory must run out so that the first address is tried again.
pub(crate) fn note_success_at(url: &str, now: Instant, memory: &mut Option<(usize, Instant)>) {
    let Some((i, _)) = split_origin(url) else { return };
    if active_at(now, *memory) != i {
        *memory = Some((i, now));
    }
}

pub(crate) fn note_success(url: &str) {
    note_success_at(url, Instant::now(), &mut TAKEN_OVER.lock().unwrap_or_else(|e| e.into_inner()));
}

/// An error text of the core's own form («404 Not Found от <url>», «нет связи — <url>»): only a network failure and
/// the statuses of `failover_status` give way to the next address; any other status is the service's own answer.
pub(crate) fn failover_error(err: &str) -> bool {
    let digits: String = err.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.len() == 3 && err[3..].starts_with(' ') {
        return digits.parse().is_ok_and(failover_status);
    }
    true
}

/// Sends one request to each address in turn: the next one only after a network failure or `failover_status`.
/// `build` gets the address and returns the request for it, so the token is added per address of the list.
pub(crate) async fn send_over<F>(targets: Vec<String>, mut build: F) -> Result<reqwest::Response, reqwest::Error>
where
    F: FnMut(&str) -> reqwest::RequestBuilder,
{
    let last = targets.len().saturating_sub(1);
    let mut targets = targets.into_iter().enumerate();
    loop {
        let Some((n, target)) = targets.next() else { unreachable!("alternates are never empty") };
        match build(&target).send().await {
            Ok(r) if n < last && failover_status(r.status().as_u16()) => {}
            Ok(r) => {
                if !failover_status(r.status().as_u16()) {
                    note_success(&target);
                }
                return Ok(r);
            }
            Err(e) if n < last && !e.is_builder() => {}
            Err(e) => return Err(e),
        }
    }
}

pub(crate) async fn send_failover<F>(url: &str, build: F) -> Result<reqwest::Response, reqwest::Error>
where
    F: FnMut(&str) -> reqwest::RequestBuilder,
{
    send_over(alternates(url), build).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[test]
    fn list_has_both_addresses_in_order() {
        assert_eq!(API_ORIGINS, ["https://api.millida.net", "https://api.millida.trade"]);
        assert_eq!(
            alternates_at("https://api.millida.net/v2/x?a=1", 0),
            ["https://api.millida.net/v2/x?a=1", "https://api.millida.trade/v2/x?a=1"]
        );
    }

    #[test]
    fn remembered_address_goes_first_and_the_second_origin_is_recognised() {
        assert_eq!(
            alternates_at("https://api.millida.trade/v3/y", 1),
            ["https://api.millida.trade/v3/y", "https://api.millida.net/v3/y"]
        );
        assert_eq!(route_of("https://api.millida.trade/v2/launcher/mr/a"), Some("/launcher/mr/a"));
        assert!(is_api_url("https://api.millida.trade/v2/x"));
    }

    /// The token is added only for addresses `alternates` returns: nothing outside the list gets in.
    #[test]
    fn foreign_addresses_are_never_ours_and_never_gain_an_alternate() {
        for foreign in [
            "https://evil.example/v2/x",
            "https://api.millida.net.evil.example/v2/x",
            "https://api.millida.net@evil.example/v2/x",
            "https://api.millida.trade.evil.example/",
            "http://api.millida.trade/v2/x",
            "https://api.millida.tradeX/v2/x",
            "https://millida.trade/v2/x",
        ] {
            assert!(!is_api_url(foreign), "{foreign}");
            assert_eq!(alternates_at(foreign, 1), [foreign], "{foreign}");
        }
    }

    #[test]
    fn only_network_errors_and_shield_statuses_switch() {
        for s in [502, 503, 504, 521, 522, 523] {
            assert!(failover_status(s), "{s}");
        }
        for s in [200, 301, 400, 401, 403, 404, 429, 500, 501, 520, 524] {
            assert!(!failover_status(s), "{s}");
        }
        assert!(failover_error("503 Service Unavailable от https://api.millida.net/v2/x"));
        assert!(failover_error("нет связи — https://api.millida.net/v2/x"));
        assert!(failover_error("ответ оборвался: x — https://api.millida.net/v2/x"));
        assert!(!failover_error("404 Not Found от https://api.millida.net/v2/x"));
        assert!(!failover_error("500 Internal Server Error от https://api.millida.net/v2/x"));
        assert!(!failover_error("429 Too Many Requests от https://api.millida.net/v2/x"));
    }

    #[test]
    fn a_taken_over_address_is_kept_for_ten_minutes() {
        let t0 = Instant::now();
        let mut memory = None;
        assert_eq!(active_at(t0, memory), 0);
        note_success_at("https://api.millida.trade/v2/x", t0, &mut memory);
        assert_eq!(active_at(t0 + Duration::from_secs(599), memory), 1, "kept");
        assert_eq!(active_at(t0 + REMEMBER, memory), 0, "the first address is asked again");
        // A success of the address already in line must not extend the memory.
        note_success_at("https://api.millida.trade/v2/y", t0 + Duration::from_secs(500), &mut memory);
        assert_eq!(active_at(t0 + REMEMBER, memory), 0);
        // The first address answering again takes its place back at once.
        note_success_at("https://api.millida.net/v2/z", t0 + Duration::from_secs(10), &mut memory);
        assert_eq!(active_at(t0 + Duration::from_secs(11), memory), 0);
        // Addresses outside the list are not remembered.
        let mut other = None;
        note_success_at("https://example.com/v2/x", t0, &mut other);
        assert!(other.is_none());
    }

    /// A one-answer-per-connection server on a free port; returns its address and a counter of requests.
    async fn server(status: u16) -> (String, Arc<AtomicUsize>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = format!("http://{}", listener.local_addr().unwrap());
        let hits = Arc::new(AtomicUsize::new(0));
        let seen = hits.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                seen.fetch_add(1, Ordering::SeqCst);
                let mut buf = [0u8; 2048];
                let _ = sock.read(&mut buf).await;
                let reply = format!("HTTP/1.1 {status} X\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
                let _ = sock.write_all(reply.as_bytes()).await;
            }
        });
        (addr, hits)
    }

    /// A port nothing listens on and no test can take: binding port 0 hands out ephemeral ports only.
    /// A freed ephemeral port could be taken by a server of a test running alongside, which then
    /// answered for the «dead» address (flaky CI 14.12.2026: 401 instead of 503, two hits instead of one).
    async fn dead_address() -> String {
        "http://127.0.0.1:1".to_string()
    }

    async fn status_of(targets: Vec<String>) -> Result<u16, ()> {
        let c = reqwest::Client::new();
        send_over(targets, |t| c.get(format!("{t}/ping"))).await.map(|r| r.status().as_u16()).map_err(|_| ())
    }

    #[tokio::test]
    async fn dead_first_address_sends_the_request_to_the_second() {
        let (second, hits) = server(200).await;
        assert_eq!(status_of(vec![dead_address().await, second]).await, Ok(200));
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn shield_503_on_the_first_address_goes_to_the_second() {
        let (first, first_hits) = server(503).await;
        let (second, second_hits) = server(200).await;
        assert_eq!(status_of(vec![first, second]).await, Ok(200));
        assert_eq!((first_hits.load(Ordering::SeqCst), second_hits.load(Ordering::SeqCst)), (1, 1));
    }

    #[tokio::test]
    async fn client_errors_and_plain_500_stay_on_the_first_address() {
        for status in [400, 401, 403, 404, 429, 500] {
            let (first, first_hits) = server(status).await;
            let (second, second_hits) = server(200).await;
            assert_eq!(status_of(vec![first, second]).await, Ok(status));
            assert_eq!((first_hits.load(Ordering::SeqCst), second_hits.load(Ordering::SeqCst)), (1, 0), "{status}");
        }
    }

    #[tokio::test]
    async fn the_last_address_returns_its_own_failure() {
        let (only, _) = server(503).await;
        assert_eq!(status_of(vec![dead_address().await, only]).await, Ok(503));
        assert_eq!(status_of(vec![dead_address().await, dead_address().await]).await, Err(()));
    }
}
