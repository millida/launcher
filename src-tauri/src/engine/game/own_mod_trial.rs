// A build that crashed twice in a row starts once without the Millida mod, and that start decides whether the mod is to blame. Reads and writes one file in the modpack folder, no network.
//! The Millida mod is put into every build, so when a build crashes with no named cause it is a
//! suspect like any other mod, and the player has no way to try the build without it for one launch.
//!
//! Two crashes in a row, then one launch without the mod with everything else left as it was:
//! - the game runs past the second it used to die at: this version of the mod is quarantined for
//!   this build (the next version is installed as usual);
//! - it dies the same way: the mod goes back and is not suspected again until the build has had a
//!   good session with it;
//! - neither (closed at once, the mod set changed meanwhile): one more try, `TRIES` at most.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

use crate::engine::*;

const CRASHES: u32 = 2;
/// A hang or an unnamed crash later than this happened in a game that had started: nothing of it
/// speaks for the mods being unable to load together.
const EARLY_SECS: u64 = 180;
/// How long past the second of the crash the game has to live to count as started.
const OUTLIVE_SECS: u64 = 30;
const OUTLIVE_MIN_SECS: u64 = 60;
/// A crash after this long still means the build runs.
const RAN_SECS: u64 = 600;
const TRIES: u32 = 3;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Phase {
    #[default]
    Watching,
    Guilty,
    Cleared,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default)]
struct Suspicion {
    jar: String,
    /// Of the jar the build crashed with: by the time of the verdict the file is gone.
    sha256: String,
    phase: Phase,
    crashes: u32,
    /// The latest second one of these crashes came at.
    died_at: u64,
    /// One of them was a hang.
    hung: bool,
    /// The other mods of the last crash (`others_of`).
    mods: String,
    tries: u32,
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum Ending<'a> {
    Quit,
    /// The player stopped the game from the launcher.
    Stopped,
    /// Closed past the launcher: a signal or the task manager. It speaks for nothing about the mods.
    Killed,
    Crash(&'a str),
}

/// One finished session of a build.
pub(crate) struct Run<'a> {
    /// The file of our mod it ran with; empty when it ran without.
    pub jar: &'a str,
    /// It ran without our mod because of the trial.
    pub trial: bool,
    pub ending: Ending<'a>,
    pub secs: u64,
    /// `others_of` the mods it started with.
    pub mods: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Verdict {
    Guilty,
    Innocent,
    /// Found guilty before, but the same build dies without the mod as well.
    Overturned,
    Unclear,
}

impl Verdict {
    pub(crate) fn code(self) -> &'static str {
        match self {
            Verdict::Guilty => "guilty",
            Verdict::Innocent => "innocent",
            Verdict::Overturned => "overturned",
            Verdict::Unclear => "unclear",
        }
    }
}

/// Crashes that name no cause of their own or name mods that did not fit together.
fn unexplained(kind: &str) -> bool {
    matches!(kind, "mixin" | "api_mismatch" | "mod_loading" | "unknown" | "native" | "hang")
}

fn suspicious(kind: &str, secs: u64) -> bool {
    unexplained(kind) && (secs <= EARLY_SECS || !matches!(kind, "unknown" | "native" | "hang"))
}

impl Suspicion {
    fn started(&self, run: &Run) -> bool {
        match run.ending {
            Ending::Quit => self.outlived(run.secs),
            // The search for a culprit closes a game that has lived long enough. A build that used to
            // hang may be stopped by the player because it hangs again.
            Ending::Stopped if run.trial && !self.hung => self.outlived(run.secs),
            Ending::Stopped | Ending::Killed | Ending::Crash(_) => run.secs >= RAN_SECS,
        }
    }

    fn outlived(&self, secs: u64) -> bool {
        secs >= (self.died_at + OUTLIVE_SECS).max(OUTLIVE_MIN_SECS)
    }

    fn due(&self, jar: &str, mods: &str) -> bool {
        self.phase == Phase::Watching
            && self.crashes >= CRASHES
            && self.tries < TRIES
            && self.jar == jar
            // Something was switched off or added since the crash: that is tried first, and with
            // both changed at once a good launch would say nothing about either.
            && self.mods == mods
    }

