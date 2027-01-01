// Crash log analysis: what crashed and whose fault it is (mod, driver, memory). Reads only the logs of this modpack.
// Before the short reason goes to the statistics, it hides the user path, the nickname and tokens.
//! Улики из лога вылета: чей код упал и какой строкой это сказано.
//!
//! Два вопроса, на которые раньше отвечали поиском слова по всему логу.
//! «Виноват ли мод» решался по имени мода рядом со словом failed/exception в
//! ЛЮБОЙ строке — и мод, который сам поймал сетевую ошибку и честно написал о
//! ней WARN, отправлялся в карантин за чужой вылет (25.09.2026: «Косметика
//! Millida не запустилась» у 2432 игроков на всех версиях и загрузчиках).
//! «Что сломалось» не отвечалось вовсе: 3189 игроков получили «загляни в лог»,
//! а телеметрия — ничего.

/// Строка лога задаёт уровень для себя и для продолжения (стек, «Caused by»).
/// `Some(true)` — предупреждение/инфо: игра это пережила; `Some(false)` —
/// ошибка или отчёт о вылете; `None` — строка уровень не меняет.
fn sets_benign(line: &str) -> Option<bool> {
    let t = line.trim_start();
    let low = t.to_lowercase();
    if low.starts_with("---- ")
        || low.starts_with("-- ")
        || low.starts_with("description:")
        || low.starts_with("exception in thread")
        || low.starts_with("# a fatal error")
    {
        return Some(false);
    }
    if is_thread_dump_entry(t) {
        return Some(true);
    }
    if !t.starts_with('[') {
        return None;
    }
    let head: String = low.chars().take(160).collect();
    const BENIGN: [&str; 7] = ["/warn]", "/info]", "/debug]", "/trace]", "[warn]", "[info]", "[debug]"];
    const FATAL: [&str; 6] = ["/error]", "/fatal]", "[error]", "[fatal]", "[severe]", "/severe]"];
    if BENIGN.iter().any(|m| head.contains(m)) {
        return Some(true);
    }
    if FATAL.iter().any(|m| head.contains(m)) {
        return Some(is_handled(&low));
    }
    None
}

/// Written under ERROR by code that caught the failure and went on: one broken file of a pack or of a
/// mod is skipped, the rest loads. Every line here was checked against 757 crash logs (25.12.2026):
/// the games lived on for minutes after it.
const HANDLED_FAILURES: [&str; 11] = [
    "]: millida fg: ",
    "]: parsing error loading recipe ",
    "]: failed to load model ",
    "]: failed to load function ",
    "]: couldn't parse element ",
    "]: couldn't parse data file ",
    "]: couldn't read tag list ",
    "]: unable to parse animation: ",
    "]: unable to apply palette to ",
    "]: using missing texture, unable to load ",
    "]: error starting soundsystem. turning off sounds",
];

/// «Couldn't load pack metadata», «Couldn't load file/Glowing Ores.zip pack metadata: Pack declares
/// support for version newer than 64»: the game skips the pack, or takes it as made for another version.
const PACK_METADATA: [&str; 2] = [" pack metadata", " overlays metadata"];

fn is_handled(low: &str) -> bool {
    HANDLED_FAILURES.iter().any(|m| low.contains(m))
        || (low.contains("]: couldn't load ") && PACK_METADATA.iter().any(|m| low.contains(m)))
}

/// Игра дошла до меню: звук поднят, атласы текстур собраны. После этого окно
/// уже открыто, и слова «GLFW»/«OpenGL» в логе — не отказ окна.
pub(crate) fn startup_finished(low: &str) -> bool {
    low.contains("sound engine started") || low.contains("-atlas") || low.contains("[chat]")
}

const DAY_SECS: u32 = 24 * 60 * 60;
/// An error the game went on this long after is not what ended it.
const OUTLIVED_SECS: u32 = 60;

/// The time of day a log line starts with: «[12:00:00]», «[25сент.2026 13:29:03.409]».
fn clock_of(line: &str) -> Option<u32> {
    let head = line.trim_start().strip_prefix('[')?.split(']').next()?;
    let mut parts = head.rsplit(' ').next()?.split(':');
    let mut next = |max: u32| parts.next().and_then(|p| p.get(..2)).and_then(|p| p.parse::<u32>().ok()).filter(|n| *n < max);
    Some(next(24)? * 3600 + next(60)? * 60 + next(61)?)
}

/// Which errors of a log the game outlived. The launch that ended before the menu has none: a loader
/// that could not load the mods keeps its error screen open for as long as the player looks at it.
struct Outlived<'a> {
    lines: &'a [&'a str],
    end: Option<u32>,
}

impl<'a> Outlived<'a> {
    fn of(lines: &'a [&'a str], text: &str) -> Self {
        let end = startup_finished(&text.to_lowercase()).then(|| lines.iter().rev().find_map(|l| clock_of(l))).flatten();
        Self { lines, end }
    }

    fn has(&self, at: usize) -> bool {
        let Some(end) = self.end else { return false };
        let Some(head) = (0..=at).rev().find(|i| self.lines[*i].trim_start().starts_with('[')) else { return false };
        // What the launcher captured of the game may carry no time; the game's own log repeats the line with it.
        let same = |l: &&&str| l.ends_with(self.lines[head].trim());
        let when = clock_of(self.lines[head]).or_else(|| self.lines[head + 1..].iter().filter(same).find_map(|l| clock_of(l)));
        when.is_some_and(|w| (end + DAY_SECS - w) % DAY_SECS > OUTLIVED_SECS)
    }
}

/// A line the game itself logged at INFO. Chat, signs and entity names land
/// there verbatim, so its text is written by other players and proves nothing.
/// Only the header before the message is read, so the text cannot pose as one.
/// Forge routes the game's own stdout through the logger at INFO, and the crash
/// notice arrives that way, so those lines are not counted as INFO.
fn is_info_line(line: &str) -> bool {
    let t = line.trim_start();
    if !t.starts_with('[') {
        return false;
    }
    let header = t.split("]: ").next().unwrap_or(t);
    let head: String = header.chars().take(160).collect::<String>().to_lowercase();
    (head.contains("/info") || head.contains("[info")) && !head.contains("[stdout")
}

/// Header of one thread in a watchdog "Thread Dump" (`ThreadInfo.toString`):
/// `"millida-realtime" daemon prio=5 Id=51 RUNNABLE`. The dump lists every live
/// thread, so a frame under it is a bystander, not the code that failed.
fn is_thread_dump_entry(line: &str) -> bool {
    let t = line.strip_prefix("Threads: ").unwrap_or(line);
    let Some(rest) = t.strip_prefix('"') else {
        return false;
    };
    rest.contains("\" ") && (rest.contains(" Id=") || rest.contains(" prio="))
}

/// Строки вместе с признаком «это только предупреждение».
fn with_levels(text: &str) -> Vec<(&str, bool)> {
    let mut benign = false;
    text.lines()
        .map(|l| {
            if let Some(b) = sets_benign(l) {
                benign = b;
            }
            (l, benign)
        })
        .collect()
}

/// Шум офлайн-входа: игра пишет это под ERROR при каждом офлайн-запуске
/// и спокойно играет дальше. Причиной вылета такие строки не бывают — а разбор брал
/// именно их, потому что они первые под ERROR (около 30 установок за полтора часа
/// 12.10.2026 ушли в телеметрию с «Realms authentication error» вместо настоящей причины).
pub(crate) fn is_offline_noise(low: &str) -> bool {
    // Сетевой шум тоже: без интернета или за блокировкой игра пишет такое при каждом запуске
    // («Couldn't connect to realms», сброс соединения, 401 сессии, 403 от проверки списка модов) —
    // 3,5 тыс. игроков за 3 дня получили «причиной» именно эти строки (30.11.2026).
    const NOISE: [&str; 11] = [
        "realms authentication error",
        "realmsserviceexception",
        "could not retrieve profile key pair",
        "invalidcredentialsexception",
        "failed to parse into signedjwt",
        "couldn't connect to realms",
        "failed to fetch realms feature flags",
        "minecraftclienthttpexception",
        "stopmodreposts.org",
        "java.net.socketexception",
        "java.net.unknownhostexception",
    ];
    NOISE.iter().any(|m| low.contains(m))
}

/// Для каждой строки — «это шум входа или продолжение его стека»: метка держится до
/// следующей строки с заголовком лога.
fn offline_noise_mask(lines: &[&str]) -> Vec<bool> {
    let mut on = false;
    lines
        .iter()
        .map(|l| {
            let t = l.trim_start();
            let low = t.to_lowercase();
            if t.starts_with('[') {
                on = is_offline_noise(&low);
            } else if is_offline_noise(&low) {
                on = true;
            }
            on
        })
        .collect()
}

/// «at pkg.Class.method(File.java:1)» без модульного префикса Forge
/// («TRANSFORMER/minecraft@1.20.1/…») и Fabric («knot//…»).
fn frame_method(line: &str) -> Option<String> {
    let rest = line.trim_start().strip_prefix("at ")?;
    let call = rest.split('(').next().unwrap_or(rest).trim();
    let path = call.rsplit('/').next().unwrap_or(call);
    (!path.is_empty()).then(|| path.to_string())
}

/// Пакеты, которые сами по себе ничего не доказывают: игра, загрузчики, JDK.
/// Вылет проходит через них всегда, а отвечает первый кадр ПОСЛЕ них.
const FRAMEWORK: [&str; 21] = [
    "java.", "javax.", "jdk.", "sun.", "com.sun.", "net.minecraft.", "com.mojang.", "org.lwjgl.",
    "net.fabricmc.", "org.quiltmc.", "net.minecraftforge.", "net.neoforged.", "cpw.mods.",
    "org.spongepowered.", "com.google.", "it.unimi.", "io.netty.", "org.apache.", "com.llamalad7.",
    "oshi.", "org.slf4j.",
];

/// Мод, чей миксин влит в метод игры: «handler$zza000$millida$render».
fn mixin_owner(method: &str) -> Option<String> {
    let name = method.rsplit('.').next()?;
    let parts: Vec<&str> = name.split('$').collect();
    if parts.len() < 4 || parts[0].is_empty() || !parts[0].chars().all(|c| c.is_ascii_alphabetic()) {
        return None;
    }
    let tag = parts[1];
    let digits = tag.chars().rev().take(3).filter(|c| c.is_ascii_digit()).count();
    if !(4..=8).contains(&tag.len()) || digits != 3 || parts[2].is_empty() {
        return None;
    }
    Some(parts[2].to_lowercase())
}

/// Опознавательные знаки мода в логе.
pub(crate) struct ModMarks {
    /// Mod id, как его пишут загрузчики.
    pub id: &'static str,
    /// Пакеты классов (в точечной и слэшевой записи).
    pub packages: &'static [&'static str],
    /// Прочие знаки в строке: конфиг миксинов, имя файла.
    pub files: &'static [&'static str],
    /// Classes that only write down a failure they have already dealt with.
    pub reporters: &'static [&'static str],
    /// Methods behind the buttons that open the game's own screens and worlds: whatever the game fails
    /// at while loading them has such a frame below it.
    pub doorways: &'static [&'static str],
}

pub(crate) const OWN_MOD: ModMarks = ModMarks {
    id: "millida",
    packages: &["net.millida.", "net/millida/", "millidaforge"],
    files: &["millida.mixins", "millida-mod-"],
    reporters: &["net.millida.mod.fg.failsafe."],
    doorways: &["net.millida.mod.ui.menugame.open", "net.millida.mod.ui.menugame.lambda$open$", "net.millida.mod.ui.menugame.show"],
};

pub(crate) const SKIN_MOD: ModMarks = ModMarks {
    id: "customskinloader",
    packages: &["customskinloader.", "customskinloader/"],
    files: &["customskinloader"],
    reporters: &[],
    doorways: &[],
};

enum FrameOwner {
    Ours,
    Foreign,
    Framework,
}

fn frame_owner(method: &str, marks: &ModMarks) -> FrameOwner {
    let low = method.to_lowercase();
    if let Some(owner) = mixin_owner(&low) {
        return if owner == marks.id { FrameOwner::Ours } else { FrameOwner::Foreign };
    }
    if marks.packages.iter().any(|p| low.contains(p)) {
        return FrameOwner::Ours;
    }
    if FRAMEWORK.iter().any(|p| low.starts_with(p)) {
        return FrameOwner::Framework;
    }
    FrameOwner::Foreign
}

const MIXIN_FAILURES: [&str; 7] = [
    "mixin apply failed",
    "mixinapplyerror",
    "mixintransformererror",
    "mixinprepareerror",
    "invalidinjectionexception",
    "injectionerror",
    "critical injection failure",
];

const CLASS_FAILURES: [&str; 3] = ["unsupportedclassversionerror", "noclassdeffounderror", "classnotfoundexception"];

/// The game and the loaders: a frame of theirs above ours means our code was not the one that threw.
const GAME: [&str; 7] =
    ["net.minecraft.", "com.mojang.", "net.fabricmc.", "org.quiltmc.", "net.minecraftforge.", "net.neoforged.", "cpw.mods."];

/// The folder of the launcher is named like our packages: «…/net.millida.launcher/java/8/lib/rt.jar»
/// in a line of a damaged Java is not a class of the mod.
const LAUNCHER_FOLDER: &str = "net.millida.launcher";

/// One exception with the «Caused by» below it, or one stack of a crash report section.
struct Trace<'a> {
    links: Vec<(&'a str, Vec<&'a str>)>,
    /// Logged at WARN or INFO, or by code known to go on after it.
    benign: bool,
    /// It ended the game: the exception of a crash report, or one that nobody caught.
    fatal: bool,
    at: usize,
}

/// What a trace says about a mod: `None` — nothing, `Some(None)` — somebody else answers for it.
fn verdict_of(trace: &Trace, marks: &ModMarks, outlived: &Outlived) -> Option<Option<String>> {
    // The root cause decides before the wrappers above it: a renderer of another mod that failed
    // inside our preview is not ours.
    for (head, frames) in trace.links.iter().rev() {
        let methods: Vec<String> = frames.iter().filter_map(|f| frame_method(f)).collect();
        let first = methods.iter().enumerate().find_map(|(i, m)| match frame_owner(m, marks) {
            FrameOwner::Framework => None,
            FrameOwner::Ours => Some((i, true)),
            FrameOwner::Foreign => Some((i, false)),
        });
        let Some((at, ours)) = first else { continue };
        let low = methods[at].to_lowercase();
        let through_game = methods[..at].iter().any(|m| GAME.iter().any(|p| m.starts_with(p)));
        let ours = ours
            && !trace.benign
            && !marks.reporters.iter().any(|r| low.contains(r))
            && !(through_game && marks.doorways.iter().any(|d| low.contains(d)))
            && (trace.fatal || (!through_game && !outlived.has(trace.at)));
        return Some(ours.then(|| format!("{} | {}", message_of(head), frames[at].trim())));
    }
    None
}

/// Упал ли именно этот мод, и какой строкой журнала это сказано.
///
/// Уликой считается только то, что называет мод ВИНОВНИКОМ:
/// - первый не-служебный кадр стека ошибки — его код (или его миксин), и эта ошибка закончила игру:
///   она в отчёте о вылете или её никто не поймал. Без отчёта — только если бросил сам мод и игра
///   после этого не пошла дальше;
/// - не лёгший миксин из его конфига;
/// - его классы не загрузились (байткод новее Java, класса нет);
/// - загрузчик сам назвал его: «provided by 'id'», «(id) has failed to load».
///
/// Стек под WARN/INFO — это ошибка, которую кто-то поймал и пережил; мод,
/// сообщивший о своей сетевой неудаче, вылет не вызывал. Under ERROR the same happens too: at Avaloria
/// the game logs every recipe it could not read, and with our menu the stack ends in the button that
/// opened the world — 122 computers lost the mod to that in 14 days (25.12.2026).
pub(crate) fn mod_evidence(text: &str, marks: &ModMarks) -> Option<String> {
    let lines: Vec<&str> = text.lines().collect();
    let outlived = Outlived::of(&lines, text);
    let reported = crash_report_chain(text).is_some();
    let quoted = format!("'{}'", marks.id);
    let failed_to_load = format!("({}) has failed to load", marks.id);
    let judged = |t: &Trace| verdict_of(t, marks, &outlived);
    let mut trace: Option<Trace> = None;
    // A log cut off at the top starts in the middle of a stack: it decides as well.
    let mut fatal = true;
    let mut in_report = false;
    // The sections of a report repeat the stack of its exception, and matter only when the JVM left
    // the exception without one.
    let mut told = false;
    let mut in_sections = false;
    for (i, (line, benign)) in with_levels(text).into_iter().enumerate() {
        if frame_method(line).is_some() {
            let trace = trace.get_or_insert_with(|| Trace { links: vec![("", vec![])], benign, fatal, at: i });
            if let Some((_, frames)) = trace.links.last_mut() {
                frames.push(line);
            }
            continue;
        }
        let t = line.trim();
        if t.is_empty() || t.starts_with("... ") {
            continue;
        }
        if let (true, Some(trace)) = (t.starts_with("Caused by:"), trace.as_mut()) {
            trace.links.push((line, vec![]));
        } else {
            if let Some(verdict) = trace.take().as_ref().filter(|_| !(in_sections && told)).and_then(judged) {
                if verdict.is_some() {
                    return verdict;
                }
                told |= in_report;
            }
            let low = t.to_lowercase();
            if t.starts_with('[') {
                in_report = false;
                in_sections = false;
                fatal = low.contains("/fatal]") || ESCAPED.iter().chain(&GAME_LOOP_CRASH).any(|m| low.contains(m)) || low.contains("failed to create mod instance");
            } else if low.starts_with(CRASH_REPORT_HEADER) {
                (in_report, in_sections, told, fatal) = (true, false, false, true);
            } else if low.starts_with("exception in thread") {
                fatal = true;
            } else if in_report && CRASH_REPORT_END.iter().any(|m| low.starts_with(m)) {
                in_sections = true;
            }
            // Beside a report the errors of the log are the ones the game got over.
            let benign = benign || (reported && !fatal);
            trace = Some(Trace { links: vec![(line, vec![])], benign, fatal, at: i });
        }
        let low = line.to_lowercase().replace(LAUNCHER_FOLDER, "");
        let named = marks.packages.iter().chain(marks.files.iter()).any(|m| low.contains(m));
        let told_by = || Some(message_of(line).to_string());
        // Байткод новее Java валит мод на любом уровне лога: это та самая
        // поломка 16.09.2026, после которой не запускалась ни одна сборка.
        if named && !is_info_line(line) && low.contains("unsupportedclassversionerror") {
            return told_by();
        }
        if benign {
            continue;
        }
        if named && (CLASS_FAILURES.iter().any(|m| low.contains(m)) || MIXIN_FAILURES.iter().any(|m| low.contains(m))) {
            return told_by();
        }
        if low.contains(&format!("provided by {}", quoted))
            || (low.contains("entrypoint") && low.contains(&quoted))
            || low.contains(&failed_to_load)
        {
            return told_by();
        }
    }
    trace.as_ref().filter(|_| !(in_sections && told)).and_then(judged).flatten()
}

