// Installs a ready modpack from the Millida catalog: the card and the archive link come from api.millida.net, the archive is downloaded from garage.millida.net and unpacked into the modpack folder.
// Launcher service files are dropped from the foreign archive, except the launch description that the catalog check reads.
use super::pack_link::{storage_refused, PackLink};
use super::{pack_delta, pack_install};
use crate::engine::*;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

/// Host allowed to serve a catalogue pack archive.
///
/// The address is signed by our own API, but it is still an address the core is
/// about to download two gigabytes from and unpack into a game folder. A
/// compromised or simply mistaken API answer must not be able to point the
/// launcher at another host, so the verdict is taken here and not upstream.
// The only hosts we accept a modpack archive from (checked in pack_url_allowed): our storage, and our own
// R2 bucket the API hands out while the storage is throttled on its way to players.
const PACK_HOSTS: [&str; 2] = ["garage.millida.net", "millida-catalog.1842634aaba87f571860078110f9b8c7.r2.cloudflarestorage.com"];

const MANIFEST_NAME: &str = "millida.pack.json";

/// The storage refused even a fresh address: the player reads this, not the signed URL.
const STORAGE_REFUSED_TEXT: &str = "Хранилище не отдало архив сборки по ссылке на скачивание — попробуй ещё раз через минуту";
/// Pauses in seconds before the rounds after the first renewal. A storage hiccup passes within a
/// minute; on 27.11.2026 it refused for hours, and the player waited out the same 12% either way.
const REFUSED_PAUSES: [u64; 2] = [10, 30];
const INDEX_RESUME_PAUSES: [u64; 3] = [5, 15, 30];
const LOADERS: [&str; 5] = ["vanilla", "fabric", "quilt", "forge", "neoforge"];

pub(crate) fn job_key_catalog_pack(slug: &str) -> String {
    format!("catalog-pack:{}", slug)
}

pub(super) fn pack_url_allowed(raw: &str) -> bool {
    let Ok(url) = url::Url::parse(raw) else { return false };
    url.scheme() == "https" && url.host_str().is_some_and(|host| PACK_HOSTS.contains(&host))
}

fn slug_ok(slug: &str) -> bool {
    catalog_slug_ok(slug)
}

fn sha512_ok(v: &str) -> bool {
    v.len() == 128 && v.chars().all(|c| c.is_ascii_hexdigit())
}

/// What the pack says about itself once unpacked.
///
/// The archive carries its own manifest so an already downloaded pack can be
/// re-read without the API, and the API answer is preferred where both have the
/// field: the site is where a wrong loader gets fixed.
struct PackMeta {
    name: String,
    version: String,
    game: String,
    loader: String,
    loader_version: String,
}

/// The archive is someone else's upload, and launcher service files steer what
/// the launcher does with a build: settings carry JVM flags, the content record
/// carries the addresses «Починить» downloads from. So the archive's copies
/// never reach the profile, by the same rule pack overrides follow. The one
/// exception is the launch description at the root, spelled exactly: that is
/// the file catalogue review reads, and only a catalogue install is trusted to
/// run it.
fn strip_pack_service_files(dir: &Path) -> Result<(), String> {
    drop_launcher_service_files(dir, &[PACK_LAUNCH_FILE]).map_err(|e| io_fail("Распаковка", dir, &e))
}

fn read_pack_manifest(dir: &Path) -> Option<Value> {
    let raw = std::fs::read(dir.join(MANIFEST_NAME)).ok()?;
    serde_json::from_slice(&raw).ok()
}

fn meta_from(api: &Value, local: Option<&Value>) -> Result<PackMeta, String> {
    let pick = |key: &str| -> String {
        let from_api = api[key].as_str().unwrap_or("").trim().to_string();
        if !from_api.is_empty() {
            return from_api;
        }
        local
            .and_then(|v| v[key].as_str())
            .unwrap_or("")
            .trim()
            .to_string()
    };
    let loader = pick("loader").to_lowercase();
    let game = pick("game");
    // a native game is not Minecraft: it pairs its own version and loader, and
    // its launch is decided by the description it ships
    let native = loader == NATIVE_LOADER && game == NATIVE_GAME_VERSION;
    if !native && !LOADERS.contains(&loader.as_str()) {
        return Err(format!("Неизвестный загрузчик сборки: {}", loader));
    }
    if game.is_empty() {
        return Err("Сборка не сказала, под какую версию Minecraft она собрана".into());
    }
    check_version_id(&game)?;
    let loader_version = pick("loaderVersion");
    if !loader_version.is_empty() {
        check_loader_version(&loader_version)?;
    }
    Ok(PackMeta {
        name: pick("title"),
        version: pick("version"),
        game,
        loader,
        loader_version,
    })
}

/// Client half of the pack. A pack without one is a server-only upload: there
/// is nothing to install on this machine, and saying so beats installing the
/// server half into a game folder.
pub(super) fn client_file(view: &Value) -> Result<(String, u64, String), String> {
    let files = view["files"].as_array().cloned().unwrap_or_default();
    let version = view["version"].as_str().unwrap_or("").trim();
    let clients: Vec<_> = files.iter().filter(|f| f["side"].as_str() == Some("client")).collect();
    let file = files
        .iter()
        .find(|f| f["side"].as_str() == Some("client") && (version.is_empty() || f["version"].as_str() == Some(version)))
        .or_else(|| clients.first().copied().filter(|f| clients.len() == 1 && f["version"].is_null()))
        .ok_or("У опубликованной версии сборки нет клиентского файла")?;
    let id = file["id"].as_str().unwrap_or("").to_string();
    if id.is_empty() {
        return Err("Ответ сервера не содержит файла сборки".into());
    }
    let size = file["size"].as_u64().unwrap_or(0);
    let sha512 = file["sha512"].as_str().unwrap_or("").to_string();
    Ok((id, size, sha512))
}

/// Версия сборки, которая ждёт проверки.
///
/// Отвечает только проверяющему и только по его же аккаунту: для всех
/// остальных адреса как будто нет. Пустой ответ — проверять нечего.
pub async fn pack_review_candidate(slug: &str) -> Result<Value, String> {
    if !slug_ok(slug) {
        return Err("Некорректный адрес сборки".into());
    }
    millida_api_auth(format!("/catalog/packs/{}/candidate", slug), "GET".into(), None).await
}

/// Сборки, чьи непроверенные версии доступны этому аккаунту.
///
/// Один запрос на весь список вместо опроса по каждой сборке: у игрока ответ
/// пустой, и кнопки проверки он не увидит просто потому, что проверять ему
/// нечего.
pub async fn pack_review_queue() -> Result<Value, String> {
    millida_api_auth("/catalog/packs/review/mine".into(), "GET".into(), None).await
}

/// Карточка сборки в том виде, в каком её ждёт установщик.
///
/// Кандидат приходит другим ответом — у него одна версия и нет витринных
/// полей. Приводим его к общему виду здесь, чтобы ниже по течению был ровно
/// один путь установки: две дороги разъезжаются, и проверка остаётся на одной.
fn view_from_candidate(slug: &str, answer: &Value) -> Result<Value, String> {
    let c = answer["candidate"].clone();
    if c.is_null() {
        return Err("У этой сборки нет версии на проверке".into());
    }
    if c["side"].as_str().unwrap_or("client") != "client" {
        return Err("На проверке лежит серверная половина — ставить её на игру нечего".into());
    }
    Ok(serde_json::json!({
        "slug": slug,
        "title": answer["title"],
        "cover": answer["cover"],
        "accessRequired": answer["accessRequired"],
        "millidaMod": answer["millidaMod"],
        "protectedContent": answer["protectedContent"],
        "version": c["version"],
        "game": c["game"],
        "loader": c["loader"],
        "loaderVersion": c["loaderVersion"],
        "files": [{
            "id": c["fileId"],
            "side": "client",
            "version": c["version"],
            "size": c["size"],
            "sha512": c["sha512"],
        }],
        "reviewFileId": c["fileId"],
    }))
}