    fn after(mut self, run: &Run) -> (Suspicion, Option<Verdict>) {
        if run.trial {
            let verdict = match run.ending {
                _ if run.mods != self.mods => Verdict::Unclear,
                _ if self.started(run) => Verdict::Guilty,
                Ending::Crash(kind) if unexplained(kind) => Verdict::Innocent,
                _ => Verdict::Unclear,
            };
            match verdict {
                Verdict::Guilty => self.phase = Phase::Guilty,
                Verdict::Innocent => self.phase = Phase::Cleared,
                _ => {}
            }
            return (self, Some(verdict));
        }
        if run.jar.is_empty() {
            if self.phase != Phase::Guilty {
                return (self, None);
            }
            return match run.ending {
                _ if self.started(run) => (Suspicion::default(), None),
                Ending::Crash(kind) if suspicious(kind, run.secs) && run.mods == self.mods => {
                    self.phase = Phase::Cleared;
                    (self, Some(Verdict::Overturned))
                }
                _ => (self, None),
            };
        }
        if run.jar != self.jar || self.phase == Phase::Guilty {
            self = Suspicion { jar: run.jar.to_string(), ..Suspicion::default() };
        }
        if self.started(run) {
            return (Suspicion::default(), None);
        }
        match run.ending {
            Ending::Crash(kind) if suspicious(kind, run.secs) => {
                self.crashes += 1;
                self.died_at = self.died_at.max(run.secs);
                self.hung |= kind == "hang";
                self.mods = run.mods.clone();
            }
            Ending::Crash(_) => self.crashes = 0,
            Ending::Quit | Ending::Stopped | Ending::Killed => {}
        }
        (self, None)
    }
}

fn trial_file(profile: &str) -> PathBuf {
    profile_dir(profile).join("millida").join("own-mod-trial.json")
}

