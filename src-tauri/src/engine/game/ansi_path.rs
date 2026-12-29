// Windows: turns paths with characters outside the system code page into short 8.3 names, so java does not fail on Cyrillic in the user name.
// It only reads file names through a system call and changes nothing.
//! java.exe on Windows reads its own location and its arguments through ANSI
//! APIs. A character outside the system code page (a Greek or CJK user name on
//! a cp1251 system) turns into `?`, and the JVM dies with «could not find
//! java.dll» before main, or cannot open a single jar. The 8.3 short name of
//! the same folder is plain ASCII and is accepted everywhere.

use super::pack_launch::{ansi_codepage, codepage_encoding};
use std::path::{Path, PathBuf};

const UTF8_PAGE: u32 = 65001;
const ASCII_ONLY: u32 = 20127;

fn jvm_page(codepage: Option<u32>, java_major: Option<u32>) -> Option<u32> {
    match codepage {
        Some(UTF8_PAGE) if java_major.is_some_and(|m| m <= 8) => Some(ASCII_ONLY),
        other => other,
    }
}

fn fits_code_page(s: &str, codepage: Option<u32>) -> bool {
    if codepage == Some(ASCII_ONLY) {
        return s.is_ascii();
    }
    let Some(enc) = codepage.and_then(codepage_encoding) else { return true };
    enc == encoding_rs::UTF_8 || !enc.encode(s).2
}

#[cfg(windows)]
fn short_path(p: &Path) -> Option<PathBuf> {
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetShortPathNameW;
    let wide: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut buf = vec![0u16; 512];
    loop {
        // SAFETY: `wide` is NUL-terminated and outlives the call; the buffer
        // length is passed together with the slice.
        // Windows system call: the short (8.3) name of a path, so java can read Cyrillic in the path.
        let n = unsafe { GetShortPathNameW(PCWSTR(wide.as_ptr()), Some(&mut buf)) } as usize;
        if n == 0 {
            return None;
        }
        if n < buf.len() {
            buf.truncate(n);
            return Some(PathBuf::from(OsString::from_wide(&buf)));
        }
        buf.resize(n, 0);
    }
}

#[cfg(not(windows))]
fn short_path(_p: &Path) -> Option<PathBuf> {
    None
}

fn safe_path_in(p: &Path, codepage: Option<u32>) -> PathBuf {
    if fits_code_page(&p.to_string_lossy(), codepage) {
        return p.to_path_buf();
    }
    // Readable tail names stay long: Task Manager and Discord show the game as
    // MillidaMinecraft.exe, and MILLID~1.EXE would lose the label.
    if let (Some(parent), Some(name)) = (p.parent(), p.file_name()) {
        if fits_code_page(&name.to_string_lossy(), codepage) {
            let safe_parent = safe_path_in(parent, codepage);
            if fits_code_page(&safe_parent.to_string_lossy(), codepage) {
                return safe_parent.join(name);
            }
        }
    }
    short_path(p)
        .filter(|s| fits_code_page(&s.to_string_lossy(), codepage))
        .unwrap_or_else(|| p.to_path_buf())
}

/// The same file under a name java.exe can read back; unchanged when the path
/// already fits the code page or the volume keeps no short names.
pub(crate) fn ansi_safe_path(p: &Path) -> PathBuf {
    safe_path_in(p, ansi_codepage())
}

pub(crate) fn argfile_arg(file: &Path) -> String {
    argfile_arg_in(file, ansi_codepage())
}

fn argfile_arg_in(file: &Path, codepage: Option<u32>) -> String {
    let safe = safe_path_in(file, codepage);
    let named = if fits_code_page(&safe.to_string_lossy(), codepage) { safe.as_os_str() } else { file.file_name().unwrap_or(safe.as_os_str()) };
    format!("@{}", named.to_string_lossy())
}

/// Whether the long form of the path survives the ANSI round trip. The JVM
/// canonicalizes some paths, which expands an 8.3 name back to the long one,
/// so for those a short name is no way out.
pub(crate) fn ansi_readable_as_is(p: &Path) -> bool {
    fits_code_page(&p.to_string_lossy(), ansi_codepage())
}

pub(crate) fn jvm_reads_long_name(p: &Path, java_major: Option<u32>) -> bool {
    fits_code_page(&p.to_string_lossy(), jvm_page(ansi_codepage(), java_major))
}

pub(crate) fn jvm_opens(p: &Path, java_major: Option<u32>) -> bool {
    let page = jvm_page(ansi_codepage(), java_major);
    fits_code_page(&safe_path_in(p, page).to_string_lossy(), page)
}

pub(crate) const GAME_ROOT_UNREADABLE: &str =
    "Java не прочитает папку игры: в пути к ней есть буквы, которых нет в кодировке Windows. Открой «Настройки» → «Файлы» → «Папка игры» → «Сменить» и выбери папку с латинскими буквами в пути";

