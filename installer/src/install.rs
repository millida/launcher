// Downloads the launcher installer and runs it. Only talks to the hosts in the allow-list in manifest.rs
// (GitHub Releases and launcher-storage.millida.net). Plain GET requests, nothing about you is sent.
// The downloaded file runs only after the Millida signature check passes. Writes to its own work folder and deletes it at the end.
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::Command;
use std::time::Duration;

use base64::Engine as _;
use minisign_verify::{PublicKey, Signature};
use reqwest::blocking::{Client, Response};
use reqwest::header::{CONTENT_RANGE, LOCATION, RANGE};
use reqwest::StatusCode;

use crate::manifest::{self, Build};

const MAX_MANIFEST_BYTES: u64 = 64 * 1024;

const MAX_INSTALLER_BYTES: u64 = 1024 * 1024 * 1024;
const STALE_AFTER: Duration = Duration::from_secs(3600);
const MAX_REDIRECTS: usize = 5;
/// Reading and checking the file takes well under a second; an antivirus that holds the fresh file
/// for its own scan can stall the read for minutes. Past this the player gets a reason, not a spinner.
const VERIFY_LIMIT: Duration = Duration::from_secs(120);
/// How long the silent NSIS setup may run. It takes seconds; the same antivirus scan can stretch it.
const SETUP_LIMIT: Duration = Duration::from_secs(900);
const DOWNLOAD_ATTEMPTS: usize = 3;

const PARALLEL_PARTS: u64 = 4;
const PARALLEL_MIN_BYTES: u64 = 4 * 1024 * 1024;
const PART_BUFFER: usize = 256 * 1024;

/// Not %TEMP%: that path comes from TMP/TEMP in the environment, and whoever
/// starts the stub (a browser, a messenger) controls it — a world-writable
/// folder there would let a neighbour swap the installer between the signature
/// check and the launch. %LOCALAPPDATA% is ours, and rules that forbid running
/// executables out of %TEMP% do not fire on it either.
#[cfg(windows)]
fn base_dir() -> PathBuf {
    match std::env::var_os("LOCALAPPDATA") {
        Some(local) if !local.is_empty() => PathBuf::from(local).join("Millida").join("setup"),
        _ => std::env::temp_dir(),
    }
}