pub async fn install_catalog_pack(app: AppHandle, slug: String, review: bool) -> Result<Profile, String> {
    if !slug_ok(&slug) {
        return Err("Некорректный адрес сборки".into());
    }
    /*
     * A second install of a pack the player already has made a twin build named
     * "<pack> <version>": the version in that name never changes while the build
     * itself keeps updating, so the player and Discord saw a stale version. Every
     * install button leads here, so the existing build is handed back instead;
     * its update runs on launch like for any other catalogue build.
     */
    if !review {
        if let Some(have) = installed_build_of(&slug) {
            return Ok(have);
        }
    }
    let job = Job::start(job_key_catalog_pack(&slug), slug.clone())?;
    let res = install_catalog_pack_job(&app, &job, &slug, review).await;
    job.finish(&app, res)
}

fn installed_build_of(slug: &str) -> Option<Profile> {
    load_profiles().into_iter().find(|p| {
        let s = profile_settings(&p.name);
        let field = |k: &str| s[k].as_str().map(str::trim).unwrap_or_default().to_string();
        field("catalogPackSlug") == slug && field("catalogPackReviewFile").is_empty()
    })
}

/// A pack version checked against its hash and unpacked, not yet anybody's
/// build. The temp guard travels with it, so a caller that stops early still
/// leaves no gigabytes behind.
struct Fetched {
    view: Value,
    title: String,
    meta: PackMeta,
    unpacked: PathBuf,
    /// The hash the downloaded archive was checked against, lowercase hex.
    sha512: String,
    _temp: TempPaths,
}

/// A paid pack opens the key window only on an answer of our API. A timeout or
/// a dead DNS is not a refusal: the window would tell a player who already has
/// access to buy the pack again.
pub(super) fn link_error(paid: bool, e: String) -> String {
    if paid && e != CANCELLED && !e.contains("Войди") && !transient_failure(&e) {
        format!("{}{}", PACK_ACCESS_PREFIX, e)
    } else {
        e
    }
}

/// The one road from the catalogue to a verified, unpacked tree, for a fresh
/// install and for an update alike: the access check, the host allowlist and
/// the hash live here once.
async fn fetch_pack(app: &AppHandle, job: &Job, slug: &str, review: bool, reuse: Option<&Path>) -> Result<Fetched, String> {
    job.emit(app, 4.0, "Читаем сборку…");
    let view = if review {
        let answer = pack_review_candidate(slug).await?;
        view_from_candidate(slug, &answer)?
    } else {
        // Request for the modpack card to api.millida.net. The Millida token is added if the user is logged in.
        millida_api(format!("/catalog/packs/{}", slug), "GET".into(), None, millida_token()).await?
    };
    let (file_id, size, sha512) = client_file(&view)?;
    let title = view["title"].as_str().unwrap_or(slug).to_string();
    job.rename(&title);

    job.emit(app, 8.0, "Получаем ссылку…");
    // Signed and short-lived: every road below takes its address from `link` per request (pack_link).
    let (link, answer) = PackLink::ask(&file_id, view["accessRequired"].as_bool().unwrap_or(false)).await?;
    // The link answer is the fresher of the two: it is produced from the same
    // row the file will be served from, while the card may be cached.
    let sha512 = answer["sha512"].as_str().unwrap_or(&sha512).to_string();
    let size = answer["size"].as_u64().unwrap_or(size);
    if !sha512_ok(&sha512) {
        return Err("У сборки нет контрольной суммы — ставить такой архив нельзя".into());
    }

    let tmp_dir = tmp_root();
    std::fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let archive = tmp_dir.join(format!("pack-{}.zip", slug));
    let unpacked = tmp_dir.join(format!("pack-{}", slug));
    let mut temp = TempPaths(vec![archive.clone(), unpacked.clone()]);

    if let Some(installed) = reuse {
        let built = pack_delta::delta_dir(installed)?;
        let span_file = tmp_dir.join(format!("pack-{}.span", slug));
        temp.0.extend([built.clone(), span_file.clone()]);
        let source = pack_delta::DeltaSource { file_id: &file_id, link: &link, archive_size: size, installed, into: &built, span_file: &span_file };
        match pack_delta::after_delta(pack_delta::build_by_delta(app, job, source).await) {
            pack_delta::AfterDelta::Built(r) => {
                eprintln!(
                    "[pack] «{}» обновлена по частям: скачано {} из {} байт, {} файлов новых, {} взято из установленной",
                    slug, r.fetched_bytes, r.archive_bytes, r.fetched, r.reused
                );
                let into = built.clone();
                tokio::task::spawn_blocking(move || strip_pack_service_files(&into)).await.map_err(|e| e.to_string())??;
                job.check()?;
                let meta = meta_from(&view, read_pack_manifest(&built).as_ref())?;
                return Ok(Fetched { view, title, meta, unpacked: built, sha512: sha512.to_ascii_lowercase(), _temp: temp });
            }
            pack_delta::AfterDelta::Cancelled => return Err(CANCELLED.into()),
            pack_delta::AfterDelta::Full(e) => {
                eprintln!("[pack] «{}» по частям не обновилась ({}), качаем архив целиком", slug, e);
                let _ = std::fs::remove_dir_all(&built);
                let _ = std::fs::remove_file(&span_file);
            }
        }
    }

    /*
     * Установка (и обновление, что не собралось по частям) идёт по оглавлению архива: файлы, что уже лежат в общем
     * складе, не качаются, остальные приходят несколькими запросами сразу и
     * проверяются на лету. Любая заминка отдаёт установку целому архиву. Выключатель
     * для поддержки: настройка m-pack-index = 0.
     */
    let idx_staging = tmp_dir.join(format!("pack-{}.idx", slug));
    let idx_marker = tmp_dir.join(format!("pack-{}.idx-id", slug));
    let started = std::time::Instant::now();
    if !review && ui_pref("m-pack-index").as_deref() != Some("0") {
        let archive_id = sha512.to_ascii_lowercase();
        let mut resume_pauses = INDEX_RESUME_PAUSES.iter();
        loop {
            let source = pack_install::IndexSource {
                file_id: &file_id,
                link: &link,
                archive_size: size,
                archive_id: &archive_id,
                staging: &idx_staging,
                marker: &idx_marker,
            };
            match pack_install::install_by_index(app, job, source).await {
                Ok(r) => {
                    eprintln!(
                        "[pack] «{}» собрана по оглавлению: скачано {} из {} байт, {} файлов из общего склада ({} байт), {} осталось от прошлой попытки, {} скачано",
                        slug, r.net_bytes, r.archive_bytes, r.linked, r.linked_bytes, r.resumed, r.fetched
                    );
                    report_install(app, "index", started.elapsed(), r.net_bytes, r.linked_bytes, r.files);
                    temp.0.extend([idx_staging.clone(), idx_marker.clone()]);
                    let into = idx_staging.clone();
                    tokio::task::spawn_blocking(move || strip_pack_service_files(&into)).await.map_err(|e| e.to_string())??;
                    job.check()?;
                    let meta = meta_from(&view, read_pack_manifest(&idx_staging).as_ref())?;
                    return Ok(Fetched { view, title, meta, unpacked: idx_staging, sha512: archive_id, _temp: temp });
                }
                Err(pack_install::IndexError::Cancelled) => return Err(CANCELLED.into()),
                Err(pack_install::IndexError::Failed(e)) => return Err(e),
                Err(pack_install::IndexError::Interrupted(why)) => {
                    if let Some(&wait) = resume_pauses.next() {
                        eprintln!("[pack] «{}» по оглавлению оборвалась на сети ({}), продолжим через {} с", slug, why, wait);
                        job.emit(app, job.pct(), "Связь пропала — восстанавливаем");
                        pause_or_cancel(job, wait).await?;
                        continue;
                    }
                    // Keep the verified files until the whole archive succeeds. A failed first
                    // route must not force the player to press Install a second time.
                    eprintln!("[pack] «{}» по оглавлению оборвалась на сети ({}), пробуем архив целиком", slug, why);
                }
                Err(pack_install::IndexError::Unavailable(why)) => {
                    eprintln!("[pack] «{}» по оглавлению не вышла ({}), качаем архив целиком", slug, why);
                }
            }
            break;
        }
    }

    job.emit(app, 12.0, "Скачиваем сборку…");
    // Скачивание занимает почти всё время установки, поэтому оно и занимает
    // почти всю полосу: от 12 до 70 процентов.
    let meter = pack_install::Meter::new();
    let report = |done: u64, total: Option<u64>| {
        let Some(total) = total.filter(|t| *t > 0) else { return };
        let pct = (12.0 + 58.0 * (done as f64 / total as f64) as f32).min(70.0);
        // Отчёт приходит на каждом куске тела: окну он нужен дважды в секунду,
        // иначе это десятки тысяч сообщений на гигабайтном архиве.
        if let Some(eta) = meter.tick(done, total.saturating_sub(done)) {
            job.emit_eta(app, pct, &format!("Скачиваем сборку… {}", fmt_bytes(done, total)), eta);
        }
    };
    // The roads above may have run for long enough to outlive the address: it is checked here. A
    // refusal of the storage gets a new address at once, then a few more after a pause.
    let mut url = link.current().await;
    let expected = if size > 0 { Some(size) } else { None };
    let mut fetched = download_checked_progress(&url, &archive, Some(Sum::Sha512(&sha512)), expected, Some(job.cancel_flag()), &report).await;
    let mut round = 0usize;
    while link.renewable() && round <= REFUSED_PAUSES.len() {
        let Err(e) = &fetched else { break };
        if !storage_refused(e) {
            break;
        }
        // The status and host stay in the log (the signature does not), so the next outage of the
        // storage can be told apart from an expired address.
        eprintln!("[pack] «{}»: хранилище отказало, попытка {}: {}", slug, round + 1, without_signature(e));
        if let Some(&wait) = round.checked_sub(1).and_then(|i| REFUSED_PAUSES.get(i)) {
            job.emit(app, 12.0, &format!("Хранилище не отдаёт архив, повторим через {} с…", wait));
            pause_or_cancel(job, wait).await?;
        }
        url = link.renew(&url).await?;
        fetched = download_checked_progress(&url, &archive, Some(Sum::Sha512(&sha512)), expected, Some(job.cancel_flag()), &report).await;
        round += 1;
    }
    if let Err(e) = &fetched {
        report_failure(app, "archive", started.elapsed(), e, round);
    }
    fetched
        .map_err(|e| if storage_refused(&e) { STORAGE_REFUSED_TEXT.to_string() } else { without_signature(&e) })
        .map_err(|e| {
            if idx_staging.is_dir() {
                format!("{}. Уже скачанные файлы сохранены — следующая попытка продолжит загрузку", e)
            } else {
                e
            }
        })?;
    job.check()?;

    job.emit(app, 70.0, "Распаковываем…");
    let from = archive.clone();
    let into = unpacked.clone();
    // Cleans our own temporary unpack folder before a new try.
    let _ = std::fs::remove_dir_all(&into);
    let (done_bytes, all_bytes) = (std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0)), std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0)));
    let (d, a) = (done_bytes.clone(), all_bytes.clone());
    let unpacking = tokio::task::spawn_blocking(move || -> Result<(), String> {
        unzip_to_progress(&from, &into, &|done, total| {
            d.store(done, std::sync::atomic::Ordering::Relaxed);
            a.store(total, std::sync::atomic::Ordering::Relaxed);
        })?;
        strip_pack_service_files(&into)
    });
    tokio::pin!(unpacking);
    let unpacked_ok = loop {
        tokio::select! {
            res = &mut unpacking => break res,
            _ = tokio::time::sleep(std::time::Duration::from_millis(400)) => {
                let (done, all) = (done_bytes.load(std::sync::atomic::Ordering::Relaxed), all_bytes.load(std::sync::atomic::Ordering::Relaxed));
                if all > 0 {
                    job.emit(app, 70.0 + 17.0 * (done as f64 / all as f64) as f32, "Распаковываем…");
                }
            }
        }
    };
    unpacked_ok.map_err(|e| e.to_string())??;
    job.check()?;
    report_install(app, "archive", started.elapsed(), size, 0, 0);

    let meta = meta_from(&view, read_pack_manifest(&unpacked).as_ref())?;
    // a cut first try of the file-by-file road may have left its folder: it is of no use once the archive is here
    temp.0.extend([idx_staging, idx_marker]);
    Ok(Fetched { view, title, meta, unpacked, sha512: sha512.to_ascii_lowercase(), _temp: temp })
}

