// Requests to the Millida API (api.millida.net/v2) and the Millida account session: login, token refresh, file upload.
// The Millida token goes into the Authorization header only for the addresses of core/api_hosts.rs (api.millida.net, api.millida.trade). Microsoft and Ely.by tokens never get here.
use crate::engine::*;
use crate::engine::core::api_hosts;
use serde_json::Value;
use std::time::Duration;

pub const MILLIDA_API: &str = "https://api.millida.net/v2";
/// The same routes as `/v2` behind the WebCaptcha ticket of the current minute.
pub const MILLIDA_API_V3: &str = "https://api.millida.net/v3";

/// The API `message` field is either a string or a list of validator messages.
pub fn api_error_message(text: &str) -> Option<String> {
    let out = api_error_words(text)?;
    let v: Value = serde_json::from_str(text).ok()?;
    // The service's code (`{code,message}`) rides along in brackets: screens tell answers apart by it, and the shared
    // error text strips it before showing the words.
    let code = v.get("code").and_then(|c| c.as_str()).unwrap_or("");
    if code.len() >= 3 && code.len() <= 64 && code.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_') {
        return Some(format!("{} [{}]", out, code));
    }
    Some(out)
}

/// The words of the API `message` alone, without the service's code: for verdicts that carry the code
/// apart (the marketplace guard, `ApiFailure.code`).
fn api_error_words(text: &str) -> Option<String> {
    let v: Value = serde_json::from_str(text).ok()?;
    let msg = v.get("message")?;
    let out = match msg {
        Value::String(s) => s.clone(),
        Value::Array(list) => list
            .iter()
            .filter_map(|x| x.as_str())
            .collect::<Vec<_>>()
            .join(", "),
        _ => return None,
    };
    let out = out.trim();
    if out.is_empty() || out.chars().count() > 400 {
        return None;
    }
    Some(out.to_string())
}

/// A segment the server drops while normalising the path. Percent-encoded and
/// backslash spellings count too, so the verdict never depends on the URL
/// parser resolving them exactly the way the server does.
fn is_dot_segment(segment: &str) -> bool {
    let s = segment.to_ascii_lowercase().replace("%2e", ".");
    s == "." || s == ".."
}

/// Resolves a caller-supplied path against the API root and proves the result
/// still lives under `/v2`. Without this a path like `/../auth/x` normalises to
/// another prefix of the same host, which would hand the webview the user's
/// bearer token for endpoints outside the launcher API.
// The request path is checked: it must stay inside /v2/ on the same server, no .. and no swapped host.
fn api_url(path: &str) -> Result<url::Url, String> {
    api_url_at(MILLIDA_API, path)
}

fn api_url_at(root: &str, path: &str) -> Result<url::Url, String> {
    if !path.starts_with('/') || path.contains(['\r', '\n', '\0']) {
        return Err("bad path".into());
    }
    let segments = path.split(['?', '#']).next().unwrap_or_default();
    if segments.split(['/', '\\']).any(is_dot_segment) {
        return Err("bad path".into());
    }
    let base = url::Url::parse(&format!("{}/", root)).map_err(|_| "bad path".to_string())?;
    let resolved = base.join(&path[1..]).map_err(|_| "bad path".to_string())?;
    let same_origin = resolved.scheme() == base.scheme()
        && resolved.host() == base.host()
        && resolved.port_or_known_default() == base.port_or_known_default();
    if !same_origin || !resolved.path().starts_with(base.path()) {
        return Err("bad path".into());
    }
    Ok(resolved)
}

/// Пути, которые webview не может вызвать через команду millida_api, даже с
/// валидным форматом: вход и выпуск токенов живут только в ядре (аудит
/// 24.09.2026, R2). Вызов из ядра (millida_api_auth напрямую) не ограничен.
// API paths the UI is not allowed to call: issuing tokens and game sessions stays in the core only.
pub fn webview_path_allowed(path: &str) -> bool {
    let route = path.split(['?', '#']).next().unwrap_or_default();
    let low = route.to_ascii_lowercase();
    // Закодированный разделитель внутри сегмента сервер может раскрыть уже
    // после нашей проверки префикса.
    if low.contains("%2f") || low.contains("%5c") || low.contains('\\') {
        return false;
    }
    let clean = low.trim_end_matches('/');
    if clean == "/auth" || clean.starts_with("/auth/") {
        // Webview начинает вход по коду сам; всё остальное в /auth — дело ядра.
        return clean == "/auth/launcher/init";
    }
    if clean == "/launcher/game-session" || clean == "/launcher/mod-session" {
        return false;
    }
    !clean.ends_with("/launch-token")
}

/// A GET answer the server tagged with an ETag. The next poll of the same
/// address asks "changed?" and gets an empty 304 instead of the same body: the
/// cosmetics catalog alone is 1.4 MB, and every open launcher re-read it every
/// couple of minutes.
#[derive(Clone)]
struct Tagged {
    etag: String,
    body: String,
}

const ETAG_CACHE_BUDGET: usize = 24 * 1024 * 1024;

static ETAG_CACHE: std::sync::Mutex<std::collections::BTreeMap<String, Tagged>> =
    std::sync::Mutex::new(std::collections::BTreeMap::new());

/// The account is part of the key: a personal answer cached for one session
/// must never be replayed to the next one signed in on the same launcher.
/// The market is part of it too: the same rating address answers with another
/// catalogue for another market.
/// The time zone is part of it as well: it picks the price region, so a ruble or dollar answer
/// cached before must never stand in for a rupee one.
fn etag_key(token: Option<&String>, url: &str, market: Option<&str>, lang: Option<&str>, tz: Option<&str>) -> String {
    let mut key = token.map(|t| sha256_hex(t.as_bytes())).unwrap_or_default();
    if let Some(m) = market {
        key = format!("{}\n{}", key, m);
    }
    if let Some(l) = lang {
        key = format!("{}\nlang={}", key, l);
    }
    if let Some(z) = tz {
        key = format!("{}\ntz={}", key, z);
    }
    format!("{}\n{}", key, url)
}

/// The API splits the server rating by market and reads it from this header; a
/// request without it is answered from the Russian catalogue.
const MARKET_HEADER: &str = "X-Market";

/// The webview names a market, never a header: only the known values pass.
pub fn market_header(raw: Option<&str>) -> Result<Option<&'static str>, String> {
    match raw.map(str::trim).unwrap_or_default() {
        "" | "RU" => Ok(None),
        "EN" => Ok(Some("EN")),
        _ => Err("bad market".into()),
    }
}

/// The server prices by the interface language (Russian in rubles, any other in dollars),
/// and texts follow it too, so every request carries it. Only the launcher's own codes pass.
const LANGS: [&str; 21] = ["en", "zh", "hi", "es", "ar", "fr", "bn", "pt-BR", "id", "ur", "ru", "de", "ja", "vi", "te", "tr", "ko", "pl", "uk", "sr", "sk"];

const LANG_HEADER: &str = "X-Lang";

pub fn lang_header(raw: Option<&str>) -> Result<Option<&'static str>, String> {
    match raw.map(str::trim).unwrap_or_default() {
        "" => Ok(None),
        code => LANGS.iter().copied().find(|l| *l == code).map(Some).ok_or_else(|| "bad lang".to_string()),
    }
}

/// The server tells a South Asian buyer by the clock of their device, never by the address alone.
const TZ_HEADER: &str = "X-Tz";

/// Same shape the site accepts: an IANA zone such as `Asia/Kolkata`. Anything else is dropped
/// rather than refused, since a request without a zone is simply priced as before.
pub fn tz_header(raw: Option<&str>) -> Option<&str> {
    let zone = raw.map(str::trim).filter(|z| !z.is_empty() && z.len() <= 64)?;
    let mut parts = zone.split('/');
    let area = parts.next()?;
    if area.is_empty() || !area.chars().all(|c| c.is_ascii_alphabetic()) {
        return None;
    }
    let rest: Vec<&str> = parts.collect();
    let named = |p: &&str| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '+' | '-'));
    ((1..=2).contains(&rest.len()) && rest.iter().all(named)).then_some(zone)
}

fn remembered(key: &str) -> Option<Tagged> {
    ETAG_CACHE.lock().unwrap_or_else(|e| e.into_inner()).get(key).cloned()
}

fn remember(key: String, etag: String, body: String) {
    let mut cache = ETAG_CACHE.lock().unwrap_or_else(|e| e.into_inner());
    remember_in(&mut cache, key, etag, body);
}

fn remember_in(cache: &mut std::collections::BTreeMap<String, Tagged>, key: String, etag: String, body: String) {
    if body.len() > ETAG_CACHE_BUDGET / 4 {
        return;
    }
    cache.insert(key.clone(), Tagged { etag, body });
    while cache.values().map(|t| t.body.len()).sum::<usize>() > ETAG_CACHE_BUDGET {
        let Some(victim) = cache.keys().find(|k| **k != key).cloned() else { break };
        cache.remove(&victim);
    }
}

const CATALOG_ROUTE: &str = "/cosmetics/catalog";

/// One file for one answer: the size on disk is bounded by a single catalog.
const CATALOG_COPY: &str = "cache/cosmetics-catalog.etag";

/// First line of the copy, the body follows. `sum` covers the ETag and the body: a damaged copy
/// under a live ETag would be confirmed by every 304.
#[derive(serde::Serialize, serde::Deserialize)]
struct CatalogMark {
    key: String,
    etag: String,
    sum: String,
}

/// Which request the copy on disk answers; None for any other address. The account is named by its
/// id and not by the token, which is replaced by every renewal, and only as a hash: the server hides
/// partner items from some accounts and shows unreleased ones to others.
fn catalog_key(
    method: &str,
    path: &str,
    token: Option<&String>,
    url: &str,
    market: Option<&str>,
    lang: Option<&str>,
    tz: Option<&str>,
) -> Option<String> {
    if method != "GET" || path.split('?').next() != Some(CATALOG_ROUTE) {
        return None;
    }
    let account = match token {
        Some(t) => Some(format!("account:{}", token_claims(t)?["sub"].as_str().filter(|id| !id.is_empty())?)),
        None => None,
    };
    Some(sha256_hex(etag_key(account.as_ref(), url, market, lang, tz).as_bytes()))
}

fn catalog_sum(etag: &str, body: &str) -> String {
    sha256_hex(format!("{}\n{}", etag, body).as_bytes())
}

fn read_catalog_copy(root: &std::path::Path, key: &str) -> Option<Tagged> {
    let file = safe_join(root, CATALOG_COPY).ok()?;
    let limit = (ETAG_CACHE_BUDGET / 4 + 1024) as u64;
    if std::fs::metadata(&file).ok()?.len() > limit {
        return None;
    }
    let text = std::fs::read_to_string(&file).ok()?;
    let (head, body) = text.split_once('\n')?;
    let mark: CatalogMark = serde_json::from_str(head).ok()?;
    let usable = mark.key == key
        && mark.sum == catalog_sum(&mark.etag, body)
        && reqwest::header::HeaderValue::from_str(&mark.etag).is_ok();
    usable.then(|| Tagged { etag: mark.etag, body: body.to_string() })
}

fn write_catalog_copy(root: &std::path::Path, key: &str, etag: &str, body: &str) -> Result<(), String> {
    if body.len() > ETAG_CACHE_BUDGET / 4 {
        return Ok(());
    }
    let mark = CatalogMark { key: key.to_string(), etag: etag.to_string(), sum: catalog_sum(etag, body) };
    let head = serde_json::to_string(&mark).map_err(|e| e.to_string())?;
    write_bytes_atomic(&safe_join(root, CATALOG_COPY)?, format!("{}\n{}", head, body).as_bytes())
}

async fn stored_catalog(key: String) -> Option<Tagged> {
    tokio::task::spawn_blocking(move || read_catalog_copy(&data_dir(), &key)).await.ok().flatten()
}

fn store_catalog(key: String, etag: String, body: String) {
    // The answer is already in hand: a failed write only means the next start downloads it again.
    tokio::task::spawn_blocking(move || {
        if let Err(e) = write_catalog_copy(&data_dir(), &key, &etag, &body) {
            eprintln!("[api] the cosmetics catalog copy was not saved: {e}");
        }
    });
}

/// Сколько ждать ответа (заголовков) до дубля: каталог отвечает за 0,3–0,6 с,
/// холодный запрос сервера — до нескольких секунд; дубль — только хвосту.
const HEDGE_AFTER: std::time::Duration = std::time::Duration::from_millis(2500);

/// Hedged request: первый ответ из двух; ошибка одного — ждём другой.
pub(crate) async fn hedged<F1, F2, Fut1, Fut2>(first: F1, second: F2) -> Result<reqwest::Response, reqwest::Error>
where
    F1: FnOnce() -> Fut1,
    F2: FnOnce() -> Fut2,
    Fut1: std::future::Future<Output = Result<reqwest::Response, reqwest::Error>>,
    Fut2: std::future::Future<Output = Result<reqwest::Response, reqwest::Error>>,
{
    hedged_if(|| true, first, second).await
}

/// The hedge goes out only if `allowed` says so at the moment it is due: on our own API the duplicate is paid from
/// the spare budget, so a slow or failing service is not handed twice the requests.
async fn hedged_if<A, F1, F2, Fut1, Fut2>(allowed: A, first: F1, second: F2) -> Result<reqwest::Response, reqwest::Error>
where
    A: FnOnce() -> bool,
    F1: FnOnce() -> Fut1,
    F2: FnOnce() -> Fut2,
    Fut1: std::future::Future<Output = Result<reqwest::Response, reqwest::Error>>,
    Fut2: std::future::Future<Output = Result<reqwest::Response, reqwest::Error>>,
{
    let a = first();
    tokio::pin!(a);
    tokio::select! {
        r = &mut a => return r,
        _ = tokio::time::sleep(HEDGE_AFTER) => {}
    }
    if !allowed() {
        return a.await;
    }
    let b = second();
    tokio::pin!(b);
    tokio::select! {
        r = &mut a => match r {
            Ok(res) => Ok(res),
            Err(e) => b.await.or(Err(e)),
        },
        r = &mut b => match r {
            Ok(res) => Ok(res),
            Err(e) => a.await.or(Err(e)),
        },
    }
}

/// POST addresses that only read: asking twice changes nothing on the server,
/// so a hung socket is answered by the spare pool the same way as for GET.
const READ_ONLY_POSTS: [&str; 1] = ["/cosmetics/equipped"];

/// POST addresses that write, yet may be asked twice: the second answer is a
/// spare game session nobody uses and the server expires. Without the repeat a
/// hung socket holds the request past the launch budget and the game starts
/// offline while a fresh connection is answered in milliseconds.
const SPARE_ANSWER_POSTS: [&str; 1] = ["/launcher/game-session"];