pub(crate) fn mod_implicated(text: &str, marks: &ModMarks) -> bool {
    mod_evidence(text, marks).is_some()
}

/// Строка — исключение Java: «java.lang.IllegalStateException: …»,
/// «Caused by: net.foo.BarError», «Exception in thread "main" …».
pub(crate) fn is_exception_line(line: &str) -> bool {
    let t = line.trim();
    if t.starts_with("at ") || t.is_empty() {
        return false;
    }
    t.split(|c: char| c.is_whitespace() || c == ':' || c == '(' || c == '[')
        .any(|tok| {
            let tok = tok.trim_matches(|c: char| !c.is_alphanumeric() && c != '.' && c != '$' && c != '_');
            tok.contains('.')
                && !tok.starts_with('.')
                && (tok.ends_with("Exception") || tok.ends_with("Error") || tok.ends_with("Throwable"))
        })
}

/// Сообщение без префикса лога «[12:00:00] [Render thread/ERROR]: ».
fn message_of(line: &str) -> &str {
    let t = line.trim();
    if t.starts_with('[') {
        let head_end = t.char_indices().nth(220).map(|(i, _)| i).unwrap_or(t.len());
        if let Some(i) = t[..head_end].rfind("]: ") {
            return t[i + 3..].trim();
        }
    }
    t.trim_start_matches('#').trim()
}

/// The JVM prints «Exception in thread "main" » and the exception in two writes, and a line of the authorisation agent or the
/// logger's own break may land between them: 62 computers in 60 hours of 26–28.12.2026 reported the header and nothing else.
fn past_thread_header(lines: &[&str], at: usize) -> usize {
    let head = lines[at].trim_start();
    if !head.starts_with("Exception in thread") || is_exception_line(head) {
        return at;
    }
    (at + 1..lines.len().min(at + 6)).find(|i| is_exception_line(lines[*i])).unwrap_or(at)
}

/// What a line of the log says the JVM printed: Forge and NeoForge send System.err there, some builds of theirs with
/// the place that printed it. «[main/INFO] [STDERR/]: [java.lang.ThreadGroup:uncaughtException:-1]: \tat …» -> «\tat …».
fn printed_to_stderr(line: &str) -> Option<&str> {
    let said = &line[line.find("[STDERR")?..];
    let said = &said[said.find("]: ")? + 3..];
    if !said.starts_with("[java.") {
        return Some(said);
    }
    said.split_once("]: ").map(|(_, rest)| rest)
}

/// How far above its header the exception may start, in lines: the longest chains take some 150.
const STDERR_LINES: usize = 500;
/// Other threads write in between.
const STDERR_GAP: usize = 20;

/// On Forge and NeoForge the exception that ended the game stands above its own header: the loader sends it to the log
/// line by line, and only «Exception in thread "main" » reaches the console as it is. Every reader below looks for the
/// exception after the header, so here it is put there. In the week to 29.12.2026 2,600 computers reported the header
/// and nothing else. Any other text comes back as it was.
fn exception_after_header(text: &str) -> std::borrow::Cow<'_, str> {
    let lines: Vec<&str> = text.lines().collect();
    let Some(at) = lines.iter().position(|l| l.trim_start().starts_with("Exception in thread")) else { return text.into() };
    let head = lines[at].trim();
    let Some(thread) = head.strip_prefix("Exception in thread \"").and_then(|r| r.strip_suffix('"')) else { return text.into() };
    if past_thread_header(&lines, at) != at {
        return text.into();
    }
    let of_thread = format!("[{thread}/");
    let mut printed: Vec<&str> = vec![];
    let mut gap = 0;
    for line in lines[..at].iter().rev().take(STDERR_LINES) {
        let Some(said) = printed_to_stderr(line).filter(|_| line.contains(&of_thread)) else {
            gap += 1;
            if gap > STDERR_GAP {
                break;
            }
            continue;
        };
        gap = 0;
        printed.push(said);
        let t = said.trim_start();
        let inside = ["at ", "... ", "Caused by:", "Suppressed:"].iter().any(|m| t.starts_with(m));
        if !inside && is_exception_line(said) {
            printed.reverse();
            let mut out = lines[..at].join("\n");
            out.push_str(&format!("\n{head} {}\n{}\n{}", printed[0], printed[1..].join("\n"), lines[at + 1..].join("\n")));
            return out.into();
        }
    }
    text.into()
}

/// The line that says which mixin failed, when the exception itself does not: «An unexpected critical error was
/// encountered» came from 4,200 computers in a week without a name. For the statistics only, nobody is blamed by it.
pub(crate) fn mixin_told(text: &str, cause: &str) -> Option<String> {
    if cause.contains(".json:") {
        return None;
    }
    let lines = with_levels(text);
    let named = |l: &str| mixin_owner_of(l).is_some();
    lines
        .iter()
        .find(|(l, benign)| !benign && named(l))
        .or_else(|| lines.iter().rfind(|(l, _)| named(l)))
        .map(|(l, _)| message_of(l).to_string())
}

/// Корень цепочки: последний «Caused by» стека, начатого строкой `from`.
fn root_cause<'a>(lines: &[&'a str], from: usize) -> Option<&'a str> {
    let mut root = None;
    for l in lines.iter().skip(from + 1) {
        let t = l.trim();
        if t.starts_with("at ") || t.starts_with("... ") || t.is_empty() {
            continue;
        }
        if t.starts_with("Caused by:") {
            root = Some(*l);
            continue;
        }
        if t.starts_with("Suppressed:") {
            continue;
        }
        break;
    }
    root
}

/// Строки загрузчика, отказавшегося собрать моды.
/// Fabric lists optional mods it would like as "recommends …, which is missing!"
/// under a WARN and starts anyway: such a line is never why the game stopped.
pub(crate) fn is_recommendation(low: &str) -> bool {
    low.contains(" recommends ")
}

fn is_resolution_line(low: &str) -> bool {
    if is_recommendation(low) {
        return false;
    }
    low.contains("requested by:")
        || names_fabric_requirement(low)
        || low.contains(", which is missing")
        || low.contains("but only the wrong version is present")
}

/// Fabric's own template: «Mod 'Sodium' (sodium) 0.6.0 requires …» — the quoted
/// name is followed by the id in brackets. Lithium prints «Mod 'supplementaries'
/// attempted to override option …» and «Option '…' requires '…'» on every start
/// of a build that has both, and a loose match took that line for the reason of
/// every crash: the real exception never reached the statistics, and with no
/// exception in the reason a crash during loading read as a graphics failure.
fn names_fabric_requirement(low: &str) -> bool {
    low.match_indices("mod '").any(|(at, head)| {
        low[at + head.len()..]
            .split_once('\'')
            .is_some_and(|(_, after)| after.starts_with(" (") && after.contains(" requires "))
    })
}

/// Первая осмысленная причина вылета, как её сказала сама игра. Сырая, до
/// маскировки: вызывающий обязан пропустить её через `scrub_cause`.
pub(crate) fn crash_cause(text: &str) -> String {
    let text = &*exception_after_header(text);
    let lines: Vec<&str> = text.lines().collect();
    let mut pieces: Vec<String> = vec![];
    let push = |pieces: &mut Vec<String>, s: &str| {
        let s = message_of(s).to_string();
        if !s.is_empty() && !pieces.contains(&s) && pieces.len() < 2 {
            pieces.push(s);
        }
    };

    // Загрузчик отказался собрать моды: его строки и есть причина.
    for l in &lines {
        if is_resolution_line(&l.to_lowercase()) {
            push(&mut pieces, l);
        }
    }
    if !pieces.is_empty() {
        return pieces.join(" | ");
    }

    // Отчёт JVM о нативном падении: код исключения и кадр.
    if let Some(i) = lines.iter().position(|l| l.contains("# Problematic frame:")) {
        if let Some(code) = lines.iter().find(|l| {
            let t = l.trim_start_matches('#').trim();
            t.starts_with("EXCEPTION_") || t.starts_with("SIG") || t.starts_with("Internal Error") || t.starts_with("Out of Memory")
        }) {
            let code = code.trim_start_matches('#').trim();
            push(&mut pieces, code.split(" at pc=").next().unwrap_or(code));
        }
        if let Some(frame) = lines.get(i + 1) {
            push(&mut pieces, frame);
        }
        return pieces.join(" | ");
    }

    // Исключение из отчёта о вылете или из лога и корень его цепочки.
    if let Some(at) = exception_at(&lines, text).map(|at| past_thread_header(&lines, at)) {
        push(&mut pieces, lines[at]);
        if let Some(root) = root_cause(&lines, at) {
            push(&mut pieces, root);
        }
        return pieces.join(" | ");
    }

    // Загрузчик написал FATAL/ERROR без исключения.
    let noise = offline_noise_mask(&lines);
    let levels = with_levels(text);
    let outlived = Outlived::of(&lines, text);
    let loud = |m: &str| lines.iter().find(|l| l.to_lowercase().contains(m));
    let last_error = || {
        lines
            .iter()
            .enumerate()
            .rev()
            .find(|(i, l)| !noise.get(*i).copied().unwrap_or(false) && !levels.get(*i).is_some_and(|(_, benign)| *benign) && l.to_lowercase().contains("/error]"))
            .filter(|(i, l)| !outlived.has(*i) && !own_note(l))
            .map(|(_, l)| l)
    };
    if let Some(l) = loud("/fatal]").or_else(last_error) {
        push(&mut pieces, l);
        return pieces.join(" | ");
    }

    // Иначе — последняя строка, которая не кадр стека. Never the chat: it is what other players wrote.
    if let Some(l) = lines.iter().rev().find(|l| !l.trim().is_empty() && frame_method(l).is_none() && !l.contains("[CHAT]") && !own_note(l)) {
        push(&mut pieces, l);
    }
    pieces.join(" | ")
}

/// What our mod says about itself: connected, fell back to the drawn lobby, no /irc here. It stood as
/// the cause of some 800 crashes in 14 days only for being the last line of the log (25.12.2026). An
/// exception of the mod and a refusal of the loader that names it are found before this.
fn own_note(line: &str) -> bool {
    const OURS: [&str; 4] = ["Millida", "[Millida", "Menu block scene ", "Minimap diorama "];
    let said = message_of(line);
    OURS.iter().any(|m| said.starts_with(m))
}

/// Исключение, с которого начинается стек вылета: строка после «Description:»
/// отчёта о вылете, иначе необработанное исключение потока, иначе первое
/// исключение не под WARN/INFO и не шум офлайн-входа.
fn exception_at(lines: &[&str], text: &str) -> Option<usize> {
    if let Some(at) = failed_packet(lines) {
        return Some(at);
    }
    if let Some(d) = description_of_report(lines) {
        if let Some(off) = lines[d + 1..].iter().take(8).position(|l| is_exception_line(l)) {
            return Some(d + 1 + off);
        }
    }
    lines.iter().position(|l| l.trim_start().starts_with("Exception in thread")).or_else(|| first_unhandled(lines, &with_levels(text), text))
}

/// The «Description:» of the newest crash report. Sections of mods have one too, always indented:
/// LambDynamicLights writes «\tDescription: This section contains information related to dynamic
/// lighting» into every report, and 79 reports of 266 lost their exception to it (25.12.2026).
fn description_of_report(lines: &[&str]) -> Option<usize> {
    lines.iter().rposition(|l| l.starts_with("Description:"))
}

const PACKET_FAILURE: &str = "]: failed to handle packet ";
/// What the game does not find a frame after a packet of the join was dropped halfway.
const HALF_JOINED: [&str; 4] = ["\"this.level\" is null", "\"this.minecraft.player\" is null", "\"this.gamemode\" is null", "\"this.player\" is null"];

/// 26.2 and later: code that fails while the game handles the packet of a join leaves the game with a
/// world and no player, and the next frame dies of that. The report tells of the second failure, the
/// first one stands above it: 304 computers in 14 days (chat 17, 25.12.2026).
fn failed_packet(lines: &[&str]) -> Option<usize> {
    let d = description_of_report(lines)?;
    let told = lines[d + 1..].iter().take(8).find(|l| is_exception_line(l))?.to_lowercase();
    if !HALF_JOINED.iter().any(|m| told.contains(m)) {
        return None;
    }
    let packet = lines[..d].iter().rposition(|l| l.to_lowercase().contains(PACKET_FAILURE))?;
    (packet + 1..d).take(2).find(|i| is_exception_line(lines[*i]))
}

/// The first exception that may have ended the game: not a warning, not offline noise, not one our
/// mod only wrote down, and not one the game went on after. The first error of the log used to be
/// taken whatever came next: half of the games it was said to have ended ran on for five minutes and more
/// (25.12.2026).
fn first_unhandled(lines: &[&str], levels: &[(&str, bool)], text: &str) -> Option<usize> {
    let noise = offline_noise_mask(lines);
    let outlived = Outlived::of(lines, text);
    let written_down = |i: usize| {
        let frame = lines.get(i + 1).and_then(|l| frame_method(l)).unwrap_or_default().to_lowercase();
        OWN_MOD.reporters.iter().any(|r| frame.contains(r))
    };
    let mut candidates = levels
        .iter()
        .enumerate()
        .filter(|(i, (l, benign))| !benign && !noise.get(*i).copied().unwrap_or(false) && is_exception_line(l) && !written_down(*i))
        .map(|(i, _)| i);
    candidates.find(|i| !outlived.has(*i))
}

/// Сколько кадров стека уходит в телеметрию вылета.
pub(crate) const STACK_FRAMES: usize = 15;

/// Длина одного кадра в стеке: «at TRANSFORMER/mod@1.0/pkg.Class.method(File.java:1) ~[mod.jar:?]».
const FRAME_MAX: usize = 200;

/// Первые `STACK_FRAMES` кадров исключения, от которого упала игра, вместе со
/// строками «Caused by:» внутри этого стека, через « | ». По именам кадров ищут,
/// в каком моде и методе случился вылет (раньше в телеметрию шла только строка
/// исключения). Сырой текст: перед отправкой — `scrub_cause`.
pub(crate) fn crash_stack(text: &str) -> String {
    let text = &*exception_after_header(text);
    let lines: Vec<&str> = text.lines().collect();
    let Some(at) = exception_at(&lines, text) else {
        return String::new();
    };
    let mut out: Vec<String> = vec![];
    let mut frames = 0;
    for l in lines.iter().skip(at + 1) {
        let t = l.trim();
        if t.starts_with("at ") {
            out.push(t.chars().take(FRAME_MAX).collect());
            frames += 1;
            if frames >= STACK_FRAMES {
                break;
            }
        } else if t.starts_with("Caused by:") {
            out.push(t.chars().take(FRAME_MAX).collect());
        } else if t.starts_with("... ") || t.starts_with("Suppressed:") || t.is_empty() {
            continue;
        } else {
            break;
        }
    }
    if frames == 0 {
        return String::new();
    }
    out.join(" | ")
}

/// Потолок причины и стека в телеметрии (было 300: строка исключения мода
/// с миксином обрезалась раньше имени класса).
pub(crate) const CAUSE_MAX: usize = 2000;

/// Причина уходит в телеметрию: домашняя папка → «~», имя сборки и ник
/// вырезаны, токен скрыт, длина — не больше `CAUSE_MAX` символов.
pub(crate) fn scrub_cause(raw: &str, home: Option<&str>, nick: &str) -> String {
    let mut out = crate::engine::redact_log(raw, home);
    // Имя сборки — личное (аудит 24.09.2026): «profiles/Моя сборка/mods/x.jar».
    for sep in ['/', '\\'] {
        let key = format!("profiles{}", sep);
        let mut rebuilt = String::with_capacity(out.len());
        let mut rest = out.as_str();
        while let Some(i) = rest.find(&key) {
            let after = i + key.len();
            rebuilt.push_str(&rest[..after]);
            let tail = &rest[after..];
            let end = tail.find(['/', '\\', '\'', '"', ',', ')', ']', '\n']).unwrap_or(tail.len());
            rebuilt.push_str("<build>");
            rest = &tail[end..];
        }
        rebuilt.push_str(rest);
        out = rebuilt;
    }
    let nick = nick.trim();
    if nick.chars().count() >= 3 {
        out = crate::engine::replace_ci(&out, nick, "<nick>");
    }
    // Cuts tokens out of the crash line so they do not get into the short reason for statistics.
    for key in ["token:", "accessToken=", "access_token="] {
        out = crate::engine::hide_after(&out, key);
    }
    let out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    out.chars().take(CAUSE_MAX).collect()
}

/// A mod as a loader names it: `name` is what it quoted (a title on Fabric and
/// Quilt, the id on Forge and NeoForge), `id` the mod id.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ModRef {
    pub name: String,
    pub id: String,
}

/// A paid pack stopped its own start: its protection puts a mod `<pack>_stopped` in place of `<pack>`, and the loader reports a
/// missing dependency nobody can install. The next start usually goes through (Arcania 2.5.5-2.5.14, 27-31.12.2026: 252 of 6 092
/// starts).
pub(crate) fn stopped_by_pack(findings: &[LoaderFinding]) -> bool {
    findings.iter().any(|f| matches!(f, LoaderFinding::Requires { by, dep, present: None, .. } if by.id.strip_suffix("_stopped") == Some(dep.id.as_str())))
}

