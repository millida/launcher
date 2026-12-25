// Staged releases: which launchers take a new version first. Network: one GET of next.json beside the update list
// (latest.json) on our own storage. Nothing about the computer is sent: its number stays here and only decides
// whether this launcher is in the share the file names.
//! A release goes to everyone the moment `latest.json` names it, and launchers up to 2.27 read nothing else. So a
//! staged release lives in its own file, `next.json`: the same description plus `"share": 10`. Growing the share is an
//! edit of one number, stopping is `0`, and once everyone may have the version it moves to `latest.json` as before.
//!
//! - no file, or one that cannot be read: nothing is staged, only `latest.json` counts;
//! - a file whose `share` is missing, not a whole number or outside 0-100 gives the version to nobody;
//! - `latest.json` already names this version or a newer one: the file is history and is not looked at;
//! - testers and a check by hand get the version at any share above zero, zero stops it for them too.
use super::selfupdate::is_newer;
use serde_json::Value;
use std::path::Path;
use std::time::Duration;

/// How long the check may wait for next.json once latest.json has answered: a slow or dead file must not hold the
/// ordinary update back.
pub(crate) const STAGED_GRACE: Duration = Duration::from_secs(1);

/// What the staged file means for this launcher.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Staged {
    /// Not staged any more, or never was: `latest.json` decides alone.
    Past,
    Offer,
    /// Staged for others; ours will come when the share grows.
    NotYet,
    /// Stopped halfway: nobody takes it, and what was downloaded but not installed goes away.
    Stopped,
}

/// The share of launchers a staged file names, in whole percent. Whoever wrote the file meant to limit something: a
/// slip of the pen must not let the version out to everybody.
pub(crate) fn share_of(doc: &Value) -> u8 {
    doc["share"].as_u64().filter(|s| *s <= 100).map_or(0, |s| s as u8)
}

/// `latest`: the version everybody gets now. `number`: this computer's place from 0 to 99 for this version.
pub(crate) fn judge(next: &str, latest: &str, share: u8, number: u8, by_hand: bool) -> Staged {
    if !is_newer(next, latest) {
        Staged::Past
    } else if share == 0 {
        Staged::Stopped
    } else if by_hand || number < share {
        Staged::Offer
    } else {
        Staged::NotYet
    }
}

/// This computer's place in the queue for a version, 0 to 99. The same at every check, so whoever is in the first 10 %
/// is still in when the share is 30. Every version shuffles anew: the same people must not be first each time.
pub(crate) fn place(seed: &str, version: &str) -> u8 {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(format!("millida-rollout|{}|{}", seed.trim(), version.trim().trim_start_matches('v')));
    (u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]) % 100) as u8
}

/// The number of this computer that survives a reinstall: the system's own one. Where there is none to read, a random
/// one kept in the launcher's data folder, which a reinstall leaves alone.
pub(crate) fn computer_seed() -> String {
    system_number().unwrap_or_else(|| kept_number(&super::data_dir().join("rollout-id")))
}

#[cfg(target_os = "windows")]
fn system_number() -> Option<String> {
    windows_registry::LOCAL_MACHINE.open(r"SOFTWARE\Microsoft\Cryptography").and_then(|k| k.get_string("MachineGuid")).ok().filter(|s| !s.trim().is_empty())
}

#[cfg(target_os = "linux")]
fn system_number() -> Option<String> {
    ["/etc/machine-id", "/var/lib/dbus/machine-id"].iter().filter_map(|p| std::fs::read_to_string(p).ok()).map(|s| s.trim().to_string()).find(|s| !s.is_empty())
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn system_number() -> Option<String> {
    None
}

fn kept_number(file: &Path) -> String {
    if let Some(kept) = std::fs::read_to_string(file).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        return kept;
    }
    let made = uuid_like();
    if let Err(e) = file.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::write(file, &made)) {
        eprintln!("[update] the rollout number was not kept: {e}");
    }
    made
}

