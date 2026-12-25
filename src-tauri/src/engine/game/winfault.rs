// What Windows wrote about a game that died outside Java.
//
// A library that ends the process itself (abort(), a broken heap, a fault in an overlay) goes past the
// JVM: no hs_err, no crash report, and the last lines of the log are about something else. Half of the
// native deaths of 1.21 are like that, and the launcher named a random log line as their cause. Windows
// keeps the one fact that matters in the Application log: event 1000 with the module and the offset.
use crate::engine::quiet;

/// The name the text goes under in the crash evidence and in the saved log.
pub(crate) const EVIDENCE: &str = "windows-error";
const HEADER: &str = "# Windows closed the game, the fault is in:";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Fault {
    pub module: String,
    pub version: String,
    pub code: String,
    pub offset: u64,
}

/// The process ended by an NTSTATUS error of a library (0xC…, a breakpoint 0x80000003), not by a code
/// of the game's own and not by Windows closing a hung window.
pub(crate) fn native_exit(exit: &str) -> bool {
    (exit.starts_with("0xC0") || exit == "0x80000003") && exit.len() == 10
}

fn data_of(event: &str) -> Vec<&str> {
    let body = event.split_once("<EventData>").and_then(|(_, b)| b.split_once("</EventData>")).map_or("", |(b, _)| b);
    body.split("<Data")
        .skip(1)
        .map(|d| d.split_once('>').and_then(|(_, v)| v.split_once("</Data>")).map_or("", |(v, _)| v.trim()))
        .collect()
}

fn hex(s: &str) -> Option<u64> {
    u64::from_str_radix(s.trim_start_matches("0x").trim_start_matches("0X"), 16).ok()
}

/// The event of our process among the last ones. The fields stand in one order on every Windows;
/// their names came only with Windows 11: app, its version and time, module, its version and time,
/// code, offset, process.
pub(crate) fn fault_in(xml: &str, pid: u32) -> Option<Fault> {
    xml.split("<Event ").skip(1).find_map(|event| {
        let d = data_of(event);
        let (module, version, code, offset, process) = (d.get(3)?, d.get(4)?, d.get(6)?, d.get(7)?, d.get(8)?);
        if hex(process)? != u64::from(pid) || module.is_empty() || module.contains(['/', '\\']) {
            return None;
        }
        let version = if version.chars().any(|c| c.is_ascii_digit() && c != '0') { version } else { "" };
        Some(Fault { module: module.to_string(), version: version.to_string(), code: format!("0x{}", code.trim_start_matches("0x")), offset: hex(offset)? })
    })
}

/// The fault as evidence of the crash, in the shape of a frame of the JVM's own report.
pub(crate) fn text_of(f: &Fault) -> String {
    format!("{HEADER}\n# C  [{}+0x{:x}] {}\n# {}\n", f.module, f.offset, f.version, f.code)
}

/// «C  [OpenAL.dll+0xa2b05] 1.23.1.0» back from the evidence.
pub(crate) fn frame_in(text: &str) -> Option<&str> {
    let frame = text.get(text.find(HEADER)? + HEADER.len()..)?.lines().nth(1)?;
    Some(frame.trim_start_matches('#').trim()).filter(|l| !l.is_empty())
}

/// Programs that draw over the game or listen to it, by the library they put into it.
const OVERLAYS: [(&str, &str); 9] = [
    ("rtsshooks", "RivaTuner (MSI Afterburner)"),
    ("discordhook", "Discord"),
    ("gameoverlayrenderer", "Steam"),
    ("nahimic", "Nahimic"),
    ("audiodevprops", "Nahimic"),
    ("bdcam", "Bandicam"),
    ("graphics-hook", "OBS"),
    ("fraps", "Fraps"),
    ("owclient", "Overwolf"),
];

pub(crate) fn overlay(frame: &str) -> Option<&'static str> {
    let low = frame.to_lowercase();
    OVERLAYS.iter().find(|(lib, _)| low.contains(lib)).map(|(_, name)| *name)
}

/// Libraries of Windows and of the JVM: the fault ends in them whoever made it, so their name says
/// nothing to the player.
const NOBODY: [&str; 6] = ["ntdll.dll", "ucrtbase.dll", "kernelbase.dll", "kernel32.dll", "jvm.dll", "unknown"];

/// Why the game closed, for a death with no report from Java. The log of such a game holds no cause.
pub(crate) fn reason(frame: Option<&str>) -> String {
    let module = frame.and_then(|f| f.split_once('[')).and_then(|(_, f)| f.split_once('+')).map(|(m, _)| m);
    match (frame.and_then(overlay), module) {
        (Some(name), _) => format!("Игру закрыл оверлей {name}. Выключи его для Minecraft и запусти игру снова."),
        (None, Some(m)) if !NOBODY.contains(&m.to_lowercase().as_str()) => format!("Игра закрылась из-за ошибки в библиотеке {m}."),
        _ => "Игра закрылась из-за системной ошибки, в логе её причины нет.".to_string(),
    }
}