impl ModRef {
    fn same(name: &str) -> Self {
        Self { name: name.to_string(), id: name.to_lowercase() }
    }
}

/// What a loader said stopped it, one line at a time. `range` is always in the
/// predicate syntax of `version_satisfies` (`>=1.2 <2`, `*`), whatever notation
/// the loader printed.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum LoaderFinding {
    MissingMinecraft,
    /// `by` needs `dep` in `range`; `present` is the version found, `None`
    /// when it is not installed at all.
    Requires { by: ModRef, dep: ModRef, range: String, present: Option<String> },
    /// `by` refuses to run next to `other`.
    Incompatible { by: ModRef, other: ModRef },
    /// The mixins of `by` did not apply.
    MixinFailed { by: ModRef },
    /// A jar in mods/ built for another loader.
    WrongLoader { file: String, loader: String },
    /// A jar in mods/ built for another version of the game: Forge names the
    /// newer language provider the jar asks for, not the game version.
    WrongGame { file: String },
    /// One mod id in several files.
    Duplicate { id: String, files: Vec<String> },
    /// The loader says this mod did not start: Fabric names the mod whose entrypoint threw, Forge
    /// and NeoForge the one whose loading did.
    FailedToLoad { by: ModRef },
    /// Two files bring the same package and Java refuses both: «Modules a and b export package p to
    /// module c». 1 054 starts in the week to 24.12.2026 ended on it as "unknown".
    PackageClash { a: String, b: String, package: String },
    /// «Suspected Mods» of a crash report: the game's guess from the stack.
    Suspected { by: ModRef },
}

/// Requirements that are about the game or the loader rather than a mod: the
/// jar is built for another version, and no download of a mod satisfies them.
pub(crate) fn is_platform_id(id: &str) -> bool {
    matches!(
        id,
        "minecraft" | "java" | "fabricloader" | "fabric-loader" | "quilt_loader" | "quilt-loader" | "forge" | "neoforge" | "javafml" | "fml"
    )
}

/// Every `'…'` in the text with what follows it: `(id)` right after the quote
/// makes it a title with an id, as Fabric and Quilt print mods.
fn quoted_ref(s: &str) -> Option<(ModRef, &str)> {
    let start = s.find('\'')? + 1;
    let end = s[start..].find('\'')? + start;
    let name = s[start..end].trim();
    if name.is_empty() || name.len() > 80 {
        return None;
    }
    let rest = &s[end + 1..];
    let trimmed = rest.trim_start();
    if let Some(inner) = trimmed.strip_prefix('(') {
        if let Some(close) = inner.find(')') {
            let id = inner[..close].trim();
            if !id.is_empty() && id.len() <= 64 && !id.contains(' ') {
                let consumed = rest.len() - trimmed.len() + close + 2;
                return Some((ModRef { name: name.to_string(), id: id.to_lowercase() }, &rest[consumed..]));
            }
        }
    }
    Some((ModRef::same(name), rest))
}

/// The mod after « of »: `mod 'Sodium' (sodium)`, `'Sodium' (sodium)` or a bare
/// id as Fabric prints a mod that is not installed (`fabric-api, which…`).
fn target_ref(s: &str) -> Option<(ModRef, &str)> {
    let t = s.trim_start();
    let t = t.strip_prefix("mod ").unwrap_or(t);
    if t.starts_with('\'') {
        return quoted_ref(t);
    }
    let end = t.find([',', '!', ' ', ';']).unwrap_or(t.len());
    let id = t[..end].trim();
    let ok = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'));
    ok.then(|| (ModRef::same(id), &t[end..]))
}

fn bump(v: &str) -> String {
    v.parse::<u64>().map(|n| (n + 1).to_string()).unwrap_or_else(|_| v.to_string())
}

/// A Maven range as Forge and NeoForge print it (`[5.8.1,)`, `[1.20,1.21)`,
/// `[1.0]`, a bare `1.0`) in the predicate syntax. A bare version is Maven's
/// «recommended» — any version passes it, the named one is only preferred.
pub(crate) fn maven_range(spec: &str) -> String {
    let s = spec.trim();
    let first = match s.find("],").or_else(|| s.find("),")) {
        Some(i) => &s[..=i],
        None => s,
    };
    let (open, close) = (first.chars().next(), first.chars().last());
    if !matches!(open, Some('[') | Some('(')) || !matches!(close, Some(']') | Some(')')) {
        return if first.is_empty() { "*".into() } else { format!(">={}", first) };
    }
    let inner = &first[1..first.len() - 1];
    let Some((lo, hi)) = inner.split_once(',') else {
        return format!("={}", inner.trim());
    };
    let mut parts: Vec<String> = vec![];
    if !lo.trim().is_empty() {
        parts.push(format!("{}{}", if open == Some('[') { ">=" } else { ">" }, lo.trim()));
    }
    if !hi.trim().is_empty() {
        parts.push(format!("{}{}", if close == Some(']') { "<=" } else { "<" }, hi.trim()));
    }
    if parts.is_empty() { "*".into() } else { parts.join(" ") }
}

/// The version phrase of a Fabric or Quilt requirement in predicate syntax.
pub(crate) fn phrase_range(phrase: &str) -> String {
    let p = phrase.trim().trim_end_matches(',');
    let tok = |s: &str| s.split_whitespace().next().unwrap_or("").to_string();
    if p.is_empty() || p == "any version" {
        return "*".into();
    }
    if let Some(rest) = p.strip_prefix("any version between ") {
        let (a, b) = rest.split_once(" and ").unwrap_or((rest, ""));
        let lo = if a.contains("(exclusive)") { ">" } else { ">=" };
        let hi = if b.contains("(exclusive)") { "<" } else { "<=" };
        return format!("{}{} {}{}", lo, tok(a), hi, tok(b));
    }
    for (prefix, op) in [
        ("any version after ", ">"),
        ("any version above ", ">"),
        ("any version before ", "<"),
        ("any version below ", "<"),
        ("at least version ", ">="),
        ("a version in the range ", ""),
    ] {
        if let Some(rest) = p.strip_prefix(prefix) {
            return if op.is_empty() { maven_range(rest) } else { format!("{}{}", op, tok(rest)) };
        }
    }
    if let Some(rest) = p.strip_prefix("any ").and_then(|r| r.strip_suffix(" version")) {
        let nums: Vec<&str> = rest.trim_end_matches(".x").split('.').collect();
        return match nums.as_slice() {
            [major] => format!(">={} <{}", major, bump(major)),
            [major, minor] => format!(">={}.{} <{}.{}", major, minor, major, bump(minor)),
            _ => "*".into(),
        };
    }
    if let Some(rest) = p.strip_prefix("version ") {
        let v = tok(rest);
        if rest.contains("or later") || rest.contains("or any newer") {
            return format!(">={}", v);
        }
        if rest.contains("or earlier") || rest.contains("or any earlier") {
            return format!("<={}", v);
        }
        if v.starts_with(['>', '<', '=', '~', '^']) {
            return v;
        }
        return format!("={}", v);
    }
    "*".into()
}

/// Fabric/Quilt: «Mod 'Iris' (iris) 1.7.0 requires version 0.5.8 or later of
/// mod 'Sodium' (sodium), but only the wrong version is present: 0.5.3!».
fn fabric_requirement(line: &str) -> Option<LoaderFinding> {
    let low = line.to_lowercase();
    if is_recommendation(&low) {
        return None;
    }
    let (verb, is_break) = [(" is incompatible with ", true), (" breaks with ", true), (" requires ", false)]
        .into_iter()
        .find(|(v, _)| line.contains(v))?;
    let at = line.find(verb)?;
    let (by, _) = quoted_ref(&line[..at])?;
    let rest = &line[at + verb.len()..];
    let of = rest.find(" of ");
    let (dep, tail) = target_ref(of.map(|i| &rest[i + 4..]).unwrap_or(rest))?;
    if is_break {
        return Some(LoaderFinding::Incompatible { by, other: dep });
    }
    let of = of?;
    let phrase = rest[..of].trim_start_matches("transitively ").trim();
    let present = tail.find("present: ").map(|i| {
        tail[i + "present: ".len()..].trim().trim_end_matches('!').split(',').next().unwrap_or("").trim().to_string()
    });
    Some(LoaderFinding::Requires { by, dep, range: phrase_range(phrase), present })
}

/// Forge 1.13+ and NeoForge: «Mod ID: 'craftedcore', Requested by: 'walkers',
/// Expected range: '[5.8.1,)', Actual version: '[MISSING]'».
fn forge_requirement(line: &str) -> Option<LoaderFinding> {
    let field = |key: &str| -> Option<String> {
        let rest = &line[line.find(key)? + key.len()..];
        let start = rest.find('\'')? + 1;
        let end = rest[start..].find('\'')? + start;
        Some(rest[start..end].trim().to_string())
    };
    let dep = field("Mod ID:")?;
    let by = field("Requested by:")?;
    let range = field("Expected range:").map(|r| maven_range(&r)).unwrap_or_else(|| "*".into());
    let actual = field("Actual version:");
    if dep == "minecraft" && actual.as_deref().is_some_and(|v| v.eq_ignore_ascii_case("[missing]")) {
        return Some(LoaderFinding::MissingMinecraft);
    }
    let present = actual.filter(|v| !v.eq_ignore_ascii_case("[missing]") && !v.eq_ignore_ascii_case("null"));
    Some(LoaderFinding::Requires { by: ModRef::same(&by), dep: ModRef::same(&dep), range, present })
}

/// Forge 1.12: «Mod jeresources (Just Enough Resources) requires [jei@[4.15,)]».
fn legacy_forge_requirements(line: &str, out: &mut Vec<LoaderFinding>) {
    let Some(at) = line.find(" requires ") else { return };
    let Some(open) = line[at..].find('[').map(|i| at + i) else { return };
    let head = &line[..at];
    let Some(mod_at) = head.rfind("mod ").max(head.rfind("Mod ")) else { return };
    let by = line[mod_at + 4..at].split_whitespace().next().unwrap_or("");
    if by.is_empty() || by.contains('\'') {
        return;
    }
    let Some(close) = line.rfind(']') else { return };
    if close <= open {
        return;
    }
    let list = &line[open + 1..close];
    let mut depth = 0i32;
    let mut item = String::new();
    let mut items: Vec<String> = vec![];
    for c in list.chars() {
        match c {
            '[' | '(' => depth += 1,
            ']' | ')' => depth -= 1,
            ',' if depth == 0 => {
                items.push(std::mem::take(&mut item));
                continue;
            }
            _ => {}
        }
        item.push(c);
    }
    items.push(item);
    for it in items {
        let it = it.trim();
        let Some((id, range)) = it.split_once('@') else { continue };
        let id = id.trim();
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.')) {
            continue;
        }
        out.push(LoaderFinding::Requires { by: ModRef::same(by), dep: ModRef::same(id), range: maven_range(range), present: None });
    }
}

/// NeoForge: «Mod 'iris' is incompatible with 'embeddium', versions: '[0,)'».
fn forge_incompatibility(line: &str) -> Option<LoaderFinding> {
    let t = line.trim_start().trim_start_matches(['-', '\t', ' ']);
    let rest = t.strip_prefix("Mod '")?;
    let (by, after) = rest.split_once('\'')?;
    let after = after.trim_start();
    let other = after.strip_prefix("is incompatible with '")?.split('\'').next()?;
    (!by.is_empty() && !other.is_empty()).then(|| LoaderFinding::Incompatible { by: ModRef::same(by), other: ModRef::same(other) })
}

/// «Mixin apply for mod sodium failed sodium.mixins.json:…», «Mixin apply
/// failed iris.mixins.json:…», NeoForge «Mixin application of X from Name (id)
/// has failed» and the «from mod id» Mixin adds to injection errors.
fn mixin_owner_of(line: &str) -> Option<ModRef> {
    let low = line.to_lowercase();
    if !MIXIN_FAILURES.iter().any(|m| low.contains(m)) && !low.contains("mixin application of") && !low.contains("mixin apply for mod ") {
        return None;
    }
    let word_after = |key: &str| -> Option<String> {
        let rest = &low[low.find(key)? + key.len()..];
        let id: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.')).collect();
        (!id.is_empty()).then_some(id)
    };
    if let Some(id) = word_after("mixin apply for mod ").or_else(|| word_after(" from mod ")) {
        return Some(ModRef::same(&id));
    }
    if low.contains("mixin application of") {
        if let Some(open) = low.rfind(" (") {
            let id: String = low[open + 2..].chars().take_while(|c| *c != ')').collect();
            if !id.is_empty() && !id.contains(' ') {
                return Some(ModRef::same(&id));
            }
        }
    }
    let cfg_at = low.find(".mixins.json").or_else(|| low.find(".mixin.json"))?;
    let head = &low[..cfg_at];
    let start = head.rfind(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))).map(|i| i + 1).unwrap_or(0);
    let cfg = &head[start..];
    let id = cfg.split(['.', '-']).next().unwrap_or("");
    (!id.is_empty()).then(|| ModRef::same(id))
}

/// «File mods/x.jar is a Fabric mod and cannot be loaded» (NeoForge, Forge).
fn wrong_loader_of(line: &str) -> Option<LoaderFinding> {
    let at = line.find("File ")?;
    let rest = &line[at + 5..];
    let (marker, loader) = [
        (" is a Fabric mod and cannot be loaded", "fabric"),
        (" is a Quilt mod and cannot be loaded", "quilt"),
        (" is for Minecraft Forge", "forge"),
        (" is for an old version of Minecraft Forge", "forge"),
        (" is a LiteLoader mod", "liteloader"),
    ]
    .into_iter()
    .find(|(m, _)| rest.contains(m))?;
    let path = rest[..rest.find(marker)?].trim().trim_matches(['\'', '"']);
    let file = path.rsplit(['/', '\\']).next().unwrap_or(path).to_string();
    (!file.is_empty()).then(|| LoaderFinding::WrongLoader { file, loader: loader.into() })
}

/// «Missing language javafml version [66,) wanted by x.jar, found 47» and «Mod
/// File x.jar needs language provider javafml:66 or above to load» (Forge,
/// NeoForge). The provider's major version follows the game version, so the
/// jar is built for a newer game than the build runs.
fn wrong_game_of(line: &str) -> Option<LoaderFinding> {
    let low = line.to_lowercase();
    let file = if let Some(at) = low.find(" wanted by ") {
        if !low.contains("missing language") {
            return None;
        }
        let rest = &line[at + 11..];
        rest.split(',').next().unwrap_or("").trim()
    } else if low.contains("needs language provider") {
        let at = line.find("Mod File ")?;
        let rest = &line[at + 9..];
        rest.split(" needs language provider").next().unwrap_or("").trim()
    } else {
        return None;
    };
    let file = file.trim_matches(['\'', '"']);
    let file = file.rsplit(['/', '\\']).next().unwrap_or(file);
    file.to_lowercase().ends_with(".jar").then(|| LoaderFinding::WrongGame { file: file.to_string() })
}

/// Forge «Mod ID: 'jei' from mod files: a.jar, b.jar», NeoForge «Mod jei is
/// present in multiple files: a.jar, b.jar», Quilt «Duplicate mod: jei».
fn duplicate_of(line: &str) -> Option<LoaderFinding> {
    let files = |list: &str| -> Vec<String> {
        list.split(',')
            .map(|f| f.trim().trim_matches(['\'', '"', '.']).rsplit(['/', '\\']).next().unwrap_or("").to_string())
            .filter(|f| !f.is_empty())
            .collect()
    };
    if let Some(i) = line.find(" from mod files: ") {
        let id = line[..i].rsplit('\'').nth(1).unwrap_or("").to_lowercase();
        return (!id.is_empty()).then(|| LoaderFinding::Duplicate { id, files: files(&line[i + 17..]) });
    }
    if let Some(i) = line.find(" is present in multiple files: ") {
        let id = line[..i].rsplit(' ').next().unwrap_or("").to_lowercase();
        return (!id.is_empty()).then(|| LoaderFinding::Duplicate { id, files: files(&line[i + 31..]) });
    }
    let low = line.to_lowercase();
    if let Some(i) = low.find("found a duplicate mod ").filter(|_| low.len() == line.len()) {
        let rest = line.get(i + 22..).unwrap_or("");
        if let Some((id, list)) = rest.split_once(" at [") {
            let id = id.trim().to_lowercase();
            let list = list.split(']').next().unwrap_or("");
            if !id.is_empty() && is_mod_token(&id) {
                return Some(LoaderFinding::Duplicate { id, files: files(list) });
            }
        }
    }
    for key in ["duplicate mod: ", "found a duplicate mod: "] {
        if let Some(i) = low.find(key) {
            let id: String = low[i + key.len()..].chars().take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.')).collect();
            return (!id.is_empty()).then(|| LoaderFinding::Duplicate { id, files: vec![] });
        }
    }
    None
}