fn uuid_like() -> String {
    use sha2::{Digest, Sha256};
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let digest = Sha256::digest(format!("{nanos}|{}|{:p}", std::process::id(), &nanos));
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// `latest.json` -> the `next.json` beside it, query and all. Only our own storage stages releases.
pub(crate) fn staged_url(url: &str) -> Option<String> {
    let (path, query) = url.split_once('?').map_or((url, None), |(p, q)| (p, Some(q)));
    if !path.starts_with("https://launcher-storage.millida.net/v2/") {
        return None;
    }
    let head = path.strip_suffix("/latest.json")?;
    Some(match query {
        Some(q) => format!("{head}/next.json?{q}"),
        None => format!("{head}/next.json"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_share_that_cannot_be_read_lets_nobody_in() {
        let cases = [
            (json!({ "share": 0 }), 0, "stopped"),
            (json!({ "share": 10 }), 10, "a tenth"),
            (json!({ "share": 100 }), 100, "everyone who has this code"),
            (json!({}), 0, "forgotten"),
            (json!({ "share": "10" }), 0, "a string"),
            (json!({ "share": 10.5 }), 0, "not whole"),
            (json!({ "share": -1 }), 0, "below"),
            (json!({ "share": 101 }), 0, "above"),
            (json!({ "share": null }), 0, "nothing"),
            (json!([]), 0, "not a description at all"),
        ];
        for (doc, want, why) in cases {
            assert_eq!(share_of(&doc), want, "{why}");
        }
    }

    #[test]
    fn who_gets_a_staged_version() {
        use Staged::*;
        // next, latest, share, number of this computer, asked by hand
        let cases = [
            ("2.29.0", "2.28.0", 10, 9, false, Offer, "the last one inside the share"),
            ("2.29.0", "2.28.0", 10, 10, false, NotYet, "the first one outside it"),
            ("2.29.0", "2.28.0", 1, 0, false, Offer, "the smallest share is not empty"),
            ("2.29.0", "2.28.0", 100, 99, false, Offer, "a full share leaves nobody out"),
            ("2.29.0", "2.28.0", 10, 99, true, Offer, "a check by hand is not limited by the share"),
            ("2.29.0", "2.28.0", 0, 0, false, Stopped, "stopped"),
            ("2.29.0", "2.28.0", 0, 0, true, Stopped, "stopped for a check by hand too"),
            ("2.29.0", "2.29.0", 0, 0, false, Past, "everybody has it: a zero left in the file must not take a good download away"),
            ("2.29.0", "2.30.0", 50, 0, false, Past, "a newer one is out for everybody"),
        ];
        for (next, latest, share, number, by_hand, want, why) in cases {
            assert_eq!(judge(next, latest, share, number, by_hand), want, "{why}");
        }
    }

    #[test]
    fn a_growing_share_only_adds_people() {
        let seeds: Vec<String> = (0..4000).map(|i| format!("computer-{i}")).collect();
        for share in [1u8, 10, 30, 50, 99] {
            let inside = seeds.iter().filter(|s| place(s, "2.29.0") < share).count();
            let want = 40 * usize::from(share);
            assert!(inside.abs_diff(want) < 160, "{share} %: {inside} of 4000, about {want} expected");
        }
        // Whoever has it at 10 % has it at 30 %: the place does not depend on the share. The next version shuffles anew.
        let first = |v: &str| seeds.iter().filter(|s| place(s, v) < 10).cloned().collect::<std::collections::HashSet<_>>();
        let (a, b) = (first("2.29.0"), first("2.30.0"));
        assert!(a.intersection(&b).count() < a.len() / 3, "the same tenth must not be first every time");
        assert_eq!(first("v2.29.0"), a, "the version is the same with and without the letter");
    }

    #[test]
    fn a_reinstall_keeps_the_place() {
        let dir = std::env::temp_dir().join(format!("millida-rollout-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let file = dir.join("data").join("rollout-id");
        let made = kept_number(&file);
        assert_eq!(made.len(), 32);
        // The program folder is replaced, the data folder stays.
        assert_eq!(kept_number(&file), made, "the number is made once");
        assert_eq!(place(&kept_number(&file), "2.29.0"), place(&made, "2.29.0"));
        // The install id of the statistics changes when the page's storage is lost; the place does not look at it.
        std::fs::write(dir.join("data").join("install-id"), "another").unwrap();
        assert_eq!(kept_number(&file), made);
        let _ = std::fs::remove_dir_all(&dir);
        #[cfg(any(target_os = "windows", target_os = "linux"))]
        if let Some(n) = system_number() {
            assert_eq!(system_number(), Some(n), "the system's number is the same at every look");
        }
    }

    /// Neither the system nor the disk gives a number: the launcher makes one up for this check and goes on updating.
    #[test]
    fn a_computer_without_a_number_still_gets_one() {
        let dir = std::env::temp_dir().join(format!("millida-rollout-none-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("data"), b"a file where the folder should be").unwrap();
        let made = kept_number(&dir.join("data").join("rollout-id"));
        assert_eq!(made.len(), 32);
        assert!(place(&made, "2.29.0") < 100 && place("", "2.29.0") < 100, "any number has a place");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_staged_file_lies_beside_the_ordinary_one() {
        let cases = [
            ("https://launcher-storage.millida.net/v2/gh/latest.json?v=2.28.0", Some("https://launcher-storage.millida.net/v2/gh/next.json?v=2.28.0")),
            ("https://launcher-storage.millida.net/v2/latest.json", Some("https://launcher-storage.millida.net/v2/next.json")),
            ("https://launcher-storage.millida.net/latest.json", None),
            ("https://github.com/millida/launcher/releases/latest/download/latest.json", None),
            ("https://launcher-storage.millida.net/v2/beta.json", None),
        ];
        for (url, want) in cases {
            assert_eq!(staged_url(url).as_deref(), want, "{url}");
        }
    }
}
