// Launch of a catalog modpack by its own description millida-pack-launch.json (main class, library list, JVM flags).
// The description is read only for a modpack the core installed from the Millida catalog (registry in catalog_pack.rs). For foreign archives
// and imports it is ignored. Paths in it must be inside the modpack folder, JVM flags go through a filter of forbidden ones.
// The paid modpack key is taken from the Millida API at every launch (a copy is cached on disk for a week in case the server is down).
use crate::engine::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

/// A catalogue pack that brings its own game.
///
/// Ordinary builds are assembled here: the launcher downloads vanilla, adds a
/// loader and puts mods next to them. A protected pack cannot be assembled that
/// way — it ships its own `libraries`, its own `minecraft.jar`, its own assets,
/// and its mods are loaded by name from those libraries, not from `mods/`.
/// Rebuilding such a pack from parts produces a folder that looks right and
/// starts without most of the content.
///
/// So the pack describes its own launch, and the launcher runs that description
/// instead of building one. The description is a file inside the pack, written
/// when the pack is packed, and everything it names must live inside the pack
/// folder: it decides a command line, and a path leading out of the folder
/// would be arbitrary code from an archive someone else prepared.
pub const PACK_LAUNCH_FILE: &str = "millida-pack-launch.json";

const MAX_ENTRIES: usize = 4000;
const MAX_GAME_ARGS: usize = 64;
const MAX_ARG_LEN: usize = 512;
const NATIVE_EXTENSIONS: &[&str] = &["dll", "so", "dylib", "jnilib"];
/// Module flags whose value is the next token. Their values only widen access
/// between modules already loaded; the module path itself is never one of them.
const PACK_MODULE_FLAGS: &[&str] = &["--add-modules", "--add-opens", "--add-exports", "--add-reads"];

#[derive(Clone)]
pub struct PackLaunch {
    /// Catalogue address — the pack asks the API for its launch token by it.
    pub slug: String,
    pub main_class: String,
    pub asset_index: String,
    /// Assets of the pack itself: it ships its own copy and its index is not
    /// the one our shared store holds.
    pub assets_dir: String,
    pub natives_dir: String,
    /// Folders and jars, in the order they must appear on the classpath.
    pub class_path: Vec<String>,
    /// Folders and jars for `-p`. NeoForge 1.20.2+ starts through
    /// BootstrapLauncher, which needs its own jars as named modules; the
    /// player-facing filter refuses a module path, so the pack names it here
    /// and every entry is held inside the pack folder like the classpath.
    pub module_path: Vec<String>,
    pub jvm_args: Vec<String>,
    /// Arguments after the main class. Empty means the modern set; a pack on
    /// an old version brings its own (1.7.10 wants `--userProperties` and a
    /// `--tweakClass`, and rejects `--versionType`).
    pub game_args: Vec<String>,
    /// Vanilla version whose assets the pack uses from the shared store
    /// instead of shipping its own copy.
    pub vanilla_assets: String,
    pub java_major: u64,
    pub min_ram_mb: u32,
    pub max_ram_mb: u32,
    /// The pack refuses to start without a signature issued to the account.
    pub needs_token: bool,
}


/// Флаги, которые общий фильтр JVM режет (игроку их ставить нельзя), но
/// которые нужны конкретным сборкам каталога — строго с этим значением.
/// Загрузчик RetroFuturaBootstrap (lwjgl3ify, 1.7.10 на Java 21): его класс
/// лежит в jar-ах самой сборки, а моды сборки и так исполняют свой код, так
/// что лишнего доступа он не даёт.
// The only exception to the filter: one RetroFuturaBootstrap loader flag, and only with this value.
const PACK_JVM_EXACT: &[&str] = &["-Djava.system.class.loader=com.gtnewhorizons.retrofuturabootstrap.RfbSystemClassLoader"];

fn text(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or("").trim().to_string()
}

fn list(v: &Value, key: &str) -> Vec<String> {
    v[key]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default()
}

/// The pack's JVM flags through the player filter, except that a module flag
/// keeps the value written after it as a separate token, the way NeoForge's
/// own version json spells them. A value that looks like a flag or an
/// argument file drops the pair.
fn pack_jvm_args(raw: Vec<String>) -> Vec<String> {
    let mut out = Vec::with_capacity(raw.len());
    let mut it = raw.into_iter().peekable();
    while let Some(a) = it.next() {
        // Module flags pass only as a "flag and value" pair. A value that looks like a flag or like @file is dropped.
        if PACK_MODULE_FLAGS.contains(&a.to_ascii_lowercase().as_str()) {
            if let Some(value) = it.next_if(|v| !v.is_empty() && !v.starts_with('-') && !v.starts_with('@')) {
                out.push(a);
                out.push(value);
            }
        } else if jvm_arg_allowed(&a) || PACK_JVM_EXACT.contains(&a.as_str()) {
            out.push(a);
        }
    }
    out
}

const FIRST_THREAD: &str = "-XstartOnFirstThread";

/// GLFW on macOS refuses to open a window unless the JVM runs the game on the
/// first thread, and a pack author on Windows never sees that crash, so the
/// flag must not depend on the pack remembering `jvmArgsByPlatform`. Java 17+
/// means LWJGL 3; an old LWJGL 2 pack on Java 8 does not want the flag.
fn with_first_thread(mut args: Vec<String>, os: &str, java_major: u64) -> Vec<String> {
    if os == "macos" && java_major >= 17 && !args.iter().any(|a| a == FIRST_THREAD) {
        args.push(FIRST_THREAD.to_string());
    }
    args
}

/// Reads the description a pack shipped with. Absent file = ordinary build.
pub fn pack_launch_spec(profile: &str) -> Option<PackLaunch> {
    let raw = std::fs::read(profile_dir(profile).join(PACK_LAUNCH_FILE)).ok()?;
    let v: Value = serde_json::from_slice(&raw).ok()?;
    parse_pack_launch(&v)
}

/// The running system as the pack's per-platform tables spell it.
pub(super) fn platform_os_arch() -> (&'static str, &'static str) {
    let key = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x86_64" };
    (key, arch)
}

/// Key of the running system in the pack's per-platform tables.
fn platform_keys() -> [String; 2] {
    let (key, arch) = platform_os_arch();
    [format!("{}-{}", key, arch), key.to_string()]
}

fn for_platform<'a>(v: &'a Value, table: &str) -> Option<&'a Value> {
    platform_keys().into_iter().find_map(|k| v[table].get(k.as_str()).filter(|x| !x.is_null()))
}

fn class_name_ok(name: &str) -> bool {
    !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '$' || c == '_')
}

/// Game arguments come from someone else's archive, but they only reach the
/// game's own option parser after the main class: they cannot change what the
/// JVM loads. Still, a broken list means a broken launch, so it is refused
/// whole rather than trimmed into a different command.
pub(super) fn game_args(v: &Value) -> Option<Vec<String>> {
    let Some(raw) = v["gameArgs"].as_array() else { return Some(Vec::new()) };
    if raw.len() > MAX_GAME_ARGS {
        return None;
    }
    raw.iter()
        .map(|x| {
            let s = x.as_str()?;
            (!s.is_empty() && s.len() <= MAX_ARG_LEN && !s.chars().any(|c| c.is_control())).then(|| s.to_string())
        })
        .collect()
}

pub fn parse_pack_launch(v: &Value) -> Option<PackLaunch> {
    // a native game has a launch of its own and never runs through the JVM
    if is_native_manifest(v) {
        return None;
    }
    let main_class = text(v, "mainClass");
    if !class_name_ok(&main_class) {
        return None;
    }
    let game_args = game_args(v)?;
    let vanilla_assets = text(v, "vanillaAssets");
    if !vanilla_assets.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')) {
        return None;
    }
    let platform_jvm: Vec<String> = for_platform(v, "jvmArgsByPlatform")
        .and_then(|x| x.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).map(|s| s.trim().to_string()).collect())
        .unwrap_or_default();
    let class_path = list(v, "classPath");
    if class_path.is_empty() {
        return None;
    }
    let java_major = v["javaMajor"].as_u64().filter(|m| (8..=99).contains(m)).unwrap_or(17);
    // both are joined onto the pack folder at launch: a path out of it would
    // hand the JVM natives or assets from anywhere on disk
    let assets_dir = {
        let d = text(v, "assetsDir");
        if d.is_empty() { "assets".into() } else { d }
    };
    let natives_dir = {
        let d = text(v, "nativesDir");
        platform_natives(v, if d.is_empty() { "natives" } else { &d })
    };
    // Resource and native library folders must be paths inside the modpack: no absolute paths, no "..".
    if !rel_path_ok(&assets_dir) || !rel_path_ok(&natives_dir) {
        return None;
    }
    Some(PackLaunch {
        slug: text(v, "slug"),
        main_class,
        asset_index: text(v, "assetIndex"),
        assets_dir,
        natives_dir,
        class_path,
        module_path: list(v, "modulePath"),
        /*
         * The pack's own flags go through the same filter as a player's: the
         * archive is prepared by someone else, and `-javaagent` in it would be
         * code execution on every start. Everything the pack actually needs
         * (`-D…`, `-XX:…`) passes that filter.
         */
        // Modpack flags go through the same blacklist as the key from the server: -javaagent, -agentlib, -Xbootclasspath and similar are cut.
        jvm_args: with_first_thread(
            pack_jvm_args(list(v, "jvmArgs").into_iter().chain(platform_jvm).collect()),
            platform_os_arch().0,
            java_major,
        ),
        game_args,
        vanilla_assets,
        java_major,
        min_ram_mb: v["minRamMb"].as_u64().unwrap_or(0) as u32,
        max_ram_mb: v["maxRamMb"].as_u64().unwrap_or(0) as u32,
        needs_token: v["needsToken"].as_bool().unwrap_or(false),
    })
}

/// Expands the declared classpath into real files.
///
/// A folder becomes every jar under it, sorted by name so two machines build
/// the same order: with two jars defining the same class, the order decides
/// which one wins, and a pack that works here must work there.
pub fn pack_classpath(profile: &str, spec: &PackLaunch) -> Result<Vec<PathBuf>, String> {
    let out = expand_pack_entries(&profile_dir(profile), &spec.class_path)?;
    if out.is_empty() {
        return Err("Сборка не назвала ни одной библиотеки для запуска".into());
    }
    Ok(out)
}

