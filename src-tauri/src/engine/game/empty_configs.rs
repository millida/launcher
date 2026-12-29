//! A power cut or a full disk leaves a config file at zero bytes. Forge and NeoForge read it before the first screen and
//! stop with «ParsingException: Not enough data available», the crash names no mod and the repair finds nothing wrong:
//! one player started a build eleven times in a row (28.12.2026; about twenty people a day). An empty file holds no
//! settings, and the loader writes a fresh one with the defaults.

use crate::engine::profile_dir;
use std::path::Path;

/// Config folders nest a folder or two per mod; deeper trees are data, not settings.
const DEPTH: u32 = 4;

/// Removes the empty `.toml` files under `dir`, links aside, and says how many went.
fn drop_empty_in(dir: &Path, depth: u32) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    let mut gone = 0;
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if kind.is_dir() {
            if depth > 0 {
                gone += drop_empty_in(&path, depth - 1);
            }
        } else if kind.is_file()
            && path.extension().is_some_and(|e| e.eq_ignore_ascii_case("toml"))
            && entry.metadata().is_ok_and(|m| m.len() == 0)
        {
            match std::fs::remove_file(&path) {
                Ok(()) => gone += 1,
                Err(e) => eprintln!("[config] {}: {}", path.display(), e),
            }
        }
    }
    gone
}

/// The settings of the build and of each of its worlds.
fn drop_empty_configs_in(game_dir: &Path) -> usize {
    let worlds = std::fs::read_dir(game_dir.join("saves")).into_iter().flatten().flatten().map(|w| w.path().join("serverconfig"));
    drop_empty_in(&game_dir.join("config"), DEPTH) + worlds.map(|w| drop_empty_in(&w, DEPTH)).sum::<usize>()
}

/// Before Forge or NeoForge starts; Fabric mods read their settings their own way and are left alone.
pub(super) fn drop_empty_configs(profile: &str, loader: &str) -> bool {
    matches!(loader, "forge" | "neoforge") && drop_empty_configs_in(&profile_dir(profile)) > 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(root: &Path, rel: &str, text: &str) {
        let p = root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }

    #[test]
    fn only_empty_toml_settings_go() {
        let root = std::env::temp_dir().join(format!("millida-empty-configs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let empty = ["config/forge-client.toml", "config/create/common.TOML", "saves/Мир/serverconfig/curios-server.toml"];
        // (file, contents, why it stays)
        let kept = [
            ("config/jei-client.toml", "[a]\nb = 1\n", "a real setting"),
            ("config/blank.toml", "\n", "not empty: the loader reads it fine"),
            ("config/mod/state.json", "", "another format: a mod may keep an empty one on purpose"),
            ("saves/Мир/data/x.toml", "", "world data, not settings"),
            ("mods/x.toml", "", "outside the settings"),
        ];
        empty.iter().for_each(|f| put(&root, f, ""));
        kept.iter().for_each(|(f, text, _)| put(&root, f, text));

        assert_eq!(drop_empty_configs_in(&root), empty.len());
        for f in empty {
            assert!(!root.join(f).exists(), "{f} would stop the loader");
        }
        for (f, _, why) in kept {
            assert!(root.join(f).exists(), "{f}: {why}");
        }
        assert_eq!(drop_empty_configs_in(&root), 0, "the second start has nothing to do");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_build_without_settings_or_worlds_is_fine() {
        assert_eq!(drop_empty_configs_in(Path::new("/no/such/build")), 0);
    }

    #[test]
    fn fabric_is_left_alone() {
        assert!(!drop_empty_configs("Test-no-such-profile", "fabric"));
    }
}
