// What a line of options.txt means in another version of the game: key bindings were numbers before 1.13, a few
// values changed their spelling, a binding with Ctrl or Shift is known to Forge only. A value the game cannot read is
// never handed to it: one unknown key name makes the game give up on the rest of the file. No network, no files.
use super::fpsboost::{version_key, VIDEO_KEYS};
use serde_json::Value;

/// The game that is going to read the file.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) struct Reader {
    version: Option<(u32, u32, u32)>,
    /// Forge and NeoForge write «key.keyboard.r:CONTROL».
    modifiers: bool,
}

impl Reader {
    pub(super) fn of(version: &str, loader: &str) -> Reader {
        // «12w30a»: year and week. Key names came with the snapshots of 1.13.
        let version = match version.split_once('w').and_then(|(y, _)| y.parse::<u32>().ok()) {
            Some(year) if year <= 17 => Some((1, 12, 0)),
            Some(_) => None,
            None => version_key(version),
        };
        Reader { version, modifiers: matches!(loader, "forge" | "neoforge") }
    }

    fn before(&self, v: (u32, u32, u32)) -> bool {
        self.version.is_some_and(|mine| mine < v)
    }
}

/// LWJGL 2 key codes and the names the game uses since 1.13.
const CODES: &[(i32, &str)] = &[
    (0, "unknown"), (1, "escape"), (2, "1"), (3, "2"), (4, "3"), (5, "4"), (6, "5"), (7, "6"), (8, "7"), (9, "8"),
    (10, "9"), (11, "0"), (12, "minus"), (13, "equal"), (14, "backspace"), (15, "tab"), (16, "q"), (17, "w"),
    (18, "e"), (19, "r"), (20, "t"), (21, "y"), (22, "u"), (23, "i"), (24, "o"), (25, "p"), (26, "left.bracket"),
    (27, "right.bracket"), (28, "enter"), (29, "left.control"), (30, "a"), (31, "s"), (32, "d"), (33, "f"),
    (34, "g"), (35, "h"), (36, "j"), (37, "k"), (38, "l"), (39, "semicolon"), (40, "apostrophe"),
    (41, "grave.accent"), (42, "left.shift"), (43, "backslash"), (44, "z"), (45, "x"), (46, "c"), (47, "v"),
    (48, "b"), (49, "n"), (50, "m"), (51, "comma"), (52, "period"), (53, "slash"), (54, "right.shift"),
    (55, "keypad.multiply"), (56, "left.alt"), (57, "space"), (58, "caps.lock"), (59, "f1"), (60, "f2"), (61, "f3"),
    (62, "f4"), (63, "f5"), (64, "f6"), (65, "f7"), (66, "f8"), (67, "f9"), (68, "f10"), (69, "num.lock"),
    (70, "scroll.lock"), (71, "keypad.7"), (72, "keypad.8"), (73, "keypad.9"), (74, "keypad.subtract"),
    (75, "keypad.4"), (76, "keypad.5"), (77, "keypad.6"), (78, "keypad.add"), (79, "keypad.1"), (80, "keypad.2"),
    (81, "keypad.3"), (82, "keypad.0"), (83, "keypad.decimal"), (87, "f11"), (88, "f12"), (100, "f13"), (101, "f14"),
    (102, "f15"), (156, "keypad.enter"), (157, "right.control"), (181, "keypad.divide"), (183, "print.screen"),
    (184, "right.alt"), (197, "pause"), (199, "home"), (200, "up"), (201, "page.up"), (203, "left"), (205, "right"),
    (207, "end"), (208, "down"), (209, "page.down"), (210, "insert"), (211, "delete"), (219, "left.win"),
    (220, "right.win"), (221, "menu"),
];
const KEYBOARD: &str = "key.keyboard.";
const MOUSE: &str = "key.mouse.";
/// Mouse buttons were written as the button minus a hundred.
const BUTTONS: [&str; 3] = ["left", "right", "middle"];

fn name_of(code: i32) -> Option<String> {
    if (-100..=-85).contains(&code) {
        let n = usize::try_from(code + 100).ok()?;
        return Some(format!("{MOUSE}{}", BUTTONS.get(n).map(|b| b.to_string()).unwrap_or_else(|| (n + 1).to_string())));
    }
    CODES.iter().find(|(c, _)| *c == code).map(|(_, n)| format!("{KEYBOARD}{n}"))
}