/// The module path a pack declared, expanded the same way as its classpath.
/// Empty for a pack that starts without one.
pub fn pack_module_path(profile: &str, spec: &PackLaunch) -> Result<Vec<PathBuf>, String> {
    expand_pack_entries(&profile_dir(profile), &spec.module_path)
}

pub fn module_path_args(modules: &[PathBuf]) -> Vec<String> {
    if modules.is_empty() {
        return Vec::new();
    }
    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let joined = modules.iter().map(|p| p.to_string_lossy().to_string()).collect::<Vec<_>>().join(sep);
    vec!["-p".into(), joined]
}

fn expand_pack_entries(root: &Path, entries: &[String]) -> Result<Vec<PathBuf>, String> {
    let mut out: Vec<PathBuf> = Vec::new();
    for entry in entries {
        // safe_join does not let a path leave the modpack folder: no "..", no absolute paths, no links outside.
        let path = safe_join(root, entry).map_err(|e| format!("Сборка указала путь вне своей папки: {}", e))?;
        if path.is_dir() {
            let mut found: Vec<PathBuf> = Vec::new();
            collect_jars(&path, &mut found);
            found.sort();
            out.extend(found);
        } else if path.is_file() {
            out.push(path);
        } else {
            return Err(format!("В сборке нет файла «{}» — архив распакован не полностью", entry));
        }
        if out.len() > MAX_ENTRIES {
            return Err("В сборке слишком много библиотек — она собрана неверно".into());
        }
    }
    Ok(out)
}

fn collect_jars(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            collect_jars(&p, out);
        } else if p.extension().and_then(|x| x.to_str()).is_some_and(|x| x.eq_ignore_ascii_case("jar")) {
            out.push(p);
        }
    }
}

/// Windows не принимает командную строку длиннее 32767 символов, а classpath
/// сборки из четырёхсот jar перебирает этот предел вдвое: на живом клиенте это
/// «CreateProcess: слишком длинная строка» вместо игры. Java 9+ читает
/// аргументы из файла, и здесь он и подкладывается.
///
/// Обратный слэш в таком файле — символ экранирования, поэтому пути пишутся
/// прямыми: Windows принимает и такие. Файл лежит рядом со сборкой и
/// перезаписывается на каждый запуск: в нём ключ подписи, и хранить его дольше
/// одного старта незачем.
pub(crate) const ARGFILE_NAME: &str = "millida-args.txt";
const ARG_LIMIT: usize = 30_000;

pub fn args_need_file(args: &[String]) -> bool {
    args.iter().map(|a| a.len() + 3).sum::<usize>() > ARG_LIMIT
}

pub fn write_argfile(game_dir: &Path, args: &[String]) -> Result<PathBuf, String> {
    let path = game_dir.join(ARGFILE_NAME);
    let body: String = args
        .iter()
        // Каждый аргумент в кавычках, кавычка экранирована, обратный слэш
        // заменён на прямой (java читает его как экранирование на любой
        // системе): иначе пробел или «#» в нике и пути дописывают аргументы.
        .map(|a| argfile_line(a))
        .collect();
    let fail = |e: std::io::Error| format!("Не удалось подготовить запуск сборки: {}", e);
    // В файле ключ подписи и токены запуска: читать его может только владелец
    // (аудит 24.09.2026). Старый файл удаляется, чтобы права взялись заново.
    // Deletes the previous millida-args.txt in the modpack folder. It holds the modpack key and the game token, and is not needed longer than one launch.
    let _ = std::fs::remove_file(&path);
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&path).map_err(fail)?;
    std::io::Write::write_all(&mut file, &argfile_bytes(&body, ansi_codepage())).map_err(fail)?;
    Ok(path)
}

/// Байты файла аргументов в той кодировке, в которой его прочтёт java.
///
/// Лаунчер java на Windows читает `@файл` не как UTF-8, а в ANSI-кодировке
/// системы (у русской Windows это cp1251). Путь `C:/Users/Рустам/…`,
/// записанный в UTF-8, java видит как «РСѓСЃС‚Р°Рј» и не находит ни агент
/// входа, ни библиотеки: на телеметрии 24.09 это 340 из 425 упавших запусков
/// Arcania у игроков с кириллицей в имени пользователя. Если в строке есть
/// символ, которого в кодовой странице нет, файл остаётся в UTF-8 — хуже, чем
/// было, от этого не станет.
pub(crate) fn argfile_bytes(body: &str, codepage: Option<u32>) -> Vec<u8> {
    let Some(enc) = codepage.and_then(codepage_encoding) else { return body.as_bytes().to_vec() };
    if enc == encoding_rs::UTF_8 {
        return body.as_bytes().to_vec();
    }
    let (bytes, _, unmappable) = enc.encode(body);
    if unmappable {
        body.as_bytes().to_vec()
    } else {
        bytes.into_owned()
    }
}

pub(super) fn codepage_encoding(cp: u32) -> Option<&'static encoding_rs::Encoding> {
    let label = match cp {
        65001 => "utf-8".to_string(),
        874 | 1250..=1258 => format!("windows-{}", cp),
        866 => "ibm866".into(),
        932 => "shift_jis".into(),
        936 => "gbk".into(),
        949 => "euc-kr".into(),
        950 => "big5".into(),
        _ => return None,
    };
    encoding_rs::Encoding::for_label(label.as_bytes())
}

#[cfg(windows)]
pub(super) fn ansi_codepage() -> Option<u32> {
    extern "system" {
        fn GetACP() -> u32;
    }
    // SAFETY: GetACP не принимает аргументов и только читает настройку системы.
    // Windows system call: gets the code page, to write the arguments file in an encoding java can read.
    Some(unsafe { GetACP() })
}

#[cfg(not(windows))]
pub(super) fn ansi_codepage() -> Option<u32> {
    None
}

/// JVM читает файл аргументов при старте; через 10 секунд он уже не нужен и
/// не должен лежать на диске с ключом подписи.
pub fn drop_argfile_later(path: PathBuf) {
    // 10 seconds after start we delete the arguments file with our own name millida-args.txt.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(10));
        let _ = std::fs::remove_file(&path);
    });
}

/// Папка нативных библиотек под текущую систему.
///
/// Сборка кладёт их по подпапкам, и имена в ней не наши: у Arcania Windows
/// зовётся `mustdie`. Поэтому имя берётся из описания сборки, а не угадывается,
/// и только если там ничего нет — пробуем разложить по общепринятым.
pub fn platform_natives(v: &Value, fallback: &str) -> String {
    for_platform(v, "nativesByPlatform")
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|d| !d.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| fallback.to_string())
}

/// Folders under the pack's natives that hold libraries of their own.
///
/// LWJGL 3 ships its natives in the layout of its jars, one folder per module
/// (`org/lwjgl/opengl/lwjgl_opengl.dll`), while `java.library.path` looks only
/// at the folder itself. Returns empty for a flat folder, which the plain
/// library path already covers.
pub fn nested_native_dirs(natives: &Path) -> Vec<PathBuf> {
    fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
        if depth > 8 {
            return;
        }
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        let mut has_native = false;
        let mut subdirs = Vec::new();
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                subdirs.push(p);
            } else if p
                .extension()
                .and_then(|x| x.to_str())
                .is_some_and(|x| NATIVE_EXTENSIONS.iter().any(|n| x.eq_ignore_ascii_case(n)))
            {
                has_native = true;
            }
        }
        if has_native {
            out.push(dir.to_path_buf());
        }
        subdirs.sort();
        for d in subdirs {
            walk(&d, depth + 1, out);
        }
    }
    let mut out = Vec::new();
    walk(natives, 0, &mut out);
    if out.iter().all(|d| d == natives) {
        return Vec::new();
    }
    out
}

/// LWJGL reads this property before `java.library.path` and accepts a list,
/// which is what a nested layout needs.
pub fn lwjgl_library_path_arg(dirs: &[PathBuf]) -> Option<String> {
    if dirs.is_empty() {
        return None;
    }
    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let joined = dirs.iter().map(|d| d.to_string_lossy().to_string()).collect::<Vec<_>>().join(sep);
    Some(format!("-Dorg.lwjgl.librarypath={}", joined))
}

/// Наши сборки для списка «Контент». Открыто, как и карточка: игрок должен
/// видеть, что у нас есть, ещё до входа в аккаунт.
///
/// The token rides along when there is one: a partner's tester also sees the
/// draft packs they check. The service ignores a stale token instead of
/// refusing, so the public list never breaks on it.
pub async fn catalog_packs(lang: Option<&'static str>) -> Result<Value, String> {
    // Request for the modpack list to the Millida API. The Millida account token (not Microsoft) is attached if the user is logged in.
    // The language makes the service answer titles and summaries in the interface language.
    millida_api_in("/catalog/packs".into(), "GET".into(), None, millida_token(), None, lang, None).await
}

/// Маркер «сборка закрыта доступом» для окна ввода ключа.
///
/// Текст ошибки приходит с сервера и меняется там же, поэтому опознавать его по
/// словам нельзя: перефразированное сообщение молча перестало бы открывать
/// окно активации, и игрок с купленным ключом упирался бы в «нет доступа».
pub const PACK_ACCESS_PREFIX: &str = "pack-access: ";

/// Где взять ключ от платной сборки. Пусто, если продавец не указан.
///
/// Адрес приходит от службы, а не лежит в лаунчере: сборок с ключом будет
/// больше одной, и у каждой свой продавец - зашитый список пришлось бы
/// выпускать новой версией лаунчера ради одной строки.
pub async fn pack_buy_url(slug: &str) -> Result<String, String> {
    let view = millida_api(format!("/catalog/packs/{}", slug), "GET".into(), None, None).await?;
    let url = view["accessBuyUrl"].as_str().unwrap_or("").trim().to_string();
    // Наружу уходит только то, что откроется браузером как обычная страница.
    if url.starts_with("https://") { Ok(url) } else { Ok(String::new()) }
}

/// Активация ключа доступа к платной сборке.
pub async fn redeem_pack_key(slug: &str, code: &str) -> Result<Value, String> {
    let body = serde_json::json!({ "code": code });
    millida_api_auth(format!("/catalog/packs/{}/redeem", slug), "POST".into(), Some(body)).await
}

