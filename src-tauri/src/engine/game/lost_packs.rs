// Resource packs of a catalogue pack that a visit to another build switched off.
//
// From 2.21.0 (08.12.2026) until this fix builds shared the list of switched-on packs with the rest of
// options.txt. A game that got a list of files it does not have emptied it («Removed resource pack … it
// doesn't seem to exist anymore»), and the emptied list came back to the first build: Otherworld ships
// thirty-three archives, lost them all and died on its font at every fourth start. The list no longer
// travels (common_share.rs), but it stays empty where it was emptied.
//
// Once per build, before the game starts, such packs are switched on again: only what the pack itself
// ships, and only where the fault could have done it. Every one of several archives is off; or the only
// one is, and another build ran before this one last took the shared options; or a log of another build
// says it threw this very file out of the list. Whoever had switched the only pack off by hand does it
// once more, and after that the list is the player's.
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use super::fpsboost::{decode_options, read_options, settings_of, write_options};
use crate::engine::*;
use serde_json::Value;

const CHECKED: &str = "packListChecked";
const ON: &str = "resourcePacks";
const INCOMPATIBLE: &str = "incompatibleResourcePacks";
/// The day the list began to travel, 08.12.2026: an older log proves nothing.
const TRAVELLED_SINCE: Duration = Duration::from_secs(1_796_688_000);
const LOGS_MAX: usize = 300;
/// The game reads its options at the very start.
const LOG_HEAD: u64 = 512 << 10;
const LOGS_TIME: Duration = Duration::from_millis(1500);
const THROWN_OUT: (&str, &str) = ("Removed resource pack ", " from options because it doesn't seem to exist anymore");

/// The archive an entry of the list stands for: «file/Fresh.zip», and «Fresh.zip» before 1.13.
fn archive(entry: &str) -> Option<&str> {
    let name = entry.strip_prefix("file/").unwrap_or(entry);
    let plain = !name.contains(['/', '\\', ':']) && !name.contains("..");
    (plain && name.to_ascii_lowercase().ends_with(".zip")).then_some(name)
}

fn list(rows: &[(String, String)], key: &str) -> Option<Vec<String>> {
    rows.iter().find(|(k, _)| k == key).and_then(|(_, v)| serde_json::from_str(v).ok())
}

fn put(rows: &mut Vec<(String, String)>, key: &str, entries: &[String]) {
    let Ok(text) = serde_json::to_string(entries) else { return };
    match rows.iter_mut().find(|(k, _)| k == key) {
        Some(row) => row.1 = text,
        None => rows.push((key.to_string(), text)),
    }
}

/// What the pack ships switched on.
struct Shipped {
    on: Vec<String>,
    incompatible: Vec<String>,
    /// The author's own list. Without it (installed before 11.11.2026) only the archives are known, not
    /// whether they were on or in what order.
    listed: bool,
}

/// What is known of the other builds. Both answers read folders, so they are asked only when needed.
struct Others<'a> {
    /// One of them ran before this build last took the shared options.
    ran_before: &'a dyn Fn() -> bool,
    /// The entries they threw out of the list they were handed, in its order.
    thrown_out: &'a dyn Fn() -> Vec<String>,
}

/// The entries another build switched off.
fn lost(shipped: &Shipped, now: &[String], on_disk: &dyn Fn(&str) -> bool, others: &Others) -> Vec<String> {
    let there: Vec<&String> = shipped.on.iter().filter(|e| archive(e).is_some_and(on_disk)).collect();
    let off: Vec<&String> = there.iter().copied().filter(|e| !now.contains(e)).collect();
    if off.is_empty() {
        return vec![];
    }
    if shipped.listed && off.len() == there.len() && (there.len() > 1 || (others.ran_before)()) {
        return off.into_iter().cloned().collect();
    }
    (others.thrown_out)().into_iter().filter(|e| off.contains(&e)).collect()
}