fn code_of(name: &str) -> Option<i32> {
    if let Some(button) = name.strip_prefix(MOUSE) {
        let n = match BUTTONS.iter().position(|b| *b == button) {
            Some(n) => i32::try_from(n).ok()?,
            None => button.parse::<i32>().ok()? - 1,
        };
        return (0..16).contains(&n).then_some(n - 100);
    }
    let key = name.strip_prefix(KEYBOARD)?;
    CODES.iter().find(|(_, n)| *n == key).map(|(c, _)| *c)
}

/// The binding by its name, and the modifier Forge keeps after it.
fn named(value: &str) -> Option<(String, Option<&str>)> {
    let (key, modifier) = match value.split_once(':') {
        Some((k, m)) => (k, Some(m).filter(|m| !m.is_empty() && *m != "NONE")),
        None => (value, None),
    };
    let known = [KEYBOARD, MOUSE, "scancode."].iter().any(|p| key.len() > p.len() && key.starts_with(p));
    let name = if known { key.to_string() } else { name_of(key.parse().ok()?)? };
    Some((name, modifier))
}

fn binding(value: &str, to: &Reader) -> Option<String> {
    let (name, modifier) = named(value)?;
    let key = if to.before((1, 13, 0)) { code_of(&name)?.to_string() } else { name };
    match modifier {
        Some(m) if to.modifiers => Some(format!("{key}:{m}")),
        // Without its modifier the binding would be another one, on a key that is likely taken.
        Some(_) => None,
        None => Some(key),
    }
}

/// Key names are in the file since this data version (1.13).
const NAMES_SINCE: u32 = 1519;
/// Above every data version: the values are in their present form and nothing in them is to be converted.
const PRESENT: &str = "99999";
const PRESET: &str = "graphicsPreset";

/// The game converts an options.txt older than itself, and one without a version from the very first form: it puts
/// a second «key.keyboard.» in front of a name, does not know the result and gives up on the whole file. So a
/// file that got names of keys says that it holds them. The game writes its own number at the first save.
pub(super) fn mark_form(rows: &mut Vec<(String, String)>, to: &Reader) {
    if to.before((1, 13, 0)) {
        return;
    }
    let at = rows.iter().position(|(k, _)| k == "version");
    if at.and_then(|i| rows[i].1.trim().parse::<u32>().ok()).is_some_and(|v| v >= NAMES_SINCE) {
        return;
    }
    for (k, v) in rows.iter_mut().filter(|(k, _)| is_binding(k)) {
        if let Some(name) = for_game(k, v, to) {
            *v = name;
        }
    }
    match at {
        Some(i) => rows[i].1 = PRESENT.into(),
        None => rows.insert(0, ("version".into(), PRESENT.into())),
    }
    for (k, v) in lines_of_the_game(rows, to) {
        match rows.iter_mut().find(|(have, _)| have == k) {
            // A named set is laid over the other lines at the start, so the player's own would be lost under it.
            Some(row) if k == PRESET => row.1 = v.into(),
            Some(_) => {}
            None => rows.push((k.into(), v.into())),
        }
    }
}

/// What the game writes itself into an older options.txt while it converts it. A file called present is not converted,
/// and without these lines the game put its «fancy» set over the player's graphics (distance 12 became 16, particles
/// came back) and met the player with «Welcome to Minecraft!» about the narrator, which also held the way to a server.
fn lines_of_the_game(rows: &[(String, String)], to: &Reader) -> Vec<(&'static str, &'static str)> {
    let mut lines = vec![];
    if !to.before((1, 19, 4)) {
        lines.push(("onboardAccessibility", "false"));
    }
    if to.before((1, 21, 11)) {
        return lines;
    }
    lines.push((PRESET, "\"custom\""));
    // The one quality switch of the older versions became four.
    let [leaves, weather, vignette, glass] = match rows.iter().find(|(k, _)| k == "graphicsMode").map(|(_, v)| v.as_str()) {
        Some("0") => ["false", "5", "false", "false"],
        Some("1") => ["true", "10", "true", "false"],
        Some("2") => ["true", "10", "true", "true"],
        _ => return lines,
    };
    lines.extend([("cutoutLeaves", leaves), ("weatherRadius", weather), ("vignette", vignette), ("improvedTransparency", glass)]);
    lines
}

pub(super) fn is_binding(key: &str) -> bool {
    key.starts_with("key_")
}