/// What an install cost, for the statistics when the player has them on: the road taken, network kilobytes, kilobytes
/// that came from the shared store, files, time. Numbers only, no names or addresses.
fn report_install(app: &AppHandle, via: &'static str, took: std::time::Duration, net_bytes: u64, linked_bytes: u64, files: usize) {
    if !game_telemetry_enabled() {
        return;
    }
    let event = serde_json::json!({
        "data": { "what": "pack_install", "via": via, "kb": net_bytes / 1024, "linkedKb": linked_bytes / 1024, "files": files },
        "durationMs": took.as_millis() as u64,
        "ok": true,
    });
    crate::background::send_perf(app, vec![event]);
}

/// A failed archive download, for the same statistics: the HTTP status and how many renewed
/// addresses the storage refused. On 27.11.2026 the storage refused archives for hours and
/// no install ever said so, because only successes were reported.
fn report_failure(app: &AppHandle, via: &'static str, took: std::time::Duration, err: &str, renewed: usize) {
    if !game_telemetry_enabled() || err == CANCELLED {
        return;
    }
    let event = serde_json::json!({
        "data": { "what": "pack_install", "via": via, "status": failure_status(err), "renewed": renewed },
        "durationMs": took.as_millis() as u64,
        "ok": false,
    });
    crate::background::send_perf(app, vec![event]);
}

/// The HTTP status a download error carries («url → 403 Forbidden»), or "network" without one.
fn failure_status(err: &str) -> String {
    err.rsplit_once(" → ")
        .and_then(|(_, rest)| rest.split_whitespace().next())
        .filter(|code| code.len() == 3 && code.bytes().all(|b| b.is_ascii_digit()))
        .unwrap_or("network")
        .to_string()
}

/// Waits out a pause between refused rounds, but stops at once when the player cancels.
async fn pause_or_cancel(job: &Job, secs: u64) -> Result<(), String> {
    let until = tokio::time::Instant::now() + std::time::Duration::from_secs(secs);
    while tokio::time::Instant::now() < until {
        job.check()?;
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    }
    job.check()
}