/// POST addresses that write under an idempotency key carried in the body: the
/// server answers a repeat with the stored result (the ledger's
/// `idempotencyKey`), never with a second purchase. Without the repeat a hung
/// socket froze an opening case on «Жми!» until the read timeout — a minute
/// (13.10.2026: timeouts on 22 installs in six hours for chests alone).
const IDEMPOTENT_POSTS: [&str; 1] = ["/rubies/cases/open"];

/// A daily or reward chest is opened by its id. Since 13.10.2026 the server
/// answers a repeat with the rewards stored on the chest instead of «already
/// opened» (millida-services #123), so the repeat is as safe as for a case.
/// Unwrapping a friend's gift only stamps the first opening time and answers a
/// repeat with the same gift; without the repeat a hung socket froze the gift box.
fn idempotent_post(route: &str) -> bool {
    IDEMPOTENT_POSTS.contains(&route)
        || (route.starts_with("/rubies/chests/") && route.ends_with("/open"))
        || (route.starts_with("/rubies/gifts/") && route.ends_with("/open"))
}

fn shared_answer(method: &str, path: &str) -> bool {
    method == "GET" && SHARED_ANSWER_ROUTES.iter().any(|prefix| path.starts_with(prefix))
}

/// The launch key of a paid pack: an unused key expires on its own, so the call may be asked again.
/// Without the repeat one hung connection took the whole wait and Play ended with «try again»
/// (telemetry 23.12.2026: 166 computers in a week, 141 of them started within ten minutes).
fn launch_key_post(route: &str) -> bool {
    route.starts_with("/catalog/packs/") && route.ends_with("/launch-token")
}

fn repeatable(method: &str, path: &str) -> bool {
    let route = path.split('?').next().unwrap_or(path);
    method == "GET"
        || (method == "POST"
            && (READ_ONLY_POSTS.contains(&route)
                || SPARE_ANSWER_POSTS.contains(&route)
                || idempotent_post(route)
                || launch_key_post(route)))
}

/// Polls the server holds open on purpose until something happens (call signals up to 45 s).
fn long_poll(path: &str) -> bool {
    let (route, query) = path.split_once('?').unwrap_or((path, ""));
    route.trim_end_matches('/').ends_with("/call/poll") || query.split('&').any(|pair| pair.starts_with("wait="))
}

/// A held poll is silent by design: a duplicate after the hedge delay would only keep a second
/// connection hanging next to the first for every open launcher. A launch key is asked again only after
/// the first call gave up: of two keys issued at once the seller may honour only the later one.
fn hedgeable(method: &str, path: &str) -> bool {
    repeatable(method, path) && !long_poll(path) && !launch_key_post(path.split('?').next().unwrap_or(path))
}

/// One call as a whole: the hedged send, the repeat on the spare pool and the body. The client's
/// limits count per read, so a hung server used to hold a caller for over a minute.
pub const API_BUDGET: Duration = Duration::from_secs(20);

/// The client's read limit, the one the server sizes its held polls against.
const HELD_BUDGET: Duration = Duration::from_secs(60);

/// A read is cut at the budget. A held poll, and a write the server may still be working on
/// (an assistant's reply takes up to 25 s, a pack review 35 s), get the read limit: cutting a
/// write leaves the player not knowing whether it happened.
fn budget_for(method: &str, path: &str) -> Duration {
    if long_poll(path) || !repeatable(method, path) { HELD_BUDGET } else { API_BUDGET }
}

/// A failed call before it is spelled for the webview, so the core can judge it by its status
/// and the server's code rather than by words of the text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiFailure {
    /// None when no answer came: the network, a dead server, the budget.
    pub status: Option<u16>,
    /// The `code` of the server's JSON body.
    pub code: Option<String>,
    /// The server's own explanation.
    pub message: Option<String>,
    text: String,
}

impl ApiFailure {
    fn unanswered(text: String) -> Self {
        ApiFailure { status: None, code: None, message: None, text }
    }

    fn answered(status: u16, body: &str, server_wait: Option<u64>) -> Self {
        ApiFailure { status: Some(status), code: error_code(body), message: api_error_words(body), text: failure_text(status, body, server_wait) }
    }

    fn session_over() -> Self {
        ApiFailure { status: Some(401), code: None, message: None, text: UNAUTHORIZED.into() }
    }

    fn renewal_unreachable() -> Self {
        ApiFailure { status: Some(503), code: None, message: None, text: REFRESH_UNAVAILABLE.into() }
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    /// The wait a busy server (429/503) named in its Retry-After, in seconds.
    pub fn retry_after_secs(&self) -> Option<u64> {
        retry_after_of(&self.text)
    }
}

/// The `; Retry-After: <s>` tail `failure_text` puts on a busy server's answer.
pub(crate) fn retry_after_of(text: &str) -> Option<u64> {
    let tail = text.rsplit_once("; Retry-After:")?.1.trim();
    tail.parse::<u64>().ok()
}

impl From<ApiFailure> for String {
    fn from(failure: ApiFailure) -> String {
        failure.text
    }
}

fn error_code(body: &str) -> Option<String> {
    let v: Value = serde_json::from_str(body).ok()?;
    v.get("code")?.as_str().map(str::trim).filter(|c| !c.is_empty()).map(str::to_string)
}

/// The webview reads `http <status>` or `http <status>: <message>`, then `; Retry-After: <s>`
/// when the server named its wait. A 401 stays bare: it asks for a renewal, not for words. The
/// marketplace guard and a shortfall keep their own markers, which the webview matches first.
fn failure_text(status: u16, body: &str, server_wait: Option<u64>) -> String {
    if status == 401 {
        return "http 401".into();
    }
    if let Some(reason) = off_platform_reason(body) {
        return format!("{}{}", OFF_PLATFORM_PREFIX, reason);
    }
    if let Some(detail) = insufficient_funds_detail(body) {
        return format!("{}{}", INSUFFICIENT_FUNDS_PREFIX, detail);
    }
    let failure = match api_error_message(body) {
        Some(message) => format!("http {status}: {message}"),
        None => format!("http {status}"),
    };
    match server_wait {
        Some(s) => format!("{failure}; Retry-After: {s}"),
        None => failure,
    }
}

/// A call refused with 401 whose session could not be renewed. Only a dead session sends the
/// player to sign in; a renewal that never reached the server is an outage, so the page's polls
/// pause instead of asking again every few seconds.
pub const REFRESH_UNAVAILABLE: &str = "http 503: refresh-unavailable";

#[derive(Clone, Copy)]
struct Call<'a> {
    path: &'a str,
    method: &'a str,
    body: Option<&'a Value>,
    market: Option<&'static str>,
    lang: Option<&'static str>,
    tz: Option<&'a str>,
    budget: Duration,
}

impl<'a> Call<'a> {
    fn new(path: &'a str, method: &'a str, body: Option<&'a Value>) -> Self {
        Call { path, method, body, market: None, lang: None, tz: None, budget: budget_for(method, path) }
    }
}

pub async fn millida_api(
    path: String,
    method: String,
    body: Option<Value>,
    token: Option<String>,
) -> Result<Value, String> {
    millida_api_in(path, method, body, token, None, None, None).await
}

pub async fn millida_api_in(
    path: String,
    method: String,
    body: Option<Value>,
    token: Option<String>,
    market: Option<&'static str>,
    lang: Option<&'static str>,
    tz: Option<&str>,
) -> Result<Value, String> {
    let method = method.to_uppercase();
    let call = Call { market, lang, tz, ..Call::new(&path, &method, body.as_ref()) };
    exchange(&call, token).await.map_err(String::from)
}

async fn exchange(call: &Call<'_>, token: Option<String>) -> Result<Value, ApiFailure> {
    // The captcha ticket is issued for the first address; while another one has taken over, `/v2` of it answers.
    let ticket = if goes_to_v3(api_v3() && api_hosts::active_is_first(), call.method, call.path) { captcha_ticket_ready() } else { None };
    exchange_routed(MILLIDA_API, ticket.as_deref().map(|t| (MILLIDA_API_V3, t)), call, token).await
}

/// Shared catalog answers stay on `/v2` without a ticket: the shield caches them only for requests that
/// carry nothing personal. The route check itself always asks `/v2`, so a broken `/v3` cannot hide the way back.
fn goes_to_v3(routed: bool, method: &str, path: &str) -> bool {
    routed && !shared_answer(method, path) && path.split('?').next() != Some(API_ROUTE_PATH)
}

/// `/v3` gets less of the budget for a read, so the `/v2` repeat still fits in the caller's wait.
const V3_READ_BUDGET: Duration = Duration::from_secs(8);

fn v3_budget(call: &Call<'_>) -> Duration {
    if long_poll(call.path) || !repeatable(call.method, call.path) { call.budget } else { call.budget.min(V3_READ_BUDGET) }
}

/// Whether a failed `/v3` call is repeated on `/v2`. A refusal of the gate or the edge's own limits never
/// reached the service, so any call goes again. No answer or a server error may have done the work, so only a
/// call that is safe to ask twice goes again; a write keeps its answer, exactly as `/v2` would give it.
fn v3_falls_back(failure: &ApiFailure, repeatable: bool) -> bool {
    let code = failure.code.as_deref();
    let refused_before_work = (failure.status == Some(403) && code == Some(CAPTCHA_REFUSED_CODE))
        || code == Some(CAPTCHA_UNCONFIGURED_CODE)
        || failure.status == Some(429);
    refused_before_work || (repeatable && failure.status.is_none_or(|s| s >= 500))
}

/// Whether `/v3` took a Milli call to a service that has no Milli. It answers with its own older code, which
/// does not know the fields the launcher sends: a 400, or a 404 without a code, and Milli never saw the call.
/// Telemetry 17.12–24.12.2026: 401 players got no answer from Milli this way, while `/v2` answered everyone.
fn milli_missed(failure: &ApiFailure, path: &str) -> bool {
    path.starts_with("/catalog/milli/") && matches!((failure.status, &failure.code), (Some(400 | 404), None))
}

/// One call: to `/v3` with the ticket when one is given, and to `/v2` when there is none or `/v3` failed in a
/// way `v3_falls_back` allows or lost a Milli call. The player never sees the `/v3` failure itself.
async fn exchange_routed(v2: &str, v3: Option<(&str, &str)>, call: &Call<'_>, token: Option<String>) -> Result<Value, ApiFailure> {
    if let Some((base, ticket)) = v3 {
        let budget = v3_budget(call);
        let tried = match tokio::time::timeout(budget, exchange_unbounded(base, call, token.clone(), Some(ticket))).await {
            Ok(done) => done,
            Err(_) => Err(ApiFailure::unanswered(no_answer_within(budget))),
        };
        match tried {
            Err(failure) if v3_falls_back(&failure, repeatable(call.method, call.path)) || milli_missed(&failure, call.path) => {
                if failure.code.as_deref() == Some(CAPTCHA_REFUSED_CODE) {
                    captcha_ticket_refused(ticket);
                }
            }
            done => {
                note_outcome(&done);
                return done;
            }
        }
    }
    exchange_at(v2, call, token).await
}

fn note_outcome(done: &Result<Value, ApiFailure>) {
    note_api(match done {
        Ok(_) => ApiOutcome::Answered,
        Err(failure) => outcome_of(failure.status),
    });
}

/// Whether a failure of one address gives way to the next one: a network failure or a shield 5xx.
/// A write that got no answer may have been done already, so it moves on only after a status that proves
/// the service was never reached; any other answer (4xx, plain 500) is the service's own.
fn api_address_failed(failure: &ApiFailure, repeatable: bool) -> bool {
    match failure.status {
        Some(status) => api_hosts::failover_status(status),
        None => repeatable,
    }
}

/// Pauses before asking again when no address of the API resolved at all. The launcher started with Windows or a
/// laptop woke up before its network did: telemetry 18.12.2026 — 62 % of «host unknown» errors came in the first
/// 30 s of a session, and 72 % of such sessions reached the API later on their own. A lookup that failed sent
/// nothing to the service, so waiting for the network costs it nothing, unlike repeating a call that got no answer.
const NETWORK_WAITS: [Duration; 5] =
    [Duration::from_secs(1), Duration::from_secs(2), Duration::from_secs(3), Duration::from_secs(4), Duration::from_secs(5)];

/// Time one more round needs to be worth starting.
const NETWORK_TRY: Duration = Duration::from_secs(2);

/// How long to wait for the network before round `round + 1`, or None when the failure is not a name that did not
/// resolve or the caller's budget has no room left for another round.
fn network_wait(failure: &ApiFailure, spent: Duration, budget: Duration, round: usize) -> Option<Duration> {
    if failure.status.is_some() || !name_unresolved(failure.text()) {
        return None;
    }
    let pause = *NETWORK_WAITS.get(round)?;
    (spent + pause + NETWORK_TRY <= budget).then_some(pause)
}

/// One call on the addresses of `api_hosts` in turn; when none of their names resolved, again after a pause
/// (`network_wait`) while the caller's budget lasts.
async fn exchange_at(base: &str, call: &Call<'_>, token: Option<String>) -> Result<Value, ApiFailure> {
    let started = std::time::Instant::now();
    let mut round = 0;
    loop {
        let left = call.budget.saturating_sub(started.elapsed());
        let done = exchange_round(base, call, token.clone(), left).await;
        if let Err(failure) = &done {
            if let Some(pause) = network_wait(failure, started.elapsed(), call.budget, round) {
                round += 1;
                tokio::time::sleep(pause).await;
                continue;
            }
        }
        note_outcome(&done);
        return done;
    }
}

/// The addresses of `api_hosts` in turn. The remembered address goes first; the ones after it are asked only when
/// the one before failed as `api_address_failed` says.
async fn exchange_round(base: &str, call: &Call<'_>, token: Option<String>, left: Duration) -> Result<Value, ApiFailure> {
    let bases = api_hosts::alternates(base);
    let last = bases.len() - 1;
    let can_repeat = repeatable(call.method, call.path);
    for (n, base) in bases.iter().enumerate() {
        // An attempt that is not the last must leave time for the next one; a held poll or a write waits in full.
        let budget = if n < last && can_repeat && !long_poll(call.path) { left.min(api_hosts::FIRST_ATTEMPT) } else { left };
        let done = match tokio::time::timeout(budget, exchange_unbounded(base, call, token.clone(), None)).await {
            Ok(done) => done,
            Err(_) => Err(ApiFailure::unanswered(no_answer_within(budget))),
        };
        if n < last && matches!(&done, Err(failure) if api_address_failed(failure, can_repeat)) {
            continue;
        }
        if !matches!(&done, Err(failure) if api_address_failed(failure, true)) {
            api_hosts::note_success(base);
        }
        return done;
    }
    unreachable!("alternates are never empty")
}

/// The token never leaves this module: only a call without one can be aimed at a test server.
#[cfg(test)]
pub(crate) async fn anonymous_exchange_at(base: &str, path: &str, budget: Duration) -> Result<Value, ApiFailure> {
    exchange_at(base, &Call { budget, ..Call::new(path, "GET", None) }, None).await
}

