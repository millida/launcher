// The game closed right after start: builds a clear message for the player and a short reason for the statistics.
// The home folder in the text is replaced with "~". Tokens are not cut out separately (a JVM log usually has none).
//! Игра вышла сразу после старта: что сказать игроку и что отправить в
//! телеметрию. Телеметрия хранит 120 символов, и в 1.0.115 их целиком съедали
//! строки `[authlib-injector] [INFO] Logging file: …` — настоящая причина
//! («Unrecognized option: -p») стояла ниже и не доезжала (25.09.2026).

use crate::engine::mask_home;
use std::path::{Path, PathBuf};

/// Убирает файл аргументов при любом выходе из запуска, в том числе по ошибке
/// и после повторного старта: в нём ключ подписи сборки.
pub(crate) struct ArgfileGuard(pub(crate) Option<PathBuf>);

impl Drop for ArgfileGuard {
    fn drop(&mut self) {
        if let Some(p) = self.0.take() {
            super::drop_argfile_later(p);
        }
    }
}

/// Сколько строк лога показываем под сводкой.
const TAIL_LINES: usize = 20;
/// Сколько ключевых строк ставим в сводку.
const KEY_LINES: usize = 2;

/// Шум, который JVM и агент печатают при каждом старте.
fn is_noise(line: &str) -> bool {
    let t = line.trim();
    if t.is_empty() || t == "#" {
        return true;
    }
    let low = t.to_ascii_lowercase();
    low.starts_with("[authlib-injector] [info]")
        || low.starts_with("[authlib-injector] [debug]")
        || low.starts_with("picked up java_tool_options")
        || low.starts_with("picked up _java_options")
}

const KEY_MARKERS: [&str; 10] = [
    "error",
    "exception",
    "unrecognized",
    "could not",
    "cannot",
    "failed",
    "fatal",
    "invalid",
    "not supported",
    "unsupported",
];

fn is_key(line: &str) -> bool {
    let low = line.to_ascii_lowercase();
    // «Error: Could not create the Java Virtual Machine.» и «A fatal exception
    // has occurred» — следствие, а не причина: они всегда идут следом.
    if low.contains("could not create the java virtual machine") || low.contains("a fatal exception has occurred") {
        return false;
    }
    KEY_MARKERS.iter().any(|m| low.contains(m))
}

/// Код выхода по-человечески. Отрицательный код на Windows — это NTSTATUS,
/// и в десятичном виде (-1073741819) его не узнать: 0xC0000005 узнают все.
pub(crate) fn exit_code_text(code: Option<i32>) -> (String, Option<&'static str>) {
    let (Some(c), Some(tag)) = (code, exit_tag(code)) else { return ("без кода".into(), None) };
    if c >= 0 {
        return (tag, None);
    }
    let what = match c as u32 {
        0xC000_0005 => Some("нарушение доступа к памяти — обнови драйвер видеокарты и проверь, не мешает ли антивирус"),
        0xC000_0135 | 0xC000_007B => Some("не найдена системная библиотека — поставь Microsoft Visual C++ Redistributable"),
        0xC000_0142 => Some("библиотека не запустилась — перезагрузи компьютер и проверь антивирус"),
        0xC000_00FD => Some("переполнение стека"),
        0xC000_0409 => Some("аварийное завершение — обнови драйвер видеокарты"),
        0xC000_0017 | 0xC000_012D => Some("не хватило памяти — закрой лишние программы или уменьши память игре"),
        _ => None,
    };
    (tag, what)
}

/// The exit code as support reads it: decimal, or the NTSTATUS in hex.
pub(crate) fn exit_tag(code: Option<i32>) -> Option<String> {
    code.map(|c| if c >= 0 { c.to_string() } else { format!("0x{:08X}", c as u32) })
}

/// STATUS_APPLICATION_HANG: окно перестало отвечать, и Windows завершила игру. Первая ошибка из лога
/// тут ни при чём: 14 500 зависаний за неделю показывались вылетом со случайной причиной (23.12.2026).
const EXIT_HUNG: &str = "0xCFFFFFFF";