/// The list with `back` in it: in the author's order, what the player added stays on top.
fn with_back(shipped: &Shipped, now: &[String], back: &[String]) -> Vec<String> {
    if !shipped.listed {
        return now.iter().chain(back).cloned().collect();
    }
    let known = shipped.on.iter().filter(|e| now.contains(e) || back.contains(e));
    known.chain(now.iter().filter(|e| !shipped.on.contains(e))).cloned().collect()
}

fn thrown_out_in(log: &str) -> Vec<String> {
    let entry = |line: &str| {
        let rest = &line[line.find(THROWN_OUT.0)? + THROWN_OUT.0.len()..];
        rest.find(THROWN_OUT.1).map(|end| rest[..end].to_string())
    };
    log.lines().filter_map(entry).collect()
}

fn log_head(path: &Path) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut bytes = Vec::new();
    // A log cut in the middle still gives what was read before the cut.
    let _ = if path.extension().is_some_and(|e| e == "gz") {
        flate2::read::GzDecoder::new(file).take(LOG_HEAD).read_to_end(&mut bytes)
    } else {
        file.take(LOG_HEAD).read_to_end(&mut bytes)
    };
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn entries(dir: &Path) -> impl Iterator<Item = std::fs::DirEntry> {
    std::fs::read_dir(dir).into_iter().flatten().flatten()
}

/// Game logs of the other builds that share their options, since the day the list began to travel.
fn logs_elsewhere(profiles: &Path, own: &Path) -> Vec<(SystemTime, PathBuf)> {
    let since = SystemTime::UNIX_EPOCH + TRAVELLED_SINCE;
    entries(profiles)
        .map(|e| e.path())
        .filter(|p| p != own && super::common_share::last_shared(p).is_some())
        .flat_map(|p| entries(&p.join("logs")).collect::<Vec<_>>())
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_ascii_lowercase();
            name == "latest.log" || (name.ends_with(".log.gz") && !name.starts_with("debug"))
        })
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .filter(|(at, _)| *at >= since)
        .collect()
}

fn thrown_out_elsewhere(profiles: &Path, own: &Path) -> Vec<String> {
    let mut logs = logs_elsewhere(profiles, own);
    logs.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    let started = Instant::now();
    let mut out: Vec<String> = vec![];
    for (_, path) in logs.into_iter().take(LOGS_MAX) {
        if started.elapsed() > LOGS_TIME {
            break;
        }
        for entry in log_head(&path).map(|t| thrown_out_in(&t)).unwrap_or_default() {
            if !out.contains(&entry) {
                out.push(entry);
            }
        }
    }
    out
}

fn shipped_by(build: &Path) -> Shipped {
    let author = super::pack_keep::shipped_options(build).map(|t| decode_options(t.as_bytes()).rows);
    match author.as_deref().and_then(|rows| Some((list(rows, ON)?, list(rows, INCOMPATIBLE).unwrap_or_default()))) {
        Some((on, incompatible)) => Shipped { on, incompatible, listed: true },
        None => Shipped {
            on: super::pack_keep::shipped_resource_packs(build).into_iter().map(|n| format!("file/{n}")).collect(),
            incompatible: vec![],
            listed: false,
        },
    }
}

/// `rows` with the lost packs switched on, `None` when nothing is lost.
fn repaired(rows: &[(String, String)], shipped: &Shipped, on_disk: &dyn Fn(&str) -> bool, others: &Others) -> Option<Vec<(String, String)>> {
    let now = list(rows, ON)?;
    let back = lost(shipped, &now, on_disk, others);
    if back.is_empty() {
        return None;
    }
    let mut rows = rows.to_vec();
    put(&mut rows, ON, &with_back(shipped, &now, &back));
    // The game refuses a pack for another version that is not in the second list.
    let mut incompatible = list(&rows, INCOMPATIBLE).unwrap_or_default();
    let before = incompatible.len();
    incompatible.extend(back.into_iter().filter(|e| shipped.incompatible.contains(e)));
    if incompatible.len() > before {
        put(&mut rows, INCOMPATIBLE, &incompatible);
    }
    Some(rows)
}