async fn install_catalog_pack_job(
    app: &AppHandle,
    job: &Job,
    slug: &str,
    review: bool,
) -> Result<Profile, String> {
    let Fetched { view, title, meta, unpacked, sha512, _temp } = fetch_pack(app, job, slug, review, None).await?;
    let pname = modpack_profile_name(
        if meta.name.is_empty() { &title } else { &meta.name },
        &meta.version,
    );
    job.rename(&pname);

    job.emit(app, 88.0, "Переносим файлы…");
    let pdir = profile_dir(&pname);
    if let Some(parent) = pdir.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    /*
     * The unpacked tree becomes the profile in one move, and only after the
     * archive checked out. Copying into a half-created profile would leave a
     * build that looks installed and starts without half its mods if anything
     * failed midway — and a rename cannot half-succeed.
     */
    if pdir.exists() {
        return Err(format!("Папка сборки «{}» уже занята", pname));
    }
    place_unpacked(&unpacked, &pdir)?;
    let _ = std::fs::remove_file(pdir.join(MANIFEST_NAME));
    record_shipped(&pdir)?;
    record_shipped_mods(&pdir)?;
    record_pack_origin_at(&pdir);
    trust_pack_launch(&pname, slug);
    restore_player_files(&pdir, slug);

    let prof = pack_profile(&pname, &meta, view["cover"].as_str().filter(|s| !s.is_empty()).map(String::from));
    put_profile(&prof)?;

    /*
     * Профиль помнит, что он проверочный. Иначе отчёт о запуске некуда
     * привязать: к моменту, когда игра закроется, от установки остаётся только
     * папка, а вопрос «эта версия вообще открылась?» решает, уедет она к
     * игрокам или нет.
     */
    let review_file = if review { view["reviewFileId"].as_str().unwrap_or_default() } else { "" };
    let review_sha512 = if review { sha512.as_str() } else { "" };
    let mut identity = pack_identity(slug, &meta.version, &sha512, review_file, review_sha512);
    remember_mod_opt_in(&mut identity, &view);
    remember_protected(&mut identity, &view);
    remember_always_update(&mut identity, &view);
    merge_settings(&pname, identity);
    sync_pack_icon(&pname, &view).await;

    job.emit(app, 100.0, "Сборка установлена");
    Ok(installed_profile(prof))
}

/// When the rename cannot happen (the game folder on another disk) the copy
/// goes into a dot-named folder beside the build and becomes the build in one
/// rename. A copy made straight into the build folder and cut short by a full
/// disk or a closed launcher stayed there: the build list adopts every folder,
/// and the half pack started as plain Forge 1.7.10 without its mods.
fn place_unpacked(unpacked: &Path, dest: &Path) -> Result<(), String> {
    if std::fs::rename(unpacked, dest).is_ok() {
        return Ok(());
    }
    let staging = install_staging(dest)?;
    let _ = std::fs::remove_dir_all(&staging);
    let placed = std::fs::create_dir_all(&staging)
        .and_then(|_| copy_dir_all(unpacked, &staging))
        .and_then(|_| std::fs::rename(&staging, dest))
        .map_err(|e| io_fail("Перенос сборки", dest, &e));
    if placed.is_err() {
        let _ = std::fs::remove_dir_all(&staging);
    }
    placed
}

fn install_staging(dest: &Path) -> Result<PathBuf, String> {
    let name = dest.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|n| !n.is_empty());
    match (name, dest.parent()) {
        (Some(name), Some(root)) => Ok(root.join(format!(".millida-install-{}", name))),
        _ => Err("Некорректная папка сборки".into()),
    }
}

fn pack_profile(name: &str, meta: &PackMeta, icon: Option<String>) -> Profile {
    Profile {
        name: name.to_string(),
        version: meta.game.clone(),
        fabric: matches!(meta.loader.as_str(), "fabric" | "quilt"),
        loader: Some(meta.loader.clone()),
        loader_version: if meta.loader_version.is_empty() { None } else { Some(meta.loader_version.clone()) },
        icon,
    }
}

/// The build as the list now has it: the catalogue icon may have been put on
/// it after the profile was written.
fn installed_profile(prof: Profile) -> Profile {
    load_profiles().into_iter().find(|p| p.name == prof.name).unwrap_or(prof)
}

fn put_profile(prof: &Profile) -> Result<(), String> {
    let mut all = load_profiles();
    if let Some(p) = all.iter_mut().find(|p| p.name == prof.name) {
        *p = prof.clone();
    } else {
        all.insert(0, prof.clone());
    }
    save_profiles(&all)
}

/// What a build remembers about the catalogue pack it came from. The install
/// and the update write it through here: two spellings of it would drift, and
/// the launcher would stop recognising its own builds.
///
/// The archive hash is kept because a version number no longer pins the files:
/// the author may replace the archive of a published version, and the update
/// check compares it with the card.
fn pack_identity(
    slug: &str,
    version: &str,
    archive_sha512: &str,
    review_file: &str,
    review_sha512: &str,
) -> serde_json::Map<String, Value> {
    let mut m = serde_json::Map::new();
    m.insert("catalogPackSlug".into(), Value::String(slug.to_string()));
    m.insert("catalogPackVersion".into(), Value::String(version.to_string()));
    m.insert("catalogPackSha512".into(), Value::String(archive_sha512.to_ascii_lowercase()));
    m.insert("catalogPackReviewFile".into(), Value::String(review_file.to_string()));
    m.insert("catalogPackReviewSha512".into(), Value::String(review_sha512.to_string()));
    m
}

/// A build started offline still knows whether our card opted it into the
/// Millida mod.
fn remember_mod_opt_in(settings: &mut serde_json::Map<String, Value>, view: &Value) {
    if let Some(on) = pack_millida_mod_flag(view) {
        settings.insert(PACK_MILLIDA_MOD_KEY.into(), Value::Bool(on));
    }
}

/// The next published version of a catalogue build in place of the installed
/// one. The build keeps its name and folder, so its worlds, playtime, group and
/// settings stay where the player left them; the pack itself comes by the same
/// road as an install, access check included.
pub async fn update_catalog_pack(app: AppHandle, profile: String) -> Result<Profile, String> {
    let current = load_profiles()
        .into_iter()
        .find(|p| p.name == profile)
        .ok_or("Сборка не найдена — открой список сборок заново")?;
    let slug = profile_settings(&profile)["catalogPackSlug"]
        .as_str()
        .map(str::trim)
        .filter(|s| slug_ok(s))
        .map(String::from)
        .ok_or("Эта сборка поставлена не из каталога Millida — обновлять её неоткуда")?;
    let job = Job::start(job_key_catalog_pack(&slug), profile.clone())?;
    let res = update_catalog_pack_job(&app, &job, &current, &slug).await;
    job.finish(&app, res)
}

async fn update_catalog_pack_job(app: &AppHandle, job: &Job, current: &Profile, slug: &str) -> Result<Profile, String> {
    let profile = current.name.as_str();
    let pdir = profile_dir(profile);
    let (staged, previous) = update_side_dirs(&pdir)?;
    settle_interrupted_update(&pdir, &staged, &previous)?;
    let _staged = TempPaths(vec![staged.clone()]);
    let (meta, view) = prepare_update(app, job, profile, slug, &pdir, &staged).await.map_err(old_version_kept)?;

    job.emit(app, 95.0, "Меняем версию…");
    // A launch of this build starting during the switch would read a folder
    // that is half the old version and half the new one.
    let _slot = claim_profile_start(profile, || {}).await.map_err(old_version_kept)?;
    // The installed version may have been started while the next one downloaded.
    assert_not_running(profile, "обнови ещё раз").map_err(old_version_kept)?;
    swap_in(&pdir, &staged, &previous)?;
    let prof = pack_profile(profile, &meta, current.icon.clone());
    if let Err(e) = put_profile(&prof) {
        return Err(match swap_back(&pdir, &staged, &previous) {
            Ok(()) => old_version_kept(e),
            Err(lost) => lost,
        });
    }
    trust_pack_launch(profile, slug);
    forget_skin_mod_install(profile);
    // The old version of the modpack, which we moved aside ourselves during the update, is deleted after the swap worked.
    if let Err(e) = std::fs::remove_dir_all(&previous) {
        eprintln!("[pack] старая версия «{}» не удалилась, уберём при следующем обновлении: {}", profile, e);
    }
    sync_pack_icon(profile, &view).await;
    job.emit(app, 100.0, "Сборка обновлена");
    Ok(installed_profile(prof))
}