fn is_mod_token(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

/// The header of a list of duplicate mods: Fabric «Remove one of the following
/// duplicate mods:», Forge «Found duplicate mods:», Forge 1.12 «Duplicate Mods:».
fn is_duplicate_header(low: &str) -> bool {
    low.contains("duplicate mod") && low.trim_end().ends_with(':')
}

/// One entry under a duplicate header: Fabric «Sodium (sodium) 0.5.3», Forge
/// 1.12 «jei : C:\…\mods\jei-4.15.jar». The id, and the file when it is named.
fn duplicate_entry(line: &str) -> Option<(String, Option<String>)> {
    let t = line.trim().trim_start_matches(['-', ' ', '\t']).trim();
    let jar = |s: &str| -> Option<String> {
        let path = s.trim().trim_matches(['\'', '"', ',', '.']);
        let file = path.rsplit(['/', '\\']).next().unwrap_or(path);
        file.to_lowercase().ends_with(".jar").then(|| file.to_string())
    };
    if let Some((id, path)) = t.split_once(" : ") {
        let id = id.trim().to_lowercase();
        return is_mod_token(&id).then(|| (id, jar(path)));
    }
    let open = t.find(" (")?;
    let close = open + 2 + t[open + 2..].find(')')?;
    let id = t[open + 2..close].trim().to_lowercase();
    if !is_mod_token(&id) || is_platform_id(&id) {
        return None;
    }
    let file = t[close + 1..].split_whitespace().find_map(jar);
    Some((id, file))
}

/// The jar names an entry list gathered per id, as duplicates.
fn flush_duplicates(found: &mut Vec<(String, Vec<String>)>, out: &mut Vec<LoaderFinding>) {
    for (id, files) in found.drain(..) {
        push(LoaderFinding::Duplicate { id, files }, out);
    }
}

fn foreign_namespace_mod_of(line: &str, namespace_mismatch: bool) -> Option<LoaderFinding> {
    if !namespace_mismatch {
        return None;
    }
    let low = line.to_lowercase();
    let at = ["failed to read classtweaker file from mod ", "failed to read accesswidener file from mod "]
        .iter()
        .find_map(|m| low.find(m).map(|i| i + m.len()))?;
    let id = low[at..].split_whitespace().next().unwrap_or("").trim_matches(['\'', '"', '.', ':']);
    (is_mod_token(id) && !is_platform_id(id)).then(|| LoaderFinding::Requires {
        by: ModRef::same(id),
        dep: ModRef::same("minecraft"),
        range: "*".into(),
        present: None,
    })
}

/// «Failure message: Create (create) has failed to load correctly» (Forge,
/// NeoForge crash report) and «Mod create has failed to load».
fn failed_to_load_of(line: &str) -> Option<ModRef> {
    let at = line.find(" has failed to load")?;
    let head = line[..at].trim();
    let head = head.rsplit_once("Failure message:").map(|(_, h)| h.trim()).unwrap_or(head);
    if let Some(inner) = head.strip_suffix(')') {
        let open = inner.rfind('(')?;
        let id = inner[open + 1..].trim().to_lowercase();
        let name = inner[..open].trim().trim_matches('\'');
        if !is_mod_token(&id) || is_platform_id(&id) {
            return None;
        }
        let name = if name.is_empty() { id.clone() } else { name.to_string() };
        return Some(ModRef { name, id });
    }
    let id = head.rsplit(' ').next().unwrap_or("").trim_matches('\'').to_lowercase();
    (is_mod_token(&id) && !is_platform_id(&id)).then(|| ModRef::same(&id))
}

/// Fabric «Could not execute entrypoint stage 'client' due to errors, provided
/// by 'sodium' at '…'!»: the mod whose entrypoint threw.
fn entrypoint_owner_of(line: &str) -> Option<ModRef> {
    let low = line.to_lowercase();
    if !low.contains("entrypoint") {
        return None;
    }
    let rest = &low[low.find("provided by '")? + 13..];
    let id = rest.split('\'').next().unwrap_or("");
    (is_mod_token(id) && !is_platform_id(id)).then(|| ModRef::same(id))
}

/// «Modules sodium and sodium_service export package net.caffeinemc.x to module y».
fn package_clash_of(line: &str) -> Option<LoaderFinding> {
    let rest = &line[line.find("Modules ")? + 8..];
    let (pair, tail) = rest.split_once(" export package ")?;
    let (a, b) = pair.split_once(" and ")?;
    let package = tail.split_whitespace().next()?;
    let plain = |s: &str| !s.is_empty() && !s.contains(char::is_whitespace);
    (plain(a) && plain(b) && package.contains('.')).then(|| LoaderFinding::PackageClash { a: a.into(), b: b.into(), package: package.into() })
}

/// A module of the loader, the game or Java: in a clash with it the other side is the one to go.
pub(crate) fn is_platform_module(name: &str) -> bool {
    let low = name.to_ascii_lowercase();
    is_platform_id(&low)
        || ["fmlcore", "fmlloader", "javafmllanguage", "lowcodelanguage", "mclanguage", "fml_loader", "loader"].contains(&low.as_str())
        || ["java.", "jdk.", "org.", "com.google.", "cpw.mods.", "net.neoforged.", "net.minecraftforge."].iter().any(|p| low.starts_with(p))
}

/// Zoomify 2.17 for every loader at once does not say that it needs Fabric Language Kotlin, and
/// Fabric only finds out here: «Could not find adapter 'kotlin' (mod zoomify!)».
fn kotlin_adapter_of(line: &str) -> Option<LoaderFinding> {
    let rest = &line[line.find("Could not find adapter 'kotlin' (mod ")? + 37..];
    let id = rest.split(['!', ')', ' ']).next().unwrap_or("").to_lowercase();
    is_mod_token(&id).then(|| LoaderFinding::Requires {
        by: ModRef::same(&id),
        dep: ModRef { name: "Fabric Language Kotlin".into(), id: "fabric-language-kotlin".into() },
        range: "*".into(),
        present: None,
    })
}

/// A version restriction as NeoForge words it in its loading screen and crash
/// report («4.4.4 or above», «between 1.0 and 2.0 (exclusive)»), in predicate syntax.
fn neoforge_range(phrase: &str) -> String {
    let p = phrase.trim().trim_end_matches(['.', ',']).trim();
    let tok = |s: &str| s.split_whitespace().next().unwrap_or("").trim_end_matches(',').to_string();
    if p.is_empty() || p == "any" || p == "any version" {
        return "*".into();
    }
    if let Some(rest) = p.strip_prefix("between ") {
        let (a, b) = rest.split_once(" and ").unwrap_or((rest, ""));
        return if b.contains("(exclusive)") {
            format!(">{} <{}", tok(a), tok(b))
        } else {
            format!(">={} <={}", tok(a), tok(b))
        };
    }
    if let Some((lo, hi)) = p.split_once(", and ") {
        let lo = if let Some(v) = lo.strip_prefix("above ") { format!(">{}", tok(v)) } else { format!(">={}", tok(lo)) };
        let hi = if let Some(v) = hi.strip_prefix("below ") { format!("<{}", tok(v)) } else { format!("<={}", tok(hi)) };
        return format!("{} {}", lo, hi);
    }
    if let Some(v) = p.strip_prefix("above ") {
        return format!(">{}", tok(v));
    }
    if let Some(v) = p.strip_prefix("below ") {
        return format!("<{}", tok(v));
    }
    if let Some(v) = p.strip_suffix(" or above") {
        return format!(">={}", tok(v));
    }
    if let Some(v) = p.strip_suffix(" or below") {
        return format!("<={}", tok(v));
    }
    maven_range(&tok(p))
}

/// NeoForge 20.4+: «Mod mowziesmobs requires geckolib 4.4.4 or above», the
/// line its loading screen and crash report print instead of the Forge listing.
fn neoforge_requirement(line: &str) -> Option<LoaderFinding> {
    if line.contains('\'') || line.contains('@') {
        return None;
    }
    let t = line.rsplit_once("Failure message:").map(|(_, r)| r).unwrap_or(line);
    let t = t.trim().trim_start_matches(['-', ' ', '\t']);
    let rest = t.strip_prefix("Mod ")?;
    let (by, after) = rest.split_once(" requires ")?;
    let by = by.trim();
    if by.is_empty() || by.len() > 80 {
        return None;
    }
    let after = after.split("Currently,").next().unwrap_or(after).trim();
    let (dep, phrase) = after.split_once(' ').unwrap_or((after, ""));
    let dep = dep.trim_end_matches(['.', ',']).to_lowercase();
    if !is_mod_token(&dep) {
        return None;
    }
    let present = currently_of(line).filter(|(id, _)| *id == dep).and_then(|(_, v)| v);
    Some(LoaderFinding::Requires { by: ModRef::same(by), dep: ModRef::same(&dep), range: neoforge_range(phrase), present })
}

/// «Currently, geckolib is not installed» / «Currently, curios is 8.0.1»: the
/// id and the version the build has, `None` when it has none.
fn currently_of(line: &str) -> Option<(String, Option<String>)> {
    let rest = &line[line.find("Currently, ")? + 11..];
    let (id, state) = rest.split_once(" is ")?;
    let id = id.trim().to_lowercase();
    if !is_mod_token(&id) {
        return None;
    }
    let state = state.trim().trim_end_matches(['.', '!']);
    let version = (!state.starts_with("not installed")).then(|| state.split_whitespace().next().unwrap_or("").to_string()).filter(|v| !v.is_empty());
    Some((id, version))
}

/// «Sodium (sodium), Version: 0.5.8» — one entry of a Suspected Mods list.
fn suspect_entry(s: &str) -> Option<ModRef> {
    let s = s.trim();
    let open = s.find(" (")?;
    let close = open + 2 + s[open + 2..].find(')')?;
    let id = s[open + 2..close].trim().to_lowercase();
    let name = s[..open].trim();
    if id.is_empty() || id.contains(' ') || name.is_empty() || is_platform_id(&id) {
        return None;
    }
    Some(ModRef { name: name.to_string(), id })
}

/// «-- Mod loading issue for: create --».
fn loading_issue_of(line: &str) -> Option<ModRef> {
    let low = line.to_lowercase();
    let at = low.find("mod loading issue for:")?;
    let id: String = low[at + 22..].trim().chars().take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.')).collect();
    (!id.is_empty() && !is_platform_id(&id)).then(|| ModRef::same(&id))
}

fn push(f: LoaderFinding, out: &mut Vec<LoaderFinding>) {
    if !out.contains(&f) {
        out.push(f);
    }
}

/// NeoForge colours its messages with Minecraft formatting codes («§e»).
fn strip_formatting(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        if c == '§' {
            chars.next();
        } else {
            out.push(c);
        }
    }
    out
}

/// Every refusal a loader printed, in the order it printed them, without
/// repeats. A line under WARN/INFO is something the game lived through, so it
/// never becomes a finding — except the Fabric/Forge requirement listings,
/// which follow their ERROR header without a level of their own.
pub(crate) fn loader_findings(text: &str) -> Vec<LoaderFinding> {
    let mut out: Vec<LoaderFinding> = vec![];
    let mut optional_block = false;
    let mut suspects = false;
    let mut dup_indent: Option<usize> = None;
    let mut dup_found: Vec<(String, Vec<String>)> = vec![];
    let namespace_mismatch = text.to_lowercase().contains("does not match current runtime namespace");
    for (raw, benign) in with_levels(text) {
        let clean = strip_formatting(raw);
        let line = clean.as_str();
        if suspects {
            let indented = line.starts_with([' ', '\t']);
            if indented && !line.contains("Issue tracker") {
                if let Some(by) = suspect_entry(line) {
                    push(LoaderFinding::Suspected { by }, &mut out);
                }
                continue;
            }
            suspects = indented;
            if suspects {
                continue;
            }
        }
        if let Some(at) = line.find("Suspected Mod") {
            let rest = line[at..].split_once(':').map(|(_, r)| r).unwrap_or("");
            for entry in rest.split(',').filter(|e| !e.trim_start().starts_with("Version")) {
                if let Some(by) = suspect_entry(entry) {
                    push(LoaderFinding::Suspected { by }, &mut out);
                }
            }
            suspects = rest.trim().is_empty();
            continue;
        }
        if let Some(by) = loading_issue_of(line) {
            push(LoaderFinding::FailedToLoad { by }, &mut out);
            continue;
        }
        if line.contains("optional dependencies:") {
            optional_block = true;
        } else if line.contains("mandatory dependencies:") || line.trim_start().starts_with('[') {
            optional_block = false;
        }
        if line.contains("Requested by:") {
            if optional_block {
                continue;
            }
            if let Some(f) = forge_requirement(line) {
                if f == LoaderFinding::MissingMinecraft {
                    return vec![f];
                }
                push(f, &mut out);
            }
            continue;
        }
        let low = line.to_lowercase();
        if benign && line.trim_start().starts_with('[') {
            continue;
        }
        let indent = line.len() - line.trim_start_matches([' ', '\t']).len();
        if let Some(head) = dup_indent {
            let entry = !line.trim().is_empty() && (indent > head || (head == 0 && line.starts_with('-')));
            if !entry {
                dup_indent = None;
                flush_duplicates(&mut dup_found, &mut out);
            } else if duplicate_of(line).is_none() {
                if let Some((id, file)) = duplicate_entry(line) {
                    match dup_found.iter_mut().find(|(known, _)| *known == id) {
                        Some((_, files)) => files.extend(file),
                        None => dup_found.push((id, file.into_iter().collect())),
                    }
                    continue;
                }
            }
        }
        if is_duplicate_header(&low) {
            flush_duplicates(&mut dup_found, &mut out);
            dup_indent = Some(indent);
            continue;
        }
        if let Some(f) = package_clash_of(line).or_else(|| kotlin_adapter_of(line)) {
            push(f, &mut out);
            continue;
        }
        if let Some(by) = failed_to_load_of(line).or_else(|| entrypoint_owner_of(line)) {
            push(LoaderFinding::FailedToLoad { by }, &mut out);
            continue;
        }
        if let Some((id, Some(version))) = currently_of(line) {
            let waiting = out.iter_mut().rev().find_map(|f| match f {
                LoaderFinding::Requires { dep, present, .. } if dep.id == id && present.is_none() => Some(present),
                _ => None,
            });
            if let Some(present) = waiting {
                *present = Some(version);
            }
            continue;
        }
        if let Some(f) = duplicate_of(line) {
            push(f, &mut out);
            continue;
        }
        if let Some(f) = wrong_game_of(line).or_else(|| foreign_namespace_mod_of(line, namespace_mismatch)) {
            push(f, &mut out);
            continue;
        }
        if let Some(f) = wrong_loader_of(line) {
            push(f, &mut out);
            continue;
        }
        if let Some(f) = forge_incompatibility(line) {
            push(f, &mut out);
            continue;
        }
        if low.contains(" requires ") && low.contains('@') && low.contains('[') && !low.contains("mod '") {
            let mut legacy = vec![];
            legacy_forge_requirements(line, &mut legacy);
            for f in legacy {
                push(f, &mut out);
            }
            continue;
        }
        if (low.contains(" requires ") || low.contains(" is incompatible with ") || low.contains(" breaks with ")) && low.contains('\'') {
            if let Some(f) = fabric_requirement(line) {
                push(f, &mut out);
                continue;
            }
        }
        if low.contains(" requires ") {
            if let Some(f) = neoforge_requirement(line) {
                push(f, &mut out);
                continue;
            }
        }
        if let Some(by) = mixin_owner_of(line) {
            push(LoaderFinding::MixinFailed { by }, &mut out);
        }
    }
    flush_duplicates(&mut dup_found, &mut out);
    out
}

/// Minecraft catches an exception that escapes its game loop, logs it and lets
/// `main` return, so the process can exit with code 0 after a crash on startup.
/// These lines are printed only on that path, never on a normal quit.
const GAME_LOOP_CRASH: [&str; 4] = [
    "unhandled game exception",
    "reported exception thrown",
    "unreported exception thrown",
    "minecraft has crashed",
];
const CRASH_REPORT_HEADER: &str = "---- minecraft crash report ----";
const CRASH_REPORT_SAVED: &str = "#@!@# game crashed";
/// Textures or the window failed to close. After «Stopping!» that is a player's quit.
const SHUTDOWN_FAILURE: &str = "shutdown failure";
/// Reports the game writes about its own quit, after the game loop has ended: the shutdown watchdog
/// (1.21.4+, 15 s after the player closed the game) and an exception while closing (26.x).
const QUIT_REPORTS: [&str; 2] = ["description: client shutdown", "description: game shutdown"];

pub(crate) fn reports_crash(text: &str) -> bool {
    if died_while_quitting(text) {
        return false;
    }
    let mut stopping = false;
    for line in text.lines() {
        if line.trim_end().ends_with("]: Stopping!") {
            stopping = true;
            continue;
        }
        if is_info_line(line) {
            continue;
        }
        let low = line.to_lowercase();
        if GAME_LOOP_CRASH.iter().any(|m| low.contains(m))
            || low.contains(CRASH_REPORT_HEADER)
            || low.contains(CRASH_REPORT_SAVED)
            || (!stopping && low.contains(SHUTDOWN_FAILURE))
        {
            return true;
        }
    }
    false
}

/// Every crash report of the launch is about the quit itself. The player had already closed the game,
/// so nothing crashed for them, whatever the exit code: 3 000 such endings a week were shown as
/// crashes (23.12.2026).
pub(crate) fn died_while_quitting(text: &str) -> bool {
    let mut reports = 0;
    let mut undescribed = false;
    for line in text.lines().filter(|line| !is_info_line(line)) {
        let low = line.trim().to_lowercase();
        if GAME_LOOP_CRASH.iter().any(|m| low.contains(m)) {
            return false;
        }
        if low.contains(CRASH_REPORT_HEADER) {
            if undescribed {
                return false;
            }
            reports += 1;
            undescribed = true;
        } else if undescribed && low.starts_with("description:") {
            if !QUIT_REPORTS.iter().any(|d| low.starts_with(d)) {
                return false;
            }
            undescribed = false;
        }
    }
    reports > 0 && !undescribed
}

/// The game had stopped by itself, «Stopping!», and nothing in the log says it crashed: the player closed
/// it. A process ended after that (a mod that calls `System.exit(1)`, a driver, the task manager while the
/// world was being saved) leaves a code that is not zero, and he was shown «Игра вылетела» for his own quit.
pub(crate) fn closed_by_the_player(text: &str) -> bool {
    text.lines().any(|line| is_info_line(line) && line.trim_end().split_once("]: ").is_some_and(|(_, said)| said == "Stopping!")) && !reports_crash(text)
}

/// Forge and NeoForge print the exception that kills the game through the
/// STDERR logger at INFO, so the level alone would call the real failure benign.
fn routed_from_stderr(line: &str) -> bool {
    let t = line.trim_start();
    t.starts_with('[') && t.split("]: ").next().unwrap_or(t).to_lowercase().contains("[stderr")
}

fn loud_lines(text: &str) -> impl Iterator<Item = String> + '_ {
    with_levels(text)
        .into_iter()
        .filter(|(line, benign)| !benign || routed_from_stderr(line))
        .map(|(line, _)| line.to_lowercase())
}

