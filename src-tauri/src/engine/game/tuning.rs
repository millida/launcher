// Picks memory and JVM flags for the computer and the modpack, with the reasons. Downloads and runs nothing.
//! Memory and JVM flags picked for the machine and the build, with the reasons
//! spelled out. The most common crash a new player hits is a hundred mods
//! running in the two gigabytes some guide told them to set.

use serde::Serialize;

use crate::engine::{content_dir, data_dir, profile_dir, SHARED_DIRS};

/// GC settings shared by auto-tuning and the FPS boost mode, so the two can
/// never drift into two different profiles for the same JVM.
pub const GC_FLAGS: &[&str] = &[
    "-XX:+UseG1GC",
    "-XX:+ParallelRefProcEnabled",
    "-XX:MaxGCPauseMillis=50",
    "-XX:+UnlockExperimentalVMOptions",
    "-XX:+DisableExplicitGC",
    "-XX:G1NewSizePercent=30",
    "-XX:G1MaxNewSizePercent=40",
    "-XX:G1HeapRegionSize=8M",
    "-XX:G1ReservePercent=20",
    "-XX:G1HeapWastePercent=5",
    "-XX:G1MixedGCCountTarget=4",
    "-XX:InitiatingHeapOccupancyPercent=15",
    "-XX:G1MixedGCLiveThresholdPercent=90",
    "-XX:G1RSetUpdatingPauseTimePercent=5",
    "-XX:SurvivorRatio=32",
    "-XX:+PerfDisableSharedMem",
    "-XX:MaxTenuringThreshold=1",
];

/// Reserves the whole heap up front: steadier frame times, a slower first
/// launch and a machine that must actually have the memory. That trade is for
/// the explicit boost mode, not for the default.
pub const PRETOUCH_FLAG: &str = "-XX:+AlwaysPreTouch";

/// The JIT keeps compiled code in a cache of 240 MB by default. A big modded pack fills it, and
/// then HotSpot stops compiling and runs the hot render and tick code in the interpreter: the FPS
/// drops a few minutes into a session and never comes back. 400 MB is the size the client flag
/// guides settle on. It is only reserved address space, committed as code actually gets compiled,
/// so vanilla pays nothing; below a 4 GB heap the machine is short of RAM and the default stays.
pub const CODE_CACHE_FLAG: &str = "-XX:ReservedCodeCacheSize=400M";
const CODE_CACHE_MIN_HEAP_MB: u32 = 4096;

/// Left for the system, the launcher itself and everything else the player has
/// open. Below this Windows starts swapping and the game stutters far worse
/// than it would with a smaller heap. A flat four gigabytes took half of an
/// 8 GB machine, so the reserve is a share with a floor -- the same rule the
/// manual slider follows in `src/lib/ram.ts`.
const RESERVE_RATIO_DIVISOR: u64 = 4;
const RESERVE_MIN_MB: u64 = 2048;

/// Ниже этого свободная сейчас память кучу не урезает (см. `safe_ceiling_mb`).
const FREE_FLOOR_MB: u64 = 4096;
const SMALL_MACHINE_HEAP_MB: u64 = 4096;
const LARGE_MACHINE_KEEP_MB: u64 = 10240;
const MIN_HEAP_MB: u32 = 2048;
const MAX_HEAP_MB: u32 = 12288;

/// An integrated GPU has no memory of its own: textures, the framebuffer and
/// the driver's buffers come out of the same RAM as the heap. Machines above
/// 16 GB have that room anyway.
const IGPU_RESERVE_MB: u32 = 1024;
const IGPU_MACHINE_MAX_MB: u64 = 16 * 1024;

/// The smallest heap a catalogue pack stops running out of memory with, by the launches of 21 days
/// to 24.12.2026: about 2 crashes of 100 launches or fewer. The same computers with the same pack
/// ran out in 18 launches of 100 below 9 GB and in 1.5 above. Counting mods gave these packs half.
/// The server counts the same every night (pack_heap.rs), and its number goes first.
const PACK_HEAP_MB: [(&str, u32); 19] = [
    ("dotg", 12288),
    ("cursed-walking", 12288),
    ("biohazard-project-genesis", 10240),
    ("freshcraft-fantasy", 10240),
    ("freshcraft", 10240),
    ("freshcraft-industry", 10240),
    ("maledictom", 10240),
    ("celestia-2", 10240),
    ("tlou", 8192),
    ("komam", 8192),
    ("nightfall", 8192),
    ("cobbleverse", 8192),
    ("lost-souls-2", 8192),
    ("terrafirmagreg-modern", 8192),
    ("deceasedcraft", 8192),
    ("all-the-mods-10", 6144),
    ("vortex", 6144),
    ("sunlit-valley", 6144),
    ("the-last-dawn", 6144),
];

/// (heap, the machine it is given on). Windows reports 16 GB as 15.8 and less with an integrated
/// GPU, so the limits stand a little below the sizes sold. 12 GB needs a 20 GB machine: with the
/// JVM's own third on top, a 16 GB one would swap.
const PACK_HEAP_STEPS: [(u32, u64); 4] = [(12288, 19 * 1024), (10240, 15 * 1024), (8192, 14 * 1024), (6144, 11 * 1024)];
/// Free right now over the heap itself: without it the game swaps from the first minute.
const PACK_HEAP_SPARE_MB: u64 = 1024;

fn pack_heap_want(slug: &str) -> u32 {
    super::pack_heap::known(slug).unwrap_or_else(|| PACK_HEAP_MB.iter().find(|(s, _)| *s == slug).map_or(0, |(_, mb)| *mb))
}

/// How much of what the pack needs this machine can give; 0 when even the smallest step is too much.
fn pack_heap_fit(want: u32, machine: &Machine) -> u32 {
    let shared = machine.shared_gpu && machine.total_mb <= IGPU_MACHINE_MAX_MB;
    PACK_HEAP_STEPS
        .iter()
        .filter(|(heap, _)| *heap <= want && (!shared || *heap <= 8192))
        .find(|(heap, total)| machine.total_mb >= *total && (machine.available_mb == 0 || machine.available_mb >= u64::from(*heap) + PACK_HEAP_SPARE_MB))
        .map_or(0, |(heap, _)| *heap)
}

fn catalog_slug_of(profile: &str) -> String {
    crate::engine::profile_settings(profile)["catalogPackSlug"].as_str().unwrap_or("").trim().to_string()
}

/// Mods whose memory has nothing to do with their share of the mod count:
/// world generation keeps far more chunks and biome data in flight, the big
/// content mods register thousands of blocks, recipes and models, shader
/// loaders hold extra render targets. Recognised by mod id or by the name of
/// the jar, locally. Distant Horizons keeps its own level of detail for the
/// whole view distance, which is the single heaviest thing a build can add.
pub(crate) struct HeavyMod {
    pub title: &'static str,
    /// Mod ids and jar name stems (`create-1.20.1-0.5.1.jar` -> `create`).
    pub keys: &'static [&'static str],
    pub extra_mb: u32,
}

pub(crate) const HEAVY_MODS: &[HeavyMod] = &[
    HeavyMod { title: "Distant Horizons", keys: &["distanthorizons"], extra_mb: 2048 },
    HeavyMod { title: "GregTech", keys: &["gtceu", "gregtech"], extra_mb: 1024 },
    HeavyMod { title: "Create", keys: &["create"], extra_mb: 768 },
    HeavyMod { title: "Mekanism", keys: &["mekanism"], extra_mb: 512 },
    HeavyMod { title: "Applied Energistics 2", keys: &["ae2", "appliedenergistics2"], extra_mb: 512 },
    HeavyMod { title: "Twilight Forest", keys: &["twilightforest"], extra_mb: 512 },
    HeavyMod { title: "Alex's Mobs", keys: &["alexsmobs"], extra_mb: 512 },
    HeavyMod { title: "Terralith", keys: &["terralith"], extra_mb: 512 },
    HeavyMod { title: "Tectonic", keys: &["tectonic"], extra_mb: 512 },
    HeavyMod { title: "Biomes O' Plenty", keys: &["biomesoplenty"], extra_mb: 512 },
    HeavyMod { title: "Oh The Biomes", keys: &["byg", "biomeswevegone", "ohthebiomesyoullgo", "ohthebiomesweregone", "ohthebiomeswevegone"], extra_mb: 512 },
    HeavyMod { title: "Iris", keys: &["iris"], extra_mb: 512 },
    HeavyMod { title: "Oculus", keys: &["oculus"], extra_mb: 512 },
];