async fn exchange_unbounded(base: &str, call: &Call<'_>, token: Option<String>, ticket: Option<&str>) -> Result<Value, ApiFailure> {
    let Call { path, method, body, market, lang, tz, .. } = *call;
    let resolved = api_url_at(base, path).map_err(ApiFailure::unanswered)?;
    let url = resolved.as_str();
    if !matches!(method, "GET" | "POST" | "PATCH" | "PUT" | "DELETE") {
        return Err(ApiFailure::unanswered("bad method".into()));
    }
    let shared = shared_answer(method, path);
    let token = token.filter(|t| !t.is_empty() && !shared);
    let conditional = (method == "GET").then(|| etag_key(token.as_ref(), url, market, lang, tz));
    let mut known = conditional.as_deref().and_then(remembered);
    let on_disk = catalog_key(method, path, token.as_ref(), url, market, lang, tz);
    if let (None, Some(key)) = (&known, &on_disk) {
        known = stored_catalog(key.clone()).await;
        if let (Some(memory), Some(k)) = (&conditional, &known) {
            remember(memory.clone(), k.etag.clone(), k.body.clone());
        }
    }
    let build_on = |c: reqwest::Client| {
        let mut req = match method {
            "GET" => c.get(url),
            "POST" => c.post(url),
            "PATCH" => c.patch(url),
            "PUT" => c.put(url),
            _ => c.delete(url),
        };
        // The Millida account token is added to the header. The address above is always one of core/api_hosts.rs.
        if let Some(t) = token.as_ref() {
            req = req.header("Authorization", format!("Bearer {}", t));
        }
        if let Some(mk) = market {
            req = req.header(MARKET_HEADER, mk);
        }
        if let Some(l) = lang {
            req = req.header(reqwest::header::ACCEPT_LANGUAGE, l).header(LANG_HEADER, l);
        }
        if let Some(z) = tz {
            req = req.header(TZ_HEADER, z);
        }
        if let Some(t) = ticket {
            req = req.header(CAPTCHA_HEADER, t);
        }
        if let Some(b) = body {
            req = req.json(b);
        }
        match known.as_ref() {
            Some(k) => req = req.header(reqwest::header::IF_NONE_MATCH, k.etag.as_str()),
            None if shared => req = req.header(reqwest::header::IF_MODIFIED_SINCE, SHARED_SINCE),
            None => {}
        }
        req
    };
    let build = || build_on(api_client());
    // GET без ответа за HEDGE_AFTER дублируется вторым пулом соединений: зависший
    // сокет или медленный узел больше не держат каталог десятки секунд. Запись
    // (POST/PUT…) не дублируем — она не идемпотентна.
    let sent = if hedgeable(method, path) {
        hedged_if(spare_api_attempt, || build().send(), || build_on(api_spare_client()).send()).await
    } else {
        build().send().await
    };
    // a connect/timeout error means the request never reached the server, so
    // retrying is safe for any method
    let res = match sent {
        Ok(r) => r,
        Err(e) if (e.is_connect() || e.is_timeout()) && spare_api_attempt() => {
            tokio::time::sleep(Duration::from_millis(600)).await;
            build_on(api_spare_client()).send().await.map_err(|e| ApiFailure::unanswered(net_err(&e)))?
        }
        Err(e) => return Err(ApiFailure::unanswered(net_err(&e))),
    };
    let status = res.status();
    if status == reqwest::StatusCode::NOT_MODIFIED {
        if let Some(k) = known {
            return parse_api_body(&k.body).map_err(ApiFailure::unanswered);
        }
    }
    // A busy server names its own wait; it rides in the failure text so the page's polling loops can honour it.
    let server_wait = (status.as_u16() == 429 || status.as_u16() == 503)
        .then(|| res.headers().get(reqwest::header::RETRY_AFTER).and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u64>().ok()))
        .flatten();
    let etag = res
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let text = match read_capped(res, JSON_MAX_BYTES).await {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(e) if status.is_success() => return Err(ApiFailure::unanswered(e)),
        Err(_) => String::new(),
    };
    if !status.is_success() {
        return Err(ApiFailure::answered(status.as_u16(), &text, server_wait));
    }
    if let (Some(key), Some(tag)) = (conditional, etag.clone()) {
        remember(key, tag, text.clone());
    }
    // A shield's challenge page answered with 200 is no answer of ours.
    let answer = parse_api_body(&text).map_err(ApiFailure::unanswered)?;
    if let (Some(key), Some(tag)) = (on_disk, etag) {
        store_catalog(key, tag, text);
    }
    Ok(answer)
}

fn parse_api_body(text: &str) -> Result<Value, String> {
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(text).map_err(|e| e.to_string())
}

/// Marker the webview matches on to show the reason instead of «send failed».
pub const OFF_PLATFORM_PREFIX: &str = "off-platform: ";

fn off_platform_reason(text: &str) -> Option<String> {
    let v: Value = serde_json::from_str(text).ok()?;
    if v.get("code")?.as_str()? != "OFF_PLATFORM_BLOCKED" {
        return None;
    }
    api_error_words(text)
}

pub const INSUFFICIENT_FUNDS_PREFIX: &str = "insufficient-funds: ";

fn insufficient_funds_detail(text: &str) -> Option<String> {
    let v: Value = serde_json::from_str(text).ok()?;
    if v.get("code")?.as_str()? != "INSUFFICIENT_FUNDS" {
        return None;
    }
    let options: Vec<Value> = v
        .get("topupCurrencyOptions")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|o| {
                    let currency = o.get("currency")?.as_str()?;
                    let amount = o.get("amountMinor")?.as_u64()?;
                    Some(serde_json::json!({ "currency": currency, "amountMinor": amount }))
                })
                .collect()
        })
        .unwrap_or_default();
    let detail = serde_json::json!({
        "code": "INSUFFICIENT_FUNDS",
        "displayCurrency": v.get("displayCurrency").and_then(Value::as_str),
        "missingMinor": v.get("missingMinor").and_then(Value::as_u64),
        "missingKopecks": v.get("missingKopecks").and_then(Value::as_u64),
        "topupCurrencyOptions": options,
    });
    Some(detail.to_string())
}

pub const SEC_MILLIDA: &str = "millida";
pub const SEC_MILLIDA_REFRESH: &str = "millida-refresh";
/// Sessions issued before the refresh flow existed were stored under this name.
pub const SEC_MILLIDA_LEGACY: &str = "mc";
/// Tells the frontend that a failed refresh means the session is over.
pub const UNAUTHORIZED: &str = "unauthorized";

pub fn millida_token() -> Option<String> {
    if sign_out_pending() {
        return None;
    }
    if let Some((access, _)) = unsaved_pair() {
        return Some(access);
    }
    crate::secrets::get(SEC_MILLIDA).or_else(|| crate::secrets::get(SEC_MILLIDA_LEGACY))
}

/// The pair the server has just issued when the vault refused to take it. The
/// refresh token on disk is already spent by then: reading it back would send
/// it a second time, which the server answers by ending the session. The pair
/// lives here until a write succeeds.
static UNSAVED_PAIR: std::sync::Mutex<Option<(String, String)>> = std::sync::Mutex::new(None);

fn unsaved_pair() -> Option<(String, String)> {
    UNSAVED_PAIR.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

fn set_unsaved_pair(pair: Option<(String, String)>) {
    *UNSAVED_PAIR.lock().unwrap_or_else(|e| e.into_inner()) = pair;
}

/// Both tokens in one write: an access token saved next to a spent refresh
/// token is a session that dies at its next refresh.
fn save_pair(access: &str, refresh: &str) -> Result<(), String> {
    crate::secrets::set_many(vec![
        (SEC_MILLIDA.to_string(), access.to_string()),
        (SEC_MILLIDA_REFRESH.to_string(), refresh.to_string()),
    ])
}

/// The vault is often busy for a moment (antivirus right after a write): a few quick retries keep
/// the rotated pair on disk instead of only in memory, where closing the launcher loses it.
fn save_pair_patiently(access: &str, refresh: &str) -> Result<(), String> {
    let mut last = save_pair(access, refresh);
    for pause_ms in [80u64, 250, 600] {
        if last.is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(pause_ms));
        last = save_pair(access, refresh);
    }
    last
}

fn keep_pair(access: &str, refresh: &str) {
    match save_pair_patiently(access, refresh) {
        Ok(()) => set_unsaved_pair(None),
        Err(e) => {
            eprintln!("[auth] новая сессия Millida не записана на диск, держим её в памяти до следующей попытки: {e}");
            set_unsaved_pair(Some((access.to_string(), refresh.to_string())));
        }
    }
}

/// Узкий токен для нашего мода в игре: только косметика, живёт 12 часов
/// (POST /launcher/mod-session). Полный токен аккаунта в окружение игры не
/// уходит: его прочитал бы любой мод сборки (аудит 24.09.2026). Ручка не
/// ответила — мод работает без входа (каталог и косметика на игроках видны и так).
// A separate narrow token for the Millida mod in the game (cosmetics only, 12 hours). The full account token is not passed to the game.
pub async fn mod_session_token(budget: std::time::Duration) -> ModToken {
    if millida_token().is_none() {
        return ModToken::NoSession;
    }
    lift_refresh_cooldown_for_play();
    let subject = millida_token().as_deref().and_then(token_subject);
    // Its own task: the budget must not cut a token refresh after the server rotated the pair.
    let call = tauri::async_runtime::spawn(millida_api_auth("/launcher/mod-session".into(), "POST".into(), None));
    let got = match tokio::time::timeout(budget, call).await {
        Ok(Ok(answer)) => mod_token_of(answer),
        _ => ModToken::Failed,
    };
    let mut kept = KEPT_MOD_TOKEN.lock().unwrap_or_else(|e| e.into_inner());
    or_kept_token(got, subject, &mut kept, std::time::Instant::now())
}

fn token_subject(jwt: &str) -> Option<String> {
    token_claims(jwt)?["sub"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

/// The mod's token of an earlier launch, in memory only. The service issues it for 12 hours, the mod reads it once at
/// the start of the game, and a launch that did not get one shows none of the player's items until the next start
/// (2 830 launches of 2 368 computers in three days, 23.12.2026).
struct KeptModToken {
    subject: String,
    token: String,
    issued: std::time::Instant,
}

static KEPT_MOD_TOKEN: std::sync::Mutex<Option<KeptModToken>> = std::sync::Mutex::new(None);

/// At least half of the token's life is left for the game it is given to.
const MOD_TOKEN_REUSE: Duration = Duration::from_secs(6 * 3600);

/// A fresh token is remembered; when none came, the remembered one goes to the game, if it belongs to the same account.
fn or_kept_token(got: ModToken, subject: Option<String>, kept: &mut Option<KeptModToken>, now: std::time::Instant) -> ModToken {
    match got {
        ModToken::Issued(token) => {
            *kept = subject.map(|subject| KeptModToken { subject, token: token.clone(), issued: now });
            ModToken::Issued(token)
        }
        ModToken::Failed => match kept {
            Some(k) if Some(&k.subject) == subject.as_ref() && now.saturating_duration_since(k.issued) < MOD_TOKEN_REUSE => {
                ModToken::Kept(k.token.clone())
            }
            _ => ModToken::Failed,
        },
        other => {
            *kept = None;
            other
        }
    }
}

/// What the launch got for our mod. Without a token the mod never reads what the player owns.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ModToken {
    Issued(String),
    /// The service did not answer, the token of an earlier launch is still good.
    Kept(String),
    /// Nobody is signed in to Millida: nothing was lost.
    NoSession,
    Failed,
}

impl ModToken {
    pub fn code(&self) -> &'static str {
        match self {
            ModToken::Issued(_) => "issued",
            ModToken::Kept(_) => "kept",
            ModToken::NoSession => "no_session",
            ModToken::Failed => "failed",
        }
    }

    pub fn into_token(self) -> Option<String> {
        match self {
            ModToken::Issued(token) | ModToken::Kept(token) => Some(token),
            _ => None,
        }
    }
}

fn mod_token_of(answer: Result<Value, String>) -> ModToken {
    match answer {
        Ok(v) => v
            .get("token")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map_or(ModToken::Failed, |t| ModToken::Issued(t.to_string())),
        Err(e) if e == UNAUTHORIZED => ModToken::NoSession,
        Err(_) => ModToken::Failed,
    }
}

static REFRESH_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
/// Set when a refresh fails for a reason that is not the session's fault (5xx,
/// 429, a dropped connection). Without it every background poll retries the
/// same refresh seconds apart for as long as the launcher stays open.
struct RefreshPause {
    until: Option<std::time::Instant>,
    failures: u32,
}

static REFRESH_PAUSE: std::sync::Mutex<RefreshPause> = std::sync::Mutex::new(RefreshPause { until: None, failures: 0 });
const REFRESH_PAUSE_FIRST: Duration = Duration::from_secs(30);
const REFRESH_PAUSE_MAX: Duration = Duration::from_secs(10 * 60);

/// Doubles from the first pause to the ceiling and spreads each by ±20%: launchers that lost
/// the server together must not come back to it together. `jitter` is uniform in [0, 1).
fn refresh_pause(failures: u32, jitter: f64) -> Duration {
    let doubling = REFRESH_PAUSE_FIRST.saturating_mul(1u32 << failures.saturating_sub(1).min(5));
    doubling.min(REFRESH_PAUSE_MAX).mul_f64(0.8 + 0.4 * jitter.clamp(0.0, 1.0))
}

fn refresh_on_cooldown() -> bool {
    let guard = REFRESH_PAUSE.lock().unwrap_or_else(|e| e.into_inner());
    guard.until.is_some_and(|until| std::time::Instant::now() < until)
}

fn without_pause(pause: &RefreshPause) -> RefreshPause {
    RefreshPause { until: None, failures: pause.failures }
}

fn lift_refresh_cooldown_for_play() {
    let mut guard = REFRESH_PAUSE.lock().unwrap_or_else(|e| e.into_inner());
    *guard = without_pause(&guard);
}

fn set_refresh_cooldown(on: bool) {
    let mut guard = REFRESH_PAUSE.lock().unwrap_or_else(|e| e.into_inner());
    *guard = if on {
        let failures = guard.failures.saturating_add(1);
        RefreshPause { until: Some(std::time::Instant::now() + refresh_pause(failures, jitter_unit())), failures }
    } else {
        RefreshPause { until: None, failures: 0 }
    };
}

/// What a failed refresh says about the stored token pair. Only the server's
/// own 401 condemns it: a 403 is what the edge shield answers to a suspicious
/// IP, and 5xx/429/network errors say nothing about the session at all.
#[derive(Debug, PartialEq, Eq)]
enum RefreshVerdict {
    SessionOver,
    TryLater,
}

fn verdict_for(err: &str) -> RefreshVerdict {
    if err == "http 401" { RefreshVerdict::SessionOver } else { RefreshVerdict::TryLater }
}