pub(crate) const GAME_ROOT_WITH_BANG: &str =
    "Java не запускает игру из папки, в пути к которой есть «!». Открой «Настройки» → «Файлы» → «Папка игры» → «Сменить» и выбери папку без «!» в пути";

pub(crate) fn survives_jar_url(p: &Path) -> bool {
    !p.components().any(|c| matches!(c, std::path::Component::Normal(name) if name.to_string_lossy().ends_with('!')))
}

fn substitutions(roots: &[PathBuf], codepage: Option<u32>) -> Vec<(String, String)> {
    let mut roots: Vec<&PathBuf> = roots.iter().collect();
    // A build folder lies inside the game root: the longer prefix has to go
    // first, or its own unreadable tail would be left behind.
    roots.sort_by_key(|r| std::cmp::Reverse(r.as_os_str().len()));
    let mut out = vec![];
    for root in roots {
        let safe = safe_path_in(root, codepage);
        if safe == *root {
            continue;
        }
        let long = root.to_string_lossy().to_string();
        let short = safe.to_string_lossy().to_string();
        out.push((long.replace('\\', "/"), short.replace('\\', "/")));
        out.push((long, short));
    }
    out
}

fn rewrite_args(args: &mut [String], subs: &[(String, String)]) {
    for a in args.iter_mut() {
        for (long, short) in subs {
            if a.contains(long.as_str()) {
                *a = a.replace(long.as_str(), short);
            }
        }
    }
}

/// Rewrites every argument that points under one of `roots` to the short form
/// of that root, so classpath, natives and the game folder stay readable.
pub(crate) fn ansi_safe_args(args: &mut [String], roots: &[PathBuf], java_major: Option<u32>) {
    rewrite_args(args, &substitutions(roots, jvm_page(ansi_codepage(), java_major)));
}