/// The value as the game behind `to` reads it, `None` when it has no way to say it.
pub(super) fn for_game(key: &str, value: &str, to: &Reader) -> Option<String> {
    if is_binding(key) {
        return binding(value, to);
    }
    let bare = value.trim_matches('"');
    Some(match key {
        // Quoted since 1.19; an older game takes «"left"» for the right hand.
        "mainHand" | "renderClouds" if to.before((1, 19, 0)) => bare.to_string(),
        "mainHand" | "renderClouds" => format!("\"{bare}\""),
        // Off, minimum and maximum before 1.19.4, a switch after it.
        "ao" if to.before((1, 19, 4)) => match bare {
            "true" => "2".into(),
            "false" => "0".into(),
            _ => bare.to_string(),
        },
        "ao" => match bare {
            "0" => "false".into(),
            "1" | "2" => "true".into(),
            _ => bare.to_string(),
        },
        "lang" => value.to_ascii_lowercase(),
        _ => value.to_string(),
    })
}

/// The value as the shared copy keeps it, the same whichever version wrote it.
pub(super) fn for_shared(key: &str, value: &str) -> Option<String> {
    if is_binding(key) {
        let (name, modifier) = named(value)?;
        return Some(modifier.map(|m| format!("{name}:{m}")).unwrap_or(name));
    }
    for_game(key, value, &Reader::default())
}

/// The same choice under the name another version knows it by.
pub(super) fn same_choice(key: &str, value: &str) -> Vec<(&'static str, String)> {
    let mode = match (key, value.trim_matches('"')) {
        ("graphicsMode", m @ ("0" | "1" | "2")) => m,
        ("fancyGraphics", "false") | ("graphicsPreset", "fast") => "0",
        ("fancyGraphics", "true") | ("graphicsPreset", "fancy") => "1",
        ("graphicsPreset", "fabulous") => "2",
        _ => return vec![],
    };
    [("graphicsMode", mode.to_string()), ("fancyGraphics", (mode != "0").to_string())].into_iter().filter(|(k, _)| *k != key).collect()
}

/// Bindings of the game itself and what they are out of the box.
const GAME_KEYS: &[(&str, &str)] = &[
    ("forward", "w"), ("left", "a"), ("back", "s"), ("right", "d"), ("jump", "space"), ("sneak", "left.shift"),
    ("sprint", "left.control"), ("drop", "q"), ("inventory", "e"), ("chat", "t"), ("playerlist", "tab"),
    ("command", "slash"), ("socialInteractions", "p"), ("screenshot", "f2"), ("togglePerspective", "f5"),
    ("smoothCamera", "unknown"), ("fullscreen", "f11"), ("spectatorOutlines", "unknown"), ("swapOffhand", "f"),
    ("swapHands", "f"), ("saveToolbarActivator", "c"), ("loadToolbarActivator", "x"), ("advancements", "l"),
    ("quickActions", "g"), ("toggleGui", "f1"), ("toggleSpectatorShaderEffects", "f4"), ("hotbar.1", "1"),
    ("hotbar.2", "2"), ("hotbar.3", "3"), ("hotbar.4", "4"), ("hotbar.5", "5"), ("hotbar.6", "6"), ("hotbar.7", "7"),
    ("hotbar.8", "8"), ("hotbar.9", "9"), ("attack", "mouse.left"), ("use", "mouse.right"), ("pickItem", "mouse.middle"),
];

pub(super) fn out_of_the_box(key: &str) -> Option<String> {
    let action = key.strip_prefix("key_key.")?;
    let (_, k) = GAME_KEYS.iter().find(|(a, _)| *a == action)?;
    Some(if k.starts_with("mouse.") { format!("key.{k}") } else { format!("{KEYBOARD}{k}") })
}

/// Graphics keys that are about the player's eyes and screen, not about how heavy the build is.
const PERSONAL: [&str; 3] = ["guiScale", "bobView", "screenEffectScale"];

fn is_graphics(key: &str) -> bool {
    VIDEO_KEYS.contains(&key) && !PERSONAL.contains(&key)
}

/// Where a build made from someone's pack remembers the bindings its author changed.
pub(super) const AUTHOR_KEY: &str = "authorOptions";

/// What a build keeps for itself: neither taken from the other builds nor given to them.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(super) struct Own {
    /// Graphics «Буст FPS» lowered in a build that was already played.
    boost: Vec<String>,
    /// A ready pack: the author's graphics, the mods' bindings, and the game's bindings the author changed.
    author: Option<Vec<String>>,
}

