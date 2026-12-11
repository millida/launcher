// CustomSkinLoader skin mod: puts its jar into mods/ of the modpack (from GitHub, by sha256), so the skin from the Millida wardrobe is visible in the game.
// If the modpack already has another skin mod or the player refused it, the second one is not installed. The refusal is remembered in the file .millida-skip.
// The player's wardrobe lives in the launcher data folder. Only the selected PNGs are copied into the modpack folder.
use crate::engine::*;
use serde_json::Value;

const CSL_JAR: &str = "CustomSkinLoader.jar";
const CSL_DISABLED: &str = "CustomSkinLoader.jar.disabled";
const CSL_OPTOUT: &str = ".millida-skip";
/// The player's own "no skin mod in this build" for the Millida mod. Kept apart
/// from CSL_OPTOUT on purpose: that marker was also written by the launcher on
/// its own (a crashed CustomSkinLoader, or its copy found missing after the
/// Millida mod had replaced it), so builds carry it without the player ever
/// refusing the Millida mod.
const MILLIDA_OPTOUT: &str = ".millida-mod-skip";

pub(crate) fn is_skin_mod_file(name: &str) -> bool {
    name.eq_ignore_ascii_case(CSL_JAR)
}
/// Mods that decide where the player's skin comes from. Two of them in one
/// build patch the same texture path, and a downloaded pack that ships its own
/// one crashed as soon as the launcher added a second.
///
/// Only a texture *source* belongs here. Mods that merely render an existing
/// skin differently — Entity Texture Features and Entity Model Features, which
/// Fabulously Optimized and most optimisation packs ship — fetch nothing, so
/// listing them left every such build without the Millida skin and with no
/// mod to load it.
const SKIN_OWNING_MODS: [&str; 5] = [
    "customskinloader",
    "hdskins",
    "offlineskins",
    "skinrestorer",
    "fabrictailor",
];
/// Skin mods another launcher puts into the game folder itself. TLauncher adds
/// TLSkinCape to every build it runs, and an imported build keeps it: the mod
/// answers for the skin from that launcher's own service by nickname, so the
/// wardrobe here changed nothing, and a nickname renamed there left the player
/// with no skin at all.
const FOREIGN_SKIN_MODS: [&str; 3] = ["tlskincape", "tlskin", "tlauncherskin"];
/// The one build the launcher installs: the jar runs inside the player's JVM,
/// so it is checked against a sum built in, and asking GitHub for the latest
/// release cost a launch three tries of 30 s whenever GitHub was out of reach.
const CSL_PINNED_URL: &str =
    "https://github.com/xfl03/MCCustomSkinLoader/releases/download/v15.0.1/CustomSkinLoader_Universal-15.0.1.jar";
const CSL_PINNED_SHA256: &str = "026d8b38ea93edccd647f60568193e79801a377b7bd4e916dcfc0d5482b767fc";

fn local_skin_dir() -> std::path::PathBuf { data_dir().join("localskin") }

/// Layout the `Legacy` source reads, relative to the build's CustomSkinLoader
/// folder. The loadlist paths and the files the launcher copies must stay in
/// step: a mismatch is silent, the mod simply finds no texture.
const CSL_LOCAL_DIR: &str = "LocalSkin";
const CSL_SKINS_SUB: &str = "skins";
const CSL_CAPES_SUB: &str = "capes";

/// `None` leaves the texture as it is, `Some("")` removes it: changing only the
/// skin must not silently drop a cape the player still wears.
pub fn set_local_skin(skin: Option<String>, cape: Option<String>, slim: bool) -> Result<(), String> {
    let dir = local_skin_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let write_png = |name: &str, b64: &Option<String>| -> Result<(), String> {
        let Some(b) = b64 else { return Ok(()) };
        let p = dir.join(name);
        if b.is_empty() {
            // An empty value means "remove the skin or cape": deletes our own PNG from the launcher wardrobe.
            let _ = std::fs::remove_file(&p);
            return Ok(());
        }
        let raw = b.rsplit(',').next().unwrap_or(b);
        let bytes = b64_decode(raw).ok_or("битый PNG")?;
        if bytes.len() > 2_000_000 || !bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
            return Err("не PNG или слишком большой".into());
        }
        // Writes the PNG skin to the launcher data folder. Before that the PNG signature and the size (up to 2 MB) are checked.
        std::fs::write(&p, &bytes).map_err(|e| e.to_string())
    };
    write_png("skin.png", &skin)?;
    write_png("cape.png", &cape)?;
    write_json_atomic(&dir.join("meta.json"), &serde_json::json!({ "slim": slim }))?;
    Ok(())
}

fn have_local_skin() -> bool { local_skin_dir().join("skin.png").exists() }

pub fn local_slim() -> bool {
    std::fs::read(local_skin_dir().join("meta.json")).ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .map(|v| v["slim"].as_bool().unwrap_or(false))
        .unwrap_or(false)
}

