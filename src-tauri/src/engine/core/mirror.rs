// Fallback when access is blocked. If direct access to Modrinth, CurseForge, Mojang, Java or the loaders does not work, the same request goes through api.millida.net.
// Then our server sees the IP and the address of the requested file. The content is still checked by checksums. Tokens and account requests do not go through the mirror, see the host list below.
use super::http::{client, urlencode};
use crate::engine::MILLIDA_API;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Modrinth и CurseForge заблокированы в России: без VPN прямой запрос упирается
/// в таймаут на каждой попытке. Наш API отдаёт то же самое своим адресом, а
/// прямой путь остаётся первым там, где он работает — так трафик каталога и
/// модов не идёт через нас без нужды.
const MODRINTH_API: &str = "https://api.modrinth.com/";

const MODRINTH_FILE_HOST: &str = "cdn.modrinth.com";

const FORGE_FILE_HOSTS: [&str; 3] = ["edge.forgecdn.net", "mediafilez.forgecdn.net", "media.forgecdn.net"];

/// Площадки загрузчиков: у части провайдеров соединение до них рвётся сразу
/// после установки («Удалённый хост принудительно разорвал подключение»), и без
/// запасного пути установка Fabric или Forge не начинается вовсе.
const LOADER_HOSTS: [&str; 9] = [
    "meta.fabricmc.net",
    "maven.fabricmc.net",
    "meta.quiltmc.org",
    "maven.quiltmc.org",
    "meta.legacyfabric.net",
    "maven.legacyfabric.net",
    "files.minecraftforge.net",
    "maven.minecraftforge.net",
    "maven.neoforged.net",
];

/// Java runtime directories and Azul's CDN. From some networks neither vendor
/// answers, and without another route a fresh install cannot get Java at all.
const JAVA_HOSTS: [&str; 3] = ["api.adoptium.net", "api.azul.com", "cdn.azul.com"];

/// Adoptium keeps its archives in GitHub releases. Only this owner is mirrored:
/// the rest of GitHub is not ours to relay.
const JAVA_GITHUB_OWNER: &str = "/adoptium/";

/// Mojang's version manifest, version descriptors, client jars, libraries and
/// asset objects. From part of Russian networks these hosts time out or do not
/// resolve at all, and without them no version can be installed.
const MOJANG_HOSTS: [&str; 6] = [
    "launchermeta.mojang.com",
    "piston-meta.mojang.com",
    "piston-data.mojang.com",
    "launcher.mojang.com",
    "libraries.minecraft.net",
    "resources.download.minecraft.net",
];

/// Asset objects come from their own CDN, not from piston-meta: a probe of the version
/// manifest said nothing about it, and a reset on libraries demoted the assets with it.
/// Behind our mirror (a per-address limit of ~200 requests a minute) the ~4000 objects of
/// a fresh version took ~20 minutes (complaints of 23-26.11.2026), so this host is judged alone.
const ASSET_HOST: &str = "resources.download.minecraft.net";

const PROBE_TIMEOUT: Duration = Duration::from_secs(6);

/// A probe that failed is asked again after this long. Cached for the whole run, one probe
/// made while the network was still waking up (DNS, DoH, a VPN coming up) sent every file
/// of the session through the mirror and its rate limit.
const PROBE_RECHECK: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, PartialEq)]
enum Source {
    Modrinth,
    Forge,
    Loader,
    Java,
    Mojang,
    Assets,
}

/// How long a call waits for another call's probe of the same source before it decides without
/// it: the probe itself is over in `PROBE_TIMEOUT`, a longer wait means its turn is stuck.
const PROBE_TURN_WAIT: Duration = Duration::from_secs(8);

/// The answer of one availability probe. A working road is remembered for the run (a later
/// block demotes it, see `abandon_direct`); a failed one only for `PROBE_RECHECK`.
///
/// Every download of the source asks here first. The answer used to sit behind an async mutex
/// held across the probe: a known answer still queued every caller on it, and a turn that never
/// came back held each Mojang file, the asset index and the client of a launch with no request
/// sent and no error, for as long as the launch lived (1.12.2 Forge, QA 13.12.2026). A known
/// answer is now read without waiting, and the turn to probe is waited for a bounded time.
struct Probe {
    url: &'static str,
    last: std::sync::Mutex<Option<(bool, std::time::Instant)>>,
    turn: tokio::sync::Mutex<()>,
}

