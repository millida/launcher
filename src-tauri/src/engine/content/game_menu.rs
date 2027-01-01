// «Обычное меню Minecraft»: one switch of the launcher for the menu the own mod draws in every build.
// The choice lives in millida-game-menu.json of the launcher data. A build takes it into its own
// config/millida-menu.json right before the start, when no game holds the file, and takes it once: the same
// switch is in the game, and what the player picked there later stays. No network.
use crate::engine::*;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeSet;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const CHOICE_FILE: &str = "millida-game-menu.json";
const MENU_FILE: &str = "millida-menu.json";
/// An older mod reads the switch for the title screen only: the pause and the loading of a world keep the Millida style.
const WHOLE_MENU_SINCE: &str = "0.3.44";

static LOCK: Mutex<()> = Mutex::new(());

/// What the player picked in the launcher. No file: the switch was never touched and no build is changed.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Choice {
    vanilla: bool,
    /// Builds that already have this choice.
    #[serde(default)]
    taken: BTreeSet<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct GameMenu {
    pub vanilla: bool,
    /// The mod the builds get obeys the switch on every screen.
    pub ready: bool,
}

fn choice_file() -> PathBuf {
    data_dir().join(CHOICE_FILE)
}

fn choice_at(file: &Path) -> Option<Choice> {
    serde_json::from_slice(&std::fs::read(file).ok()?).ok()
}

fn menu_file(dir: &Path) -> PathBuf {
    dir.join("config").join(MENU_FILE)
}