/// Before the shared options come in. `true` when packs were switched on again.
pub(crate) fn switch_on_lost_packs(profile: &str) -> bool {
    if settings_of(profile)[CHECKED].as_bool() == Some(true) {
        return false;
    }
    // From now on only the player changes the list.
    merge_settings(profile, serde_json::Map::from_iter([(CHECKED.to_string(), Value::Bool(true))]));
    let build = profile_dir(profile);
    let Some(taken) = super::common_share::last_shared(&build).filter(|at| *at >= SystemTime::UNIX_EPOCH + TRAVELLED_SINCE) else {
        return false;
    };
    let Ok(mut opts) = read_options(profile) else { return false };
    let packs = build.join("resourcepacks");
    let profiles = game_root().join("profiles");
    let others = Others {
        ran_before: &|| logs_elsewhere(&profiles, &build).iter().any(|(at, _)| *at <= taken),
        thrown_out: &|| thrown_out_elsewhere(&profiles, &build),
    };
    let rows = repaired(&opts.rows, &shipped_by(&build), &|n: &str| packs.join(n).is_file(), &others);
    let Some(rows) = rows else { return false };
    opts.rows = rows;
    write_options(profile, &opts).map_err(|e| eprintln!("[packs] {}: {}", profile, e)).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    fn shipped(on: &[&str]) -> Shipped {
        Shipped { on: v(on), incompatible: v(&["file/Titles.zip"]), listed: true }
    }

    fn rows(on: &[&str]) -> Vec<(String, String)> {
        vec![("fov".into(), "0.5".into()), (ON.into(), serde_json::to_string(on).unwrap()), (INCOMPATIBLE.into(), "[]".into())]
    }

    #[test]
    fn packs_come_back_only_where_another_build_switched_them_off() {
        const MANY: &[&str] = &["vanilla", "file/Titles.zip", "file/Folder", "file/Fresh.zip", "fabric"];
        const ONE: &[&str] = &["vanilla", "file/Titles.zip"];
        type Case<'a> = (&'a [&'a str], &'a [&'a str], &'a [&'a str], &'a [&'a str], &'a str);
        // (shipped on, on now, thrown out by another build, wanted back, why); no other build ran before.
        let cases: [Case; 9] = [
            (MANY, &["vanilla", "file/Folder", "fabric"], &[], &["file/Titles.zip", "file/Fresh.zip"], "all the archives are gone at once: Otherworld"),
            (MANY, &["vanilla", "file/Fresh.zip"], &[], &[], "one of two is off: the player's choice"),
            (MANY, &["vanilla", "file/Fresh.zip"], &["file/Titles.zip"], &["file/Titles.zip"], "another build threw this one out"),
            (MANY, MANY, &["file/Titles.zip"], &[], "nothing is off"),
            (ONE, &["vanilla"], &[], &[], "the only archive is off and no other build ran: the player did it"),
            (ONE, &["vanilla"], &["file/Titles.zip"], &["file/Titles.zip"], "the only archive, thrown out by another build"),
            (ONE, &["vanilla"], &["file/Other.zip"], &[], "another build threw out something else"),
            (&["vanilla", "file/Missing.zip", "file/Gone.zip"], &["vanilla"], &[], &[], "the files are not there"),
            (&["Titles.zip", "Fresh.zip"], &[], &[], &["Titles.zip", "Fresh.zip"], "before 1.13 the entry is the bare file name"),
        ];
        for (ships, now, thrown, want, why) in cases {
            let others = Others { ran_before: &|| false, thrown_out: &|| v(thrown) };
            let got = lost(&shipped(ships), &v(now), &|n: &str| !["Missing.zip", "Gone.zip"].contains(&n), &others);
            assert_eq!(got, v(want), "{why}");
        }
        let after = Others { ran_before: &|| true, thrown_out: &Vec::new };
        assert_eq!(lost(&shipped(ONE), &v(&["vanilla"]), &|_: &str| true, &after), v(&["file/Titles.zip"]), "the only archive, another build ran in between");
        assert!(lost(&shipped(MANY), &v(&["file/Fresh.zip"]), &|_: &str| true, &after).is_empty(), "one of two is off: a wiped list loses both");
    }

    #[test]
    fn a_pack_without_the_authors_list_needs_a_proof() {
        let ships = Shipped { on: v(&["file/A.zip", "file/B.zip"]), incompatible: vec![], listed: false };
        let silent = Others { ran_before: &|| true, thrown_out: &Vec::new };
        assert!(repaired(&rows(&["vanilla"]), &ships, &|_: &str| true, &silent).is_none(), "the author may ship them switched off");
        let proof = Others { ran_before: &|| true, thrown_out: &|| v(&["file/B.zip"]) };
        let back = repaired(&rows(&["vanilla", "file/Own.zip"]), &ships, &|_: &str| true, &proof).unwrap();
        assert_eq!(list(&back, ON).unwrap(), v(&["vanilla", "file/Own.zip", "file/B.zip"]));
    }

    #[test]
    fn the_list_comes_back_in_the_authors_order_under_what_the_player_added() {
        let ships = shipped(&["vanilla", "file/Titles.zip", "fabric", "file/Top.zip"]);
        let others = Others { ran_before: &|| false, thrown_out: &Vec::new };
        let back = repaired(&rows(&["fabric", "vanilla", "file/Own.zip"]), &ships, &|_: &str| true, &others).unwrap();
        assert_eq!(list(&back, ON).unwrap(), v(&["vanilla", "file/Titles.zip", "fabric", "file/Top.zip", "file/Own.zip"]));
        assert_eq!(list(&back, INCOMPATIBLE).unwrap(), v(&["file/Titles.zip"]), "the author had confirmed a pack for another version");
        assert_eq!(back[0], ("fov".to_string(), "0.5".to_string()));
        assert!(repaired(&[("fov".into(), "0.5".into())], &ships, &|_: &str| true, &others).is_none(), "no list yet: the game makes its own");
    }

    #[test]
    fn the_proof_is_read_from_the_logs_of_other_builds() {
        use std::io::Write;
        let line = |f: &str| format!("[20Dec2026 15:07:53.566] [Render thread/WARN] [net.minecraft.client.Options/]: Removed resource pack file/{f} from options because it doesn't seem to exist anymore\n");
        let dir = std::env::temp_dir().join(format!("millida-lost-packs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for b in ["own", "plain", "packed", "apart"] {
            std::fs::create_dir_all(dir.join(b).join("logs")).unwrap();
            if b != "apart" {
                std::fs::write(dir.join(b).join("millida-common-options.txt"), "fov:0.5\n").unwrap();
            }
        }
        std::fs::write(dir.join("apart/logs/latest.log"), line("NotShared.zip")).unwrap();
        std::fs::write(dir.join("own/logs/latest.log"), line("Mine.zip")).unwrap();
        std::fs::write(dir.join("plain/logs/latest.log"), line("[Moonsu] Better GUI Tom's S.S. 2.0.1.zip") + "[Render thread/INFO]: other\n").unwrap();
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all((line("Titles.zip") + &line("Titles.zip")).as_bytes()).unwrap();
        std::fs::write(dir.join("packed/logs/2026-12-20-1.log.gz"), gz.finish().unwrap()).unwrap();
        std::fs::write(dir.join("packed/logs/crash-1.log"), line("Copy.zip")).unwrap();
        let mut got = thrown_out_elsewhere(&dir, &dir.join("own"));
        got.sort();
        assert_eq!(got, v(&["file/Titles.zip", "file/[Moonsu] Better GUI Tom's S.S. 2.0.1.zip"]), "not its own log, not a build that keeps its options to itself");
        assert_eq!(logs_elsewhere(&dir, &dir.join("own")).len(), 2);
        assert!(logs_elsewhere(&dir.join("own"), &dir.join("own")).is_empty(), "the only build there is");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