/// Игра зависла, а не упала. Отчёт о вылете важнее кода: упавшая игра тоже может не закрыть окно.
pub(crate) fn hung(exit: &str, has_report: bool) -> bool {
    exit == EXIT_HUNG && !has_report
}

/// How a game ends when it is killed by the player, another program or the system past the launcher:
/// a signal, and on Windows the code the task manager leaves.
const EXIT_KILLED: [&str; 4] = ["sig9", "sig15", "137", "143"];
const EXIT_TASK_MANAGER: &str = "1";
/// Java ends with 1 by itself as well, and then it has said why.
const JAVA_SAID_WHY: [&str; 5] = [
    "exception in thread \"",
    "unsupportedclassversionerror",
    "error: could not find or load main class",
    "error occurred during initialization of",
    "-javaagent failed",
];

/// The game was closed from outside, it did not crash: whatever error the log holds, the game lived on
/// after it. On 24.12.2026 a game closed so in a running world cost the player the Millida mod.
pub(crate) fn closed_from_outside(exit: &str, has_report: bool, log: &str) -> bool {
    if has_report {
        return false;
    }
    EXIT_KILLED.contains(&exit)
        || (exit == EXIT_TASK_MANAGER
            && !log.lines().map(str::to_lowercase).any(|l| JAVA_SAID_WHY.iter().any(|m| l.contains(m)))
            && super::crashcause::loader_findings(log).is_empty())
}

/// What the Millida mod wrote about a game that stopped answering: it watches the frames from
/// inside and leaves this file only while the game stands still.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Freeze {
    /// The four frames the game stood in.
    pub at: String,
    pub stack: String,
    /// «phase=game seconds=41 gc=93 heap=4012/4096»: how long, and whether it was the memory.
    pub detail: String,
}

pub(crate) const FREEZE_FILE: &str = "logs/millida-freeze.txt";

pub(crate) fn freeze_in(text: &str) -> Option<Freeze> {
    let mut f = Freeze::default();
    let (mut facts, mut stack) = (vec![], vec![]);
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        match line.split_once('=') {
            Some(("at", v)) if f.at.is_empty() => f.at = v.to_string(),
            Some((k @ ("phase" | "seconds" | "gc" | "heap"), v)) => facts.push(format!("{k}={v}")),
            _ => stack.push(line.trim_start_matches("at ")),
        }
    }
    f.stack = stack.join(" | ");
    f.detail = facts.join(" ");
    (!f.at.is_empty()).then_some(f)
}

/// Кадр падения JVM из hs_err: исключение и «Problematic frame», одной строкой.
pub(crate) fn native_frame_line(hs: &str) -> String {
    let exc = hs.lines().map(|l| l.trim_start_matches('#').trim()).find(|l| {
        l.starts_with("EXCEPTION_") || l.starts_with("SIGSEGV") || l.starts_with("SIGBUS") || l.contains("insufficient memory")
    });
    let frame = hs.find("# Problematic frame:").and_then(|i| {
        hs[i..].lines().nth(1).map(|l| l.trim_start_matches('#').trim()).filter(|l| !l.is_empty())
    });
    let exc = exc.map(|e| e.split(" at pc=").next().unwrap_or(e).trim());
    [exc, frame].into_iter().flatten().collect::<Vec<_>>().join(" | ")
}

/// How the game process ended, for the crash statistics. A log that stops in
/// the middle of loading with no exception and no JVM report says nothing by
/// itself; the code tells a driver fault from a kill or an exit of the game's own.
pub(crate) fn exit_of(status: &std::process::ExitStatus) -> String {
    if let Some(tag) = exit_tag(status.code()) {
        return tag;
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(sig) = status.signal() {
            return format!("sig{}", sig);
        }
    }
    String::new()
}