/// Signature the pack needs to start, issued to the signed-in account.
///
/// It lives neither in the archive nor in the profile: the pack is paid, and a
/// value stored on disk is a value that gets copied along with the folder. The
/// launcher asks for it on every start and passes it straight into the command
/// line, so revoking access on our side takes effect the next time the player
/// presses «Играть».
pub async fn pack_launch_token(slug: &str, installed: Option<Value>) -> Result<Vec<String>, KeyRefusal> {
    // Asks the Millida API for the launch key of a paid modpack with the Millida account token. The key goes into the game arguments. A copy is written to disk only as a spare (see below).
    let spare = cached_launch_token(slug, now_secs());
    // Without a spare one deferred retry by the server's Retry-After may follow, so the wait has room for it.
    let wait = if spare.is_some() { KEY_WAIT_WITH_SPARE } else { KEY_BUDGET + KEY_RETRY_AFTER_MAX };
    // Its own task: the wait never cuts a session renewal, and a late key still renews the spare.
    let asked = tauri::async_runtime::spawn(ask_launch_key(slug.to_string(), installed, spare.is_none()));
    let refusal = match tokio::time::timeout(wait, asked).await {
        Ok(Ok(Ok(args))) => return Ok(args),
        Ok(Ok(Err(refusal))) => refusal,
        Ok(Err(e)) => {
            eprintln!("[pack] launch key for {}: the request task failed: {}", slug, e);
            outage_refusal()
        }
        Err(_) => {
            eprintln!("[pack] launch key for {}: no answer in {} ms", slug, wait.as_millis());
            outage_refusal()
        }
    };
    match spare {
        // Сбой сервера или сети — не отказ в доступе. 11.10.2026 база API десять
        // минут не принимала записи, и платные сборки не запускались ни у кого.
        // Ключ, выданный этому ПК за последние дни, пускает в игру и сейчас.
        Some(spare) if refusal.outage => Ok(spare),
        _ => Err(refusal),
    }
}

async fn ask_launch_key(slug: String, installed: Option<Value>, patient: bool) -> Result<Vec<String>, KeyRefusal> {
    let path = format!("/catalog/packs/{}/launch-token", slug);
    let mut deadline = std::time::Instant::now() + KEY_BUDGET;
    let mut tries = 0u32;
    let mut deferred = false;
    let res = loop {
        let left = deadline.saturating_duration_since(std::time::Instant::now());
        let failure = match millida_api_auth_within(&path, "POST", installed.as_ref(), left).await {
            Ok(v) => break v,
            Err(failure) => failure,
        };
        let refusal = key_refusal(&failure);
        // Занятый сервер (429/503) назвал срок: один отложенный повтор по Retry-After
        // (не дольше 10 с) вместо отказа. 30 игроков за одним IP иначе упирались в «нет связи».
        if !deferred && patient && refusal.outage && matches!(failure.status, Some(429 | 503)) {
            if let Some(secs) = failure.retry_after_secs() {
                deferred = true;
                let pause = retry_after_pause(secs);
                deadline = std::time::Instant::now() + pause + KEY_BUDGET;
                eprintln!("[pack] launch key for {}: server busy, retry in {} ms", slug, pause.as_millis());
                tokio::time::sleep(pause).await;
                continue;
            }
        }
        // Одноразовый ключ (Arcania) в запас не кладётся: без повтора одна
        // потерянная секунда сети заканчивала запуск словами «нет связи»
        // (жалоба 17.11.2026 «на проверке файлов говорит, что нет интернета»).
        tries += 1;
        let pause = std::time::Duration::from_millis(LAUNCH_KEY_PAUSE_MS * u64::from(tries));
        if !refusal.outage
            || !patient
            || tries >= LAUNCH_KEY_TRIES
            || std::time::Instant::now() + pause >= deadline
            || !spare_api_attempt()
        {
            eprintln!("[pack] launch key for {}: {}", slug, failure.text());
            return Err(refusal);
        }
        tokio::time::sleep(pause).await;
    };
    let args: Vec<String> = res["jvmArgs"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str()).map(str::to_string).collect())
        .unwrap_or_default();
    let kept = allowed_pack_args(args);
    if kept.is_empty() {
        return Err(KeyRefusal { outage: false, text: "Сервер не выдал ключ запуска сборки".into() });
    }
    if keeps_launch_spare(&res) {
        remember_launch_token(&slug, &kept, now_secs());
        note_one_shot(&slug, None);
    } else {
        forget_launch_token(&slug);
        note_one_shot(&slug, Some(std::time::Instant::now()));
    }
    Ok(kept)
}

/// Попыток получить ключ, когда запасного нет, и шаг паузы между ними (1 с, 2 с).
const LAUNCH_KEY_TRIES: u32 = 3;
const LAUNCH_KEY_PAUSE_MS: u64 = 1000;

/// The longest Retry-After the launch key waits out.
const KEY_RETRY_AFTER_MAX: std::time::Duration = std::time::Duration::from_secs(10);

fn retry_after_pause(secs: u64) -> std::time::Duration {
    std::time::Duration::from_secs(secs.max(1)).min(KEY_RETRY_AFTER_MAX)
}

/// How long Play waits for the key while a spare issued to this PC is on disk.
const KEY_WAIT_WITH_SPARE: std::time::Duration = std::time::Duration::from_secs(4);
/// The whole wait for a key without a spare, its repeats included: a silent first address takes
/// `api_hosts::FIRST_ATTEMPT` of it, and the second one still has time to answer.
const KEY_BUDGET: std::time::Duration = std::time::Duration::from_secs(20);

/// Why Play got no launch key. An outage says nothing about the account: an access check after
/// it would only wait on the same dead service.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeyRefusal {
    pub outage: bool,
    pub text: String,
}