impl Probe {
    const fn new(url: &'static str) -> Self {
        Probe { url, last: std::sync::Mutex::new(None), turn: tokio::sync::Mutex::const_new(()) }
    }

    fn last(&self) -> Option<(bool, std::time::Instant)> {
        *self.last.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The remembered answer while it holds.
    fn known(&self) -> Option<bool> {
        self.last().filter(|(ok, at)| !needs_recheck(*ok, at.elapsed())).map(|(ok, _)| ok)
    }

    async fn works(&self) -> bool {
        self.works_within(PROBE_TURN_WAIT).await
    }

    async fn works_within(&self, turn_wait: Duration) -> bool {
        if let Some(ok) = self.known() {
            return ok;
        }
        // One probe at a time: calls that arrive meanwhile wait for its answer instead of probing too.
        let Ok(_turn) = tokio::time::timeout(turn_wait, self.turn.lock()).await else {
            // Both routes stay in the list either way; only their order is guessed.
            let guess = self.last().map(|(ok, _)| ok).unwrap_or(true);
            eprintln!("[mirror] probe {} gave no answer in {:?}, going {} first", self.url, turn_wait, if guess { "direct" } else { "via the mirror" });
            return guess;
        };
        if let Some(ok) = self.known() {
            return ok;
        }
        let ok = direct_works(self.url).await;
        *self.last.lock().unwrap_or_else(|e| e.into_inner()) = Some((ok, std::time::Instant::now()));
        ok
    }

    /// The probe of this source is under way right now (for the stall report of a launch).
    fn busy(&self) -> bool {
        self.turn.try_lock().is_err()
    }
}

/// Sources whose probe is running at this moment, by name: one that stays here while a launch
/// stands still is where its downloads wait.
pub(crate) fn busy_probes() -> Vec<&'static str> {
    [
        ("modrinth", &MODRINTH_DIRECT),
        ("forge", &FORGE_DIRECT),
        ("loader", &LOADER_DIRECT),
        ("java", &JAVA_DIRECT),
        ("mojang", &MOJANG_DIRECT),
        ("assets", &ASSETS_DIRECT),
    ]
    .into_iter()
    .filter(|(_, p)| p.busy())
    .map(|(name, _)| name)
    .collect()
}

fn needs_recheck(ok: bool, age: Duration) -> bool {
    !ok && age >= PROBE_RECHECK
}

static MODRINTH_DIRECT: Probe = Probe::new("https://api.modrinth.com/v2/tag/loader");
static FORGE_DIRECT: Probe = Probe::new("https://edge.forgecdn.net/");
static LOADER_DIRECT: Probe = Probe::new("https://meta.fabricmc.net/v2/versions/loader");
static JAVA_DIRECT: Probe = Probe::new("https://api.adoptium.net/v3/info/available_releases");
static MOJANG_DIRECT: Probe = Probe::new("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json");
/// Any answer counts (the root is a 403 or 404): only a timeout or a dropped connection means blocked.
static ASSETS_DIRECT: Probe = Probe::new("https://resources.download.minecraft.net/");

/// The startup probe is a HEAD to one host; a filter that lets it through can
/// still stall file bodies on the CDN. One stalled direct transfer moves the
/// whole source behind our mirror for the session, so a pack of hundreds of
/// files pays the timeout once instead of once per file.
static MODRINTH_DEMOTED: AtomicBool = AtomicBool::new(false);
static FORGE_DEMOTED: AtomicBool = AtomicBool::new(false);
static LOADER_DEMOTED: AtomicBool = AtomicBool::new(false);
static JAVA_DEMOTED: AtomicBool = AtomicBool::new(false);
static MOJANG_DEMOTED: AtomicBool = AtomicBool::new(false);
static ASSETS_DEMOTED: AtomicBool = AtomicBool::new(false);

fn demoted(source: Source) -> &'static AtomicBool {
    match source {
        Source::Modrinth => &MODRINTH_DEMOTED,
        Source::Forge => &FORGE_DEMOTED,
        Source::Loader => &LOADER_DEMOTED,
        Source::Java => &JAVA_DEMOTED,
        Source::Mojang => &MOJANG_DEMOTED,
        Source::Assets => &ASSETS_DEMOTED,
    }
}