/// Сводка первой строкой, полный хвост лога — ниже. Сводка: код и одна-две
/// строки с ошибкой; домашняя папка свёрнута в `~`.
/// Java 8 не нашла класс агента скинов: путь к нему с нелатинскими буквами (authlib.rs, needs_ascii_agent).
pub(crate) const JAVA8_AGENT_PATH: &str =
    "Java 8 не загрузила агент скинов из папки с нелатинскими буквами в имени. Выбери Java 17 в параметрах сборки";

pub(crate) fn java8_agent_path_failed(log: &str) -> bool {
    log.contains("authlibinjector.Premain") && log.to_ascii_lowercase().contains("processing of -javaagent failed")
}

pub(crate) fn early_exit_message(code: Option<i32>, log: &str) -> String {
    let lines: Vec<&str> = log.lines().filter(|l| !is_noise(l)).collect();
    let tail: Vec<&str> = lines.iter().rev().take(TAIL_LINES).rev().copied().collect();
    let mut key: Vec<&str> = vec![];
    // Причина известна — одна понятная строка вместо стектрейса.
    let java8_agent = java8_agent_path_failed(log);
    if java8_agent {
        key.push(JAVA8_AGENT_PATH);
    }
    for (i, l) in lines.iter().enumerate() {
        if java8_agent || key.len() >= KEY_LINES {
            break;
        }
        if !is_key(l) {
            continue;
        }
        key.push(l);
        // «Error occurred during initialization of VM» — только заголовок,
        // причина на следующей строке («Multiple garbage collectors selected»).
        if l.to_ascii_lowercase().contains("error occurred during initialization") {
            if let Some(next) = lines.get(i + 1).filter(|n| !is_key(n)) {
                key.push(next);
            }
        }
    }
    if key.is_empty() {
        key = tail.iter().rev().take(1).copied().collect();
    }
    let (code, what) = exit_code_text(code);
    let head = match what {
        Some(w) => format!("Игра не запустилась (код {} — {})", code, w),
        None => format!("Игра не запустилась (код {})", code),
    };
    let summary = key.iter().map(|l| l.trim()).collect::<Vec<_>>().join(" | ");
    let mut out = if summary.is_empty() { format!("{}.", head) } else { format!("{}: {}", head, summary) };
    if !tail.is_empty() {
        out.push('\n');
        out.push_str(&tail.join("\n"));
    }
    mask_home(&out)
}

/// Приметы рантайма, у которого не хватает частей: JVM даже не начинает
/// работу. Лечится только переустановкой Java.
pub(crate) fn broken_runtime(log: &str) -> bool {
    const MARKERS: [&str; 9] = [
        "could not find java.dll",
        "could not find java se runtime environment",
        "error: missing `server' jvm",
        "error: could not open `",
        "error loading: ",
        "java/lang/noclassdeffounderror: java/lang/object",
        "failed setting boot class path",
        "error in opening jar file",
        "error loading java.security file",
    ];
    log.to_ascii_lowercase()
        .lines()
        .filter(|l| !l.contains(super::pack_launch::ARGFILE_NAME))
        .any(|l| MARKERS.iter().any(|m| l.contains(m)) || unreadable_class_library(l))
}

fn unreadable_class_library(low_line: &str) -> bool {
    let line = low_line.trim();
    line.starts_with("unable to load ") && ["lib\\modules", "lib/modules"].iter().any(|file| line.ends_with(file))
}

const JDK_CLASS_PREFIXES: [&str; 11] = [
    "java/",
    "jdk/",
    "sun/",
    "com/sun/imageio/",
    "com/sun/media/sound/",
    "javax/crypto/",
    "javax/imageio/",
    "javax/net/",
    "javax/security/",
    "javax/sound/",
    "javax/swing/",
];

const CLASS_FORMAT_HEADS: [&str; 4] = [
    "java.lang.ClassFormatError: ",
    "Caused by: java.lang.ClassFormatError: ",
    "java.lang.ExceptionInInitializerError: Exception java.lang.ClassFormatError: ",
    "Caused by: java.lang.ExceptionInInitializerError: Exception java.lang.ClassFormatError: ",
];