fn read(profile: &str) -> Suspicion {
    std::fs::read(trial_file(profile)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write(profile: &str, s: &Suspicion) {
    let file = trial_file(profile);
    if *s == Suspicion::default() {
        let _ = std::fs::remove_file(&file);
        return;
    }
    if let Some(parent) = file.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    write_json_quiet(&file, s);
}

/// The enabled mods apart from ours and from the skin mod the launcher puts in its place, as one
/// line to compare. A mod updated under the same name does not show here.
pub(crate) fn others_of(files: &[String]) -> String {
    let mut names: Vec<&str> =
        files.iter().map(String::as_str).filter(|n| !is_millida_mod_file(n) && *n != "CustomSkinLoader.jar").collect();
    names.sort_unstable();
    sha256_hex(names.join("\n").as_bytes())
}

/// Whether this launch goes without `jar` to find out if it is what crashes the build.
pub(crate) fn own_mod_trial_due(profile: &str, jar: &str) -> bool {
    let s = read(profile);
    // The folder is listed only for a build under suspicion.
    s.crashes >= CRASHES && s.due(jar, &others_of(&super::goodrun::enabled_mod_files(profile)))
}

/// Counted when the launch goes without the mod, not when it is judged: with the launcher closed
/// during the game there is no verdict, and the build must not stay without the mod for good.
pub(crate) fn own_mod_trial_begins(profile: &str) {
    let mut s = read(profile);
    s.tries += 1;
    write(profile, &s);
}

/// The quarantine is the answer of a trial launch: the build ran without the mod and dies with it.
pub(crate) fn found_guilty(profile: &str) -> bool {
    read(profile).phase == Phase::Guilty
}

/// The player takes the mod back, or the quarantine went for another reason: suspicion starts over.
pub(crate) fn forget_own_mod_trial(profile: &str) {
    let _ = std::fs::remove_file(trial_file(profile));
}

/// A session of the build ended. The verdict of a trial is carried out here: the guilty version is
/// quarantined, a cleared one comes back with the next launch.
pub(crate) fn own_mod_trial_after(profile: &str, run: &Run) -> Option<Verdict> {
    let before = read(profile);
    let (mut s, verdict) = before.clone().after(run);
    if s.crashes >= CRASHES && s.sha256.is_empty() && !run.jar.is_empty() {
        let jar = profile_dir(profile).join("mods").join(run.jar);
        s.sha256 = std::fs::read(jar).map(|b| sha256_hex(&b)).unwrap_or_default();
    }
    match verdict {
        Some(Verdict::Guilty) => {
            quarantine_as(profile, &s.jar, &s.sha256);
        }
        Some(Verdict::Overturned) => {
            if let Err(e) = lift_millida_mod_quarantine(profile) {
                eprintln!("[own-mod-trial] {}: {}", profile, e);
                return None;
            }
        }
        _ => {}
    }
    if s != before {
        write(profile, &s);
    }
    verdict
}

#[cfg(test)]
mod tests {
    use super::*;

    const JAR: &str = "millida-mod-fabric-1.21.1-0.2.91.jar";

    fn with_mod(ending: Ending<'_>, secs: u64) -> Run<'_> {
        Run { jar: JAR, trial: false, ending, secs, mods: "set".into() }
    }

    fn without(trial: bool, ending: Ending<'_>, secs: u64) -> Run<'_> {
        Run { jar: "", trial, ending, secs, mods: "set".into() }
    }

    fn all(runs: &[Run]) -> Suspicion {
        runs.iter().fold(Suspicion::default(), |s, r| s.after(r).0)
    }

    fn suspected() -> Suspicion {
        all(&[with_mod(Ending::Crash("mixin"), 18), with_mod(Ending::Crash("unknown"), 40)])
    }

    #[test]
    fn two_unexplained_crashes_in_a_row_call_for_a_trial() {
        use Ending::*;
        type Case<'a> = (&'a [(Ending<'a>, u64)], bool, &'a str);
        let cases: [Case; 14] = [
            (&[(Crash("mixin"), 18)], false, "one crash is not enough"),
            (&[(Killed, 30), (Killed, 40)], false, "closed by the task manager twice: nothing crashed"),
            (&[(Crash("mixin"), 18), (Killed, 40), (Crash("mixin"), 18)], true, "killed in between says nothing"),
            (&[(Crash("mixin"), 18), (Crash("mixin"), 20)], true, "the same crash twice"),
            (&[(Crash("api_mismatch"), 400), (Crash("mod_loading"), 30)], true, "a mod misfit counts whenever it shows"),
            (&[(Crash("hang"), 120), (Crash("hang"), 170)], true, "frozen twice while loading"),
            (&[(Crash("native"), 40), (Crash("native"), 45)], true, "died outside Java twice while loading: our drawing may be what broke the driver"),
            (&[(Crash("native"), 900), (Crash("native"), 45)], false, "a death in the middle of a game is not a build that does not start"),
            (&[(Crash("hang"), 120), (Crash("hang"), 400)], false, "the second hang came in a running game"),
            (&[(Crash("unknown"), 30), (Crash("oom"), 60), (Crash("unknown"), 30)], false, "an explained crash breaks the row"),
            (&[(Crash("unknown"), 30), (Quit, 300), (Crash("unknown"), 30)], false, "a good session breaks the row"),
            (&[(Crash("unknown"), 30), (Quit, 10), (Crash("unknown"), 30)], true, "closed at once says nothing"),
            (&[(Crash("unknown"), 170), (Quit, 175), (Crash("unknown"), 30)], true, "closed before it could crash again"),
            (&[(Crash("missing_deps"), 20), (Crash("missing_deps"), 20)], false, "a missing mod is not ours to answer for"),
        ];
        for (runs, want, why) in cases {
            let s = all(&runs.iter().map(|(e, secs)| with_mod(*e, *secs)).collect::<Vec<_>>());
            assert_eq!(s.due(JAR, "set"), want, "{why}");
        }
    }

    #[test]
    fn a_trial_needs_the_same_jar_and_the_same_mods() {
        let s = suspected();
        assert!(s.due(JAR, "set"));
        assert!(!s.due("millida-mod-fabric-1.21.1-0.2.92.jar", "set"), "a new version has crashed nothing yet");
        assert!(!s.due(JAR, "one mod less"), "a mod was switched off since the crash, and that is tried first");
        assert!(!Suspicion { tries: TRIES, ..s }.due(JAR, "set"), "three trials without an answer give the mod back");
    }

    #[test]
    fn the_trial_decides_by_the_second_the_build_used_to_die_at() {
        use Ending::*;
        let cases: [(Ending, u64, Verdict, Phase, &str); 10] = [
            (Killed, 90, Verdict::Unclear, Phase::Watching, "killed from outside, maybe frozen: not a proof"),
            (Quit, 90, Verdict::Guilty, Phase::Guilty, "died at 40, ran 90 without the mod"),
            (Quit, 45, Verdict::Unclear, Phase::Watching, "closed too early to tell"),
            (Crash("mixin"), 20, Verdict::Innocent, Phase::Cleared, "dies without the mod too"),
            (Crash("hang"), 320, Verdict::Innocent, Phase::Cleared, "still frozen, killed later than last time"),
            (Crash("oom"), 60, Verdict::Unclear, Phase::Watching, "another trouble hides the answer"),
            (Crash("unknown"), 1500, Verdict::Guilty, Phase::Guilty, "25 minutes of play is a build that starts"),
            (Stopped, 30, Verdict::Unclear, Phase::Watching, "stopped from the launcher"),
            (Stopped, 900, Verdict::Guilty, Phase::Guilty, "stopped after a long game"),
            (Stopped, 75, Verdict::Guilty, Phase::Guilty, "closed by the search once it had outlived the crash"),
        ];
        for (ending, secs, want, phase, why) in cases {
            let (s, verdict) = suspected().after(&without(true, ending, secs));
            assert_eq!((verdict, s.phase), (Some(want), phase), "{why}");
        }
        let (s, _) = Suspicion { hung: true, ..suspected() }.after(&without(true, Stopped, 75));
        assert_eq!(s.phase, Phase::Watching, "a build that used to hang may have been stopped for hanging again");
        let (s, verdict) = suspected().after(&Run { mods: "other".into(), ..without(true, Quit, 900) });
        assert_eq!((verdict, s.phase), (Some(Verdict::Unclear), Phase::Watching), "another mod went out with ours");
    }

    #[test]
    fn a_cleared_mod_is_not_tried_again_until_a_good_session() {
        let (s, _) = suspected().after(&without(true, Ending::Crash("mixin"), 20));
        let s = s.after(&with_mod(Ending::Crash("mixin"), 18)).0.after(&with_mod(Ending::Crash("mixin"), 18)).0;
        assert!(!s.due(JAR, "set"), "it was proven innocent of this crash");
        let s = s.after(&with_mod(Ending::Quit, 1200)).0;
        assert_eq!(s, Suspicion::default());
        let s = s.after(&with_mod(Ending::Crash("mixin"), 18)).0.after(&with_mod(Ending::Crash("mixin"), 18)).0;
        assert!(s.due(JAR, "set"), "the build ran in between: this is a new trouble");
    }

    #[test]
    fn a_verdict_is_taken_back_when_the_build_dies_without_the_mod() {
        let guilty = suspected().after(&without(true, Ending::Quit, 90)).0;
        let (s, verdict) = guilty.clone().after(&without(false, Ending::Crash("unknown"), 50));
        assert_eq!((verdict, s.phase), (Some(Verdict::Overturned), Phase::Cleared));

        let (s, verdict) = guilty.clone().after(&Run { mods: "one more mod".into(), ..without(false, Ending::Crash("mixin"), 20) });
        assert_eq!((verdict, s.phase), (None, Phase::Guilty), "the player added a mod, that crash is about it");

        let (s, verdict) = guilty.after(&without(false, Ending::Quit, 1200));
        assert_eq!((verdict, s), (None, Suspicion::default()), "a good session without the mod closes the case");
    }

    #[test]
    fn the_other_mods_are_compared_without_ours_and_the_skin_mod() {
        let v = |l: &[&str]| l.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let base = others_of(&v(&["sodium.jar", "iris.jar"]));
        assert_eq!(base, others_of(&v(&["iris.jar", JAR, "sodium.jar"])));
        assert_eq!(base, others_of(&v(&["CustomSkinLoader.jar", "iris.jar", "sodium.jar"])));
        assert_ne!(base, others_of(&v(&["iris.jar"])));
    }
}