/// Everything up to the switch. The installed build is only read here.
async fn prepare_update(
    app: &AppHandle,
    job: &Job,
    profile: &str,
    slug: &str,
    pdir: &Path,
    staged: &Path,
) -> Result<(PackMeta, Value), String> {
    assert_not_running(profile, "обнови ещё раз")?;
    if !pdir.is_dir() {
        return Err("Папки сборки нет на диске — установи сборку из каталога заново".into());
    }
    let Fetched { view, meta, unpacked, sha512, _temp, .. } = fetch_pack(app, job, slug, false, Some(pdir)).await?;
    job.rename(profile);
    job.emit(app, 80.0, "Переносим миры и настройки…");
    let mut settings = carried_settings(profile, slug, &meta.version, &sha512);
    remember_mod_opt_in(&mut settings, &view);
    remember_protected(&mut settings, &view);
    remember_always_update(&mut settings, &view);
    let (from, to, slug) = (pdir.to_path_buf(), staged.to_path_buf(), slug.to_string());
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        place_unpacked(&unpacked, &to)?;
        let _ = std::fs::remove_file(to.join(MANIFEST_NAME));
        record_shipped(&to)?;
        record_shipped_mods(&to)?;
        carry_player_files(&from, &to, &slug)?;
        record_pack_origin_at(&to);
        write_json_atomic(&to.join("millida-settings.json"), &settings)
    })
    .await
    .map_err(|e| e.to_string())??;
    job.check()?;
    Ok((meta, view))
}

/// The build's own settings (memory, Java, JVM flags, window size) stay with
/// it; only what names the pack version changes.
fn carried_settings(profile: &str, slug: &str, version: &str, archive_sha512: &str) -> serde_json::Map<String, Value> {
    let mut s = profile_settings(profile).as_object().cloned().unwrap_or_default();
    s.extend(pack_identity(slug, version, archive_sha512, "", ""));
    s
}

/// Where the next version of a build is put together, and where the installed
/// one waits while the two change places. Beside the build, so both moves are
/// renames on one disk; dot-named, so the build list never adopts them.
fn update_side_dirs(pdir: &Path) -> Result<(PathBuf, PathBuf), String> {
    let name = pdir.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|n| !n.is_empty());
    let (Some(name), Some(root)) = (name, pdir.parent()) else {
        return Err("Некорректная папка сборки".into());
    };
    Ok((root.join(format!(".millida-update-{}", name)), root.join(format!(".millida-previous-{}", name))))
}

/// Leftovers of an update cut short by a closed launcher. The next version is
/// only ever a copy, so it goes. The installed version is put back if the cut
/// fell between the two renames of the switch, and dropped if the switch had
/// already finished.
fn settle_interrupted_update(pdir: &Path, staged: &Path, previous: &Path) -> Result<(), String> {
    let busy = |e: std::io::Error| format!("Остались файлы прошлого обновления, и их не удалось убрать: {}. Закрой папку сборки в проводнике и обнови ещё раз", e);
    if previous.is_dir() {
        if pdir.exists() {
            std::fs::remove_dir_all(previous).map_err(busy)?;
        } else {
            std::fs::rename(previous, pdir).map_err(busy)?;
        }
    }
    if staged.is_dir() {
        std::fs::remove_dir_all(staged).map_err(busy)?;
    }
    Ok(())
}

/// The build folder changes to the next version in two renames on one disk.
/// Nothing is deleted here: the installed version waits beside it until the
/// build list agrees, and a failed step puts it back.
fn swap_in(pdir: &Path, staged: &Path, previous: &Path) -> Result<(), String> {
    std::fs::rename(pdir, previous).map_err(|e| {
        old_version_kept(format!("Папку сборки не удалось сдвинуть: {}. Закрой её в проводнике и обнови ещё раз", e))
    })?;
    if let Err(e) = std::fs::rename(staged, pdir) {
        return Err(match std::fs::rename(previous, pdir) {
            Ok(()) => old_version_kept(format!(
                "Новая версия не встала на место: {}. Закрой папку сборки в проводнике и обнови ещё раз",
                e
            )),
            Err(back) => switch_lost(previous, &back),
        });
    }
    Ok(())
}

fn swap_back(pdir: &Path, staged: &Path, previous: &Path) -> Result<(), String> {
    std::fs::rename(pdir, staged).map_err(|e| switch_lost(previous, &e))?;
    std::fs::rename(previous, pdir).map_err(|e| switch_lost(previous, &e))
}

/// Only the folder name goes into the text: the full path carries the Windows
/// user name, and the text is also a failure report.
fn switch_lost(previous: &Path, e: &std::io::Error) -> String {
    let name = previous.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    format!(
        "Старая версия сборки не вернулась на место ({}). Её файлы и миры целы — в папке «{}» рядом со сборками. Напиши в поддержку, поможем вернуть",
        e, name
    )
}

/// Every failure before the switch leaves the installed version as it was, and
/// saying so tells the player they can go on playing. A refused access and a
/// cancel pass unchanged: the key window and the cancel toast read them as
/// they are.
fn old_version_kept(e: String) -> String {
    if e == CANCELLED || e.starts_with(PACK_ACCESS_PREFIX) {
        return e;
    }
    format!(
        "{}. Старая версия сборки на месте — в неё можно играть, а обновить позже",
        e.trim_end_matches(['.', ' '])
    )
}

/// Builds whose `millida-pack-launch.json` the core honours, kept outside every
/// profile folder: profile folder name -> catalogue slug. The descriptor itself
/// lives in the profile folder, where pack overrides, share codes, imports and
/// the player can all put files; only a build this core installed from the
/// catalogue gets to decide its own command line.
const TRUST_FILE: &str = "pack-launch-trust.json";

fn trust_path() -> PathBuf {
    data_dir().join(TRUST_FILE)
}

fn folder_key(profile: &str) -> String {
    profile_dir(profile).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

fn read_trust() -> serde_json::Map<String, Value> {
    let path = trust_path();
    if let Some(m) = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).and_then(|v| v.as_object().cloned()) {
        return m;
    }
    // First run with the registry: builds installed from the catalogue before
    // it existed carry catalogPackSlug in their settings. Adopted once, then
    // the file exists and only installs add to it.
    let mut m = serde_json::Map::new();
    if !path.exists() {
        if let Ok(rd) = std::fs::read_dir(game_root().join("profiles")) {
            for e in rd.flatten() {
                let dir = e.path();
                if !dir.join(PACK_LAUNCH_FILE).is_file() {
                    continue;
                }
                let slug = std::fs::read(dir.join("millida-settings.json")).ok()
                    .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                    .and_then(|v| v["catalogPackSlug"].as_str().map(String::from))
                    .unwrap_or_default();
                if catalog_slug_ok(&slug) {
                    m.insert(e.file_name().to_string_lossy().to_string(), Value::String(slug));
                }
            }
        }
        let _ = write_json_atomic(&path, &m);
    }
    m
}

fn write_trust(m: &serde_json::Map<String, Value>) {
    let _ = write_json_atomic(&trust_path(), m);
}

pub(crate) fn trust_pack_launch(profile: &str, slug: &str) {
    if !catalog_slug_ok(slug) {
        return;
    }
    let mut m = read_trust();
    m.insert(folder_key(profile), Value::String(slug.to_string()));
    write_trust(&m);
}

/// Deleting a build forgets it: a later build that lands in a folder of the
/// same name (any mrpack can be named like a paid pack) must not inherit trust.
pub fn forget_pack_launch(profile: &str) {
    let mut m = read_trust();
    if m.remove(&folder_key(profile)).is_some() {
        write_trust(&m);
    }
}

pub fn move_pack_launch_trust(old: &str, new: &str) {
    let mut m = read_trust();
    if let Some(v) = m.remove(&folder_key(old)) {
        m.insert(folder_key(new), v);
        write_trust(&m);
    }
}

/// The pack's own launch description, only for a build installed from the
/// catalogue. The slug comes from the registry, not from the file.
pub fn trusted_pack_launch_spec(profile: &str) -> Option<PackLaunch> {
    let slug = trusted_pack_slug(profile)?;
    let mut spec = pack_launch_spec(profile)?;
    spec.slug = slug;
    Some(spec)
}