/// The verdicts a line of the log gives. Beside a death outside Java that line is a bystander.
pub(crate) fn from_the_log(kind: &str) -> bool {
    matches!(kind, "unknown" | "no_log" | "jvm_fatal" | "early_exit" | "mixin" | "mod_loading" | "java_headless" | "own_mod" | "skin_mod")
}

/// Windows writes the event while the process is still dying, sometimes a moment after.
pub(crate) fn of_process(pid: u32) -> Option<Fault> {
    const QUERY: &str = "/q:*[System[Provider[@Name='Application Error'] and EventID=1000 and TimeCreated[timediff(@SystemTime) <= 120000]]]";
    if !cfg!(windows) {
        return None;
    }
    let tool = std::path::Path::new(&std::env::var_os("SystemRoot")?).join("System32").join("wevtutil.exe");
    for pause in [0, 700, 1500] {
        std::thread::sleep(std::time::Duration::from_millis(pause));
        let out = quiet(std::process::Command::new(&tool).args(["qe", "Application", QUERY, "/rd:true", "/c:8", "/f:xml"])).output().ok()?;
        if let Some(f) = fault_in(&String::from_utf8_lossy(&out.stdout), pid) {
            return Some(f);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const WIN10: &str = "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='Application Error'/><EventID Qualifiers='0'>1000</EventID></System><EventData><Data>explorer.exe</Data><Data>10.0</Data><Data>1</Data><Data>shell32.dll</Data><Data>10.0</Data><Data>1</Data><Data>c0000005</Data><Data>0000000000000010</Data><Data>1f4</Data></EventData></Event>\
<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='Application Error'/><EventID Qualifiers='0'>1000</EventID></System><EventData><Data>javaw.exe</Data><Data>21.0.7.0</Data><Data>6806a51e</Data><Data>OpenAL.dll</Data><Data>1.23.1.0</Data><Data>65059e4b</Data><Data>c0000409</Data><Data>00000000000a2b05</Data><Data>2a3c</Data><Data>01dc</Data><Data>C:\\Users\\x\\javaw.exe</Data><Data>C:\\Users\\x\\OpenAL.dll</Data></EventData></Event>";

    #[test]
    fn the_event_of_our_process_is_found_on_windows_10_and_11() {
        let want = Fault { module: "OpenAL.dll".into(), version: "1.23.1.0".into(), code: "0xc0000409".into(), offset: 0xa2b05 };
        assert_eq!(fault_in(WIN10, 0x2a3c), Some(want.clone()));
        let names = ["AppName", "AppVersion", "AppTimeStamp", "ModuleName", "ModuleVersion", "ModuleTimeStamp", "ExceptionCode", "FaultingOffset", "ProcessId"];
        let vals = ["javaw.exe", "21.0.7.0", "6806a51e", "OpenAL.dll", "1.23.1.0", "65059e4b", "c0000409", "00000000000a2b05", "0x2a3c"];
        let named: String = names.iter().zip(vals).map(|(n, v)| format!("<Data Name='{n}'>{v}</Data>")).collect();
        assert_eq!(fault_in(&format!("<Event xmlns='x'><EventData>{named}</EventData></Event>"), 0x2a3c), Some(want));
        assert_eq!(fault_in(WIN10, 7), None, "somebody else's fault says nothing about the game");
        assert_eq!(fault_in("", 1), None);
    }

    #[test]
    fn the_frame_goes_through_the_evidence_and_names_who_closed_the_game() {
        let f = |module: &str| text_of(&Fault { module: module.into(), version: "1.0".into(), code: "0xc0000005".into(), offset: 16 });
        let log = format!("[Render thread/INFO]: Loaded 5 advancements\n{}", f("OpenAL.dll"));
        assert_eq!(frame_in(&log), Some("C  [OpenAL.dll+0x10] 1.0"));
        assert_eq!(frame_in("[Render thread/INFO]: Loaded 5 advancements"), None);
        for (module, want) in [
            ("OpenAL.dll", "Игра закрылась из-за ошибки в библиотеке OpenAL.dll."),
            ("RTSSHooks64.dll", "Игру закрыл оверлей RivaTuner (MSI Afterburner). Выключи его для Minecraft и запусти игру снова."),
            ("ntdll.dll", "Игра закрылась из-за системной ошибки, в логе её причины нет."),
        ] {
            assert_eq!(reason(frame_in(&f(module))), want);
        }
        assert_eq!(reason(None), "Игра закрылась из-за системной ошибки, в логе её причины нет.");
    }

    #[test]
    fn only_a_death_outside_java_is_asked_about() {
        for (exit, want) in [("0xC0000409", true), ("0xC0000005", true), ("0xC0000374", true), ("0x80000003", true), ("0xCFFFFFFF", false), ("0xFFFFFFFF", false), ("1", false), ("0", false), ("sig6", false), ("", false)] {
            assert_eq!(native_exit(exit), want, "{exit}");
        }
    }
}