/// Same reasoning as on Windows, and /tmp is the worse case of it: shared by
/// every account on the machine.
#[cfg(unix)]
fn base_dir() -> PathBuf {
    let home = home_dir().ok();
    #[cfg(target_os = "macos")]
    let dir = home.map(|h| h.join("Library").join("Caches").join("Millida").join("setup"));
    #[cfg(not(target_os = "macos"))]
    let dir = std::env::var_os("XDG_CACHE_HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| home.map(|h| h.join(".cache")))
        .map(|cache| cache.join("millida").join("setup"));
    dir.unwrap_or_else(std::env::temp_dir)
}

#[cfg(unix)]
pub fn home_dir() -> Result<PathBuf, String> {
    std::env::var_os("HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "не найдена домашняя папка: переменная HOME пуста".to_string())
}

/// The file the manifest points at for this platform: an NSIS installer, an
/// AppImage or a packed .app.
#[cfg(windows)]
pub const PAYLOAD_NAME: &str = "millida-launcher-setup.exe";
#[cfg(target_os = "linux")]
pub const PAYLOAD_NAME: &str = "millida-launcher.AppImage";
#[cfg(target_os = "macos")]
pub const PAYLOAD_NAME: &str = "millida-launcher.app.tar.gz";

/// Removes the working directory on every path out, including the error ones:
/// a half-downloaded installer left behind is what an antivirus reports.
pub struct Workspace(PathBuf);

impl Workspace {
    pub fn create() -> Result<Self, String> {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = base_dir().join(format!("{}{}", own_prefix(), seq));
        // Deletes only our own work folder millida-setup-<process id> inside the installer directory.
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).map_err(|e| format!("не создать рабочую папку: {}", e))?;
        Ok(Self(dir))
    }

    pub fn file(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn own_prefix() -> String {
    format!("millida-setup-{}-", std::process::id())
}

/// Closing the window kills the process before Drop runs, so leftovers from an
/// aborted run are swept on the next start rather than trusted to unwinding.
pub fn sweep_stale() {
    let Ok(entries) = std::fs::read_dir(base_dir()) else {
        return;
    };
    let mine = own_prefix();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("millida-setup-") || name.starts_with(&mine) {
            continue;
        }
        // The folder is shared by every session of one user, the mutex is not:
        // a fresh folder may belong to a live installer in another session.
        let fresh = entry
            .metadata()
            .and_then(|m| m.modified())
            .map(|t| t.elapsed().map(|age| age < STALE_AFTER).unwrap_or(true))
            .unwrap_or(false);
        if !fresh {
            // Deletes old millida-setup-* folders left by interrupted runs. Folders with other names are left alone.
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// The lock a second copy trips over: two installers would race over the same
/// working files and hand the same app to two unpackers at once.
#[cfg(unix)]
pub struct Lock(PathBuf);

#[cfg(unix)]
impl Drop for Lock {
    fn drop(&mut self) {
        // Removes our own lock file setup.lock.
        let _ = std::fs::remove_file(&self.0);
    }
}

#[cfg(unix)]
pub enum Instance {
    Held(#[allow(dead_code)] Lock),
    AlreadyRunning,
    Unknown,
}

/// A lock file that could not be taken at all is not a second copy: refusing to
/// start there would look like the installer doing nothing.
#[cfg(unix)]
pub fn single_instance() -> Instance {
    let dir = base_dir();
    if std::fs::create_dir_all(&dir).is_err() {
        return Instance::Unknown;
    }
    let path = dir.join("setup.lock");
    for _ in 0..2 {
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(_) => return Instance::Held(Lock(path)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                // A killed run leaves the file behind, and only a fresh one
                // really means another installer is working right now.
                let fresh = std::fs::metadata(&path)
                    .and_then(|meta| meta.modified())
                    .map(|time| time.elapsed().map(|age| age < STALE_AFTER).unwrap_or(true))
                    .unwrap_or(true);
                if fresh {
                    return Instance::AlreadyRunning;
                }
                if std::fs::remove_file(&path).is_err() {
                    return Instance::Unknown;
                }
            }
            Err(_) => return Instance::Unknown,
        }
    }
    Instance::Unknown
}

// HTTP client: User-Agent MillidaLauncherSetup/1, no cookies, no logins. Redirects are off, we follow them ourselves.
pub fn client() -> Result<Client, String> {
    Client::builder()
        .user_agent("MillidaLauncherSetup/1")
        .connect_timeout(Duration::from_secs(15))
        // The blocking client only has a whole-request timeout, and its default
        // of 30 seconds would not cover half the installer. Generous enough for
        // a slow mobile connection.
        .timeout(Duration::from_secs(7200))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("не поднять сетевой клиент: {}", e))
}

/// reqwest's Display stops at "error sending request"; the reason that tells a
/// certificate swap from a reset or a DNS failure lives further down source().
fn network_error(e: &(dyn std::error::Error + 'static)) -> String {
    let mut parts = vec![e.to_string()];
    let mut cause = e.source();
    while let Some(next) = cause {
        let text = next.to_string();
        if !parts.iter().any(|seen| seen.contains(&text)) {
            parts.push(text);
        }
        cause = next.source();
    }
    let detail = parts.join(": ");
    let low = detail.to_lowercase();
    let hint = if low.contains("certificate") || low.contains("tls") || low.contains("handshake") {
        " — соединение подменяет антивирус или прокси: отключите проверку HTTPS/SSL или добавьте установщик в исключения"
    } else if low.contains("dns") || low.contains("lookup") || low.contains("resolve") {
        " — адрес сервера не определился: проверьте DNS, VPN и антивирус"
    } else if low.contains("timed out") || low.contains("timeout") {
        " — сервер не ответил вовремя: проверьте интернет и VPN"
    } else if low.contains("connect") || low.contains("reset") || low.contains("refused") {
        " — соединение не установилось: проверьте брандмауэр, VPN и антивирус"
    } else {
        ""
    };
    format!("{}{}", detail, hint)
}

/// Redirects are followed by hand so that every hop, not just the first, is
/// checked against the host list.
fn fetch(client: &Client, url: &str, limit: u64, fresh: bool) -> Result<Response, String> {
    fetch_range(client, url, limit, fresh, None).map(|(response, _)| response)
}

/// Returns the response and the URL it finally came from, so a parallel
/// download can reuse the already-checked address instead of walking the
/// redirect chain again for every part.
fn fetch_range(
    client: &Client,
    url: &str,
    limit: u64,
    fresh: bool,
    range: Option<(u64, u64)>,
) -> Result<(Response, url::Url), String> {
    let mut current = manifest::check_url(url)?;
    for _ in 0..=MAX_REDIRECTS {
        let mut request = client.get(current.clone());
        if fresh {
            request = request.header("Cache-Control", "no-cache");
        }
        if let Some((from, to)) = range {
            request = request.header(RANGE, format!("bytes={}-{}", from, to));
        }
        // The request goes to an already checked address. Only the Cache-Control and Range headers are set, nothing about the user.
        let response = request
            .send()
            .map_err(|e| format!("не достучаться до {}: {}", current, network_error(&e.without_url())))?;
        let status = response.status();
        if status.is_redirection() {
            let target = response
                .headers()
                .get(LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| format!("сервер перенаправил без адреса: {}", current))?;
            current = next_hop(&current, target)?;
            continue;
        }
        if !status.is_success() {
            return Err(format!("сервер ответил {} на {}", status.as_u16(), current));
        }
        if range.is_none() && response.content_length().is_some_and(|len| len > limit) {
            return Err(format!("файл больше допустимого: {}", current));
        }
        return Ok((response, current));
    }
    Err("слишком много перенаправлений".into())
}

/// Asks for one byte to learn the size and whether the server serves ranges at
/// all — a HEAD would be cheaper, but caches in front of the storage answer it
/// inconsistently.
fn probe(client: &Client, url: &str) -> Option<(url::Url, u64)> {
    let (response, resolved) = fetch_range(client, url, MAX_INSTALLER_BYTES, false, Some((0, 0))).ok()?;
    if response.status() != StatusCode::PARTIAL_CONTENT {
        return None;
    }
    let total: u64 = response
        .headers()
        .get(CONTENT_RANGE)?
        .to_str()
        .ok()?
        .rsplit('/')
        .next()?
        .trim()
        .parse()
        .ok()?;
    if total == 0 || total > MAX_INSTALLER_BYTES {
        return None;
    }
    Some((resolved, total))
}

/// Split out because this is the security-critical half of following a
/// redirect: a protocol-relative or absolute Location must land back on the
/// host list, not just the first URL of the chain.
fn next_hop(current: &url::Url, location: &str) -> Result<url::Url, String> {
    let next = current
        .join(location)
        .map_err(|_| format!("непонятный адрес перенаправления: {}", location))?;
    manifest::check_url(next.as_str())
}

// Version list: try the URLs from MANIFEST_URLS one by one, read at most 64 KB of the answer.
pub fn fetch_build(client: &Client) -> Result<Build, String> {
    first_valid_manifest(manifest::MANIFEST_URLS, |url| {
        let mut body = String::new();
        fetch(client, url, MAX_MANIFEST_BYTES, true)?
            .take(MAX_MANIFEST_BYTES)
            .read_to_string(&mut body)
            .map_err(|e| format!("не прочитать ответ {}: {}", url, network_error(&e)))?;
        Ok(body)
    })
}

fn first_valid_manifest(urls: &[&str], mut read: impl FnMut(&str) -> Result<String, String>) -> Result<Build, String> {
    let mut failures: Vec<String> = Vec::new();
    for url in urls {
        let attempt = read(url).and_then(|body| manifest::parse(&body));
        match attempt {
            Ok(build) => return Ok(build),
            // Every reason, not just the last one: the first is usually the
            // real cause and the last one is about the fallback mirror.
            Err(e) => failures.push(format!("{}: {}", url.split('?').next().unwrap_or(url), e)),
        }
    }
    Err(if failures.is_empty() { "нет ни одного источника".into() } else { failures.join("; ") })
}

/// The build from its main source, then from the mirror. A file counts only
/// once its signature checks out, so a source that serves other bytes is just a
/// failed source.
pub fn download_verified(
    client: &Client,
    build: &Build,
    dest: &Path,
    mut report: impl FnMut(u64, Option<u64>),
    mut on_verify: impl FnMut(),
) -> Result<(), String> {
    let mut failures: Vec<String> = Vec::new();
    for url in std::iter::once(&build.url).chain(build.mirror.iter()) {
        let checked = download(client, url, dest, &mut report).and_then(|()| {
            on_verify();
            verify_within(dest, &build.signature, VERIFY_LIMIT)
        });
        match checked {
            Ok(()) => return Ok(()),
            Err(e) => {
                // The file failed the signature check or the download is incomplete: delete it.
                let _ = std::fs::remove_file(dest);
                failures.push(format!("{}: {}", url.split('?').next().unwrap_or(url), e));
            }
        }
    }
    Err(failures.join("; "))
}

pub fn download(
    client: &Client,
    url: &str,
    dest: &Path,
    mut report: impl FnMut(u64, Option<u64>),
) -> Result<(), String> {
    // The fast path is tried once: either it finishes in seconds, or the server
    // serves no ranges and the plain sequential download takes over with its own
    // retries.
    if let Some((resolved, total)) = probe(client, url).filter(|(_, total)| *total >= PARALLEL_MIN_BYTES) {
        match download_parts(client, &resolved, dest, total, &mut report) {
            Ok(()) => return Ok(()),
            Err(_) => {
                let _ = std::fs::remove_file(dest);
            }
        }
    }
    let mut last = String::new();
    for attempt in 1..=DOWNLOAD_ATTEMPTS {
        match download_once(client, url, dest, &mut report) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last = e;
                let _ = std::fs::remove_file(dest);
                if attempt < DOWNLOAD_ATTEMPTS {
                    std::thread::sleep(Duration::from_secs(2));
                }
            }
        }
    }
    Err(last)
}

#[cfg(windows)]
fn write_at(file: &File, buffer: &[u8], offset: u64) -> std::io::Result<usize> {
    use std::os::windows::fs::FileExt;
    file.seek_write(buffer, offset)
}

#[cfg(not(windows))]
fn write_at(file: &File, buffer: &[u8], offset: u64) -> std::io::Result<usize> {
    use std::os::unix::fs::FileExt;
    file.write_at(buffer, offset)
}

fn download_parts(
    client: &Client,
    url: &url::Url,
    dest: &Path,
    total: u64,
    report: &mut impl FnMut(u64, Option<u64>),
) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};

    let file = File::create(dest).map_err(|e| format!("не создать файл установщика: {}", e))?;
    file.set_len(total).map_err(|e| format!("не разметить файл установщика: {}", e))?;

    let chunk = total.div_ceil(PARALLEL_PARTS);
    let done = AtomicU64::new(0);
    let finished = AtomicUsize::new(0);
    let failures: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
    let parts = (0..PARALLEL_PARTS)
        .map(|index| (index * chunk, ((index + 1) * chunk).min(total) - 1))
        .filter(|(from, to)| from <= to)
        .collect::<Vec<_>>();

    std::thread::scope(|scope| {
        for (from, to) in &parts {
            let (from, to) = (*from, *to);
            let (file, done, finished, failures) = (&file, &done, &finished, &failures);
            scope.spawn(move || {
                // Counted even on a panic: otherwise the reporting loop below
                // would wait forever for a thread that is already gone.
                struct Tally<'a>(&'a AtomicUsize);
                impl Drop for Tally<'_> {
                    fn drop(&mut self) {
                        self.0.fetch_add(1, Ordering::Release);
                    }
                }
                let _tally = Tally(finished);
                if let Err(e) = fetch_part(client, url, file, from, to, done) {
                    if let Ok(mut list) = failures.lock() {
                        list.push(e);
                    }
                }
            });
        }
        while finished.load(Ordering::Acquire) < parts.len() {
            report(done.load(Ordering::Relaxed), Some(total));
            std::thread::sleep(Duration::from_millis(100));
        }
    });

    if let Some(reason) = failures.lock().ok().and_then(|list| list.first().cloned()) {
        return Err(reason);
    }
    let written = done.load(Ordering::Relaxed);
    if written != total {
        return Err(format!("скачано {} байт из {}", written, total));
    }
    report(total, Some(total));
    Ok(())
}