/// A mixin failure the game did not survive. Fabric logs a mixin that is not
/// marked required at WARN and keeps starting: such a line sits in front of
/// every later, unrelated crash of the same build.
pub(crate) fn mixin_failed_fatally(text: &str, markers: &[&str]) -> bool {
    loud_lines(text).any(|l| markers.iter().any(|m| l.contains(m)))
}

const CRASH_REPORT_END: [&str; 2] = ["a detailed walkthrough of the error", "-- head --"];

/// The exception chain of the newest crash report: from its «Description:» to
/// the walkthrough that lists threads and mods.
fn crash_report_chain(text: &str) -> Option<String> {
    let lines: Vec<&str> = text.lines().collect();
    let d = description_of_report(&lines)?;
    let chain: Vec<String> = lines[d..]
        .iter()
        .map(|l| l.to_lowercase())
        .take_while(|l| !CRASH_REPORT_END.iter().any(|m| l.trim_start().starts_with(m)))
        .collect();
    Some(chain.join("\n"))
}

/// The line of the fatal failure that carries one of `markers`, lowercased. A
/// crash report decides by its own chain; without one, only an exception that
/// escaped a thread killed the game. A mod that caught a missing class and
/// logged it (AllTheLeaks probing optional integrations) did not.
pub(crate) fn fatal_line_with(text: &str, markers: &[&str]) -> Option<String> {
    let has = |l: &str| markers.iter().any(|m| l.contains(m));
    if let Some(chain) = crash_report_chain(text) {
        return chain.lines().find(|l| has(l)).map(String::from);
    }
    let low = text.to_lowercase();
    if !low.contains("exception in thread") && !low.contains("uncaughtexception") {
        return None;
    }
    loud_lines(text).find(|l| has(l))
}

const ESCAPED: [&str; 5] = ["unreported exception", "unhandled game exception", "exception in thread", "uncaughtexception", "uncaught exception"];

pub(crate) fn died_of(text: &str, marker: &str) -> bool {
    if let Some(chain) = crash_report_chain(text) {
        return chain.contains(marker);
    }
    let lines: Vec<String> = text.lines().map(str::to_lowercase).collect();
    lines.iter().enumerate().filter(|(_, l)| l.contains(marker)).any(|(at, _)| {
        for line in lines[..=at].iter().rev() {
            if ESCAPED.iter().any(|m| line.contains(m)) {
                return true;
            }
            if line.trim_start().starts_with('[') {
                return false;
            }
        }
        false
    })
}

/// Code a crash went through on its way from a mod: a mixin handler names its
/// mod, any other frame names its class.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum FrameCulprit {
    Mixin(String),
    /// Class path with slashes, without `.class`: `com/simibubi/create/Create`.
    Class(String),
}

/// Libraries that mods shade or depend on: a frame there is the messenger, the
/// caller below it is the mod.
const LIBRARIES: [&str; 8] = ["kotlin.", "kotlinx.", "org.jetbrains.", "scala.", "org.objectweb.", "com.electronwill.", "org.joml.", "com.github.benmanes."];

enum FrameRole {
    /// The game, a loader, the JDK or a library: the search goes on below it.
    Platform,
    /// Mods the launcher puts in itself: they have their own quarantine, and a
    /// mod that merely called into them is not the one that failed.
    Builtin,
    Mod(FrameCulprit),
}

fn frame_role(method: &str) -> FrameRole {
    let low = method.to_lowercase();
    let builtin = [&OWN_MOD, &SKIN_MOD];
    if let Some(owner) = mixin_owner(&low) {
        return if builtin.iter().any(|m| m.id == owner) { FrameRole::Builtin } else { FrameRole::Mod(FrameCulprit::Mixin(owner)) };
    }
    if builtin.iter().any(|m| m.packages.iter().any(|p| low.contains(p))) {
        return FrameRole::Builtin;
    }
    if FRAMEWORK.iter().chain(LIBRARIES.iter()).any(|p| low.starts_with(p)) {
        return FrameRole::Platform;
    }
    let Some((class, _)) = method.rsplit_once('.') else { return FrameRole::Platform };
    if class.contains('.') && class.chars().all(|c| c.is_alphanumeric() || matches!(c, '.' | '$' | '_')) {
        FrameRole::Mod(FrameCulprit::Class(class.replace('.', "/")))
    } else {
        FrameRole::Platform
    }
}

/// Where the fatal exception starts: the newest crash report, an exception
/// that escaped a thread, or the first exception not logged under WARN/INFO.
fn fatal_start(lines: &[&str], levels: &[(&str, bool)], text: &str) -> Option<usize> {
    if let Some(at) = failed_packet(lines) {
        return Some(at);
    }
    if let Some(d) = description_of_report(lines) {
        return Some(d);
    }
    if let Some(at) = lines.iter().position(|l| l.trim_start().starts_with("Exception in thread")) {
        return Some(at);
    }
    first_unhandled(lines, levels, text)
}

/// The mods the fatal exception went through, the most likely first: the root
/// «Caused by» decides before the wrapper exceptions above it. In every link of
/// the chain only the first frame past the game, the loaders and the JDK counts.
pub(crate) fn frame_culprits(text: &str) -> Vec<FrameCulprit> {
    let text = &*exception_after_header(text);
    let lines: Vec<&str> = text.lines().collect();
    let levels = with_levels(text);
    let Some(start) = fatal_start(&lines, &levels, text) else { return vec![] };
    let mut links: Vec<Option<FrameCulprit>> = vec![];
    let mut decided = true;
    for (i, line) in lines.iter().enumerate().skip(start) {
        let t = line.trim_start();
        let low = t.to_lowercase();
        if i > start && (t.starts_with('[') || CRASH_REPORT_END.iter().any(|m| low.starts_with(m))) {
            break;
        }
        if let Some(method) = frame_method(line) {
            if !decided {
                match frame_role(&method) {
                    FrameRole::Platform => {}
                    FrameRole::Builtin => decided = true,
                    FrameRole::Mod(c) => {
                        if let Some(last) = links.last_mut() {
                            *last = Some(c);
                        }
                        decided = true;
                    }
                }
            }
            continue;
        }
        if t.starts_with("Caused by:") || is_exception_line(line) {
            links.push(None);
            decided = false;
        }
    }
    let mut out: Vec<FrameCulprit> = vec![];
    for c in links.into_iter().rev().flatten() {
        if !out.contains(&c) {
            out.push(c);
        }
    }
    out
}

const LOST_CONNECTION: [&str; 8] = [
    "javax.net.ssl.ssl",
    "java.net.socketexception",
    "java.net.sockettimeoutexception",
    "java.net.connectexception",
    "java.net.unknownhostexception",
    "java.net.noroutetohostexception",
    "java.net.http.httptimeoutexception",
    "java.net.http.httpconnecttimeoutexception",
];

