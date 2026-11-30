// Whether our API answers at all, so the webview can let a player without a Millida session play
// without signing in while the service is down. One GET without a token to the liveness address of
// the API, which touches no database; while it stays silent, one DNS-over-HTTPS question to the
// public resolvers the launcher already uses (doh.rs) tells an outage of ours from no internet.
use crate::engine::*;
use futures::future::{BoxFuture, FutureExt as _, Shared};
use futures::StreamExt as _;
use std::future::Future;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const PROBE_PATH: &str = "/healthz";
/// One silence can be a lost packet; three over five seconds are an outage.
const PROBE_STARTS: [Duration; 3] = [Duration::ZERO, Duration::from_secs(2), Duration::from_secs(5)];
const PROBE_LIMIT: Duration = Duration::from_secs(4);
const CHECK_DEADLINE: Duration = Duration::from_secs(8);
/// The internet is asked only once our API has kept silent this long.
const INTERNET_AFTER: Duration = Duration::from_secs(2);
const KEEP: Duration = Duration::from_secs(10);
/// A body longer than this already proves the server answers.
const BODY_ENOUGH: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ApiVerdict {
    Up,
    Down,
    Offline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Reachability {
    pub verdict: ApiVerdict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Probe {
    /// A whole answer with this status.
    Answered(u16),
    /// No answer: the network, a refused or hung connection, a body that never came.
    Silent,
}

/// Any answer below 500 means the service is there: a 4xx or a 429 is a word from it, and the
/// shield's 403 stands in front of a live service. Only a 5xx and silence count, so the sign-in
/// bypass never opens while the service answers.
fn alive(probe: Probe) -> bool {
    matches!(probe, Probe::Answered(status) if status < 500)
}

fn verdict(api_alive: bool, internet: bool) -> ApiVerdict {
    match (api_alive, internet) {
        (true, _) => ApiVerdict::Up,
        (false, true) => ApiVerdict::Down,
        (false, false) => ApiVerdict::Offline,
    }
}

/// The whole answer counts, body included: headers followed by silence are no answer.
async fn probe_within(url: &str, limit: Duration) -> Probe {
    let probe = tokio::time::timeout(limit, probe_once(url)).await.unwrap_or(Probe::Silent);
    if probe == Probe::Silent {
        edge_failure(url);
    }
    probe
}

async fn probe_once(url: &str) -> Probe {
    let Ok(mut res) = client().get(url).send().await else { return Probe::Silent };
    let status = res.status().as_u16();
    if status >= 500 {
        return Probe::Answered(status);
    }
    let mut read = 0usize;
    loop {
        match res.chunk().await {
            Ok(Some(piece)) => {
                read += piece.len();
                if read > BODY_ENOUGH {
                    return Probe::Answered(status);
                }
            }
            Ok(None) => return Probe::Answered(status),
            Err(_) => return Probe::Silent,
        }
    }
}

/// True as soon as one probe hears the service; false when every probe stayed silent or got a 5xx.
async fn api_alive_at(url: &str, starts: &[Duration], limit: Duration, deadline: Duration) -> bool {
    let began = tokio::time::Instant::now();
    let mut probes: futures::stream::FuturesUnordered<_> = starts
        .iter()
        .map(|&at| async move {
            tokio::time::sleep_until(began + at).await;
            alive(probe_within(url, limit.min(deadline.saturating_sub(at))).await)
        })
        .collect();
    while let Some(answered) = probes.next().await {
        if answered {
            return true;
        }
    }
    false
}

/// A service that answers settles it at once, with no question to anyone else.
async fn judge(api: impl Future<Output = bool>, internet: impl Future<Output = bool>) -> ApiVerdict {
    tokio::pin!(api);
    let later = async {
        tokio::time::sleep(INTERNET_AFTER).await;
        internet.await
    };
    tokio::pin!(later);
    let mut net = None;
    let api_alive = loop {
        tokio::select! {
            up = &mut api => break up,
            answered = &mut later, if net.is_none() => net = Some(answered),
        }
    };
    if api_alive {
        return ApiVerdict::Up;
    }
    let internet = match net {
        Some(answered) => answered,
        None => later.await,
    };
    verdict(false, internet)
}

async fn check() -> ApiVerdict {
    let url = format!("{}{}", MILLIDA_API, PROBE_PATH);
    judge(api_alive_at(&url, &PROBE_STARTS, PROBE_LIMIT, CHECK_DEADLINE), internet_answers()).await
}

type Flight = Shared<BoxFuture<'static, ApiVerdict>>;

struct Board {
    last: Option<(Instant, ApiVerdict)>,
    flight: Option<Flight>,
}

static BOARD: Mutex<Board> = Mutex::new(Board { last: None, flight: None });

/// Callers at the same moment share one check, and its verdict stands for a few seconds: the
/// page may ask from several places, and every launcher asking at once is what a dead service
/// least needs.
pub async fn api_reachability() -> Reachability {
    let flight = {
        let mut board = BOARD.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, verdict)) = board.last.filter(|(at, _)| at.elapsed() < KEEP) {
            return Reachability { verdict };
        }
        board.flight.get_or_insert_with(start_flight).clone()
    };
    Reachability { verdict: flight.await }
}