fn fetch_part(
    client: &Client,
    url: &url::Url,
    file: &File,
    from: u64,
    to: u64,
    done: &std::sync::atomic::AtomicU64,
) -> Result<(), String> {
    use std::sync::atomic::Ordering;

    let (mut response, _) = fetch_range(client, url.as_str(), MAX_INSTALLER_BYTES, false, Some((from, to)))?;
    if response.status() != StatusCode::PARTIAL_CONTENT {
        return Err("сервер перестал отдавать файл по частям".into());
    }
    let mut buffer = vec![0u8; PART_BUFFER];
    let mut offset = from;
    loop {
        let read = response.read(&mut buffer).map_err(|e| format!("загрузка оборвалась: {}", network_error(&e)))?;
        if read == 0 {
            break;
        }
        if offset + read as u64 > to + 1 {
            return Err("сервер прислал больше запрошенного".into());
        }
        let written = write_at(file, &buffer[..read], offset).map_err(|e| format!("не записать файл установщика: {}", e))?;
        if written != read {
            return Err("файл записался не полностью".into());
        }
        offset += read as u64;
        done.fetch_add(read as u64, Ordering::Relaxed);
    }
    if offset != to + 1 {
        return Err("часть файла пришла не целиком".into());
    }
    Ok(())
}