/// However many heavy mods a build has, the heap they add stops here: past it
/// the pack-size steps already describe the build.
const HEAVY_MAX_MB: u32 = 4096;

const LOADER_WORDS: [&str; 5] = ["fabric", "forge", "neoforge", "quilt", "mc"];

/// The name part of a jar: `Oh_The_Biomes_Youll_Go-1.20.1-3.0.jar` ->
/// `ohthebiomesyoullgo`, `tectonic-fabric-2.4.jar` -> `tectonic`.
fn jar_stem(file: &str) -> String {
    let low = file.to_lowercase();
    let base = low.strip_suffix(".jar").unwrap_or(&low);
    let mut stem = String::new();
    for tok in base.split(['-', '_', '+', ' ']) {
        let versioned = tok.starts_with(|c: char| c.is_ascii_digit())
            || (tok.starts_with('v') && tok[1..].starts_with(|c: char| c.is_ascii_digit()))
            || (tok.starts_with("mc") && tok[2..].starts_with(|c: char| c.is_ascii_digit()));
        if versioned || LOADER_WORDS.contains(&tok) {
            break;
        }
        stem.extend(tok.chars().filter(|c| c.is_ascii_alphanumeric()));
    }
    stem
}

/// The heavy mods among a build's enabled jars and the heap they add, capped.
pub(crate) fn heavy_pick(ids: &[String], files: &[String]) -> (Vec<&'static str>, u32) {
    let stems: Vec<String> = files.iter().map(|f| jar_stem(f.as_str())).collect();
    let hits: Vec<&HeavyMod> = HEAVY_MODS
        .iter()
        .filter(|h| h.keys.iter().any(|k| ids.iter().any(|id| id == k) || stems.iter().any(|s| s == k)))
        .collect();
    let extra = hits.iter().map(|h| h.extra_mb).sum::<u32>().min(HEAVY_MAX_MB);
    (hits.iter().map(|h| h.title).collect(), extra)
}

fn enabled_jars(profile: &str) -> Vec<String> {
    let dir = profile_dir(profile).join(content_dir("mod"));
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.path().is_file())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| n.to_ascii_lowercase().ends_with(".jar"))
                .collect()
        })
        .unwrap_or_default()
}

/// Heavy mods of a build, read from its folder and the cached jar metadata.
fn heavy_mods_of(profile: &str) -> (Vec<&'static str>, u32) {
    let files = enabled_jars(profile);
    if files.is_empty() {
        return (vec![], 0);
    }
    let metas = crate::engine::local_meta_map(profile, "mod");
    let ids: Vec<String> = files.iter().filter_map(|f| metas.get(f)).map(|m| m.mod_id.to_lowercase()).filter(|id| !id.is_empty()).collect();
    heavy_pick(&ids, &files)
}

/// Gigabytes for a reason line: whole, or with one decimal after a comma.
fn gb_text(mb: u32) -> String {
    let tenths = (mb * 10 + 512) / 1024;
    if tenths.is_multiple_of(10) {
        (tenths / 10).to_string()
    } else {
        format!("{},{}", tenths / 10, tenths % 10)
    }
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Tuning {
    pub ram_mb: u32,
    pub flags: Vec<String>,
    /// One line per decision, in the order they were made.
    pub reasons: Vec<String>,
    pub total_ram_mb: u64,
    pub mods: u32,
    pub shaders: bool,
    /// The player pinned a value by hand; tuning is only advice then.
    pub manual_ram_mb: u32,
}

pub fn total_ram_mb() -> u64 {
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    sys.total_memory() / 1024 / 1024
}

fn count_files(profile: &str, kind: &str) -> u32 {
    let dir = profile_dir(profile).join(content_dir(kind));
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter(|e| {
                    let n = e.file_name().to_string_lossy().to_ascii_lowercase();
                    e.path().is_file() && !n.ends_with(".disabled") && (n.ends_with(".jar") || n.ends_with(".zip"))
                })
                .count() as u32
        })
        .unwrap_or(0)
}

/// Heap the pack itself needs, before the machine gets a say. The steps come
/// from what packs of that size actually allocate: a hundred mods with their
/// registries and baked models do not fit in four gigabytes.
fn wanted_mb(mods: u32, shaders: bool) -> u32 {
    let base = match mods {
        0 => 2048,
        1..=20 => 3072,
        21..=80 => 4096,
        81..=150 => 6144,
        151..=250 => 8192,
        _ => 10240,
    };
    base + if shaders { 1024 } else { 0 }
}

fn reserved_mb(total_mb: u64) -> u64 {
    (total_mb / RESERVE_RATIO_DIVISOR).max(RESERVE_MIN_MB)
}

/// The JVM spends roughly another 30 % on top of the heap (metaspace, native
/// buffers of mods), an integrated GPU takes its memory from the same RAM, and
/// Windows, the launcher and a browser live next to the game. Half of a 16 GB
/// machine as heap meant a ~10 GB java.exe and swapping, so above 8 GB the heap
/// gets three eighths of the machine, which keeps the whole process near half
/// of it. Modrinth App (4 GB at 16, 6 GB at 32) and Prism (4 GB) stay lower
/// still; a pack-aware auto may go above them, not into the swap. Small machines
/// keep half, capped at 4 GB: below that a mid-size pack does nothing but GC.
///
/// Свободное «сейчас» режет кучу не ниже `FREE_FLOOR_MB`: -Xmx — только предел,
/// G1 занимает память по мере надобности, а браузер, открытый в момент нажатия
/// «Играть», потом закрывают. Без пола 8–12 ГБ машина с открытым браузером
/// давала сборке на 200 модов 2 ГБ кучи — сборщик мусора без остановки и FPS
/// вдвое ниже (жалоба 25.09.2026).
fn safe_ceiling_mb(total_mb: u64, available_mb: u64) -> u64 {
    let by_total = (total_mb / 2)
        .min(SMALL_MACHINE_HEAP_MB)
        .max(total_mb * 3 / 8)
        .max(total_mb.saturating_sub(LARGE_MACHINE_KEEP_MB));
    let by_free = if available_mb > 0 {
        (available_mb * 10 / 13).saturating_sub(512).max(FREE_FLOOR_MB)
    } else {
        u64::MAX
    };
    by_total.min(by_free).max(MIN_HEAP_MB as u64)
}

pub fn available_ram_mb() -> u64 {
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    sys.available_memory() / 1024 / 1024
}

/// What the machine can actually give: never more than total minus the reserve,
/// and never so little that the game cannot start.
fn fit_to_machine(want: u32, total_mb: u64) -> (u32, Option<String>) {
    fit_to_machine_with(want, total_mb, available_ram_mb())
}

fn machine_ceiling_mb(total_mb: u64, available_mb: u64) -> u32 {
    total_mb
        .saturating_sub(reserved_mb(total_mb))
        .min(safe_ceiling_mb(total_mb, available_mb))
        .max(1024) as u32
}

fn fit_to_machine_with(want: u32, total_mb: u64, available_mb: u64) -> (u32, Option<String>) {
    if total_mb == 0 {
        return (want.clamp(MIN_HEAP_MB, 4096), None);
    }
    let reserve = reserved_mb(total_mb);
    let ceiling = machine_ceiling_mb(total_mb, available_mb);
    if want > ceiling {
        let capped = ceiling.clamp(1024, MAX_HEAP_MB);
        return (
            capped,
            Some(format!(
                "Столько ОЗУ в системе нет — оставили {} ГБ системе и другим программам",
                reserve / 1024
            )),
        );
    }
    (want.min(MAX_HEAP_MB), None)
}

/// The most any launch may take, however the number was chosen (slider, crash fix, a pack's own
/// memory): the machine minus what the system keeps. Past it Windows swaps and the game and the
/// launcher stutter far worse than with a smaller heap. Unknown machine size: no limit.
pub fn os_reserve_ceiling_mb(total_mb: u64) -> Option<u32> {
    if total_mb == 0 {
        return None;
    }
    Some(total_mb.saturating_sub(reserved_mb(total_mb)).clamp(1024, 65536) as u32)
}