/// Layout expected by the CustomSkinLoader `Local` source:
/// CustomSkinLoader/LocalSkin/{skins,capes}/<nick>.png
fn place_local_skin(build_dir: &std::path::Path, nick: &str) {
    let src = local_skin_dir();
    let ls = build_dir.join("CustomSkinLoader").join(CSL_LOCAL_DIR);
    let safe: String = nick.chars().filter(|c| c.is_alphanumeric() || *c=='_' || *c=='-').collect();
    let safe = if safe.is_empty() { "player".to_string() } else { safe };
    for (sub, file) in [(CSL_SKINS_SUB, "skin.png"), (CSL_CAPES_SUB, "cape.png")] {
        let from = src.join(file);
        let to_dir = ls.join(sub);
        let to = to_dir.join(format!("{}.png", safe));
        if from.exists() {
            std::fs::create_dir_all(&to_dir).ok();
            let _ = std::fs::copy(&from, &to);
        } else {
            // The skin is not needed in the modpack anymore: deletes its copy from CustomSkinLoader/LocalSkin inside the modpack.
            let _ = std::fs::remove_file(&to);
        }
    }
}

/// Texture sources in the order CustomSkinLoader asks them.
///
/// The account goes first and the local copy is only a fallback: with Local
/// ahead of it the game kept showing the skin of the last "Apply" click while
/// the wardrobe, the site and finished Skins orders changed the account one.
/// Mojang answers by nickname, so it is asked only for a Mojang account —
/// otherwise the same name there belongs to a stranger whose skin the player
/// then wears in game.
/// The local copy is a `Legacy` source over `CustomSkinLoader/LocalSkin`: the
/// mod has no `Local` type, and an unknown type is skipped with a line in the
/// log, so the copy the launcher writes never reached the game.
/// `GameProfile` is the only source that reads the texture the server itself
/// attached to a profile, and the mod routes decorative player heads through the
/// same list: without it a case head is looked up by the nickname stored in it
/// and comes back wearing some player's skin instead of its own texture.
fn csl_loadlist(csl_root: Option<&str>, licensed: bool, slim: bool) -> Vec<Value> {
    let mut list = Vec::new();
    if let Some(root) = csl_root {
        list.push(serde_json::json!({ "name": "Millida", "type": "CustomSkinAPI", "root": root }));
    }
    list.push(serde_json::json!({ "name": "GameProfile", "type": "GameProfile" }));
    list.push(serde_json::json!({
        "name": "LocalSkin",
        "type": "Legacy",
        "checkPNG": false,
        "skin": format!("{}/{}/{{USERNAME}}.png", CSL_LOCAL_DIR, CSL_SKINS_SUB),
        "cape": format!("{}/{}/{{USERNAME}}.png", CSL_LOCAL_DIR, CSL_CAPES_SUB),
        "model": if slim { "slim" } else { "default" }
    }));
    if licensed {
        list.push(serde_json::json!({ "name": "Mojang", "type": "MojangAPI" }));
    }
    list
}

fn is_foreign_skin_mod(file_name: &str) -> bool {
    let n = file_name.to_lowercase();
    let flat = n.replace([' ', '-', '_', '[', ']', '(', ')'], "");
    n.ends_with(".jar") && FOREIGN_SKIN_MODS.iter().any(|m| flat.contains(m))
}

/// Renamed, never deleted: the player keeps the file and can put it back, while
/// a loader passes over anything that is not a `.jar`. Returns what was turned
/// off so the launch screen can say why the skin changed hands.
fn disable_foreign_skin_mods(mods: &std::path::Path) -> Vec<String> {
    let mut off = vec![];
    let Ok(rd) = std::fs::read_dir(mods) else { return off };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !is_foreign_skin_mod(&name) {
            continue;
        }
        let mut to = mods.join(format!("{}.disabled", name));
        // An earlier launch may already have parked a copy under that name.
        for n in 2..100 {
            if !to.exists() {
                break;
            }
            to = mods.join(format!("{}.{}.disabled", name, n));
        }
        if !to.exists() && std::fs::rename(e.path(), &to).is_ok() {
            off.push(name);
        }
    }
    off
}

#[derive(PartialEq, Debug)]
enum Absent { Install, Skip, OptOut }

/// What to do when the launcher's own jar is not in `mods/`. Only a build that
/// never had it gets one: a jar the player disabled or deleted used to come back
/// on the very next launch, so a build the mod does not fit crashed again however
/// many times the player took it out.
fn absent_action(switch_on: bool, disabled_copy: bool, installed_before: bool) -> Absent {
    if !switch_on {
        Absent::Skip
    } else if disabled_copy || installed_before {
        Absent::OptOut
    } else {
        Absent::Install
    }
}

/// The pinned CustomSkinLoader 15.0.1 patches SkinManager by bytecode protocol, and the
/// game reworked it in 26.3: «Patch 'customskinloader:skin-manager-patch…' matched protocol
/// 777 but did not modify any bytecode», a crash on every start (TheVazik, 07.12.2026).
/// Such a game gets no CustomSkinLoader from the launcher; the Millida mod shows the skin.
pub fn csl_fits_game(game_version: &str) -> bool {
    let mut parts = game_version.split(['.', '-']);
    let major = parts.next().and_then(|p| p.parse::<u32>().ok());
    let minor = parts.next().and_then(|p| p.parse::<u32>().ok()).unwrap_or(0);
    match major {
        Some(1) | None => true,
        Some(26) => minor < 3,
        Some(_) => false,
    }
}