fn download_once(
    client: &Client,
    url: &str,
    dest: &Path,
    report: &mut impl FnMut(u64, Option<u64>),
) -> Result<(), String> {
    let mut response = fetch(client, url, MAX_INSTALLER_BYTES, false)?;
    let total = response.content_length();
    let mut file = File::create(dest).map_err(|e| format!("не создать файл установщика: {}", e))?;
    let mut buffer = vec![0u8; 64 * 1024];
    let mut done: u64 = 0;
    loop {
        let read = response
            .read(&mut buffer)
            .map_err(|e| format!("загрузка оборвалась: {}", network_error(&e)))?;
        if read == 0 {
            break;
        }
        done += read as u64;
        if done > MAX_INSTALLER_BYTES {
            return Err("установщик оказался больше допустимого".into());
        }
        file.write_all(&buffer[..read])
            .map_err(|e| format!("не записать файл установщика: {}", e))?;
        report(done, total);
    }
    file.flush().map_err(|e| format!("не записать файл установщика: {}", e))?;
    if total.is_some_and(|len| len != done) {
        return Err("загрузка оборвалась на середине".into());
    }
    Ok(())
}

// The key and the signature come as base64. It is the minisign signature text, not hidden data.
fn decode_text(value: &str) -> Result<String, String> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(value.trim())
        .map_err(|e| format!("не разобрать base64: {}", e))?;
    String::from_utf8(raw).map_err(|e| e.to_string())
}

