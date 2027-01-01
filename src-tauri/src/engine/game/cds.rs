// A class-data archive of the game's own JVM (AppCDS), one per build, version, loader and Java. The JVM
// writes it when the game exits and reads it on the next start, so the classes of the loader and its
// libraries are not parsed and verified again on every Play. Java 19+ only (`AutoCreateSharedArchive`).
// An archive the JVM cannot use is ignored by it (`-Xshare:auto`); a launch that fails because of one
// switches the build's flag off for good (`cdsBroken` in the build settings).
use serde_json::Value;
use std::path::{Path, PathBuf};

pub(crate) const AUTO_FLAG: &str = "-XX:+AutoCreateSharedArchive";
const FILE_FLAG: &str = "-XX:SharedArchiveFile=";
const MIN_JAVA: u32 = 19;
/// Archives of builds that were not played this long are deleted: one is tens of megabytes.
const KEEP_SECS: u64 = 30 * 24 * 3600;

/// The build's JVM arguments of its own that already decide the same thing.
fn player_decides(own_args: &str) -> bool {
    own_args.split_whitespace().any(|a| {
        a.contains("SharedArchive") || a.starts_with("-Xshare") || a.contains("ArchiveClassesAtExit") || a.contains("DumpLoadedClassList")
    })
}

/// Windows: with the archive the JVM went silent for minutes and the window did not come. On the same
/// 524 PCs 39% of launches were closed like that against 0.1% without it (18-25.12.2026).
const HANGS_HERE: bool = cfg!(windows);

/// The switch in the build's settings (`cds`, off unless set to true), the mark a failed launch leaves
/// (`cdsBroken`), the Java of the launch (19+), the player's own arguments.
pub(crate) fn wanted(settings: &Value, java_major: Option<u32>, own_args: &str) -> bool {
    !HANGS_HERE
        && settings["cds"].as_bool() == Some(true)
        && settings["cdsBroken"].as_bool() != Some(true)
        && java_major.is_some_and(|m| m >= MIN_JAVA)
        && !player_decides(own_args)
}

/// The file of one build on one Java with one loader: the JVM checks the archive against the
/// classpath and recreates it when the two stop matching, but not against another game version.
pub(crate) fn archive_path(dir: &Path, profile: &str, game_version: &str, loader: &str, java_major: u32) -> PathBuf {
    let key = crate::engine::sha256_hex(format!("{profile}|{game_version}|{loader}|{java_major}").as_bytes());
    dir.join(format!("{}-j{java_major}.jsa", &key[..16]))
}

/// A Java agent in the launch (authlib-injector for Millida skins) makes the JVM refuse to write the
/// archive unless the diagnostic `AllowArchivingWithJavaAgent` is on: the game dies before its window.
pub(crate) fn blocked_by_agent(args: &[String]) -> bool {
    args.iter().any(|a| a.starts_with("-javaagent") || a.starts_with("-agentlib") || a.starts_with("-agentpath"))
}

pub(crate) fn flags(archive: &Path) -> Vec<String> {
    vec![AUTO_FLAG.to_string(), format!("{FILE_FLAG}{}", archive.to_string_lossy())]
}

/// Puts the two flags right after `-Xmx`, left of everything else the launcher adds.
pub(crate) fn add_to(args: &mut Vec<String>, archive: &Path) {
    let at = usize::from(args.first().is_some_and(|a| a.starts_with("-Xmx")));
    for (n, f) in flags(archive).into_iter().enumerate() {
        args.insert(at + n, f);
    }
}

/// Puts a JVM flag before the class path and the main class, after the heap size.
pub(crate) fn first_flag(args: &mut Vec<String>, flag: &str) {
    let at = usize::from(args.first().is_some_and(|a| a.starts_with("-Xmx")));
    args.insert(at, flag.to_string());
}