/// Catalogue slug of a build this core installed, from the registry: the one
/// condition under which its launch description is honoured.
pub fn trusted_pack_slug(profile: &str) -> Option<String> {
    let slug = read_trust().get(&folder_key(profile))?.as_str()?.to_string();
    catalog_slug_ok(&slug).then_some(slug)
}

/// Отчёт о живом запуске проверочной версии.
///
/// Единственный способ узнать, открывается ли сборка, — открыть её. Отчёт шлёт
/// лаунчер того, кто её проверяет, и только про ту версию, которую он же и
/// ставил: «запускается» со слов заливающего ничего не значит.
///
/// Отметка снимается сразу после отправки. Проверка нужна один раз; без снятия
/// каждый следующий выход из игры слал бы её заново, а после одобрения — ещё и
/// про версию, которая давно у всех.
pub async fn report_review_launch(profile: &str, ok: bool, detail: &str) {
    let settings = profile_settings(profile);
    let file_id = settings["catalogPackReviewFile"]
        .as_str()
        .unwrap_or("")
        .to_string();
    if file_id.is_empty() {
        return;
    }
    let body = launch_check_body(&settings, ok, detail);
    match millida_api_auth(
        format!("/catalog/packs/review/{}/launch-check", file_id),
        "POST".into(),
        Some(body),
    )
    .await
    {
        Ok(_) => {
            let mut patch = serde_json::Map::new();
            patch.insert("catalogPackReviewFile".into(), Value::String(String::new()));
            patch.insert("catalogPackReviewSha512".into(), Value::String(String::new()));
            merge_settings(profile, patch);
        }
        // Проглотить нельзя: без отчёта версия висит в очереди, и человек
        // ждёт результата проверки, которого никогда не будет.
        Err(e) => eprintln!("[pack] отчёт о проверке запуска «{}» не ушёл: {}", profile, e),
    }
}

/// The hash ties the report to the bytes this launcher installed, so a version
/// re-uploaded after the install is not approved by this launch. A build
/// installed before the hash was kept has none, and a malformed one would make
/// the server refuse the whole report: without the field the report still
/// arrives and waits for a moderator.
fn launch_check_body(settings: &Value, ok: bool, detail: &str) -> Value {
    let mut body = serde_json::json!({ "ok": ok, "detail": detail.chars().take(400).collect::<String>() });
    let sha512 = settings["catalogPackReviewSha512"].as_str().unwrap_or("").trim().to_ascii_lowercase();
    if sha512_ok(&sha512) {
        body["sha512"] = Value::String(sha512);
    }
    body
}

/// Removes the download and the unpacked tree on every path out, including the
/// early returns and the cancel. Four hand-written deletions in the happy path
/// leave gigabytes behind exactly when the install failed.
pub(crate) struct TempPaths(pub(crate) Vec<PathBuf>);

impl Drop for TempPaths {
    fn drop(&mut self) {
        for p in &self.0 {
            if p.is_dir() {
                let _ = std::fs::remove_dir_all(p);
            } else {
                let _ = std::fs::remove_file(p);
            }
        }
    }
}

/// «812 МБ из 1,6 ГБ»: цифра рядом с полосой отвечает на вопрос «оно вообще
/// движется», на который сама полоса за минуту не отвечает.
pub(super) fn fmt_bytes(done: u64, total: u64) -> String {
    let gb = 1024f64 * 1024.0 * 1024.0;
    let mb = 1024f64 * 1024.0;
    if total as f64 >= gb {
        format!("{:.1} из {:.1} ГБ", done as f64 / gb, total as f64 / gb)
    } else {
        format!("{:.0} из {:.0} МБ", done as f64 / mb, total as f64 / mb)
    }
}

#[cfg(test)]
mod tests {
    /// Полоса на гигабайтном архиве стоит минутами, поэтому рядом идёт число.
    /// Единица выбирается по РАЗМЕРУ АРХИВА, а не по скачанному: иначе первые
    /// мегабайты подписаны в мегабайтах, а потом подпись перескакивает в
    /// гигабайты, и человек читает это как откат прогресса.
    #[test]
    fn size_next_to_the_bar_keeps_one_unit() {
        let gb = 1024u64 * 1024 * 1024;
        assert_eq!(fmt_bytes(0, 1_588_073_827), "0.0 из 1.5 ГБ", "начало закачки уже в гигабайтах");
        assert_eq!(fmt_bytes(gb / 2, 1_588_073_827), "0.5 из 1.5 ГБ");
        assert_eq!(fmt_bytes(190 * 1024 * 1024, 500 * 1024 * 1024), "190 из 500 МБ", "мелкой сборке гигабайты не нужны");
    }

    use super::*;

    #[test]
    fn a_cut_index_install_resumes_a_few_times_within_a_minute_before_the_whole_archive() {
        let resumes = INDEX_RESUME_PAUSES.iter().filter(|&&wait| wait > 0).count();
        assert_eq!(resumes, INDEX_RESUME_PAUSES.len(), "every resume waits for the network instead of hammering a dead link");
        assert!(INDEX_RESUME_PAUSES.windows(2).all(|w| w[0] < w[1]), "each pause gives the network more time than the last");
        assert!(INDEX_RESUME_PAUSES.iter().sum::<u64>() <= 60, "a network that stays down hands over to the archive road within a minute");
    }

    /// download error -> the status the failure statistics carry: a code, never an address.
    #[test]
    fn a_failed_download_reports_only_its_status() {
        assert_eq!(failure_status("https://garage.millida.net/p/a.zip → 403 Forbidden"), "403");
        assert_eq!(failure_status("https://garage.millida.net/p/a.zip → 503 Service Unavailable; Retry-After: 30"), "503");
        assert_eq!(failure_status("error sending request for url (https://garage.millida.net/p/a.zip)"), "network");
        assert_eq!(failure_status("a → b → 404 Not Found"), "404", "the last arrow is the status");
    }

    /// url -> verdict. The address is signed by our API, but the core is about
    /// to download gigabytes from it and unpack them into a game folder.
    #[test]
    fn only_our_storage_may_serve_a_pack() {
        for good in [
            "https://garage.millida.net/millida-packs/catalog/packs/a/a-1-client.zip?X-Amz-Signature=x",
            "https://millida-catalog.1842634aaba87f571860078110f9b8c7.r2.cloudflarestorage.com/catalog/packs/a/a-1-client.zip?X-Amz-Signature=x",
        ] {
            assert!(pack_url_allowed(good), "«{good}» — подписанная ссылка нашего хранилища или нашего бакета R2");
        }
        for bad in [
            "http://garage.millida.net/x.zip",
            "https://other-bucket.1842634aaba87f571860078110f9b8c7.r2.cloudflarestorage.com/x.zip",
            "https://millida-catalog.0000000000000000000000000000000000.r2.cloudflarestorage.com/x.zip",
            "https://millida-catalog.1842634aaba87f571860078110f9b8c7.r2.cloudflarestorage.com.evil.example/x.zip",
            "http://millida-catalog.1842634aaba87f571860078110f9b8c7.r2.cloudflarestorage.com/x.zip",
            "https://garage.millida.net.evil.example/x.zip",
            "https://evil.example/garage.millida.net/x.zip",
            "https://127.0.0.1/x.zip",
            "file:///C:/Windows/System32/x.dll",
            "",
        ] {
            assert!(
                !pack_url_allowed(bad),
                "«{bad}» обязан отклоняться: по этому адресу лаунчер скачает архив и распакует его в папку игры",
            );
        }
    }