fn open_locked(file: &Path) -> std::io::Result<File> {
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 1;
        // An antivirus that scans the fresh file holds it open for writing for a moment (os error 32
        // or 33): wait it out instead of failing the install.
        let mut waited = 0;
        loop {
            match std::fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(file) {
                Err(e) if matches!(e.raw_os_error(), Some(32) | Some(33)) && waited < 60 => {
                    waited += 1;
                    std::thread::sleep(Duration::from_millis(500));
                }
                other => return other,
            }
        }
    }
    #[cfg(not(windows))]
    {
        File::open(file)
    }
}

/// Reads through a handle opened with writes and deletes denied, so the bytes
/// checked are the bytes on disk at that moment. The handle is closed before the
/// launch on purpose: holding it sends the antivirus check of the new file down
/// a slow path and turns a three-second install into a four-minute one.
// Signature check: the public key from manifest.rs against the file. If it does not match, the installer does not run.
pub fn verify(file: &Path, signature: &str) -> Result<(), String> {
    let mut handle = open_locked(file).map_err(|e| format!("не открыть скачанный установщик: {}", e))?;
    let key = PublicKey::decode(decode_text(manifest::PUBKEY)?.trim())
        .map_err(|e| format!("ключ обновлений не разобран: {}", e))?;
    let signature = Signature::decode(decode_text(signature)?.trim())
        .map_err(|e| format!("подпись установщика не разобрана: {}", e))?;
    let mut bytes = Vec::new();
    handle.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    key.verify(&bytes, &signature, true)
        .map_err(|_| "подпись установщика не сошлась".to_string())
}