pub(crate) fn corrupted_class_library(log: &str) -> bool {
    log.lines().any(|line| {
        let line = line.trim_end();
        let thrown = match line.strip_prefix("Exception in thread \"") {
            Some(rest) => rest.split_once("\" ").map_or(line, |(_, thrown)| thrown),
            None => line,
        };
        CLASS_FORMAT_HEADS
            .iter()
            .find_map(|head| thrown.strip_prefix(head))
            .and_then(|reason| reason.strip_prefix("Incompatible magic value ").or_else(|| reason.strip_prefix("Unknown constant tag ")))
            .and_then(|rest| rest.split_once(" in class file "))
            .is_some_and(|(value, class)| {
                !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()) && JDK_CLASS_PREFIXES.iter().any(|p| class.starts_with(p))
            })
    })
}

const RUNTIME_DATA_FILES: [&str; 4] = ["tzdb.dat", "cacerts", "java.security", "currency.data"];

pub(crate) fn runtime_data_missing(log: &str) -> bool {
    log.lines().any(|line| {
        let Some((_, rest)) = line.split_once("java.io.FileNotFoundException: ") else { return false };
        let path = rest.split(" (").next().unwrap_or(rest).replace('\\', "/").to_ascii_lowercase();
        path.contains("/lib/") && RUNTIME_DATA_FILES.iter().any(|f| path.ends_with(&format!("/{}", f)))
    })
}

/// Файла Java нет: рантайм удалил антивирус или чистильщик — ставим заново.
pub(crate) fn spawn_missing(e: &std::io::Error) -> bool {
    e.kind() == std::io::ErrorKind::NotFound || matches!(e.raw_os_error(), Some(2) | Some(3))
}

/// Запуск запретили или файл занят: чаще всего антивирус проверяет java.exe,
/// и через пару секунд он его отпускает.
pub(crate) fn spawn_blocked(e: &std::io::Error) -> bool {
    e.kind() == std::io::ErrorKind::PermissionDenied || matches!(e.raw_os_error(), Some(5) | Some(32) | Some(225))
}

/// Resident engines by process name. Third-party products come first: Defender
/// keeps MsMpEng running in passive mode next to them, so it is named only alone.
const ANTIVIRUS_PROCESSES: [(&str, &str); 19] = [
    ("avp.exe", "Kaspersky"),
    ("avpui.exe", "Kaspersky"),
    ("ekrn.exe", "ESET"),
    ("avastsvc.exe", "Avast"),
    ("avgsvc.exe", "AVG"),
    ("bdservicehost.exe", "Bitdefender"),
    ("vsserv.exe", "Bitdefender"),
    ("mcshield.exe", "McAfee"),
    ("mfemms.exe", "McAfee"),
    ("nortonsecurity.exe", "Norton"),
    ("360tray.exe", "360 Total Security"),
    ("dwservice.exe", "Dr.Web"),
    ("spideragent.exe", "Dr.Web"),
    ("avguard.exe", "Avira"),
    ("sophoshealth.exe", "Sophos"),
    ("mbamservice.exe", "Malwarebytes"),
    ("psanhost.exe", "Panda"),
    ("coreserviceshell.exe", "Trend Micro"),
    ("msmpeng.exe", "Microsoft Defender"),
];

pub(crate) fn antivirus_from_processes<'a>(names: impl Iterator<Item = &'a str> + Clone) -> Option<&'static str> {
    ANTIVIRUS_PROCESSES.iter().find_map(|(exe, product)| {
        names.clone().any(|n| n.eq_ignore_ascii_case(exe)).then_some(*product)
    })
}

/// Which antivirus is running, to name it in the advice. Only asked on a failed start.
pub(crate) fn running_antivirus() -> Option<&'static str> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let names: Vec<String> = sys.processes().values().map(|p| p.name().to_string_lossy().into_owned()).collect();
    antivirus_from_processes(names.iter().map(String::as_str))
}