/// The settings of the menu in a build, empty when there are none yet. A file that exists and does not open is an
/// error: the music and the background the player picked are in it, and a fresh file would drop them.
fn menu_at(file: &Path) -> Result<Map<String, Value>, String> {
    match std::fs::read(file) {
        Ok(bytes) => Ok(serde_json::from_slice::<Map<String, Value>>(&bytes).unwrap_or_default()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Map::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn vanilla_in(dir: &Path) -> Option<bool> {
    match menu_at(&menu_file(dir)).ok()?.get("menu")?.as_str()? {
        "vanilla" => Some(true),
        "millida" => Some(false),
        _ => None,
    }
}

/// A build deleted and made again under the same name has no `menu` key and takes the choice again.
fn owed(choice: &Choice, profile: &str, dir: &Path) -> bool {
    !choice.taken.contains(profile) || vanilla_in(dir).is_none()
}

/// `joined` tells the mod that the choice is made: without it the first start looks at the two switches of the older
/// versions and may bring back what the player has just turned off.
fn write_menu(dir: &Path, vanilla: bool) -> Result<(), String> {
    let file = menu_file(dir);
    let mut menu = menu_at(&file)?;
    menu.insert("menu".into(), Value::String(if vanilla { "vanilla" } else { "millida" }.into()));
    menu.insert("joined".into(), Value::Bool(true));
    std::fs::create_dir_all(dir.join("config")).map_err(|e| e.to_string())?;
    write_json_atomic(&file, &Value::Object(menu))
}

fn carry_at(file: &Path, profile: &str, dir: &Path) -> Result<bool, String> {
    let Some(mut choice) = choice_at(file) else { return Ok(false) };
    if !owed(&choice, profile, dir) {
        return Ok(false);
    }
    write_menu(dir, choice.vanilla)?;
    choice.taken.insert(profile.to_string());
    write_json_atomic(file, &choice)?;
    Ok(true)
}

/// Called before the start of a build that goes with the own mod. A failure costs the switch, never the launch.
pub(crate) fn carry_game_menu(profile: &str, dir: &Path) {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Err(e) = carry_at(&choice_file(), profile, dir) {
        eprintln!("[game-menu] {profile}: {e}");
    }
}

/// On the first start in a folder the mod sets the graphics it picked for the computer. Over the player's own
/// settings, brought from another build, or a pack author's that was a reset: the setup counts as done.
fn setup_done_in(dir: &Path) -> Result<(), String> {
    let file = menu_file(dir);
    let mut menu = menu_at(&file)?;
    if menu.get("setup").and_then(Value::as_bool) == Some(true) {
        return Ok(());
    }
    menu.insert("setup".into(), Value::Bool(true));
    std::fs::create_dir_all(dir.join("config")).map_err(|e| e.to_string())?;
    write_json_atomic(&file, &Value::Object(menu))
}

/// Called before the start of a build whose settings are already made.
pub(crate) fn skip_first_setup(profile: &str, dir: &Path) {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Err(e) = setup_done_in(dir) {
        eprintln!("[game-menu] {profile}: {e}");
    }
}

fn shown_at(file: &Path, profile: &str, dir: &Path) -> bool {
    match choice_at(file) {
        Some(choice) if owed(&choice, profile, dir) => choice.vanilla,
        _ => vanilla_in(dir).unwrap_or(false),
    }
}

/// What the switch shows: the choice still on its way to the build, or what the build plays with now.
pub fn game_menu(profile: &str) -> GameMenu {
    GameMenu {
        vanilla: shown_at(&choice_file(), profile, &profile_dir(profile)),
        ready: known_mod_at_least(WHOLE_MENU_SINCE),
    }
}

pub fn set_game_menu(vanilla: bool) -> Result<(), String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    write_json_atomic(&choice_file(), &Choice { vanilla, taken: BTreeSet::new() }).map_err(|e| format!("Настройка не сохранилась: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Pc {
        root: PathBuf,
    }

    impl Pc {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!("millida-game-menu-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(&root).unwrap();
            Pc { root }
        }
        fn choice(&self) -> PathBuf {
            self.root.join(CHOICE_FILE)
        }
        fn build(&self, name: &str) -> PathBuf {
            self.root.join(name)
        }
        fn pick(&self, vanilla: bool) {
            write_json_atomic(&self.choice(), &Choice { vanilla, taken: BTreeSet::new() }).unwrap();
        }
        fn start(&self, name: &str) -> bool {
            carry_at(&self.choice(), name, &self.build(name)).unwrap()
        }
        fn put(&self, name: &str, menu: Value) {
            std::fs::create_dir_all(self.build(name).join("config")).unwrap();
            write_json_atomic(&menu_file(&self.build(name)), &menu).unwrap();
        }
        fn has(&self, name: &str) -> Value {
            std::fs::read(menu_file(&self.build(name))).map_or(Value::Null, |b| serde_json::from_slice(&b).unwrap())
        }
        fn shows(&self, name: &str) -> bool {
            shown_at(&self.choice(), name, &self.build(name))
        }
    }

    impl Drop for Pc {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn nobody_who_never_touched_the_switch_gets_a_file() {
        let pc = Pc::new("untouched");
        assert!(!pc.start("a"));
        assert_eq!(pc.has("a"), Value::Null);
        assert!(!pc.shows("a"));
        pc.put("a", json!({ "menu": "vanilla" }));
        assert!(pc.shows("a"), "the player turned it on in the game: the launcher shows the same");
    }

    #[test]
    fn the_choice_reaches_every_build_once_and_keeps_what_else_is_in_the_file() {
        let pc = Pc::new("carry");
        pc.put("old", json!({ "menu": "millida", "music": 0.4, "background": "snow" }));
        pc.pick(true);
        assert!(pc.shows("old"), "the choice shows at once, before the build has it");
        assert!(pc.start("old") && pc.start("new"));
        assert_eq!(pc.has("old"), json!({ "menu": "vanilla", "joined": true, "music": 0.4, "background": "snow" }));
        assert_eq!(pc.has("new"), json!({ "menu": "vanilla", "joined": true }), "no `setup`: the mod still offers the first settings");
        pc.pick(false);
        assert!(pc.start("old"));
        assert_eq!(pc.has("old")["menu"], "millida");
    }

    #[test]
    fn what_the_player_picked_in_the_game_later_stays() {
        let pc = Pc::new("later");
        pc.pick(true);
        assert!(pc.start("a"));
        pc.put("a", json!({ "menu": "millida", "joined": true }));
        assert!(!pc.start("a"), "the build has taken this choice already");
        assert_eq!(pc.has("a")["menu"], "millida");
        assert!(!pc.shows("a"), "and the launcher shows what the build plays with");
    }

    #[test]
    fn a_build_made_again_under_the_same_name_takes_the_choice_again() {
        let pc = Pc::new("again");
        pc.pick(true);
        assert!(pc.start("a"));
        std::fs::remove_dir_all(pc.build("a")).unwrap();
        assert!(pc.start("a"));
        assert_eq!(pc.has("a")["menu"], "vanilla");
    }

    #[test]
    fn a_broken_file_is_replaced_and_one_that_does_not_open_is_left_alone() {
        let pc = Pc::new("broken");
        pc.pick(true);
        std::fs::create_dir_all(pc.build("a").join("config")).unwrap();
        std::fs::write(menu_file(&pc.build("a")), b"{ \"menu\": ").unwrap();
        assert!(pc.start("a"));
        assert_eq!(pc.has("a")["menu"], "vanilla");

        // A folder in the place of the file reads with an error on every system, like a file an antivirus holds.
        std::fs::create_dir_all(menu_file(&pc.build("b"))).unwrap();
        assert!(carry_at(&pc.choice(), "b", &pc.build("b")).is_err());
        assert!(!choice_at(&pc.choice()).unwrap().taken.contains("b"), "the next start tries again");
    }
}