/// The archive folder, with the archives nobody has written to or read for a month taken out.
pub(crate) fn folder() -> Option<PathBuf> {
    let dir = crate::engine::data_dir().join("cds");
    std::fs::create_dir_all(&dir).ok()?;
    if let Ok(rd) = std::fs::read_dir(&dir) {
        let now = std::time::SystemTime::now();
        for e in rd.flatten() {
            let old = e
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| now.duration_since(t).ok())
                .is_some_and(|age| age.as_secs() > KEEP_SECS);
            if old {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    Some(dir)
}

/// The launch died because of the archive: the JVM's own words, not the `[warning][cds]` lines it
/// prints about single classes while it works normally.
pub(crate) fn failure_in(log: &str) -> bool {
    let low = log.to_ascii_lowercase();
    low.contains("error occurred during cds dumping")
        || ((low.contains("shared archive") || low.contains("-xshare") || low.contains("cds archive"))
            && (low.contains("error has occurred") || low.contains("unable to use") || low.contains("error occurred during initialization")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_archive_is_for_java_19_and_up_only_when_switched_on_and_not_broken() {
        assert!(!wanted(&json!({}), Some(21), ""), "off by default: launches with it were slower");
        let on = json!({"cds": true});
        assert_eq!(wanted(&on, Some(21), ""), !cfg!(windows), "on Windows the switch left on earlier must not hang the game");
        assert!(!wanted(&on, Some(17), ""), "no AutoCreateSharedArchive before Java 19");
        assert!(!wanted(&on, None, ""), "an unknown Java is not trusted with it");
        assert!(!wanted(&json!({"cds": false}), Some(21), ""));
        assert!(!wanted(&json!({"cds": true, "cdsBroken": true}), Some(21), ""));
        assert!(!wanted(&on, Some(21), "-Xshare:off"), "the player's own choice stands");
        assert!(!wanted(&on, Some(21), "-XX:SharedArchiveFile=C:/x.jsa"));
    }

    #[test]
    fn the_archive_has_a_name_of_its_own_per_build_version_loader_and_java() {
        let d = Path::new("cds");
        let a = archive_path(d, "Моя сборка", "1.21.1", "fabric", 21);
        assert_eq!(a, archive_path(d, "Моя сборка", "1.21.1", "fabric", 21));
        assert!(a.to_string_lossy().is_ascii(), "a name the JVM can open on any code page");
        for other in [
            archive_path(d, "Другая", "1.21.1", "fabric", 21),
            archive_path(d, "Моя сборка", "1.21.4", "fabric", 21),
            archive_path(d, "Моя сборка", "1.21.1", "neoforge", 21),
            archive_path(d, "Моя сборка", "1.21.1", "fabric", 25),
        ] {
            assert_ne!(a, other);
        }
    }

    #[test]
    fn the_flags_stand_right_after_the_heap() {
        let mut args = vec!["-Xmx4096M".to_string(), "-Dx=1".to_string(), "Main".to_string()];
        add_to(&mut args, Path::new("a.jsa"));
        assert_eq!(args[0], "-Xmx4096M");
        assert_eq!(args[1], AUTO_FLAG);
        assert_eq!(args[2], "-XX:SharedArchiveFile=a.jsa");
        assert_eq!(args[3], "-Dx=1");
    }

    #[test]
    fn only_the_jvm_refusing_the_archive_counts_as_its_failure() {
        assert!(failure_in("An error has occurred while processing the shared archive file.\nError occurred during initialization of VM"));
        assert!(failure_in("Unable to use shared archive. -Xshare:on"));
        assert!(!failure_in("[0.5s][warning][cds] Skipping net/x/Y: Unsupported location"));
        assert!(!failure_in("java.lang.OutOfMemoryError: Java heap space"));
        assert!(
            failure_in("Error occurred during CDS dumping\nMust enable AllowArchivingWithJavaAgent in order to run Java agent during CDS dumping"),
            "a refused dump kills the launch before the window, the next one must go without the archive"
        );
    }

    #[test]
    fn a_java_agent_in_the_launch_keeps_the_archive_off() {
        let with = |a: &str| vec!["-Xmx4096M".to_string(), a.to_string(), "Main".to_string()];
        assert!(blocked_by_agent(&with("-javaagent:C:/m/authlib-injector.jar=https://x")), "skins agent: the JVM refuses the dump");
        assert!(blocked_by_agent(&with("-agentlib:jdwp=transport=dt_socket")));
        assert!(blocked_by_agent(&with("-agentpath:/x/lib.so")));
        assert!(!blocked_by_agent(&with("-Dx=1")), "a launch without agents keeps the archive");
    }
}
