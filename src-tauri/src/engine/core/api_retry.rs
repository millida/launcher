// What the core may send to our API beyond the call itself: a hedge of a slow read, a repeat after a dropped
// connection, a retry of a failed JSON call, and the pause of a beat that failed. No network here.
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

/// Spare attempts are paid from a bucket, the way gRPC throttles retries: every answer refills a fifth of a token,
/// every failure and every spare attempt takes a whole one, and spares stop below half. A slow but answering API gets
/// at most one spare per five calls; a failing one gets none, so an outage is never multiplied by the launchers.
/// A fifth rather than gRPC's tenth because the shield in front of the API hangs up to one connection in six, and
/// the hedge is what answers those.
/// Counted in thousandths of a token: whole numbers keep the threshold exact over millions of calls.
const TOKEN: u32 = 1000;
const TOKENS_MAX: u32 = 10 * TOKEN;
const REFILL_PER_ANSWER: u32 = TOKEN / 5;
const SPARE_ABOVE: u32 = TOKENS_MAX / 2;

/// Clients told the same Retry-After in the same second would otherwise all come back together.
const RETRY_AFTER_SPREAD: f64 = 0.2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ApiOutcome {
    Answered,
    Trouble,
}

/// A 5xx, a 429 and a 408 are the service failing or asking to slow down; no status means no answer at all.
pub(crate) fn outcome_of(status: Option<u16>) -> ApiOutcome {
    match status {
        Some(code) if code >= 500 || code == 429 || code == 408 => ApiOutcome::Trouble,
        Some(_) => ApiOutcome::Answered,
        None => ApiOutcome::Trouble,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Budget {
    tokens: u32,
}

impl Budget {
    pub(crate) const fn full() -> Self {
        Budget { tokens: TOKENS_MAX }
    }

    pub(crate) fn note(&mut self, outcome: ApiOutcome) {
        self.tokens = match outcome {
            ApiOutcome::Answered => self.tokens.saturating_add(REFILL_PER_ANSWER).min(TOKENS_MAX),
            ApiOutcome::Trouble => self.tokens.saturating_sub(TOKEN),
        };
    }

    /// Paid at once, so a run of hedges on a slow API drains the bucket by itself.
    pub(crate) fn spend(&mut self) -> bool {
        if self.tokens <= SPARE_ABOVE {
            return false;
        }
        self.tokens -= TOKEN;
        true
    }
}

static API: Mutex<Budget> = Mutex::new(Budget::full());

fn api() -> MutexGuard<'static, Budget> {
    API.lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) fn note_api(outcome: ApiOutcome) {
    api().note(outcome);
}

pub(crate) fn spare_api_attempt() -> bool {
    api().spend()
}

/// Pause of a periodic request after `fails` failures in a row. The window doubles from [every, 2·every] up to `cap`
/// and `spread` in [0, 1] picks the point inside it. It never starts below `every`: a failed beat waits for its next
/// slot, so an ailing API is never asked more often than a healthy one. The server's own wait is a floor, spread too.
pub(crate) fn pause_after_failures(every: Duration, fails: u32, spread: f64, server_wait: Option<Duration>, cap: Duration) -> Duration {
    if fails == 0 {
        return every;
    }
    let spread = if spread.is_finite() { spread.clamp(0.0, 1.0) } else { 0.0 };
    let top = cap.max(every.saturating_mul(2));
    let ceiling = every.saturating_mul(1u32 << fails.min(16)).min(top);
    let pause = every + ceiling.saturating_sub(every).mul_f64(spread);
    let asked = server_wait.unwrap_or_default().min(top).mul_f64(1.0 + RETRY_AFTER_SPREAD * spread).min(top);
    pause.max(asked)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn secs(n: u64) -> Duration {
        Duration::from_secs(n)
    }

    #[test]
    fn statuses_are_sorted_into_answers_and_trouble() {
        // (status, outcome, why this case is pinned)
        let cases: [(Option<u16>, ApiOutcome, &str); 8] = [
            (Some(200), ApiOutcome::Answered, "an answer refills the budget"),
            (Some(304), ApiOutcome::Answered, "a revalidated copy is an answer"),
            (Some(404), ApiOutcome::Answered, "a 404 is the service speaking, not failing"),
            (Some(401), ApiOutcome::Answered, "a sign-out is an answer"),
            (Some(429), ApiOutcome::Trouble, "the limiter asks to slow down: no spares on top"),
            (Some(408), ApiOutcome::Trouble, "a request the server timed out"),
            (Some(503), ApiOutcome::Trouble, "the 28.11 outage answered 503 for an hour and a half"),
            (None, ApiOutcome::Trouble, "no answer at all: the network, a hung socket, the budget"),
        ];
        for (status, want, why) in cases {
            assert_eq!(outcome_of(status), want, "{status:?}: {why}");
        }
    }

    #[test]
    fn a_failing_api_gets_no_spare_attempts() {
        let mut b = Budget::full();
        let mut spares = 0;
        for _ in 0..100 {
            b.note(ApiOutcome::Trouble);
            if b.spend() {
                spares += 1;
            }
        }
        assert!(spares <= 3, "an outage must not be multiplied by hedges and retries, got {spares} spares in 100 failed calls");
        assert!(!b.spend(), "after a run of failures the bucket stays shut");
    }

    #[test]
    fn a_slow_but_answering_api_gets_about_one_spare_in_five_calls() {
        let mut b = Budget::full();
        let mut spares = 0;
        for _ in 0..1000 {
            if b.spend() {
                spares += 1;
            }
            b.note(ApiOutcome::Answered);
        }
        assert!((190..=215).contains(&spares), "hedges must stay near a fifth of the calls, got {spares} of 1000");
    }

    #[test]
    fn spares_come_back_only_after_the_service_answers_again() {
        let mut b = Budget::full();
        for _ in 0..20 {
            b.note(ApiOutcome::Trouble);
        }
        assert!(!b.spend(), "right after an outage there are no spares");
        for _ in 0..25 {
            b.note(ApiOutcome::Answered);
        }
        assert!(!b.spend(), "a handful of answers is not a recovery yet: the first spare waits for more than half a bucket");
        for _ in 0..10 {
            b.note(ApiOutcome::Answered);
        }
        assert!(b.spend(), "a steady run of answers reopens the spares");
    }

    #[test]
    fn a_failed_beat_waits_for_its_slot_and_backs_off_within_a_spread_window() {
        let every = secs(50);
        let cap = secs(600);
        // (fails, spread, server wait, pause, why this case is pinned)
        let cases: [(u32, f64, Option<Duration>, Duration, &str); 12] = [
            (0, 0.9, None, every, "a healthy beat keeps its rhythm"),
            (1, 0.0, None, every, "a failed beat goes out on its next regular slot, never sooner"),
            (1, 1.0, None, secs(100), "the first window ends at two periods"),
            (2, 1.0, None, secs(200), "the window doubles"),
            (3, 0.5, None, secs(225), "the pause is anywhere inside the window, not at its edge"),
            (20, 1.0, None, cap, "a long outage stops at the cap"),
            (u32::MAX, 1.0, None, cap, "a huge counter cannot overflow"),
            (1, 0.0, Some(secs(120)), secs(120), "Retry-After is a floor"),
            (1, 1.0, Some(secs(120)), secs(144), "with a spread of its own"),
            (1, 1.0, Some(secs(10)), secs(100), "a short Retry-After does not shorten the backoff"),
            (1, 0.0, Some(secs(86_400)), cap, "a hostile Retry-After cannot park the beat for a day"),
            (1, f64::NAN, None, every, "a broken spread falls back to the floor, never below it"),
        ];
        for (fails, spread, wait, want, why) in cases {
            assert_eq!(pause_after_failures(every, fails, spread, wait, cap), want, "{fails} fails, spread {spread}, wait {wait:?}: {why}");
        }
    }

    #[test]
    fn a_period_longer_than_the_cap_still_gets_a_window() {
        let p = |spread: f64| pause_after_failures(secs(900), 1, spread, None, secs(600));
        assert_eq!(p(0.0), secs(900), "the floor is the period itself");
        assert_eq!(p(1.0), secs(1800), "a cap shorter than the period must not pin every launcher to one moment");
    }
}