impl Own {
    pub(super) fn of(settings: &Value) -> Own {
        let boosted = settings["fpsBoost"].as_bool().unwrap_or(false);
        let boost = match settings["fpsBoostVideo"].as_object() {
            Some(before) if boosted => before.iter().filter(|(_, was)| was.is_string()).map(|(k, _)| k.clone()).collect(),
            _ => vec![],
        };
        let author = settings[AUTHOR_KEY].as_array().map(|a| a.iter().filter_map(|k| k.as_str().map(String::from)).collect());
        Own { boost, author }
    }

    pub(super) fn keeps(&self, key: &str) -> bool {
        self.boost.iter().any(|k| k == key)
            || self.author.as_ref().is_some_and(|changed| {
                is_graphics(key) || (is_binding(key) && (out_of_the_box(key).is_none() || changed.iter().any(|k| k == key)))
            })
    }
}

/// The game's own bindings that differ from what the game starts with: the author moved them for the pack.
pub(super) fn changed_by_author(rows: &[(String, String)]) -> Vec<String> {
    rows.iter()
        .filter(|(k, v)| match (out_of_the_box(k), named(v)) {
            (Some(usual), Some((now, modifier))) => modifier.is_some() || now != usual,
            _ => false,
        })
        .map(|(k, _)| k.clone())
        .collect()
}