pub(crate) fn repoint_args(args: &mut [String], from: &Path, to: &Path) {
    let (from, to) = (from.to_string_lossy().to_string(), to.to_string_lossy().to_string());
    let slashed = (from.replace('\\', "/"), to.replace('\\', "/"));
    rewrite_args(args, &[(from, to), slashed]);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_page_verdicts() {
        let cases: [(&str, Option<u32>, bool, &str); 6] = [
            ("C:/Users/Ivan", Some(1251), true, "ASCII fits every code page"),
            ("C:/Users/Рустам", Some(1251), true, "Cyrillic is native to cp1251, the argfile already handles it"),
            ("C:/Users/Ωmega", Some(1251), false, "Greek is not in cp1251: java.exe sees `?mega`"),
            ("C:/Users/李", Some(1252), false, "CJK is not in cp1252"),
            ("C:/Users/李", Some(65001), true, "a UTF-8 system reads everything"),
            ("C:/Users/李", None, true, "no code page outside Windows, nothing to fix"),
        ];
        for (s, cp, want, why) in cases {
            assert_eq!(fits_code_page(s, cp), want, "{s} on {cp:?}: {why}");
        }
    }

    #[test]
    fn java_8_on_a_utf8_windows_reads_only_ascii_paths() {
        let cyrillic = "C:/Users/Рустам/AppData/Roaming/net.millida.launcher/minecraft/libraries/launchwrapper-1.5.jar";
        let cases = [
            (cyrillic, Some(65001), Some(8), false, "Java 8 decodes the UTF-8 bytes as cp1251: «Could not find or load main class net.minecraft.launchwrapper.Launch»"),
            (cyrillic, Some(65001), Some(17), true, "Java 17 decodes them as UTF-8"),
            (cyrillic, Some(65001), None, true, "an unknown Java is left as before"),
            (cyrillic, Some(1251), Some(8), true, "under cp1251 Java 8 opens the same jar"),
            ("C:/Users/Ωmega/a.jar", Some(1251), Some(8), false, "Greek is outside cp1251 for every Java"),
            ("C:/Users/Petr/a.jar", Some(65001), Some(8), true, "ASCII is the same in every page"),
            (cyrillic, None, Some(8), true, "no code page outside Windows"),
        ];
        for (path, page, java, want, why) in cases {
            assert_eq!(fits_code_page(path, jvm_page(page, java)), want, "{path} on {page:?}, Java {java:?}: {why}");
        }
    }

    #[test]
    fn java_opens_the_argument_file_of_a_folder_it_cannot_read() {
        let cases = [
            ("C:/mc/profiles/Моясборка/millida-args.txt", Some(1252), "@millida-args.txt", "java.exe saw `?????????/millida-args.txt`"),
            ("C:/mc/profiles/Моясборка/millida-args.txt", Some(1251), "@C:/mc/profiles/Моясборка/millida-args.txt", "Cyrillic is native to cp1251"),
            ("C:/mc/profiles/pack/millida-args.txt", Some(1252), "@C:/mc/profiles/pack/millida-args.txt", "ASCII is read everywhere"),
            ("/mc/profiles/Моясборка/millida-args.txt", None, "@/mc/profiles/Моясборка/millida-args.txt", "no code page outside Windows"),
        ];
        for (path, page, want, why) in cases {
            assert_eq!(argfile_arg_in(Path::new(path), page), want, "{path} on {page:?}: {why}");
        }
    }

    #[test]
    fn every_argument_that_names_the_natives_follows_them_to_the_new_folder() {
        let mut args = vec![
            "-Djava.library.path=C:\\U\\Ω\\versions\\1.21.4\\natives".to_string(),
            "-Dorg.lwjgl.librarypath=C:/U/Ω/versions/1.21.4/natives/lwjgl".to_string(),
            "C:\\U\\Ω\\versions\\1.21.4\\1.21.4.jar".to_string(),
        ];
        repoint_args(&mut args, Path::new("C:\\U\\Ω\\versions\\1.21.4\\natives"), Path::new("C:\\ProgramData\\m\\natives-1"));
        assert_eq!(args[0], "-Djava.library.path=C:\\ProgramData\\m\\natives-1");
        assert_eq!(args[1], "-Dorg.lwjgl.librarypath=C:/ProgramData/m/natives-1/lwjgl", "a folder inside the natives moves with them");
        assert_eq!(args[2], "C:\\U\\Ω\\versions\\1.21.4\\1.21.4.jar", "the client jar stays where it is");
    }

    #[test]
    fn a_folder_ending_in_a_bang_breaks_the_jar_urls_java_builds() {
        let cases: [(&str, bool, &str); 5] = [
            ("C:/Users/Привет!!!/AppData/Roaming/net.millida.launcher/minecraft", false, "the Windows user name from the report: «!!!/» reads as the end of a jar"),
            ("C:/Users/Ivan/Games!/minecraft", false, "a folder of the player's own choice ending in «!»"),
            ("D:/Games/Wow!Craft/minecraft", true, "a «!» inside a name is never followed by «/», Java finds the right jar"),
            ("C:/Users/Ivan/AppData/Roaming/net.millida.launcher/minecraft", true, "an ordinary game folder"),
            ("/home/ivan/.local/share/net.millida.launcher/minecraft", true, "Linux paths are checked the same way"),
        ];
        for (p, want, why) in cases {
            assert_eq!(survives_jar_url(Path::new(p)), want, "{p}: {why}");
        }
    }

    #[test]
    fn longer_root_is_replaced_first_and_both_slash_styles_are_covered() {
        let subs = vec![
            ("C:/U/Ω/mc/profiles/李".to_string(), "C:/U/OM~1/mc/profiles/F3B6~1".to_string()),
            ("C:\\U\\Ω\\mc\\profiles\\李".to_string(), "C:\\U\\OM~1\\mc\\profiles\\F3B6~1".to_string()),
            ("C:/U/Ω/mc".to_string(), "C:/U/OM~1/mc".to_string()),
            ("C:\\U\\Ω\\mc".to_string(), "C:\\U\\OM~1\\mc".to_string()),
        ];
        let mut args = vec![
            "--gameDir".to_string(),
            "C:\\U\\Ω\\mc\\profiles\\李".to_string(),
            "-cp".to_string(),
            "C:/U/Ω/mc/libraries/a.jar;C:\\U\\Ω\\mc\\libraries\\b.jar".to_string(),
            "--username".to_string(),
            "Ω_player".to_string(),
        ];
        rewrite_args(&mut args, &subs);
        assert_eq!(args[1], "C:\\U\\OM~1\\mc\\profiles\\F3B6~1", "the build folder must lose its own unreadable tail too");
        assert_eq!(args[3], "C:/U/OM~1/mc/libraries/a.jar;C:\\U\\OM~1\\mc\\libraries\\b.jar", "every classpath entry, whatever the slash");
        assert_eq!(args[5], "Ω_player", "only paths under a root change, never the nick");
    }

    #[cfg(windows)]
    #[test]
    fn real_folder_outside_the_code_page_gets_an_ascii_name() {
        let dir = std::env::temp_dir().join("millida-ansi-test").join("Ωmega").join("bin");
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("MillidaMinecraft.exe");
        std::fs::write(&exe, b"x").unwrap();
        let safe = safe_path_in(&exe, Some(1251));
        if safe == exe {
            eprintln!("short names are disabled on this volume, nothing to check");
            return;
        }
        assert!(fits_code_page(&safe.to_string_lossy(), Some(1251)), "java.exe would still see `?`: {}", safe.display());
        assert!(safe.is_file(), "the short name must lead to the same file");
        assert!(safe.ends_with("bin/MillidaMinecraft.exe"), "readable tail names stay long for Discord: {}", safe.display());
        let _ = std::fs::remove_dir_all(std::env::temp_dir().join("millida-ansi-test"));
    }
}