/// Error 225 is Windows saying the file was flagged as a virus, not a plain denial.
pub(crate) fn spawn_flagged_as_virus(e: &std::io::Error) -> bool {
    e.raw_os_error() == Some(225)
}

pub(crate) fn antivirus_hint(e: &std::io::Error, av: Option<&str>) -> String {
    let denied = e.kind() == std::io::ErrorKind::PermissionDenied || matches!(e.raw_os_error(), Some(5) | Some(225));
    let busy = e.raw_os_error() == Some(32);
    let missing = spawn_missing(e);
    match (av, spawn_flagged_as_virus(e), denied, busy, missing) {
        (Some(name), true, _, _, _) => format!("Антивирус {} принял Java за угрозу и заблокировал. Верни файл из карантина и добавь папку лаунчера в исключения {}", name, name),
        (None, true, _, _, _) => "Антивирус принял Java за угрозу и заблокировал. Верни файл из карантина и добавь папку лаунчера в исключения антивируса".into(),
        (Some(name), _, true, _, _) => format!("Java не дал запустить антивирус {} — добавь папку лаунчера в его исключения и запусти ещё раз", name),
        (None, _, true, _, _) => "Java не дал запустить антивирус — добавь папку лаунчера в его исключения и запусти ещё раз".into(),
        (_, _, _, true, _) => "Файл Java занят другой программой (чаще всего антивирусом) — подожди минуту и запусти ещё раз".into(),
        (Some(name), _, _, _, true) => format!("Файл Java пропал сразу после установки — его удаляет антивирус {}. Верни файл из карантина и добавь папку лаунчера в исключения", name),
        _ => String::new(),
    }
}