fn outage_refusal() -> KeyRefusal {
    KeyRefusal { outage: true, text: format!("Не удалось получить ключ запуска сборки: {}", TRY_AGAIN) }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum KeyVerdict {
    Outage,
    SignIn,
    NoAccess,
    Answered,
}

const NO_ACCESS_CODE: &str = "NO_ACCESS";

/// Only our API's own word on access refuses the pack: the shield answers a suspicious address
/// with a 403 that carries no code of ours, and 5xx, 429 or no answer at all are an outage.
fn key_verdict(status: Option<u16>, code: Option<&str>) -> KeyVerdict {
    match status {
        None => KeyVerdict::Outage,
        Some(401) => KeyVerdict::SignIn,
        Some(402) => KeyVerdict::NoAccess,
        Some(403) if code == Some(NO_ACCESS_CODE) => KeyVerdict::NoAccess,
        Some(403 | 408 | 429) => KeyVerdict::Outage,
        Some(s) if s >= 500 => KeyVerdict::Outage,
        Some(_) => KeyVerdict::Answered,
    }
}

fn key_refusal(failure: &ApiFailure) -> KeyRefusal {
    let verdict = key_verdict(failure.status, failure.code.as_deref());
    if verdict == KeyVerdict::Outage {
        return outage_refusal();
    }
    let text = match (verdict, failure.message.as_deref()) {
        (KeyVerdict::SignIn, _) => "Войди в аккаунт Millida — эта сборка запускается по доступу".to_string(),
        (KeyVerdict::NoAccess, None) => "У этого аккаунта нет доступа к сборке".to_string(),
        (_, Some(message)) => message.to_string(),
        (_, None) => failure.text().to_string(),
    };
    KeyRefusal { outage: false, text }
}

/// Когда выдан одноразовый ключ каждой сборки. Ключ просят при нажатии «Играть»,
/// а игра стартует после Java, файлов и ассетов: на первой установке это минуты,
/// и билет продавца успевает истечь — мод защиты пишет «сервер лицензий
/// недоступен» (жалоба 17.11.2026, Абонент). Перед стартом такой ключ берётся заново.
static ONE_SHOT_ISSUED: std::sync::Mutex<Vec<(String, std::time::Instant)>> = std::sync::Mutex::new(Vec::new());

/// Одноразовый ключ старше этого перед запуском запрашивается заново.
const ONE_SHOT_FRESH: std::time::Duration = std::time::Duration::from_secs(45);

fn note_one_shot(slug: &str, at: Option<std::time::Instant>) {
    let mut list = ONE_SHOT_ISSUED.lock().unwrap_or_else(|e| e.into_inner());
    list.retain(|(s, _)| s != slug);
    if let Some(at) = at {
        list.push((slug.to_string(), at));
    }
}

fn one_shot_age(slug: &str) -> Option<std::time::Duration> {
    let list = ONE_SHOT_ISSUED.lock().unwrap_or_else(|e| e.into_inner());
    list.iter().find(|(s, _)| s == slug).map(|(_, at)| at.elapsed())
}

/// Старый одноразовый ключ меняется на свежий прямо перед стартом игры. Не вышло —
/// идёт прежний: хуже он уже не станет, а запуск не обрывается.
pub(crate) async fn fresh_launch_token(slug: &str, issued: Vec<String>, installed: Option<Value>) -> Vec<String> {
    match one_shot_age(slug) {
        Some(age) if age > ONE_SHOT_FRESH => {}
        _ => return issued,
    }
    match pack_launch_token(slug, installed).await {
        Ok(fresh) => fresh,
        Err(e) => {
            eprintln!("[pack] fresh launch key for {}: {}", slug, e.text);
            issued
        }
    }
}

/// The published version this build was installed as, for a pack whose author
/// lets only the latest one start. A reviewer's candidate and a build of
/// another card say nothing: their version is not the card's to judge.
pub fn installed_pack_body(settings: &Value, slug: &str) -> Option<Value> {
    if launch_gate_slug(settings).as_deref() != Some(slug) {
        return None;
    }
    if settings["catalogPackReviewFile"].as_str().is_some_and(|f| !f.trim().is_empty()) {
        return None;
    }
    let version = settings["catalogPackVersion"].as_str().map(str::trim).filter(|v| !v.is_empty())?;
    let sha512 = settings["catalogPackSha512"].as_str().map(str::trim).unwrap_or("");
    Some(json!({ "version": version, "sha512": sha512 }))
}

/// A seller ticket is burnt on its first use: replayed after an outage it only
/// makes the pack say «ticket expired» on every press until the spare runs out.
fn keeps_launch_spare(res: &Value) -> bool {
    res["oneShot"].as_bool() != Some(true)
}

fn forget_launch_token(slug: &str) {
    if let Some(path) = token_cache_path(slug) {
        let _ = std::fs::remove_file(path);
    }
}

/// How long a launch key issued to this computer stands in for an unreachable
/// service. Only a plain outage counts: any answer of the service itself
/// (no access, no pack, signed out) never reaches the cache, and the running
/// game is still re-checked by `pack_access`.
const TOKEN_GRACE_SECS: u64 = 7 * 24 * 3600;

pub(crate) fn transient_failure(e: &str) -> bool {
    let low = e.to_lowercase();
    low.starts_with("http 5")
        || low.starts_with("нет связи")
        || low.contains("внутренняя ошибка сервера")
        || low.contains("internal server error")
        || low.contains("timed out")
        || low.contains("error sending request")
        || low.contains("connection")
        // Ограничитель частоты и щит отвечают 429 — это «подожди», а не «нет доступа».
        || low.starts_with("http 429")
        || low.contains("too many requests")
        || low.contains("throttlerexception")
}

fn allowed_pack_args(args: Vec<String>) -> Vec<String> {
    args.into_iter().filter(|a| jvm_arg_allowed(a) || PACK_JVM_EXACT.contains(&a.as_str())).collect()
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn token_cache_path(slug: &str) -> Option<PathBuf> {
    let ok = !slug.is_empty() && slug.len() <= 120 && slug.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_');
    ok.then(|| data_dir().join("pack-launch").join(format!("{}.json", slug)))
}

// Launch key cache on the PC for a week: used when the Millida server is down. Stored in the launcher data folder.
fn remember_launch_token(slug: &str, args: &[String], now: u64) {
    let Some(path) = token_cache_path(slug) else { return };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(&path, json!({ "at": now, "args": args }).to_string());
}

fn cached_launch_token(slug: &str, now: u64) -> Option<Vec<String>> {
    let raw = std::fs::read(token_cache_path(slug)?).ok()?;
    let v: Value = serde_json::from_slice(&raw).ok()?;
    let at = v["at"].as_u64()?;
    if now.saturating_sub(at) > TOKEN_GRACE_SECS || at > now + 3600 {
        return None;
    }
    let args = allowed_pack_args(v["args"].as_array()?.iter().filter_map(|x| x.as_str()).map(str::to_string).collect());
    (!args.is_empty()).then_some(args)
}

/// What the service says about a paid pack that is about to run or is running.
#[derive(Debug, PartialEq, Eq)]
pub enum PackAccess {
    Allowed { recheck_in: u64 },
    Lost(String),
}

const RECHECK_DEFAULT_SECS: u64 = 15 * 60;
const RECHECK_MIN_SECS: u64 = 5 * 60;
const RECHECK_MAX_SECS: u64 = 60 * 60;
const RECHECK_RETRY_SECS: u64 = 5 * 60;
const STOP_WAIT_SECS: u64 = 60;
const KILL_WAIT_SECS: u64 = 15;

/// Only a verdict spelled out by our own API takes the pack away. Anything
/// else — an unknown word, a missing field, `need-login` — means we do not
/// know, and not knowing must never cost a paying player their pack.
pub fn pack_access_from(res: &Value) -> Option<PackAccess> {
    let access = res["access"].as_str()?;
    match access {
        "allow" => Some(PackAccess::Allowed {
            recheck_in: res["recheckInSec"]
                .as_u64()
                .unwrap_or(RECHECK_DEFAULT_SECS)
                .clamp(RECHECK_MIN_SECS, RECHECK_MAX_SECS),
        }),
        "revoked" | "expired" | "no-access" | "not-paid" => {
            let message = res["message"].as_str().unwrap_or("").trim();
            Some(PackAccess::Lost(if message.is_empty() {
                "У этого аккаунта больше нет доступа к сборке".to_string()
            } else {
                message.to_string()
            }))
        }
        _ => None,
    }
}

pub async fn pack_access(slug: &str) -> Result<Option<PackAccess>, String> {
    let res = millida_api_auth(format!("/catalog/packs/{}/access", slug), "POST".into(), None).await?;
    Ok(pack_access_from(&res))
}

/// The access check as Play waits for it: no longer than the gate, and as its own task, so the
/// cap never cuts a session renewal on the way.
pub(crate) async fn pack_access_for_launch(slug: &str) -> Option<PackAccess> {
    let slug = slug.to_string();
    let asked = tauri::async_runtime::spawn(async move { pack_access(&slug).await });
    match tokio::time::timeout(std::time::Duration::from_secs(LAUNCH_GATE_WAIT_SECS), asked).await {
        Ok(Ok(Ok(access))) => access,
        _ => None,
    }
}

const LAUNCH_GATE_WAIT_SECS: u64 = 6;

/// An explicit "yes" from the access check stands for this long: a player who presses Play on the
/// same build twice in a few minutes is not asked again. A refusal is never kept, and only a
/// real answer of our API counts, not a silence. (A key-protected pack is also watched while it
/// runs, see `watch_pack_access`; this gate is for ordinary profiles installed from a pack.)
const GATE_ALLOWED_FOR: std::time::Duration = std::time::Duration::from_secs(5 * 60);

static GATE_ALLOWED: std::sync::Mutex<Vec<(String, std::time::Instant)>> = std::sync::Mutex::new(Vec::new());

fn allowed_within(list: &[(String, std::time::Instant)], slug: &str, now: std::time::Instant, ttl: std::time::Duration) -> bool {
    list.iter().any(|(s, at)| s == slug && now.saturating_duration_since(*at) < ttl)
}

/// True when the access check said yes for this pack in the last few minutes.
pub(crate) fn gate_recently_allowed(slug: &str) -> bool {
    let list = GATE_ALLOWED.lock().unwrap_or_else(|e| e.into_inner());
    allowed_within(&list, slug, std::time::Instant::now(), GATE_ALLOWED_FOR)
}

fn remember_gate_allowed(slug: &str) {
    let mut list = GATE_ALLOWED.lock().unwrap_or_else(|e| e.into_inner());
    let now = std::time::Instant::now();
    list.retain(|(s, at)| s != slug && now.saturating_duration_since(*at) < GATE_ALLOWED_FOR);
    list.push((slug.to_string(), now));
}

/// The catalogue slug a profile was installed from, if it still has the shape
/// our API gives out. The settings file is on the player's disk, and whatever
/// is written there goes into a request path.
pub fn launch_gate_slug(settings: &Value) -> Option<String> {
    let slug = settings["catalogPackSlug"].as_str()?.trim();
    let shaped = !slug.is_empty()
        && slug.len() <= 120
        && slug.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_');
    shaped.then(|| slug.to_string())
}

/// Access check for a catalogue pack installed as an ordinary profile: it has
/// no launch descriptor, so without this a subscription pack would keep
/// starting after the subscription ended. Only an explicit refusal of our API
/// keeps the game closed, and the files stay on disk, so renewing is the whole
/// fix. No network means we do not know, and not knowing must never cost a
/// paying player their game.
pub async fn pack_launch_gate(slug: &str) -> Result<(), String> {
    let wait = std::time::Duration::from_secs(LAUNCH_GATE_WAIT_SECS);
    if millida_token().is_none() {
        let view = tokio::time::timeout(wait, millida_api(format!("/catalog/packs/{}", slug), "GET".into(), None, None)).await;
        return match view {
            Ok(Ok(v)) if v["accessRequired"].as_bool() == Some(true) => Err(format!(
                "{}Войди в аккаунт Millida — эта сборка открывается по подписке",
                PACK_ACCESS_PREFIX
            )),
            // The card answered and does not ask for a subscription: that is a "yes" worth keeping.
            Ok(Ok(v)) if v["accessRequired"].as_bool() == Some(false) => {
                remember_gate_allowed(slug);
                Ok(())
            }
            _ => Ok(()),
        };
    }
    match pack_access_for_launch(slug).await {
        Some(PackAccess::Lost(reason)) => Err(format!("{}{}", PACK_ACCESS_PREFIX, reason)),
        Some(PackAccess::Allowed { .. }) => {
            remember_gate_allowed(slug);
            Ok(())
        }
        None => Ok(()),
    }
}

/// Where a catalogue build remembers whether our card opted it into the Millida mod.
pub const PACK_MILLIDA_MOD_KEY: &str = "catalogPackMillidaMod";

/// Only a boolean from our card counts: an older API without the field says
/// nothing, and nothing must not switch a pack's opt-in off.
pub fn pack_millida_mod_flag(view: &Value) -> Option<bool> {
    view["millidaMod"].as_bool()
}

/// The stored value stands in for an unreachable card, so an offline start
/// keeps what the last online one decided.
pub fn millida_mod_opt_in(fresh: Option<bool>, settings: &Value) -> bool {
    fresh.or_else(|| settings[PACK_MILLIDA_MOD_KEY].as_bool()).unwrap_or(false)
}

/// (opted in now, opted in before) for a catalogue pack about to start.
pub async fn pack_millida_mod(profile: &str, slug: &str) -> (bool, bool) {
    let wait = std::time::Duration::from_secs(LAUNCH_GATE_WAIT_SECS);
    let card = millida_api(format!("/catalog/packs/{}", slug), "GET".into(), None, millida_token());
    let view = match tokio::time::timeout(wait, card).await {
        Ok(Ok(view)) => Some(view),
        _ => None,
    };
    let fresh = view.as_ref().and_then(pack_millida_mod_flag);
    let settings = profile_settings(profile);
    let before = settings[PACK_MILLIDA_MOD_KEY].as_bool().unwrap_or(false);
    let mut patch = serde_json::Map::new();
    if let Some(on) = fresh.filter(|on| settings[PACK_MILLIDA_MOD_KEY].as_bool() != Some(*on)) {
        patch.insert(PACK_MILLIDA_MOD_KEY.into(), Value::Bool(on));
    }
    if let Some(view) = &view {
        remember_protected(&mut patch, view);
        remember_always_update(&mut patch, view);
    }
    if !patch.is_empty() {
        merge_settings(profile, patch);
    }
    if let Some(view) = view {
        // The icon download must not hold the game back.
        let profile = profile.to_string();
        tauri::async_runtime::spawn(async move { sync_pack_icon(&profile, &view).await });
    }
    (millida_mod_opt_in(fresh, &settings), before)
}

fn pid_running(pid: u32) -> bool {
    RUNNING.lock().map(|v| v.iter().any(|(_, id)| *id == pid)).unwrap_or(false)
}

async fn game_closed_within(profile: &str, secs: u64) -> bool {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(secs);
    while running_games().iter().any(|p| p == profile) {
        if std::time::Instant::now() >= deadline {
            return false;
        }
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
    true
}

/// Access is gone: the game is closed and the pack leaves the disk, so the
/// paid content does not stay behind for anyone to copy or keep playing. The
/// player's worlds and own files are moved aside first and return with the
/// next install of the same pack. Returns what the player is told.
pub async fn forfeit_pack(app: &AppHandle, profile: &str, slug: &str, reason: &str) -> String {
    if running_games().iter().any(|p| p == profile) {
        // Asked to close first, so the world on screen is saved; killed only if
        // the game ignores the request.
        if let Err(e) = ask_game_to_close(profile) {
            eprintln!("[pack] не удалось попросить игру «{}» закрыться: {}", profile, e);
        }
        if !game_closed_within(profile, STOP_WAIT_SECS).await {
            if let Err(e) = stop_game(Some(profile)) {
                eprintln!("[pack] не удалось закрыть игру «{}»: {}", profile, e);
            }
            game_closed_within(profile, KILL_WAIT_SECS).await;
        }
    }
    let removed = stash_player_files(profile, slug).and_then(|_| delete_profile(profile).map(|_| ()));
    let message = match &removed {
        Ok(_) => format!(
            "{}. Сборка удалена с компьютера, а миры и твои файлы сохранены — они вернутся, когда установишь её снова",
            reason
        ),
        Err(e) => format!("{}. Сборку не удалось убрать: {}", reason, e),
    };
    crate::background::emit_main(
        app,
        "pack-access-lost",
        json!({ "profile": profile, "message": message, "removed": removed.is_ok() }),
    );
    message
}

/// Rechecks access while a paid pack is running. A refund or a revoked key
/// takes effect within one interval instead of at the next launch, which for a
/// launcher left open for days might never come.
pub async fn watch_pack_access(app: AppHandle, profile: String, slug: String, pid: u32) {
    let mut every = std::time::Duration::from_secs(RECHECK_DEFAULT_SECS);
    let mut wait = every;
    let mut fails = 0u32;
    loop {
        tokio::time::sleep(wait).await;
        if !pid_running(pid) {
            return;
        }
        match pack_access(&slug).await {
            Ok(Some(PackAccess::Allowed { recheck_in })) => {
                fails = 0;
                every = std::time::Duration::from_secs(recheck_in);
                wait = every;
            }
            Ok(Some(PackAccess::Lost(reason))) => {
                forfeit_pack(&app, &profile, &slug, &reason).await;
                return;
            }
            Ok(None) => wait = std::time::Duration::from_secs(RECHECK_RETRY_SECS),
            // A check that did not get through waits at least its usual interval: a shorter retry asked a failing API
            // more often than a working one.
            Err(e) => {
                fails = fails.saturating_add(1);
                let cap = std::time::Duration::from_secs(RECHECK_MAX_SECS);
                wait = pause_after_failures(every, fails, jitter_unit(), server_wait(&e), cap);
            }
        }
    }
}

/// A version json in Mojang's shape, built from the pack's own description.
///
/// Producing this instead of a second launch path is the point: argument
/// substitution, logging, playtime and crash handling stay in one place, and
/// the pack differs only by where the description came from.
pub fn pack_version_json(spec: &PackLaunch, extra_jvm: &[String]) -> Value {
    let mut jvm: Vec<Value> = vec![
        json!("-Djava.library.path=${natives_directory}"),
        json!("-cp"),
        json!("${classpath}"),
    ];
    for a in spec.jvm_args.iter().chain(extra_jvm.iter()) {
        jvm.push(json!(a));
    }
    let game: Vec<Value> = if spec.game_args.is_empty() {
        [
            "--username", "${auth_player_name}",
            "--version", "${version_name}",
            "--gameDir", "${game_directory}",
            "--assetsDir", "${assets_root}",
            "--assetIndex", "${assets_index_name}",
            "--uuid", "${auth_uuid}",
            "--accessToken", "${auth_access_token}",
            "--userType", "${user_type}",
            "--versionType", "${version_type}",
        ]
        .iter()
        .map(|a| json!(a))
        .collect()
    } else {
        spec.game_args.iter().map(|a| json!(a)).collect()
    };
    json!({
        "id": if spec.slug.is_empty() { "millida-pack".to_string() } else { format!("pack-{}", spec.slug) },
        "type": "release",
        "assetIndex": { "id": spec.asset_index },
        "arguments": {
            "jvm": jvm,
            "game": game
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_busy_server_is_waited_out_for_at_most_ten_seconds() {
        assert_eq!(retry_after_pause(3), std::time::Duration::from_secs(3));
        assert_eq!(retry_after_pause(0), std::time::Duration::from_secs(1), "a zero wait still lets the window move");
        assert_eq!(retry_after_pause(60), std::time::Duration::from_secs(10), "a long Retry-After is not worth holding Play for");
    }

    #[test]
    fn a_one_shot_launch_key_is_never_kept_as_a_spare() {
        let cases = [
            (json!({ "jvmArgs": ["-Darcania.ticket=a.b"], "oneShot": true }), false, "seller ticket burns on first use: a replay only says «ticket expired»"),
            (json!({ "jvmArgs": ["-Dpack.key=x"] }), true, "static key keeps working through an API outage"),
            (json!({ "jvmArgs": ["-Dpack.key=x"], "oneShot": false }), true, "an explicit no keeps the spare"),
            (json!({ "jvmArgs": ["-Dpack.key=x"], "oneShot": "yes" }), true, "only a real boolean drops the spare"),
        ];
        for (res, keep, why) in cases {
            assert_eq!(keeps_launch_spare(&res), keep, "{why}");
        }
    }

    #[test]
    fn only_an_outage_falls_back_to_the_cached_launch_key() {
        let cases = [
            ("Внутренняя ошибка сервера", true, "сбой сервера 11.10 — играем по выданному ключу"),
            ("http 502", true, "шлюз упал"),
            ("error sending request for url (https://api.millida.net/v2/...)", true, "нет сети"),
            ("operation timed out", true, "сервер не ответил"),
            ("нет связи (failed to lookup address information — адрес сервера не определился: проверь DNS, VPN и антивирус)", true, "DNS не ответил — сервер нас не слышал"),
            ("unauthorized", false, "не вошёл — ключ из кэша не подставляется"),
            ("Нет доступа к сборке", false, "ответ сервера про доступ — не сбой"),
            ("http 403", false, "отказ без текста"),
            ("Сборка не найдена", false, "сборку сняли"),
            ("http 429", true, "ограничитель частоты — не отказ в доступе"),
            ("ThrottlerException: Too Many Requests", true, "Nest-ограничитель"),
        ];
        for (e, want, why) in cases {
            assert_eq!(transient_failure(e), want, "{}", why);
        }
    }

    #[test]
    fn only_our_word_on_access_refuses_the_launch_key() {
        use KeyVerdict::{Answered, NoAccess, Outage, SignIn};
        // (status, server code, verdict, why this case is pinned)
        let cases: [(Option<u16>, Option<&str>, KeyVerdict, &str); 12] = [
            (None, None, Outage, "no answer at all: the network, a hung server or the budget"),
            (Some(503), None, Outage, "the seller's ticket service is down"),
            (Some(503), Some("LAUNCH_TICKET_UNAVAILABLE"), Outage, "a 503 with a JSON body used to read as a refusal"),
            (Some(500), None, Outage, "a server error is no word on access"),
            (Some(429), None, Outage, "the rate limiter means wait, not buy again"),
            (Some(408), None, Outage, "a timeout at the edge"),
            (Some(403), None, Outage, "the shield answers a suspicious address with a 403 that carries no code of ours"),
            (Some(403), Some("NO_ACCESS"), NoAccess, "our API's refusal carries its code"),
            (Some(402), None, NoAccess, "not paid"),
            (Some(401), None, SignIn, "the session is gone"),
            (Some(409), Some("PACK_OUTDATED"), Answered, "an outdated build is the server's own answer, shown as it put it"),
            (Some(404), None, Answered, "a pack that was taken down"),
        ];
        for (status, code, want, why) in cases {
            assert_eq!(key_verdict(status, code), want, "{status:?} {code:?}: {why}");
        }
        let down = outage_refusal();
        assert!(down.outage, "an outage never triggers the access check that would wait on the same service");
        assert!(down.text.ends_with(TRY_AGAIN), "a one-shot key with no spare asks to try again, never says that access is gone");
    }

    /// Слаг из файла настроек -> пойдёт ли он в адрес проверки доступа.
    #[test]
    fn only_a_catalogue_shaped_slug_reaches_the_access_check() {
        let cases: [(Value, Option<&str>, &str); 7] = [
            (json!({ "catalogPackSlug": "aeronautics" }), Some("aeronautics"), "обычная сборка каталога"),
            (json!({ "catalogPackSlug": " lost-souls-2 " }), Some("lost-souls-2"), "пробелы вокруг не мешают"),
            (json!({ "catalogPackSlug": "my_pack" }), Some("my_pack"), "подчёркивание бывает в слагах Modrinth"),
            (json!({}), None, "своя сборка без каталога не проверяется"),
            (json!({ "catalogPackSlug": "" }), None, "пустой слаг — не сборка каталога"),
            (json!({ "catalogPackSlug": "../admin" }), None, "путь в адресе запроса недопустим"),
            (json!({ "catalogPackSlug": "Arcania" }), None, "чужая форма слага не угадывается"),
        ];
        for (settings, want, why) in cases {
            assert_eq!(launch_gate_slug(&settings).as_deref(), want, "{}", why);
        }
    }

    /// (build settings, launch slug) -> what the launch key request says was installed.
    #[test]
    fn the_launch_key_request_names_the_installed_published_version() {
        let sha = "a".repeat(128);
        let cases: [(Value, &str, Option<Value>, &str); 5] = [
            (
                json!({ "catalogPackSlug": "arcania", "catalogPackVersion": "1.4.3", "catalogPackSha512": sha }),
                "arcania",
                Some(json!({ "version": "1.4.3", "sha512": sha })),
                "the server compares it with the published version",
            ),
            (
                json!({ "catalogPackSlug": "arcania", "catalogPackVersion": "1.4.3", "catalogPackReviewFile": "f1" }),
                "arcania",
                None,
                "a reviewer's candidate must not be refused for being newer than the card",
            ),
            (json!({ "catalogPackSlug": "arcania", "catalogPackVersion": "1.4.3" }), "arcania-2", None, "a build of another card says nothing about this one"),
            (json!({ "catalogPackSlug": "arcania", "catalogPackVersion": " " }), "arcania", None, "no version, nothing to compare"),
            (json!({}), "arcania", None, "a build outside the catalogue says nothing"),
        ];
        for (settings, slug, want, why) in cases {
            assert_eq!(installed_pack_body(&settings, slug), want, "{}", why);
        }
    }

    /// (card answer, stored value) -> does our mod go into the pack.
    #[test]
    fn the_mod_opt_in_comes_from_our_card_and_survives_offline() {
        let cases: [(Option<bool>, Value, bool, &str); 7] = [
            (Some(true), json!({}), true, "OneBlock card opts in on the first start"),
            (Some(false), json!({ PACK_MILLIDA_MOD_KEY: true }), false, "a withdrawn opt-in wins over the stored one"),
            (None, json!({ PACK_MILLIDA_MOD_KEY: true }), true, "offline start keeps the cosmetics the last online one had"),
            (None, json!({}), false, "no card and nothing stored: a pack is not touched by default"),
            (None, json!({ PACK_MILLIDA_MOD_KEY: "true" }), false, "the settings file is on the player's disk: only a real boolean counts"),
            (Some(true), json!({ PACK_MILLIDA_MOD_KEY: false }), true, "a fresh opt-in replaces a stored refusal"),
            (None, Value::Null, false, "unreadable settings are no opt-in"),
        ];
        for (fresh, settings, want, why) in cases {
            assert_eq!(millida_mod_opt_in(fresh, &settings), want, "{}", why);
        }
        assert_eq!(pack_millida_mod_flag(&json!({ "slug": "arcania" })), None, "an older API without the field says nothing");
        assert_eq!(pack_millida_mod_flag(&json!({ "millidaMod": 1 })), None, "only a boolean from the card counts");
        assert_eq!(pack_millida_mod_flag(&json!({ "millidaMod": true })), Some(true));
    }

    fn spec_json() -> Value {
        json!({
            "formatVersion": 1,
            "slug": "arcania",
            "mainClass": "net.fabricmc.loader.impl.launch.knot.KnotClient",
            "assetIndex": "1.20.1",
            "assetsDir": "assets",
            "nativesDir": "natives",
            "classPath": ["libraries", "minecraft.jar"],
            "jvmArgs": ["-XX:+DisableAttachMechanism", "-Dfml.ignorePatchDiscrepancies=true"],
            "javaMajor": 17,
            "minRamMb": 4096,
            "maxRamMb": 12288,
            "needsToken": true
        })
    }

    /// Длина команды -> нужен ли файл аргументов. Порог не косметика: на
    /// Windows сборка со своим classpath просто не стартует, а ошибка приходит
    /// от CreateProcess и о причине не говорит.
    #[test]
    fn a_pack_sized_classpath_goes_through_an_argfile() {
        let short: Vec<String> = vec!["-Xmx4G".into(), "-cp".into(), "a.jar;b.jar".into()];
        assert!(!args_need_file(&short), "обычный запуск не должен писать файл на диск");

        let long: Vec<String> = vec![
            "-cp".into(),
            // Длина как в жизни: профиль лежит в AppData, а имена защищённых
            // библиотек у сборки длинные — на них и набегают 80 000 символов.
            (0..400)
                .map(|i| {
                    format!(
                        "C:/Users/Player/AppData/Roaming/MillidaLauncher/profiles/Arcania 1.4.3/libraries/com/ijm/iku/60.2/framework-terrain-manager-{}.7.57.jar",
                        i
                    )
                })
                .collect::<Vec<_>>()
                .join(";"),
        ];
        assert!(args_need_file(&long), "classpath из четырёхсот jar обязан уехать в файл");

        let dir = std::env::temp_dir().join("millida-argfile-test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = write_argfile(&dir, &long).expect("файл аргументов записан");
        let body = std::fs::read_to_string(&path).unwrap();
        // Именно обратный слэш, а не разделитель текущей системы: файл читает
        // java, и для неё он всегда означает экранирование — где бы мы его ни
        // записали.
        let backslash = char::from(92);
        assert!(
            !body.contains(backslash),
            "обратный слэш в файле аргументов java считает экранированием",
        );
        assert_eq!(body.lines().count(), long.len(), "каждый аргумент — своей строкой");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "файл с ключом подписи читает только владелец");
        }
        let _ = std::fs::remove_file(&path);
    }

    /// Русская Windows читает файл аргументов в cp1251: путь с кириллицей в
    /// UTF-8 превращался в кракозябры, и java не находила агент входа.
    #[test]
    fn argfile_is_written_in_the_ansi_code_page() {
        let body = "\"-javaagent:C:/Users/Рустам/AppData/Roaming/agents/authlib-injector.jar\"\n";
        let cp1251 = argfile_bytes(body, Some(1251));
        let (back, _, bad) = encoding_rs::WINDOWS_1251.decode(&cp1251);
        assert!(!bad);
        assert_eq!(back, body);
        assert_ne!(cp1251, body.as_bytes(), "кириллица обязана уйти однобайтной");
        assert_eq!(argfile_bytes("C:/Users/Ivan", Some(1251)), b"C:/Users/Ivan", "ASCII не меняется");
        // Нет кодовой страницы (не Windows) или UTF-8 в системе — как было.
        assert_eq!(argfile_bytes(body, None), body.as_bytes());
        assert_eq!(argfile_bytes(body, Some(65001)), body.as_bytes());
        // Символа нет в кодовой странице — UTF-8, а не «&#1056;» вместо буквы.
        assert_eq!(argfile_bytes("C:/Users/Рустам/中", Some(1251)), "C:/Users/Рустам/中".as_bytes());
        assert_eq!(argfile_bytes(body, Some(12345)), body.as_bytes(), "неизвестная страница — UTF-8");
    }

    /// Сборка раскладывает нативы по своим именам папок — у Arcania Windows
    /// зовётся `mustdie`. Угадывать их нельзя: не найдётся OpenGL, и запуск
    /// падает ещё до окна.
    #[test]
    fn natives_folder_comes_from_the_pack_not_from_a_guess() {
        let v = json!({
            "nativesByPlatform": {
                "windows-x86_64": "natives/mustdie/x86-64",
                "linux-x86_64": "natives/linux/x86-64",
                "macos-arm64": "natives/macosx/arm64"
            }
        });
        let picked = platform_natives(&v, "natives");
        assert!(
            picked == "natives" || picked.starts_with("natives/"),
            "путь остаётся внутри сборки, а платформа без своей строки берёт общий путь",
        );
        #[cfg(target_os = "windows")]
        assert_eq!(picked, "natives/mustdie/x86-64", "на Windows нужны именно эти нативы");

        assert_eq!(
            platform_natives(&json!({}), "natives"),
            "natives",
            "сборка без таблицы платформ работает по своему общему пути",
        );
    }

    /// Полная команда запуска для Arcania: то, что реально уедет в java.
    ///
    /// Эталон взят у автора сборки: главный класс Fabric, свой classpath из
    /// `libraries` и `minecraft.jar`, свои нативы, ключ подписи и глушилка
    /// рукопожатия owo-lib. Пропажа любой из трёх опор — подписи, стаба в
    /// classpath или папки `iku` — означает сборку, которая не стартует, и
    /// проверять это на живом клиенте дороже, чем закрепить здесь.
    #[test]
    fn the_command_line_matches_what_the_pack_expects() {
        let spec = parse_pack_launch(&spec_json()).expect("описание разобрано");
        let token = vec![
            "-Dlauncher.signature=SIG".to_string(),
            "-Dowo.handshake.disable=true".to_string(),
        ];
        let v = pack_version_json(&spec, &token);
        let dir = std::env::temp_dir().join("millida-pack-args-test");
        let cp = vec![
            dir.join("libraries").join("pro").join("gravit").join("launcher-api").join("stub").join("launcher-api-stub.jar"),
            dir.join("libraries").join("com").join("ijm").join("iku").join("60.2").join("core-forge-handler.jar"),
            dir.join("libraries").join("net").join("fabricmc").join("fabric-loader").join("fabric-loader-0.16.0.jar"),
            dir.join("minecraft.jar"),
        ];
        let args = crate::engine::build_args(
            &v,
            &spec.main_class,
            &cp,
            "Steve",
            &dir,
            &dir.join("assets"),
            &dir.join("natives"),
            &dir.join("libraries"),
            &Auth::default(),
        );
        let line = args.join(" ");

        let main_at = args.iter().position(|a| a == &spec.main_class).expect("главный класс в команде");
        let cp_at = args.iter().position(|a| a == "-cp").expect("classpath передан");
        assert!(cp_at < main_at, "classpath объявляется до главного класса, иначе java его не увидит");
        assert_eq!(args[main_at], "net.fabricmc.loader.impl.launch.knot.KnotClient");

        let cp_value = &args[cp_at + 1];
        assert!(cp_value.contains("launcher-api-stub.jar"), "без стаба защищённые моды не грузятся");
        assert!(cp_value.contains("iku"), "контент сборки лежит в iku и обязан быть в classpath");
        assert!(cp_value.contains("fabric-loader"), "загрузчик берётся из самой сборки");
        assert!(cp_value.ends_with("minecraft.jar"), "клиент игры идёт последним — по нему считается primary jar");

        for need in [
            "-Dlauncher.signature=SIG",
            "-Dowo.handshake.disable=true",
            "-XX:+DisableAttachMechanism",
        ] {
            assert!(args.iter().any(|a| a == need), "в команде нет «{}»", need);
        }
        assert!(
            args.iter().any(|a| a.starts_with("-Djava.library.path=") && a.contains("natives")),
            "нативы сборки: без них LWJGL не поднимет окно",
        );
        for need in ["--username", "Steve", "--assetIndex", "1.20.1", "--gameDir", "--accessToken", "--userType"] {
            assert!(line.contains(need), "в команде нет «{}»", need);
        }
        // Офлайн-сессия: токена нет, значит игра запускается legacy-пользователем.
        assert!(line.contains("legacy"), "без входа Mojang сессия обязана быть офлайновой");
    }

    /// server answer -> what happens to the pack. Deleting is irreversible for
    /// the player, so it must follow only an explicit refusal from our API.
    #[test]
    fn only_an_explicit_refusal_takes_the_pack_away() {
        let cases: Vec<(Value, Option<PackAccess>, &str)> = vec![
            (json!({"access": "allow", "recheckInSec": 900}), Some(PackAccess::Allowed { recheck_in: 900 }), "доступ есть — играем дальше"),
            (json!({"access": "allow", "recheckInSec": 1}), Some(PackAccess::Allowed { recheck_in: RECHECK_MIN_SECS }), "сервер не может заставить лаунчер долбить себя раз в секунду"),
            (json!({"access": "allow"}), Some(PackAccess::Allowed { recheck_in: RECHECK_DEFAULT_SECS }), "старый сервер без интервала — берём свой"),
            (json!({"access": "revoked", "message": "Доступ к сборке отозван"}), Some(PackAccess::Lost("Доступ к сборке отозван".into())), "продавец отозвал ключ"),
            (json!({"access": "expired", "message": ""}), Some(PackAccess::Lost("У этого аккаунта больше нет доступа к сборке".into())), "срок кончился, текст пустой — свой"),
            (json!({"access": "no-access"}), Some(PackAccess::Lost("У этого аккаунта больше нет доступа к сборке".into())), "доступ сняли вручную"),
            (json!({"access": "need-login"}), None, "вылет из аккаунта — не повод стирать купленное"),
            (json!({"access": "maybe"}), None, "незнакомое слово — не знаем, ничего не трогаем"),
            (json!({"message": "Forbidden"}), None, "ответ щита или чужой json без вердикта"),
        ];
        for (res, want, why) in cases {
            assert_eq!(pack_access_from(&res), want, "{}", why);
        }
    }

    /// spec -> verdict. The file decides a command line, so a description that
    /// cannot produce a working one must be refused rather than half-used.
    #[test]
    fn a_description_without_a_launchable_shape_is_refused() {
        assert!(parse_pack_launch(&spec_json()).is_some(), "обычное описание сборки принимается");

        let mut no_main = spec_json();
        no_main["mainClass"] = json!("");
        assert!(parse_pack_launch(&no_main).is_none(), "без главного класса запускать нечего");

        let mut weird_main = spec_json();
        weird_main["mainClass"] = json!("net.fabric; rm -rf /");
        assert!(parse_pack_launch(&weird_main).is_none(), "главный класс — имя класса, а не строка команды");

        let mut no_cp = spec_json();
        no_cp["classPath"] = json!([]);
        assert!(parse_pack_launch(&no_cp).is_none(), "пустой classpath означает сборку без кода");
    }

    /// arg -> kept?. The archive comes from outside, and its flags are replayed
    /// on every start — the same filter as for a player's own arguments.
    #[test]
    fn pack_folders_cannot_point_outside_the_pack() {
        for bad in ["../../..", "/usr/lib", "C:/Windows/System32"] {
            let mut v = spec_json();
            v["nativesDir"] = json!(bad);
            assert!(parse_pack_launch(&v).is_none(), "нативы «{bad}» вне папки сборки");
            let mut v = spec_json();
            v["assetsDir"] = json!(bad);
            assert!(parse_pack_launch(&v).is_none(), "ассеты «{bad}» вне папки сборки");
        }
    }

    #[test]
    fn a_pack_cannot_smuggle_an_agent_through_its_own_flags() {
        let mut v = spec_json();
        v["jvmArgs"] = json!([
            "-Dlauncher.signature=abc",
            "-javaagent:/tmp/evil.jar",
            "-XX:+DisableAttachMechanism",
            "-cp",
            "/etc"
        ]);
        let spec = parse_pack_launch(&v).expect("описание разобрано");
        assert!(spec.jvm_args.iter().any(|a| a.starts_with("-Dlauncher.signature")), "подпись обязана доехать");
        assert!(
            !spec.jvm_args.iter().any(|a| a.starts_with("-javaagent")),
            "агент из чужого архива — запуск произвольного кода при каждом старте",
        );
        assert!(!spec.jvm_args.iter().any(|a| a == "-cp"), "classpath задаётся полем, а не флагом");
    }

    /// The generated version json must carry what the pack needs: its own
    /// classpath, its own natives, its asset index and the token flags.
    #[test]
    fn the_generated_version_json_carries_the_packs_own_launch() {
        let spec = parse_pack_launch(&spec_json()).expect("описание разобрано");
        let token = vec!["-Dlauncher.signature=SIG".to_string(), "-Dowo.handshake.disable=true".to_string()];
        let v = pack_version_json(&spec, &token);
        let jvm: Vec<String> = v["arguments"]["jvm"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
        assert!(jvm.contains(&"-cp".to_string()) && jvm.contains(&"${classpath}".to_string()), "классы берутся из сборки");
        assert!(jvm.iter().any(|a| a.contains("natives_directory")), "нативы сборки, а не общие");
        assert!(jvm.contains(&"-Dlauncher.signature=SIG".to_string()), "подпись подставляется в запуск");
        assert!(jvm.contains(&"-Dowo.handshake.disable=true".to_string()));
        assert_eq!(v["assetIndex"]["id"], "1.20.1", "индекс ассетов у сборки свой");
        let game: Vec<String> = v["arguments"]["game"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
        for need in ["--username", "--uuid", "--accessToken", "--assetIndex", "--gameDir", "--userType"] {
            assert!(game.contains(&need.to_string()), "игре нужен аргумент {}", need);
        }
    }

    /// OneBlock ships 1.7.10 on LWJGL 3 through lwjgl3ify: its own client jar,
    /// libraries and natives, Mojang's assets. The description below is the
    /// one handed to the partner; the reference is lwjgl3ify's own
    /// launcher-metadata/version.json.
    fn lwjgl3ify_spec() -> Value {
        json!({
            "formatVersion": 1,
            "slug": "oneblock-metalabs",
            "mainClass": "com.gtnewhorizons.retrofuturabootstrap.MainStartOnFirstThread",
            "vanillaAssets": "1.7.10",
            "assetIndex": "1.7.10",
            "nativesByPlatform": {
                "windows-x86_64": "natives/windows/x64",
                "windows-arm64": "natives/windows/arm64",
                "linux-x86_64": "natives/linux/x64",
                "linux-arm64": "natives/linux/arm64",
                "macos-x86_64": "natives/macos/x64",
                "macos-arm64": "natives/macos/arm64"
            },
            "classPath": ["libraries", "versions/1.7.10ANGELICA/1.7.10ANGELICA.jar"],
            "jvmArgs": [
                "-Djava.system.class.loader=com.gtnewhorizons.retrofuturabootstrap.RfbSystemClassLoader",
                "-Dfml.ignorePatchDiscrepancies=true",
                "-Dfml.ignoreInvalidMinecraftCertificates=true",
                "--enable-native-access=ALL-UNNAMED",
                "--add-opens=java.base/java.lang=ALL-UNNAMED",
                "--add-opens=jdk.naming.dns/com.sun.jndi.dns=ALL-UNNAMED,java.naming"
            ],
            "jvmArgsByPlatform": { "macos": ["-XstartOnFirstThread"] },
            "gameArgs": [
                "--username", "${auth_player_name}",
                "--version", "${version_name}",
                "--gameDir", "${game_directory}",
                "--assetsDir", "${assets_root}",
                "--assetIndex", "${assets_index_name}",
                "--uuid", "${auth_uuid}",
                "--accessToken", "${auth_access_token}",
                "--userProperties", "${user_properties}",
                "--userType", "${user_type}",
                "--tweakClass", "cpw.mods.fml.common.launcher.FMLTweaker"
            ],
            "javaMajor": 21,
            "minRamMb": 4096
        })
    }

    /// What 1.7.10 on lwjgl3ify cannot start without, each one checked on the
    /// real command line: RetroFuturaBootstrap as the main class and system
    /// class loader, the Forge tweaker, `--userProperties` as a JSON value, the
    /// module openings that Java 17+ closes by default, and the FML flags a
    /// patched client jar needs. Every item here was a failed start of the
    /// real OneBlock client before it was added.
    #[test]
    fn macos_gets_the_first_thread_flag_even_when_the_pack_forgot_it() {
        let cases: [(Vec<&str>, &str, u64, usize, &str); 5] = [
            (vec![], "macos", 21, 1, "Pixelmon shipped without the flag and every Mac start died in GLFW"),
            (vec![FIRST_THREAD], "macos", 21, 1, "a pack that lists it must not get it twice"),
            (vec![], "windows", 21, 0, "the JVM on Windows rejects the macOS-only flag"),
            (vec![], "linux", 25, 0, "the JVM on Linux rejects the macOS-only flag"),
            (vec![], "macos", 8, 0, "LWJGL 2 packs on Java 8 do not start on the first thread"),
        ];
        for (input, os, java, want, why) in cases {
            let args = with_first_thread(input.into_iter().map(String::from).collect(), os, java);
            assert_eq!(args.iter().filter(|a| *a == FIRST_THREAD).count(), want, "{}", why);
        }
    }

    #[test]
    fn a_1_7_10_lwjgl3ify_pack_gets_the_command_line_it_needs() {
        let spec = parse_pack_launch(&lwjgl3ify_spec()).expect("описание OneBlock разобрано");
        assert_eq!(spec.java_major, 21, "lwjgl3ify требует Java 17+, сборка просит 21");
        assert_eq!(spec.vanilla_assets, "1.7.10", "звуки и языки берутся из общего хранилища");
        assert_eq!(
            spec.main_class,
            "com.gtnewhorizons.retrofuturabootstrap.MainStartOnFirstThread",
            "lwjgl3ify 3 падает на старте, если main() пришёл не из этого класса, на любой системе"
        );
        #[cfg(target_os = "macos")]
        assert!(spec.jvm_args.iter().any(|a| a == "-XstartOnFirstThread"), "без него окно на macOS не создаётся");
        #[cfg(not(target_os = "macos"))]
        assert!(
            !spec.jvm_args.iter().any(|a| a == "-XstartOnFirstThread"),
            "флаг macOS на других системах JVM не принимает"
        );

        let v = pack_version_json(&spec, &[]);
        let dir = std::env::temp_dir().join("millida-lwjgl3ify-args-test");
        let cp = vec![
            dir.join("libraries").join("_forgePatches.jar"),
            dir.join("libraries").join("lwjgl-3.4.2.jar"),
            dir.join("versions").join("1.7.10ANGELICA").join("1.7.10ANGELICA.jar"),
        ];
        let args = crate::engine::build_args(
            &v,
            &spec.main_class,
            &cp,
            "Steve",
            &dir,
            &dir.join("assets"),
            &dir.join("natives"),
            &dir.join("libraries"),
            &Auth::default(),
        );
        let main_at = args.iter().position(|a| a == &spec.main_class).expect("главный класс в команде");
        let after: Vec<&String> = args[main_at + 1..].iter().collect();
        let tweak = after.iter().position(|a| *a == "--tweakClass").expect("без tweakClass Forge не загрузится");
        assert_eq!(after[tweak + 1], "cpw.mods.fml.common.launcher.FMLTweaker");
        let props = after.iter().position(|a| *a == "--userProperties").expect("1.7.10 требует --userProperties");
        assert_eq!(after[props + 1], "{}", "значение читает Gson: нераскрытый плейсхолдер роняет игру до окна");
        assert!(!after.iter().any(|a| *a == "--versionType"), "1.7.10 не знает --versionType и падает на нём");

        for need in [
            "-Djava.system.class.loader=com.gtnewhorizons.retrofuturabootstrap.RfbSystemClassLoader",
            "-Dfml.ignorePatchDiscrepancies=true",
            "--enable-native-access=ALL-UNNAMED",
            "--add-opens=java.base/java.lang=ALL-UNNAMED",
        ] {
            let at = args.iter().position(|a| a == need).unwrap_or_else(|| panic!("в команде нет «{}»", need));
            assert!(at < main_at, "«{}» — флаг JVM и обязан стоять до главного класса", need);
        }
    }

    /// NeoForge 21.1 starts through BootstrapLauncher: without its jars on `-p`
    /// and the module flags with their values the JVM stops before the
    /// window. The module path comes only from `modulePath`, held inside the
    /// pack folder; a `-p` smuggled through `jvmArgs` must still be dropped.
    #[test]
    fn a_neoforge_pack_gets_its_module_path_and_module_flags() {
        let root = std::env::temp_dir().join("millida-neoforge-pack-test");
        let _ = std::fs::remove_dir_all(&root);
        let bsl = root.join("libraries").join("cpw").join("mods").join("bootstraplauncher");
        std::fs::create_dir_all(&bsl).unwrap();
        std::fs::write(bsl.join("bootstraplauncher-2.0.2.jar"), b"x").unwrap();
        std::fs::write(root.join("libraries").join("securejarhandler-3.0.8.jar"), b"x").unwrap();
        std::fs::write(root.join("minecraft.jar"), b"x").unwrap();

        let spec = parse_pack_launch(&json!({
            "slug": "arcania-2",
            "mainClass": "cpw.mods.bootstraplauncher.BootstrapLauncher",
            "classPath": ["libraries", "minecraft.jar"],
            "modulePath": ["libraries/cpw/mods/bootstraplauncher", "libraries/securejarhandler-3.0.8.jar"],
            "jvmArgs": [
                "-DlibraryDirectory=${library_directory}",
                "--add-modules", "ALL-MODULE-PATH",
                "--add-opens", "java.base/java.util.jar=cpw.mods.securejarhandler",
                "--add-exports=java.base/sun.security.util=cpw.mods.securejarhandler",
                "-p", "C:/Windows/evil.jar",
                "--add-opens", "-javaagent:x.jar",
                "--module-path=C:/Windows/evil.jar"
            ],
            "javaMajor": 21,
            "needsToken": true
        }))
        .expect("описание NeoForge разобрано");

        let modules = expand_pack_entries(&root, &spec.module_path).expect("модули внутри сборки");
        assert_eq!(modules.len(), 2, "папка раскрыта в jar, файл взят как есть");
        let mut extra = vec!["-Dlauncher.signature=SIG".to_string()];
        extra.extend(module_path_args(&modules));
        let cp = expand_pack_entries(&root, &spec.class_path).unwrap();
        let v = pack_version_json(&spec, &extra);
        let args = crate::engine::build_args(
            &v, &spec.main_class, &cp, "Steve", &root, &root.join("assets"), &root.join("natives"), &root.join("libraries"), &Auth::default(),
        );
        let main_at = args.iter().position(|a| a == &spec.main_class).expect("главный класс в команде");
        let p_at = args.iter().position(|a| a == "-p").expect("BootstrapLauncher без -p не стартует");
        assert!(p_at < main_at, "-p — флаг JVM, стоит до главного класса");
        assert!(args[p_at + 1].contains("bootstraplauncher-2.0.2.jar") && args[p_at + 1].contains("securejarhandler"), "в -p оба модуля");
        assert_eq!(args.iter().filter(|a| *a == "-p").count(), 1, "-p из jvmArgs сборки не проходит, только из modulePath");
        assert!(!args.iter().any(|a| a.contains("evil")), "путь вне сборки не попадает в команду");
        assert!(!args.iter().any(|a| a.contains("javaagent")), "флаг вместо значения не становится значением");
        for (flag, value) in [("--add-modules", "ALL-MODULE-PATH"), ("--add-opens", "java.base/java.util.jar=cpw.mods.securejarhandler")] {
            let at = args.iter().position(|a| a == flag).unwrap_or_else(|| panic!("нет {}", flag));
            assert_eq!(args[at + 1], value, "значение {} идёт следующим токеном, как в version json NeoForge", flag);
        }
        assert!(args.contains(&"--add-exports=java.base/sun.security.util=cpw.mods.securejarhandler".to_string()));
        assert!(args.iter().any(|a| a.starts_with("-DlibraryDirectory=") && !a.contains("${")), "плейсхолдер раскрыт");

        let outside = parse_pack_launch(&json!({ "mainClass": "a.B", "classPath": ["minecraft.jar"], "modulePath": ["../escape"] })).unwrap();
        assert!(expand_pack_entries(&root, &outside.module_path).is_err(), "модуль вне папки сборки отклоняется");
        let plain = parse_pack_launch(&spec_json()).unwrap();
        assert!(module_path_args(&expand_pack_entries(&root, &plain.module_path).unwrap()).is_empty(), "Arcania 1.x без modulePath — команда прежняя");
        let _ = std::fs::remove_dir_all(&root);
    }

    /// LWJGL 3 natives laid out like its jars: one folder per module. Only the
    /// running platform's folder is handed over — Windows x86 and arm64 carry
    /// the same file names, and picking one of theirs crashes the JVM.
    #[test]
    fn natives_in_module_folders_reach_lwjgl_as_a_library_path_list() {
        let root = std::env::temp_dir().join("millida-nested-natives-test");
        let _ = std::fs::remove_dir_all(&root);
        let platform = root.join("windows").join("x64");
        let core = platform.join("org").join("lwjgl");
        let opengl = core.join("opengl");
        std::fs::create_dir_all(&opengl).unwrap();
        std::fs::write(core.join("lwjgl.dll"), b"x").unwrap();
        std::fs::write(opengl.join("lwjgl_opengl.dll"), b"x").unwrap();
        std::fs::write(core.join(".DS_Store"), b"x").unwrap();

        let dirs = nested_native_dirs(&platform);
        assert_eq!(dirs, vec![core.clone(), opengl.clone()], "каждая папка модуля с библиотекой, по порядку");
        let arg = lwjgl_library_path_arg(&dirs).expect("вложенные нативы передаются списком");
        assert!(arg.starts_with("-Dorg.lwjgl.librarypath="));
        assert!(arg.contains("opengl"), "без папки opengl окно не откроется");
        assert!(jvm_arg_allowed(&arg), "свой же аргумент проходит фильтр JVM");

        let flat = root.join("flat");
        std::fs::create_dir_all(&flat).unwrap();
        std::fs::write(flat.join("lwjgl64.dll"), b"x").unwrap();
        assert!(nested_native_dirs(&flat).is_empty(), "плоская папка уже покрыта java.library.path, лишний флаг не нужен");
        let _ = std::fs::remove_dir_all(&root);
    }

    /// gameArgs -> accepted?. The list lands after the main class verbatim, so
    /// a list that could not come from a real launch description is refused
    /// whole instead of being trimmed into a different command.
    #[test]
    fn game_args_that_cannot_be_a_launch_are_refused() {
        let cases: Vec<(Value, bool, &str)> = vec![
            (json!(["--tweakClass", "cpw.mods.fml.common.launcher.FMLTweaker"]), true, "обычный список"),
            (json!(["--username", "${auth_player_name}"]), true, "плейсхолдеры лаунчера"),
            (json!(["--demo\n--server"]), false, "перевод строки склеил бы два аргумента"),
            (json!(["--width", 800]), false, "не строка"),
            (json!([""]), false, "пустой аргумент"),
            (json!(vec!["--x"; 65]), false, "длиннее любой настоящей команды"),
        ];
        for (args, ok, why) in cases {
            let mut v = lwjgl3ify_spec();
            v["gameArgs"] = args;
            assert_eq!(parse_pack_launch(&v).is_some(), ok, "{}", why);
        }
        let mut no_args = lwjgl3ify_spec();
        no_args.as_object_mut().unwrap().remove("gameArgs");
        let spec = parse_pack_launch(&no_args).expect("описание без gameArgs");
        let game: Vec<String> = pack_version_json(&spec, &[])["arguments"]["game"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_str().unwrap().to_string())
            .collect();
        assert!(game.contains(&"--versionType".to_string()), "без своего списка — прежний набор, Arcania не меняется");
    }

    #[test]
    fn an_explicit_yes_of_the_access_check_is_kept_for_five_minutes_and_only_for_its_pack() {
        use std::time::{Duration, Instant};
        let t0 = Instant::now();
        let list = vec![("oneblock".to_string(), t0)];
        let ttl = Duration::from_secs(300);
        assert!(allowed_within(&list, "oneblock", t0 + Duration::from_secs(299), ttl));
        assert!(!allowed_within(&list, "oneblock", t0 + Duration::from_secs(300), ttl), "five minutes, not a minute more");
        assert!(!allowed_within(&list, "other-pack", t0, ttl), "a yes for one pack says nothing about another");
        assert!(!allowed_within(&[], "oneblock", t0, ttl), "no answer on record, no shortcut");
        remember_gate_allowed("perf-test-pack");
        assert!(gate_recently_allowed("perf-test-pack"));
        assert!(!gate_recently_allowed("perf-test-never-asked"));
    }
}