/// `ram` cut to what the machine can give without swapping.
pub fn clamp_to_os_reserve(ram: u32, total_mb: u64) -> u32 {
    match os_reserve_ceiling_mb(total_mb) {
        Some(ceiling) => ram.min(ceiling),
        None => ram,
    }
}

fn manual_ram_mb(profile: &str) -> u32 {
    let s: serde_json::Value = std::fs::read(profile_dir(profile).join("millida-settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(serde_json::Value::Null);
    s["ramMb"].as_u64().unwrap_or(0) as u32
}

/// The heap an integrated GPU leaves for the game: the machine's ceiling minus
/// what the GPU takes from the same RAM, never below the heap the game needs to
/// start, and never more than the heap was before.
fn igpu_cut(heap: u32, machine: &Machine) -> u32 {
    if !machine.shared_gpu || machine.total_mb == 0 || machine.total_mb > IGPU_MACHINE_MAX_MB {
        return heap;
    }
    let cap = machine_ceiling_mb(machine.total_mb, machine.available_mb).saturating_sub(IGPU_RESERVE_MB).max(MIN_HEAP_MB);
    heap.min(cap)
}

pub fn tune_profile(profile: &str) -> Tuning {
    let mods = count_files(profile, "mod");
    let shaders = count_files(profile, "shader") > 0;
    let total = total_ram_mb();
    let want = wanted_mb(mods, shaders);
    let (heavy, heavy_mb) = heavy_mods_of(profile);
    let (fitted, capped) = fit_to_machine(want + heavy_mb, total);
    let machine = Machine::now();
    let counted = igpu_cut(fitted, &machine);
    let pack_want = pack_heap_want(&catalog_slug_of(profile));
    let ram_mb = super::sysmem::backed_heap(counted.max(pack_heap_fit(pack_want, &machine)), mods, machine.commit_free_mb);

    let mut reasons = vec![match mods {
        0 => "Ваниль без модов — игре хватает небольшой кучи".to_string(),
        n => format!("{} модов в сборке — под них нужно {} ГБ", n, want / 1024),
    }];
    if shaders {
        reasons.push("Установлены шейдеры — им нужен ещё гигабайт".into());
    }
    if heavy_mb > 0 {
        reasons.push(format!("Учтены тяжёлые моды: {} (+{} ГБ)", heavy.join(", "), gb_text(heavy_mb)));
    }
    if total > 0 {
        reasons.push(format!("В системе {} ГБ ОЗУ", total / 1024));
    }
    if let Some(note) = capped {
        reasons.push(note);
    }
    if pack_want > 0 {
        reasons.push(format!("С памятью меньше {} ГБ эта сборка чаще вылетает", pack_want / 1024));
    }
    if ram_mb < fitted {
        reasons.push(format!("Встроенная видеокарта: оставили системе +{} ГБ", gb_text(fitted - ram_mb)));
    }
    reasons.push("Профиль сборщика мусора G1 подобран под короткие паузы — без него на больших сборках заметны рывки".into());

    Tuning {
        ram_mb,
        flags: tuned_flags_for(true, "", false, ram_mb),
        reasons,
        total_ram_mb: total,
        mods,
        shaders,
        manual_ram_mb: manual_ram_mb(profile),
    }
}

/// Auto-tuning is the default: a build only opts out by pinning memory, by
/// turning the switch off in its settings, or when the player turned it off
/// for the whole launcher.
pub fn auto_tune_on(profile: &str) -> bool {
    if !auto_tune_global_on() {
        return false;
    }
    let s: serde_json::Value = std::fs::read(profile_dir(profile).join("millida-settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(serde_json::Value::Null);
    s["autoTune"].as_bool().unwrap_or(true)
}

/// The launcher-wide switch lives as a file next to the other core flags: the
/// launch reads it, and it must hold even before the window ever opened. No
/// file means on, so nobody who never touched it loses auto-tuning.
fn auto_tune_off_file() -> std::path::PathBuf {
    data_dir().join("auto-ram-off")
}

pub fn auto_tune_global_on() -> bool {
    !auto_tune_off_file().exists()
}

pub fn set_auto_tune_global(on: bool) -> Result<(), String> {
    let file = auto_tune_off_file();
    if on {
        return match std::fs::remove_file(&file) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("Настройка не сохранилась: {}", e)),
        };
    }
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Настройка не сохранилась: {}", e))?;
    }
    std::fs::write(&file, b"off").map_err(|e| format!("Настройка не сохранилась: {}", e))
}

/// The build's own memory setting, the one value every memory control writes:
/// the slider, the crash dialog, Milli and the pre-launch advice. 0 is auto.
/// A second copy in the webview's storage used to win over it, so a crash
/// fix or a pack's own memory changed nothing the launch actually took.
pub(crate) fn ram_setting(mb: u32) -> Result<serde_json::Value, String> {
    match mb {
        0 => Ok(serde_json::Value::Null),
        m if (512..=65536).contains(&m) => Ok(serde_json::json!(m)),
        _ => Err("Такой объём памяти лаунчер не выставит".into()),
    }
}

pub fn set_profile_ram(profile: &str, mb: u32) -> Result<(), String> {
    let value = ram_setting(mb)?;
    if !crate::engine::load_profiles().iter().any(|p| p.name == profile) {
        return Err("Сборка не найдена".into());
    }
    let mut patch = serde_json::Map::new();
    patch.insert("ramMb".into(), value);
    crate::engine::merge_settings(profile, patch);
    Ok(())
}

pub fn set_auto_tune(profile: &str, on: bool) {
    let mut patch = serde_json::Map::new();
    patch.insert("autoTune".into(), serde_json::json!(on));
    crate::engine::merge_settings(profile, patch);
}

/// Flags the launch adds for a build, skipping anything the player already set
/// by hand and anything the boost mode is about to add: with the JVM the last
/// occurrence of a flag wins, so a duplicate would silently override the
/// player's own value.
pub fn tuned_flags(profile: &str, own_args: &str, boost_on: bool, heap_mb: u32) -> Vec<String> {
    tuned_flags_for(auto_tune_on(profile), own_args, boost_on, heap_mb)
}

/// `tuned_flags` with the build's auto-tuning switch already read. The GC profile comes from
/// auto-tuning only (the boost mode places its own); the code cache comes with either of them.
pub(crate) fn tuned_flags_for(auto_tune: bool, own_args: &str, boost_on: bool, heap_mb: u32) -> Vec<String> {
    if !auto_tune && !boost_on {
        return vec![];
    }
    let gc: &[&str] = if boost_on { &[] } else { GC_FLAGS };
    let jit: &[&str] = if heap_mb >= CODE_CACHE_MIN_HEAP_MB { &[CODE_CACHE_FLAG] } else { &[] };
    let taken: Vec<&str> = own_args.split_whitespace().collect();
    let mut out: Vec<String> = gc
        .iter()
        .chain(jit)
        .filter(|f| !taken.iter().any(|a| flag_name(a) == flag_name(f)))
        .map(|f| f.to_string())
        .collect();
    // The start heap: a JVM that begins with 1/64 of the RAM grows it step by step while the mods
    // load, and every step is a collection with the whole mod loader's data alive. Only with
    // auto-tuning (the boost mode pre-touches the start heap, so a bigger one would slow its start),
    // and never over the player's own -Xms or pre-touch.
    if !boost_on && !taken.iter().any(|a| a.starts_with("-Xms") || flag_name(a) == PRETOUCH_FLAG) {
        if let Some(mb) = start_heap_mb(heap_mb) {
            out.push(format!("-Xms{mb}M"));
        }
    }
    out
}

/// The heap the JVM starts with, for a heap ceiling: about half of it up to 2 GB, nothing below 2 GB
/// (those machines have no room to spare). Address space only until the game fills it.
pub(crate) fn start_heap_mb(heap_mb: u32) -> Option<u32> {
    match heap_mb {
        0..=2047 => None,
        2048..=3071 => Some(1024),
        3072..=4095 => Some(1536),
        _ => Some(2048),
    }
}

/// `-XX:MaxGCPauseMillis=200` and `-XX:MaxGCPauseMillis=50` are the same flag
/// with different values, and only one of them can win.
fn flag_name(arg: &str) -> &str {
    arg.split('=').next().unwrap_or(arg)
}

/// Опции, которые HotSpot принимает только после -XX:+UnlockExperimentalVMOptions.
/// Гайды копируют их без разблокировки, и игра падала до окна: «VM option
/// 'G1NewSizePercent' is experimental» (телеметрия 25.09.2026). UseG1GC здесь
/// ради старых JVM, где G1 ещё экспериментальный.
const EXPERIMENTAL_XX: &[&str] = &[
    "G1NewSizePercent",
    "G1MaxNewSizePercent",
    "G1MixedGCLiveThresholdPercent",
    "UseG1GC",
    "UseZGC",
    "UseShenandoahGC",
    "UseEpsilonGC",
    "EnableJVMCI",
    "UseJVMCICompiler",
    "EagerJVMCI",
    "UseJVMCINativeLibrary",
    "UseFastUnorderedTimeStamps",
    "UseCriticalJavaThreadPriority",
    "UseVectorCmov",
    "TrimNativeHeapInterval",
];

const UNLOCK_EXPERIMENTAL: &str = "-XX:+UnlockExperimentalVMOptions";

fn xx_name(arg: &str) -> Option<&str> {
    let rest = arg.strip_prefix("-XX:")?;
    let rest = rest.strip_prefix('+').or_else(|| rest.strip_prefix('-')).unwrap_or(rest);
    Some(rest.split('=').next().unwrap_or(rest))
}

/// Выбор сборщика мусора: два сразу JVM не принимает («Multiple garbage
/// collectors selected»).
fn gc_choice(arg: &str) -> bool {
    arg.starts_with("-XX:+Use")
        && matches!(
            xx_name(arg),
            Some("UseG1GC" | "UseZGC" | "UseShenandoahGC" | "UseParallelGC" | "UseSerialGC" | "UseConcMarkSweepGC" | "UseEpsilonGC")
        )
}

/// Опции запускатора, которых нет в старой Java: с ними JVM выходит сразу с
/// «Unrecognized option». (опция, первая Java, где она есть)
const LAUNCHER_OPTIONS_SINCE: &[(&str, u32)] = &[
    ("--sun-misc-unsafe-memory-access", 23),
    ("--enable-native-access", 17),
];

/// Не для Java 8: резервирование всей кучи на её старте там делается одним потоком и держит
/// запуск минуту на больших кучах, а выигрыша в кадрах старая JVM не даёт.
const NOT_ON_JAVA_8: &[&str] = &[PRETOUCH_FLAG];

/// Последняя правка аргументов JVM перед запуском. Флаги собираются из
/// четырёх мест (описание версии, автоподбор, буст, свои аргументы игрока), и
/// каждое по отдельности верно, а вместе они роняли JVM до окна:
/// - экспериментальная опция без разблокировки перед ней;
/// - два сборщика мусора (свой игрока и наш G1) — остаётся последний, то есть
///   выбор игрока: его аргументы стоят правее наших;
/// - опции запускатора новее выбранной Java.
///
/// Незнакомые этой Java -XX (UseBiasedLocking на Java 21 и т.п.) JVM с
/// -XX:+IgnoreUnrecognizedVMOptions пропускает вместо выхода.
pub fn fit_jvm_args(args: &mut Vec<String>, java_major: Option<u32>) {
    if let Some(major) = java_major {
        args.retain(|a| {
            let name = a.split('=').next().unwrap_or(a);
            !LAUNCHER_OPTIONS_SINCE.iter().any(|(opt, since)| name == *opt && major < *since)
        });
        if major <= 8 {
            args.retain(|a| !NOT_ON_JAVA_8.contains(&a.as_str()));
        }
    }
    let gcs: Vec<usize> = (0..args.len()).filter(|&i| gc_choice(&args[i])).collect();
    if let Some((&keep, rest)) = gcs.split_last() {
        let keep_name = xx_name(&args[keep]).map(str::to_string);
        let drop: Vec<usize> = rest
            .iter()
            .copied()
            .filter(|&i| xx_name(&args[i]).map(str::to_string) != keep_name)
            .collect();
        for i in drop.into_iter().rev() {
            args.remove(i);
        }
    }
    args.retain(|a| a != "-XX:-UnlockExperimentalVMOptions");
    let first_exp = args
        .iter()
        .position(|a| xx_name(a).is_some_and(|n| EXPERIMENTAL_XX.contains(&n)));
    if let Some(i) = first_exp {
        if !args[..i].iter().any(|a| a == UNLOCK_EXPERIMENTAL) {
            args.retain(|a| a != UNLOCK_EXPERIMENTAL);
            let i = args
                .iter()
                .position(|a| xx_name(a).is_some_and(|n| EXPERIMENTAL_XX.contains(&n)))
                .unwrap_or(0);
            args.insert(i, UNLOCK_EXPERIMENTAL.to_string());
        }
    }
    // -Xms above the heap the JVM ends up with (the player's Aikar set on a smaller machine) stops
    // it before the window: "Initial heap size set to a larger value than the maximum heap size".
    if let Some(xmx) = args.iter().rev().find_map(|a| heap_flag_mb(a, "-Xmx")) {
        for a in args.iter_mut() {
            if heap_flag_mb(a, "-Xms").is_some_and(|xms| xms > xmx) {
                *a = format!("-Xms{xmx}M");
            }
        }
    }
    if !args.iter().any(|a| a.contains("IgnoreUnrecognizedVMOptions")) {
        let at = usize::from(!args.is_empty() && args[0].starts_with("-Xmx"));
        args.insert(at, "-XX:+IgnoreUnrecognizedVMOptions".into());
    }
}

/// Memory facts the launch screen checks before a start: the heap this launch
/// will get, what the build needs, and what the PC has free right now.
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct RamCheck {
    pub heap_mb: u32,
    /// The build's own need by its mods and shaders, before the PC has a say.
    pub need_mb: u32,
    /// The most auto-tuning would give this build on this PC.
    pub fit_mb: u32,
    pub total_mb: u64,
    pub available_mb: u64,
    pub mods: u32,
    /// The heap was set by hand (slider or a crash fix), not by auto-tuning.
    pub manual: bool,
    /// A catalogue pack states its own memory; the launch follows it.
    pub pack_owned: bool,
    /// -Xmx of the build's own JVM arguments, 0 without one. It stands right of the launcher's
    /// and wins over the slider, so the build page shows it instead.
    pub own_args_mb: u32,
    /// Memory bounds of a catalogue pack, 0 when it states none.
    pub pack_min_mb: u32,
    pub pack_max_mb: u32,
    /// The heap this catalogue pack is known to need (`PACK_HEAP_MB`), 0 when it is not in the list.
    pub pack_need_mb: u32,
    /// What Windows can still promise to programs (sysmem.rs), 0 when unknown.
    pub commit_free_mb: u64,
}

/// A heap size flag (`-Xmx4G`, `-Xms512m`) in MB. None without a unit: the JVM reads a bare
/// number as bytes, and `-Xmx4096` stops it at start.
pub fn heap_flag_mb(arg: &str, flag: &str) -> Option<u32> {
    let v = arg.strip_prefix(flag)?;
    if v.len() < 2 || !v.is_ascii() {
        return None;
    }
    let (num, unit) = v.split_at(v.len() - 1);
    let n: u64 = num.parse().ok()?;
    let mb = match unit {
        "k" | "K" => n / 1024,
        "m" | "M" => n,
        "g" | "G" => n.saturating_mul(1024),
        "t" | "T" => n.saturating_mul(1024 * 1024),
        _ => return None,
    };
    Some(mb.min(u32::MAX as u64) as u32)
}

/// The heap the build's own JVM arguments set: their last -Xmx, as the JVM reads it. 0 when none.
pub fn own_heap_mb(jvm_args: &str) -> u32 {
    jvm_args.split_whitespace().rev().find_map(|a| heap_flag_mb(a, "-Xmx")).unwrap_or(0)
}

fn own_jvm_args(profile: &str) -> String {
    let s: serde_json::Value = std::fs::read(profile_dir(profile).join("millida-settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(serde_json::Value::Null);
    s["jvmArgs"].as_str().unwrap_or("").to_string()
}

/// Takes -Xmx and -Xms out of the build's own JVM arguments, so the heap the launcher sets is the
/// one the game gets. The out-of-memory crash fix does this, otherwise its value never applies.
pub fn drop_own_heap_args(profile: &str) {
    let raw = own_jvm_args(profile);
    let kept: Vec<&str> = raw.split_whitespace().filter(|a| !a.starts_with("-Xmx") && !a.starts_with("-Xms")).collect();
    if kept.len() == raw.split_whitespace().count() {
        return;
    }
    let mut patch = serde_json::Map::new();
    patch.insert("jvmArgs".into(), serde_json::json!(kept.join(" ")));
    crate::engine::merge_settings(profile, patch);
}

/// The heap the next launch of this build gets, the way the launch decides it: the build's own
/// -Xmx if its JVM arguments have one, otherwise the slider or auto-tuning inside a pack's bounds
/// and the system's reserve.
pub fn launch_heap_of(profile: &str, requested: u32) -> u32 {
    let own = own_heap_mb(&own_jvm_args(profile));
    if own > 0 {
        return own;
    }
    let pack = crate::engine::trusted_pack_launch_spec(profile).map(|s| (s.min_ram_mb, s.max_ram_mb));
    super::pipeline::plan::launch_heap(&HeapAsk::of(profile, requested), &Machine::now(), pack)
}

pub fn ram_check(profile: &str, requested: u32) -> RamCheck {
    let mods = count_files(profile, "mod");
    let shaders = count_files(profile, "shader") > 0;
    let tuning = tune_profile(profile);
    let pack = crate::engine::trusted_pack_launch_spec(profile);
    let pack_need_mb = pack_heap_want(&catalog_slug_of(profile));
    RamCheck {
        heap_mb: launch_heap_of(profile, requested),
        need_mb: (wanted_mb(mods, shaders) + heavy_mods_of(profile).1).max(pack_need_mb),
        pack_need_mb,
        fit_mb: tuning.ram_mb,
        total_mb: tuning.total_ram_mb,
        available_mb: available_ram_mb(),
        mods,
        manual: requested > 0 || manual_ram_mb(profile) > 0,
        pack_owned: !crate::engine::fps_boost_applicable(profile),
        own_args_mb: own_heap_mb(&own_jvm_args(profile)),
        pack_min_mb: pack.as_ref().map_or(0, |s| s.min_ram_mb),
        pack_max_mb: pack.as_ref().map_or(0, |s| s.max_ram_mb),
        commit_free_mb: super::sysmem::SystemMemory::now().free_mb,
    }
}

/// Memory for a launch: an explicit request wins, otherwise the tuned value.
pub fn tuned_ram_mb(profile: &str, requested: u32) -> u32 {
    heap_for(&HeapAsk::of(profile, requested), &Machine::now())
}

/// What a build asks of memory: an explicit request for this launch, the build's own pinned value,
/// whether auto-tuning is on, and what the build holds.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct HeapAsk {
    pub requested: u32,
    pub manual: u32,
    pub auto_tune: bool,
    pub mods: u32,
    pub shaders: bool,
    /// Heap the build's heavy mods add on top of the pack-size step.
    pub heavy_mb: u32,
    /// The heap a catalogue pack is known to need, 0 for the rest.
    pub pack_mb: u32,
}

/// The memory of the machine at the moment of the launch, in MB.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Machine {
    pub total_mb: u64,
    pub available_mb: u64,
    /// The only video card shares the system RAM.
    pub shared_gpu: bool,
    /// What Windows can still promise to programs (sysmem.rs), 0 when unknown.
    pub commit_free_mb: u64,
}

impl Machine {
    pub(crate) fn now() -> Machine {
        Machine { total_mb: total_ram_mb(), available_mb: available_ram_mb(), shared_gpu: super::gpu::igpu_only(&super::gpu::adapter_names()), commit_free_mb: super::sysmem::SystemMemory::now().free_mb }
    }
}

impl HeapAsk {
    /// The build's own side of the question, read from its folder.
    pub(crate) fn of(profile: &str, requested: u32) -> HeapAsk {
        HeapAsk {
            requested,
            manual: manual_ram_mb(profile),
            auto_tune: auto_tune_on(profile),
            mods: count_files(profile, "mod"),
            shaders: count_files(profile, "shader") > 0,
            heavy_mb: heavy_mods_of(profile).1,
            pack_mb: pack_heap_want(&catalog_slug_of(profile)),
        }
    }
}

/// `tuned_ram_mb` as a calculation: the same answer from the same facts, without reading the disk
/// or the system. An explicit request wins, then the build's own value, then half the machine
/// with auto-tuning off, then auto-tuning.
pub(crate) fn heap_for(ask: &HeapAsk, machine: &Machine) -> u32 {
    if ask.requested > 0 {
        return ask.requested.clamp(512, 65536);
    }
    if ask.manual > 0 {
        return ask.manual.clamp(512, 65536);
    }
    if !ask.auto_tune {
        return half_ram_of(machine.total_mb);
    }
    let fitted = fit_to_machine_with(wanted_mb(ask.mods, ask.shaders) + ask.heavy_mb, machine.total_mb, machine.available_mb).0;
    super::sysmem::backed_heap(igpu_cut(fitted, machine).max(pack_heap_fit(ask.pack_mb, machine)), ask.mods, machine.commit_free_mb)
}

/// Heap to offer after the game ran out of the `used_mb` it had. The tuned value
/// is what the game just ran out of: offered again, the button pinned the same
/// heap and the next start died the same way. The step goes over the swap-wary
/// ceiling of auto-tuning, since the heap has proven too small, but never into
/// the reserve the system keeps. `None` when there is nothing more to give.
pub fn heap_after_oom(used_mb: u32, total_mb: u64) -> Option<u32> {
    if total_mb == 0 {
        return None;
    }
    let cap = total_mb.saturating_sub(reserved_mb(total_mb)).min(MAX_HEAP_MB as u64) as u32;
    let next = used_mb.saturating_add(OOM_STEP_MB).min(cap);
    (next > used_mb).then_some(next)
}

/// The out-of-memory offer for a build. A catalogue pack's upper bound caps it: the launch cuts
/// anything above that bound, so a larger offer would change nothing. None when no step is left.
pub fn oom_offer(used_mb: u32, total_mb: u64, pack_max_mb: u32) -> Option<u32> {
    let next = heap_after_oom(used_mb, total_mb)?;
    let next = if pack_max_mb > 0 { next.min(pack_max_mb) } else { next };
    (next > used_mb).then_some(next)
}

const OOM_STEP_MB: u32 = 2048;

/// What auto-tuning is measured against: half the machine, the rule launchers
/// used before anyone looked at the pack.
fn half_ram_of(total: u64) -> u32 {
    if total == 0 {
        return 4096;
    }
    (total / 2).clamp(2048, 8192) as u32
}

/// Rough disk footprint of a build, used by the settings screen next to the
/// shared-store numbers.
pub fn profile_content_bytes(profile: &str) -> u64 {
    let dir = profile_dir(profile);
    SHARED_DIRS
        .iter()
        .map(|sub| crate::engine::dir_size(&dir.join(sub)))
        .sum()
}

#[cfg(test)]
mod tests {
    /// Вход (память системы) → потолок кучи. Резерв системы — четверть, но не меньше 2 ГБ.
    #[test]
    fn a_launch_never_takes_the_memory_the_system_needs() {
        let gb = 1024u64;
        assert_eq!(super::os_reserve_ceiling_mb(4 * gb), Some(2048), "на 4 ГБ системе остаются 2");
        assert_eq!(super::os_reserve_ceiling_mb(8 * gb), Some(6144));
        assert_eq!(super::os_reserve_ceiling_mb(16 * gb), Some(12 * 1024));
        assert_eq!(super::os_reserve_ceiling_mb(0), None, "размер памяти неизвестен — не режем");
        assert_eq!(super::os_reserve_ceiling_mb(2 * gb), Some(1024), "даже на 2 ГБ игре остаётся минимум, чтобы запуститься");
        // Игрок или автор сборки просит 6 ГБ на 4-гигабайтном ПК: своп вместо игры.
        assert_eq!(super::clamp_to_os_reserve(6144, 4 * gb), 2048);
        assert_eq!(super::clamp_to_os_reserve(1536, 4 * gb), 1536, "меньше потолка — не трогаем");
        assert_eq!(super::clamp_to_os_reserve(6144, 0), 6144);
    }

    #[test]
    fn a_16gb_laptop_never_gives_the_heap_more_than_half() {
        assert_eq!(super::safe_ceiling_mb(16 * 1024, 12 * 1024), 6 * 1024);
        assert_eq!(super::safe_ceiling_mb(32 * 1024, 0), 22 * 1024);
        // Свободно мало — куча под то, что есть, но не меньше пола в 4 ГБ.
        assert!(super::safe_ceiling_mb(16 * 1024, 5 * 1024) <= 5 * 1024);
        assert_eq!(super::safe_ceiling_mb(8 * 1024, 1024), 4 * 1024);
    }

    /// Открытый браузер в момент запуска не должен душить большую сборку:
    /// 2 ГБ кучи на 200 модов — это сборка мусора каждый кадр.
    #[test]
    fn busy_ram_at_launch_does_not_starve_a_big_pack() {
        for total in [8u64, 12, 16] {
            let total_mb = total * 1024;
            let free_mb = total_mb * 4 / 10;
            let (heap, _) = super::fit_to_machine_with(super::wanted_mb(250, false), total_mb, free_mb);
            assert!(heap >= 4096, "{total} ГБ, свободно 40 %: куча {heap} МБ");
            assert!(heap as u64 <= total_mb / 2);
        }
    }

    /// machine -> ceiling of the heap. The heap plus ~30 % off-heap is what
    /// java.exe shows in Task Manager; past about half of the machine Windows
    /// swaps and both the game and the launcher stutter.
    #[test]
    fn heap_ceiling_keeps_the_java_process_near_half_of_the_machine() {
        let cases: [(u64, u64, &str); 8] = [
            (4096, 2048, "4 GB keeps half: less and vanilla does not start"),
            (6144, 3072, "6 GB keeps half"),
            (8192, 4096, "8 GB keeps 4 GB: a mid-size pack in 3 GB does nothing but GC"),
            (12288, 4608, "12 GB: three eighths, half was 6 GB of heap and ~8 GB of java.exe"),
            (16384, 6144, "16 GB: 6 GB of heap is ~8 GB of java.exe; 8 GB of heap was the «eats 10 GB» review"),
            (16180, 6067, "16 GB sticks as Windows reports them must not round up into the old half"),
            (24576, 14336, "24 GB: machine minus 10 GB, more than any pack asks for"),
            (32768, 22528, "32 GB: the heavy-pack request (up to 11 GB) still fits untouched"),
        ];
        for (total, want, why) in cases {
            let got = safe_ceiling_mb(total, 0);
            assert_eq!(got, want, "machine of {total} MB must cap the heap at {want} MB, got {got}. Why pinned: {why}");
            if total <= 16 * 1024 {
                assert!(
                    got * 13 / 10 <= (total / 2).max(SMALL_MACHINE_HEAP_MB * 13 / 10),
                    "heap {got} MB plus off-heap does not fit half of a {total} MB machine: the game swaps",
                );
            }
        }
    }

    use super::*;

    /// (pack, machine GB, free GB, integrated GPU, heap, why)
    #[test]
    fn a_pack_with_a_known_need_gets_it_where_the_machine_can() {
        let cases: [(&str, u64, u64, bool, u32, &str); 9] = [
            ("dotg", 32, 24, false, 12288, "room for everything"),
            ("dotg", 16, 13, false, 10240, "12 GB only from a 20 GB machine"),
            ("dotg", 16, 10, false, 8192, "a browser is open: a step less"),
            ("dotg", 16, 13, true, 8192, "the GPU lives in the same memory"),
            ("maledictom", 24, 15, false, 10240, "no more than the pack needs"),
            ("tlou", 16, 12, false, 8192, "half of a 16 GB machine instead of six"),
            ("tlou", 12, 9, false, 6144, "what fits"),
            ("tlou", 8, 5, false, 4096, "too small: the usual ceiling of the machine"),
            ("aeronautics", 32, 24, false, 6144, "not in the list: by the number of mods"),
        ];
        for (slug, total, free, shared_gpu, want, why) in cases {
            let machine = Machine { total_mb: total * 1024, available_mb: free * 1024, shared_gpu, commit_free_mb: 0 };
            let ask = HeapAsk { auto_tune: true, mods: 120, pack_mb: pack_heap_want(slug), ..HeapAsk::default() };
            assert_eq!(heap_for(&ask, &machine), want, "{slug} on {total} GB: {why}");
        }
        let machine = Machine { total_mb: 32 * 1024, available_mb: 24 * 1024, shared_gpu: false, commit_free_mb: 0 };
        let manual = HeapAsk { manual: 4096, auto_tune: true, mods: 120, pack_mb: 12288, ..HeapAsk::default() };
        assert_eq!(heap_for(&manual, &machine), 4096, "the player's own number stands; the launcher asks before Play");
    }

    /// requested megabytes -> what lands in the build's settings.
    #[test]
    fn every_memory_control_writes_one_validated_value() {
        let cases: [(u32, Result<serde_json::Value, ()>, &str); 5] = [
            (0, Ok(serde_json::Value::Null), "0 is auto: the key goes, tuning decides"),
            (6144, Ok(serde_json::json!(6144)), "the slider at 6 GB"),
            (512, Ok(serde_json::json!(512)), "the smallest heap the launcher sets"),
            (511, Err(()), "below that the game does not start"),
            (65537, Err(()), "a value from a broken payload is refused, not clamped"),
        ];
        for (mb, want, why) in cases {
            assert_eq!(ram_setting(mb).map_err(|_| ()), want, "{mb} MB: {why}");
        }
    }

    /// (heap the game ran out of, machine) -> heap the crash dialog offers.
    #[test]
    fn a_heap_that_ran_out_is_never_offered_again() {
        let cases: [(u32, u64, Option<u32>, &str); 6] = [
            (6040, 16251, Some(8088), "All of Aeronautics 24.10: auto gave 6040 MB, the button offered «5 ГБ» — the same heap"),
            (4029, 8059, Some(6011), "8 GB machine: up to what is left after the 2 GB the system keeps"),
            (6011, 8059, None, "8 GB machine at its reserve: no button that pins the same heap"),
            (2048, 4096, None, "4 GB machine: the reserve leaves nothing above 2 GB"),
            (10240, 32768, Some(12288), "a 32 GB machine stops at the heap ceiling of the launcher"),
            (4096, 0, None, "machine size unknown: nothing to measure the step against"),
        ];
        for (used, total, want, why) in cases {
            let got = heap_after_oom(used, total);
            assert_eq!(got, want, "ran out at {used} MB on {total} MB, offered {got:?}. Why pinned: {why}");
            if let Some(mb) = got {
                assert!(mb > used, "the offer must be more than the heap that ran out");
                assert!(mb as u64 <= total - reserved_mb(total), "the offer must leave the system its reserve");
            }
        }
    }

    /// mods x machine -> heap. Every row is a machine we actually see in
    /// support: the point of the table is that no row ends up with a heap the
    /// machine cannot back or a heap the pack cannot start in.
    #[test]
    fn heap_fits_both_the_pack_and_the_machine() {
        let cases: [(u32, bool, u64, u32, &str); 8] = [
            (200, false, 16384, 6144, "большая сборка на 16 ГБ — 6 ГБ: при 8 java.exe занимал ~10 ГБ и машина уходила в своп"),
            (300, true, 16384, 6144, "самая тяжёлая сборка с шейдерами на 16 ГБ упирается в тот же потолок"),
            (0, false, 8192, 2048, "ваниль на 8 ГБ: больше двух гигабайт игре не нужно"),
            (40, false, 16384, 4096, "средняя сборка на 16 ГБ получает свои 4 ГБ"),
            (200, false, 32768, 8192, "большая сборка на 32 ГБ — 8 ГБ"),
            (200, false, 8192, 4096, "та же сборка на 8 ГБ — не больше половины ОЗУ: Java сверх кучи и встройка тоже едят память"),
            (40, true, 16384, 5120, "шейдеры добавляют гигабайт"),
            (0, false, 4096, 2048, "на 4 ГБ ваниль умещается в половину машины"),
        ];
        for (mods, shaders, total, want, why) in cases {
            let (got, _) = fit_to_machine_with(wanted_mb(mods, shaders), total, 0);
            assert_eq!(
                got, want,
                "{mods} модов на машине с {total} МБ должны дать {want} МБ кучи, получили {got}. \
                 Зачем случай закреплён: {why}",
            );
        }
    }

    #[test]
    fn machine_reserve_is_never_eaten() {
        for total in [2048u64, 4096, 6144, 8192, 16384, 65536] {
            let (heap, _) = fit_to_machine_with(wanted_mb(300, true), total, 0);
            assert!(
                (heap as u64) <= total.saturating_sub(reserved_mb(total)).max(1024),
                "куча {heap} МБ на машине с {total} МБ не оставляет системе {} МБ — \
                 игра уйдёт в своп и будет тормозить сильнее, чем с меньшей кучей",
                reserved_mb(total),
            );
        }
    }

    /// The player's own flag must survive: the JVM takes the last one, so a
    /// tuned duplicate would quietly replace what they set.
    #[test]
    fn tuning_never_overrides_a_flag_the_player_set() {
        let flags = GC_FLAGS
            .iter()
            .filter(|f| flag_name(f) != "-XX:MaxGCPauseMillis")
            .count();
        let kept: Vec<String> = GC_FLAGS
            .iter()
            .filter(|f| flag_name(f) != flag_name("-XX:MaxGCPauseMillis=200"))
            .map(|f| f.to_string())
            .collect();
        assert_eq!(kept.len(), flags);
        assert!(
            !kept.iter().any(|f| f.starts_with("-XX:MaxGCPauseMillis")),
            "свой -XX:MaxGCPauseMillis игрока должен остаться единственным",
        );
    }

    /// heap that ran out x pack bound -> offer. An offer above the bound would be cut at launch
    /// while the button reports the memory as given.
    #[test]
    fn oom_offer_stays_inside_the_pack_bound() {
        let cases = [
            (4096, 32768, 0, Some(6144), "no bound: the usual step"),
            (4096, 32768, 5120, Some(5120), "the step would pass the bound: stop at it"),
            (4096, 32768, 6144, Some(6144), "the step lands on the bound"),
            (6144, 32768, 6144, None, "already at the bound: no button that changes nothing"),
            (8192, 32768, 6144, None, "the build's own -Xmx above the bound: never offer less"),
        ];
        for (used, total, bound, want, why) in cases {
            assert_eq!(oom_offer(used, total, bound), want, "ran out at {used} MB, bound {bound} MB. Why pinned: {why}");
        }
    }

    /// flag -> MB the JVM gets; a bare number is bytes and never counts as megabytes.
    #[test]
    fn heap_flags_read_the_way_the_jvm_reads_them() {
        let cases: [(&str, &str, Option<u32>, &str); 8] = [
            ("-Xmx4G", "-Xmx", Some(4096), "gigabytes"),
            ("-Xmx6144m", "-Xmx", Some(6144), "megabytes, lower case"),
            ("-Xms524288K", "-Xms", Some(512), "kilobytes"),
            ("-Xmx4096", "-Xmx", None, "no unit: bytes, not megabytes"),
            ("-Xmx", "-Xmx", None, "no value at all"),
            ("-Xmx4Г", "-Xmx", None, "a Cyrillic unit is not a unit"),
            ("-Xms4G", "-Xmx", None, "the other flag"),
            ("-Xmx99999999999T", "-Xmx", Some(u32::MAX), "an absurd size saturates instead of wrapping"),
        ];
        for (arg, flag, want, why) in cases {
            assert_eq!(heap_flag_mb(arg, flag), want, "{arg}: {why}");
        }
        assert_eq!(own_heap_mb("-Xmx2G -XX:+UseG1GC -Xmx6G"), 6144, "the JVM keeps the last -Xmx");
        assert_eq!(own_heap_mb("-Xms2G -XX:+UseG1GC"), 0, "-Xms alone sets no ceiling");
    }

    /// The player's -Xms above the heap the launch ends up with used to stop the JVM before the window.
    #[test]
    fn initial_heap_never_exceeds_the_maximum() {
        let mut a = v(&["-Xmx4096M", "-Xms6G", "-XX:+UseG1GC", "Main"]);
        fit_jvm_args(&mut a, Some(21));
        assert!(a.contains(&"-Xms4096M".to_string()), "-Xms is cut to -Xmx: {a:?}");
        let mut ok = v(&["-Xmx8G", "-Xms4G", "Main"]);
        fit_jvm_args(&mut ok, Some(21));
        assert!(ok.contains(&"-Xms4G".to_string()), "a smaller -Xms is the player's and stays: {ok:?}");
        let mut later = v(&["-Xmx8192M", "-Xms6G", "-Xmx4G", "Main"]);
        fit_jvm_args(&mut later, Some(21));
        assert!(later.contains(&"-Xms4096M".to_string()), "measured against the last -Xmx, the one the JVM keeps: {later:?}");
    }

    fn v(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn experimental_options_get_unlocked_before_them() {
        let mut a = v(&["-Xmx4096M", "-XX:G1NewSizePercent=30", "-XX:+UseG1GC", "net.minecraft.client.main.Main"]);
        fit_jvm_args(&mut a, Some(21));
        let unlock = a.iter().position(|x| x == UNLOCK_EXPERIMENTAL).expect("разблокировка добавлена");
        let exp = a.iter().position(|x| x.starts_with("-XX:G1NewSizePercent")).unwrap();
        assert!(unlock < exp, "разблокировка стоит перед опцией, иначе JVM всё равно выходит: {a:?}");

        let mut late = v(&["-Xmx2G", "-XX:G1NewSizePercent=30", UNLOCK_EXPERIMENTAL, "Main"]);
        fit_jvm_args(&mut late, None);
        assert_eq!(late.iter().filter(|x| *x == UNLOCK_EXPERIMENTAL).count(), 1, "разблокировка одна: {late:?}");
        assert!(late.iter().position(|x| x == UNLOCK_EXPERIMENTAL) < late.iter().position(|x| x.starts_with("-XX:G1New")));

        let mut ok = v(&["-Xmx2G", UNLOCK_EXPERIMENTAL, "-XX:G1NewSizePercent=30", "Main"]);
        fit_jvm_args(&mut ok, None);
        assert_eq!(ok.iter().filter(|x| *x == UNLOCK_EXPERIMENTAL).count(), 1, "правильный порядок не трогаем");
    }

    #[test]
    fn only_the_players_gc_survives() {
        let mut a = v(&["-Xmx4G", "-XX:+UseG1GC", "-XX:MaxGCPauseMillis=50", "-XX:+UseZGC", "Main"]);
        fit_jvm_args(&mut a, Some(21));
        assert!(!a.contains(&"-XX:+UseG1GC".to_string()), "наш G1 уступает выбору игрока: {a:?}");
        assert!(a.contains(&"-XX:+UseZGC".to_string()));
    }

    #[test]
    fn launcher_options_newer_than_java_are_dropped() {
        let mut a = v(&["-Xmx4G", "--sun-misc-unsafe-memory-access=allow", "--enable-native-access=ALL-UNNAMED", "Main"]);
        let mut on25 = a.clone();
        fit_jvm_args(&mut on25, Some(25));
        assert!(on25.iter().any(|x| x.starts_with("--sun-misc")), "Java 25 опцию знает");
        fit_jvm_args(&mut a, Some(21));
        assert!(!a.iter().any(|x| x.starts_with("--sun-misc")), "на Java 21 — «Unrecognized option»: {a:?}");
        assert!(a.iter().any(|x| x.starts_with("--enable-native-access")), "с Java 17 она есть");
        assert!(a.contains(&"-XX:+IgnoreUnrecognizedVMOptions".to_string()));
        assert_eq!(a[0], "-Xmx4G", "память остаётся первой");
    }

    #[test]
    fn heap_pretouch_stays_off_java_8() {
        let boost = v(&["-Xmx6G", "-XX:+UseG1GC", PRETOUCH_FLAG, "Main"]);
        let mut old = boost.clone();
        fit_jvm_args(&mut old, Some(8));
        assert!(!old.contains(&PRETOUCH_FLAG.to_string()), "на Java 8 запуск с предзаполнением кучи тянется минуту: {old:?}");
        assert!(old.contains(&"-XX:+UseG1GC".to_string()), "остальные флаги буста остаются");
        for major in [Some(11), Some(17), Some(21), Some(25), None] {
            let mut a = boost.clone();
            fit_jvm_args(&mut a, major);
            assert!(a.contains(&PRETOUCH_FLAG.to_string()), "на Java {major:?} предзаполнение — выбор буста: {a:?}");
        }
    }

    /// (auto-tuning, boost, heap, player's own args) -> is the larger code cache added, is our G1 added.
    #[test]
    fn code_cache_grows_only_where_the_machine_has_room() {
        let cases: [(bool, bool, u32, &str, bool, bool, &str); 7] = [
            (true, false, 6144, "", true, true, "a big pack on auto: the JIT must not run out of room mid-session"),
            (true, false, 4096, "", true, true, "4 GB heap is the smallest that gets it"),
            (true, false, 3072, "", false, true, "a short machine keeps the 240 MB default: the cache comes out of the same RAM"),
            (false, true, 6144, "", true, false, "boost places its own GC profile, the cache still comes"),
            (false, false, 8192, "", false, false, "auto-tuning off and no boost: the launcher adds nothing"),
            (true, false, 8192, "-XX:ReservedCodeCacheSize=256M", false, true, "the player's own size wins"),
            (true, true, 8192, "", true, false, "boost on top of auto: one GC profile, from the boost"),
        ];
        for (auto, boost, heap, own, want_cache, want_gc, why) in cases {
            let got = tuned_flags_for(auto, own, boost, heap);
            assert_eq!(got.contains(&CODE_CACHE_FLAG.to_string()), want_cache, "{why}: {got:?}");
            assert_eq!(got.contains(&"-XX:+UseG1GC".to_string()), want_gc, "{why}: {got:?}");
            assert!(
                got.iter().filter(|f| f.starts_with("-XX:ReservedCodeCacheSize")).count() <= 1,
                "the JVM keeps the last of two sizes, a duplicate would silently replace the player's: {got:?}",
            );
        }
    }

    /// The start heap is added by auto-tuning only, stays under the ceiling and never beats the player's.
    #[test]
    fn the_start_heap_follows_auto_tuning_and_gives_way_to_the_player() {
        let xms = |v: &[String]| v.iter().find(|f| f.starts_with("-Xms")).cloned();
        assert_eq!(xms(&tuned_flags_for(true, "", false, 6144)).as_deref(), Some("-Xms2048M"));
        assert_eq!(xms(&tuned_flags_for(true, "", false, 3072)).as_deref(), Some("-Xms1536M"));
        assert_eq!(xms(&tuned_flags_for(true, "", false, 2048)).as_deref(), Some("-Xms1024M"));
        assert_eq!(xms(&tuned_flags_for(true, "", false, 1536)), None, "a short heap keeps the JVM default");
        assert_eq!(xms(&tuned_flags_for(true, "", true, 8192)), None, "the boost mode pre-touches the start heap");
        assert_eq!(xms(&tuned_flags_for(true, "-Xms512M", false, 8192)), None, "the player's own -Xms stands");
        assert_eq!(xms(&tuned_flags_for(false, "", false, 8192)), None, "auto-tuning off: the launcher adds nothing");
        for heap in [2048u32, 2500, 3072, 4095, 4096, 12288] {
            assert!(start_heap_mb(heap).is_none_or(|mb| mb <= heap / 2 + 512), "{heap}");
        }
    }

    /// enabled jars (mod id, file) -> heavy mods and the heap they add. Matching
    /// is exact on the id or on the jar's name stem: an addon is not its base mod.
    #[test]
    fn heavy_mods_are_recognised_by_id_or_jar_name() {
        let s = |list: &[&str]| list.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        type Case<'a> = (&'a [&'a str], &'a [&'a str], &'a [&'a str], u32, &'a str);
        let cases: [Case; 7] = [
            (&["distanthorizons"], &["DistantHorizons-2.1.2-a-1.20.1-fabric-forge.jar"], &["Distant Horizons"], 2048, "Distant Horizons — самый тяжёлый"),
            (&[], &["create-1.20.1-0.5.1.f.jar", "createaddition-1.20.1-1.2.4.jar"], &["Create"], 768, "без метаданных — по имени jar; аддон Create не считается вторым Create"),
            (&[], &["Oh_The_Biomes_Youll_Go-1.20.1-3.0.0.jar", "Terralith_1.20.x_v2.5.4.jar", "tectonic-fabric-1.20.1-2.4.1.jar"], &["Terralith", "Tectonic", "Oh The Biomes"], 1536, "генерация мира складывается"),
            (&["iris", "sodium"], &["iris-mc1.20.1-1.7.0.jar", "sodium-fabric-0.5.8.jar"], &["Iris"], 512, "шейдерный загрузчик"),
            (
                &["distanthorizons", "gtceu", "create", "mekanism", "ae2", "twilightforest"],
                &[],
                &["Distant Horizons", "GregTech", "Create", "Mekanism", "Applied Energistics 2", "Twilight Forest"],
                4096,
                "прибавка ограничена: дальше сборку описывает число модов",
            ),
            (&["creativecore"], &["CreativeCore_FABRIC_v2.11.30_mc1.20.1.jar"], &[], 0, "похожее имя — не Create"),
            (&[], &[], &[], 0, "ваниль"),
        ];
        for (ids, files, want, mb, why) in cases {
            let (names, extra) = heavy_pick(&s(ids), &s(files));
            assert_eq!(names, want.to_vec(), "{why}");
            assert_eq!(extra, mb, "{why}");
        }
    }

    /// (machine, integrated GPU) -> heap for a big pack. The GPU takes its memory
    /// from the same RAM, so a laptop without a card of its own keeps more for the
    /// system; the heap never drops under the minimum the game starts with.
    #[test]
    fn integrated_graphics_leave_the_system_more_memory() {
        let ask = HeapAsk { auto_tune: true, mods: 200, ..HeapAsk::default() };
        let cases: [(u64, bool, u32, &str); 6] = [
            (16384, false, 6144, "дискретная карта — как раньше"),
            (16384, true, 5120, "встройка на 16 ГБ: гигабайт системе"),
            (8192, true, 3072, "встройка на 8 ГБ"),
            (4096, true, 2048, "4 ГБ: не ниже минимума кучи"),
            (32768, true, 8192, "на 32 ГБ места хватает и встройке"),
            (0, true, 4096, "размер памяти неизвестен — не режем"),
        ];
        for (total, shared, want, why) in cases {
            let machine = Machine { total_mb: total, available_mb: 0, shared_gpu: shared, commit_free_mb: 0 };
            assert_eq!(heap_for(&ask, &machine), want, "{total} МБ, встройка {shared}: {why}");
        }
        let manual = HeapAsk { manual: 6144, auto_tune: true, mods: 200, heavy_mb: 2048, ..HeapAsk::default() };
        let laptop = Machine { total_mb: 16384, available_mb: 0, shared_gpu: true, commit_free_mb: 0 };
        assert_eq!(heap_for(&manual, &laptop), 6144, "ручную память игрока не трогают ни тяжёлые моды, ни встройка");
        let off = HeapAsk { auto_tune: false, mods: 200, heavy_mb: 2048, ..HeapAsk::default() };
        assert_eq!(heap_for(&off, &laptop), half_ram_of(16384), "автонастройка выключена — половина ОЗУ, как раньше");
    }

    /// Heavy mods raise the heap of a mid-size pack, still inside the machine.
    #[test]
    fn heavy_mods_raise_the_heap_within_the_machine() {
        let machine = Machine { total_mb: 32768, available_mb: 0, shared_gpu: false, commit_free_mb: 0 };
        let plain = HeapAsk { auto_tune: true, mods: 40, ..HeapAsk::default() };
        let heavy = HeapAsk { heavy_mb: 2048, ..plain };
        assert_eq!(heap_for(&plain, &machine), 4096);
        assert_eq!(heap_for(&heavy, &machine), 6144, "Distant Horizons даёт свои 2 ГБ");
        let small = Machine { total_mb: 8192, available_mb: 0, shared_gpu: false, commit_free_mb: 0 };
        assert_eq!(heap_for(&heavy, &small), 4096, "на 8 ГБ прибавка упирается в потолок машины");
    }

    #[test]
    fn gigabytes_read_as_a_person_writes_them() {
        for (mb, want) in [(1024, "1"), (1536, "1,5"), (2048, "2"), (768, "0,8"), (4096, "4")] {
            assert_eq!(gb_text(mb), want, "{mb} МБ");
        }
    }

    #[test]
    fn pretouch_is_not_part_of_the_default_profile() {
        assert!(
            !GC_FLAGS.contains(&PRETOUCH_FLAG),
            "{PRETOUCH_FLAG} резервирует всю кучу на старте: в автоматическом режиме это \
             неожиданно долгий запуск и требование иметь всю память физически свободной",
        );
    }
}
