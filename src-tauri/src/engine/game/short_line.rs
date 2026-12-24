// A short command line for the AMD driver.
//
// The OpenGL driver of AMD's 22.20 branch (31.0.12xxx, what Windows Update still installs for Vega
// graphics) copies the command line of the process into a buffer of fixed size, and a classpath of a
// hundred jars runs over the pointer that lies behind it: the game dies while it opens its window,
// `atio6axx.dll+0x192b60` and its neighbours. In 17 reports of 17 the address the driver followed was a
// piece of our command line («ppData\R», «\minecra», «h.knot.K»). December 2026: 4,167 such crashes in
// thirty days, 895 players; one in five of them never got into a game. Sodium replaces the command line
// of the process and so hides the fault on Fabric; Forge and 26.3 open a window before Sodium does.
//
// Java 9+ reads its arguments from a file, and then the driver finds nothing long to copy.
use super::pack_launch::{ansi_codepage, codepage_encoding, ARGFILE_NAME};
use std::path::{Path, PathBuf};

const ARGFILE_JAVA: u32 = 9;

fn is_amd(card: &str) -> bool {
    let low = card.to_lowercase();
    ["radeon", "amd ", "ati "].iter().any(|n| low.contains(n))
}

/// Any AMD card counts: which of two cards the game will draw on is not known before it starts.
pub(crate) fn wanted(cards: &[String], java_major: Option<u32>) -> bool {
    java_major.is_some_and(|m| m >= ARGFILE_JAVA) && cards.iter().any(|c| is_amd(c))
}

/// The arguments exactly as the command line would carry them. Java reads the file byte by byte in the
/// code page of the system, so the escaping is done on the encoded bytes: in the Japanese and Chinese
/// pages a backslash is also the second half of a letter. `None` when a character is not in the page.
fn exact(args: &[String], codepage: Option<u32>) -> Option<Vec<u8>> {
    let enc = match codepage {
        Some(cp) => codepage_encoding(cp).or_else(|| args.iter().all(|a| a.is_ascii()).then_some(encoding_rs::UTF_8))?,
        None => encoding_rs::UTF_8,
    };
    let mut out = Vec::new();
    for arg in args {
        let (bytes, _, unmappable) = enc.encode(arg);
        if unmappable {
            return None;
        }
        out.push(b'"');
        for &b in bytes.iter() {
            match b {
                b'\\' | b'"' => out.extend([b'\\', b]),
                b'\n' => out.extend(b"\\n"),
                b'\r' => out.extend(b"\\r"),
                _ => out.push(b),
            }
        }
        out.extend(b"\"\n");
    }
    Some(out)
}

/// The file for `java @file`. `None` starts the game with the ordinary command line: a card that would
/// have worked must not lose a launch to a full disk.
pub(crate) fn argfile(game_dir: &Path, args: &[String]) -> Option<PathBuf> {
    let body = exact(args, ansi_codepage())?;
    let path = game_dir.join(ARGFILE_NAME);
    // It holds the token of the launch: made anew for the owner only, and removed after the start (ArgfileGuard).
    let _ = std::fs::remove_file(&path);
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let written = opts.open(&path).and_then(|mut f| std::io::Write::write_all(&mut f, &body));
    if let Err(e) = written {
        eprintln!("[launch] short command line: {}", e);
        let _ = std::fs::remove_file(&path);
        return None;
    }
    Some(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cards(names: &[&str]) -> Vec<String> {
        names.iter().map(|n| n.to_string()).collect()
    }

    #[test]
    fn only_a_machine_with_an_amd_card_and_a_java_that_reads_the_file_gets_it() {
        for (names, java, want) in [
            (&["AMD Radeon(TM) Vega 8 Graphics"][..], Some(21), true),
            (&["NVIDIA GeForce GTX 1650", "AMD Radeon(TM) Graphics"][..], Some(17), true),
            (&["ATI Mobility Radeon HD 5470"][..], Some(17), true),
            (&["AMD Radeon(TM) Vega 8 Graphics"][..], Some(8), false),
            (&["AMD Radeon(TM) Vega 8 Graphics"][..], None, false),
            (&["NVIDIA GeForce RTX 4060", "Intel(R) UHD Graphics"][..], Some(21), false),
            (&[][..], Some(21), false),
        ] {
            assert_eq!(wanted(&cards(names), java), want, "{names:?} on Java {java:?}");
        }
    }

    /// What java's launcher does with the file (args.c): inside quotes a backslash takes the next byte as it is.
    fn read_back(body: &[u8]) -> Vec<Vec<u8>> {
        let (mut out, mut cur, mut quoted, mut i) = (vec![], vec![], false, 0);
        while i < body.len() {
            match (quoted, body[i]) {
                (true, b'\\') => {
                    i += 1;
                    cur.push(match body[i] { b'n' => b'\n', b'r' => b'\r', b => b });
                }
                (true, b'"') => { quoted = false; out.push(std::mem::take(&mut cur)); }
                (true, b) => cur.push(b),
                (false, b) => quoted = b == b'"',
            }
            i += 1;
        }
        out
    }

    #[test]
    fn java_reads_the_same_arguments_the_command_line_had() {
        let args: Vec<String> = [
            "-Xmx4G", "-Dlog4j.configurationFile=C:\\Users\\Вадим\\assets\\client-1.12.xml", "-cp",
            "C:\\Users\\Вадим\\a b\\x.jar;C:\\Users\\Вадим\\y.jar", "--username", "#nick \"q\"", "--quickPlaySingleplayer", "a\nb", "",
        ].iter().map(|s| s.to_string()).collect();
        let cp1251: Vec<Vec<u8>> = args.iter().map(|a| encoding_rs::WINDOWS_1251.encode(a).0.into_owned()).collect();
        assert_eq!(read_back(&exact(&args, Some(1251)).unwrap()), cp1251, "backslashes stay: log4j takes C:/ for the scheme of a URL");
        let japanese = vec!["C:\\Users\\表\\x.jar".to_string()];
        assert_eq!(read_back(&exact(&japanese, Some(932)).unwrap())[0], encoding_rs::SHIFT_JIS.encode(&japanese[0]).0.into_owned(), "表 ends in a byte that is a backslash");
        assert_eq!(exact(&japanese, Some(1251)), None, "a letter outside the page: the ordinary command line, as before");
        assert_eq!(exact(&japanese, Some(12345)), None, "a page nobody knows");
        assert!(exact(&["-Xmx4G".to_string()], Some(12345)).is_some());
    }
}