    /// path in the archive -> kept. The archive is someone else's upload: its
    /// copies of launcher service files would steer the launch and the repair
    /// of the build it becomes, so they go by the same rule as pack overrides.
    /// Each case gets its own folder: two spellings of one name share a file on
    /// Windows.
    #[test]
    fn pack_archive_brings_no_launcher_service_files() {
        let cases: &[(&str, bool, &str)] = &[
            ("millida-pack-launch.json", true, "описание запуска в корне читает проверка каталога, а запускает его только сборка из каталога"),
            ("Millida-Pack-Launch.json", false, "другое написание проверка не сверяет, а Windows всё равно откроет его как описание запуска"),
            ("config/millida-pack-launch.json", false, "вложенную копию никто не проверял; правило то же, что у overrides"),
            ("millida-settings.json", false, "в настройках сборки лежат JVM-флаги — это запуск чужого кода"),
            ("millida-content.json", false, "по адресам из этой записи «Починить» качает моды в mods/"),
            ("millida-local-meta.json", false, "служебная запись лаунчера о модах сборки"),
            ("millida-args.txt", false, "лишние аргументы запуска игры"),
            ("servers.dat.millida", false, "служебная копия списка серверов"),
            ("mods/millida-content.json", false, "служебный файл глубже корня всё равно служебный"),
            ("millida-content.json/x.jar", false, "папка со служебным именем уходит целиком"),
            ("mods/sodium.jar", true, "содержимое сборки не трогается"),
            ("millida.pack.json", true, "манифест сборки установщик читает после распаковки и убирает сам"),
        ];
        let base = std::env::temp_dir().join(format!("millida-pack-strip-{}", std::process::id()));
        for (i, (path, kept, why)) in cases.iter().enumerate() {
            let dir = base.join(i.to_string());
            let _ = std::fs::remove_dir_all(&dir);
            let file = dir.join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(&file, b"x").unwrap();
            strip_pack_service_files(&dir).expect("разбор распакованной сборки не должен падать на обычных файлах");
            assert_eq!(file.exists(), *kept, "«{path}»: {why}");
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    /// slug -> verdict. The slug arrives from a `millida://` link, which any web
    /// page can fire, and lands in an API path and a temp file name.
    #[test]
    fn slug_is_a_catalogue_address_and_nothing_else() {
        for good in ["lost-souls", "freshcraft-industry", "tlou", "dotg2"] {
            assert!(slug_ok(good), "«{good}» — обычный адрес карточки каталога");
        }
        for bad in ["", "../etc", "a/b", "Lost-Souls", "a b", &"x".repeat(81)] {
            assert!(!slug_ok(bad), "«{bad}» обязан отклоняться: он идёт в путь API и в имя файла");
        }
    }

    /// hash -> verdict. Without a hash the archive is unverified code, so an
    /// empty or short value must stop the install rather than pass silently.
    #[test]
    fn only_a_full_sha512_counts_as_a_hash() {
        assert!(sha512_ok(&"a".repeat(128)));
        assert!(!sha512_ok(&"a".repeat(127)), "обрезанный хеш — не хеш");
        assert!(!sha512_ok(""), "пустой хеш означает «проверять нечем»");
        assert!(!sha512_ok(&"z".repeat(128)), "не-hex значит, что в поле лежит не хеш");
    }

    /// settings -> sha512 in the launch-check body. The hash lets the server
    /// count the launch only for the bytes it ran on; a value the server would
    /// refuse must not cost the whole report.
    #[test]
    fn launch_check_carries_the_installed_archive_hash() {
        let hex = "ab".repeat(64);
        let cases: &[(Value, Option<&str>, &str)] = &[
            (serde_json::json!({ "catalogPackReviewSha512": hex }), Some(hex.as_str()), "хеш, с которым сверялся скачанный архив, уходит как есть"),
            (serde_json::json!({ "catalogPackReviewSha512": hex.to_uppercase() }), Some(hex.as_str()), "сервер сверяет строчный hex: регистр не должен ронять отчёт"),
            (serde_json::json!({}), None, "сборка, поставленная до этой версии лаунчера, хеша не помнит: отчёт уходит модератору без него"),
            (serde_json::json!({ "catalogPackReviewSha512": "" }), None, "обычная установка и обновление хеш не записывают"),
            (serde_json::json!({ "catalogPackReviewSha512": "ab".repeat(63) }), None, "обрезанный хеш сервер отклонил бы вместе со всем отчётом"),
            (serde_json::json!({ "catalogPackReviewSha512": 42 }), None, "файл настроек лежит у игрока на диске, в поле может оказаться что угодно"),
        ];
        for (settings, want, why) in cases {
            let body = launch_check_body(settings, true, "сессия 30 с");
            assert_eq!(body["sha512"].as_str(), *want, "{why}");
            assert_eq!(body["ok"], true, "{why}: итог запуска обязан дойти при любом хеше");
        }
    }

    /// api/manifest -> meta. The card is authoritative where it has a value:
    /// a wrong loader is fixed on the site, not by re-uploading the archive.
    #[test]
    fn card_wins_over_the_manifest_inside_the_archive() {
        let api = serde_json::json!({ "title": "Lost Souls", "version": "1.6.1", "game": "1.20.1", "loader": "forge", "loaderVersion": "47.4.0" });
        let local = serde_json::json!({ "loader": "fabric", "loaderVersion": "0.16.0", "game": "1.19.2" });
        let meta = meta_from(&api, Some(&local)).expect("карточка полная");
        assert_eq!(meta.loader, "forge");
        assert_eq!(meta.game, "1.20.1");
        assert_eq!(meta.loader_version, "47.4.0");

        let thin = serde_json::json!({ "title": "Lost Souls", "version": "1.6.1" });
        let meta = meta_from(&thin, Some(&local)).expect("манифест дополняет карточку");
        assert_eq!(meta.loader, "fabric", "чего нет в карточке, берётся из архива");
        assert_eq!(meta.game, "1.19.2");

        let broken = serde_json::json!({ "title": "X", "version": "1", "game": "1.20.1", "loader": "sponge" });
        assert!(meta_from(&broken, None).is_err(), "чужой загрузчик обязан остановить установку");
        let no_game = serde_json::json!({ "title": "X", "version": "1", "loader": "forge" });
        assert!(meta_from(&no_game, None).is_err(), "без версии игры профиль собрать не из чего");
    }

    /// api -> verdict. «custom» is a native game's loader and nothing else: on
    /// a Minecraft version it would build a profile no loader installs.
    #[test]
    fn a_native_game_installs_only_as_a_native_pair() {
        let cases: [(&str, &str, bool, &str); 2] = [
            ("native", "custom", true, "родная игра партнёра ставится"),
            ("1.20.1", "custom", false, "custom на версии Minecraft — не загрузчик"),
        ];
        for (game, loader, ok, why) in cases {
            let api = serde_json::json!({ "title": "PrisonRPG", "version": "1.0.0", "game": game, "loader": loader });
            assert_eq!(meta_from(&api, None).is_ok(), ok, "{why}");
        }
    }

    /// files -> verdict. A server-only pack must say so instead of installing
    /// the server half into a game folder.
    #[test]
    fn a_pack_without_a_client_half_refuses_to_install() {
        let ok = serde_json::json!({ "files": [{ "id": "abc1234567", "side": "client", "size": 10, "sha512": "a" }] });
        let (id, size, _) = client_file(&ok).expect("клиентская половина есть");
        assert_eq!(id, "abc1234567");
        assert_eq!(size, 10);

        let server_only = serde_json::json!({ "files": [{ "id": "abc1234567", "side": "server" }] });
        assert!(client_file(&server_only).is_err(), "серверную половину нельзя ставить как клиент");
        assert!(client_file(&serde_json::json!({ "files": [] })).is_err(), "пустой список файлов — не установка");
        let mixed = serde_json::json!({ "version": "2.1.3", "files": [
            { "id": "old", "side": "client", "version": "2.1.2" },
            { "id": "new", "side": "client", "version": "2.1.3" }
        ] });
        assert_eq!(client_file(&mixed).unwrap().0, "new", "the published version wins over API ordering");
    }

    /// error -> what the player reads. Before the switch the installed version
    /// is untouched, and the text has to say so; the key window and the cancel
    /// toast match their own markers and must get them unchanged.
    #[test]
    fn a_failed_update_says_the_old_version_is_still_there() {
        let cases: &[(&str, bool, &str)] = &[
            ("Не скачались файлы сборки: 502", true, "сбой сети до подмены: игроку важно знать, что играть можно"),
            ("Архив повреждён: bad zip.", true, "точка в конце причины не удваивается"),
            (CANCELLED, false, "отмену окно узнаёт по точному тексту"),
            ("pack-access: Подписка закончилась", false, "по маркеру открывается окно ключа, приписка испортила бы текст причины"),
        ];
        for (input, noted, why) in cases {
            let out = old_version_kept(input.to_string());
            assert_eq!(out.contains("Старая версия сборки на месте"), *noted, "«{input}»: {why}");
            assert!(out.starts_with(input.trim_end_matches('.')), "«{input}»: исходная причина обязана остаться в начале текста");
            assert!(!out.contains(".."), "«{input}»: {why}");
        }
    }

    /// link error -> key window or plain error. Only the service's own refusal
    /// may offer to buy a pack the player may already own.
    #[test]
    fn only_a_refusal_of_the_service_opens_the_key_window() {
        let cases: &[(bool, &str, bool, &str)] = &[
            (true, "Сборка доступна по подписке — оформите её в лаунчере или на millida.net", true, "отказ сервера по доступу"),
            (true, "http 403", true, "отказ без текста всё равно ответ сервера"),
            (true, "нет связи (operation timed out — сервер не ответил вовремя: проверь интернет и VPN)", false, "01.11 у игрока с доступом таймаут открыл окно покупки"),
            (true, "нет связи (failed to lookup address information — адрес сервера не определился: проверь DNS, VPN и антивирус)", false, "DNS не ответил — сервер доступа не проверял"),
            (true, "http 502", false, "шлюз упал — это не отказ"),
            (true, "http 429", false, "17.11 ограничитель частоты предлагал купить уже оплаченную сборку"),
            (true, CANCELLED, false, "отмену окно узнаёт по точному тексту"),
            (false, "http 403", false, "бесплатная сборка ключа не просит"),
        ];
        for (paid, input, keyed, why) in cases {
            let out = link_error(*paid, input.to_string());
            assert_eq!(out.starts_with(PACK_ACCESS_PREFIX), *keyed, "«{input}»: {why}");
            assert!(out.ends_with(input), "«{input}»: причина обязана дойти до игрока целиком");
        }
    }

    /// build folder -> side folders. Both sit next to the build, because the
    /// switch is two renames and a rename cannot cross disks, and both start
    /// with a dot, because the build list adopts every other folder as a build.
    #[test]
    fn update_folders_sit_beside_the_build_and_stay_out_of_the_list() {
        let pdir = std::env::temp_dir().join("profiles").join("Arcania");
        let (staged, previous) = update_side_dirs(&pdir).expect("у папки сборки есть имя и родитель");
        for side in [&staged, &previous] {
            assert_eq!(side.parent(), pdir.parent(), "{side:?}: подмена — это переименование, на другой диск оно не переносит");
            let name = side.file_name().unwrap().to_string_lossy().into_owned();
            assert!(name.starts_with('.'), "{side:?}: папку без точки список сборок подхватит как ещё одну сборку");
            assert!(name.ends_with("Arcania"), "{side:?}: у двух сборок не должно быть общей папки обновления");
        }
        assert_ne!(staged, previous, "новая и старая версии не могут делить одну папку");
    }

    /// source -> what is left in the builds folder. A half-copied pack must
    /// never be there under the build's name: the list adopts it and starts it.
    #[test]
    fn a_pack_is_placed_whole_or_not_at_all() {
        let base = std::env::temp_dir().join(format!("millida-pack-place-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let root = base.join("profiles");
        std::fs::create_dir_all(&root).unwrap();

        let src = base.join("unpacked");
        mark(&src.join("mods"), "jar");
        let dest = root.join("OneBlock");
        place_unpacked(&src, &dest).expect("целая распаковка обязана встать на место");
        assert_eq!(which(&dest.join("mods")).as_deref(), Some("jar"), "сборка на месте целиком");

        let gone = base.join("no-such-unpacked");
        let dest2 = root.join("OneBlock2");
        assert!(place_unpacked(&gone, &dest2).is_err(), "копировать нечего — это ошибка, а не пустая сборка");
        assert!(!dest2.exists(), "после неудачи папки сборки нет: иначе список подхватит её и запустит без модов");
        let staging = install_staging(&dest2).unwrap();
        assert!(!staging.exists(), "черновик копии тоже убран");
        assert!(
            staging.file_name().unwrap().to_string_lossy().starts_with('.'),
            "черновик с точкой в начале имени список сборок не подхватывает"
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    fn mark(dir: &Path, body: &str) {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join("which"), body).unwrap();
    }

    fn which(dir: &Path) -> Option<String> {
        std::fs::read_to_string(dir.join("which")).ok()
    }

    /// Folders left by a launcher closed mid-update -> the build after the next
    /// attempt. The next version is only ever a copy; the installed one holds
    /// the only copy of the player's worlds and is never the one that goes.
    #[test]
    fn a_cut_update_is_settled_without_losing_the_installed_version() {
        let base = std::env::temp_dir().join(format!("millida-pack-settle-{}", std::process::id()));
        type Case<'a> = (&'a [(&'a str, &'a str)], &'a str, &'a str);
        let cases: &[Case] = &[
            (&[("build", "old"), ("staged", "new")], "old", "недоделанная новая версия — копия, её можно убрать"),
            (&[("previous", "old")], "old", "обрыв между двумя переименованиями: старая версия возвращается на место"),
            (&[("build", "new"), ("previous", "old")], "new", "подмена прошла, не успела только уборка"),
        ];
        for (i, (layout, want, why)) in cases.iter().enumerate() {
            let root = base.join(i.to_string());
            let _ = std::fs::remove_dir_all(&root);
            let pdir = root.join("Build");
            let (staged, previous) = update_side_dirs(&pdir).unwrap();
            for (at, body) in layout.iter() {
                let dir = match *at {
                    "build" => &pdir,
                    "staged" => &staged,
                    _ => &previous,
                };
                mark(dir, body);
            }
            settle_interrupted_update(&pdir, &staged, &previous).expect(why);
            assert_eq!(which(&pdir).as_deref(), Some(*want), "{why}");
            assert!(!staged.exists() && !previous.exists(), "{why}: после разбора рядом со сборкой не остаётся лишних гигабайт");
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    /// The switch: the next version takes the folder and the installed one
    /// waits beside it; a switch that cannot finish puts the installed version
    /// back where it was.
    #[test]
    fn the_switch_puts_the_old_version_back_when_the_new_one_cannot_move_in() {
        let base = std::env::temp_dir().join(format!("millida-pack-swap-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let pdir = base.join("Build");
        let (staged, previous) = update_side_dirs(&pdir).unwrap();

        mark(&pdir, "old");
        mark(&staged, "new");
        swap_in(&pdir, &staged, &previous).expect("обе папки на месте — подмена обязана пройти");
        assert_eq!(which(&pdir).as_deref(), Some("new"), "после подмены в папке сборки новая версия");
        assert_eq!(which(&previous).as_deref(), Some("old"), "старая версия ждёт рядом, пока не записан список сборок");

        swap_back(&pdir, &staged, &previous).expect("откат, когда список сборок не записался");
        assert_eq!(which(&pdir).as_deref(), Some("old"), "откат возвращает игроку старую версию");

        let _ = std::fs::remove_dir_all(&staged);
        let err = swap_in(&pdir, &staged, &previous).expect_err("без новой версии подменять нечем");
        assert_eq!(which(&pdir).as_deref(), Some("old"), "неудачная подмена обязана вернуть старую версию на место");
        assert!(err.contains("Старая версия сборки на месте"), "игрок должен узнать, что играть можно: {err}");
        let _ = std::fs::remove_dir_all(&base);
    }
}
