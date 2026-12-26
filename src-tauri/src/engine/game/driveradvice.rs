// «Update the video driver» is said once per driver, then the crash window offers buttons instead. Reads and writes one file in the launcher's data folder, no network.
//! A game that falls inside the video driver is answered with «update the driver». The player who did
//! it, or has the newest one already, read the same words after every crash: in the week to 25.12.2026
//! about 930 installs got them twice or more. The driver belongs to the machine, not to a build, so
//! what was said is kept beside the launcher's settings, one mark per driver library.

use std::collections::BTreeMap;

use crate::engine::{data_dir, write_json_quiet};

use super::goodrun::now_secs;
use super::gpu::{auto_runs_on_discrete, is_integrated_gpu, GpuPref};

const FILE: &str = "driver-advice.json";
/// Vendors release a driver about once a month: after that the advice is new again.
const KEEP_SECS: u64 = 30 * 86_400;

pub(crate) const AGAIN_REASON: &str = "Игра снова упала в драйвере видеокарты. Совет обновить его не помог, попробуй кнопки ниже.";
/// Nothing to press: one card, no Vulkan, no recent mods.
pub(crate) const AGAIN_BARE_REASON: &str = "Игра снова упала в драйвере видеокарты. Совет обновить его не помог: выключи шейдеры и снизь настройки графики.";

/// Sodium itself refused this driver, so it is old whatever was said before.
pub(crate) const INTEL_DRIVER_REASON: &str = "Драйвер видеокарты Intel слишком старый для мода Sodium. Обнови драйвер.";

fn advises(reason: &str) -> bool {
    reason.contains("Обнови драйвер") && !reason.contains(INTEL_DRIVER_REASON)
}

/// «The same crash»: its class and the driver library it died in. The offset moves with every release
/// of the driver, so it is left out.
fn mark(kind: &str, frame: Option<&str>) -> String {
    let library = frame
        .and_then(|f| f.split(|c: char| c == '[' || c == '+' || c.is_whitespace()).find(|w| w.to_ascii_lowercase().ends_with(".dll")))
        .unwrap_or_default()
        .to_ascii_lowercase();
    format!("{kind}|{library}")
}

/// Was this said within `KEEP_SECS`; says it now when it was not.
fn say(told: &mut BTreeMap<String, u64>, mark: String, now: u64) -> bool {
    told.retain(|_, at| now.saturating_sub(*at) < KEEP_SECS);
    if told.contains_key(&mark) {
        return true;
    }
    told.insert(mark, now);
    false
}

/// True when the player has already read this advice for the same crash; the first time it is noted.
pub(crate) fn told_before(reason: &str, kind: &str, frame: Option<&str>) -> bool {
    if !advises(reason) {
        return false;
    }
    let path = data_dir().join(FILE);
    let mut told: BTreeMap<String, u64> = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let before = say(&mut told, mark(kind, frame), now_secs());
    if !before {
        write_json_quiet(&path, &told);
    }
    before
}

fn vendor_of(card: &str) -> &'static str {
    let low = card.to_lowercase();
    if ["nvidia", "geforce", "quadro"].iter().any(|m| low.contains(m)) {
        "NVIDIA"
    } else if ["radeon", "amd", "firepro"].iter().any(|m| low.contains(m)) {
        "AMD"
    } else if low.contains("intel") {
        "Intel"
    } else {
        ""
    }
}

/// The card worth trying next. Cards of one vendor share the driver that has just failed, so only a
/// card of another one counts; an unknown list promises nothing.
pub(crate) fn other_card(pref: GpuPref, cards: &[String], kind: &str, frame: Option<&str>) -> Option<GpuPref> {
    let on_discrete = pref == GpuPref::Discrete || auto_runs_on_discrete(pref);
    if !on_discrete && pref != GpuPref::Integrated {
        return None;
    }
    other_card_of(on_discrete, cards, kind, frame)
}