#[derive(Debug, PartialEq, Eq)]
enum Refreshed {
    Token(String),
    Dead,
    SignedOut,
    Unavailable,
}

/// With no refresh token left, an access token alone is a session that has ended, while no
/// tokens at all is a player who never signed in (offline nick or licence only). Only the first
/// is reported as `unauthorized`: the webview reads that as "session expired" and sends the
/// player to the sign-in screen, which would otherwise happen on every sign-in-only request.
fn without_refresh_token(has_access: bool) -> Refreshed {
    if has_access { Refreshed::Dead } else { Refreshed::SignedOut }
}

/// Serialized behind a mutex: concurrent callers hitting 401 at once would
/// reuse the same refresh token, which the server treats as compromise and
/// answers by invalidating the whole token family.
async fn refresh_session(used: Option<String>) -> Refreshed {
    let _guard = REFRESH_LOCK.lock().await;
    if sign_out_pending() {
        return Refreshed::SignedOut;
    }
    if let Some((access, refresh)) = unsaved_pair() {
        keep_pair(&access, &refresh);
    }
    let (current, stored_refresh) = match unsaved_pair() {
        Some((access, refresh)) => (Some(access), Some(refresh)),
        // One read for the pair: a failed second read used to look like "no refresh token", and
        // the session was ended while it was alive (04.11.2026: "the launcher logs me out").
        None => match crate::secrets::get_many(&[SEC_MILLIDA, SEC_MILLIDA_REFRESH]) {
            Ok(pair) => (pair[0].clone(), pair[1].clone()),
            // The vault is busy right now: the session is not gone, ask again later.
            Err(_) => return Refreshed::Unavailable,
        },
    };
    if current.is_some() && current != used {
        return Refreshed::Token(current.unwrap_or_default());
    }
    let Some(rt) = stored_refresh else { return without_refresh_token(current.is_some()) };
    if refresh_on_cooldown() {
        return Refreshed::Unavailable;
    }
    match millida_refresh(&rt).await {
        Ok((access, next)) => {
            keep_pair(&access, &next);
            set_refresh_cooldown(false);
            Refreshed::Token(access)
        }
        // Without dropping the condemned pair every later call retries the same
        // dead token seconds apart, and the account stays half-signed-in until
        // the launcher restarts.
        Err(e) => match verdict_for(&e) {
            RefreshVerdict::SessionOver => {
                if let Err(e) = millida_forget_session() {
                    eprintln!("[auth] не удалось очистить мёртвую сессию Millida: {e}");
                }
                set_refresh_cooldown(false);
                Refreshed::Dead
            }
            RefreshVerdict::TryLater => {
                set_refresh_cooldown(true);
                Refreshed::Unavailable
            }
        },
    }
}

/// The claims are read without checking the signature: the server checks it.
fn token_claims(jwt: &str) -> Option<Value> {
    use base64::Engine as _;
    let payload = jwt.split('.').nth(1)?;
    let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    serde_json::from_slice(&raw).ok()
}

/// When an access token ends: its `exp` claim, which only decides whether to renew early.
pub(crate) fn token_expiry(jwt: &str) -> Option<u64> {
    token_claims(jwt)?["exp"].as_u64()
}

/// Renews the account's token ahead of Play when it ends within `window`. Otherwise the first
/// request of the launch is refused, renews on the way and asks again: two more round trips
/// while the player waits. One renewal per token lifetime; a renewal on cooldown is not forced.
pub(crate) async fn refresh_millida_if_expiring(window: std::time::Duration) {
    let Some(token) = millida_token() else { return };
    let Some(exp) = token_expiry(&token) else { return };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if exp > now + window.as_secs() || refresh_on_cooldown() {
        return;
    }
    let _ = refresh_session(Some(token)).await;
}

/// The only way the launcher talks to the Millida API as the signed-in user:
/// the token is read from the vault here and never leaves the core.
pub async fn millida_api_auth(path: String, method: String, body: Option<Value>) -> Result<Value, String> {
    millida_api_auth_in(path, method, body, None, None, None).await
}

pub async fn millida_api_auth_in(
    path: String,
    method: String,
    body: Option<Value>,
    market: Option<&'static str>,
    lang: Option<&'static str>,
    tz: Option<&str>,
) -> Result<Value, String> {
    let method = method.to_uppercase();
    let call = Call { market, lang, tz, ..Call::new(&path, &method, body.as_ref()) };
    authed(&call).await.map_err(String::from)
}

/// A signed-in call that may hold its caller no longer than `budget` per request, with the
/// failure kept apart for callers that judge it by status. A renewal of the session in between
/// is not cut by the budget: a rotated pair dropped half-way signs the player out.
pub(crate) async fn millida_api_auth_within(path: &str, method: &str, body: Option<&Value>, budget: Duration) -> Result<Value, ApiFailure> {
    authed(&Call { budget, ..Call::new(path, method, body) }).await
}

async fn authed(call: &Call<'_>) -> Result<Value, ApiFailure> {
    let token = millida_token();
    let refused = match exchange(call, token.clone()).await {
        Err(failure) if failure.status == Some(401) => failure,
        done => return done,
    };
    match refresh_session(token).await {
        Refreshed::Token(fresh) => exchange(call, Some(fresh)).await,
        other => Err(unrenewed(&other).unwrap_or(refused)),
    }
}

/// What a call refused with 401 reports when its session was not renewed; None keeps the
/// refusal itself, for a player who is not signed in at all.
fn unrenewed(outcome: &Refreshed) -> Option<ApiFailure> {
    match outcome {
        Refreshed::Dead => Some(ApiFailure::session_over()),
        Refreshed::Unavailable => Some(ApiFailure::renewal_unreachable()),
        Refreshed::SignedOut | Refreshed::Token(_) => None,
    }
}

/// Uploads the website hosting screens may make: the file-manager chunk (POST, raw bytes, `offset` in the
/// query) and the resource pack (PUT, raw bytes). Nothing else gets a raw body through the core.
pub fn upload_route_allowed(path: &str, method: &str) -> bool {
    let route = path.split(['?', '#']).next().unwrap_or_default();
    let parts: Vec<&str> = route.split('/').collect();
    // "", "hosting", "servers", <id>, <tail...>
    if parts.len() < 5 || !parts[0].is_empty() || parts[1] != "hosting" || parts[2] != "servers" {
        return false;
    }
    let id_ok = !parts[3].is_empty() && parts[3].chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !id_ok || !webview_path_allowed(path) {
        return false;
    }
    matches!(
        (method, &parts[4..]),
        ("POST", ["files", "upload"]) | ("PUT", ["resource-pack"])
    )
}

/// One raw-body request to the API: the body is cut into 64 KB pieces as it goes out (no second full copy
/// in the HTTP layer) and `progress` hears how many bytes have left.
pub async fn millida_upload_raw_in(
    path: &str,
    method: &str,
    body: std::sync::Arc<Vec<u8>>,
    token: Option<String>,
    progress: std::sync::Arc<dyn Fn(u64) + Send + Sync>,
) -> Result<Value, String> {
    let resolved = api_url(path)?;
    let total = body.len();
    let stream = futures::stream::unfold((body, 0usize), move |(data, pos)| {
        let progress = progress.clone();
        async move {
            if pos >= data.len() {
                return None;
            }
            let end = (pos + 64 * 1024).min(data.len());
            let piece = data[pos..end].to_vec();
            progress(end as u64);
            Some((Ok::<Vec<u8>, std::io::Error>(piece), (data, end)))
        }
    });
    let mut req = match method {
        "PUT" => client().put(resolved.as_str()),
        _ => client().post(resolved.as_str()),
    };
    req = req
        .header(reqwest::header::CONTENT_TYPE, "application/octet-stream")
        .header(reqwest::header::CONTENT_LENGTH, total.to_string())
        .body(reqwest::Body::wrap_stream(stream));
    if let Some(t) = token.as_ref().filter(|t| !t.is_empty()) {
        req = req.header("Authorization", format!("Bearer {}", t));
    }
    let res = req.send().await.map_err(|e| net_err(&e))?;
    let status = res.status();
    let text = match read_capped(res, JSON_MAX_BYTES).await {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(e) if status.is_success() => return Err(e),
        Err(_) => String::new(),
    };
    if !status.is_success() {
        if status.as_u16() == 401 {
            return Err("http 401".into());
        }
        let msg = api_error_message(&text).unwrap_or_default();
        return Err(format!("http {}{}{}", status.as_u16(), if msg.is_empty() { "" } else { ": " }, msg));
    }
    parse_api_body(&text)
}

/// Same session handling as `millida_api_auth_in`: a 401 refreshes the token once and sends the body again.
pub async fn millida_upload_raw_auth(
    path: String,
    method: String,
    body: std::sync::Arc<Vec<u8>>,
    progress: std::sync::Arc<dyn Fn(u64) + Send + Sync>,
) -> Result<Value, String> {
    if !upload_route_allowed(&path, &method) {
        return Err("bad path".into());
    }
    let token = millida_token();
    let first = millida_upload_raw_in(&path, &method, body.clone(), token.clone(), progress.clone()).await;
    let Err(e) = first else { return first };
    if e != "http 401" {
        return Err(e);
    }
    match refresh_session(token).await {
        Refreshed::Token(fresh) => millida_upload_raw_in(&path, &method, body, Some(fresh), progress).await,
        Refreshed::Dead => Err(UNAUTHORIZED.into()),
        Refreshed::SignedOut | Refreshed::Unavailable => Err(e),
    }
}

