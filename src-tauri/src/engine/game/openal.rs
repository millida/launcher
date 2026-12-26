// The sound library of Minecraft 1.20.2–1.21.11 on Windows.
//
// LWJGL 3.3.2 and 3.3.3 carry OpenAL Soft 1.23.0 and 1.23.1. That build calls abort() in the middle of
// a game: the process ends with 0xC0000409 (`int 29h` inside OpenAL.dll), with no crash report and no
// hs_err, so nothing in the log says why. Thirty days of launches, December 2026, silent aborts per
// 1000: 1.0 with OpenAL 1.21.1 (1.20.1), 45.6 with 1.23.0 (1.20.2–1.20.4), 9.2 with 1.23.1
// (1.20.5–1.21.11, 6.8 % of their players), 1.3 with 1.25 (26.x). 1.20.1 and 1.20.4 run on the same
// Java, so it is the library and not the JVM.
//
// The natives jar alone moves to the one Mojang ships with 26.3: the C interface of OpenAL is the same,
// the Java classes of LWJGL stay as the version asks for them.
use crate::engine::*;
use serde_json::{json, Value};
use std::path::Path;

const WINDOWS_X64: bool = cfg!(all(target_os = "windows", target_arch = "x86_64"));

const ABORTING: [&str; 2] =
    ["org.lwjgl:lwjgl-openal:3.3.2:natives-windows", "org.lwjgl:lwjgl-openal:3.3.3:natives-windows"];

const STEADY_NAME: &str = "org.lwjgl:lwjgl-openal:3.4.3:natives-windows";
const STEADY_REL: &str = "org/lwjgl/lwjgl-openal/3.4.3/lwjgl-openal-3.4.3-natives-windows.jar";
const STEADY_URL: &str =
    "https://libraries.minecraft.net/org/lwjgl/lwjgl-openal/3.4.3/lwjgl-openal-3.4.3-natives-windows.jar";
const STEADY_SHA1: &str = "097c14cc0c264d64e4200fc319d86f559f8a6931";
const STEADY_SIZE: u64 = 992_735;

#[derive(Debug, PartialEq)]
enum Sound {
    /// Nothing to change: another version, or a description without this library.
    Fine,
    Steady(Vec<Value>),
    /// The version is already installed with the old jar and the new one is not here yet. The game
    /// starts as it is: a player without a network must not lose a launch to this.
    Later,
}

fn plan(libs: &[Value], on_disk: impl Fn(&str, Option<u64>) -> bool) -> Sound {
    let aborting = |lib: &Value| lib["name"].as_str().is_some_and(|n| ABORTING.contains(&n));
    let Some(old) = libs.iter().find(|l| aborting(l)) else { return Sound::Fine };
    let old_art = &old["downloads"]["artifact"];
    let installed = old_art["path"].as_str().is_some_and(|rel| on_disk(rel, old_art["size"].as_u64()));
    if installed && !on_disk(STEADY_REL, Some(STEADY_SIZE)) {
        return Sound::Later;
    }
    Sound::Steady(
        libs.iter()
            .map(|lib| {
                if !aborting(lib) {
                    return lib.clone();
                }
                let mut steady = lib.clone();
                steady["name"] = json!(STEADY_NAME);
                steady["downloads"] = json!({ "artifact": {
                    "path": STEADY_REL, "url": STEADY_URL, "sha1": STEADY_SHA1, "size": STEADY_SIZE,
                } });
                steady
            })
            .collect(),
    )
}

/// Whether the version of the game carries the library that ends it, on a system where it does.
pub(crate) fn concerns(libs: &[Value]) -> bool {
    WINDOWS_X64 && libs.iter().any(|l| l["name"].as_str().is_some_and(|n| ABORTING.contains(&n)))
}

/// The game about to start has the steady library in place of its own (26.3 has it by itself).
pub(crate) fn swapped_in(classpath: &[std::path::PathBuf], mc: &str) -> bool {
    let steady = STEADY_REL.rsplit('/').next();
    mc.starts_with("1.") && classpath.iter().any(|jar| jar.file_name().and_then(|n| n.to_str()) == steady)
}