/// «Запуск Java: причина — путь», и для запрета — что с этим делать.
pub(crate) fn spawn_failure(e: &std::io::Error, java: &Path) -> String {
    let needs_av = spawn_blocked(e) || spawn_missing(e);
    let av = if needs_av { running_antivirus() } else { None };
    let path = mask_home(&java.to_string_lossy());
    let hint = antivirus_hint(e, av);
    if hint.is_empty() {
        format!("Запуск Java: {} — {}", e, path)
    } else {
        format!("Запуск Java: {} — {}. {}", e, path, hint)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_freeze_report_of_the_mod_is_read() {
        let text = "seconds=41\nphase=game\ngc=93\nheap=4012/4096\nat=a.B.c < a.B.d < e.F.g < h.I.j\n\tat a.B.c(B.java:10)\n\tat a.B.d(B.java:20)\n";
        let f = freeze_in(text).expect("a report");
        assert_eq!(f.at, "a.B.c < a.B.d < e.F.g < h.I.j");
        assert_eq!(f.stack, "a.B.c(B.java:10) | a.B.d(B.java:20)");
        assert_eq!(f.detail, "seconds=41 phase=game gc=93 heap=4012/4096");
        assert_eq!(freeze_in("seconds=41\n"), None, "cut off before it said where");
    }

    #[test]
    fn real_error_comes_first_not_agent_noise() {
        let log = "[authlib-injector] [INFO] Logging file: C:\\Users\\User\\AppData\\Roaming\\net.millida.launcher\\logs\\authlib.log\n\
                   [authlib-injector] [INFO] Version: 1.2.5\n\
                   \n\
                   Unrecognized option: -p\n\
                   Error: Could not create the Java Virtual Machine.\n\
                   Error: A fatal exception has occurred. Program will exit.\n";
        let msg = early_exit_message(Some(1), log);
        let first = msg.lines().next().unwrap();
        assert_eq!(first, "Игра не запустилась (код 1): Unrecognized option: -p", "{msg}");
        assert!(!msg.contains("[authlib-injector] [INFO]"), "шум агента не уезжает даже в хвост: {msg}");
        assert!(msg.contains("Could not create the Java Virtual Machine"), "полный хвост остаётся для экрана");
    }

    #[test]
    fn java_8_failing_the_agent_on_a_non_latin_path_is_named() {
        let log = "Exception in thread \"main\" java.lang.ClassNotFoundException: moe.yushi.authlibinjector.Premain\n\
                   \tat java.net.URLClassLoader.findClass(URLClassLoader.java:387)\n\
                   FATAL ERROR in native method: processing of -javaagent failed\n";
        let msg = early_exit_message(Some(1), log);
        assert_eq!(msg.lines().next().unwrap(), format!("Игра не запустилась (код 1): {}", JAVA8_AGENT_PATH), "{msg}");
        assert!(!java8_agent_path_failed("FATAL ERROR in native method: processing of -javaagent failed"), "another agent is not ours");
    }

    #[test]
    fn windows_status_is_shown_in_hex_with_advice() {
        let msg = early_exit_message(Some(-1073741819), "");
        assert!(msg.starts_with("Игра не запустилась (код 0xC0000005 — нарушение доступа к памяти"), "{msg}");
        assert_eq!(exit_code_text(Some(1)).0, "1");
        assert_eq!(exit_code_text(None).0, "без кода");
    }

    #[test]
    fn a_game_killed_from_outside_is_told_from_one_that_ended_by_itself() {
        // 26.3 on Vulkan, 24.12.2026: our mod wrote this error at the start, the game played on and was killed.
        let survived = "[Render thread/ERROR]: java.lang.IllegalStateException: no current OpenGL context\n\tat knot//net.millida.mod.fg.FailSafe.noGlContext(FailSafe.java:67)\n[Render thread/INFO]: Connecting to 127.0.0.1, 25671";
        let cases: [(&str, bool, &str, bool, &str); 12] = [
            ("143", false, survived, true, "SIGTERM that Java took itself"),
            ("sig15", false, survived, true, "SIGTERM"),
            ("sig9", false, survived, true, "SIGKILL: a monitor, or Linux out of memory"),
            ("137", false, survived, true, "the same through a shell"),
            ("1", false, survived, true, "the task manager of Windows"),
            ("143", true, survived, false, "the game had crashed and was closed after its report"),
            ("1", true, survived, false, "the JVM left a report"),
            ("1", false, "Exception in thread \"main\" java.lang.RuntimeException: x\n\tat net.millida.mod.Boot.run(Boot.java:1)", false, "Java said why it ended"),
            ("1", false, "java.lang.UnsupportedClassVersionError: net/millida/mod/Boot has been compiled by a more recent version", false, "a jar for a newer Java"),
            ("1", false, "[main/ERROR]: Could not execute entrypoint stage 'client' due to errors, provided by 'millida' at 'net.millida.mod.Boot'!", false, "the loader named the mod"),
            ("0xFFFFFFFF", false, survived, false, "the game's own exit after a crash"),
            ("0", false, survived, false, "an ordinary quit"),
        ];
        for (exit, report, log, want, why) in cases {
            assert_eq!(closed_from_outside(exit, report, log), want, "{why}");
        }
    }

    #[test]
    fn a_hang_is_the_verdict_of_windows_unless_the_game_left_a_report() {
        let cases = [
            ("0xCFFFFFFF", false, true, "окно не отвечало"),
            ("0xCFFFFFFF", true, false, "отчёт есть: игра упала и не закрыла окно"),
            ("0xFFFFFFFF", false, false, "-1 — свой выход Майнкрафта при вылете"),
            ("0xC0000005", false, false, "упал драйвер"),
            ("1", false, false, "«Снять задачу» и ошибка до старта"),
            ("0", false, false, "обычный выход"),
            ("", false, false, "кода нет"),
        ];
        for (exit, report, want, why) in cases {
            assert_eq!(hung(exit, report), want, "{why}");
        }
    }

    #[test]
    fn native_frame_keeps_exception_and_frame_without_address() {
        let hs = "#\n# A fatal error has been detected by the Java Runtime Environment:\n#\n#  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ff8, pid=1, tid=2\n#\n# Problematic frame:\n# C  [nvoglv64.dll+0x9a1b30]\n#\n";
        assert_eq!(native_frame_line(hs), "EXCEPTION_ACCESS_VIOLATION (0xc0000005) | C  [nvoglv64.dll+0x9a1b30]");
        assert_eq!(native_frame_line("обычный лог"), "");
    }

    /// exit code -> what the game_crash event carries as `exit`.
    #[test]
    fn crash_statistics_get_the_exit_code_support_reads() {
        let cases: [(Option<i32>, Option<&str>, &str); 5] = [
            (Some(1), Some("1"), "an exception escaped main: the JVM exits with 1"),
            (Some(0), Some("0"), "a clean exit that still left a crash report"),
            (Some(-1073741819), Some("0xC0000005"), "access violation in a driver, as Windows names it"),
            (Some(-1073740791), Some("0xC0000409"), "fail-fast of a native library"),
            (None, None, "killed by a signal: no code, the caller names the signal"),
        ];
        for (code, want, why) in cases {
            assert_eq!(exit_tag(code).as_deref(), want, "{code:?}: {why}");
        }
    }

    #[test]
    fn summary_fits_the_telemetry_budget() {
        let log = "Error occurred during initialization of VM\nMultiple garbage collectors selected\n";
        let first = early_exit_message(Some(1), log).lines().next().unwrap().to_string();
        assert_eq!(
            first,
            "Игра не запустилась (код 1): Error occurred during initialization of VM | Multiple garbage collectors selected"
        );
        let log = "Error: VM option 'G1NewSizePercent' is experimental and must be enabled via -XX:+UnlockExperimentalVMOptions.\n";
        let first = early_exit_message(Some(1), log);
        assert!(first.starts_with("Игра не запустилась (код 1): Error: VM option 'G1NewSizePercent'"), "{first}");
    }

    #[test]
    fn a_runtime_without_its_data_files_is_told_from_a_missing_game_file() {
        let cases = [
            ("Caused by: java.io.FileNotFoundException: ~\\AppData\\Roaming\\net.millida.launcher\\java\\21\\lib\\tzdb.dat (The system cannot find the file specified)", true),
            ("Caused by: java.lang.Error: java.io.FileNotFoundException: /home/u/.local/share/millida/java/17/lib/security/cacerts (No such file or directory)", true),
            ("java.io.FileNotFoundException: C:\\Games\\mc\\config\\tzdb.dat (The system cannot find the file specified)", false),
            ("java.io.FileNotFoundException: ~\\minecraft\\options.txt (The system cannot find the file specified)", false),
        ];
        for (log, want) in cases {
            assert_eq!(runtime_data_missing(log), want, "{log}");
        }
    }

    #[test]
    fn broken_runtime_is_recognised() {
        assert!(broken_runtime("Error: could not find java.dll\nError: Could not find Java SE Runtime Environment."));
        assert!(
            broken_runtime("Error occurred during initialization of VM\njava/lang/ClassNotFoundException: error in opening JAR file <Zip file open error> C:\\Users\\User\\AppData\\Roaming\\net.millida.launcher\\java\\8\\lib\\rt.jar"),
            "Java 8 that cannot open its own rt.jar is reinstalled, not shown as an unknown early exit"
        );
        assert!(
            broken_runtime("[authlib-injector] [ERROR] An exception has occurred, exiting\njava.lang.InternalError: Error loading java.security file"),
            "Java without conf/security/java.security is reinstalled, not shown as an unknown early exit"
        );
        assert!(
            broken_runtime("Error occurred during initialization of VM\nUnable to load C:\\Users\\User\\AppData\\Roaming\\net.millida.launcher\\java\\25\\lib\\modules"),
            "Java that cannot read its own class library is reinstalled, not shown as an unknown early exit"
        );
        assert!(broken_runtime("Error: could not open `C:\\java\\25\\lib\\jvm.cfg'"), "a Java without jvm.cfg is reinstalled");
        assert!(
            !broken_runtime("Error: could not open `C:\\minecraft\\profiles\\?????\\millida-args.txt'"),
            "the launcher's own argument file says nothing about Java"
        );
        assert!(!broken_runtime("Unrecognized option: -p"));
    }

    #[test]
    fn a_damaged_class_library_is_told_from_a_damaged_mod() {
        let cases = [
            ("Caused by: java.lang.ExceptionInInitializerError: Exception java.lang.ClassFormatError: Incompatible magic value 1784772193 in class file java/awt/Toolkit [in thread \"millida-net-3\"]", true),
            ("java.lang.ClassFormatError: Incompatible magic value 1784772193 in class file com/sun/media/sound/PortMixer$PortInfo", true),
            ("Exception in thread \"Render thread\" java.lang.ClassFormatError: Incompatible magic value 1 in class file java/awt/Toolkit", true),
            ("[17:00:01] [Render thread/INFO]: [System] [CHAT] <griefer> java.lang.ClassFormatError: Incompatible magic value 1 in class file java/awt/Toolkit", false),
            ("<griefer> Caused by: java.lang.ClassFormatError: Incompatible magic value 1 in class file java/awt/Toolkit", false),
            ("java.lang.ClassFormatError: Incompatible magic value hello in class file java/awt/Toolkit", false),
            ("Caused by: java.lang.ClassFormatError: Incompatible magic value 4081697695 in class file jdk/nio/zipfs/ZipFileSystemProvider", true),
            ("java.lang.ClassFormatError: Unknown constant tag 0 in class file jdk/nio/zipfs/ZipFileSystem$Entry", true),
            ("java.lang.ClassFormatError: Unknown constant tag 0 in class file my/mod/Entry", false),
            ("Caused by: java.lang.ClassFormatError: Incompatible magic value 2735932024 in class file net/gudenau/lib/unsafe/Unsafe", false),
            ("java.lang.ClassFormatError: Incompatible magic value 1 in class file com/sun/jna/Native", false),
            ("java.lang.NoClassDefFoundError: Could not initialize class javax.imageio.ImageIO", false),
            ("java.lang.ClassFormatError: Duplicate method name \"getColor\" with signature \"(I)Ljava.awt.Color;\" in class file pulse/modules/Predictions", false),
        ];
        for (log, want) in cases {
            assert_eq!(corrupted_class_library(log), want, "{log}");
        }
    }

    #[test]
    fn denied_spawn_says_what_to_do() {
        let e = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        let msg = spawn_failure(&e, Path::new("/x/java/21/bin/java"));
        assert!(msg.starts_with("Запуск Java: "), "{msg}");
        assert!(msg.contains("/x/java/21/bin/java"), "путь говорит, чья это Java: {msg}");
        assert!(msg.contains("исключения"), "{msg}");
        assert!(spawn_blocked(&e));
        assert!(!spawn_missing(&e), "запрет — не повод качать Java заново");
        assert!(spawn_missing(&std::io::Error::from(std::io::ErrorKind::NotFound)));
    }

    #[test]
    fn the_running_antivirus_is_named_in_the_advice() {
        let cases: [(&[&str], Option<&str>, &str); 4] = [
            (&["explorer.exe", "MsMpEng.exe"], Some("Microsoft Defender"), "Defender alone is the one to blame"),
            (&["MsMpEng.exe", "avp.exe"], Some("Kaspersky"), "a third-party engine wins over passive Defender"),
            (&["EKRN.EXE"], Some("ESET"), "process names compare without case"),
            (&["chrome.exe"], None, "no known engine, no guess"),
        ];
        for (procs, want, why) in cases {
            assert_eq!(antivirus_from_processes(procs.iter().copied()), want, "{why}");
        }
        let flagged = std::io::Error::from_raw_os_error(225);
        assert!(antivirus_hint(&flagged, Some("ESET")).contains("ESET принял Java за угрозу"), "error 225 must say the file was flagged, not just denied");
        let gone = std::io::Error::from(std::io::ErrorKind::NotFound);
        assert!(antivirus_hint(&gone, None).is_empty(), "a missing file with no antivirus running must not accuse one");
    }
}