/// A launcher copy left in a build of such a game from before: it would crash the start.
pub fn drop_unfit_csl(profile: &str) -> bool {
    let jar = profile_dir(profile).join("mods").join(CSL_JAR);
    jar.exists() && std::fs::remove_file(&jar).is_ok()
}

/// Modded profiles only: vanilla has nowhere to load a mod from.
/// `licensed` means the launch runs on a Mojang account: only then may Mojang
/// answer for this nickname — for a Millida or offline account the same name
/// belongs to a stranger there, and the game would show that stranger's skin.
/// Returns the skin mods of other launchers it turned off on the way.
pub async fn ensure_custom_skin_loader(
    profile: &str,
    loader: &str,
    csl_root: Option<&str>,
    nick: &str,
    licensed: bool,
) -> Result<Vec<String>, String> {
    if !matches!(loader, "fabric" | "quilt" | "forge" | "neoforge") {
        return Err("сборка без загрузчика модов".into());
    }
    let dir = profile_dir(profile);
    let mods = dir.join("mods");
    std::fs::create_dir_all(&mods).map_err(|e| e.to_string())?;

    // Before anything else: a mod of another launcher answers for the skin
    // whatever this one installs or writes next.
    let turned_off = if skin_mod_on(profile) { disable_foreign_skin_mods(&mods) } else { vec![] };

    let jar = mods.join(CSL_JAR);
    let other = skin_owning_mod(&mods);
    let present = jar.exists() || other.is_some();
    // The launcher took its own jar out for the Millida mod: that is not the player removing it.
    let replaced = take_csl_replaced(&dir);
    if !present {
        match absent_action(
            skin_mod_on(profile),
            mods.join(CSL_DISABLED).exists() || disabled_csl_in(&mods),
            profile_settings(profile)["skinModInstalled"].as_bool().unwrap_or(false) && !replaced,
        ) {
            Absent::Install => {}
            Absent::Skip => return Ok(turned_off),
            Absent::OptOut => {
                opt_out(profile, b"removed");
                return Ok(turned_off);
            }
        }
    }

    place_local_skin(&dir, nick);

    let cfg_dir = dir.join("CustomSkinLoader");
    std::fs::create_dir_all(&cfg_dir).map_err(|e| e.to_string())?;
    let cfg = serde_json::json!({
        "loadlist": csl_loadlist(csl_root, licensed, local_slim()),
        "enableCape": true,
        "enableDynamicSkull": true,
        "enableTransparentSkin": true,
        "forceLoadAllTextures": true,
        "threadPoolSize": 8,
        // Seconds a profile is kept without asking the sources again.
        "cacheExpiry": 30
    });
    write_json_atomic(&cfg_dir.join("CustomSkinLoader.json"), &cfg)?;

    if jar.exists() {
        return Ok(turned_off);
    }
    // never add a second one: a copy of the same mod is a hard crash on the
    // loader, and a different skin mod fights ours over the same texture
    if let Some(other) = other {
        return if is_csl(&other) { Ok(turned_off) } else {
            Err(format!("в сборке уже есть свой мод скинов ({})", other))
        };
    }
    // Downloads the pinned mod jar into mods/ of the modpack, checked against the sha256 built into the code.
    download_checked(CSL_PINNED_URL, &jar, Some(Sum::Sha256(CSL_PINNED_SHA256)), None).await?;
    // last, and only on a real success: a marker set next to the attempt would
    // make a failed download look like a jar the player deleted
    mark_installed(profile, true);
    Ok(turned_off)
}

/// A mod in the build that already owns the player's skin, ours excluded.
/// Upstream CustomSkinLoader releases always carry a version in the file name,
/// so the bare `CustomSkinLoader.jar` name marks the copy the launcher added.
fn is_csl(file_name: &str) -> bool {
    file_name.to_lowercase().replace([' ', '-', '_'], "").contains("customskinloader")
}

/// A CustomSkinLoader the player switched off, whatever its file name. Only the
/// launcher's own name used to count: a pack's `CustomSkinLoader_Forge-14.x.jar`
/// switched off in the launcher was read as «no skin mod» and the launcher put
/// its own copy in on the next launch (11.11.2026, «I can't remove it»).
fn disabled_csl_in(mods: &std::path::Path) -> bool {
    let Ok(rd) = std::fs::read_dir(mods) else { return false };
    rd.flatten().any(|e| {
        let name = e.file_name().to_string_lossy().to_lowercase();
        name.ends_with(".jar.disabled") && is_csl(&name)
    })
}

/// Any CustomSkinLoader jar the player deletes, the pack's own copy included.
pub fn is_custom_skin_loader_jar(file: &str) -> bool {
    file.to_lowercase().ends_with(".jar") && is_csl(file)
}

/// The player deleted a CustomSkinLoader that is not the launcher's copy: the
/// launcher must not put its own in instead. The Millida mod is not touched;
/// only removing the launcher's own jar says no to it (`note_skin_mod_removed`).
/// Left in the build's CustomSkinLoader folder when the launcher itself removes its jar because the
/// Millida mod answers for the skin. Without it a later launch where the Millida mod was not placed
/// (offline, kill switch, no variant) read «installed before, now missing» as the player's refusal and
/// left the build with no skin mod for good (reports 13.11.2026: no skin and no cape in game).
const CSL_REPLACED: &str = ".millida-replaced";