/// True when `route` is a direct address that has a mirror and the failure
/// looks like a network block rather than an answer from the server; the
/// source is then demoted and the caller should move to the next route
/// instead of spending its remaining attempts on the same wall.
pub(crate) fn abandon_direct(route: &str, err: &str) -> bool {
    if !err.contains(NO_LINK) {
        return false;
    }
    let Some(source) = source_of(route) else { return false };
    if proxy_url(route).is_none() {
        return false;
    }
    demoted(source).store(true, Ordering::Relaxed);
    true
}

/// Marker `net_err` puts on transport failures (no connection, timeout, reset).
pub(crate) const NO_LINK: &str = "нет связи";

fn host_of(url: &str) -> Option<String> {
    url::Url::parse(url).ok()?.host_str().map(|h| h.to_ascii_lowercase())
}

/// Horizon's archives: GitHub releases of this one repository. The API relays
/// exactly this path (millida-services edge-api `SCOPED_HOSTS`), nothing else on GitHub.
const HORIZON_RELEASES: &str = "/horizon-rust/horizon/releases/download/";

/// The path is taken from the parsed address, so `/adoptium/../other/` does
/// not pass for Adoptium's.
fn github_path(url: &str, prefix: &str) -> bool {
    url::Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host_str().is_some_and(|h| h.eq_ignore_ascii_case("github.com"))
            && u.path().starts_with(prefix)
    })
}

fn adoptium_release(url: &str) -> bool {
    github_path(url, JAVA_GITHUB_OWNER)
}

/// GitHub is cut on the same networks as Adoptium's API, so Horizon's archive
/// takes the Java road: same probe, same mirror.
fn java_source(url: &str, host: &str) -> bool {
    JAVA_HOSTS.contains(&host) || adoptium_release(url) || github_path(url, HORIZON_RELEASES)
}

fn source_of(url: &str) -> Option<Source> {
    if url.starts_with(MODRINTH_API) {
        return Some(Source::Modrinth);
    }
    let host = host_of(url)?;
    if host == MODRINTH_FILE_HOST {
        return Some(Source::Modrinth);
    }
    if FORGE_FILE_HOSTS.contains(&host.as_str()) {
        return Some(Source::Forge);
    }
    if LOADER_HOSTS.contains(&host.as_str()) {
        return Some(Source::Loader);
    }
    if java_source(url, &host) {
        return Some(Source::Java);
    }
    if host == ASSET_HOST {
        return Some(Source::Assets);
    }
    if MOJANG_HOSTS.contains(&host.as_str()) {
        return Some(Source::Mojang);
    }
    None
}

/// Тот же ресурс, но через наш API. `None` — адрес, который зеркалить нечем.
pub(crate) fn proxy_url(url: &str) -> Option<String> {
    if let Some(path) = url.strip_prefix(MODRINTH_API) {
        return Some(format!("{}/launcher/mr/{}", MILLIDA_API, path));
    }
    let host = host_of(url)?;
    if host == MODRINTH_FILE_HOST
        || FORGE_FILE_HOSTS.contains(&host.as_str())
        || LOADER_HOSTS.contains(&host.as_str())
        || java_source(url, &host)
        || MOJANG_HOSTS.contains(&host.as_str())
    {
        return Some(format!("{}/launcher/dl?url={}", MILLIDA_API, urlencode(url)));
    }
    None
}

/// Живой ли источник напрямую. Ответ любой — даже 404 значит, что до хоста
/// дошли: блокировка выглядит как таймаут или обрыв соединения, а не как статус.
// Availability check: one HEAD request to the host itself, no user data.
async fn direct_works(probe: &str) -> bool {
    client().head(probe).timeout(PROBE_TIMEOUT).send().await.is_ok()
}

async fn direct_available(source: Source) -> bool {
    let probe = match source {
        Source::Modrinth => &MODRINTH_DIRECT,
        Source::Forge => &FORGE_DIRECT,
        Source::Loader => &LOADER_DIRECT,
        Source::Java => &JAVA_DIRECT,
        Source::Mojang => &MOJANG_DIRECT,
        Source::Assets => &ASSETS_DIRECT,
    };
    probe.works().await
}