/// Runs `work` on its own thread and gives up waiting after `limit`. A read held by an antivirus
/// scan never returns on its own, and the installer window would say "checking" for ever.
fn within<T: Send + 'static>(limit: Duration, work: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(work());
    });
    rx.recv_timeout(limit).ok()
}

/// The signature check with a time limit and a reason in words when it runs out.
pub fn verify_within(file: &Path, signature: &str, limit: Duration) -> Result<(), String> {
    let (file, signature) = (file.to_path_buf(), signature.to_string());
    within(limit, move || verify(&file, &signature)).unwrap_or_else(|| {
        Err(format!(
            "проверка подписи не закончилась за {} с. Обычно файл держит антивирус (VBA32 и другие): \
             добавьте Millida Launcher и папку %TEMP% в исключения или отключите его на минуту и запустите установщик снова",
            limit.as_secs()
        ))
    })
}

/// /S installs without questions, /R starts the launcher afterwards. The NSIS
/// bundle is built in currentUser mode, so neither step asks for administrator
/// rights — with a per-machine bundle a silent install would fail silently.
#[cfg(windows)]
pub fn run_installer(file: &Path, cwd: &Path) -> Result<(), String> {
    // Runs the downloaded NSIS installer with /S (silent) and /R (open the launcher after). Only a file with a valid signature gets here.
    let mut child = Command::new(file)
        .args(["/S", "/R"])
        // Otherwise the child inherits the Downloads folder, where any site can
        // drop a dll under a name the installer looks for.
        .current_dir(cwd)
        .spawn()
        .map_err(|e| format!("установщик не запустился: {}", e))?;
    let started = std::time::Instant::now();
    let status = loop {
        match child.try_wait().map_err(|e| format!("установщик не отвечает: {}", e))? {
            Some(status) => break status,
            // Not killed: it may be halfway through copying files. The player is told why the window ends.
            None if started.elapsed() > SETUP_LIMIT => {
                return Err(format!(
                    "установка не закончилась за {} мин. Скорее всего антивирус проверяет файлы: дождитесь его или добавьте Millida Launcher в исключения и запустите установщик снова",
                    SETUP_LIMIT.as_secs() / 60
                ));
            }
            None => std::thread::sleep(Duration::from_millis(250)),
        }
    };
    match status.code() {
        Some(0) => Ok(()),
        Some(code) => Err(format!("установщик завершился с кодом {}", code)),
        None => Err("установщик был прерван".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stuck_check_ends_with_a_reason_instead_of_hanging() {
        let started = std::time::Instant::now();
        let out = within(Duration::from_millis(100), || {
            std::thread::sleep(Duration::from_secs(5));
        });
        assert!(out.is_none(), "работа дольше лимита обязана вернуть None");
        assert!(started.elapsed() < Duration::from_secs(2), "ожидание не длиннее лимита");
        assert_eq!(within(Duration::from_secs(5), || 7), Some(7), "быстрая работа возвращает результат");
    }

    #[test]
    fn manifest_failures_continue_to_a_valid_source() {
        let urls = ["https://github.com/millida/launcher/releases/latest/download/latest.json", "https://launcher-storage.millida.net/v2/install.json", "https://launcher-storage.millida.net/v2/latest.json"];
        let doc = format!(r#"{{"version":"2.0.300","platforms":{{"{}":{{"url":"https://launcher-storage.millida.net/setup.exe","signature":"c2ln"}}}}}}"#, manifest::PLATFORM_KEY);
        let mut seen = Vec::new();
        let build = first_valid_manifest(&urls, |url| {
            seen.push(url.to_string());
            if url.contains("github.com") { Err("connection reset".into()) }
            else if url.contains("install.json") { Err("server answered 403".into()) }
            else { Ok(doc.clone()) }
        }).expect("a failed mirror must not block a later valid manifest");
        assert_eq!(build.version, "2.0.300");
        assert_eq!(seen.len(), 3);
        let failed = first_valid_manifest(&urls[..2], |_| Err("server answered 401".into())).unwrap_err();
        assert!(failed.contains("github.com") && failed.contains("install.json") && failed.contains("401"));
    }

    /// Sabotage check: if next_hop stops checking the host, this is the case
    /// that fails.
    #[test]
    fn redirect_verdicts() {
        let start = url::Url::parse("https://launcher-storage.millida.net/1.0.9/x/a-setup.exe").expect("адрес");
        let cases: &[(&str, bool)] = &[
            ("/1.0.9/y/b-setup.exe", true),
            ("b-setup.exe", true),
            ("https://launcher-storage.millida.net/other.exe", true),
            ("https://millida.net/launcher/other.exe", true),
            ("https://millida.net/uploads/other.exe", false),
            ("//evil.example/x.exe", false),
            ("http://launcher-storage.millida.net/x.exe", false),
            ("https://evil.example/x.exe", false),
            ("javascript:alert(1)", false),
            ("file:///C:/x.exe", false),
        ];
        for (location, expected) in cases {
            assert_eq!(
                next_hop(&start, location).is_ok(),
                *expected,
                "перенаправление на {} должно было быть {}: проверяется каждый шаг цепочки, а не только первый адрес",
                location,
                if *expected { "принято" } else { "отклонено" }
            );
        }
    }

    #[derive(Debug)]
    struct Layer(&'static str, Option<Box<Layer>>);

    impl std::fmt::Display for Layer {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(self.0)
        }
    }

    impl std::error::Error for Layer {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            self.1.as_deref().map(|inner| inner as &(dyn std::error::Error + 'static))
        }
    }

    fn chain(texts: &[&'static str]) -> Layer {
        texts.iter().rev().fold(None, |inner, text| Some(Layer(text, inner.map(Box::new)))).expect("цепочка")
    }

    /// Sabotage check: drop the source() walk and every case loses its cause.
    #[test]
    fn network_error_keeps_the_cause() {
        let cases: &[(&[&'static str], &str, &str)] = &[
            (&["error sending request", "client error (Connect)", "invalid peer certificate: UnknownIssuer"], "UnknownIssuer", "антивирус"),
            (&["error sending request", "client error (Connect)", "dns error", "No such host is known. (os error 11001)"], "11001", "DNS"),
            (&["error sending request", "client error (Connect)", "tcp connect error", "An existing connection was forcibly closed by the remote host. (os error 10054)"], "10054", "брандмауэр"),
            (&["error decoding response body", "operation timed out"], "timed out", "не ответил"),
        ];
        for (layers, cause, hint) in cases {
            let text = network_error(&chain(layers));
            assert!(
                text.contains(cause) && text.contains(hint),
                "в тексте ошибки «{}» нет причины «{}» или подсказки «{}»: без них пользователь видит только «error sending request» и не знает, что чинить",
                text,
                cause,
                hint
            );
        }
    }

    #[test]
    fn embedded_key_is_readable() {
        let text = decode_text(manifest::PUBKEY).expect("ключ обязан быть base64");
        assert!(
            PublicKey::decode(text.trim()).is_ok(),
            "вшитый ключ обязан читаться minisign: он единственный, и подменить его обновлением нельзя"
        );
    }

    #[test]
    fn verify_rejects_garbage_signature() {
        let dir = Workspace::create().expect("рабочая папка");
        let file = dir.file("probe.bin");
        std::fs::write(&file, b"payload").expect("файл");
        assert!(
            verify(&file, "bm9wZQ==").is_err(),
            "мусор вместо подписи обязан отклоняться: иначе стаб запустит любой скачанный файл"
        );
    }

    /// Pins the one thing unit tests cannot: that the artifact the release
    /// pipeline publishes really validates against the key baked into the stub.
    /// The stub cannot be fixed by an update, so a mismatch here is fatal.
    #[test]
    #[ignore = "goes over the network: run by hand"]
    fn live_build_matches_embedded_key() {
        let client = client().expect("сетевой клиент");
        let build = fetch_build(&client).expect("боевой манифест обязан читаться");
        let dir = Workspace::create().expect("рабочая папка");
        let file = dir.file("live-setup.exe");
        download(&client, &build.url, &file, |_, _| {}).expect("боевой установщик обязан скачиваться");
        verify(&file, &build.signature)
            .expect("подпись боевого установщика обязана сходиться с вшитым ключом");
    }

    #[test]
    fn workspace_removes_itself() {
        let path = {
            let dir = Workspace::create().expect("рабочая папка");
            std::fs::write(dir.file("probe.bin"), b"x").expect("файл");
            dir.0.clone()
        };
        assert!(!path.exists(), "рабочая папка обязана убираться и на путях ошибок");
    }
}