pub(crate) fn note_csl_replaced(profile_dir: &std::path::Path) {
    let cfg = profile_dir.join("CustomSkinLoader");
    let _ = std::fs::create_dir_all(&cfg);
    let _ = std::fs::write(cfg.join(CSL_REPLACED), b"millida");
}

fn take_csl_replaced(profile_dir: &std::path::Path) -> bool {
    let marker = profile_dir.join("CustomSkinLoader").join(CSL_REPLACED);
    marker.exists() && std::fs::remove_file(&marker).is_ok()
}

pub fn note_csl_removed(profile: &str) {
    opt_out(profile, b"removed");
}

fn skin_owning_mod(mods: &std::path::Path) -> Option<String> {
    let rd = std::fs::read_dir(mods).ok()?;
    for e in rd.flatten() {
        let raw = e.file_name().to_string_lossy().to_string();
        let n = raw.to_lowercase();
        // a disabled file is not loaded, so it collides with nothing
        if !n.ends_with(".jar") || n == CSL_JAR.to_lowercase() { continue }
        let flat = n.replace([' ', '-', '_'], "");
        if SKIN_OWNING_MODS.iter().any(|m| flat.contains(m)) {
            return Some(raw);
        }
    }
    None
}

/// Records an opt-out so the mod is not reinstalled after it crashed the game.
pub fn drop_custom_skin_loader(profile: &str) -> bool {
    let jar = profile_dir(profile).join("mods").join(CSL_JAR);
    if !jar.exists() {
        return false;
    }
    // The skin mod crashed in the game: remove its jar from mods/ of this modpack and remember the refusal.
    let removed = std::fs::remove_file(&jar).is_ok();
    if removed {
        opt_out(profile, b"crash");
    }
    removed
}

/// The single place that turns the injected mod off: the file marker survives a
/// settings file rewritten by an older build, the setting is what the build
/// screen shows, and the install marker must go so a later launch does not read
/// "installed but missing" and opt out a second time.
fn opt_out(profile: &str, why: &[u8]) {
    let cfg = profile_dir(profile).join("CustomSkinLoader");
    let _ = std::fs::create_dir_all(&cfg);
    // Marker "do not install the skin mod again" in the modpack folder.
    let _ = std::fs::write(cfg.join(CSL_OPTOUT), why);
    let mut patch = serde_json::Map::new();
    patch.insert("skinMod".into(), Value::String("off".into()));
    patch.insert("skinModInstalled".into(), Value::Bool(false));
    merge_settings(profile, patch);
}

pub(crate) fn profile_settings(profile: &str) -> Value {
    settings_in(&profile_dir(profile))
}

fn settings_in(dir: &std::path::Path) -> Value {
    std::fs::read(dir.join("millida-settings.json")).ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(Value::Null)
}

pub(crate) fn skin_mod_on(profile: &str) -> bool {
    skin_mod_on_in(&profile_dir(profile))
}

fn skin_mod_on_in(dir: &std::path::Path) -> bool {
    settings_in(dir)["skinMod"].as_str() != Some("off")
        && !dir.join("CustomSkinLoader").join(CSL_OPTOUT).exists()
}

/// The build's skin switch as far as the Millida mod is concerned: only a
/// refusal the player made through the launcher turns it off.
pub(crate) fn millida_mod_on(profile: &str) -> bool {
    millida_mod_on_in(&profile_dir(profile))
}

/// Only the launcher writes the marker, and always with the reason (`off` or `removed`). An empty
/// or unknown one was left by hand while testing a build (09.12.2026: an empty marker from 30.11 kept
/// the mod out of the owner's build for good, and a stale hand-dropped jar loaded instead).
fn millida_mod_on_in(dir: &std::path::Path) -> bool {
    match std::fs::read(dir.join(MILLIDA_OPTOUT)) {
        Ok(why) => !matches!(why.trim_ascii(), b"off" | b"removed"),
        Err(_) => true,
    }
}

fn player_opt_out(profile: &str, why: &[u8]) {
    opt_out(profile, why);
    let _ = std::fs::write(profile_dir(profile).join(MILLIDA_OPTOUT), why);
}

fn mark_installed(profile: &str, installed: bool) {
    let mut patch = serde_json::Map::new();
    patch.insert("skinModInstalled".into(), Value::Bool(installed));
    merge_settings(profile, patch);
}

/// The file name the launcher gives its own copy, so the mods list can tell
/// removing it apart from removing a mod the build brought itself.
pub fn is_injected_skin_mod(file: &str) -> bool { file.eq_ignore_ascii_case(CSL_JAR) || is_millida_mod_file(file) }

/// Called when a pack install wipes `mods/`: the jar it removed was not taken
/// out by the player, so the next launch must not read that as an opt-out.
pub fn forget_skin_mod_install(profile: &str) {
    mark_installed(profile, false);
}

/// The player took our jar out of `mods/` through the launcher. Every earlier
/// version put it straight back on the next launch, which is how a build that
/// the mod does not fit kept crashing after the player had already fixed it.
pub fn note_skin_mod_removed(profile: &str) {
    player_opt_out(profile, b"removed");
}