/// The libraries of a version with the sound library that does not end the game. A version that was
/// installed before gets the jar in the background and starts with it from the next launch.
pub(crate) fn steady_libraries(libs: Vec<Value>, libs_root: &Path) -> Vec<Value> {
    if !WINDOWS_X64 {
        return libs;
    }
    let on_disk = |rel: &str, size: Option<u64>| {
        safe_join(libs_root, rel)
            .ok()
            .and_then(|p| std::fs::metadata(p).ok())
            .is_some_and(|m| m.is_file() && size.is_none_or(|s| m.len() == s))
    };
    match plan(&libs, on_disk) {
        Sound::Fine => libs,
        Sound::Steady(steady) => steady,
        Sound::Later => {
            if let Ok(dest) = safe_join(libs_root, STEADY_REL) {
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = download_verify(STEADY_URL, &dest, Some(STEADY_SHA1), Some(STEADY_SIZE)).await {
                        eprintln!("[openal] steady sound library: {}", e);
                    }
                });
            }
            libs
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lib(name: &str, rel: &str, size: u64) -> Value {
        json!({
            "name": name,
            "downloads": { "artifact": { "path": rel, "url": format!("https://libraries.minecraft.net/{rel}"), "sha1": "0", "size": size } },
            "rules": [{ "action": "allow", "os": { "name": "windows" } }],
        })
    }

    const OLD_REL: &str = "org/lwjgl/lwjgl-openal/3.3.3/lwjgl-openal-3.3.3-natives-windows.jar";

    fn of_1_21() -> Vec<Value> {
        vec![
            lib("org.lwjgl:lwjgl-openal:3.3.3", "org/lwjgl/lwjgl-openal/3.3.3/lwjgl-openal-3.3.3.jar", 1),
            lib("org.lwjgl:lwjgl-openal:3.3.3:natives-windows", OLD_REL, 698_720),
            lib("org.lwjgl:lwjgl-openal:3.3.3:natives-windows-x86", "org/lwjgl/x86.jar", 2),
            lib("org.lwjgl:lwjgl-glfw:3.3.3:natives-windows", "org/lwjgl/glfw.jar", 3),
        ]
    }

    #[test]
    fn a_new_install_takes_the_steady_natives_and_nothing_else_moves() {
        let libs = of_1_21();
        let Sound::Steady(out) = plan(&libs, |_, _| false) else { panic!("1.21 needs the other build") };
        assert_eq!(out.len(), libs.len());
        assert_eq!(out[1]["name"], STEADY_NAME);
        assert_eq!(out[1]["downloads"]["artifact"]["path"], STEADY_REL);
        assert_eq!(out[1]["downloads"]["artifact"]["sha1"], STEADY_SHA1);
        assert_eq!(out[1]["rules"], libs[1]["rules"], "the rules of the entry stay");
        for i in [0, 2, 3] {
            assert_eq!(out[i], libs[i], "only the 64-bit natives of the sound library move");
        }
    }

    #[test]
    fn an_installed_version_starts_as_it_is_until_the_new_jar_is_here() {
        let libs = of_1_21();
        assert_eq!(plan(&libs, |rel, _| rel == OLD_REL), Sound::Later, "a launch without a network still starts");
        assert!(matches!(plan(&libs, |_, _| true), Sound::Steady(_)), "both jars here: the steady one plays");
        assert!(matches!(plan(&libs, |rel, _| rel == STEADY_REL), Sound::Steady(_)), "26.3 brought it already");
    }

    #[test]
    fn the_statistics_tell_a_swapped_library_from_the_one_26_3_brings() {
        let jars = |name: &str| vec![std::path::PathBuf::from("libraries").join(name)];
        assert!(swapped_in(&jars("lwjgl-openal-3.4.3-natives-windows.jar"), "1.21.11"));
        assert!(!swapped_in(&jars("lwjgl-openal-3.4.3-natives-windows.jar"), "26.3"));
        assert!(!swapped_in(&jars("lwjgl-openal-3.3.3-natives-windows.jar"), "1.21.11"));
    }

    #[test]
    fn versions_with_a_sound_library_that_works_are_left_alone() {
        for v in ["3.3.1", "3.4.1", "3.4.3", "3.4.3-mojang"] {
            let libs = vec![lib(&format!("org.lwjgl:lwjgl-openal:{v}:natives-windows"), "a.jar", 1)];
            assert_eq!(plan(&libs, |_, _| false), Sound::Fine, "{v}");
        }
        let java17 = vec![lib("org.lwjgl:lwjgl-openal:3.3.2:natives-windows", "b.jar", 1)];
        assert!(matches!(plan(&java17, |_, _| false), Sound::Steady(_)), "1.20.2–1.20.4 fall the most");
    }
}
