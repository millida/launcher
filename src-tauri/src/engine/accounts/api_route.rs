// Whether this launcher sends its API calls to the captcha-gated /v3 instead of /v2. The server decides
// (GET /v2/launcher/api-route): the launcher names its channel, and the server keeps a separate share of
// accounts for each channel plus named accounts. Anything else (no session, a refusal, no answer) keeps
// /v2, exactly as before; a change on the server reaches the launcher within one check, without a release.
use std::time::Duration;

use serde_json::Value;
use tokio::sync::watch;

pub const API_ROUTE_PATH: &str = "/launcher/api-route";
const FIRST_CHECK: Duration = Duration::from_secs(20);
const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);
const CHECK_SPREAD: Duration = Duration::from_secs(60);
const CHECK_BUDGET: Duration = Duration::from_secs(10);

static ROUTE: std::sync::OnceLock<watch::Sender<bool>> = std::sync::OnceLock::new();

fn route() -> &'static watch::Sender<bool> {
    ROUTE.get_or_init(|| watch::channel(false).0)
}

/// True only while the server's latest answer for this launcher was "v3".
pub fn api_v3() -> bool {
    *route().borrow()
}

/// Waits until the route is (or becomes) `want`.
pub async fn wait_api_v3(want: bool) {
    let mut rx = route().subscribe();
    if rx.wait_for(|on| *on == want).await.is_err() {
        std::future::pending::<()>().await;
    }
}

fn set_api_v3(on: bool) {
    route().send_if_modified(|current| {
        let changed = *current != on;
        *current = on;
        changed
    });
}

/// Only the exact answer "v3" moves the launcher; any other shape is read as /v2.
pub fn v3_in_answer(answer: &Value) -> bool {
    answer.get("api").and_then(Value::as_str) == Some("v3")
}

fn channel_query(beta: bool) -> &'static str {
    if beta { "?channel=beta" } else { "?channel=stable" }
}

async fn check() -> bool {
    if super::millida_token().is_none() {
        return false;
    }
    let path = format!("{API_ROUTE_PATH}{}", channel_query(crate::engine::beta_channel()));
    match super::millida_api_auth_within(&path, "GET", None, CHECK_BUDGET).await {
        Ok(answer) => v3_in_answer(&answer),
        Err(_) => false,
    }
}

/// Asks the server soon after start and then every ten minutes, with a spread so launchers do not line up.
pub fn start_api_route() {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        loop {
            set_api_v3(check().await);
            let spread = CHECK_SPREAD.mul_f64(crate::engine::jitter_unit());
            tokio::time::sleep(CHECK_EVERY + spread).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn each_channel_names_itself_so_the_server_keeps_their_shares_apart() {
        assert_eq!(channel_query(true), "?channel=beta");
        assert_eq!(channel_query(false), "?channel=stable");
    }

    #[test]
    fn only_an_exact_v3_answer_moves_the_launcher() {
        let cases: [(Value, bool, &str); 6] = [
            (json!({ "api": "v3" }), true, "the server named /v3 for this account"),
            (json!({ "api": "v2" }), false, "the server keeps this account on /v2"),
            (json!({ "api": "V3" }), false, "a different spelling is not an answer"),
            (json!({ "api": true }), false, "a flag of another shape is not an answer"),
            (json!({}), false, "an older server without the field keeps /v2"),
            (Value::Null, false, "an empty answer keeps /v2"),
        ];
        for (answer, want, why) in cases {
            assert_eq!(v3_in_answer(&answer), want, "{answer}: {why}");
        }
    }
}