/// Multipart upload to the same API, with the same path validation: the payload
/// is built in the core and the webview never names a URL or a file on disk.
pub async fn millida_upload(
    path: String,
    filename: String,
    mime: &str,
    bytes: Vec<u8>,
    fields: Vec<(String, String)>,
    token: Option<String>,
) -> Result<Value, String> {
    let resolved = api_url(&path)?;
    let mut form = reqwest::multipart::Form::new();
    for (key, value) in fields {
        form = form.text(key, value);
    }
    let part = reqwest::multipart::Part::bytes(bytes)
        .file_name(filename)
        .mime_str(mime)
        .map_err(|e| e.to_string())?;
    form = form.part("file", part);

    let mut req = client().post(resolved.as_str()).multipart(form);
    if let Some(t) = token.as_ref().filter(|t| !t.is_empty()) {
        req = req.header("Authorization", format!("Bearer {}", t));
    }
    // No retry: a multipart body is consumed by the send, and a repeated upload
    // would publish the same version twice.
    let res = req.send().await.map_err(|e| net_err(&e))?;
    let status = res.status();
    let text = match read_capped(res, JSON_MAX_BYTES).await {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(e) if status.is_success() => return Err(e),
        Err(_) => String::new(),
    };
    if !status.is_success() {
        if status.as_u16() == 401 {
            return Err("http 401".into());
        }
        return Err(api_error_message(&text).unwrap_or_else(|| format!("http {}", status.as_u16())));
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

/// One raw chunk of a file to the same API (`application/octet-stream`): the
/// bytes are read from disk in the core, the webview never names a file.
pub async fn millida_post_bytes(path: String, bytes: Vec<u8>, token: Option<String>) -> Result<Value, String> {
    let resolved = api_url(&path)?;
    let mut req = client()
        .post(resolved.as_str())
        .header("Content-Type", "application/octet-stream")
        .body(bytes);
    if let Some(t) = token.as_ref().filter(|t| !t.is_empty()) {
        req = req.header("Authorization", format!("Bearer {}", t));
    }
    let res = req.send().await.map_err(|e| net_err(&e))?;
    let status = res.status();
    let text = match read_capped(res, JSON_MAX_BYTES).await {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(e) if status.is_success() => return Err(e),
        Err(_) => String::new(),
    };
    if !status.is_success() {
        if status.as_u16() == 401 {
            return Err("http 401".into());
        }
        return Err(api_error_message(&text).unwrap_or_else(|| format!("http {}", status.as_u16())));
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

pub async fn millida_post_bytes_auth(path: String, bytes: Vec<u8>) -> Result<Value, String> {
    let token = millida_token();
    let first = millida_post_bytes(path.clone(), bytes.clone(), token.clone()).await;
    let Err(e) = first else { return first };
    if e != "http 401" {
        return Err(e);
    }
    match refresh_session(token).await {
        Refreshed::Token(fresh) => millida_post_bytes(path, bytes, Some(fresh)).await,
        Refreshed::Dead => Err(UNAUTHORIZED.into()),
        Refreshed::SignedOut | Refreshed::Unavailable => Err(e),
    }
}

pub async fn millida_upload_auth(
    path: String,
    filename: String,
    mime: &str,
    bytes: Vec<u8>,
    fields: Vec<(String, String)>,
) -> Result<Value, String> {
    let token = millida_token();
    let first = millida_upload(
        path.clone(),
        filename.clone(),
        mime,
        bytes.clone(),
        fields.clone(),
        token.clone(),
    )
    .await;
    let Err(e) = first else { return first };
    if e != "http 401" {
        return Err(e);
    }
    match refresh_session(token).await {
        Refreshed::Token(fresh) => millida_upload(path, filename, mime, bytes, fields, Some(fresh)).await,
        Refreshed::Dead => Err(UNAUTHORIZED.into()),
        Refreshed::SignedOut | Refreshed::Unavailable => Err(e),
    }
}

static SIGN_OUT_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn sign_out_marker() -> std::path::PathBuf {
    data_dir().join("millida-sign-out-pending")
}

fn drop_sign_out_marker() {
    if let Err(e) = std::fs::remove_file(sign_out_marker()) {
        if e.kind() != std::io::ErrorKind::NotFound {
            eprintln!("[auth] sign-out marker was not removed: {e}");
        }
    }
}

/// The player's own sign-out. A vault that refuses it leaves a marker on disk, so the tokens are
/// still erased by a later session check, also after a restart.
pub fn millida_sign_out() -> Result<(), String> {
    let _guard = SIGN_OUT_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let result = millida_forget_session();
    match &result {
        Ok(()) => drop_sign_out_marker(),
        Err(_) => {
            if let Err(e) = std::fs::write(sign_out_marker(), b"") {
                eprintln!("[auth] sign-out marker was not written: {e}");
            }
        }
    }
    result
}

pub fn finish_pending_sign_out() {
    let _guard = SIGN_OUT_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if !sign_out_marker().exists() {
        return;
    }
    match millida_forget_session() {
        Ok(()) => drop_sign_out_marker(),
        Err(e) => eprintln!("[auth] pending sign-out is still waiting: {e}"),
    }
}

/// Tokens the player asked to erase are not used while the vault keeps them from being erased.
fn sign_out_pending() -> bool {
    finish_pending_sign_out();
    sign_out_marker().exists()
}

/// Under one lock, so a pending sign-out cannot erase the new session. The marker goes only after
/// the new session is stored: a refused sign-in must not cancel the sign-out it came after.
fn store_login_after_sign_out(pairs: Vec<(String, String)>) -> Result<(), String> {
    let _guard = SIGN_OUT_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if sign_out_marker().exists() {
        millida_forget_session()?;
    }
    crate::secrets::store_login(pairs)?;
    drop_sign_out_marker();
    Ok(())
}

pub fn millida_forget_session() -> Result<(), String> {
    set_unsaved_pair(None);
    for key in [SEC_MILLIDA, SEC_MILLIDA_REFRESH, SEC_MILLIDA_LEGACY, SEC_MILLIDA_GAME_PROFILE] {
        crate::secrets::delete(key)?;
    }
    Ok(())
}

const REFRESH_COOKIE: &str = "rt2";

fn cookie_value(header: &str, name: &str) -> Option<String> {
    let first = header.split(';').next()?.trim();
    let (k, v) = first.split_once('=')?;
    if k.trim() == name && !v.is_empty() { Some(v.to_string()) } else { None }
}

/// Returns (access, next refresh). The rotated refresh token arrives only in a
/// Set-Cookie header; missing it trips server-side reuse detection, which
/// invalidates the whole token family.
// Session refresh: the refresh token goes to api.millida.net, the new one comes back in the rt2 cookie.
pub async fn millida_refresh(refresh_token: &str) -> Result<(String, String), String> {
    // The second try goes to the next address: a refresh that got no answer from one may have been rotated
    // there, and the server still honours the spent token for its grace window (see REFRESH_ATTEMPT).
    let bases = api_hosts::alternates(MILLIDA_API);
    let spare = bases.get(1).unwrap_or(&bases[0]).clone();
    refresh_at_bases([bases[0].as_str(), spare.as_str()], refresh_token, [api_client(), api_spare_client()], REFRESH_ATTEMPT).await
}

/// The server answers a spent refresh token with a fresh pair only for 60 s
/// after it rotated it (REFRESH_ROTATION_GRACE_MS in trade-api); later it is
/// treated as stolen and the session is revoked. When the rotated pair is lost
/// on the way back, the client's 60 s read timeout plus the 30 s cooldown put
/// the resend at about 90 s, past that window. Two attempts of this length fit
/// inside it.
const REFRESH_ATTEMPT: std::time::Duration = std::time::Duration::from_secs(20);

enum RefreshFailure {
    /// The server gave its verdict: sending the same token again changes nothing.
    Answered(String),
    /// No verdict reached us, yet the server may already have rotated the pair.
    Unanswered(String),
    /// A shield's 5xx: the service never saw the call, so only another address is worth asking (never the same one).
    Shield(String),
}

#[cfg(test)]
async fn refresh_at(
    base: &str,
    refresh_token: &str,
    clients: [reqwest::Client; 2],
    attempt: std::time::Duration,
) -> Result<(String, String), String> {
    refresh_at_bases([base, base], refresh_token, clients, attempt).await
}

async fn refresh_at_bases(
    [base, spare_base]: [&str; 2],
    refresh_token: &str,
    [first, spare]: [reqwest::Client; 2],
    attempt: std::time::Duration,
) -> Result<(String, String), String> {
    match refresh_once(&first, base, refresh_token, attempt).await {
        Ok(pair) => {
            api_hosts::note_success(base);
            Ok(pair)
        }
        Err(RefreshFailure::Answered(e)) => Err(e),
        Err(RefreshFailure::Shield(e)) if spare_base == base => Err(e),
        Err(RefreshFailure::Unanswered(_) | RefreshFailure::Shield(_)) => match refresh_once(&spare, spare_base, refresh_token, attempt).await {
            Ok(pair) => {
                api_hosts::note_success(spare_base);
                Ok(pair)
            }
            Err(RefreshFailure::Answered(e) | RefreshFailure::Unanswered(e) | RefreshFailure::Shield(e)) => Err(e),
        },
    }
}

fn refresh_rejected(body: &Value) -> bool {
    const INVALID_TOKEN: &str = "E772eb00028";
    const SESSION_ENDED: &str = "E311bf7c1c1";
    const SESSION_COMPROMISED: &str = "E640cb91928";
    matches!(body["code"].as_str(), Some(INVALID_TOKEN | SESSION_ENDED | SESSION_COMPROMISED))
}

async fn refresh_once(
    c: &reqwest::Client,
    base: &str,
    refresh_token: &str,
    attempt: std::time::Duration,
) -> Result<(String, String), RefreshFailure> {
    let res = c
        .post(format!("{}/auth/refresh", base))
        .timeout(attempt)
        .json(&serde_json::json!({ "refreshToken": refresh_token }))
        .send()
        .await
        .map_err(|e| RefreshFailure::Unanswered(net_err(&e)))?;
    if !res.status().is_success() {
        let code = res.status().as_u16();
        // A shield's 5xx never reached the service: nothing was rotated, so the next address may try.
        if api_hosts::failover_status(code) {
            return Err(RefreshFailure::Shield(format!("http {}", code)));
        }
        if code == 401 {
            let body = res.json::<Value>().await.map_err(|e| RefreshFailure::Shield(e.to_string()))?;
            if !refresh_rejected(&body) {
                return Err(RefreshFailure::Shield("unconfirmed refresh refusal".into()));
            }
        }
        return Err(RefreshFailure::Answered(format!("http {}", code)));
    }
    let cookie = res
        .headers()
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .find_map(|c| cookie_value(c, REFRESH_COOKIE));
    let body: Value = res.json().await.map_err(|e| RefreshFailure::Unanswered(e.to_string()))?;
    let access = body["accessToken"].as_str().unwrap_or_default().to_string();
    if access.is_empty() {
        return Err(RefreshFailure::Answered("в ответе нет accessToken".into()));
    }
    // The server also puts the rotated token in the body for a client without a cookie jar. A shield
    // or proxy that eats Set-Cookie must not leave us holding the spent token: the next refresh with
    // it is judged reuse and ends the whole session (prod 27-30.11: ~1200 launcher sessions).
    let next = cookie
        .or_else(|| body["refreshToken"].as_str().map(str::trim).filter(|t| !t.is_empty()).map(str::to_string))
        .unwrap_or_else(|| refresh_token.to_string());
    Ok((access, next))
}

/// The socket channel that announces the approval. Only a well-formed name is
/// passed on: the webview subscribes to it anonymously.
fn login_channel(value: Option<&Value>) -> Option<String> {
    let name = value?.as_str()?;
    let hash = name.strip_prefix("login:")?;
    let ok = hash.len() == 32 && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    ok.then(|| name.to_string())
}

fn login_poll_answer(status: &str, channel: Option<&Value>) -> Value {
    match login_channel(channel) {
        Some(channel) if status == "pending" => serde_json::json!({ "status": status, "channel": channel }),
        _ => serde_json::json!({ "status": status }),
    }
}

/// Device-code login. The issued pair goes straight into the vault, so the
/// webview only ever learns who signed in.
pub async fn millida_login_poll(device_code: String) -> Result<Value, String> {
    let body = serde_json::json!({ "deviceCode": device_code });
    let r = millida_api("/auth/launcher/poll".into(), "POST".into(), Some(body), None).await?;
    let status = r["status"].as_str().unwrap_or_default().to_string();
    if status != "ok" {
        return Ok(login_poll_answer(&status, r.get("channel")));
    }
    let access = r["accessToken"].as_str().unwrap_or_default();
    if access.is_empty() {
        return Err("в ответе нет accessToken".into());
    }
    let mut pairs = vec![(SEC_MILLIDA.to_string(), access.to_string())];
    if let Some(rt) = r["refreshToken"].as_str().filter(|s| !s.is_empty()) {
        pairs.push((SEC_MILLIDA_REFRESH.to_string(), rt.to_string()));
    }
    let _guard = REFRESH_LOCK.lock().await;
    store_login_after_sign_out(pairs)?;
    set_unsaved_pair(None);
    set_refresh_cooldown(false);
    Ok(serde_json::json!({ "status": "ok", "user": r["user"].clone() }))
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_busy_server_names_its_wait_in_the_failure() {
        assert_eq!(retry_after_of(&failure_text(429, "", Some(7))), Some(7));
        assert_eq!(retry_after_of(&failure_text(503, "", None)), None, "no header, no wait");
        assert_eq!(retry_after_of("http 429: Слишком часто; Retry-After: 30"), Some(30));
    }

    #[test]
    fn raw_upload_only_reaches_the_hosting_upload_routes() {
        assert!(upload_route_allowed("/hosting/servers/abc-1/files/upload?path=%2Fworld.zip&offset=0", "POST"));
        assert!(upload_route_allowed("/hosting/servers/abc-1/resource-pack?name=a.zip", "PUT"));
        assert!(!upload_route_allowed("/hosting/servers/abc-1/files/upload", "PUT"));
        assert!(!upload_route_allowed("/hosting/servers/abc-1/resource-pack", "POST"));
        assert!(!upload_route_allowed("/hosting/servers/abc-1/files/delete", "POST"));
        assert!(!upload_route_allowed("/hosting/servers/../files/upload", "POST"));
        assert!(!upload_route_allowed("/hosting/servers/a%2Fb/files/upload", "POST"));
        assert!(!upload_route_allowed("/me/avatar", "POST"));
        assert!(!upload_route_allowed("/hosting/servers//files/upload", "POST"));
    }

    use super::{
        api_url, catalog_key, catalog_sum, etag_key, failure_text, retry_after_of, insufficient_funds_detail, read_catalog_copy, write_catalog_copy, CatalogMark, CATALOG_COPY, lang_header, tz_header, login_poll_answer, market_header, refresh_on_cooldown, remember_in, repeatable, webview_path_allowed, set_refresh_cooldown,
        upload_route_allowed, verdict_for, without_pause, without_refresh_token, mod_token_of, ModToken, RefreshPause, RefreshVerdict, Refreshed, Tagged, ETAG_CACHE_BUDGET, MILLIDA_API, UNAUTHORIZED,
    };
    use std::collections::BTreeMap;

    #[test]
    fn only_a_name_that_did_not_resolve_waits_for_the_network() {
        use super::{network_wait, ApiFailure, NETWORK_WAITS};
        use std::time::Duration;
        let s = Duration::from_secs;
        let dns = ApiFailure::unanswered(format!("нет связи (Этот хост неизвестен. (os error 11001) — {})", crate::engine::DNS_HINT));
        let slow = ApiFailure::unanswered("нет связи (operation timed out — сервер не ответил вовремя: проверь интернет и VPN)".into());
        let answered = ApiFailure::answered(502, "", None);
        assert_eq!(network_wait(&dns, s(0), s(20), 0), Some(s(1)), "the first wait is short: the network is usually a moment away");
        assert_eq!(network_wait(&dns, s(3), s(20), 2), Some(s(3)), "the waits grow");
        assert_eq!(network_wait(&dns, s(16), s(20), 3), None, "no room in the budget: the player gets the answer, not a hung screen");
        assert_eq!(network_wait(&dns, s(0), s(60), NETWORK_WAITS.len()), None, "the rounds end even for a held poll");
        assert_eq!(network_wait(&slow, s(0), s(20), 0), None, "a call that got no answer may have reached the service: no free repeat");
        assert_eq!(network_wait(&answered, s(0), s(20), 0), None, "an answer of the service is final");
        let total: Duration = NETWORK_WAITS.iter().sum();
        assert!(total + super::NETWORK_TRY < Duration::from_secs(25), "all the waits fit in about one read budget");
    }

    #[test]
    fn the_mod_token_answer_tells_a_lost_token_from_no_session() {
        let cases = [
            (Ok(serde_json::json!({ "token": " t " })), ModToken::Issued("t".into()), "the token is trimmed"),
            (Ok(serde_json::json!({ "token": "" })), ModToken::Failed, "an empty token is a failure the launch retries"),
            (Ok(serde_json::json!({})), ModToken::Failed, "an answer without a token is a failure"),
            (Err("http 502".to_string()), ModToken::Failed, "a server error loses the player's items for this launch"),
            (Err(UNAUTHORIZED.to_string()), ModToken::NoSession, "a dead session cannot be helped by a retry"),
        ];
        for (answer, expected, why) in cases {
            assert_eq!(mod_token_of(answer), expected, "{}", why);
        }
    }

    #[test]
    fn a_launch_without_an_answer_gets_the_token_of_an_earlier_one() {
        use super::{or_kept_token, KeptModToken, ModToken, MOD_TOKEN_REUSE};
        use std::time::Duration;
        let now = std::time::Instant::now();
        let me = || Some("me".to_string());
        let keep = || Some(KeptModToken { subject: "me".into(), token: "old".into(), issued: now });
        let cases = [
            (ModToken::Failed, me(), Duration::ZERO, ModToken::Kept("old".into()), "the service is silent: the items stay in the game"),
            (ModToken::Failed, me(), MOD_TOKEN_REUSE, ModToken::Failed, "a token about to run out would drop the items in the middle of the game"),
            (ModToken::Failed, Some("other".to_string()), Duration::ZERO, ModToken::Failed, "another account must not wear these items"),
            (ModToken::Failed, None, Duration::ZERO, ModToken::Failed, "an account nobody can name matches no one"),
            (ModToken::Issued("new".into()), me(), Duration::ZERO, ModToken::Issued("new".into()), "a fresh one is always better"),
            (ModToken::NoSession, me(), Duration::ZERO, ModToken::NoSession, "signed out is signed out"),
        ];
        for (got, subject, age, expected, why) in cases {
            assert_eq!(or_kept_token(got, subject, &mut keep(), now + age), expected, "{why}");
        }

        let mut kept = None;
        assert_eq!(or_kept_token(ModToken::Failed, me(), &mut kept, now), ModToken::Failed, "nothing to fall back on yet");
        or_kept_token(ModToken::Issued("t".into()), me(), &mut kept, now);
        assert_eq!(or_kept_token(ModToken::Failed, me(), &mut kept, now), ModToken::Kept("t".into()), "the first answer is what the next launch falls back on");
        or_kept_token(ModToken::NoSession, me(), &mut kept, now);
        assert_eq!(or_kept_token(ModToken::Failed, me(), &mut kept, now), ModToken::Failed, "a refusal forgets it");
    }

    #[test]
    fn only_reads_are_asked_twice() {
        // (method, path, repeatable, why this case is pinned)
        let cases: [(&str, &str, bool, &str); 9] = [
            ("POST", "/rubies/cases/open", true, "the body carries an idempotency key: the server answers a repeat with the stored result"),
            ("POST", "/rubies/gifts/abc/open", true, "opening a gift twice returns the same gift: a hung socket must not freeze the box"),
            ("POST", "/rubies/chests/abc/open", true, "the server answers a repeat with the rewards stored on the chest"),
            ("POST", "/rubies/chests/abc/reroll", false, "only the opening of a chest is answered twice the same way"),
            ("GET", "/launcher/wardrobe", true, "a read can be asked twice: the spare pool answers for a hung socket"),
            ("POST", "/cosmetics/equipped", true, "what the player wears is read by POST: without a repeat the lobby figure waits on a hung socket"),
            ("POST", "/cosmetics/equipped?fresh=1", true, "a query string does not turn the read into a write"),
            ("POST", "/cosmetics/wardrobe", false, "a repeated write would apply the outfit twice"),
            ("DELETE", "/cosmetics/equipped", false, "only the reading method of the address is repeatable"),
        ];
        for (method, path, expected, why) in cases {
            assert_eq!(repeatable(method, path), expected, "{}", why);
        }
    }

    #[test]
    fn a_launch_key_is_asked_again_but_never_twice_at_once() {
        // (method, path, repeatable, hedgeable, why this case is pinned)
        let cases: [(&str, &str, bool, bool, &str); 5] = [
            ("POST", "/catalog/packs/arcania-2/launch-token", true, false, "a hung socket ate the whole wait; two keys at once could cancel each other"),
            ("POST", "/catalog/packs/arcania-2/redeem", false, false, "a key redeemed twice answers «already used»"),
            ("GET", "/catalog/packs/arcania-2/launch-token", true, false, "only issued by POST, and never in parallel"),
            ("POST", "/launcher/launch-token", false, false, "only the route of a pack"),
            ("POST", "/launcher/game-session", true, true, "a spare session is still asked in parallel"),
        ];
        for (method, path, again, parallel, why) in cases {
            assert_eq!((repeatable(method, path), super::hedgeable(method, path)), (again, parallel), "{}", why);
        }
    }

    #[test]
    fn a_game_session_is_the_only_write_asked_twice() {
        // (method, path, repeatable, why this case is pinned)
        let cases: [(&str, &str, bool, &str); 4] = [
            ("POST", "/launcher/game-session", true, "a hung socket otherwise outlasts the launch budget and the player starts offline; the spare session is a token nobody uses"),
            ("POST", "/launcher/game-texture", false, "a repeated upload would write the skin twice"),
            ("POST", "/auth/refresh", false, "a refresh token spent twice makes the server revoke the whole session"),
            ("PUT", "/launcher/game-session", false, "only the issuing method of the address is repeatable"),
        ];
        for (method, path, expected, why) in cases {
            assert_eq!(repeatable(method, path), expected, "{}", why);
        }
    }

    #[test]
    fn a_remembered_answer_is_replayed_only_to_its_own_account_and_address() {
        let url = "https://api.millida.net/v2/cosmetics/catalog";
        let alice = "token-alice".to_string();
        let bob = "token-bob".to_string();
        let mut cache: BTreeMap<String, Tagged> = BTreeMap::new();
        remember_in(&mut cache, etag_key(Some(&alice), url, None, None, None), "\"v1\"".into(), "{\"items\":[]}".into());
        // (account, address, expected etag, why this case is pinned)
        let cases: [(Option<&String>, &str, Option<&str>, &str); 4] = [
            (Some(&alice), url, Some("\"v1\""), "the same session asks again and gets a 304 instead of 1.4 MB"),
            (Some(&bob), url, None, "another account must never see a personal answer cached for the first one"),
            (None, url, None, "a signed-out call is a different audience from a signed-in one"),
            (Some(&alice), "https://api.millida.net/v2/cosmetics/owned", None, "one address never answers for another"),
        ];
        for (account, address, expected, why) in cases {
            let got = cache.get(&etag_key(account, address, None, None, None)).map(|t| t.etag.as_str());
            assert_eq!(got, expected, "{}", why);
        }
        assert!(
            !cache.contains_key(&etag_key(Some(&alice), url, Some("EN"), None, None)),
            "a rating cached for the Russian market must never answer for the English one",
        );
        assert!(
            !cache.contains_key(&etag_key(Some(&alice), url, None, Some("en"), None)),
            "names cached in one interface language must never be replayed after switching to another",
        );
        assert!(
            !cache.contains_key(&etag_key(Some(&alice), url, None, None, Some("Asia/Kolkata"))),
            "prices cached for a ruble or dollar buyer must never be replayed to a rupee one",
        );
    }

    fn jwt(sub: &str, exp: u64) -> String {
        use base64::Engine as _;
        let claims = serde_json::json!({ "sub": sub, "exp": exp }).to_string();
        format!("h.{}.s", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(claims))
    }

    fn catalog_root(name: &str) -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!("millida-catalog-copy-{}-{}", std::process::id(), name));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).expect("temp root");
        root
    }

    #[test]
    fn the_catalog_copy_survives_a_restart_for_its_own_request_only() {
        let root = catalog_root("owner");
        let path = "/cosmetics/catalog?lang=ru";
        let url = "https://api.millida.net/v2/cosmetics/catalog?lang=ru";
        let (alice, renewed, bob, opaque) = (jwt("alice", 1), jwt("alice", 2), jwt("bob", 1), "opaque-token".to_string());
        let key = |token: Option<&String>, url: &str, market: Option<&str>, lang: Option<&str>, tz: Option<&str>| {
            catalog_key("GET", path, token, url, market, lang, tz).unwrap_or_default()
        };
        let own = key(Some(&alice), url, None, Some("ru"), None);
        write_catalog_copy(&root, &own, "\"v1\"", "{\"items\":[]}").expect("write");
        // (key asked for, answered, why this case is pinned)
        let cases: [(String, bool, &str); 8] = [
            (own.clone(), true, "the next start asks with the stored ETag and a 304 replaces the whole catalog"),
            (key(Some(&renewed), url, None, Some("ru"), None), true, "a renewed token is the same account, or every renewal downloads the catalog again"),
            (key(Some(&bob), url, None, Some("ru"), None), false, "the catalog differs per account and must not cross to another one"),
            (key(None, url, None, Some("ru"), None), false, "a signed-out call is a different audience from a signed-in one"),
            (key(Some(&alice), "https://api.millida.net/v2/cosmetics/catalog?lang=de", None, Some("de"), None), false, "names in one language never stand in for another"),
            (key(Some(&alice), url, Some("EN"), Some("ru"), None), false, "another market is another answer"),
            (key(Some(&alice), url, None, Some("ru"), Some("Asia/Kolkata")), false, "another price region is another answer"),
            (key(Some(&opaque), url, None, Some("ru"), None), false, "a token without an account id has no copy at all"),
        ];
        for (asked, answered, why) in cases {
            let got = read_catalog_copy(&root, &asked).map(|t| (t.etag, t.body));
            let want = answered.then(|| ("\"v1\"".to_string(), "{\"items\":[]}".to_string()));
            assert_eq!(got, want, "{}", why);
        }
        assert_eq!(catalog_key("GET", path, Some(&opaque), url, None, Some("ru"), None), None, "an unreadable token must not fall into the anonymous copy");
        for (method, path) in [("POST", path), ("GET", "/cosmetics/owned"), ("GET", "/cosmetics/catalogue"), ("GET", "/rubies/balance")] {
            assert_eq!(catalog_key(method, path, None, url, None, None, None), None, "{method} {path}: only the catalog is written to disk");
        }
        let file = std::fs::read_to_string(root.join(CATALOG_COPY)).expect("copy");
        assert!(!file.contains(&alice) && !file.contains("alice"), "neither the token nor the account id may reach the disk");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_damaged_catalog_copy_is_a_miss() {
        let root = catalog_root("damaged");
        let file = root.join(CATALOG_COPY);
        assert!(read_catalog_copy(&root, "k").is_none(), "no file is a miss");
        write_catalog_copy(&root, "k", "\"v1\"", "{\"items\":[1]}").expect("write");
        let good = std::fs::read_to_string(&file).expect("copy");
        let big = "x".repeat(ETAG_CACHE_BUDGET / 4 + 2048);
        let mark = CatalogMark { key: "k".into(), etag: "\"v1\"".into(), sum: catalog_sum("\"v1\"", &big) };
        let oversized = format!("{}
{}", serde_json::to_string(&mark).expect("mark"), big);
        // (file content, why this case is pinned)
        let cases: [(Vec<u8>, &str); 7] = [
            (Vec::new(), "an empty file"),
            (b"garbage".to_vec(), "a file of something else"),
            (good.as_bytes()[..good.len() - 3].to_vec(), "a truncated body would be confirmed by every 304"),
            (good.replace("[1]", "[2]").into_bytes(), "a changed body is not what the ETag describes"),
            (good.replace("v1", "v9").into_bytes(), "a changed ETag would pin the old body"),
            (vec![0xff, 0xfe, b'\n', b'{', b'}'], "bytes that are not text"),
            (oversized.into_bytes(), "a file over the limit is not read into memory"),
        ];
        for (content, why) in cases {
            std::fs::write(&file, content).expect("damage");
            assert!(read_catalog_copy(&root, "k").is_none(), "{}", why);
        }
        write_catalog_copy(&root, "k", "\"v\r1\"", "{}").expect("write");
        assert!(read_catalog_copy(&root, "k").is_none(), "an ETag that cannot be a header would fail the whole request");
        write_catalog_copy(&root, "k", "\"v2\"", "{\"items\":[3]}").expect("write");
        assert_eq!(read_catalog_copy(&root, "k").map(|t| t.etag).as_deref(), Some("\"v2\""), "a new answer repairs the file");
        write_catalog_copy(&root, "k", "\"v3\"", &"x".repeat(ETAG_CACHE_BUDGET / 4 + 1)).expect("write");
        assert_eq!(read_catalog_copy(&root, "k").map(|t| t.etag).as_deref(), Some("\"v2\""), "an oversized answer is not written");
        let names: Vec<_> = std::fs::read_dir(root.join("cache")).expect("dir").flatten().map(|e| e.file_name()).collect();
        assert_eq!(names, ["cosmetics-catalog.etag"], "no temporary files are left behind");
        let _ = std::fs::remove_dir_all(&root);
    }

    type MarketCase<'a> = (Option<&'a str>, Result<Option<&'a str>, ()>, &'a str);

    #[test]
    fn only_known_markets_reach_the_header() {
        let cases: [MarketCase; 5] = [
            (None, Ok(None), "no market keeps the request exactly as before"),
            (Some("RU"), Ok(None), "Russian is the API default and needs no header"),
            (Some("EN"), Ok(Some("EN")), "the English catalogue is asked for by its header"),
            (Some("en\r\nX-Evil: 1"), Err(()), "a webview value must never become a header of its own"),
            (Some("DE"), Err(()), "an unknown market is refused rather than silently served Russian"),
        ];
        for (input, want, why) in cases {
            assert_eq!(market_header(input).map_err(|_| ()), want, "{:?}: {}", input, why);
        }
    }

    #[test]
    fn only_launcher_languages_reach_the_header() {
        // (from the webview, header sent, why this case is pinned)
        type Case<'a> = (Option<&'a str>, Result<Option<&'a str>, ()>, &'a str);
        let cases: [Case; 5] = [
            (None, Ok(None), "a request without a language stays exactly as before"),
            (Some("ru"), Ok(Some("ru")), "Russian is priced in rubles"),
            (Some("pt-BR"), Ok(Some("pt-BR")), "a regional code passes as the launcher spells it"),
            (Some("ru\r\nX-Evil: 1"), Err(()), "a webview value must never become a header of its own"),
            (Some("xx"), Err(()), "a language the launcher does not have is refused"),
        ];
        for (input, want, why) in cases {
            assert_eq!(lang_header(input).map_err(|_| ()), want, "{:?}: {}", input, why);
        }
    }

    #[test]
    fn only_iana_time_zones_reach_the_header() {
        let long = format!("Asia/{}", "a".repeat(64));
        type Case<'a> = (Option<&'a str>, Option<&'a str>, &'a str);
        let cases: [Case; 9] = [
            (None, None, "a request without a zone stays exactly as before"),
            (Some("Asia/Kolkata"), Some("Asia/Kolkata"), "an Indian clock is sent as the webview names it"),
            (Some(" Asia/Dhaka "), Some("Asia/Dhaka"), "surrounding spaces are not part of the zone"),
            (Some("America/Argentina/Buenos_Aires"), Some("America/Argentina/Buenos_Aires"), "a three-part zone is a real IANA name"),
            (Some("Etc/GMT+5"), Some("Etc/GMT+5"), "offset zones keep their sign"),
            (Some("UTC"), None, "a bare name carries no region"),
            (Some("Asia/Kolkata\r\nX-Evil: 1"), None, "a webview value must never become a header of its own"),
            (Some("Asia/Kol kata"), None, "a space is never part of a zone"),
            (Some(long.as_str()), None, "an overlong value is dropped"),
        ];
        for (input, want, why) in cases {
            assert_eq!(tz_header(input), want, "{:?}: {}", input, why);
        }
    }

    #[test]
    fn the_v3_root_keeps_requests_inside_v3() {
        let inside = super::api_url_at(super::MILLIDA_API_V3, "/launcher/telemetry").expect("a v3 route must resolve");
        assert_eq!(inside.as_str(), "https://api.millida.net/v3/launcher/telemetry", "the ticketed route must go to /v3");
        assert!(super::api_url_at(super::MILLIDA_API_V3, "/../v2/auth/refresh").is_err(), "a dot segment must not walk out of /v3");
        let v2 = super::api_url_at(MILLIDA_API, "/launcher/telemetry").expect("a v2 route must resolve");
        assert!(v2.path().starts_with("/v2/"), "the plain root must stay on /v2: old routes depend on it");
    }

    /// The second address of the list takes the token the same way as the first, and only the list does.
    #[test]
    fn the_second_address_takes_the_token_and_keeps_the_same_checks() {
        let roots = crate::engine::core::api_hosts::alternates_at(MILLIDA_API, 0);
        assert_eq!(roots, ["https://api.millida.net/v2", "https://api.millida.trade/v2"]);
        let on_trade = super::api_url_at(&roots[1], "/auth/me").expect("a route on the second address must resolve");
        assert_eq!(on_trade.as_str(), "https://api.millida.trade/v2/auth/me");
        assert!(super::api_url_at(&roots[1], "/../v3/auth/me").is_err(), "a dot segment must not walk out of /v2 there either");
        assert!(super::api_url_at(&roots[1], "//evil.example/x").is_err(), "a swapped host must not pass on the second address");
        assert!(super::api_url_at(&roots[1], "@evil.example/x").is_err());
        for foreign in ["https://evil.example/v2", "https://api.millida.trade.evil.example/v2", "http://api.millida.trade/v2"] {
            assert_eq!(crate::engine::core::api_hosts::alternates_at(foreign, 1), [foreign], "an address outside the list gets no alternate: {foreign}");
        }
    }

    #[test]
    fn an_address_gives_way_only_after_a_network_failure_or_a_shield_5xx() {
        let answered = |status: u16| super::ApiFailure::answered(status, "", None);
        let silent = || super::ApiFailure::unanswered("нет связи".into());
        for status in [502u16, 503, 504, 521, 522, 523] {
            assert!(super::api_address_failed(&answered(status), false), "{status}: the service was never reached, even a write may go on");
        }
        for status in [400u16, 401, 403, 404, 429, 500] {
            assert!(!super::api_address_failed(&answered(status), true), "{status} is the service's own answer");
        }
        assert!(super::api_address_failed(&silent(), true), "a read with no answer asks the next address");
        assert!(!super::api_address_failed(&silent(), false), "a write that may have been done is not repeated");
    }

    #[test]
    fn only_a_routed_launcher_sends_its_own_calls_to_v3() {
        // (server said v3, method, path, goes to /v3, why this case is pinned)
        let cases: [(bool, &str, &str, bool, &str); 6] = [
            (false, "GET", "/friends", false, "the flag is off: every call stays on /v2, exactly as before"),
            (false, "POST", "/launcher/heartbeat", false, "the flag is off: writes stay on /v2 too"),
            (true, "GET", "/friends", true, "the flag is on: a personal read goes to /v3"),
            (true, "POST", "/launcher/heartbeat", true, "the flag is on: a write goes to /v3"),
            (true, "GET", "/launcher/api-route?channel=beta", false, "the route check itself always asks /v2"),
            (true, "GET", "/launcher/mr/v2/search?query=sodium", false, "a shared catalog answer stays on /v2 for the shield's cache"),
        ];
        for (routed, method, path, want, why) in cases {
            assert_eq!(super::goes_to_v3(routed, method, path), want, "{method} {path}: {why}");
        }
    }

    #[test]
    fn a_v3_failure_goes_to_v2_only_when_that_is_safe() {
        let failure = |status: Option<u16>, code: Option<&str>| super::ApiFailure {
            status,
            code: code.map(str::to_string),
            message: None,
            text: String::new(),
        };
        // (failure, repeatable, falls back, why this case is pinned)
        let cases: [(super::ApiFailure, bool, bool, &str); 10] = [
            (failure(Some(403), Some("CAPTCHA_REQUIRED")), false, true, "no solved captcha: the gate refused before the service, a write goes to /v2 too"),
            (failure(Some(503), Some("CAPTCHA_UNCONFIGURED")), false, true, "the gate has no keys: nothing reached the service"),
            (failure(Some(429), None), false, true, "a limit of /v3 refused before the service"),
            (failure(None, None), true, true, "no answer for a read: /v2 is asked"),
            (failure(Some(502), None), true, true, "a server error for a read: /v2 is asked"),
            (failure(None, None), false, false, "no answer for a write: it may have happened, so it is not sent twice"),
            (failure(Some(500), None), false, false, "a server error for a write: it may have happened, so it is not sent twice"),
            (failure(Some(403), Some("FORBIDDEN")), true, false, "a refusal of the service itself is its answer, /v2 would say the same"),
            (failure(Some(404), None), true, false, "a not found is an answer"),
            (failure(Some(401), None), true, false, "a 401 goes to the session renewal, not to /v2"),
        ];
        for (f, repeatable, want, why) in cases {
            assert_eq!(super::v3_falls_back(&f, repeatable), want, "{:?}: {}", f.status, why);
        }
    }

    #[test]
    fn only_a_milli_call_the_service_did_not_know_goes_to_v2() {
        let failure = |status: Option<u16>, code: Option<&str>| super::ApiFailure { status, code: code.map(str::to_string), message: None, text: "x".into() };
        // (failure, path, asked again on /v2, why this case is pinned)
        let cases: [(super::ApiFailure, &str, bool, &str); 8] = [
            (failure(Some(400), None), "/catalog/milli/messages?lang=ru", true, "a question with the build's facts refused by the older Milli"),
            (failure(Some(404), None), "/catalog/milli/doctor", true, "the service without the agent has no doctor"),
            (failure(Some(404), Some("not_found")), "/catalog/milli/messages", false, "Milli's own words: the conversation is gone"),
            (failure(Some(400), Some("E274d9e6931")), "/catalog/milli/messages", false, "Milli refused in words, the service gave them a code: /v2 would say the same"),
            (failure(Some(429), Some("milli_limit")), "/catalog/milli/messages", false, "the day's questions are used up on both addresses"),
            (failure(Some(502), Some("milli_model")), "/catalog/milli/messages", false, "Milli saw the question, and a repeat could cost the player a second one"),
            (failure(None, None), "/catalog/milli/messages", false, "no answer: Milli may still be thinking"),
            (failure(Some(400), None), "/launcher/wardrobe", false, "any other refusal is an answer"),
        ];
        for (f, path, want, why) in cases {
            assert_eq!(super::milli_missed(&f, path), want, "{:?} {path}: {why}", f.status);
        }
    }

    type Seen = std::sync::Arc<std::sync::Mutex<Vec<(String, Option<String>)>>>;

    /// A local API: every request is recorded as (path, captcha header); `/v3/...` answers with `v3`,
    /// anything else with 200 `{"from":"v2"}`.
    async fn serve_routes(v3: (u16, &'static str)) -> (String, Seen) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let root = format!("http://{}", listener.local_addr().unwrap());
        let seen: Seen = Default::default();
        let log = seen.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                let log = log.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 8192];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let head = String::from_utf8_lossy(&buf[..n]).into_owned();
                    let path = head.split_whitespace().nth(1).unwrap_or_default().to_string();
                    let ticket = head
                        .lines()
                        .find_map(|l| l.split_once(':').filter(|(k, _)| k.eq_ignore_ascii_case("x-captcha-token")).map(|(_, v)| v.trim().to_string()));
                    let (status, body) = if path.starts_with("/v3/") { v3 } else { (200, r#"{"from":"v2"}"#) };
                    log.lock().unwrap().push((path, ticket));
                    let reply = format!(
                        "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = sock.write_all(reply.as_bytes()).await;
                    let _ = sock.shutdown().await;
                });
            }
        });
        (root, seen)
    }

    #[tokio::test]
    async fn the_flag_picks_v3_with_its_ticket_and_a_refusal_falls_back_to_v2() {
        const REFUSED: &str = r#"{"statusCode":403,"code":"CAPTCHA_REQUIRED","reason":"missing","message":"x"}"#;
        const BROKEN: &str = r#"{"statusCode":503,"message":"x"}"#;
        const NO_MILLI: &str = r#"{"statusCode":400,"message":["property local should not exist"],"error":"Bad Request"}"#;
        // (v3 answer, flag on, method, path, answer from, requests seen, why this case is pinned)
        type Case = ((u16, &'static str), bool, &'static str, &'static str, &'static str, &'static [(&'static str, Option<&'static str>)], &'static str);
        let cases: [Case; 6] = [
            ((200, r#"{"from":"v3"}"#), false, "GET", "/friends", "v2", &[("/v2/friends", None)], "flag off: only /v2, no ticket leaves the launcher"),
            ((200, r#"{"from":"v3"}"#), true, "GET", "/friends", "v3", &[("/v3/friends", Some("tk.1"))], "flag on: /v3 with the ticket in its header"),
            ((403, REFUSED), true, "GET", "/friends", "v2", &[("/v3/friends", Some("tk.1")), ("/v2/friends", None)], "/v3 wants a captcha: the same call goes to /v2"),
            ((403, REFUSED), true, "POST", "/launcher/heartbeat", "v2", &[("/v3/launcher/heartbeat", Some("tk.1")), ("/v2/launcher/heartbeat", None)], "the gate refused before the service, so a write goes to /v2 as well"),
            ((503, BROKEN), true, "GET", "/friends", "v2", &[("/v3/friends", Some("tk.1")), ("/v2/friends", None)], "/v3 is down: a read goes to /v2"),
            ((400, NO_MILLI), true, "POST", "/catalog/milli/messages", "v2", &[("/v3/catalog/milli/messages", Some("tk.1")), ("/v2/catalog/milli/messages", None)], "/v3 asked a service without Milli: the question goes to /v2"),
        ];
        for (v3, routed, method, path, from, want, why) in cases {
            let (root, seen) = serve_routes(v3).await;
            let v2_base = format!("{root}/v2");
            let v3_base = format!("{root}/v3");
            let call = super::Call::new(path, method, None);
            let target = routed.then_some((v3_base.as_str(), "tk.1"));
            let got = super::exchange_routed(&v2_base, target, &call, None).await.expect(why);
            assert_eq!(got["from"], from, "{why}");
            let seen: Vec<(String, Option<String>)> = seen.lock().unwrap().clone();
            let want: Vec<(String, Option<String>)> = want.iter().map(|(p, t)| (p.to_string(), t.map(str::to_string))).collect();
            assert_eq!(seen, want, "{why}");
        }
    }

    #[tokio::test]
    async fn a_write_that_v3_broke_is_not_sent_twice() {
        let (root, seen) = serve_routes((500, r#"{"statusCode":500,"message":"x"}"#)).await;
        let call = super::Call::new("/launcher/heartbeat", "POST", None);
        let v3_base = format!("{root}/v3");
        let got = super::exchange_routed(&format!("{root}/v2"), Some((v3_base.as_str(), "tk.1")), &call, None).await;
        assert_eq!(got.expect_err("the write failed on /v3").status, Some(500), "the player gets the answer /v2 would have given to a broken write");
        assert_eq!(seen.lock().unwrap().len(), 1, "a write that may have happened is never repeated on /v2");
    }

    #[test]
    fn a_refusal_is_measured_in_characters_not_bytes() {
        let cases = [
            ("я".repeat(285), true, "a Russian refusal of 285 characters takes 570 bytes and still reaches the player"),
            ("я".repeat(400), true, "the limit itself is kept"),
            ("я".repeat(401), false, "a wall of text is dropped"),
            ("a".repeat(401), false, "the limit is the same for Latin text"),
        ];
        for (text, kept, why) in cases {
            let body = serde_json::json!({ "statusCode": 400, "message": text }).to_string();
            assert_eq!(super::api_error_message(&body).is_some(), kept, "{why}");
        }
    }

    #[test]
    fn a_shortfall_reaches_the_webview_with_its_top_up() {
        let body = r#"{"status":"insufficient_funds","code":"INSUFFICIENT_FUNDS","displayCurrency":"USD","missingMinor":250,"missingKopecks":22500,"topupCurrencyOptions":[{"currency":"USD","amountMinor":250,"methods":["paypal"]},{"currency":"RUB","amountMinor":22500}],"message":"short"}"#;
        let detail = insufficient_funds_detail(body).unwrap_or_default();
        let got: serde_json::Value = serde_json::from_str(&detail).unwrap_or_default();
        // (field, expected, why this case is pinned)
        let cases: [(&str, serde_json::Value, &str); 4] = [
            ("displayCurrency", serde_json::json!("USD"), "the sum is shown in the currency the buyer saw"),
            ("missingMinor", serde_json::json!(250), "the shortfall in that currency names the sum to top up"),
            ("missingKopecks", serde_json::json!(22500), "the ruble figure stays beside it"),
            (
                "topupCurrencyOptions",
                serde_json::json!([{ "currency": "USD", "amountMinor": 250 }, { "currency": "RUB", "amountMinor": 22500 }]),
                "only currency and sum cross the bridge, and the first option leads",
            ),
        ];
        for (field, want, why) in cases {
            assert_eq!(got.get(field), Some(&want), "{}: {}", field, why);
        }
        assert!(insufficient_funds_detail(r#"{"message":"Not found"}"#).is_none(), "any other refusal keeps its plain message");
        assert!(insufficient_funds_detail("not json").is_none(), "a body that is not JSON is never read as a shortfall");
    }

    #[test]
    fn the_etag_cache_stays_within_its_budget() {
        let mut cache: BTreeMap<String, Tagged> = BTreeMap::new();
        let quarter = "x".repeat(ETAG_CACHE_BUDGET / 4);
        for i in 0..8 {
            remember_in(&mut cache, format!("budget-{i}"), format!("\"{i}\""), quarter.clone());
        }
        let held: usize = cache.values().map(|t| t.body.len()).sum();
        assert!(held <= ETAG_CACHE_BUDGET, "the cache holds {held} bytes over its {ETAG_CACHE_BUDGET} budget");
        assert!(
            cache.contains_key("budget-7"),
            "the newest answer must survive eviction, or the next poll downloads it again"
        );
        remember_in(&mut cache, "budget-huge".into(), "\"huge\"".into(), "x".repeat(ETAG_CACHE_BUDGET / 4 + 1));
        assert!(
            !cache.contains_key("budget-huge"),
            "an answer larger than a quarter of the budget would evict everything else and is not kept"
        );
    }

    #[test]
    fn login_poll_passes_only_a_well_formed_channel() {
        let hash = "0123456789abcdef0123456789abcdef";
        let good = format!("login:{hash}");
        // (status, channel from the server, channel the webview gets, why this case is pinned)
        let cases: Vec<(&str, serde_json::Value, Option<&str>, &str)> = vec![
            ("pending", serde_json::json!(good), Some(good.as_str()), "a pending answer names the channel to wait on"),
            ("pending", serde_json::Value::Null, None, "an older server sends no channel and the launcher keeps polling"),
            ("denied", serde_json::json!(good), None, "a finished login has nothing left to wait for"),
            ("pending", serde_json::json!(format!("personal:#{hash}")), None, "only login channels may be joined anonymously"),
            ("pending", serde_json::json!(format!("login:{}", hash.to_uppercase())), None, "the hash is lower-case hex"),
            ("pending", serde_json::json!("login:abc"), None, "a short hash is not ours"),
            ("pending", serde_json::json!(42), None, "a number is not a channel"),
        ];
        for (status, channel, want, why) in cases {
            let answer = login_poll_answer(status, Some(&channel));
            assert_eq!(answer["status"], status, "the status must pass through unchanged");
            assert_eq!(answer["channel"].as_str(), want, "channel {channel} with status {status}: {why}");
        }
    }

    #[test]
    fn refresh_failure_verdicts() {
        // (server answer, verdict, why this case is pinned)
        let cases: &[(&str, RefreshVerdict, &str)] = &[
            (
                "http 401",
                RefreshVerdict::SessionOver,
                "the token itself is dead — keeping it retries forever (6087 rejected refreshes from one client in 12h)",
            ),
            (
                "http 403",
                RefreshVerdict::TryLater,
                "the edge shield answers 403 to a suspicious IP; signing the user out over it loses a live session",
            ),
            ("http 429", RefreshVerdict::TryLater, "rate limits pass"),
            ("http 502", RefreshVerdict::TryLater, "a deploy restart is not a logout"),
            ("нет сети", RefreshVerdict::TryLater, "network errors say nothing about the session"),
        ];
        for (answer, expected, why) in cases {
            assert_eq!(
                &verdict_for(answer),
                expected,
                "refresh answer {answer:?} judged wrong. Reason this case is pinned: {why}",
            );
        }
    }

    #[test]
    fn missing_refresh_token_verdicts() {
        // (access token stored, outcome, why this case is pinned)
        let cases: &[(bool, Refreshed, &str)] = &[
            (true, Refreshed::Dead, "an access token whose refresh token is gone cannot be renewed: the session is over"),
            (
                false,
                Refreshed::SignedOut,
                "an offline-only player has no session to expire; reporting it as expired logged them out on every start",
            ),
        ];
        for (has_access, expected, why) in cases {
            assert_eq!(&without_refresh_token(*has_access), expected, "access token stored: {has_access}. {why}");
        }
    }

    #[test]
    fn play_lifts_the_pause_but_keeps_the_failure_count() {
        let paused = RefreshPause { until: Some(std::time::Instant::now() + std::time::Duration::from_secs(600)), failures: 4 };
        let lifted = without_pause(&paused);
        assert!(lifted.until.is_none(), "a game started inside the pause got no mod token until the launcher restarted");
        assert_eq!(lifted.failures, 4, "a renewal that fails again must pause longer, not start over from 30 s");
    }

    #[test]
    fn cooldown_gates_retries() {
        set_refresh_cooldown(true);
        assert!(
            refresh_on_cooldown(),
            "after a failure that is not the session's fault the next poll must wait,              otherwise background polls retry the refresh every few seconds",
        );
        set_refresh_cooldown(false);
        assert!(!refresh_on_cooldown(), "a successful refresh must clear the block");
    }

    #[test]
    fn api_path_verdicts() {
        // (input, should be accepted, why this case exists)
        let cases: &[(&str, bool, &str)] = &[
            ("/auth/launcher/poll", true, "the device-flow endpoint must keep working"),
            ("/core/user/me", true, "ordinary nested endpoints must keep working"),
            ("/launcher/game-session", true, "the launch session endpoint must keep working"),
            ("/core/list?page=1&limit=20", true, "query strings must survive intact"),
            ("/core/search?q=a%20b", true, "percent-encoded query values must be preserved"),
            ("/", true, "the API root itself is inside /v2 and harmless"),
            ("/../auth/token", false, "dot segments normalise the path out of the /v2 prefix"),
            ("/v2/../auth/token", false, "the same escape spelled with a leading /v2"),
            ("/core/../../auth/token", false, "dot segments deeper in the path escape just as well"),
            ("/%2e%2e/auth/token", false, "percent-encoded dots are decoded before normalisation"),
            ("/%2E%2E/auth/token", false, "percent-encoding is case-insensitive"),
            ("/.%2e/auth/token", false, "mixed plain and encoded dots form the same segment"),
            ("/..\\auth/token", false, "backslashes count as separators for special schemes"),
            ("/./core/user", false, "single-dot segments are normalised away by the server too"),
            ("//evil.example/auth", false, "a protocol-relative path would switch the host"),
            ("https://evil.example/auth", false, "an absolute URL must never replace the API root"),
            ("auth/launcher/poll", false, "paths must be rooted so the prefix check is meaningful"),
            ("", false, "empty input is not a path"),
            ("/auth\r\nX-Evil: 1", false, "CR/LF enable request splitting"),
            ("/auth\0", false, "NUL truncates the URL in C-string based APIs"),
        ];

        for (input, expected_ok, why) in cases {
            let verdict = api_url(input);
            assert_eq!(
                verdict.is_ok(),
                *expected_ok,
                "api_url({input:?}) returned {verdict:?}, expected {}. \
                 Reason this case is pinned: {why}",
                if *expected_ok { "Ok" } else { "Err" },
            );
        }
    }

    #[test]
    fn webview_path_verdicts() {
        let cases: &[(&str, bool)] = &[
            ("/auth/launcher/init", true),
            ("/users/me", true),
            ("/friends/chat/upload", true),
            ("/core/list?page=1&next=/auth/x", true),
            ("/auth/refresh", false),
            ("/auth/launcher/poll", false),
            ("/AUTH/launcher/poll", false),
            ("/auth", false),
            ("/launcher/game-session", false),
            ("/launcher/game-session/", false),
            ("/launcher/mod-session", false),
            ("/catalog/packs/arcania/launch-token", false),
            ("/core/a%2f..%2fauth/refresh", false),
            ("/core/a%5Cb", false),
        ];
        for (input, ok) in cases {
            assert_eq!(webview_path_allowed(input), *ok, "{input}");
        }
    }

    #[test]
    fn accepted_path_is_appended_to_the_api_root() {
        let url = api_url("/core/list?page=1&limit=20").expect("a normal endpoint must be accepted");
        assert_eq!(
            url.as_str(),
            format!("{}/core/list?page=1&limit=20", MILLIDA_API),
            "the resolved URL must match what plain concatenation produced before, \
             otherwise existing callers would start hitting different endpoints",
        );
    }

    #[derive(Clone, Copy, Debug)]
    enum Reply {
        Lost,
        Status(u16),
        Revoked,
        Rotated,
        /// A client without a cookie jar (or behind a proxy that eats Set-Cookie) gets the new token in the body.
        RotatedInBody,
    }

    async fn refresh_server(script: Vec<Reply>) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let base = format!("http://{}", listener.local_addr().expect("addr"));
        let seen = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counter = seen.clone();
        tokio::spawn(async move {
            for reply in script {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                let mut buf = Vec::new();
                let mut chunk = [0u8; 4096];
                while !String::from_utf8_lossy(&buf).contains("spent-token") {
                    match sock.read(&mut chunk).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&chunk[..n]),
                    }
                }
                counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let answer = match reply {
                    Reply::Lost => {
                        tokio::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_secs(30)).await;
                            drop(sock);
                        });
                        continue;
                    }
                    Reply::Status(code) => {
                        format!("HTTP/1.1 {code} Nope\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}")
                    }
                    Reply::Revoked => {
                        let body = r#"{"statusCode":401,"code":"E311bf7c1c1"}"#;
                        format!("HTTP/1.1 401 Unauthorized\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
                    }
                    Reply::RotatedInBody => {
                        let body = r#"{"accessToken":"fresh-access","refreshToken":"fresh-refresh"}"#;
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                    }
                    Reply::Rotated => {
                        let body = r#"{"accessToken":"fresh-access"}"#;
                        format!(
                            "HTTP/1.1 200 OK\r\nSet-Cookie: rt2=fresh-refresh; Path=/\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                    }
                };
                let _ = sock.write_all(answer.as_bytes()).await;
            }
        });
        (base, seen)
    }

    fn direct_client() -> reqwest::Client {
        reqwest::Client::builder().no_proxy().build().expect("client")
    }

    #[tokio::test]
    async fn a_lost_rotation_is_asked_again_inside_the_server_grace() {
        // Long enough for a busy machine to answer in: a slow answer would be asked for twice.
        let attempt = std::time::Duration::from_secs(2);
        let ok = Ok(("fresh-access".to_string(), "fresh-refresh".to_string()));
        // (server replies per connection, expected result, requests sent, why this case is pinned)
        type Case<'a> = (Vec<Reply>, Result<(String, String), String>, usize, &'a str);
        let cases: Vec<Case> = vec![
            (
                vec![Reply::Lost, Reply::Rotated],
                ok.clone(),
                2,
                "the server rotated the pair but the reply never came back: only a resend inside the \
                 60 s grace gets the new pair, a later one is judged reuse and signs the player out \
                 (prod 20.10.2026: 519 of 1503 desktop revocations in three days landed at 90-100 s)",
            ),
            (vec![Reply::Rotated], ok.clone(), 1, "an answered refresh is sent exactly once"),
            (
                vec![Reply::RotatedInBody],
                ok.clone(),
                1,
                "a rotated token that arrives only in the body must be kept: holding the spent one ends the session at the next refresh",
            ),
            (
                vec![Reply::Status(401), Reply::Rotated],
                Err("unconfirmed refresh refusal".to_string()),
                1,
                "an intermediary's 401 cannot erase a live session",
            ),
            (
                vec![Reply::Revoked, Reply::Rotated],
                Err("http 401".to_string()),
                1,
                "the server's own verdict on the token is final: sending it again is a reuse",
            ),
            (
                vec![Reply::Status(503), Reply::Rotated],
                Err("http 503".to_string()),
                1,
                "an answered failure did not rotate anything, the cooldown handles the retry",
            ),
        ];
        for (script, expected, requests, why) in cases {
            let (base, seen) = refresh_server(script.clone()).await;
            let started = std::time::Instant::now();
            let got = super::refresh_at(&base, "spent-token", [direct_client(), direct_client()], attempt).await;
            assert_eq!(got, expected, "server script {script:?}. Reason this case is pinned: {why}");
            assert_eq!(
                seen.load(std::sync::atomic::Ordering::SeqCst),
                requests,
                "server script {script:?}: wrong number of refresh requests. Reason this case is pinned: {why}",
            );
            assert!(
                started.elapsed() < attempt * 3,
                "server script {script:?}: the refresh took {:?}, a resend this late falls outside the grace window",
                started.elapsed(),
            );
        }
        assert!(
            super::REFRESH_ATTEMPT * 2 < std::time::Duration::from_secs(60),
            "two refresh attempts must fit inside the server's 60 s rotation grace, otherwise the resend revokes the session",
        );
    }

    #[test]
    fn a_failure_always_names_its_status() {
        let wait = Some(30);
        // (status, body, server wait, text the webview reads, why this case is pinned)
        let cases: [(u16, &str, Option<u64>, &str, &str); 7] = [
            (503, r#"{"statusCode":503,"message":"Storage is down"}"#, None, "http 503: Storage is down", "a server message used to replace the status, and the page's polls could not tell an outage from a refusal"),
            (503, "", wait, "http 503; Retry-After: 30", "the server's wait rides after the status for the page's back-off"),
            (429, r#"{"message":"ThrottlerException: Too Many Requests"}"#, wait, "http 429: ThrottlerException: Too Many Requests; Retry-After: 30", "status, message and wait together"),
            (403, "<html>blocked</html>", None, "http 403", "a shield's page is no message of ours"),
            (404, r#"{"message":["a","b"]}"#, None, "http 404: a, b", "validator lists are joined"),
            (401, r#"{"message":"Unauthorized"}"#, None, "http 401", "a 401 stays bare: callers renew the session on exactly this text"),
            (403, r#"{"code":"OFF_PLATFORM_BLOCKED","message":"held"}"#, None, "off-platform: held", "the marketplace guard keeps its own marker"),
        ];
        for (status, body, server_wait, want, why) in cases {
            assert_eq!(super::failure_text(status, body, server_wait), want, "{why}");
        }
        assert!(
            super::failure_text(402, r#"{"code":"INSUFFICIENT_FUNDS","missingKopecks":100}"#, None).starts_with(super::INSUFFICIENT_FUNDS_PREFIX),
            "a shortfall keeps its own marker, which the webview reads before the status",
        );
        let refusal = super::ApiFailure::answered(403, r#"{"code":"NO_ACCESS","access":"expired","message":"Expired"}"#, None);
        assert_eq!(
            (refusal.status, refusal.code.as_deref(), refusal.message.as_deref()),
            (Some(403), Some("NO_ACCESS"), Some("Expired")),
            "the access code travels apart from the text, so a refusal is told from a shield's 403 without reading words",
        );
    }

    #[test]
    fn a_call_refused_with_401_reports_why_the_session_was_not_renewed() {
        // (renewal outcome, text of the failure, why this case is pinned)
        let cases: [(Refreshed, Option<&str>, &str); 3] = [
            (Refreshed::Dead, Some(UNAUTHORIZED), "a dead session sends the player to sign in"),
            (Refreshed::Unavailable, Some(super::REFRESH_UNAVAILABLE), "an unreachable renewal is an outage: a bare 401 kept the page's polls from pausing"),
            (Refreshed::SignedOut, None, "nobody signed in keeps the server's own 401"),
        ];
        for (outcome, want, why) in cases {
            assert_eq!(super::unrenewed(&outcome).map(String::from).as_deref(), want, "{why}");
        }
        assert!(super::REFRESH_UNAVAILABLE.starts_with("http 503: "), "the page's polls pause on a 5xx status");
    }

    #[test]
    fn the_refresh_pause_grows_to_ten_minutes_with_a_spread() {
        let secs = |failures: u32, jitter: f64| super::refresh_pause(failures, jitter).as_secs_f64();
        // (failures in a row, middle of the spread in seconds, why this case is pinned)
        let cases: [(u32, f64, &str); 7] = [
            (1, 30.0, "the first pause stays inside the server's 60 s rotation grace"),
            (2, 60.0, "a second failure doubles it"),
            (3, 120.0, "and so on"),
            (5, 480.0, "a long outage is asked rarely"),
            (6, 600.0, "ten minutes is the ceiling"),
            (40, 600.0, "a launcher open for days never waits longer"),
            (0, 30.0, "a counter that was never raised cannot shorten the first pause"),
        ];
        for (failures, middle, why) in cases {
            assert!((secs(failures, 0.5) - middle).abs() < 0.01, "{failures} failures: {why}");
            assert!((secs(failures, 0.0) - middle * 0.8).abs() < 0.01, "{failures} failures: the spread reaches 20% below");
            assert!((secs(failures, 0.999_999) - middle * 1.2).abs() < 0.01, "{failures} failures: and 20% above");
        }
        assert_eq!(super::refresh_pause(1, 7.0), super::refresh_pause(1, 1.0), "a jitter out of range is clamped, not trusted");
    }

    #[test]
    fn a_held_poll_is_neither_doubled_nor_cut_by_the_budget() {
        // (method, path, hedged, budget in seconds, why this case is pinned)
        let cases: [(&str, &str, bool, u64, &str); 9] = [
            ("GET", "/friends/poll?wait=1&since=5", false, 60, "the server holds it 20 s: a hedge kept a second poll hanging per player"),
            ("GET", "/friends/call/poll?after=3", false, 60, "call signals are held up to 45 s without any wait parameter"),
            ("GET", "/friends/call/poll?after=3&wait=0", false, 60, "an explicit wait is a held poll too"),
            ("GET", "/friends/poll?since=5", true, 20, "a plain read is still hedged against a hung socket and cut at the budget"),
            ("GET", "/cosmetics/catalog?awaited=1", true, 20, "only a parameter named wait marks a held poll"),
            ("POST", "/cosmetics/equipped", true, 20, "a read by POST keeps its hedge and the read budget"),
            ("POST", "/launcher/game-session", true, 20, "the spare session is a read in effect: a hung socket must not outlast the launch"),
            ("POST", "/rubies/chests/abc/reroll", false, 60, "a write is never doubled, and cutting it would leave the player unsure it happened"),
            ("POST", "/catalog/milli/messages", false, 60, "the assistant's reply takes the server up to 25 s: the read budget would cut every long answer"),
        ];
        for (method, path, hedged, budget, why) in cases {
            assert_eq!(super::hedgeable(method, path), hedged, "{method} {path}: {why}");
            assert_eq!(super::budget_for(method, path).as_secs(), budget, "{method} {path}: {why}");
        }
        assert!(
            super::API_BUDGET < std::time::Duration::from_secs(30),
            "a hung server must cost a caller less than the old 60 s read plus a repeat",
        );
    }

}