/// Why the mod is off for this build, as the marker records it: `crash` and
/// `removed` are decisions the launcher made on its own, and a player reading
/// only "выключен" has no way to tell those from a switch they flipped
/// themselves.
pub fn skin_mod_off_reason(profile: &str) -> Option<String> {
    std::fs::read(profile_dir(profile).join("CustomSkinLoader").join(CSL_OPTOUT))
        .ok()
        .map(|b| String::from_utf8_lossy(&b).trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn skin_mod_state(profile: &str) -> Value {
    let mods = profile_dir(profile).join("mods");
    serde_json::json!({
        "on": skin_mod_on(profile),
        "present": mods.join(CSL_JAR).exists(),
        "conflict": skin_owning_mod(&mods),
        "offReason": skin_mod_off_reason(profile),
        "quarantine": quarantined_mod_version(profile),
        "millidaOn": millida_mod_on(profile)
    })
}

/// Turning it back on clears the opt-out; turning it off takes the jar out now,
/// so the build screen and `mods/` never disagree.
pub fn set_skin_mod(profile: &str, on: bool) -> Result<Value, String> {
    if on {
        // The player turned the skin mod back on: remove the refusal marker.
        let _ = std::fs::remove_file(profile_dir(profile).join("CustomSkinLoader").join(CSL_OPTOUT));
        let _ = std::fs::remove_file(profile_dir(profile).join(MILLIDA_OPTOUT));
        let mut patch = serde_json::Map::new();
        patch.insert("skinMod".into(), Value::String("auto".into()));
        merge_settings(profile, patch);
    } else {
        let jar = profile_dir(profile).join("mods").join(CSL_JAR);
        if jar.exists() {
            // The player turned the skin mod off: remove its jar from mods/ of this modpack.
            std::fs::remove_file(&jar)
                .map_err(|e| format!("Не удалось убрать мод скинов: {} — закрой игру и попробуй ещё раз", e))?;
        }
        player_opt_out(profile, b"off");
    }
    Ok(skin_mod_state(profile))
}

pub fn want_in_game_skins(csl_root: Option<&str>) -> bool {
    have_local_skin() || csl_root.is_some()
}

/// Why the skin the player just applied will not show up on this launch.
///
/// A vanilla profile has nowhere to load a skin mod from, so its only source is
/// the session: with no account the game asks nobody and draws Steve. The
/// wardrobe screen answers "applied" either way, and the player finds an empty
/// skin in their own single-player world with nothing telling them why
/// (UltraMatrix, 15.08.2026). Modded builds are not warned about: the mod
/// carries the local copy even offline.
pub fn in_game_skin_blocker(loader: &str, online: bool, want_skin: bool) -> Option<&'static str> {
    if !want_skin || online {
        return None;
    }
    if matches!(loader, "fabric" | "quilt" | "forge" | "neoforge") {
        return None;
    }
    Some(
        "Скин в этой игре виден не будет: ванильная сборка берёт его только из аккаунта. \
         Войди аккаунтом Millida или лицензией — либо играй на сборке с модами.",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pinned_csl_is_not_put_into_games_it_cannot_patch() {
        for (v, fits) in [("1.21.11", true), ("1.20.1", true), ("26.1.1", true), ("26.2", true), ("26.3", false), ("26.3.1", false), ("27.1", false), ("b1.7.3", true)] {
            assert_eq!(csl_fits_game(v), fits, "{v}");
        }
    }

    /// A pack's own CustomSkinLoader switched off or deleted by the player is a
    /// «no» like the launcher's copy, whatever the file is called.
    #[test]
    fn any_custom_skin_loader_the_player_turned_off_counts() {
        let dir = std::env::temp_dir().join(format!("millida-csl-off-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!disabled_csl_in(&dir));
        std::fs::write(dir.join("CustomSkinLoader_Forge-14.20.jar.disabled"), b"x").unwrap();
        assert!(disabled_csl_in(&dir), "выключенная копия сборки — отказ игрока");
        assert!(is_custom_skin_loader_jar("CustomSkinLoader_Forge-14.20.jar"));
        assert!(is_custom_skin_loader_jar("customskinloader-fabric-15.0.jar"));
        assert!(!is_custom_skin_loader_jar("sodium-0.6.jar"));
        assert!(!is_custom_skin_loader_jar("CustomSkinLoader_Forge-14.20.jar.disabled"), "выключенный файл удалением не считается");
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn names(list: &[Value]) -> Vec<String> {
        list.iter().map(|s| s["name"].as_str().unwrap_or("").to_string()).collect()
    }

    fn source(list: &[Value], name: &str) -> Value {
        list.iter().find(|s| s["name"] == name).cloned().unwrap_or(Value::Null)
    }

    /// file name                                    | verdict | why it is pinned
    /// CustomSkinLoader_Fabric-15.0.1.jar           | owns    | a second copy is a hard crash
    /// HDSkins-1.20.jar                             | owns    | its own skin service
    /// fabrictailor-2.1.jar                         | owns    | replaces the skin from the client
    /// entity_texture_features-7.1.1-26.2-fabric.jar| renders | Fabulously Optimized ships it
    /// entity_model_features-3.2.6-26.2-fabric.jar  | renders | same author, models only
    /// sodium-fabric-0.6.jar                        | other   | nothing to do with skins
    /// CustomSkinLoader.jar                         | ours    | never a conflict with itself
    #[test]
    fn only_a_texture_source_blocks_the_skin_mod() {
        let mods = std::env::temp_dir().join(format!("millida-owning-skin-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&mods);
        std::fs::create_dir_all(&mods).unwrap();
        let owning = [
            "CustomSkinLoader_Fabric-15.0.1.jar",
            "HDSkins-1.20.jar",
            "fabrictailor-2.1.jar",
        ];
        let harmless = [
            "entity_texture_features-7.1.1-26.2-fabric.jar",
            "entity_model_features-3.2.6-26.2-fabric.jar",
            "sodium-fabric-0.6.jar",
            CSL_JAR,
        ];
        for f in harmless {
            std::fs::write(mods.join(f), b"x").unwrap();
        }
        assert!(
            skin_owning_mod(&mods).is_none(),
            "мод, который только рисует скин, не должен запрещать установку загрузчика скинов: \
             так Fabulously Optimized и все сборки с Entity Texture Features остались без скина Millida"
        );
        for f in owning {
            std::fs::write(mods.join(f), b"x").unwrap();
            assert_eq!(
                skin_owning_mod(&mods).as_deref(),
                Some(f),
                "{f} сам решает, откуда берётся скин — второй такой мод ломает сборку",
            );
            std::fs::remove_file(mods.join(f)).unwrap();
        }
        let _ = std::fs::remove_dir_all(&mods);
    }

    /// file name                  | verdict | why it is pinned
    /// TLSkinCape.jar             | foreign | TLauncher's own skin mod
    /// [1.12.2]TLSkinCape-1.2.jar | foreign | the same mod as a pack names it
    /// CustomSkinLoader.jar       | ours    | the launcher's own copy
    /// tlskincape.jar.disabled    | left    | already parked, no longer loaded
    /// betterskins.jar            | other   | not from another launcher
    #[test]
    fn skin_mods_of_other_launchers_are_recognised() {
        assert!(is_foreign_skin_mod("TLSkinCape.jar"));
        assert!(is_foreign_skin_mod("[1.12.2]TLSkinCape-1.2.jar"));
        assert!(!is_foreign_skin_mod("CustomSkinLoader.jar"));
        assert!(!is_foreign_skin_mod("tlskincape.jar.disabled"), "выключенный мод трогать второй раз незачем");
        assert!(!is_foreign_skin_mod("betterskins.jar"));
    }

    /// A build imported from TLauncher keeps that launcher's skin mod, and it
    /// answers for the skin ahead of anything the wardrobe here sets — the player
    /// then cannot change the skin in either launcher.
    #[test]
    fn foreign_skin_mod_is_parked_not_deleted() {
        let mods = std::env::temp_dir().join(format!("millida-foreign-skin-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&mods);
        std::fs::create_dir_all(&mods).unwrap();
        std::fs::write(mods.join("TLSkinCape.jar"), b"tl").unwrap();
        std::fs::write(mods.join("TLSkinCape.jar.disabled"), b"old").unwrap();
        std::fs::write(mods.join("JourneyMap.jar"), b"map").unwrap();

        let off = disable_foreign_skin_mods(&mods);

        assert_eq!(off, vec!["TLSkinCape.jar".to_string()], "игрок должен узнать, что мод выключен");
        assert!(!mods.join("TLSkinCape.jar").exists(), "иначе скин по-прежнему берётся из чужого лаунчера");
        assert_eq!(std::fs::read(mods.join("TLSkinCape.jar.2.disabled")).unwrap(), b"tl", "файл сохранён, а не удалён");
        assert_eq!(std::fs::read(mods.join("TLSkinCape.jar.disabled")).unwrap(), b"old", "ранее выключенную копию не затираем");
        assert!(mods.join("JourneyMap.jar").exists(), "остальные моды сборки не трогаем");
        let _ = std::fs::remove_dir_all(&mods);
    }

    /// account   | licensed | expected order
    /// Millida   | no       | Millida, GameProfile, Local — Mojang answers by nickname
    /// offline   | no       | GameProfile, Local — nothing else knows this player
    /// Mojang    | yes      | GameProfile, Local, Mojang — the licence is the player's own
    #[test]
    fn loadlist_order_puts_account_first_and_mojang_only_for_a_licence() {
        assert_eq!(
            names(&csl_loadlist(Some("https://api/yggdrasil/csl/"), false, false)),
            ["Millida", "GameProfile", "LocalSkin"],
            "аккаунт Millida обязан опрашиваться раньше локальной копии, иначе в игре остаётся скин с прошлого «Применить»"
        );
        assert_eq!(
            names(&csl_loadlist(None, false, false)),
            ["GameProfile", "LocalSkin"],
            "без лицензии Mojang спрашивать нельзя: этот ник там принадлежит постороннему игроку"
        );
        assert_eq!(
            names(&csl_loadlist(None, true, false)),
            ["GameProfile", "LocalSkin", "Mojang"],
            "на лицензии Mojang — законный источник скина"
        );
    }

    /// Decorative heads (cases, crates, decorations) carry their texture in the
    /// profile the server sends. The mod resolves them through this same list, so
    /// without `GameProfile` the head is looked up by the nickname stored in it
    /// and shows a stranger's skin — the licence made it worse, not better,
    /// because Mojang answers for far more nicknames than our own API does.
    #[test]
    fn server_supplied_textures_have_a_source_and_it_outranks_every_nickname_lookup() {
        for licensed in [false, true] {
            let list = csl_loadlist(Some("https://api/yggdrasil/csl/"), licensed, false);
            let n = names(&list);
            let gp = n.iter().position(|x| x == "GameProfile").expect(
                "без источника GameProfile головы-кейсы теряют свою текстуру и ищутся по нику",
            );
            assert_eq!(
                source(&list, "GameProfile")["type"], "GameProfile",
                "тип обязан быть из реализованных модом, иначе источник молча выкидывается"
            );
            for by_nick in ["LocalSkin", "Mojang"] {
                if let Some(i) = n.iter().position(|x| x == by_nick) {
                    assert!(
                        gp < i,
                        "{} ищет по нику и обязан спрашиваться после текстуры, которую прислал сервер",
                        by_nick
                    );
                }
            }
        }
    }

    /// The mod knows no `Local` type: it logged "Type 'Local' is not defined."
    /// and dropped the source, so the catalog skin never showed up in game.
    #[test]
    fn local_source_uses_a_type_the_mod_implements_and_the_paths_it_is_given() {
        let local = source(&csl_loadlist(None, false, false), "LocalSkin");
        assert_eq!(local["type"], "Legacy", "тип обязан быть из реализованных модом, иначе источник молча выкидывается");
        assert_eq!(
            local["skin"], "LocalSkin/skins/{USERNAME}.png",
            "путь скина обязан совпадать с тем, куда кладёт файл place_local_skin"
        );
        assert_eq!(local["cape"], "LocalSkin/capes/{USERNAME}.png");
    }

    /// switch | disabled copy | installed before | verdict
    /// on     | no            | no               | Install — a build that never had it
    /// on     | no            | yes              | OptOut  — the player deleted the jar
    /// on     | yes           | no               | OptOut  — the player disabled the jar
    /// off    | any           | any              | Skip    — already opted out
    #[test]
    fn a_jar_the_player_took_out_is_never_downloaded_again() {
        assert_eq!(absent_action(true, false, false), Absent::Install);
        assert_eq!(
            absent_action(true, false, true),
            Absent::OptOut,
            "мод уже ставили и его нет — игрок удалил его сам, вернуть его значит снова уронить сборку"
        );
        assert_eq!(
            absent_action(true, true, false),
            Absent::OptOut,
            "выключенная копия в mods/ — это отказ игрока, а не повод скачать вторую"
        );
        assert_eq!(absent_action(false, false, false), Absent::Skip);
        assert_eq!(absent_action(false, true, true), Absent::Skip);
    }

    /// file switched or deleted in the mods list -> recorded as the build's opt-out
    #[test]
    fn the_mods_list_opt_out_covers_the_millida_mod() {
        let cases: [(&str, bool, &str); 5] = [
            ("CustomSkinLoader.jar", true, "the copy of CustomSkinLoader the launcher adds"),
            ("millida-mod-fabric-1.21.1-0.4.2.jar", true, "17.10: the Millida mod switched off in the list came back on every launch and broke a custom eye-animation skin mod"),
            ("millida-mod-forge-1.20.1-0.4.2.jar", true, "every loader variant of our mod is the same opt-out"),
            ("CustomSkinLoader_Fabric-14.20.jar", false, "a skin mod the build brought itself is the player's own, not ours to track"),
            ("sodium-fabric-0.6.0.jar", false, "an ordinary mod switched off says nothing about skins"),
        ];
        for (file, want, why) in cases {
            assert_eq!(is_injected_skin_mod(file), want, "{file}: {why}");
        }
    }

    /// build folder state -> whether the launcher may put its skin mod (the Millida mod included) into it
    #[test]
    fn the_build_skin_switch_is_read_from_the_settings_and_the_marker() {
        let root = std::env::temp_dir().join(format!("millida-build-skin-switch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let cases: [(&str, Option<&str>, bool, bool, &str); 5] = [
            ("fresh", None, false, true, "an untouched build gets the mod by itself"),
            ("auto", Some(r#"{"skinMod":"auto"}"#), false, true, "switched back on in the build settings"),
            ("off", Some(r#"{"skinMod":"off"}"#), false, false, "17.10: switched off in the build settings, yet the Millida mod was downloaded again"),
            ("marker", Some(r#"{"name":"x"}"#), true, false, "settings rewritten by an older build: the marker alone keeps the opt-out"),
            ("broken", Some("{"), true, false, "an unreadable settings file must not undo the marker"),
        ];
        for (name, settings, marker, want, why) in cases {
            let dir = root.join(name);
            std::fs::create_dir_all(dir.join("CustomSkinLoader")).unwrap();
            if let Some(s) = settings {
                std::fs::write(dir.join("millida-settings.json"), s).unwrap();
            }
            if marker {
                std::fs::write(dir.join("CustomSkinLoader").join(CSL_OPTOUT), b"off").unwrap();
            }
            assert_eq!(skin_mod_on_in(&dir), want, "{name}: {why}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_jar_the_launcher_replaced_is_not_the_players_refusal() {
        let root = std::env::temp_dir().join(format!("millida-csl-replaced-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        assert!(!take_csl_replaced(&root), "no marker: nothing was replaced");
        note_csl_replaced(&root);
        assert!(take_csl_replaced(&root), "the launcher's own removal is remembered");
        assert!(!take_csl_replaced(&root), "and read once");
        // installed_before is read as «installed and not replaced by the launcher».
        assert_eq!(absent_action(true, false, false), Absent::Install, "a replaced jar comes back when the Millida mod is not there");
        assert_eq!(absent_action(true, false, true), Absent::OptOut, "a jar the player removed stays out");
        let _ = std::fs::remove_dir_all(&root);
    }

    /// build folder state -> whether the Millida mod is still placed into the build
    #[test]
    fn only_the_players_refusal_keeps_the_millida_mod_out() {
        let root = std::env::temp_dir().join(format!("millida-mod-switch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        type Case = (&'static str, Option<&'static str>, Option<&'static str>, Option<&'static str>, bool, &'static str);
        let cases: [Case; 7] = [
            ("fresh", None, None, None, true, "an untouched build gets the mod"),
            ("csl-removed", Some(r#"{"skinMod":"off","skinModInstalled":false}"#), Some("removed"), None, true, "18.10: the launcher wrote this itself when the Millida mod had replaced its CustomSkinLoader copy; after 2.0.232 such builds lost Millida skins on every server"),
            ("csl-crash", Some(r#"{"skinMod":"off"}"#), Some("crash"), None, true, "CustomSkinLoader crashing the game says nothing about the Millida mod"),
            ("csl-off-legacy", Some(r#"{"skinMod":"off"}"#), Some("off"), None, true, "an old switch that only ever controlled CustomSkinLoader"),
            ("player-off", Some(r#"{"skinMod":"off"}"#), Some("off"), Some("off"), false, "17.10: switched off by the player in the build settings or the mods list stays off"),
            ("player-removed", None, None, Some("removed"), false, "the player deleted the Millida jar from the mods list, even if an older build rewrote the settings"),
            ("hand-empty", None, None, Some(""), true, "09.12: an empty marker left by hand while testing is not the player's refusal"),
        ];
        for (name, settings, csl_marker, mod_marker, want, why) in cases {
            let dir = root.join(name);
            std::fs::create_dir_all(dir.join("CustomSkinLoader")).unwrap();
            if let Some(s) = settings {
                std::fs::write(dir.join("millida-settings.json"), s).unwrap();
            }
            if let Some(m) = csl_marker {
                std::fs::write(dir.join("CustomSkinLoader").join(CSL_OPTOUT), m).unwrap();
            }
            if let Some(m) = mod_marker {
                std::fs::write(dir.join(MILLIDA_OPTOUT), m).unwrap();
            }
            assert_eq!(millida_mod_on_in(&dir), want, "{name}: {why}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    /// loader  | online | скин выбран | вердикт
    /// vanilla | нет    | да          | предупредить — грузить скин неоткуда
    /// vanilla | да     | да          | молчим: скин придёт из аккаунта (Yggdrasil/лицензия)
    /// fabric  | нет    | да          | молчим: мод берёт локальную копию и в офлайне
    /// vanilla | нет    | нет         | молчим: скина никто и не ставил
    #[test]
    fn a_vanilla_offline_launch_says_the_skin_will_not_show() {
        assert!(
            in_game_skin_blocker("vanilla", false, true).is_some(),
            "ваниль без аккаунта не может показать скин, и молчать об этом значит обещать несделанное",
        );
        assert_eq!(in_game_skin_blocker("vanilla", true, true), None);
        assert_eq!(in_game_skin_blocker("fabric", false, true), None);
        assert_eq!(in_game_skin_blocker("vanilla", false, false), None);
    }

    #[test]
    fn a_build_with_its_own_skin_mod_is_left_alone() {
        let dir = std::env::temp_dir().join("millida-csl-conflict-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let touch = |n: &str| std::fs::write(dir.join(n), b"x").unwrap();

        touch("sodium-fabric-0.5.jar");
        touch("readme.txt");
        assert_eq!(skin_owning_mod(&dir), None, "обычные моды сборки не мешают скинам");

        touch("HDSkins-1.20.jar");
        assert_eq!(
            skin_owning_mod(&dir).as_deref(),
            Some("HDSkins-1.20.jar"),
            "второй мод скинов дерётся с нашим за ту же текстуру — свой ставить нельзя"
        );

        std::fs::remove_file(dir.join("HDSkins-1.20.jar")).unwrap();
        touch("CustomSkinLoader_Fabric-15.0.1.jar");
        let own = skin_owning_mod(&dir).unwrap();
        assert!(is_csl(&own), "чужая копия того же мода узнаётся и второй экземпляр не ставится");
        assert!(!is_csl("sodium-fabric-0.5.jar"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn loadlist_passes_the_arm_model_to_the_local_source() {
        let slim = source(&csl_loadlist(None, false, true), "LocalSkin");
        assert_eq!(slim["model"], "slim", "тонкие руки должны доехать до мода, иначе руки в игре толстые");
        let classic = source(&csl_loadlist(None, false, false), "LocalSkin");
        assert_eq!(classic["model"], "default");
    }
}