fn start_flight() -> Flight {
    let task = tauri::async_runtime::spawn(check());
    async move {
        // A check that broke proves no outage: the bypass stays shut.
        let verdict = task.await.unwrap_or(ApiVerdict::Up);
        let mut board = BOARD.lock().unwrap_or_else(|e| e.into_inner());
        board.last = Some((Instant::now(), verdict));
        board.flight = None;
        verdict
    }
    .boxed()
    .shared()
}

/// The production schedule against a server of the test's own, with the internet answer given.
#[cfg(test)]
pub(crate) async fn api_verdict_at(url: &str, internet: bool) -> ApiVerdict {
    judge(api_alive_at(url, &PROBE_STARTS, PROBE_LIMIT, CHECK_DEADLINE), async move { internet }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    #[test]
    fn only_a_5xx_or_silence_counts_as_down() {
        // (what one probe got, the service is there, why this case is pinned)
        let cases: [(Probe, bool, &str); 9] = [
            (Probe::Answered(200), true, "the liveness address answered"),
            (Probe::Answered(304), true, "any answer of ours is a live service"),
            (Probe::Answered(401), true, "a refusal is a word from the service"),
            (Probe::Answered(403), true, "the shield's 403 stands in front of a live service: the bypass must stay shut"),
            (Probe::Answered(404), true, "a moved address still proves the service answers"),
            (Probe::Answered(429), true, "a rate limit is the service asking to wait, not an outage"),
            (Probe::Answered(500), false, "the service failing is an outage"),
            (Probe::Answered(503), false, "a draining or overloaded service is an outage"),
            (Probe::Silent, false, "no answer at all: a refused, hung or timed-out connection"),
        ];
        for (probe, want, why) in cases {
            assert_eq!(alive(probe), want, "{probe:?}: {why}");
        }
    }

    #[test]
    fn the_verdict_tells_an_outage_from_no_internet() {
        // (our API answered, the public resolvers answered, verdict, why this case is pinned)
        let cases: [(bool, bool, ApiVerdict, &str); 4] = [
            (true, true, ApiVerdict::Up, "the service answers"),
            (true, false, ApiVerdict::Up, "an answer of ours outweighs a failed neutral probe: the bypass stays shut"),
            (false, true, ApiVerdict::Down, "the internet works and our service does not"),
            (false, false, ApiVerdict::Offline, "nothing answers at all"),
        ];
        for (api, internet, want, why) in cases {
            assert_eq!(verdict(api, internet), want, "{why}");
        }
        let text = serde_json::to_value(Reachability { verdict: ApiVerdict::Offline }).unwrap_or_default();
        assert_eq!(text, serde_json::json!({ "verdict": "offline" }), "the webview reads exactly this shape");
    }

    #[tokio::test]
    async fn an_answering_service_asks_nobody_else() {
        let asked = Arc::new(AtomicBool::new(false));
        let flag = asked.clone();
        let started = std::time::Instant::now();
        let got = judge(async { true }, async move {
            flag.store(true, Ordering::SeqCst);
            true
        })
        .await;
        assert_eq!(got, ApiVerdict::Up);
        assert!(started.elapsed() < INTERNET_AFTER, "an answer settles the check at once");
        assert!(!asked.load(Ordering::SeqCst), "the public resolvers are asked only while our API is silent");
    }

    #[tokio::test]
    async fn a_silent_service_is_told_apart_from_no_internet() {
        let down = judge(async { false }, async { true }).await;
        assert_eq!(down, ApiVerdict::Down, "the neutral probe answered");
        let offline = judge(async { false }, async { false }).await;
        assert_eq!(offline, ApiVerdict::Offline, "the neutral probe did not answer either");
    }

    async fn serve_status(status: u16) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let url = format!("http://{}/v2/healthz", listener.local_addr().expect("addr"));
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                tokio::spawn(async move {
                    let mut buf = [0u8; 2048];
                    let _ = sock.read(&mut buf).await;
                    let reply = format!("HTTP/1.1 {status} Shield\r\nContent-Length: 2\r\nConnection: close\r\n\r\nno");
                    let _ = sock.write_all(reply.as_bytes()).await;
                    let _ = sock.shutdown().await;
                });
            }
        });
        url
    }

    #[tokio::test]
    async fn the_shield_answering_403_keeps_the_bypass_shut() {
        let url = serve_status(403).await;
        let started = std::time::Instant::now();
        assert_eq!(api_verdict_at(&url, true).await, ApiVerdict::Up, "a 403 of the shield is a live service");
        assert!(started.elapsed() < Duration::from_secs(2), "the first answer settles it");
    }
}