/// The launcher writes nothing but graphics into a new build: any other line is someone's settings.
pub(super) fn someones(rows: &[(String, String)]) -> bool {
    rows.iter().any(|(k, _)| !VIDEO_KEYS.contains(&k.as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// (key, value in the shared copy, version, loader) -> what the game gets, why.
    #[test]
    fn a_value_reaches_a_game_in_the_form_it_reads() {
        let cases = [
            ("key_key.sprint", "key.keyboard.r", "1.21.11", "fabric", Some("key.keyboard.r"), "the usual case"),
            ("key_key.sprint", "key.keyboard.r", "1.12.2", "forge", Some("19"), "names became numbers"),
            ("key_key.attack", "key.mouse.left", "1.7.10", "forge", Some("-100"), "a mouse button"),
            ("key_key.zoom", "key.mouse.4", "1.8.9", "vanilla", Some("-97"), "a side button"),
            ("key_key.sprint", "19", "1.20.1", "fabric", Some("key.keyboard.r"), "a shared copy an old game wrote before this"),
            ("key_key.zoom", "-97", "26.4.1", "fabric", Some("key.mouse.4"), "the side button back"),
            ("key_key.x", "key.keyboard.r:CONTROL", "1.21.1", "neoforge", Some("key.keyboard.r:CONTROL"), "Forge reads its own modifier"),
            ("key_key.x", "key.keyboard.r:CONTROL", "1.21.1", "fabric", None, "any other game stops reading the file at it"),
            ("key_key.x", "key.keyboard.r:NONE", "1.21.1", "fabric", Some("key.keyboard.r"), "no modifier at all"),
            ("key_key.x", "rubbish", "1.21.1", "fabric", None, "an unknown name would cost the rest of the file"),
            ("key_key.x", "scancode.86", "1.12.2", "forge", None, "no number for it"),
            ("key_key.sprint", "key.keyboard.r", "13w16a", "vanilla", Some("19"), "an old snapshot"),
            ("key_key.sprint", "key.keyboard.r", "24w14a", "vanilla", Some("key.keyboard.r"), "a new snapshot"),
            ("mainHand", "\"left\"", "1.12.2", "forge", Some("left"), "quotes read as the right hand"),
            ("mainHand", "left", "1.21.1", "fabric", Some("\"left\""), "and back"),
            ("renderClouds", "\"fast\"", "1.16.5", "forge", Some("fast"), "bare before 1.19"),
            ("renderClouds", "false", "1.21.1", "fabric", Some("\"false\""), "a bare word is no string there"),
            ("ao", "false", "1.12.2", "forge", Some("0"), "a level"),
            ("ao", "2", "1.21.1", "fabric", Some("true"), "a switch"),
            ("lang", "ru_RU", "1.21.1", "fabric", Some("ru_ru"), "a game after 1.11 does not know ru_RU and speaks English"),
            ("fov", "0.5", "1.21.1", "fabric", Some("0.5"), "a plain value"),
        ];
        for (key, value, version, loader, want, why) in cases {
            assert_eq!(for_game(key, value, &Reader::of(version, loader)).as_deref(), want, "{key}={value} for {version} {loader}: {why}");
        }
    }

    #[test]
    fn a_file_with_key_names_says_so() {
        let row = |k: &str, v: &str| (k.to_string(), v.to_string());
        let modern = Reader::of("1.21.11", "fabric");
        let quiet = row("onboardAccessibility", "false");
        let custom = row("graphicsPreset", "\"custom\"");
        let cases = [
            (vec![row("fov", "0.5")], modern, vec![row("version", "99999"), row("fov", "0.5"), quiet.clone(), custom.clone()], "a new build"),
            (vec![row("fov", "0.5")], Reader::of("1.21.1", "fabric"), vec![row("version", "99999"), row("fov", "0.5"), quiet.clone()], "no presets in this game yet"),
            (vec![row("fov", "0.5")], Reader::of("1.16.5", "forge"), vec![row("version", "99999"), row("fov", "0.5")], "nor the question about the narrator"),
            (
                vec![row("graphicsMode", "0"), row("graphicsPreset", "\"fast\""), row("vignette", "true")],
                Reader::of("26.1.1", "fabric"),
                vec![row("version", "99999"), row("graphicsMode", "0"), custom.clone(), row("vignette", "true"), quiet.clone(), row("cutoutLeaves", "false"), row("weatherRadius", "5"), row("improvedTransparency", "false")],
                "a named set would wipe the lines beside it; fast graphics stay fast line by line",
            ),
            (vec![row("version", "4671"), row("fov", "0.5")], modern, vec![row("version", "4671"), row("fov", "0.5")], "the game's own file"),
            (vec![row("version", "1343"), row("key_key.jump", "57")], modern, vec![row("version", "99999"), row("key_key.jump", "key.keyboard.space"), quiet.clone(), custom.clone()], "a 1.12.2 build moved to a new version"),
            (vec![row("fov", "0.5")], Reader::of("1.12.2", "forge"), vec![row("fov", "0.5")], "numbers are what this game reads"),
        ];
        for (mut rows, to, want, why) in cases {
            mark_form(&mut rows, &to);
            assert_eq!(rows, want, "{why}");
        }
    }

    #[test]
    fn every_key_code_comes_back_the_same() {
        for (code, name) in CODES {
            assert_eq!(code_of(&name_of(*code).unwrap()), Some(*code), "{name}");
        }
        for code in -100..=-85 {
            assert_eq!(code_of(&name_of(code).unwrap()), Some(code), "mouse {code}");
        }
        assert_eq!(for_shared("key_key.jump", "57").as_deref(), Some("key.keyboard.space"));
        assert_eq!(for_shared("key_key.jump", "9999"), None);
    }

    #[test]
    fn a_pack_keeps_what_its_author_set_and_nothing_else() {
        let rows: Vec<(String, String)> = [
            ("renderDistance", "8"),
            ("key_key.drop", "key.keyboard.unknown"),
            ("key_key.jump", "key.keyboard.space"),
            ("key_key.quests", "key.keyboard.grave.accent"),
        ]
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        let own = Own::of(&json!({ AUTHOR_KEY: changed_by_author(&rows) }));
        for (key, kept, why) in [
            ("renderDistance", true, "the author chose the distance for this many mods"),
            ("entityShadows", true, "graphics as a whole are the author's"),
            ("guiScale", false, "the player's screen"),
            ("lang", false, "the player's language"),
            ("mouseSensitivity", false, "the player's hand"),
            ("key_key.drop", true, "the author moved it out of the way of a mod"),
            ("key_key.jump", false, "the author left it alone"),
            ("key_key.quests", true, "a binding of a mod"),
        ] {
            assert_eq!(own.keeps(key), kept, "{key}: {why}");
        }
        assert!(!Own::of(&json!({})).keeps("renderDistance"), "the player's own build shares everything");
    }

    #[test]
    fn a_boosted_build_does_not_lower_the_graphics_of_the_others() {
        let own = Own::of(&json!({ "fpsBoost": true, "fpsBoostVideo": { "entityShadows": "true", "particles": null } }));
        assert!(own.keeps("entityShadows"), "the mode lowered it in a build that was already played");
        assert!(!own.keeps("particles"), "a new build had nothing of its own: the player's settings come in");
        assert!(!Own::of(&json!({ "fpsBoost": false, "fpsBoostVideo": { "entityShadows": "true" } })).keeps("entityShadows"));
    }

    #[test]
    fn a_choice_is_known_under_both_names() {
        assert_eq!(same_choice("graphicsMode", "2"), vec![("fancyGraphics", "true".to_string())]);
        assert_eq!(same_choice("fancyGraphics", "false"), vec![("graphicsMode", "0".to_string())]);
        assert_eq!(same_choice("graphicsPreset", "\"custom\""), vec![]);
        assert_eq!(same_choice("graphicsPreset", "\"fast\"").len(), 2);
    }
}