fn other_card_of(on_discrete: bool, cards: &[String], kind: &str, frame: Option<&str>) -> Option<GpuPref> {
    let failed = if kind == "amd_driver" { "AMD" } else { frame.and_then(super::launch::gpu_driver_vendor).unwrap_or("") };
    let here = cards.iter().filter(|c| is_integrated_gpu(c) != on_discrete);
    if here.count() == 0 {
        return None;
    }
    cards
        .iter()
        .any(|c| is_integrated_gpu(c) == on_discrete && (failed.is_empty() || vendor_of(c) != failed))
        .then_some(if on_discrete { GpuPref::Integrated } else { GpuPref::Discrete })
}

#[cfg(test)]
mod tests {
    use super::*;

    const DRIVER: &str = "Игра упала внутри драйвера видеокарты NVIDIA — сама игра тут ни при чём. Обнови драйвер видеокарты до последней версии, а если это ноутбук — в настройках сборки переключи видеокарту.";

    #[test]
    fn the_advice_is_said_once_per_driver_library() {
        let nvidia = || mark("gpu_driver", Some("C  [nvoglv64.dll+0x9a1b30]"));
        assert_eq!(nvidia(), "gpu_driver|nvoglv64.dll");
        assert_eq!(mark("gpu_driver", Some("nvoglv64.dll +0x11")), nvidia(), "the frame Windows wrote names the same library");
        assert_eq!(mark("gpu", None), "gpu|");

        let mut told = BTreeMap::new();
        assert!(!say(&mut told, nvidia(), 1_000), "the first crash is answered with the advice");
        assert!(say(&mut told, mark("gpu_driver", Some("C  [nvoglv64.dll+0x11afdef]")), 2_000), "another offset is the same driver");
        assert!(!say(&mut told, mark("amd_driver", Some("C  [atio6axx.dll+0x193920]")), 2_000), "another driver has its own advice");
        assert!(!say(&mut told, nvidia(), 1_000 + KEEP_SECS), "a month later there is a newer driver");
    }

    #[test]
    fn only_words_about_updating_the_driver_count() {
        assert!(advises(DRIVER));
        assert!(!advises(INTEL_DRIVER_REASON), "Sodium says the driver is old: saying it again is right");
        assert!(!advises(AGAIN_REASON) && !advises(AGAIN_BARE_REASON));
        assert!(!advises("Драйвер видеокарты не справился с Vulkan. Перейди на OpenGL кнопкой ниже."));
    }

    /// (runs on the discrete card, cards, class, frame) -> the card to offer.
    #[test]
    fn the_other_card_has_another_driver() {
        let intel = "Intel(R) Iris(R) Xe Graphics";
        let nvidia = "NVIDIA GeForce RTX 3050 6GB Laptop GPU";
        let apu = "AMD Radeon(TM) Graphics";
        let rx = "AMD Radeon RX 6600M";
        let nv = Some("C  [nvoglv64.dll+0x9a1b30]");
        type Case<'a> = (bool, &'a [&'a str], &'a str, Option<&'a str>, Option<GpuPref>, &'a str);
        let cases: [Case; 7] = [
            (true, &[intel, nvidia], "gpu_driver", nv, Some(GpuPref::Integrated), "a laptop goes to its integrated card"),
            (false, &[intel, nvidia], "gpu_driver", Some("C  [ig9icd64.dll+0x1]"), Some(GpuPref::Discrete), "and back to the discrete one"),
            (true, &[apu, nvidia], "gpu_driver", nv, Some(GpuPref::Integrated), "Ryzen with a GeForce"),
            (true, &[apu, rx], "amd_driver", None, None, "both cards of AMD run on one driver"),
            (true, &[nvidia], "gpu_driver", nv, None, "one card"),
            (true, &[], "gpu_driver", nv, None, "the system did not answer"),
            (true, &[intel, nvidia], "gpu", None, Some(GpuPref::Integrated), "no window opened: whose driver it was is unknown"),
        ];
        for (on_discrete, cards, kind, frame, want, why) in cases {
            let cards: Vec<String> = cards.iter().map(|c| c.to_string()).collect();
            assert_eq!(other_card_of(on_discrete, &cards, kind, frame), want, "{why}");
        }
    }
}