pub(crate) fn mod_lost_the_network(text: &str) -> bool {
    if frame_culprits(text).is_empty() {
        return false;
    }
    let lines: Vec<&str> = text.lines().collect();
    let Some(start) = fatal_start(&lines, &with_levels(text), text) else { return false };
    for (i, line) in lines.iter().enumerate().skip(start) {
        let t = line.trim_start();
        let low = t.to_lowercase();
        if i > start && (t.starts_with('[') || CRASH_REPORT_END.iter().any(|m| low.starts_with(m))) {
            return false;
        }
        if frame_method(line).is_some() || !is_exception_line(line) {
            continue;
        }
        let thrown = message_of(t).trim_start_matches("Caused by:").trim().to_lowercase();
        let class = thrown.split(": ").next().unwrap_or_default();
        if LOST_CONNECTION.iter().any(|m| class.contains(m)) {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lost_connection_is_told_from_a_fault_of_the_mod() {
        let gml = "\tat TRANSFORMER/gml@4.0.11/org.groovymc.gml.mappings.MappingsProvider.downloadFile(MappingsProvider.java:120)";
        let report = |chain: &str| format!("---- Minecraft Crash Report ----\nDescription: Initializing game\n\n{chain}\n\nA detailed walkthrough of the error, its code path and all known details is as follows:\njava.net.SocketException: later");
        let cases = [
            (report(&format!("javax.net.ssl.SSLHandshakeException: Remote host terminated the handshake\n\tat java.base/sun.security.ssl.SSLSocketImpl.handleEOF(SSLSocketImpl.java:1709)\n{gml}\nCaused by: java.net.SocketException: Connection reset\n\tat java.base/sun.nio.ch.NioSocketImpl.implRead(NioSocketImpl.java:328)")), true, "GML could not fetch MCPConfig"),
            (report(&format!("java.lang.RuntimeException: mappings\n{gml}\nCaused by: java.net.UnknownHostException: maven.minecraftforge.net\n\tat java.base/java.net.InetAddress.getAllByName(InetAddress.java:1)")), true, "the cause below a wrapper decides"),
            (report(&format!("java.lang.NullPointerException: java.net.SocketException: in the text\n{gml}")), false, "the words in a message are not the exception"),
            (report(&format!("java.lang.NullPointerException: boom\n{gml}")), false, "a real fault of the mod is still its fault, whatever the report prints later"),
            (report("java.net.SocketException: Connection reset\n\tat net.minecraft.client.main.Main.main(Main.java:1)"), false, "no mod in the stack: nothing is said about a mod"),
            (format!("[main/WARN]: Update check failed\njava.net.SocketException: Connection reset\n{gml}"), false, "a caught failure is not the crash"),
        ];
        for (log, want, why) in cases {
            assert_eq!(mod_lost_the_network(&log), want, "{why}");
        }
    }

    /// Crash report -> the mod it names. Without these the crash of a foreign
    /// mod ended with no culprit and «Починить» had nothing to switch off.
    #[test]
    fn crash_report_names_the_suspected_mod() {
        let suspects = |t: &str| -> Vec<String> {
            loader_findings(t)
                .into_iter()
                .filter_map(|f| match f {
                    LoaderFinding::Suspected { by } => Some(by.id),
                    _ => None,
                })
                .collect()
        };
        let cases: &[(&str, &[&str], &str)] = &[
            (
                "-- Head --\nThread: Render thread\nSuspected Mod: \n\tSodium (sodium), Version: 0.5.8\n\t\tIssue tracker URL: https://github.com/x\nStacktrace:\n\tat a.b",
                &["sodium"],
                "Fabric/NeoForge list the suspect on the next indented line",
            ),
            (
                "Suspected Mods: Create (create), Version: 6.0.4\n\tIssue tracker URL: https://x",
                &["create"],
                "the suspect on the same line",
            ),
            ("Suspected Mods: NONE\nStacktrace:", &[], "no suspect is no finding"),
            (
                "Suspected Mods: Minecraft (minecraft), Version: 1.20.1",
                &[],
                "the game itself is not a mod to switch off",
            ),
            ("-- Mod loading issue for: farmersdelight --\nDetails:", &[], "the loader's own word, not a guess"),
        ];
        for (log, want, why) in cases {
            assert_eq!(suspects(log), want.iter().map(|s| s.to_string()).collect::<Vec<_>>(), "{}", why);
        }
        assert_eq!(
            loader_findings("-- Mod loading issue for: farmersdelight --\nDetails:"),
            [LoaderFinding::FailedToLoad { by: ModRef::same("farmersdelight") }]
        );
    }

    #[test]
    fn a_crash_is_recognised_even_when_the_exit_code_says_success() {
        let cases: &[(&str, bool, &str)] = &[
            (
                "[09:46:03] [Render thread/ERROR]: Unhandled game exception\njava.lang.RuntimeException: boom\nCaused by: java.lang.NullPointerException: No fabric renderer found",
                true,
                "Supplementaries без Indium на macOS: игра вышла с кодом 0, окно вылета не появилось",
            ),
            (
                "[09:46:03] [Render thread/ERROR]: Shutdown failure!\njava.util.ConcurrentModificationException",
                true,
                "сбой при закрытии без «Stopping!» — игрок игру не закрывал",
            ),
            (
                "[11:52:04] [Render thread/INFO] [minecraft/Minecraft]: Stopping!\n[11:52:04] [Render thread/ERROR] [minecraft/Minecraft]: Shutdown failure!\njava.util.ConcurrentModificationException: null\n\tat net.minecraft.client.renderer.texture.TextureManager.close(TextureManager.java:178)",
                false,
                "игрок закрыл игру, текстуры не закрылись: 1 868 ложных вылетов за неделю",
            ),
            (
                "[20:09:55] [Render thread/ERROR]: Unhandled game exception\nBadModError: Sanity check failed.\n[20:09:55] [Render thread/INFO]: Stopping!\n[20:09:55] [Render thread/ERROR]: Shutdown failure!\njava.util.ConcurrentModificationException: null",
                true,
                "то же закрытие после настоящего вылета — вылет",
            ),
            ("[12:00:00] [Render thread/FATAL]: Reported exception thrown!", true, "классический отчёт о вылете"),
            ("#@!@# Game crashed! Crash report saved to: #@!@# crash-reports/crash.txt", true, "строка отчёта в stdout"),
            ("---- Minecraft Crash Report ----\n// Oops", true, "свежий файл crash-reports"),
            (
                "[12:00:00] [Render thread/INFO]: Stopping!\n[12:00:01] [Render thread/INFO]: Saving worlds",
                false,
                "обычный выход кнопкой не вылет",
            ),
            (
                "[12:00:00] [Worker/WARN]: Could not fetch skin: java.net.SocketTimeoutException: Read timed out",
                false,
                "пойманное модом исключение не вылет",
            ),
            ("", false, "пустой лог при коде 0 — игрок закрыл игру"),
            (
                "[12:00:00] [Render thread/INFO]: [CHAT] <griefer> Minecraft has crashed, Reported exception thrown!",
                false,
                "слова о вылете в чате пишет другой игрок или сервер — обычный выход вылетом не становится",
            ),
            (
                "[12:00:00] [Server thread/INFO]: Named entity Zombie['Shutdown failure'/12, l='world'] died",
                false,
                "имя существа задаёт игрок, а строка идёт под INFO — это не отчёт игры о вылете",
            ),
            (
                "[12:00:00] [Render thread/INFO] [STDOUT/]: [net.minecraft.util.registry.Bootstrap:printToSYSOUT:130]: #@!@# Game crashed! Crash report saved to: #@!@# crash.txt",
                true,
                "Forge пишет stdout игры через логгер под INFO — отчёт о вылете в таком виде обязан считаться",
            ),
            (
                "[12:00:00] [Render thread/INFO]: [CHAT] <griefer> [STDOUT/]: #@!@# Game crashed!",
                false,
                "метка STDOUT в тексте чата стоит после заголовка строки и ничего не меняет",
            ),
        ];
        for (log, want, why) in cases {
            assert_eq!(
                reports_crash(log),
                *want,
                "вылет с кодом 0 распознан неверно — игрок не увидит окно «Игра вылетела» или увидит его после обычного выхода. Случай: {why}",
            );
        }
    }

    #[test]
    fn a_report_about_the_quit_itself_is_not_a_crash() {
        let report = |description: &str| format!("---- Minecraft Crash Report ----\n// Oops.\n\nTime: 2026-12-23 21:46:26\nDescription: {description}\n\njava.lang.Error: Watchdog\n");
        let saved = "#@!@# Game crashed! Crash report saved to: #@!@# crash-reports/crash.txt\n";
        let cases: Vec<(String, bool, &str)> = vec![
            (report("Client shutdown"), true, "1.21.4–1.21.11: сторож выхода, 15 секунд после закрытия окна"),
            (report("Client shutdown from post-main") + saved, true, "26.x: игра уже вышла, процесс завис"),
            (report("Client shutdown from window close callback"), true, "26.x: игрок нажал крестик"),
            (report("Game shutdown"), true, "26.x: ошибка при закрытии"),
            (
                format!("[21:46:26] [Client shutdown watchdog/INFO] [STDOUT/]: {}", report("Client shutdown")),
                true,
                "Forge печатает отчёт через логгер",
            ),
            (report("Client shutdown") + &report("Client shutdown"), true, "отчёт в выводе игры и он же файлом"),
            (
                report("Client shutdown") + "-- Mod --\nDescription: This section contains information related to dynamic lighting",
                true,
                "«Description:» внутри отчёта пишет мод",
            ),
            (report("Unexpected error"), false, "настоящий вылет"),
            (report("Watching Server"), false, "завис мир, а не выход"),
            (report("Unexpected error") + &report("Client shutdown"), false, "вылет, а потом завис выход"),
            (
                "[21:46:00] [Render thread/FATAL]: Reported exception thrown!\n".to_string() + &report("Client shutdown"),
                false,
                "игра упала до выхода",
            ),
            ("---- Minecraft Crash Report ----\n// Oops".to_string(), false, "отчёт оборван: о чём он, неизвестно"),
            (saved.to_string(), false, "отчёт сохранён, но не прочитан"),
            (String::new(), false, "отчёта нет"),
        ];
        for (log, quit, why) in cases {
            assert_eq!(died_while_quitting(&log), quit, "{why}");
            if !log.is_empty() {
                assert_eq!(reports_crash(&log), !quit, "{why}");
            }
        }
    }

    #[test]
    fn a_game_the_player_closed_did_not_crash_whatever_its_code() {
        let cases = [
            ("[12:00:00] [Render thread/INFO]: Stopping!\n[12:00:01] [Server thread/INFO]: Saving worlds", true, "Fabric, the world is being saved"),
            ("[27Dec2026 19:12:00.120] [Render thread/INFO] [net.minecraft.client.Minecraft/]: Stopping!\n[27Dec2026 19:12:00.400] [CullThread/INFO] [ModernFix/]: Shutting down culling task!", true, "NeoForge writes the class before the text"),
            ("[12:00:00] [Render thread/ERROR]: Unhandled game exception\njava.lang.RuntimeException: boom\n[12:00:00] [Render thread/INFO]: Stopping!", false, "it crashed and then stopped"),
            ("[12:00:00] [Render thread/INFO]: [CHAT] <griefer> ]: Stopping!", false, "words of another player in the chat"),
            ("[12:00:00] [Server thread/INFO]: Stopping server", false, "the world closed, the game did not"),
            ("[12:00:00] [Server thread/WARN]: Can't keep up! Is the server overloaded?", false, "killed in a running world"),
        ];
        for (log, want, why) in cases {
            assert_eq!(closed_by_the_player(log), want, "{why}");
        }
    }

    /// вход → вердикт: за что косметика уходит в карантин, а за что нет.
    #[test]
    fn only_our_code_at_the_top_of_a_real_failure_blames_our_mod() {
        let cases: &[(&str, bool, &str)] = &[
            (
                "[12:00:01] [Render thread/WARN] [net.millida.mod.net.SkinFetch/]: Could not fetch skin: java.net.SocketTimeoutException: Read timed out\n\
                 \tat java.net.Socket.read(Socket.java:1)\n\
                 \tat net.millida.mod.net.SkinFetch.get(SkinFetch.java:40)\n\
                 [12:05:00] [Render thread/ERROR]: Reported exception thrown!\n\
                 java.lang.NullPointerException: Cannot invoke \"Object.hashCode()\"\n\
                 \tat net.irisshaders.iris.pipeline.Pipeline.render(Pipeline.java:10)",
                false,
                "наш мод сам поймал сетевую ошибку и написал WARN — а упал Iris; раньше это отключало косметику (Forge пишет имя класса в имени логгера)",
            ),
            (
                "java.lang.IllegalStateException: boom\n\
                 \tat net.minecraft.client.renderer.entity.PlayerRenderer.render(PlayerRenderer.java:1)\n\
                 \tat net.minecraft.client.renderer.entity.PlayerRenderer.handler$zza000$millida$renderCape(PlayerRenderer.java:2)",
                true,
                "наш миксин влит в метод игры — первый не-служебный кадр наш",
            ),
            (
                "java.lang.IllegalStateException: boom\n\
                 \tat net.minecraft.client.renderer.entity.PlayerRenderer.handler$zzb000$sodium$render(PlayerRenderer.java:2)\n\
                 \tat net.millida.mod.cosmetics.CosmeticRenderer.render(CosmeticRenderer.java:88)",
                false,
                "первым отвечает чужой миксин (sodium), наш кадр ниже по стеку — не улика",
            ),
            (
                "---- Minecraft Crash Report ----\nDescription: Rendering entity\n\njava.lang.NullPointerException\n\
                 \tat TRANSFORMER/millida@0.1.11/net.millida.mod.cosmetics.CosmeticRenderer.render(CosmeticRenderer.java:88)",
                true,
                "отчёт о вылете Forge: кадр с модульным префиксом, код наш",
            ),
            (
                "[main/ERROR]: Could not execute entrypoint stage 'client' due to errors, provided by 'millida' at 'net.millida.mod.MillidaMod'!",
                true,
                "Fabric сам назвал наш мод",
            ),
            (
                "[main/INFO]: Loading 92 mods:\n\t- millida 0.1.11\n[main/WARN]: Error loading class: net/millida/compat/IrisCompat (java.lang.ClassNotFoundException: net/millida/compat/IrisCompat)",
                false,
                "WARN миксина про необязательную совместимость — игра это переживает",
            ),
            (
                "---- Minecraft Crash Report ----\n\
                 // Why did you do that?\n\n\
                 Description: Client shutdown from post-main\n\n\
                 java.lang.Error: Watchdog\n\n\n\
                 -- Thread Dump --\n\
                 Details:\n\
                 \tThreads: \"Reference Handler\" daemon prio=10 Id=9 RUNNABLE\n\
                 \tat java.base@21.0.7/java.lang.ref.Reference.waitForReferencePendingList(Native Method)\n\n\n\
                 \"millida-realtime-reader\" daemon prio=5 Id=58 RUNNABLE (in native)\n\
                 \tat java.base@21.0.7/sun.nio.ch.SocketDispatcher.read0(Native Method)\n\
                 \tat java.base@21.0.7/sun.nio.ch.NioSocketImpl.read(NioSocketImpl.java:309)\n\
                 \tat net.millida.core.realtime.WebSocketClient$1.run(WebSocketClient.java:270)\n\
                 \t-  locked java.lang.Object@1b2c3d\n\
                 \tat java.base@21.0.7/java.lang.Thread.run(Thread.java:1583)\n\n\
                 \"millida-voice-udp\" daemon prio=5 Id=61 RUNNABLE\n\
                 \tat java.base@21.0.7/sun.nio.ch.DatagramChannelImpl.receive0(Native Method)\n\
                 \tat net.millida.core.voice.net.VoiceConnection.run(VoiceConnection.java:120)\n\n\
                 -- System Details --\n\
                 Details:\n\
                 \tMinecraft Version: 26.2",
                false,
                "сторож выхода (07.10.2026, Sw1ftCore) печатает стеки ВСЕХ живых потоков — наш поток в дампе свидетель, а не виновник; раньше это отключало косметику ~60 игрокам в день",
            ),
            (
                "-- Thread Dump --\n\
                 Details:\n\
                 \tThreads: \"millida-net-1\" daemon prio=5 Id=40 WAITING\n\
                 \tat net.millida.core.platform.ThreadPoolScheduler$1.run(ThreadPoolScheduler.java:25)\n\n\
                 -- System Details --\n\
                 [12:05:00] [Render thread/ERROR]: Reported exception thrown!\n\
                 java.lang.IllegalStateException: boom\n\
                 \tat net.millida.mod.cosmetics.CosmeticRenderer.render(CosmeticRenderer.java:88)",
                true,
                "после дампа потоков настоящий стек ошибки с нашим кадром наверху по-прежнему улика",
            ),
            (
                "[12:00:00] [Render thread/INFO]: [CHAT] <griefer> net.millida.mod.X UnsupportedClassVersionError",
                false,
                "строка чата с именем нашего пакета и словом об ошибке отключала косметику любому, кто её прочитал",
            ),
            (
                "[12:00:00] [main/WARN]: Error loading class: net/millida/mod/MillidaForge (java.lang.UnsupportedClassVersionError: compiled by a more recent version of the Java Runtime)",
                true,
                "байткод новее Java под WARN по-прежнему улика: так выглядела поломка, валившая все сборки",
            ),
        ];
        for (text, want, why) in cases {
            assert_eq!(mod_implicated(text, &OWN_MOD), *want, "{why}\n{text}");
        }
    }

    /// Every case is a real crash the mod was taken away for (14 days to 25.12.2026), shortened.
    #[test]
    fn an_error_the_game_got_over_does_not_take_our_mod_away() {
        let recipe = "[08:54:34] [Render thread/ERROR] [minecraft/RecipeManager]: Parsing error loading recipe letsdocompat:farm_and_charm/cooking/trollber_chili\n\
                      com.google.gson.JsonParseException: Failed to parse either. First: Not a json array\n\
                      \tat MC-BOOTSTRAP/datafixerupper@8.0.16/com.mojang.serialization.DataResult$Error.getOrThrow(DataResult.java:287)\n\
                      \tat TRANSFORMER/minecraft@1.21.1/net.minecraft.world.item.crafting.RecipeManager.apply(RecipeManager.java:60)\n\
                      \tat TRANSFORMER/minecraft@1.21.1/net.minecraft.client.Minecraft.setScreen(Minecraft.java:1057)\n\
                      \tat TRANSFORMER/millida@0.3.35/net.millida.mod.ui.MenuGame.lambda$open$3(MenuGame.java:207)\n\
                      \tat TRANSFORMER/minecraft@1.21.1/net.minecraft.client.main.Main.main(Main.java:230)\n";
        let other_words = recipe.replace("Parsing error loading recipe", "Skipping broken entry");
        let gone_dark = "[12:00:01] [Render thread/ERROR]: Millida FG: сбой на пути кадра (нет контекста OpenGL) — апскейл ВЫКЛЮЧЕН\n\
                         [Render thread/ERROR]: java.lang.IllegalStateException: no current OpenGL context\n\
                         \tat knot//net.millida.mod.fg.FailSafe.noGlContext(FailSafe.java:67)\n\
                         \tat knot//net.millida.mod.fg.FramePresentHook.present(FramePresentHook.java:48)\n";
        let ours = "[12:00:05] [Render thread/ERROR]: Could not draw\njava.lang.IllegalStateException: boom\n\tat knot//net.millida.mod.hud.Sonar.draw(Sonar.java:10)\n";
        let registries = |top: &str| {
            format!(
                "---- Minecraft Crash Report ----\nDescription: mouseClicked event handler\n\n\
                 java.lang.IllegalStateException: Failed to load registries due to above errors\n{top}\
                 \tat net.minecraft.resources.RegistryDataLoader.load(RegistryDataLoader.java:77)\n\
                 \tat net.millida.mod.ui.MenuGame.open(MenuGame.java:207)\n\n\
                 A detailed walkthrough of the error, its code path and all known details is as follows:\n\
                 -- Head --\nThread: Render thread\nStacktrace:\n\tat net.millida.core.menu.Hits.click(Hits.java:100)"
            )
        };
        let menu = "[12:00:00] [Render thread/INFO]: Sound engine started\n";
        let played_on = "[12:20:00] [Render thread/INFO]: Loaded 5 advancements";
        let preview = |root: &str| {
            format!(
                "---- Minecraft Crash Report ----\nDescription: Rendering entity in world\n\n\
                 net.minecraft.ReportedException: Rendering entity in world\n\
                 \tat net.minecraft.client.renderer.entity.EntityRenderDispatcher.render(EntityRenderDispatcher.java:161)\n\
                 \tat net.millida.mod.ui.PlayerPreview.render(PlayerPreview.java:61)\n\
                 Caused by: java.lang.NullPointerException\n\tat {root}\n\t... 30 more"
            )
        };
        let no_stack = "---- Minecraft Crash Report ----\nDescription: Rendering entity in world\n\n\
                        java.lang.NullPointerException: Rendering entity in world\n\n\n\
                        A detailed walkthrough of the error, its code path and all known details is as follows:\n\
                        -- Head --\nThread: Render thread\nStacktrace:\n\
                        \tat net.minecraft.client.renderer.entity.EntityRenderDispatcher.render(EntityRenderDispatcher.java:161)\n\
                        -- Entity being rendered --\nStacktrace:\n\
                        \tat net.minecraft.client.renderer.entity.EntityRenderDispatcher.render(EntityRenderDispatcher.java:161)\n\
                        \tat net.millida.mod.ui.PlayerPreview.render(PlayerPreview.java:61)";
        let cases: Vec<(String, bool, &str)> = vec![
            (recipe.to_string(), false, "Avaloria: a recipe of another mod did not load while our menu button was opening the world"),
            (other_words.clone(), false, "the same stack under words not in the list: the game was the one that threw, and it caught it"),
            (other_words.replace("[08:54:34] [Render thread/ERROR] [minecraft/RecipeManager]: Skipping", "[08:54:34] [Render thread/ERROR]: Unreported exception thrown! Skipping"), false, "even when it ends the game, the button is not at fault"),
            (registries(""), false, "another data pack broke the world our button was opening: 104 computers"),
            (registries("\tat net.millida.mod.net.Packs.read(Packs.java:5)\n"), true, "our own code threw on the way"),
            (gone_dark.to_string(), false, "frame generation switched itself off and said so: 430 computers, the most frequent of all"),
            (menu.to_string() + ours + played_on, false, "our mod failed once, and the game went on for twenty minutes"),
            (menu.to_string() + ours + "[12:00:20] [Render thread/INFO]: Stopping!", true, "our mod failed and the game was gone in seconds"),
            (ours.to_string() + "[12:20:00] [Render thread/INFO]: waiting", true, "the menu never came: the loader's error screen may stay open for any time"),
            (ours.to_string() + "---- Minecraft Crash Report ----\nDescription: Rendering\n\njava.lang.IllegalStateException\n\tat net.foo.Bar.baz(Bar.java:1)", false, "the report names another mod: what the log held before is the past"),
            (preview("net.foo.CapeLayer.render(CapeLayer.java:5)"), false, "the layer of another mod failed inside our preview: the root cause decides"),
            (preview("net.minecraft.client.renderer.entity.EntityRenderer.render(EntityRenderer.java:5)"), true, "nobody between our preview and the game"),
            (no_stack.to_string(), true, "the JVM left the exception without a stack: the sections of the report have it"),
            (
                "java/lang/ClassNotFoundException: error in opening JAR file <Zip file open error> C:\\Users\\x\\AppData\\Roaming\\net.millida.launcher\\java\\8\\lib\\rt.jar".to_string(),
                false,
                "a damaged Java in the folder of the launcher, which is named like our packages",
            ),
        ];
        for (text, want, why) in cases {
            assert_eq!(mod_implicated(&text, &OWN_MOD), want, "{why}\n{text}");
        }
        let told = mod_evidence(&registries("\tat net.millida.mod.net.Packs.read(Packs.java:5)\n"), &OWN_MOD).unwrap_or_default();
        assert_eq!(told, "java.lang.IllegalStateException: Failed to load registries due to above errors | at net.millida.mod.net.Packs.read(Packs.java:5)");
    }

    /// CTbP98Qmhz, 26.2 Fabric: Shine does not fit the Sodium of the build.
    #[test]
    fn a_game_that_joined_halfway_is_judged_by_the_packet_it_dropped() {
        let packet = "[19:53:35] [Render thread/ERROR]: Failed to handle packet ClientboundLoginPacket[playerId=1], disconnecting\n\
                      java.lang.RuntimeException: Mixin transformation of net.caffeinemc.mods.sodium.client.render.chunk.ShaderChunkRenderer failed\n\
                      \tat net.fabricmc.loader.impl.launch.knot.KnotClassDelegate.tryLoadClass(KnotClassDelegate.java:337)\n\
                      Caused by: org.spongepowered.asm.mixin.injection.throwables.InvalidInjectionException: Invalid descriptor on shine.mixins.json:sodium.SodiumShaderChunkRendererMixin from mod shine\n\
                      [19:53:35] [Render thread/FATAL]: Unreported exception thrown!\n";
        let report = |what: &str| format!("---- Minecraft Crash Report ----\nDescription: Unexpected error\n\njava.lang.NullPointerException: {what}\n\tat net.minecraft.client.Minecraft.tick(Minecraft.java:1)\n");
        let no_player = report("Cannot invoke \"net.minecraft.client.player.LocalPlayer.getInventory()\" because \"this.minecraft.player\" is null");
        let cases = [
            (format!("{packet}{no_player}"), "Invalid descriptor on shine.mixins.json", "the packet broke the join, the missing player is what came of it"),
            (format!("{packet}{}", report("boom")), "java.lang.NullPointerException: boom", "a crash of its own is told by its own report"),
            (no_player.clone(), "LocalPlayer.getInventory()", "no dropped packet: the report is all there is"),
        ];
        for (text, want, why) in cases {
            let got = crash_cause(&text);
            assert!(got.contains(want), "{why}: {got}");
        }
    }

    #[test]
    fn what_our_mod_says_about_itself_is_not_the_cause() {
        let end = "[12:00:00] [Render thread/INFO]: Reloading ResourceManager: vanilla\n";
        for note in [
            "[12:00:01] [Render thread/ERROR]: Menu block scene could not be meshed: net.minecraft.class_148: Tesselating liquid in world, the drawn lobby is back",
            "Millida chat: /irc is not available on this Fabric version (ClassNotFoundException)",
            "[12:00:01] [millida-realtime/INFO]: Millida realtime: connected",
            "[12:00:01] [millida-net-1/WARN]: [Millida] rooms GET /rooms/invites -> 401",
        ] {
            assert_eq!(crash_cause(&format!("{end}{note}\n")), "Reloading ResourceManager: vanilla", "{note}");
        }
        let refusal = "\t - Mod 'Millida' (millida) 0.3.35 requires version [0.16.0, ∞) of fabricloader, which is missing!";
        assert!(crash_cause(&format!("{end}{refusal}\n")).contains("fabricloader"), "the loader refuses our mod: that is the cause");
    }

    #[test]
    fn a_section_of_a_mod_does_not_hide_the_exception_of_the_report() {
        let log = "[12:00:01] [Worker/ERROR]: Bad thing\njava.lang.IllegalArgumentException: early\n\
                   ---- Minecraft Crash Report ----\nDescription: Rendering overlay\n\njava.lang.NoSuchMethodError: net.minecraft.X.y()\n\tat net.foo.Bar.baz(Bar.java:1)\n\n\
                   A detailed walkthrough of the error, its code path and all known details is as follows:\n\
                   -- Dynamic Lighting --\nDetails:\n\tDescription: This section contains information related to dynamic lighting, this may not be related to your crash.\n\tMode: Fancy";
        assert_eq!(crash_cause(log), "java.lang.NoSuchMethodError: net.minecraft.X.y()");
        assert!(crash_stack(log).contains("net.foo.Bar.baz"));
        assert_eq!(frame_culprits(log), vec![FrameCulprit::Class("net/foo/Bar".into())]);
        assert!(fatal_line_with(log, &["nosuchmethoderror"]).is_some());
    }

    #[test]
    fn an_error_the_game_outlived_is_not_the_cause() {
        let pack = "[12:00:10] [Render thread/ERROR] [minecraft/AbstractPackResources]: Couldn't load pack metadata\n\
                    com.google.gson.JsonParseException: No key pack_format in MapLike[{\"min_format\":84}]\n\
                    \tat net.minecraft.server.packs.repository.Pack.readPackMetadata(Pack.java:84)\n\
                    [12:00:10] [Render thread/WARN] [minecraft/Pack]: Missing metadata in pack file/FreshLX.zip\n";
        let menu = "[12:00:20] [Render thread/INFO]: Sound engine started\n";
        let early = "[12:00:30] [Worker/ERROR]: Bad thing\njava.lang.IllegalArgumentException: early\n\tat net.foo.Bar.baz(Bar.java:1)\n";
        let late = "[12:19:40] [Render thread/ERROR]: Bad thing\njava.util.ConcurrentModificationException: late\n\tat net.foo.Bar.baz(Bar.java:1)\n";
        let end = "[12:20:00] [Render thread/INFO]: Saving worlds\n[12:20:01] [Render thread/INFO]: [CHAT] <player> bye";
        // The capture of the launcher has no time, the game's own log after it has.
        let untimed = early.replace("[12:00:30] ", "");
        let midnight = early.replace("[12:00:30]", "[23:59:30]") + "[00:00:10] [Render thread/INFO]: Stopping!";
        let cases: [(String, &str, &str); 7] = [
            (format!("{pack}{menu}{early}{late}{end}"), "java.util.ConcurrentModificationException: late", "the last thing that broke, not the first"),
            (format!("{pack}{menu}{early}{end}"), "Saving worlds", "nothing broke near the end: no error is named, and never the chat"),
            (format!("{pack}[12:00:12] [Render thread/INFO]: Stopping!"), "Stopping!", "a pack for another version of the game is never the cause"),
            (format!("{early}[12:20:00] [Render thread/INFO]: waiting"), "java.lang.IllegalArgumentException: early", "the menu never came, the first error is the root"),
            (format!("{menu}{untimed}{menu}{early}{end}"), "Saving worlds", "the time of a line without one is taken from its twin"),
            (format!("{menu}{midnight}"), "java.lang.IllegalArgumentException: early", "forty seconds across midnight"),
            (
                "[12:00:01] [Render thread/ERROR]: Millida FG: выключено\n[Render thread/ERROR]: java.lang.IllegalStateException: true\n\tat net.millida.mod.fg.FailSafe.oldIntelDriver(FailSafe.java:90)\n\
                 [12:00:02] [Render thread/ERROR]: Unreported exception thrown!\njava.lang.NullPointerException: real".to_string(),
                "java.lang.NullPointerException: real",
                "a failure our mod only wrote down",
            ),
        ];
        for (text, want, why) in cases {
            assert_eq!(crash_cause(&text), want, "{why}\n{text}");
        }
    }

    /// Причина — то, ради чего телеметрия вообще нужна для «загляни в лог».
    #[test]
    fn cause_is_the_first_meaningful_error_line() {
        let cases: &[(&str, &str, &str)] = &[
            (
                "[12:00:00] [main/INFO]: Loading 12 mods\n\
                 [12:00:01] [main/ERROR]: Incompatible mods found!\n\
                 net.fabricmc.loader.impl.FormattedException: Some of your mods are incompatible with the game or each other!\n\
                 \t - Mod 'Sodium' (sodium) 0.6.0 requires version 1.21.4 of minecraft, but only the wrong version is present: 1.21.1!",
                "Mod 'Sodium' (sodium) 0.6.0 requires version 1.21.4 of minecraft",
                "Fabric: строка отказа загрузчика",
            ),
            (
                "[25сент.2026 13:29:03.409] [main/ERROR] [net.minecraftforge.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:\n\
                 \tMod ID: 'craftedcore', Requested by: 'walkers', Expected range: '[5.8.1,)', Actual version: '[MISSING]'",
                "Mod ID: 'craftedcore', Requested by: 'walkers'",
                "Forge: какой мод чего требует",
            ),
            (
                "---- Minecraft Crash Report ----\n// Oops.\n\nTime: 2026-09-25\nDescription: Initializing game\n\n\
                 java.lang.RuntimeException: Could not execute entrypoint stage 'main' due to errors, provided by 'create'!\n\
                 \tat net.fabricmc.loader.impl.FabricLoaderImpl.lambda$invokeEntrypoints$2(FabricLoaderImpl.java:388)\n\
                 Caused by: java.lang.NoSuchFieldError: TOOLTIP\n\tat com.simibubi.create.Create.init(Create.java:10)\n\n\
                 A detailed walkthrough of the error, its code path and all known details is as follows:",
                "java.lang.RuntimeException: Could not execute entrypoint stage 'main' due to errors, provided by 'create'! | Caused by: java.lang.NoSuchFieldError: TOOLTIP",
                "отчёт о вылете: исключение и корень цепочки",
            ),
            (
                "[12:00:00] [Render thread/WARN]: Skipping: java.lang.NoClassDefFoundError: dev/emi/Api\n\
                 [12:00:05] [Render thread/ERROR]: Unreported exception thrown!\n\
                 java.lang.IllegalArgumentException: bad texture\n\tat net.minecraft.client.X.y(X.java:1)",
                "java.lang.IllegalArgumentException: bad texture",
                "WARN с исключением — не причина, причина — то, что под ERROR",
            ),
            (
                "[12:00:01] [Render thread/ERROR]: Couldn't connect to realms
                 com.mojang.realmsclient.exception.RealmsServiceException: Realms authentication error with message 'x'
                 \tat com.mojang.realmsclient.client.RealmsClient.execute(RealmsClient.java:1)
                 Caused by: java.lang.RuntimeException: Failed to parse into SignedJWT
                 [12:00:02] [Render thread/ERROR]: Failed to retrieve profile key pair
                 java.io.IOException: Could not retrieve profile key pair
                 [12:00:09] [Render thread/ERROR]: Unreported exception thrown!
                 java.lang.NullPointerException: boom in mod\n\tat net.foo.Bar.baz(Bar.java:1)",
                "java.lang.NullPointerException: boom in mod",
                "шум офлайн-входа под ERROR — не причина, причина дальше",
            ),
            (
                "#\n# A fatal error has been detected by the Java Runtime Environment:\n#\n\
                 #  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ff93c726200, pid=16520, tid=17728\n\
                 # Problematic frame:\n# C  [atio6axx.dll+0x196200]\n#",
                "EXCEPTION_ACCESS_VIOLATION (0xc0000005) | C [atio6axx.dll+0x196200]",
                "hs_err: код и кадр",
            ),
            (
                "[Lithium] Mod 'supplementaries' attempted to override option 'mixin' with an invalid value, ignoring[15:36:35.807] [main/INFO] [LithiumConfig/]: Option 'mixin.experimental.entity.block_caching.suffocation' requires 'mixin.util.block_tracking=true' but found 'false'.\n\
                 ---- Minecraft Crash Report ----\nDescription: Initializing game\n\n\
                 java.lang.IllegalStateException: Failed to bake models\n\tat net.foo.Bar.baz(Bar.java:1)",
                "java.lang.IllegalStateException: Failed to bake models",
                "All of Aeronautics 24.10: строка Lithium о своих настройках стояла причиной 314 вылетов за три дня вместо исключения",
            ),
        ];
        for (text, want, why) in cases {
            let got = scrub_cause(&crash_cause(text), None, "");
            assert!(got.contains(want), "{why}: ждали {want:?} внутри {got:?}");
            assert!(got.chars().count() <= CAUSE_MAX);
        }
    }

    fn r(name: &str, id: &str) -> ModRef {
        ModRef { name: name.into(), id: id.into() }
    }

    fn req(by: ModRef, dep: ModRef, range: &str, present: Option<&str>) -> LoaderFinding {
        LoaderFinding::Requires { by, dep, range: range.into(), present: present.map(String::from) }
    }

    /// log fragment -> findings. The strings are the loaders' own templates
    /// (Fabric Messages.properties, Quilt quilt_loader.properties, Forge and
    /// NeoForge ModSorter), each as it lands in latest.log. A line the parser
    /// misses leaves «Починить сборку» with nothing to do but re-hash files.
    #[test]
    fn loader_refusals_become_findings() {
        let cases: Vec<(&str, &str, Vec<LoaderFinding>)> = vec![
            (
                "Fabric: нет зависимости",
                "[main/ERROR]: Incompatible mods found!\nnet.fabricmc.loader.impl.FormattedException: Some of your mods are incompatible with the game or each other!\nMore details:\n\t - Mod 'Mod Menu' (modmenu) 7.2.2 requires any version of fabric-api, which is missing!",
                vec![req(r("Mod Menu", "modmenu"), r("fabric-api", "fabric-api"), "*", None)],
            ),
            (
                "Fabric: зависимость не той версии",
                "\t - Mod 'Iris' (iris) 1.7.0+mc1.20.1 requires version 0.5.8 or later of mod 'Sodium' (sodium), but only the wrong version is present: 0.5.3!",
                vec![req(r("Iris", "iris"), r("Sodium", "sodium"), ">=0.5.8", Some("0.5.3"))],
            ),
            (
                "Fabric: мод под другую версию игры",
                "\t - Mod 'Sodium' (sodium) 0.6.0 requires version 1.21.4 of minecraft, but only the wrong version is present: 1.21.1!",
                vec![req(r("Sodium", "sodium"), r("minecraft", "minecraft"), "=1.21.4", Some("1.21.1"))],
            ),
            (
                "Fabric: диапазон мажорной версии",
                "\t - Mod 'Archers' (archers) 1.0.6 requires any 0.12.x version of spell_engine, which is missing!",
                vec![req(r("Archers", "archers"), r("spell_engine", "spell_engine"), ">=0.12 <0.13", None)],
            ),
            (
                "Fabric: несовместимые моды",
                "\t - Mod 'Iris' (iris) 1.7.0 is incompatible with any version of mod 'OptiFabric' (optifabric), yet a conflicting version is present: 1.13.0!",
                vec![LoaderFinding::Incompatible { by: r("Iris", "iris"), other: r("OptiFabric", "optifabric") }],
            ),
            (
                "Fabric: рекомендация не мешает запуску",
                "[main/WARN]: Warnings were found!\n - Mod 'Debugify' (debugify) 1.20.1+2.0 recommends any 3.x version of yet-another-config-lib, which is missing!",
                vec![],
            ),
            (
                "Fabric: миксин мода не встал",
                "[main/ERROR]: Mixin apply for mod entityculling failed entityculling.mixins.json:WorldRendererMixin from mod entityculling -> net.minecraft.class_761: org.spongepowered.asm.mixin.injection.throwables.InvalidInjectionException",
                vec![LoaderFinding::MixinFailed { by: r("entityculling", "entityculling") }],
            ),
            (
                "Quilt: требование по шаблону quilt_loader",
                "[main/ERROR]: 'Iris' (iris) requires any version between 0.5.0 (inclusive) and 0.6.0 (exclusive) of 'Sodium' (sodium)",
                vec![req(r("Iris", "iris"), r("Sodium", "sodium"), ">=0.5.0 <0.6.0", None)],
            ),
            (
                "Quilt: дубль мода",
                "[main/ERROR]: Duplicate mod: sodium",
                vec![LoaderFinding::Duplicate { id: "sodium".into(), files: vec![] }],
            ),
            (
                "Forge: нет обязательной зависимости и не та версия игры",
                "[25сент.2026 13:29:03.409] [main/ERROR] [net.minecraftforge.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:\n\tMod ID: 'minecraft', Requested by: 'walkers', Expected range: '[1.20.4,)', Actual version: '1.20.1'\n\tMod ID: 'craftedcore', Requested by: 'walkers', Expected range: '[5.8.1,)', Actual version: '[MISSING]'",
                vec![
                    req(r("walkers", "walkers"), r("minecraft", "minecraft"), ">=1.20.4", Some("1.20.1")),
                    req(r("walkers", "walkers"), r("craftedcore", "craftedcore"), ">=5.8.1", None),
                ],
            ),
            (
                "Forge: необязательные зависимости не чинятся",
                "[main/ERROR] [net.minecraftforge.fml.loading.ModSorter/LOADING]: Unsupported installed optional dependencies:\n\tMod ID: 'jei', Requested by: 'appleskin', Expected range: '[15.0,)', Actual version: '11.6.0'",
                vec![],
            ),
            (
                "Forge: дубли",
                "[main/ERROR] [net.minecraftforge.fml.loading.UniqueModListBuilder/LOADING]: Found duplicate mods:\n\tMod ID: 'jei' from mod files: jei-1.20.1-forge-15.2.0.27.jar, jei-1.20.1-forge-15.3.0.4.jar",
                vec![LoaderFinding::Duplicate {
                    id: "jei".into(),
                    files: vec!["jei-1.20.1-forge-15.2.0.27.jar".into(), "jei-1.20.1-forge-15.3.0.4.jar".into()],
                }],
            ),
            (
                "Forge 1.12: список требований",
                "[Client thread/ERROR] [FML]: The mod jeresources (Just Enough Resources) requires mods [jei@[4.15.0,)] to be available",
                vec![req(r("jeresources", "jeresources"), r("jei", "jei"), ">=4.15.0", None)],
            ),
            (
                "NeoForge: зависимость не той версии",
                "[main/ERROR] [net.neoforged.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:\n\tMod ID: 'curios', Requested by: 'artifacts', Expected range: '[9.0.5,10)', Actual version: '8.0.1'",
                vec![req(r("artifacts", "artifacts"), r("curios", "curios"), ">=9.0.5 <10", Some("8.0.1"))],
            ),
            (
                "NeoForge: несовместимость",
                "[main/ERROR] [net.neoforged.fml.loading.ModSorter/LOADING]: Incompatibilities between mods:\n\tMod 'iris' is incompatible with 'embeddium', versions: '[0,)'; Version found: '0.3.31'",
                vec![LoaderFinding::Incompatible { by: r("iris", "iris"), other: r("embeddium", "embeddium") }],
            ),
            (
                "NeoForge: мод другого загрузчика",
                "[main/ERROR]: File mods/sodium-fabric-0.5.11+mc1.21.jar is a Fabric mod and cannot be loaded",
                vec![LoaderFinding::WrongLoader { file: "sodium-fabric-0.5.11+mc1.21.jar".into(), loader: "fabric".into() }],
            ),
            (
                "NeoForge: дубль с кодами цвета",
                "Mod §ejei§r is present in multiple files: jei-a.jar, jei-b.jar",
                vec![LoaderFinding::Duplicate { id: "jei".into(), files: vec!["jei-a.jar".into(), "jei-b.jar".into()] }],
            ),
            (
                "NeoForge: миксин по шаблону FML",
                "[main/ERROR]: Mixin application of create.mixins.json from Create (create) has failed",
                vec![LoaderFinding::MixinFailed { by: r("create", "create") }],
            ),
            (
                "INFO-строка Angelica не отказ загрузчика",
                "[main/INFO]: Mod 'angelica' may be incompatible with other incompatible mods (if present)",
                vec![],
            ),
        ];
        for (why, log, want) in cases {
            assert_eq!(loader_findings(log), want, "{}: разбор отказа загрузчика неверен — починка сделает не то\n{}", why, log);
        }
    }

    /// loader notation -> predicate. Ranges are compared by the catalogue pick,
    /// so a wrong bound installs a version the loader refuses again.
    #[test]
    fn loader_ranges_read_as_predicates() {
        let cases: [(&str, &str, &str); 10] = [
            ("[5.8.1,)", ">=5.8.1", "Forge: от версии"),
            ("[1.20,1.21)", ">=1.20 <1.21", "Forge: полуинтервал"),
            ("(,2.0]", "<=2.0", "Forge: до версии"),
            ("[1.0]", "=1.0", "Forge: ровно"),
            ("1.0", ">=1.0", "Maven: рекомендованная версия"),
            ("[1,2),[3,4)", ">=1 <2", "объединение: берётся первый интервал"),
            ("", "*", "пусто — любая"),
            ("[9.0.5,10)", ">=9.0.5 <10", "NeoForge"),
            ("(1.0,2.0)", ">1.0 <2.0", "строгие границы"),
            ("[,)", "*", "без границ"),
        ];
        for (spec, want, why) in cases {
            assert_eq!(maven_range(spec), want, "{}: {}", spec, why);
        }
        let phrases: [(&str, &str, &str); 9] = [
            ("any version", "*", "Fabric: любая"),
            ("version 0.5.8 or later", ">=0.5.8", "Fabric: от"),
            ("version 2.0 or earlier", "<=2.0", "Fabric: до"),
            ("any version after 1.2", ">1.2", "Fabric: строго после"),
            ("any version before 3", "<3", "Fabric: строго до"),
            ("any 3.x version", ">=3 <4", "Fabric: мажорная"),
            ("version 1.21.4", "=1.21.4", "Fabric: ровно"),
            ("at least version 1.0 or any newer version", ">=1.0", "Quilt: от"),
            ("a version in the range [1.0,2.0)", ">=1.0 <2.0", "Quilt: интервал Maven"),
        ];
        for (phrase, want, why) in phrases {
            assert_eq!(phrase_range(phrase), want, "{}: {}", phrase, why);
        }
    }

    #[test]
    fn cause_leaves_no_home_build_nick_or_token() {
        let raw = "java.io.FileNotFoundException: C:\\Users\\Вася\\AppData\\Roaming\\net.millida.launcher\\minecraft\\profiles\\Моя сборка\\config\\Steve.json (Session ID is token:eyJhbGciOi.abc) player Steve";
        let got = scrub_cause(raw, Some("C:\\Users\\Вася"), "steve");
        for leaked in ["Вася", "Моя сборка", "Steve", "eyJhbGciOi"] {
            assert!(!got.contains(leaked), "{leaked} утёк: {got}");
        }
        assert!(got.contains("~\\AppData") && got.contains("profiles\\<build>\\config"), "{got}");
        let long = "x".repeat(CAUSE_MAX + 500);
        assert_eq!(scrub_cause(&long, None, "").chars().count(), CAUSE_MAX);
    }

    /// The crash report of a mod crash: the stack goes out with its first 15 frames and the
    /// «Caused by» inside them, in order, and stops at the next section of the report.
    #[test]
    fn stack_takes_the_first_frames_of_the_crash() {
        let mut report = String::from(
            "---- Minecraft Crash Report ----\nDescription: Rendering overlay\n\njava.lang.NullPointerException: Cannot invoke \"Object.hashCode()\"\n",
        );
        report.push_str("\tat TRANSFORMER/millida@0.3.35/net.millida.hud.Sonar.render(Sonar.java:41) ~[millida-mod-forge-1.20.1-0.3.35.jar%23190!/:?]\n");
        for i in 0..20 {
            report.push_str(&format!("\tat net.minecraft.client.renderer.GameRenderer.m_{i}(GameRenderer.java:{i})\n"));
            if i == 3 {
                report.push_str("Caused by: java.lang.IllegalStateException: closed\n");
            }
        }
        report.push_str("\n\nA detailed walkthrough of the error, its code path and all known details is as follows:\n\tat should.not.Appear(X.java:1)\n");
        let stack = crash_stack(&report);
        let parts: Vec<&str> = stack.split(" | ").collect();
        assert_eq!(parts.iter().filter(|p| p.starts_with("at ")).count(), STACK_FRAMES, "{stack}");
        assert!(parts[0].starts_with("at TRANSFORMER/millida@0.3.35/net.millida.hud.Sonar.render"), "{stack}");
        assert!(parts.contains(&"Caused by: java.lang.IllegalStateException: closed"), "{stack}");
        assert!(!stack.contains("should.not.Appear"), "{stack}");
        assert!(crash_stack("[12:00:00] [Render thread/INFO]: Stopping!").is_empty());
    }

    /// Frames carry jar paths: the OS user name, the build name and the nick never leave in them,
    /// even in the file URL form a classloader prints and for a folder outside the home.
    #[test]
    fn stack_leaves_no_user_folder_build_or_nick() {
        let log = "[12:00:00] [Render thread/ERROR]: Crash\n\
            java.lang.RuntimeException: Steve broke\n\
            \tat a.B.c(B.java:1) ~[file:/C:/Users/Вася/AppData/Roaming/net.millida.launcher/minecraft/profiles/Моя сборка/mods/x.jar:?]\n\
            \tat d.E.f(E.java:2) ~[D:\\Users\\Petya\\mods\\y.jar:?]\n";
        let got = scrub_cause(&crash_stack(log), Some("C:\\Users\\Вася"), "steve");
        assert!(got.starts_with("at a.B.c(B.java:1)"), "{got}");
        for leaked in ["Вася", "Petya", "Моя сборка", "Steve"] {
            assert!(!got.contains(leaked), "{leaked} утёк: {got}");
        }
        assert!(got.contains("file:/~/AppData") && got.contains("profiles/<build>/mods"), "{got}");
    }

    /// log fragment -> findings, for wordings the loaders print besides their
    /// listings: the NeoForge loading screen in the crash report, the Forge
    /// «Failure message», a Fabric entrypoint, duplicate lists one mod per line.
    #[test]
    fn crash_report_wordings_become_findings() {
        let cases: Vec<(&str, &str, Vec<LoaderFinding>)> = vec![
            (
                "NeoForge 20.4+: зависимости нет — в отчёте о вылете своя формулировка",
                "-- Mod loading issue --\nDetails:\n\tMod file: /mods/mowziesmobs-1.7.0.jar\n\tFailure message: Mod §emowziesmobs§r requires §6geckolib§r §o4.4.4§r or above\n\t\t§7Currently, §6geckolib§r§7 is §onot installed",
                vec![req(r("mowziesmobs", "mowziesmobs"), r("geckolib", "geckolib"), ">=4.4.4", None)],
            ),
            (
                "NeoForge 20.4+: зависимость не той версии — версия берётся из строки Currently",
                "\tFailure message: Mod §eartifacts§r requires §6curios§r §o9.0.5 or above, and below 10§r\n\t\t§7Currently, §6curios§r§7 is §o8.0.1",
                vec![req(r("artifacts", "artifacts"), r("curios", "curios"), ">=9.0.5 <10", Some("8.0.1"))],
            ),
            (
                "NeoForge 20.4+: моду нужен загрузчик новее — это потом станет «Обновить загрузчик»",
                "\tFailure message: Mod §esodium§r requires §6neoforge§r §o21.1.50§r or above\n\t\t§7Currently, §6neoforge§r§7 is §o21.1.20",
                vec![req(r("sodium", "sodium"), r("neoforge", "neoforge"), ">=21.1.50", Some("21.1.20"))],
            ),
            (
                "Forge: мод упал при загрузке",
                "\tMod File: /mods/create-1.20.1-0.5.1.f.jar\n\tFailure message: Create (create) has failed to load correctly\n\t\tjava.lang.NoSuchMethodError: 'void net.minecraft.world.level.Level.m_46672_()'",
                vec![LoaderFinding::FailedToLoad { by: r("Create", "create") }],
            ),
            (
                "Fabric: точка входа мода бросила исключение",
                "[main/ERROR]: Could not execute entrypoint stage 'client' due to errors, provided by 'sodium' at 'net.caffeinemc.mods.sodium.fabric.SodiumFabricMod'!",
                vec![LoaderFinding::FailedToLoad { by: r("sodium", "sodium") }],
            ),
            (
                "Forge: два мода с одним пакетом",
                "Exception in thread \"main\" java.lang.module.ResolutionException: Modules forgeconfigapiport and fmlcore export package net.minecraftforge.fml.config to module gundb",
                vec![LoaderFinding::PackageClash { a: "forgeconfigapiport".into(), b: "fmlcore".into(), package: "net.minecraftforge.fml.config".into() }],
            ),
            (
                "Fabric: мод на Kotlin без Fabric Language Kotlin",
                "java.lang.RuntimeException: Failed to setup mod Zoomify (C:\\mc\\mods\\zoomify.jar)\nCaused by: java.lang.Exception: Could not find adapter 'kotlin' (mod zoomify!)",
                vec![req(r("zoomify", "zoomify"), r("Fabric Language Kotlin", "fabric-language-kotlin"), "*", None)],
            ),
            (
                "Fabric: список дублей по одному на строку, без файлов",
                "net.fabricmc.loader.impl.FormattedException: Mod resolution encountered an incompatible mod set!\nA potential solution has been determined:\n\t - Remove one of the following duplicate mods:\n\t\t - Sodium (sodium) 0.5.3+mc1.20.1\n\t\t - Sodium (sodium) 0.5.8+mc1.20.1\n\t - Replace mod 'Iris' (iris) 1.6.4 with version 1.7.0",
                vec![LoaderFinding::Duplicate { id: "sodium".into(), files: vec![] }],
            ),
            (
                "Forge 1.12: дубль в логе",
                "[Client thread/ERROR] [FML]: Found a duplicate mod jei at [C:\\mc\\mods\\jei_1.12.2-4.15.0.268.jar, C:\\mc\\mods\\jei_1.12.2-4.16.1.302.jar]",
                vec![LoaderFinding::Duplicate {
                    id: "jei".into(),
                    files: vec!["jei_1.12.2-4.15.0.268.jar".into(), "jei_1.12.2-4.16.1.302.jar".into()],
                }],
            ),
            (
                "Forge 1.12: DuplicateModsFoundException в отчёте о вылете",
                "Duplicate Mods:\n\tjei : C:\\mc\\mods\\jei_a.jar\n\tjei : C:\\mc\\mods\\jei_b.jar\n\nnet.minecraftforge.fml.common.DuplicateModsFoundException",
                vec![LoaderFinding::Duplicate { id: "jei".into(), files: vec!["jei_a.jar".into(), "jei_b.jar".into()] }],
            ),
            (
                "дубли под WARN — игра их пережила",
                "[main/WARN]: Found duplicate mods:\n[main/INFO]: Loading 120 mods",
                vec![],
            ),
            (
                "Fabric на 26.x: classTweaker мода в чужом пространстве имён — мод под другую версию игры",
                "Exception in thread \"main\" java.lang.RuntimeException: Failed to read classTweaker file from mod sodium\n\tat net.fabricmc.loader.impl.FabricLoaderImpl.loadClassTweakers(FabricLoaderImpl.java:612)\nCaused by: net.fabricmc.classtweaker.api.ClassTweakerFormatException: line 1: Namespace (intermediary) does not match current runtime namespace (official)",
                vec![req(r("sodium", "sodium"), r("minecraft", "minecraft"), "*", None)],
            ),
            (
                "classTweaker не прочитался по другой причине — версию игры не винить",
                "java.lang.RuntimeException: Failed to read classTweaker file from mod sodium\nCaused by: java.nio.file.NoSuchFileException: sodium.classtweaker",
                vec![],
            ),
        ];
        for (why, log, want) in cases {
            assert_eq!(loader_findings(log), want, "{}: разбор отказа загрузчика неверен — починка сделает не то\n{}", why, log);
        }
    }

    /// NeoForge restriction wording -> predicate the catalogue pick reads.
    #[test]
    fn neoforge_restrictions_read_as_predicates() {
        let cases: [(&str, &str, &str); 8] = [
            ("4.4.4 or above", ">=4.4.4", "обычное «не ниже»"),
            ("above 1.0", ">1.0", "строго выше"),
            ("2.0 or below", "<=2.0", "не выше"),
            ("below 2.0", "<2.0", "строго ниже"),
            ("9.0.5 or above, and below 10", ">=9.0.5 <10", "полуинтервал [9.0.5,10)"),
            ("between 1.0 and 2.0 (exclusive)", ">1.0 <2.0", "открытый интервал"),
            ("any", "*", "любая версия"),
            ("1.2.3", ">=1.2.3", "голая версия у Maven — рекомендуемая, не точная"),
        ];
        for (phrase, want, why) in cases {
            assert_eq!(neoforge_range(phrase), want, "{phrase}: {why}");
        }
    }

    /// crash log -> the mods its fatal exception came out of, most likely first.
    /// Without this a crash inside a foreign mod with no «Suspected Mods» left
    /// the dialog with nothing to switch off.
    #[test]
    fn an_exception_torn_from_its_thread_header_is_still_the_cause() {
        let stack = "\tat com.example.Main.main(Main.java:1)\nCaused by: java.lang.ClassNotFoundException: org.spongepowered.asm.launch.MixinTweaker\n\tat java.lang.ClassLoader.loadClass(Unknown Source)";
        for (head, why) in [
            ("Exception in thread \"main\" \njava.lang.RuntimeException: Unable to launch", "a break right after the header"),
            ("Exception in thread \"main\" [authlib-injector] [INFO] Transformed [a.B] with [C]\njava.lang.RuntimeException: Unable to launch", "the agent wrote in between"),
            ("Exception in thread \"main\" java.lang.RuntimeException: Unable to launch", "in one line, as before"),
        ] {
            let cause = crash_cause(&format!("{head}\n{stack}"));
            assert!(cause.contains("RuntimeException: Unable to launch") && cause.contains("MixinTweaker"), "{why}: {cause}");
        }
        assert_eq!(crash_cause("Exception in thread \"main\" \nJava HotSpot warning"), "Exception in thread \"main\"", "nothing follows: the header is all there is");
    }

    /// 29.12.2026: NeoForge prints the exception into the log, above the header the JVM leaves on the console.
    #[test]
    fn an_exception_printed_above_its_header_is_the_cause() {
        let neoforge = [
            "[18:32:29] [main/WARN] [os.ut.pl.wi.WmiQueryHandler/]: COM exception: Invalid Query",
            "[18:32:29] [main/INFO] [STDERR/]: [java.lang.ThreadGroup:uncaughtException:-1]: java.lang.RuntimeException: java.lang.reflect.InvocationTargetException",
            "[18:32:29] [main/INFO] [STDERR/]: [java.lang.ThreadGroup:uncaughtException:-1]: \tat MC-BOOTSTRAP/cpw.mods.modlauncher.Launcher.main(Launcher.java:74)",
            "[18:32:29] [main/INFO] [STDERR/]: [java.lang.Throwable:printStackTrace:-1]: Caused by: java.lang.reflect.InvocationTargetException",
            "[18:32:29] [Worker-1/INFO] [some.mod/]: another thread in between",
            "[18:32:29] [main/INFO] [STDERR/]: [java.lang.Throwable:printStackTrace:-1]: \t... 8 more",
            "[18:32:29] [main/INFO] [STDERR/]: [java.lang.Throwable:printStackTrace:-1]: Caused by: java.lang.NoClassDefFoundError: net/caffeinemc/mods/sodium/api/vertex/serializer/VertexSerializer",
            "[18:32:29] [main/INFO] [STDERR/]: [java.lang.Throwable:printStackTrace:-1]: \tat TRANSFORMER/net.minecraft.SystemReport.handler$zpf000$iris$fillSystemDetails(SystemReport.java:523)",
            "Exception in thread \"main\" ",
        ]
        .join("\n");
        let cause = crash_cause(&neoforge);
        assert_eq!(cause, "Exception in thread \"main\" java.lang.RuntimeException: java.lang.reflect.InvocationTargetException | Caused by: java.lang.NoClassDefFoundError: net/caffeinemc/mods/sodium/api/vertex/serializer/VertexSerializer");
        assert!(crash_stack(&neoforge).contains("iris$fillSystemDetails"), "the stack comes along: {}", crash_stack(&neoforge));
        assert_eq!(frame_culprits(&neoforge), vec![FrameCulprit::Mixin("iris".into())], "and names the mod");

        let old_stream = neoforge.replace("[STDERR/]: [java.lang.ThreadGroup:uncaughtException:-1]: ", "[minecraft/LoggedPrintStream]: [STDERR]: ").replace("[STDERR/]: [java.lang.Throwable:printStackTrace:-1]: ", "[minecraft/LoggedPrintStream]: [STDERR]: ");
        assert_eq!(crash_cause(&old_stream), cause, "the other way NeoForge writes the same");

        let bare = "Exception in thread \"main\"";
        for (log, why) in [
            (neoforge.replace("main/INFO] [STDERR/]", "Thread-5/INFO] [STDERR/]"), "another thread failed, not this one"),
            (format!("[main/INFO] [STDERR/]: java.lang.RuntimeException: old\n{}\n{bare} ", "[main/INFO]: loading\n".repeat(30)), "too far above to be the same failure"),
            (format!("[main/INFO] [STDERR/]: \tat a.b.C.d(C.java:1)\n{bare} "), "the log was cut, the exception is gone"),
        ] {
            assert_eq!(crash_cause(&log), bare, "{why}");
        }
    }

    #[test]
    fn the_failed_mixin_is_told_when_the_exception_does_not_name_it() {
        let quiet = "org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered";
        let warned = "[12:00:00] [main/WARN] [mixin/]: Mixin apply failed other.mixins.json:SkippedMixin from mod other -> a.b.C: InvalidInjectionException\n";
        let failed = "[12:00:01] [main/ERROR] [mixin/]: Mixin apply failed moreculling.mixins.json:blocks.CandleBlockMixin from mod moreculling -> a.b.C: NullPointerException";
        let told = mixin_told(&format!("{warned}{failed}\n{quiet}"), quiet).expect("named");
        assert!(told.starts_with("Mixin apply failed moreculling.mixins.json:blocks.CandleBlockMixin"), "an error goes before a warning: {told}");
        assert!(mixin_told(warned, quiet).is_some_and(|t| t.contains("other.mixins.json")), "a warning is better than nothing");
        assert_eq!(mixin_told(failed, "InvalidInjectionException on moreculling.mixins.json:blocks.CandleBlockMixin"), None, "the cause names it already");
        assert_eq!(mixin_told("[main/INFO]: Loading 12 mods", quiet), None);
    }

    #[test]
    fn the_first_mod_frame_of_the_root_cause_is_the_culprit() {
        let class = |c: &str| FrameCulprit::Class(c.to_string());
        let cases: Vec<(&str, &str, Vec<FrameCulprit>)> = vec![
            (
                "отчёт о вылете: корень цепочки решает раньше обёртки, кадры после отчёта не считаются",
                "---- Minecraft Crash Report ----\nDescription: Ticking entity\n\njava.lang.RuntimeException: Ticking entity\n\tat net.minecraft.server.MinecraftServer.tick(MinecraftServer.java:900)\n\tat com.example.wrapper.Wrap.run(Wrap.java:10)\nCaused by: java.lang.NullPointerException: Cannot read field \"level\"\n\tat java.util.Objects.requireNonNull(Objects.java:233)\n\tat TRANSFORMER/alexsmobs@1.22.9/com.github.alexthe666.alexsmobs.entity.EntityCrow.tick(EntityCrow.java:301)\n\tat TRANSFORMER/minecraft@1.20.1/net.minecraft.world.entity.Entity.tick(Entity.java:100)\n\nA detailed walkthrough of the error, its code path and all known details is as follows:\n\tat com.other.Late.run(Late.java:1)",
                vec![class("com/github/alexthe666/alexsmobs/entity/EntityCrow"), class("com/example/wrapper/Wrap")],
            ),
            (
                "лог Fabric: миксин мода в методе игры называет мод",
                "[12:00:01] [Render thread/ERROR]: Unhandled exception\njava.lang.IllegalStateException: boom\n\tat net.minecraft.class_310.method_1523(class_310.java:5)\n\tat knot//net.minecraft.class_310.handler$zza000$sodium$render(class_310.java:9)\n[12:00:02] [Render thread/INFO]: Stopping!",
                vec![FrameCulprit::Mixin("sodium".into())],
            ),
            (
                "только игра и JDK — винить некого",
                "Exception in thread \"main\" java.lang.OutOfMemoryError: Java heap space\n\tat java.util.Arrays.copyOf(Arrays.java:3512)\n\tat net.minecraft.client.main.Main.main(Main.java:1)",
                vec![],
            ),
            (
                "наш мод наверху стека — его разбирает карантин, а не мод, который его вызвал",
                "Exception in thread \"Render thread\" java.lang.NullPointerException\n\tat net.millida.mod.Hud.render(Hud.java:3)\n\tat com.terraformersmc.modmenu.ModMenu.draw(ModMenu.java:2)",
                vec![],
            ),
            (
                "библиотека Kotlin — посредник, виноват мод под ней",
                "Exception in thread \"Server thread\" java.lang.IllegalArgumentException: bad\n\tat kotlin.jvm.internal.Intrinsics.checkNotNull(Intrinsics.java:1)\n\tat dev.mod.thing.Machine.tick(Machine.kt:42)",
                vec![class("dev/mod/thing/Machine")],
            ),
            (
                "пойманная мод-ом ошибка под WARN — не вылет",
                "[main/WARN]: Failed to fetch\njava.io.IOException: offline\n\tat com.example.net.Fetch.run(Fetch.java:1)",
                vec![],
            ),
        ];
        for (why, log, want) in cases {
            assert_eq!(frame_culprits(log), want, "{why}");
        }
    }
}