/// Адреса одного и того же ресурса в порядке попыток. Проверка доступности
/// делается один раз за запуск на источник, а запасной путь остаётся всегда:
/// прямой путь может отвалиться позже, а наш API — быть недоступен сам.
// Order of addresses for one resource: direct first, then our mirror (or the other way round if direct does not answer).
pub(crate) async fn routes(url: &str) -> Vec<String> {
    let Some(source) = source_of(url) else {
        return vec![url.to_string()];
    };
    let Some(proxied) = proxy_url(url) else {
        return vec![url.to_string()];
    };
    if !demoted(source).load(Ordering::Relaxed) && direct_available(source).await {
        vec![url.to_string(), proxied]
    } else {
        vec![proxied, url.to_string()]
    }
}

/// Прямой путь → наше зеркало → снова прямой. Для мелких, но обязательных
/// запросов (контрольная сумма инсталлятора, список версий загрузчика): проверка
/// доступности делается раз за запуск и к моменту установки может устареть, а
/// зеркало само бывает недоступно — последняя попытка возвращается к первому
/// пути, который к тому времени мог ожить.
pub(crate) async fn routes_round_trip(url: &str) -> Vec<String> {
    with_return(routes(url).await)
}

fn with_return(mut routes: Vec<String>) -> Vec<String> {
    if routes.len() > 1 {
        let first = routes[0].clone();
        routes.push(first);
    }
    routes
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Таблица «адрес → чем его заменяем». Каждая строка закрывает путь, которым
    /// лаунчер реально ходит: каталог, карточка мода, файл мода, файл с CDN
    /// CurseForge — и адрес, который зеркалить нельзя.
    #[test]
    fn mirrors_only_blocked_sources() {
        let cases: [(&str, Option<&str>, &str); 17] = [
            (
                "https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fapi.adoptium.net%2Fv3%2Fassets%2Flatest%2F21%2Fhotspot%3Farchitecture%3Dx64"),
                "справочник Java — без него Java не ставится",
            ),
            (
                "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21/jre.zip",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fgithub.com%2Fadoptium%2Ftemurin21-binaries%2Freleases%2Fdownload%2Fjdk-21%2Fjre.zip"),
                "архив Java Adoptium в релизах GitHub",
            ),
            (
                "https://cdn.azul.com/zulu/bin/zulu21-jre-win_x64.zip",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fcdn.azul.com%2Fzulu%2Fbin%2Fzulu21-jre-win_x64.zip"),
                "архив Java Azul",
            ),
            (
                "https://api.modrinth.com/v2/search?limit=20",
                Some("https://api.millida.net/v2/launcher/mr/v2/search?limit=20"),
                "каталог модов",
            ),
            (
                "https://api.modrinth.com/v2/project/sodium/version",
                Some("https://api.millida.net/v2/launcher/mr/v2/project/sodium/version"),
                "версии проекта",
            ),
            (
                "https://cdn.modrinth.com/data/AAA/versions/1/mod.jar",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fcdn.modrinth.com%2Fdata%2FAAA%2Fversions%2F1%2Fmod.jar"),
                "файл мода с CDN Modrinth",
            ),
            (
                "https://mediafilez.forgecdn.net/files/1/2/jei.jar",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fmediafilez.forgecdn.net%2Ffiles%2F1%2F2%2Fjei.jar"),
                "файл с CDN CurseForge",
            ),
            (
                "https://meta.fabricmc.net/v2/versions/loader/1.20.1",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fmeta.fabricmc.net%2Fv2%2Fversions%2Floader%2F1.20.1"),
                "список версий Fabric — с него срывался запуск",
            ),
            (
                "https://meta.legacyfabric.net/v2/versions/loader/1.8.9",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fmeta.legacyfabric.net%2Fv2%2Fversions%2Floader%2F1.8.9"),
                "список версий Legacy Fabric",
            ),
            (
                "https://maven.legacyfabric.net/org/lwjgl/lwjgl/lwjgl_util/2.9.4/lwjgl_util-2.9.4.jar",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fmaven.legacyfabric.net%2Forg%2Flwjgl%2Flwjgl%2Flwjgl_util%2F2.9.4%2Flwjgl_util-2.9.4.jar"),
                "библиотека Legacy Fabric — на ней 1.8.9 не запускалась при обрыве связи",
            ),
            (
                "https://maven.neoforged.net/releases/net/neoforged/neoforge/21.1.0/neoforge-21.1.0-installer.jar",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fmaven.neoforged.net%2Freleases%2Fnet%2Fneoforged%2Fneoforge%2F21.1.0%2Fneoforge-21.1.0-installer.jar"),
                "установщик NeoForge",
            ),
            (
                "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Ffiles.minecraftforge.net%2Fnet%2Fminecraftforge%2Fforge%2Fpromotions_slim.json"),
                "рекомендованные версии Forge",
            ),
            ("https://api.millida.net/v2/launcher/packs", None, "свой API уже доступен"),
            (
                "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Flaunchermeta.mojang.com%2Fmc%2Fgame%2Fversion_manifest_v2.json"),
                "манифест версий — без него не ставится ни одна версия",
            ),
            (
                "https://piston-data.mojang.com/v1/objects/abc/client.jar",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fpiston-data.mojang.com%2Fv1%2Fobjects%2Fabc%2Fclient.jar"),
                "клиент игры",
            ),
            (
                "https://libraries.minecraft.net/com/mojang/brigadier/1.0.18/brigadier-1.0.18.jar",
                Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Flibraries.minecraft.net%2Fcom%2Fmojang%2Fbrigadier%2F1.0.18%2Fbrigadier-1.0.18.jar"),
                "библиотека игры",
            ),
            (
                "https://sessionserver.mojang.com/session/minecraft/profile/x",
                None,
                "сессии и скины Mojang — не файлы, через нас не идут",
            ),
        ];
        for (url, want, why) in cases {
            assert_eq!(
                proxy_url(url).as_deref(),
                want,
                "{}: подмена адреса разошлась с ожидаемой ({})",
                url,
                why
            );
        }
    }

    /// вход (адрес попытки, ошибка) -> бросать ли прямой путь. Сетевой отказ на
    /// прямом адресе источника переводит весь источник на зеркало, чтобы пак из
    /// сотен файлов не ждал таймаут на каждом; ответ сервера статусом — нет.
    #[test]
    fn only_a_network_wall_on_a_direct_route_moves_to_the_mirror() {
        let jar = "https://cdn.modrinth.com/data/AAA/versions/1/mod.jar";
        let cases: [(&str, &str, bool, &str); 5] = [
            (jar, "x: нет связи (operation timed out)", true, "прямой Modrinth не отвечает"),
            (jar, "x: обрыв загрузки (нет связи (connection reset))", true, "тело встало посреди файла"),
            (jar, "x → 404 Not Found", false, "сервер ответил — сеть ни при чём"),
            ("https://api.millida.net/v2/launcher/dl?url=x", "x: нет связи (reset)", false, "это уже зеркало"),
            ("https://garage.millida.net/a.zip", "x: нет связи (reset)", false, "у адреса нет зеркала"),
        ];
        for (route, err, want, why) in cases {
            assert_eq!(abandon_direct(route, err), want, "{}", why);
        }
        assert!(MODRINTH_DEMOTED.swap(false, Ordering::Relaxed), "отказ прямого пути обязан пометить источник");
    }

    /// Asset objects are judged apart from the rest of Mojang: a reset on libraries must not
    /// send ~4000 objects through the mirror's per-address limit.
    #[test]
    fn a_wall_on_libraries_does_not_move_the_assets_behind_the_mirror() {
        let lib = "https://libraries.minecraft.net/org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3.jar";
        let asset = "https://resources.download.minecraft.net/ab/abcdef";
        assert!(source_of(asset) == Some(Source::Assets));
        assert!(source_of(lib) == Some(Source::Mojang));
        assert!(proxy_url(asset).is_some(), "the asset host keeps its mirror");
        assert!(abandon_direct(lib, "x: нет связи (connection reset)"));
        assert!(!ASSETS_DEMOTED.load(Ordering::Relaxed), "the asset CDN is a different road");
        assert!(MOJANG_DEMOTED.swap(false, Ordering::Relaxed));
    }

    /// A failed probe is asked again; a working road is kept (a later block demotes it).
    #[test]
    fn only_a_failed_probe_is_asked_again_and_not_at_once() {
        assert!(!needs_recheck(false, Duration::from_secs(5)), "no probe storm right after a failure");
        assert!(needs_recheck(false, PROBE_RECHECK), "one bad moment must not pin the whole run to the mirror");
        assert!(!needs_recheck(true, Duration::from_secs(3600)));
    }

    /// A probe whose turn never comes back (a holder that stopped being polled) must not hold
    /// the downloads of its source: a known answer is read past it, an unknown one is guessed.
    #[tokio::test]
    async fn a_stuck_probe_turn_holds_no_download() {
        let probe = Probe::new("http://127.0.0.1:9/never-asked");
        let held = probe.turn.lock().await;
        assert!(probe.busy());
        let started = std::time::Instant::now();
        assert!(probe.works_within(Duration::from_millis(150)).await, "no answer yet: direct first, as on a fresh start");
        assert!(started.elapsed() < Duration::from_secs(2), "the wait for the turn is bounded");
        *probe.last.lock().unwrap() = Some((true, std::time::Instant::now()));
        let started = std::time::Instant::now();
        assert!(probe.works_within(Duration::from_secs(30)).await);
        assert!(started.elapsed() < Duration::from_millis(100), "a known answer is read without waiting for the turn");
        *probe.last.lock().unwrap() = Some((false, std::time::Instant::now() - PROBE_RECHECK));
        assert!(!probe.works_within(Duration::from_millis(150)).await, "a stale failure is still the best guess");
        drop(held);
        assert!(!probe.busy());
    }

    #[test]
    fn round_trip_returns_to_the_first_route() {
        let two = vec!["https://maven.minecraftforge.net/a".to_string(), "https://api.millida.net/v2/launcher/dl?url=a".to_string()];
        assert_eq!(
            with_return(two.clone()),
            vec![two[0].clone(), two[1].clone(), two[0].clone()],
            "прямой → зеркало → снова прямой"
        );
        let one = vec!["https://garage.millida.net/x.json".to_string()];
        assert_eq!(with_return(one.clone()), one, "без зеркала повторять нечего");
    }

    #[test]
    fn horizon_releases_are_mirrored_and_nothing_else_of_its_owner() {
        let ok = "https://github.com/horizon-rust/horizon/releases/download/v0.2.93/horizon-windows-x64.zip";
        assert_eq!(
            proxy_url(ok).as_deref(),
            Some("https://api.millida.net/v2/launcher/dl?url=https%3A%2F%2Fgithub.com%2Fhorizon-rust%2Fhorizon%2Freleases%2Fdownload%2Fv0.2.93%2Fhorizon-windows-x64.zip")
        );
        for bad in [
            "https://github.com/horizon-rust/other/releases/download/v1/x.zip",
            "https://github.com/horizon-rust/horizon/archive/main.zip",
            "https://github.com/horizon-rust/horizon/releases/download/../../../someone/x.zip",
            "https://github.com/horizon-rust-evil/horizon/releases/download/v1/x.zip",
        ] {
            assert_eq!(proxy_url(bad), None, "{bad}");
        }
    }

    /// Хост проверяется разбором адреса, а не поиском подстроки: иначе чужой
    /// сервер с нашим хостом в пути уезжал бы в прокси как свой.
    #[test]
    fn host_lookalikes_are_not_mirrored() {
        for url in [
            "https://evil.example/cdn.modrinth.com/x.jar",
            "https://cdn.modrinth.com.evil.example/x.jar",
            "https://api.modrinth.com.evil.example/v2/search",
            "https://meta.fabricmc.net.evil.example/v2/versions/loader",
            "https://evil.example/maven.neoforged.net/x.jar",
            "https://github.com/someone/tool/releases/download/v1/tool.exe",
            "https://github.com/adoptium.evil/x.zip",
            "https://github.com/adoptium/../someone/x.zip",
            "https://api.adoptium.net.evil.example/v3/assets",
            "https://piston-data.mojang.com.evil.example/v1/objects/abc/client.jar",
            "https://evil.example/libraries.minecraft.net/x.jar",
        ] {
            assert_eq!(proxy_url(url), None, "{}: похожий хост не должен считаться своим", url);
        }
    }
}
