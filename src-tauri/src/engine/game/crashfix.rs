// Turns a crash into a button: which mod to turn off, how much memory to give, which graphics driver to update to.
// Driver links lead to the NVIDIA, AMD and Intel sites, nothing is downloaded from there. Changes only the files of this modpack.
//! Turning a crash into something the player can press.
//!
//! The verdict itself comes from `analyze_crash`. What this module adds is the
//! step after it: which jar in THIS build the loader named, how much memory the
//! build actually needs, which Java its game version wants — and a command that
//! performs exactly the one action offered, so a fix is never "try removing
//! mods until it starts".

use serde::Serialize;
use std::io::Read;
use std::path::Path;

use crate::engine::*;
use super::launch::{APP_CONTROL_REASON, MOD_OFFLINE_REASON, PACK_STOPPED_REASON, OLD_MODLAUNCHER_JAVA8_REASON, VIDEO_MEMORY_REASON};
use super::crashcause::{crash_cause, frame_culprits, is_platform_id, is_platform_module, loader_findings, FrameCulprit, LoaderFinding, ModRef};

/// One button under the crash message. `kind` is a closed set the core knows
/// how to perform; `arg` is its only parameter and is re-checked when applied.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CrashAction {
    pub kind: String,
    pub label: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub arg: String,
    /// Why this is offered, in one line.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub hint: String,
    /// What «Починить сборку» will do, step by step, for the `fix-plan` action.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<String>,
    /// Whether «Починить сборку» performs this action as part of its plan. An
    /// alternative to another step (disable instead of update) stays a button.
    #[serde(skip)]
    in_plan: bool,
}

/// Actions that change the mod set of the build — the ones a repair plan is
/// made of. Anything else (memory, Java, a link) is its own button.
const PLAN_KINDS: [&str; 6] = ["add-mod", "install-deps", "install-dep", "set-mod-version", "update-loader", "disable-mod"];

const PLAN_MAX_STEPS: usize = 16;

const OLD_FORGE_JAVA_ARG: &str = "8u312";

impl CrashAction {
    fn new(kind: &str, label: String, arg: String, hint: &str) -> Self {
        Self { kind: kind.into(), label, arg, hint: hint.into(), steps: vec![], in_plan: PLAN_KINDS.contains(&kind) }
    }

    fn alternative(mut self) -> Self {
        self.in_plan = false;
        self
    }
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct CrashDiag {
    pub profile: String,
    pub reason: String,
    pub tail: String,
    /// Files in mods/ the loader complained about; without `loader_named` only a suspect for the
    /// search and the statistics, never named to the player.
    pub culprits: Vec<String>,
    pub actions: Vec<CrashAction>,
    /// Стабильный класс вылета для телеметрии: own_mod, skin_mod, missing_deps,
    /// wrong_mc, old_loader, wrong_loader, missing_renderer, mixin, conflict, api_mismatch, gpu, gpu_driver, amd_driver, gpu_fallback,
    /// oom, system_memory, java_version, jvm_fatal, auth_cert, resourcepack, no_log, unknown.
    pub kind: String,
    /// Первая осмысленная строка ошибки (≤2000 символов), без домашней папки,
    /// имени сборки, ника и токенов.
    pub cause: String,
    /// Первые 15 кадров стека этой ошибки через « | », вычищенные так же, как `cause`:
    /// по ним в телеметрии видно, в каком моде и методе упала игра.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub stack: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub log_file: Option<String>,
    /// Jar нашего мода, с которым шла игра: по нему рубильник на сервере считает вылеты точно по версии.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub mod_jar: String,
    /// How the process ended: decimal code, NTSTATUS in hex or `sig<N>`.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub exit: String,
    /// Fixes that took part in this launch (`LaunchPerf::fix`): crashes with and without them are compared.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub fixes: String,
    /// Секунд от старта процесса до выхода: отличает вылет на старте от выхода посреди игры.
    pub ran_s: u64,
    /// Кадр падения из hs_err_pid*.log (исключение и «Problematic frame»), без личных путей.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub native_frame: String,
    /// The loader itself named what broke (a refusal, a clash, a failed mixin, a duplicate), not a guess
    /// from the crash report or the stack. Only then does the launcher switch the named mods off by
    /// itself after the crash, with «Вернуть» in the notice.
    pub loader_named: bool,
    /// Crashes of this build in a row, this one included, since it last ran well.
    pub row: u32,
    /// Numbers of a hang from the mod's own report (`Freeze::detail`), or the line of the log our mod
    /// was taken out of the build for, or the one that names the failed mixin: the cause of the crash does not say it.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub detail: String,
    /// The advice to update the driver was given for this crash before (`driveradvice`): every button of
    /// the window does its work and starts the game again.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub driver_again: bool,
}

/// What is left to try when the driver advice has not helped.
pub(crate) struct DriverAgain {
    pub other_card: Option<GpuPref>,
    pub on_vulkan: bool,
    pub latest_mods: bool,
}

impl CrashDiag {
    /// Where a frozen game stood: nothing else in its log says it.
    pub(crate) fn with_freeze(mut self, freeze: Option<super::earlyexit::Freeze>) -> Self {
        if let Some(f) = freeze {
            self.cause = f.at;
            self.stack = f.stack;
            self.detail = f.detail;
        }
        self
    }

    /// What Windows had to give when the memory ran out: the log of the game does not say it.
    pub(crate) fn with_memory(mut self, memory: Option<super::sysmem::SystemMemory>) -> Self {
        if let Some(facts) = memory.map(|m| m.facts()).filter(|f| !f.is_empty()) {
            self.detail = facts;
        }
        self
    }

    /// The buttons that stand in place of the advice already given, the likeliest first.
    pub(crate) fn with_driver_again(mut self, again: Option<DriverAgain>) -> Self {
        let Some(again) = again else { return self };
        self.driver_again = true;
        let mut ways = vec![];
        if let Some(card) = again.other_card {
            ways.push(CrashAction::new("switch-gpu", "Другая видеокарта".into(), card.as_str().into(), "Падение произошло внутри драйвера"));
        }
        if again.on_vulkan {
            self.actions.retain(|a| a.kind != "use-opengl");
            ways.push(CrashAction::new("use-opengl", "Перейти на OpenGL".into(), String::new(), "Vulkan не справился с этой видеокартой"));
        }
        if let Some(mods) = again.latest_mods.then(|| latest_mods_to_switch_off(&self.profile)).flatten() {
            if let Ok(arg) = serde_json::to_string(&mods) {
                let mut off = CrashAction::new("disable-added", format!("Выключить последние моды ({})", mods.len()), arg, "Падение произошло внутри драйвера");
                off.steps = mods;
                ways.push(off);
            }
        }
        let bare = ways.is_empty() && !self.actions.iter().any(|a| a.kind == "use-opengl");
        if bare && self.reason == super::driveradvice::AGAIN_REASON {
            self.reason = super::driveradvice::AGAIN_BARE_REASON.to_string();
        }
        self.actions.splice(0..0, ways);
        self
    }

    pub fn with_row(mut self, row: u32) -> Self {
        self.row = row;
        self
    }

    pub fn with_run(mut self, ran_s: u64, native_frame: String) -> Self {
        self.ran_s = ran_s;
        self.native_frame = native_frame;
        self
    }

    pub fn classified(mut self, kind: &str, cause: String) -> Self {
        self.kind = kind.to_string();
        self.cause = cause;
        self
    }

    pub fn with_stack(mut self, stack: String) -> Self {
        self.stack = stack;
        self
    }

    pub fn with_mod_jar(mut self, jar: &str) -> Self {
        self.mod_jar = jar.to_string();
        self
    }

    pub fn with_blame(mut self, told: String) -> Self {
        if self.detail.is_empty() {
            self.detail = told;
        }
        self
    }

    pub fn with_log_file(mut self, log_file: Option<String>) -> Self {
        self.log_file = log_file;
        self
    }

    pub fn with_fixes(mut self, fixes: String) -> Self {
        self.fixes = fixes;
        self
    }

    pub fn with_exit(mut self, exit: String) -> Self {
        self.exit = exit;
        self
    }
}

/// Java the game version needs. The mapping is Mojang's own: 26.x (new
/// year-based numbering) moved to 25, 1.20.5 moved to 21, 1.17 moved to 17,
/// everything older still runs on 8.
pub(crate) fn java_major_for(version: &str) -> u64 {
    let parts: Vec<&str> = version.split(['.', '-', ' ']).take(3).collect();
    let num = |i: usize| parts.get(i).and_then(|p| p.parse::<u32>().ok());
    // Снапшот («25w05a», «26w14a») начинается с года: 26-й год — это уже
    // 26.x на Java 25, всё раньше — 1.21.x на Java 21.
    let lead: u32 = parts
        .first()
        .map(|p| p.chars().take_while(char::is_ascii_digit).collect::<String>())
        .and_then(|d| d.parse().ok())
        .unwrap_or(0);
    let (major, minor, patch) = match num(0) {
        Some(m) => (m, num(1).unwrap_or(0), num(2).unwrap_or(0)),
        None => return if lead >= 26 { 25 } else { 21 },
    };
    if major != 1 {
        return if major >= 26 { 25 } else { 21 };
    }
    match (minor, patch) {
        (m, _) if m >= 21 => 21,
        (20, p) if p >= 5 => 21,
        (m, _) if m >= 17 => 17,
        _ => 8,
    }
}

/// Matches a name the loader printed against the jars actually in the build.
/// Loaders quote either the human title ("Sodium") or the mod id ("sodium"),
/// and neither is the file name — so both are compared, case-insensitively.
fn file_for_mod(profile: &str, name: &str) -> Option<String> {
    let want = name.trim().to_lowercase();
    if want.is_empty() {
        return None;
    }
    let metas = local_meta_map(profile, "mod");
    let hit = metas.values().find(|m| {
        m.mod_id.to_lowercase() == want
            || m.title.to_lowercase() == want
            || m.provides.iter().any(|p| p.to_lowercase() == want)
    });
    if let Some(m) = hit {
        return Some(m.file_name.clone());
    }
    // Falling back to the file name catches jars the metadata reader could not
    // open — usually the very ones that break the loader.
    let squashed: String = want.chars().filter(|c| c.is_alphanumeric()).collect();
    metas
        .keys()
        .find(|f| {
            let plain: String = f.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect();
            !squashed.is_empty() && plain.starts_with(&squashed)
        })
        .cloned()
}

/// The class a too-old Java refused and the Java it was compiled for, in both
/// wordings: «… has been compiled by a more recent version … (class file version
/// 65.0)» from Java 9 on, «… : Unsupported major.minor version 65.0» from Java 8.
fn newer_class(log: &str) -> Option<(String, u64)> {
    const MARK: &str = "UnsupportedClassVersionError: ";
    let at = log.find(MARK)?;
    let line = log[at + MARK.len()..].lines().next()?;
    let class = line.split_whitespace().next()?.trim_end_matches(':').replace('.', "/");
    let version = ["class file version ", "major.minor version "].iter().find_map(|w| line.find(w).map(|i| &line[i + w.len()..]))?;
    let digits: String = version.chars().take_while(char::is_ascii_digit).collect();
    let needs = digits.parse::<u64>().ok()?.checked_sub(44)?;
    (!class.is_empty()).then_some((class, needs))
}

const CLASS_FILE_JAVA_OFFSET: u16 = 44;

fn class_file_java(head: &[u8]) -> Option<u64> {
    let [0xCA, 0xFE, 0xBA, 0xBE, _, _, hi, lo, ..] = *head else { return None };
    u16::from_be_bytes([hi, lo]).checked_sub(CLASS_FILE_JAVA_OFFSET).map(u64::from)
}

const CLASSES_SAMPLED: usize = 16;

fn jar_java(path: &Path) -> Option<u64> {
    let mut jar = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
    let names: Vec<String> = jar
        .file_names()
        .filter(|n| n.ends_with(".class") && !n.starts_with("META-INF/") && !n.ends_with("module-info.class"))
        .take(CLASSES_SAMPLED)
        .map(str::to_string)
        .collect();
    names
        .iter()
        .filter_map(|name| {
            let mut head = [0u8; 8];
            jar.by_name(name).ok()?.read_exact(&mut head).ok()?;
            class_file_java(&head)
        })
        .max()
}

fn jars_built_for_newer_java(profile: &str, java: u64) -> Vec<String> {
    let Ok(dir) = std::fs::read_dir(profile_dir(profile).join(content_dir("mod"))) else { return vec![] };
    let mut out: Vec<String> = dir
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let newer = name.to_ascii_lowercase().ends_with(".jar") && jar_java(&e.path()).is_some_and(|built| built > java);
            newer.then_some(name)
        })
        .collect();
    out.sort();
    out
}

/// The enabled jar in mods/ that carries `class` (slashes, no `.class`).
fn jar_with_class(profile: &str, class: &str) -> Option<String> {
    let mods = profile_dir(profile).join(content_dir("mod"));
    let entry = format!("{}.class", class);
    std::fs::read_dir(mods).ok()?.flatten().find_map(|e| {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.to_ascii_lowercase().ends_with(".jar") {
            return None;
        }
        let mut jar = zip::ZipArchive::new(std::fs::File::open(e.path()).ok()?).ok()?;
        let found = jar.by_name(&entry).is_ok();
        found.then_some(name)
    })
}

fn profile_version(profile: &str) -> String {
    load_profiles().into_iter().find(|p| p.name == profile).map(|p| p.version).unwrap_or_default()
}

const DRIVER_LINKS: [(&str, &str); 3] = [
    ("nvidia", "https://www.nvidia.com/Download/index.aspx"),
    ("amd", "https://www.amd.com/en/support"),
    ("intel", "https://www.intel.com/content/www/us/en/download-center/home.html"),
];

/// Vendor page for the card the game runs on: a discrete one wins over the integrated Intel.
fn installed_driver_url() -> &'static str {
    const AMD: u32 = 0x1002;
    const NVIDIA: u32 = 0x10DE;
    let cards = super::gpu::adapter_drivers();
    let url_of = |vendor: u32| DRIVER_LINKS.iter().find(|(name, _)| match vendor {
        NVIDIA => *name == "nvidia",
        AMD => *name == "amd",
        _ => *name == "intel",
    }).copied();
    let pick = cards.iter().map(|c| c.vendor).find(|v| *v == NVIDIA || *v == AMD).or_else(|| cards.first().map(|c| c.vendor));
    pick.and_then(url_of).map_or(DRIVER_LINKS[0].1, |(_, url)| url)
}

fn driver_link(reason: &str) -> Option<(&'static str, &'static str)> {
    let low = reason.to_lowercase();
    DRIVER_LINKS.iter().find(|(vendor, _)| low.contains(vendor)).copied()
}

pub(crate) const RENDERER_MISSING_REASON: &str = "Моду не хватает рендерера Fabric: так бывает, когда в сборке Sodium без мода Indium.";

const RENDERER_MISSING_MARKERS: [&str; 2] = ["no fabric renderer found", "fabric rendering api is not available"];

pub(crate) fn renderer_missing(low: &str) -> bool {
    RENDERER_MISSING_MARKERS.iter().any(|m| low.contains(m))
}

/// A mod the crash dialog may add on its own. The webview passes only the slug
/// back; the Modrinth project comes from this table, never from the payload.
pub(crate) struct Companion {
    pub slug: &'static str,
    pub project_id: &'static str,
    pub title: &'static str,
}

pub(crate) const COMPANIONS: [Companion; 1] = [Companion { slug: "indium", project_id: "Orvt0mRa", title: "Indium" }];

fn companion(slug: &str) -> Option<&'static Companion> {
    COMPANIONS.iter().find(|c| c.slug == slug)
}

/// Sodium implements the Fabric Rendering API itself since 0.6; older builds
/// switch Indigo off and leave FRAPI mods without a renderer unless Indium is
/// installed. Accepts both the jar version ("0.5.13+mc1.20.1") and the Modrinth
/// version number ("mc1.20.1-0.5.13-fabric").
pub(crate) fn sodium_lacks_frapi(version: &str) -> bool {
    let v = version.trim().to_lowercase();
    let core = match v.strip_prefix("mc") {
        Some(rest) => rest.split_once('-').map(|(_, r)| r).unwrap_or(""),
        None => v.as_str(),
    };
    let mut parts = core.split(|c: char| !c.is_ascii_digit()).filter(|p| !p.is_empty());
    let major: u32 = match parts.next().and_then(|p| p.parse().ok()) {
        Some(n) => n,
        None => return false,
    };
    let minor: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    major == 0 && minor < 6
}

fn renderer_companion(profile: &str) -> Option<&'static Companion> {
    let metas = local_meta_map(profile, "mod");
    if metas.values().any(|m| m.mod_id.eq_ignore_ascii_case("indium")) {
        return None;
    }
    let sodium = metas.values().find(|m| m.mod_id.eq_ignore_ascii_case("sodium"));
    match sodium {
        Some(m) if !sodium_lacks_frapi(&m.version) => None,
        _ => companion("indium"),
    }
}

/// Files of the build that came from Modrinth or CurseForge: only those can
/// be switched to another version of the same mod. A catalogue mod is left out
/// — the Modrinth endpoint does not know it, so «Обновить» would only 404; the
/// player still gets «Отключить».
fn sourced_files(profile: &str) -> Vec<String> {
    load_content_manifest(profile)
        .into_iter()
        .filter(|e| e.kind == "mod" && !e.project_id.is_empty() && !is_catalog_project(&e.project_id))
        .map(|e| e.file_name)
        .collect()
}

fn is_own(m: &ModRef) -> bool {
    m.id.eq_ignore_ascii_case("millida") || m.name.eq_ignore_ascii_case("millida")
}

/// Whether the loader named a mod of the player's as the cause. «Suspected Mods» of a crash report is
/// the game's guess from the stack, and our own mod is left to its quarantine: neither counts.
fn named_by_loader(findings: &[LoaderFinding]) -> bool {
    findings.iter().any(|f| match f {
        LoaderFinding::MissingMinecraft | LoaderFinding::Suspected { .. } => false,
        LoaderFinding::Requires { by, dep, .. } => !is_own(by) && dep.id != "java",
        LoaderFinding::Incompatible { other, .. } => !is_own(other),
        LoaderFinding::MixinFailed { by } | LoaderFinding::FailedToLoad { by } => !is_own(by),
        LoaderFinding::WrongLoader { .. } | LoaderFinding::WrongGame { .. } | LoaderFinding::Duplicate { .. } => true,
        // Settled into a duplicate or a misfit file when the build has the files at hand.
        LoaderFinding::PackageClash { .. } => false,
    })
}

/// Loaders need a newer build of themselves; no mod download fixes that.
pub(crate) fn is_loader_id(id: &str) -> bool {
    is_platform_id(id) && !matches!(id, "minecraft" | "java")
}

/// The loader a requirement names is the one the build runs: a Fabric mod
/// asking for Forge is a wrong-loader jar, and no loader update helps it.
/// The loader of the build; `None` when there is no such build.
fn loader_of(profile: &str) -> Option<String> {
    load_profiles().into_iter().find(|p| p.name == profile).map(|p| p.loader.unwrap_or_default().to_lowercase())
}

fn loader_serves(loader: &str, dep_id: &str) -> bool {
    match dep_id {
        "fabricloader" | "fabric-loader" => loader == "fabric",
        "quilt_loader" | "quilt-loader" => loader == "quilt",
        "forge" => loader == "forge",
        "neoforge" => loader == "neoforge",
        "fml" | "javafml" => loader == "forge" || loader == "neoforge",
        _ => false,
    }
}

type FileOf<'a> = &'a dyn Fn(&str) -> Option<String>;
type HasSource<'a> = &'a dyn Fn(&str) -> bool;

fn file_of_ref(file_of: FileOf, m: &ModRef) -> Option<String> {
    file_of(m.name.as_str()).or_else(|| file_of(m.id.as_str()))
}

const RANGE_MAX_CHARS: usize = 80;

/// Several addons asking for their own version of one mod become one button:
/// the ranges are joined, since a space-separated range is read as all of them.
fn merge_version_ranges(have: &str, add: &str) -> Option<String> {
    let (file, have_range) = have.split_once('|')?;
    let (add_file, add_range) = add.split_once('|')?;
    if file != add_file {
        return None;
    }
    let range = match (have_range, add_range) {
        (h, a) if h == a || a == "*" => h.to_string(),
        ("*", a) => a.to_string(),
        (h, a) => format!("{} {}", h, a),
    };
    (range.len() <= RANGE_MAX_CHARS).then(|| format!("{}|{}", file, range))
}

fn add_action(out: &mut Vec<(CrashAction, Option<String>)>, a: CrashAction, file: Option<String>) {
    if out.iter().any(|(x, _)| x.kind == a.kind && x.arg == a.arg) {
        return;
    }
    if a.kind == "set-mod-version" || a.kind == "install-dep" {
        if let Some((same, _)) = out.iter_mut().find(|(x, _)| x.kind == a.kind && x.label == a.label) {
            if let Some(arg) = merge_version_ranges(&same.arg, &a.arg) {
                same.arg = arg;
                same.hint = format!("{}; {}", same.hint, a.hint);
            }
            return;
        }
    }
    out.push((a, file));
}

/// Two mods refuse each other, and `mod_` is the one that stays. Embeddium and Sodium for NeoForge each
/// name the other: the plan switched both off, Iris and the Sodium addons were left without a renderer,
/// and the game went down again after the repair (116 computers in three days, 27.12.2026). The one a
/// third mod refuses goes; of the two renderers it is Embeddium, which Iris and the addons never take;
/// otherwise the one named first.
fn stays_of_pair(findings: &[LoaderFinding], mod_: &ModRef, rival: &ModRef) -> bool {
    let refuses = |a: &ModRef, b: &ModRef| findings.iter().position(|f| matches!(f, LoaderFinding::Incompatible { by, other } if by.id == a.id && other.id == b.id));
    let (Some(refused), Some(refuses_back)) = (refuses(rival, mod_), refuses(mod_, rival)) else { return false };
    let third = |m: &ModRef, pair: &ModRef| findings.iter().any(|f| matches!(f, LoaderFinding::Incompatible { by, other } if other.id == m.id && by.id != pair.id));
    match (third(mod_, rival), third(rival, mod_)) {
        (true, false) => false,
        (false, true) => true,
        _ if mod_.id == "embeddium" && rival.id == "sodium" => false,
        _ if mod_.id == "sodium" && rival.id == "embeddium" => true,
        _ => refused > refuses_back,
    }
}

/// What to do about each thing the loader refused, most direct fix first:
/// fetch a missing dependency in the version asked for, move a mod to the
/// version the build needs, and only when that is impossible switch it off.
/// Returns each action with the jar it is about, when there is one.
fn finding_actions(findings: &[LoaderFinding], file_of: FileOf, has_source: HasSource) -> Vec<(CrashAction, Option<String>)> {
    let mut out: Vec<(CrashAction, Option<String>)> = vec![];
    for f in findings {
        match f {
            LoaderFinding::MissingMinecraft => return Vec::new(),
            LoaderFinding::Requires { by, dep, range, present } => {
                if is_own(by) || dep.id == "java" {
                    continue;
                }
                let by_file = file_of_ref(file_of, by);
                if is_platform_id(&dep.id) {
                    let Some(file) = by_file else { continue };
                    if !is_loader_id(&dep.id) && has_source(file.as_str()) {
                        add_action(
                            &mut out,
                            CrashAction::new(
                                "set-mod-version",
                                format!("Сменить версию «{}»", by.name),
                                format!("{}|*", file),
                                "Поставим версию мода под игру этой сборки",
                            ),
                            Some(file.clone()),
                        );
                        add_action(
                            &mut out,
                            CrashAction::new("disable-mod", format!("Отключить «{}»", by.name), file.clone(), "Мод собран под другую версию игры")
                                .alternative(),
                            Some(file),
                        );
                    } else if is_loader_id(&dep.id) {
                        // Чаще всего у сборки закреплён старый загрузчик (импорт, старый
                        // модпак), а мод просит новее: 9 из 15 свежих разборов сборок
                        // 10.10.2026. Отключать мод — терять его; новый загрузчик той же
                        // версии игры сборку не ломает.
                        add_action(
                            &mut out,
                            CrashAction::new(
                                "update-loader",
                                "Обновить загрузчик".into(),
                                format!("{}|{}", dep.id, range),
                                &format!("«{}» нужен загрузчик {}", by.name, range),
                            ),
                            Some(file.clone()),
                        );
                        add_action(
                            &mut out,
                            CrashAction::new("disable-mod", format!("Отключить «{}»", by.name), file.clone(), "Моду нужен загрузчик новее, чем в сборке")
                                .alternative(),
                            Some(file),
                        );
                    } else {
                        add_action(&mut out, CrashAction::new("disable-mod", format!("Отключить «{}»", by.name), file.clone(), "Мод собран под другую версию игры"), Some(file));
                    }
                    continue;
                }
                match present {
                    None => {
                        add_action(
                            &mut out,
                            CrashAction::new(
                                "install-dep",
                                format!("Поставить «{}»", dep.name),
                                format!("{}|{}", dep.id, range),
                                &format!("Нужен моду «{}»", by.name),
                            ),
                            None,
                        );
                        if let Some(file) = by_file {
                            add_action(
                                &mut out,
                                CrashAction::new("disable-mod", format!("Отключить «{}»", by.name), file.clone(), &format!("Ему нужен «{}»", dep.name))
                                    .alternative(),
                                Some(file),
                            );
                        }
                    }
                    Some(have) => {
                        let dep_file = file_of_ref(file_of, dep).filter(|f| has_source(f.as_str()));
                        match (dep_file, by_file) {
                            (Some(file), _) => add_action(
                                &mut out,
                                CrashAction::new(
                                    "set-mod-version",
                                    format!("Сменить версию «{}»", dep.name),
                                    format!("{}|{}", file, range),
                                    &format!("«{}» нужна версия {}, а стоит {}", by.name, range, have),
                                ),
                                Some(file),
                            ),
                            (None, Some(file)) => add_action(
                                &mut out,
                                CrashAction::new(
                                    "disable-mod",
                                    format!("Отключить «{}»", by.name),
                                    file.clone(),
                                    &format!("Ему нужна другая версия «{}»", dep.name),
                                ),
                                Some(file),
                            ),
                            (None, None) => {}
                        }
                    }
                }
            }
            LoaderFinding::Incompatible { by, other } => {
                if is_own(other) || stays_of_pair(findings, other, by) {
                    continue;
                }
                if let Some(file) = file_of_ref(file_of, other) {
                    add_action(
                        &mut out,
                        CrashAction::new("disable-mod", format!("Отключить «{}»", other.name), file.clone(), &format!("Несовместим с «{}»", by.name)),
                        Some(file),
                    );
                }
            }
            LoaderFinding::PackageClash { .. } => {}
            LoaderFinding::MixinFailed { by } | LoaderFinding::FailedToLoad { by } | LoaderFinding::Suspected { by } => {
                if is_own(by) {
                    continue;
                }
                let Some(file) = file_of_ref(file_of, by) else { continue };
                let why = match f {
                    LoaderFinding::Suspected { .. } => "Отчёт о вылете указывает на этот мод",
                    LoaderFinding::FailedToLoad { .. } => "Загрузчик не смог его запустить",
                    _ => "Мод не подошёл к игре или соседним модам",
                };
                blame_actions(&mut out, &by.name, file, why, has_source);
            }
            LoaderFinding::WrongLoader { file, loader } => {
                let why = format!("Это мод для {}", loader);
                if has_source(file.as_str()) {
                    add_action(
                        &mut out,
                        CrashAction::new("set-mod-version", format!("Заменить «{}»", file), format!("{}|*", file), "Поставим его версию под загрузчик сборки"),
                        Some(file.clone()),
                    );
                    add_action(&mut out, CrashAction::new("disable-mod", format!("Отключить «{}»", file), file.clone(), &why).alternative(), Some(file.clone()));
                } else {
                    add_action(&mut out, CrashAction::new("disable-mod", format!("Отключить «{}»", file), file.clone(), &why), Some(file.clone()));
                }
            }
            LoaderFinding::WrongGame { file } => {
                let why = "Мод собран под другую версию игры";
                if has_source(file.as_str()) {
                    add_action(
                        &mut out,
                        CrashAction::new("set-mod-version", format!("Заменить «{}»", file), format!("{}|*", file), "Поставим его версию под игру этой сборки"),
                        Some(file.clone()),
                    );
                    add_action(&mut out, CrashAction::new("disable-mod", format!("Отключить «{}»", file), file.clone(), why).alternative(), Some(file.clone()));
                } else {
                    add_action(&mut out, CrashAction::new("disable-mod", format!("Отключить «{}»", file), file.clone(), why), Some(file.clone()));
                }
            }
            LoaderFinding::Duplicate { id, files } => {
                // `settle_duplicates` puts the newest copy last: that one stays.
                let Some(kept) = files.last().cloned() else { continue };
                for extra in files.iter().filter(|f| **f != kept) {
                    add_action(
                        &mut out,
                        CrashAction::new(
                            "disable-mod",
                            format!("Отключить дубль «{}»", extra),
                            extra.clone(),
                            &format!("Второй файл «{}» — останется {}", id, kept),
                        ),
                        Some(extra.clone()),
                    );
                }
            }
        }
    }
    // A new version of a mod comes back switched on: next to «Отключить» it undid it.
    let off: Vec<String> = out.iter().filter(|(a, _)| a.kind == "disable-mod" && a.in_plan).map(|(a, _)| a.arg.clone()).collect();
    out.retain(|(a, _)| !(a.kind == "set-mod-version" && a.in_plan && off.iter().any(|f| a.arg.split_once('|').is_some_and(|(file, _)| file == f))));
    out
}

/// A mod named as the one that broke: its newest version when the build knows
/// where it came from, switching it off as the alternative; only switching it
/// off for a hand-dropped jar.
fn blame_actions(out: &mut Vec<(CrashAction, Option<String>)>, name: &str, file: String, why: &str, has_source: HasSource) {
    let off = CrashAction::new("disable-mod", format!("Отключить «{}»", name), file.clone(), why);
    if has_source(file.as_str()) {
        add_action(
            out,
            CrashAction::new(
                "set-mod-version",
                format!("Обновить «{}»", name),
                format!("{}|*", file),
                "Поставим его последнюю версию под эту сборку",
            ),
            Some(file.clone()),
        );
        add_action(out, off.alternative(), Some(file));
    } else {
        add_action(out, off, Some(file));
    }
}

fn linked_actions(out: &mut Vec<(CrashAction, Option<String>)>, name: &str, file: String, why: &str, has_source: HasSource) {
    if has_source(file.as_str()) {
        add_action(out, CrashAction::new("set-mod-version", format!("Обновить «{}»", name), format!("{}|*", file), why), None);
    }
}

type JarsOf<'a> = &'a dyn Fn(&str) -> Vec<String>;
type VersionOf<'a> = &'a dyn Fn(&str) -> Option<String>;

/// Every duplicate gets its files from the build when the loader did not list
/// them (Quilt, Fabric), and the files go oldest first, so the newest version
/// is the one kept. A copy whose version cannot be read counts as the oldest.
fn settle_duplicates(findings: Vec<LoaderFinding>, jars_of: JarsOf, version_of: VersionOf) -> Vec<LoaderFinding> {
    findings
        .into_iter()
        .filter_map(|f| match f {
            LoaderFinding::Duplicate { id, files } => {
                let mut files = if files.len() < 2 { jars_of(id.as_str()) } else { files };
                if files.len() < 2 {
                    return None;
                }
                files.sort_by(|a, b| match (version_of(a), version_of(b)) {
                    (Some(x), Some(y)) => cmp_version(&x, &y),
                    (None, Some(_)) => std::cmp::Ordering::Less,
                    (Some(_), None) => std::cmp::Ordering::Greater,
                    (None, None) => std::cmp::Ordering::Equal,
                });
                Some(LoaderFinding::Duplicate { id, files })
            }
            other => Some(other),
        })
        .collect()
}

/// Enabled jars of the build that register `id`.
fn enabled_jars_with_id(profile: &str, metas: &std::collections::HashMap<String, LocalMeta>, id: &str) -> Vec<String> {
    let mods = profile_dir(profile).join(content_dir("mod"));
    let mut out: Vec<String> = metas
        .values()
        .filter(|m| m.mod_id.eq_ignore_ascii_case(id) && mods.join(&m.file_name).is_file())
        .map(|m| m.file_name.clone())
        .collect();
    out.sort();
    out
}

/// `com/foo/bar/Baz` -> `com/foo/bar/`. Two levels are too generic to name a
/// mod (`com/example/`), so a package needs at least three.
fn class_package(class: &str) -> Option<String> {
    let (pkg, _) = class.rsplit_once('/')?;
    (pkg.matches('/').count() >= 2).then(|| format!("{}/", pkg))
}

/// For each class, the enabled jar that carries it, or failing that a jar with
/// classes in its package. Each jar is opened once for all of them.
fn jars_owning(profile: &str, classes: &[String]) -> Vec<Option<String>> {
    let mut exact: Vec<Option<String>> = vec![None; classes.len()];
    let mut near: Vec<Option<String>> = vec![None; classes.len()];
    let packages: Vec<Option<String>> = classes.iter().map(|c| class_package(c.as_str())).collect();
    let Ok(dir) = std::fs::read_dir(profile_dir(profile).join(content_dir("mod"))) else { return exact };
    for e in dir.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.to_ascii_lowercase().ends_with(".jar") {
            continue;
        }
        let Ok(file) = std::fs::File::open(e.path()) else { continue };
        let Ok(mut jar) = zip::ZipArchive::new(file) else { continue };
        for (i, class) in classes.iter().enumerate() {
            if exact[i].is_none() && jar.by_name(&format!("{}.class", class)).is_ok() {
                exact[i] = Some(name.clone());
            }
        }
        let open: Vec<usize> = (0..classes.len()).filter(|&i| exact[i].is_none() && near[i].is_none() && packages[i].is_some()).collect();
        if open.is_empty() {
            continue;
        }
        for entry in jar.file_names() {
            for &i in &open {
                if near[i].is_none() && packages[i].as_deref().is_some_and(|p| entry.starts_with(p)) {
                    near[i] = Some(name.clone());
                }
            }
        }
    }
    exact.into_iter().zip(near).map(|(e, n)| e.or(n)).collect()
}

/// Enabled jars that carry classes of this very package themselves, not in a jar inside them.
fn jars_with_package(profile: &str, package: &str) -> Vec<String> {
    let dir = profile_dir(profile).join(content_dir("mod"));
    let prefix = format!("{}/", package.replace('.', "/"));
    super::goodrun::enabled_mod_files(profile)
        .into_iter()
        .filter(|name| {
            let Ok(file) = std::fs::File::open(dir.join(name)) else { return false };
            let Ok(jar) = zip::ZipArchive::new(file) else { return false };
            let own = jar.file_names().any(|n| n.strip_prefix(prefix.as_str()).is_some_and(|rest| rest.ends_with(".class") && !rest.contains('/')));
            own
        })
        .collect()
}

/// «The requested compatibility level JAVA_25 could not be set»: the mixins of a mod are compiled for a newer Java than the
/// build runs, which means a newer game, and neither the message nor its stack says whose they are. 75 computers in 60
/// hours of 26–28.12.2026 were told to read the log.
pub(crate) fn refused_java_level(text: &str) -> Option<&str> {
    let (_, rest) = text.split_once("The requested compatibility level ")?;
    let (level, after) = rest.split_once(' ')?;
    (level.starts_with("JAVA_") && after.starts_with("could not be set")).then_some(level)
}

/// Whether a jar brings mixins of this level itself, not in a jar inside it.
fn asks_java_level(jar: &Path, level: &str) -> bool {
    let Ok(Ok(mut jar)) = std::fs::File::open(jar).map(zip::ZipArchive::new) else { return false };
    let configs: Vec<String> = jar.file_names().filter(|n| !n.contains('/') && n.ends_with(".json") && n.contains("mixin")).map(str::to_string).collect();
    configs.into_iter().any(|name| {
        let Ok(entry) = jar.by_name(&name) else { return false };
        let mut text = String::new();
        // A config is a few kilobytes; the cap keeps a crafted one from filling the memory.
        entry.take(256 * 1024).read_to_string(&mut text).is_ok()
            && serde_json::from_str::<serde_json::Value>(&text).is_ok_and(|v| v["compatibilityLevel"].as_str() == Some(level))
    })
}

fn jars_asking_java_level(profile: &str, level: &str) -> Vec<String> {
    let dir = profile_dir(profile).join(content_dir("mod"));
    super::goodrun::enabled_mod_files(profile).into_iter().filter(|name| asks_java_level(&dir.join(name), level)).collect()
}

/// Two copies of one package: with a module of the loader the file is for another version of it,
/// with another mod the build has the same mod twice under two names.
fn settle_package_clashes(findings: Vec<LoaderFinding>, jars: &dyn Fn(&str) -> Vec<String>) -> Vec<LoaderFinding> {
    findings
        .into_iter()
        .map(|f| {
            let LoaderFinding::PackageClash { a, b, package } = &f else { return f };
            let (loader_side, other) = if is_platform_module(a) { (true, b) } else { (is_platform_module(b), a) };
            let mut files = jars(package);
            match files.len() {
                1 if loader_side => LoaderFinding::FailedToLoad { by: ModRef { name: other.clone(), id: files.remove(0) } },
                2 if !loader_side => LoaderFinding::Duplicate { id: a.clone(), files },
                _ => f,
            }
        })
        .collect()
}

/// Minecraft 26.2+ draws through Vulkan or OpenGL, as this line of options.txt says.
const GRAPHICS_BACKEND: &str = "preferredGraphicsBackend";

/// The game died of an error Vulkan itself returned.
fn vulkan_failed(low: &str) -> bool {
    low.lines().any(|l| l.contains("vk_error_") && (l.contains("exception") || l.contains("error]")))
}

/// How many links of the exception chain are matched against jars: past the
/// first few the frames are the game calling the mod, not the mod failing.
const FRAME_CANDIDATES: usize = 4;

/// Errors the JVM throws when a mod calls into another mod of a different version than it was built against.
const LINKAGE_ERRORS: [&str; 5] = [
    "java.lang.NoSuchMethodError",
    "java.lang.NoSuchFieldError",
    "java.lang.AbstractMethodError",
    "java.lang.NoClassDefFoundError",
    "java.lang.IncompatibleClassChangeError",
];

/// Packages no mod jar of the build carries: the JDK and the game.
const NOT_A_MOD: [&str; 6] = ["java/", "javax/", "jdk/", "sun/", "net/minecraft/", "com/mojang/"];

/// Classes the linkage error of the crash names, in jar form («net/caffeinemc/mods/sodium/…/MutableQuadViewWrapper»):
/// the mod that threw was built against another version of the mod that owns them. On 26.2 Fabric, 30 days
/// to 20.12.2026, More Culling 1.8.2 next to Sodium 0.9.4 crashed for 1 934 installs and 1.8.4 next to an
/// older Sodium for 779 more: updating only the mod in the frames fixes one of the two, never both.
/// Read from the fatal cause, not the whole log: mods log caught NoClassDefFoundError for optional integrations.
fn linkage_classes(cause: &str) -> Vec<String> {
    let Some(at) = LINKAGE_ERRORS.iter().filter_map(|e| cause.find(*e).map(|i| i + e.len())).min() else {
        return vec![];
    };
    let message = cause[at..].split(" | ").next().unwrap_or("");
    let mut out: Vec<String> = vec![];
    for token in message.split(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '.' | '/' | '_' | '$'))) {
        let parts: Vec<&str> = token.split(['.', '/']).filter(|p| !p.is_empty()).collect();
        let Some(class_at) = parts.iter().position(|p| p.starts_with(|c: char| c.is_ascii_uppercase())) else {
            continue;
        };
        if class_at < 2 || !parts[..class_at].iter().all(|p| p.starts_with(|c: char| c.is_ascii_lowercase())) {
            continue;
        }
        let outer = parts[class_at].split('$').next().unwrap_or(parts[class_at]);
        let class = format!("{}/{}", parts[..class_at].join("/"), outer);
        if NOT_A_MOD.iter().any(|p| class.starts_with(p)) || out.contains(&class) {
            continue;
        }
        out.push(class);
        if out.len() == 3 {
            break;
        }
    }
    out
}

/// The mod whose code the fatal exception came out of, when the loader itself named nobody. Its file
/// is a suspect and nothing more: Moonlight was named for a texture it had not found and Dynamic FPS
/// for a layer our own mod draws, and switching the suspect off helped no more often than doing
/// nothing (37 % of builds ran after it, 42 % without, December 2026). Buttons come only with a
/// linkage error: there the JVM itself writes which class of which mod does not fit.
fn frame_actions(profile: &str, log_text: &str, has_source: HasSource) -> (Option<String>, Vec<(CrashAction, Option<String>)>) {
    let hints: Vec<FrameCulprit> = frame_culprits(log_text).into_iter().take(FRAME_CANDIDATES).collect();
    if hints.is_empty() {
        return (None, vec![]);
    }
    let classes: Vec<String> = hints
        .iter()
        .filter_map(|h| match h {
            FrameCulprit::Class(c) => Some(c.clone()),
            FrameCulprit::Mixin(_) => None,
        })
        .collect();
    let owners = if classes.is_empty() { vec![] } else { jars_owning(profile, &classes) };
    let file = hints.iter().find_map(|h| match h {
        FrameCulprit::Mixin(id) => file_for_mod(profile, id),
        FrameCulprit::Class(c) => classes.iter().position(|x| x == c).and_then(|i| owners.get(i).cloned().flatten()),
    });
    let Some(file) = file else { return (None, vec![]) };
    let metas = local_meta_map(profile, "mod");
    let meta = metas.get(&file);
    let id = meta.map(|m| m.mod_id.to_lowercase()).unwrap_or_default();
    let name = meta
        .map(|m| if m.title.is_empty() { m.mod_id.clone() } else { m.title.clone() })
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| file.clone());
    if is_own(&ModRef { name: name.clone(), id }) {
        return (None, vec![]);
    }
    let mut out = vec![];
    // A linkage error names the other side of the call: the newest of both is the pair that matches.
    let linked = linkage_classes(&crash_cause(log_text));
    if !linked.is_empty() {
        for other in jars_owning(profile, &linked).into_iter().flatten() {
            if other == file {
                continue;
            }
            let m = metas.get(&other);
            let other_id = m.map(|m| m.mod_id.to_lowercase()).unwrap_or_default();
            let other_name = m
                .map(|m| if m.title.is_empty() { m.mod_id.clone() } else { m.title.clone() })
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| other.clone());
            if is_own(&ModRef { name: other_name.clone(), id: other_id }) {
                continue;
            }
            blame_actions(&mut out, &name, file.clone(), "Вылет случился в коде этого мода", has_source);
            linked_actions(&mut out, &other_name, other, &format!("«{}» собран под другую его версию", name), has_source);
            break;
        }
    }
    (Some(file), out)
}

/// The single action «Починить сборку» performs: every mod-set change of the
/// verdict, in the order they are listed, shown to the player before it runs.
/// The steps travel as their own kind/arg pairs, and each is checked again on
/// the way back exactly as if its own button had been pressed.
fn fix_plan(actions: &[CrashAction]) -> Option<CrashAction> {
    let steps: Vec<&CrashAction> = actions.iter().filter(|a| a.in_plan).take(PLAN_MAX_STEPS).collect();
    if steps.is_empty() {
        return None;
    }
    let pairs: Vec<(&str, &str)> = steps.iter().map(|a| (a.kind.as_str(), a.arg.as_str())).collect();
    let arg = serde_json::to_string(&pairs).ok()?;
    let mut plan = CrashAction::new("fix-plan", "Починить сборку".into(), arg, "");
    plan.steps = steps.iter().map(|a| a.label.clone()).collect();
    plan.in_plan = false;
    Some(plan)
}

fn newer_java_for_mods(findings: &[LoaderFinding], major: u64) -> Option<u64> {
    let wrong_game = |id: &str| findings.iter().any(|f| matches!(f, LoaderFinding::Requires { by, dep, .. } if by.id == id && dep.id == "minecraft"));
    findings
        .iter()
        .filter_map(|f| match f {
            LoaderFinding::Requires { by, dep, range, .. } if dep.id == "java" && !wrong_game(&by.id) => {
                range.strip_prefix(">=")?.split(['.', ' ']).next()?.parse::<u64>().ok()
            }
            _ => None,
        })
        .max()
        .filter(|needs| *needs > major && super::JAVA_MAJORS.contains(needs))
}

fn requirements_all_installed(findings: &[LoaderFinding]) -> bool {
    let installed: Vec<bool> = findings
        .iter()
        .filter_map(|f| match f {
            LoaderFinding::Requires { dep, present, .. } if dep.id != "java" => Some(present.is_some()),
            _ => None,
        })
        .collect();
    !installed.is_empty() && installed.iter().all(|i| *i)
}

/// Builds the action list for a verdict. Ordered by how likely each one is to
/// be the actual fix, because the first button is the one that gets pressed.
pub fn diagnose(profile: &str, reason: &str, tail: &str, log_text: &str) -> CrashDiag {
    let low = reason.to_lowercase();
    let mut actions: Vec<CrashAction> = vec![];
    let mut culprits: Vec<String> = vec![];

    let sourced = sourced_files(profile);
    let has_source = |file: &str| sourced.iter().any(|f| f == file);
    let metas = local_meta_map(profile, "mod");
    let findings = settle_duplicates(
        settle_package_clashes(loader_findings(log_text), &|package: &str| jars_with_package(profile, package)),
        &|id: &str| enabled_jars_with_id(profile, &metas, id),
        &|file: &str| metas.get(file).map(|m| m.version.clone()).filter(|v| !v.is_empty()),
    );
    let mut findings = findings;
    if let Some(level) = refused_java_level(log_text) {
        findings.extend(jars_asking_java_level(profile, level).into_iter().map(|file| LoaderFinding::WrongGame { file }));
    }
    let findings = findings;
    let windows_blocked = reason == APP_CONTROL_REASON;
    let offline = reason == MOD_OFFLINE_REASON || reason == PACK_STOPPED_REASON;
    let mut found = if windows_blocked || offline { vec![] } else { finding_actions(&findings, &|name: &str| file_for_mod(profile, name), &has_source) };
    if let Some(jar) = super::launch::needs_newer_forge(log_text).filter(|_| loader_of(profile).is_none_or(|l| l == "forge")) {
        found.push((
            CrashAction::new(
                "update-loader",
                "Обновить загрузчик".into(),
                format!("forge|{}", super::launch::FORGE_WITH_BACKPORTS),
                &format!("«{}» нужен загрузчик {}", jar, super::launch::FORGE_WITH_BACKPORTS),
            ),
            None,
        ));
    }
    let loader_named = !found.is_empty() && named_by_loader(&findings);
    let java_verdict = low.contains("java") && (low.contains("верси") || low.contains("нужна"));
    let elsewhere = offline
        || findings.contains(&LoaderFinding::MissingMinecraft)
        || low.contains("оператив")
        || low.contains("памяти")
        || low.contains("драйвер")
        || java_verdict
        || driver_link(reason).is_some()
        || renderer_missing(&log_text.to_lowercase());
    // «Suspected Mods» of the report is the game's guess from the stack: a suspect, not a button.
    if !loader_named {
        let (guessed, rest): (Vec<_>, Vec<_>) =
            found.into_iter().partition(|(a, file)| file.is_some() && matches!(a.kind.as_str(), "disable-mod" | "set-mod-version"));
        for file in guessed.into_iter().filter_map(|(_, file)| file) {
            if !culprits.contains(&file) {
                culprits.push(file);
            }
        }
        found = rest;
    }
    if found.is_empty() && culprits.is_empty() && !elsewhere {
        let (suspect, linked) = frame_actions(profile, log_text, &has_source);
        culprits.extend(suspect);
        found = linked;
    }
    for (action, culprit) in found {
        if let Some(file) = culprit {
            if !culprits.contains(&file) {
                culprits.push(file);
            }
        }
        actions.push(action);
    }

    // A loader that stopped on unmet requirements does not need a file check —
    // it needs the missing jars fetched. "Починить сборку" only re-verifies what
    // is already installed, so it answered this verdict by downloading nothing.
    // The audit is the fallback for a log that did not say what exactly is missing.
    if low.contains("зависимост") && !actions.iter().any(|a| a.kind == "install-dep") && !requirements_all_installed(&findings) {
        actions.insert(
            0,
            CrashAction::new(
                "install-deps",
                "Доустановить зависимости".into(),
                String::new(),
                "Найдём недостающие моды и поставим их",
            ),
        );
    }

    if renderer_missing(&log_text.to_lowercase()) {
        if let Some(c) = renderer_companion(profile) {
            actions.insert(
                0,
                CrashAction::new(
                    "add-mod",
                    format!("Поставить {}", c.title),
                    c.slug.into(),
                    "Даст модам рендерер Fabric, которого нет у Sodium этой версии",
                ),
            );
        }
    }

    if super::sysmem::is_reason(reason) {
        if let Some(mb) = super::sysmem::smaller_heap(launch_heap_of(profile, 0)).filter(|_| trusted_pack_launch_spec(profile).is_none()) {
            actions.insert(
                0,
                CrashAction::new("set-ram", format!("Выделить {} ГБ памяти", gb_label(mb)), mb.to_string(), "Меньше памяти игре — больше остаётся Windows"),
            );
        }
        if reason == super::sysmem::PAGE_FILE_REASON {
            actions.insert(0, CrashAction::new("page-file", "Включить файл подкачки".into(), String::new(), super::sysmem::PAGE_FILE_STEPS));
        }
    } else if (low.contains("оператив") || low.contains("памяти")) && reason != VIDEO_MEMORY_REASON {
        let tuning = tune_profile(profile);
        // The step goes from the heap the game had: the build's own -Xmx and a pack's bounds included.
        let pack_max = trusted_pack_launch_spec(profile).map_or(0, |s| s.max_ram_mb);
        if let Some(mb) = oom_offer(launch_heap_of(profile, 0), tuning.total_ram_mb, pack_max) {
            actions.insert(
                0,
                CrashAction::new("set-ram", format!("Выделить {} ГБ памяти", gb_label(mb)), mb.to_string(), &tuning.reasons.join(". ")),
            );
        }
    }

    let mut reason_shown = reason.to_string();
    let game_java = java_major_for(&profile_version(profile));
    if reason == OLD_MODLAUNCHER_JAVA8_REASON {
        actions.insert(
            0,
            CrashAction::new(
                "install-java",
                format!("Поставить Java 8u{}", OLD_MODLAUNCHER_LAST_JAVA8),
                OLD_FORGE_JAVA_ARG.into(),
                "Эта версия Forge работает только на Java 8 не новее 8u312",
            ),
        );
    } else if let Some(needs) = newer_java_for_mods(&findings, game_java) {
        let at = if java_verdict { 0 } else { actions.len() };
        let why = format!("Мод собран под Java {}, а эта версия игры работает на Java {}", needs, game_java);
        actions.insert(at, CrashAction::new("install-java", format!("Поставить Java {}", needs), needs.to_string(), &why));
    } else if java_verdict {
        let major = java_major_for(&profile_version(profile));
        match newer_class(log_text) {
            // A jar built for a newer Java than the game version runs on. The game's
            // Java is already there, and offering it again kept a 1.16.5 Forge build on
            // Java 8 in a loop (11.11.2026): the jar is what has to go.
            Some((class, needs)) if needs > major => {
                let why = format!("Мод собран под Java {}, а эта версия игры работает на Java {}", needs, major);
                let jars = match jar_with_class(profile, &class) {
                    Some(file) => vec![file],
                    None => jars_built_for_newer_java(profile, major),
                };
                let named = !jars.is_empty();
                for file in jars.into_iter().rev() {
                    actions.insert(0, CrashAction::new("disable-mod", format!("Отключить «{}»", file), file.clone(), &why));
                    if !culprits.contains(&file) {
                        culprits.insert(0, file);
                    }
                }
                if !named {
                    reason_shown = format!(
                        "Один из модов собран под Java {}, а эта версия игры работает на Java {}: ставить другую Java бесполезно. Убери моды, добавленные последними, или обнови их под версию игры.",
                        needs, major
                    );
                    if let Some(added) = added_mods_to_switch_off(profile) {
                        if let Ok(arg) = serde_json::to_string(&added) {
                            let mut off = CrashAction::new("disable-added", format!("Выключить новые моды ({})", added.len()), arg, "Без них сборка запускалась");
                            off.steps = added;
                            actions.insert(0, off);
                        }
                    }
                }
            }
            _ => actions.insert(
                0,
                CrashAction::new(
                    "install-java",
                    format!("Поставить Java {}", major),
                    major.to_string(),
                    "Версия игры требует именно её",
                ),
            ),
        }
    }

    if vulkan_failed(&log_text.to_lowercase()) {
        actions.insert(0, CrashAction::new("use-opengl", "Перейти на OpenGL".into(), String::new(), "Vulkan не справился с этой видеокартой"));
    }

    if let Some((_, url)) = driver_link(reason) {
        actions.push(CrashAction::new("open-url", "Скачать драйвер".into(), url.into(), "Падение произошло внутри драйвера"));
    } else if low.contains("драйвер видеокарты") {
        // The verdict names no vendor (a window or frame failure): the page is picked by the card in this PC.
        actions.push(CrashAction::new("open-url", "Скачать драйвер".into(), installed_driver_url().into(), "Открыть страницу"));
    }

    if low.contains("антивирус") {
        actions.push(CrashAction::new(
            "open-folder",
            "Открыть папку сборки".into(),
            String::new(),
            "Добавь её в исключения антивируса",
        ));
    }

    // The build ran well with other mods. The files of that time are at hand, so an updated or a
    // deleted mod comes back too, which switching off what is new cannot do.
    let way_back = (!elsewhere).then(|| super::goodrun::changed_since_good_run(profile)).flatten();
    if let Some(diff) = way_back {
        actions.retain(|a| a.kind != "disable-added");
        let mut back = CrashAction::new("restore-good", "Вернуть, как работало".into(), String::new(), "С этими модами игра запускалась");
        back.steps = diff.lines();
        // What the loader itself asked for goes first.
        let at = if loader_named { actions.iter().take_while(|a| a.in_plan).count() } else { 0 };
        actions.insert(at, back);
    }
    // Nothing named a cause, but the build started fine before these mods came in.
    else if actions.is_empty() && !elsewhere {
        if let Some(added) = added_mods_to_switch_off(profile) {
            if let Ok(arg) = serde_json::to_string(&added) {
                let mut off = CrashAction::new("disable-added", format!("Выключить новые моды ({})", added.len()), arg, "Без них сборка запускалась");
                off.steps = added;
                actions.push(off);
            }
        }
    }

    // Repair is the fallback, not the first idea: it re-downloads the client and
    // the libraries, which fixes nothing when the problem is a mod or the heap.
    if let Some(plan) = fix_plan(&actions) {
        actions.push(plan);
    }
    actions.push(CrashAction::new("repair", "Починить сборку".into(), String::new(), "Проверит и перекачает файлы игры"));
    actions.push(CrashAction::new("share-log", "Поделиться логом".into(), String::new(), "Ссылку можно отправить в поддержку"));

    CrashDiag {
        profile: profile.to_string(),
        reason: reason_shown,
        tail: tail.to_string(),
        culprits,
        actions,
        kind: "unknown".into(),
        cause: String::new(),
        stack: String::new(),
        log_file: None,
        mod_jar: String::new(),
        exit: String::new(),
        fixes: String::new(),
        ran_s: 0,
        native_frame: String::new(),
        loader_named,
        row: 0,
        detail: String::new(),
        driver_again: false,
    }
}

/// The mods the build has not started with yet, without those the rest of it needs: an updated Sodium
/// is new as well, and switching it off stops every addon of it.
fn added_mods_to_switch_off(profile: &str) -> Option<Vec<String>> {
    let added = super::goodrun::mods_added_since_good_run(profile)?;
    Some(not_needed_by_others(profile, &added)).filter(|left| !left.is_empty())
}

/// The same for a crash that says nothing about mods: a build that ran for minutes has no mods newer
/// than its good launch, so the last ones added to it count.
fn latest_mods_to_switch_off(profile: &str) -> Option<Vec<String>> {
    let latest = super::goodrun::latest_mods(profile)?;
    Some(not_needed_by_others(profile, &latest)).filter(|left| !left.is_empty())
}

/// Performs one offered action. The webview names the kind and passes the arg
/// back verbatim; both are validated here, because a crash dialog is exactly
/// the place where a stale payload would otherwise disable a random mod.
pub async fn apply_crash_fix(app: tauri::AppHandle, profile: String, kind: String, arg: String) -> Result<String, String> {
    if kind != "fix-plan" {
        return apply_step(app, profile, kind, arg).await;
    }
    let steps = plan_steps(&arg)?;
    let mut done: Vec<String> = vec![];
    let mut newest: Vec<String> = vec![];
    let mut failed: Vec<String> = vec![];
    for (kind, arg) in steps {
        let outcome = if kind == "set-mod-version" {
            match set_mod_version(&profile, &arg).await {
                Ok(VersionMove::Swapped(swaps)) => Ok(swaps_text(&swaps)),
                Ok(VersionMove::AlreadyNewest(why)) => {
                    newest.push(why);
                    continue;
                }
                Err(e) => Err(e),
            }
        } else {
            apply_step(app.clone(), profile.clone(), kind, arg).await
        };
        match outcome {
            Ok(msg) => done.push(msg.trim_end_matches(" Запусти игру ещё раз.").trim_end_matches('.').to_string()),
            Err(e) => failed.push(e),
        }
    }
    plan_outcome(done, newest, failed)
}

fn plan_outcome(done: Vec<String>, newest: Vec<String>, failed: Vec<String>) -> Result<String, String> {
    if done.is_empty() {
        return Err(failed.into_iter().chain(newest).collect::<Vec<_>>().join(". "));
    }
    if failed.is_empty() {
        return Ok(format!("{}. Запусти игру ещё раз.", done.join("; ")));
    }
    Err(format!("Сделано: {}. Не вышло: {}", done.join("; "), failed.join("; ")))
}

async fn set_mod_version(profile: &str, arg: &str) -> Result<VersionMove, String> {
    let (file, range) = arg.split_once('|').ok_or("Некорректный мод")?;
    let file = safe_file_name(file)?;
    let (_, range) = dep_arg(&format!("x|{}", range))?;
    move_content_to_range(profile, "mod", &file, &range).await
}

fn swaps_text(swaps: &[(String, String)]) -> String {
    swaps.iter().map(|(old, new)| format!("Вместо {} стоит {}", old, new)).collect::<Vec<_>>().join("; ")
}

/// The steps of a plan exactly as `fix_plan` wrote them, and nothing else: a
/// kind outside the mod-set changes or an oversized list is refused whole.
fn plan_steps(arg: &str) -> Result<Vec<(String, String)>, String> {
    let steps: Vec<(String, String)> = serde_json::from_str(arg).map_err(|_| "Некорректный план починки".to_string())?;
    if steps.is_empty() || steps.len() > PLAN_MAX_STEPS || steps.iter().any(|(k, _)| !PLAN_KINDS.contains(&k.as_str())) {
        return Err("Некорректный план починки".into());
    }
    Ok(steps)
}

/// A mod id as loaders print it, and a version range in predicate syntax.
/// Both came back from the webview and go into a catalogue lookup.
fn dep_arg(arg: &str) -> Result<(String, String), String> {
    let (id, range) = arg.split_once('|').ok_or("Некорректная зависимость")?;
    let id_ok = !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-' | b'.'));
    let range_ok = !range.is_empty()
        && range.len() <= 80
        && range.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'+' | b'_' | b' ' | b'<' | b'>' | b'=' | b'*'));
    if !id_ok || !range_ok || id.starts_with('.') {
        return Err("Некорректная зависимость".into());
    }
    Ok((id.to_string(), range.to_string()))
}

async fn apply_step(app: tauri::AppHandle, profile: String, kind: String, arg: String) -> Result<String, String> {
    match kind.as_str() {
        "install-dep" => {
            let (id, range) = dep_arg(&arg)?;
            let ctx = ctx_of(&profile, "mod");
            let item = dependency_item(&ctx, &id, &range)
                .await
                .map_err(|e| format!("«{}»: {} — поставь его вручную из каталога или отключи мод, который его просит", id, e))?;
            let report = install_dep_items(app, profile, "mod".into(), vec![item]).await?;
            if report.installed.is_empty() {
                return Err(format!("«{}» не встал: {}", id, report.failed.join("; ")));
            }
            if !report.failed.is_empty() {
                return Err(format!("«{}» поставлен, но не встали его зависимости: {}", id, report.failed.join("; ")));
            }
            Ok(format!("Поставлен {}", report.installed.join(", ")))
        }
        "set-mod-version" => match set_mod_version(&profile, &arg).await? {
            VersionMove::Swapped(swaps) => Ok(swaps_text(&swaps)),
            VersionMove::AlreadyNewest(why) => Err(why),
        },
        "disable-mod" => {
            let file = safe_file_name(&arg)?;
            let along = disable_with_dependents(&profile, &file).await?;
            if along.is_empty() {
                return Ok(format!("Мод «{}» отключён", file));
            }
            Ok(format!("Мод «{}» отключён, а с ним и те, кому он нужен: {}", file, along.join(", ")))
        }
        "restore-good" => {
            let build = profile.clone();
            let diff = tauri::async_runtime::spawn_blocking(move || super::goodrun::restore_good_run(&build)).await.map_err(|e| e.to_string())??;
            Ok(format!("Вернули, как работало. Изменений: {}", diff.lines().len()))
        }
        "undo-restore-good" => {
            tauri::async_runtime::spawn_blocking(move || super::goodrun::undo_good_restore(&profile)).await.map_err(|e| e.to_string())??;
            Ok("Вернули моды, что были до этого".into())
        }
        "disable-added" => {
            let asked: Vec<String> = serde_json::from_str(&arg).map_err(|_| "Некорректный список модов".to_string())?;
            // Only what the core itself still counts as added last.
            let added = super::goodrun::latest_mods(&profile).unwrap_or_default();
            let files: Vec<String> = asked.into_iter().filter(|f| added.contains(f)).collect();
            if files.is_empty() {
                return Err("Новые моды уже выключены или удалены — запусти игру ещё раз".into());
            }
            let files = not_needed_by_others(&profile, &files);
            if files.is_empty() {
                return Err("Новые моды нужны остальным модам сборки — без них игра не запустится".into());
            }
            for f in &files {
                toggle_content(&profile, "mod", &safe_file_name(f)?, false)?;
            }
            Ok(format!("Выключено новых модов: {}. Запусти игру ещё раз.", files.len()))
        }
        "update-loader" => {
            let (id, range) = dep_arg(&arg)?;
            let mut all = load_profiles();
            let p = all.iter_mut().find(|p| p.name == profile).ok_or("Сборка не найдена")?;
            let loader = p.loader.clone().unwrap_or_default().to_lowercase();
            if !loader_serves(&loader, &id) {
                return Err("Мод собран под другой загрузчик — отключи его".into());
            }
            // Закреплённая версия снимается: при запуске ядро поставит последнюю
            // стабильную для этой версии игры (install.rs, без закрепления).
            if let Some(old) = p.loader_version.take().filter(|v| !v.trim().is_empty()) {
                save_profiles(&all)?;
                return Ok(format!("Загрузчик {} обновится при запуске (был {})", loader, old));
            }
            // Unpinned builds used to keep whatever loader an older install left behind; the
            // launch now moves them to the current one, unless even that is too old for the mod.
            let builds = list_loader_versions(&loader, &p.version).await.unwrap_or_default();
            match builds.iter().find(|b| b.recommended) {
                Some(b) if version_satisfies(&b.version, &range) => Ok(format!("Загрузчик {} обновится до {} при запуске", loader, b.version)),
                Some(_) => Err("Загрузчик сборки и так последний для этой версии игры — моду нужна другая версия игры".into()),
                None => Err("Не получили список версий загрузчика — проверь интернет и попробуй ещё раз".into()),
            }
        }
        "use-opengl" => {
            let mut opts = super::fpsboost::read_options(&profile)?;
            super::fpsboost::apply_tuning(&mut opts.rows, &[(GRAPHICS_BACKEND.to_string(), "\"opengl\"".to_string())]);
            super::fpsboost::write_options(&profile, &opts)?;
            Ok("Игра перейдёт на OpenGL".into())
        }
        "page-file" => super::sysmem::open_page_file_settings().map(|()| super::sysmem::PAGE_FILE_STEPS.to_string()),
        "set-ram" => {
            let mb: u32 = arg.parse().map_err(|_| "Некорректный объём памяти".to_string())?;
            if mb == 0 {
                return Err("Такой объём памяти лаунчер не выставит".into());
            }
            set_profile_ram(&profile, mb)?;
            drop_own_heap_args(&profile);
            Ok(format!("Сборке выделено {} ГБ", gb_label(mb)))
        }
        "install-deps" => {
            let audit = audit_deps(profile.clone()).await?;
            let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
            let items: Vec<PlanItem> = audit
                .issues
                .iter()
                .filter_map(|i| i.fix.as_ref())
                .filter(|f| seen.insert(f.project_id.clone()))
                .map(|f| PlanItem {
                    source: f.source.clone(),
                    project_id: f.project_id.clone(),
                    version_id: f.version_id.clone(),
                })
                .collect();
            if items.is_empty() {
                let stuck: Vec<&str> = audit
                    .issues
                    .iter()
                    .filter(|i| i.kind == "missing")
                    .map(|i| i.detail.as_str())
                    .collect();
                return Err(if stuck.is_empty() {
                    "Недостающих зависимостей в сборке не нашли — причина вылета в другом, посмотри лог".into()
                } else {
                    format!(
                        "В каталогах нет того, что требуют моды ({}). Скачай их вручную или убери моды, которые их просят.",
                        stuck.join("; ")
                    )
                });
            }
            let want = items.len();
            let report = install_dep_items(app, profile, "mod".into(), items).await?;
            if !report.failed.is_empty() {
                return Err(format!(
                    "Поставили {} из {}, не встало: {}. Попробуй ещё раз или поставь их вручную.",
                    report.installed.len(),
                    want,
                    report.failed.join("; ")
                ));
            }
            Ok(format!("Доустановлено модов: {}. Запусти игру ещё раз.", report.installed.len()))
        }
        "add-mod" => {
            let c = companion(&arg).ok_or_else(|| "Этот мод лаунчер сам не ставит".to_string())?;
            let item = PlanItem { source: "modrinth".into(), project_id: c.project_id.into(), version_id: String::new() };
            let report = install_dep_items(app, profile.clone(), "mod".into(), vec![item]).await?;
            if report.installed.is_empty() {
                return Err(if report.failed.is_empty() {
                    format!("{} для версии этой сборки не нашёлся. Убери мод, который требует рендерер, или смени Sodium.", c.title)
                } else {
                    format!("{} не встал: {}. Попробуй ещё раз.", c.title, report.failed.join("; "))
                });
            }
            let prof = profile.clone();
            let present = tauri::async_runtime::spawn_blocking(move || scan_local_meta(&prof, "mod", false))
                .await
                .map_err(|e| e.to_string())?
                .iter()
                .any(|m| m.mod_id.eq_ignore_ascii_case(c.slug));
            if !present {
                return Err(format!("{} скачался, но загрузчик его не видит — поставь его вручную из каталога", c.title));
            }
            Ok(format!("{} установлен. Запусти игру ещё раз.", c.title))
        }
        "install-java" if arg == OLD_FORGE_JAVA_ARG => {
            let bin = ensure_java8_upto(&app, OLD_MODLAUNCHER_LAST_JAVA8, &profile_version(&profile)).await?;
            let mut patch = serde_json::Map::new();
            patch.insert("javaMajor".into(), serde_json::Value::Null);
            patch.insert("javaPath".into(), serde_json::json!(""));
            merge_settings(&profile, patch);
            let version = java_version_of(&bin).ok_or_else(|| "Java установилась, но не запускается".to_string())?;
            Ok(format!("Java {} готова", version))
        }
        "install-java" => {
            let major: u64 = arg.parse().map_err(|_| "Некорректная версия Java".to_string())?;
            let version = ensure_java_major(&app, major).await?;
            let mut patch = serde_json::Map::new();
            patch.insert("javaMajor".into(), serde_json::json!(major));
            patch.insert("javaPath".into(), serde_json::json!(""));
            merge_settings(&profile, patch);
            Ok(format!("Java {} готова", version))
        }
        "switch-gpu" => {
            let card = GpuPref::parse(&arg);
            if card == GpuPref::Auto || !super::gpu::gpu_switch_supported() {
                return Err("Это действие лаунчер не выполняет".into());
            }
            let mut patch = serde_json::Map::new();
            patch.insert("gpu".into(), serde_json::json!(card.as_str()));
            // The mark the launcher leaves when it moves the build by itself: a crash at the start on
            // the integrated card gives the build its own card back, and the button is not offered twice.
            patch.insert(GPU_FALLBACK_KEY.into(), serde_json::json!(card == GpuPref::Integrated));
            merge_settings(&profile, patch);
            Ok("Видеокарта переключена".into())
        }
        _ => Err("Это действие лаунчер не выполняет".into()),
    }
}

/// Whole gigabytes for a button, rounded to the nearest: 8088 MB reads 8 GB, not 7 GB.
fn gb_label(mb: u32) -> u32 {
    (mb + 512) / 1024
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_java_a_mod_asks_for_is_offered_only_when_the_mod_fits_the_game() {
        let java = |range: &str| format!("\t - Mod 'C2ME' (c2me) 0.4.0 requires version {range} of 'OpenJDK 64-Bit Server VM' (java), but only the wrong version is present: 21!");
        let game = "\t - Mod 'C2ME' (c2me) 0.4.0 requires version 26.1 of minecraft, but only the wrong version is present: 1.21.11!";
        let cases = [
            (java("25 or later"), 21, Some(25), "Java 25 is what the mod lacks"),
            (java("25 or later"), 25, None, "the game already runs on it"),
            (java("23 or later"), 21, None, "the launcher does not fetch Java 23"),
            (format!("{}\n{}", java("25 or later"), game), 21, None, "a mod of a newer game is not cured by Java"),
        ];
        for (log, major, want, why) in cases {
            assert_eq!(newer_java_for_mods(&loader_findings(&log), major), want, "{why}");
        }
    }

    #[test]
    fn memory_button_rounds_to_the_nearest_gigabyte() {
        for (mb, gb, why) in [(8088, 8, "the offer after 6040 MB read «7 ГБ»"), (6011, 6, "8 GB machine at its reserve"), (8192, 8, "whole gigabytes stay as they are"), (2560, 3, "a half rounds up")] {
            assert_eq!(gb_label(mb), gb, "{why}");
        }
    }

    #[test]
    fn the_other_side_of_a_linkage_error_is_only_ever_updated() {
        let has_source = |file: &str| file == "sodium.jar";
        let mut out = vec![];
        linked_actions(&mut out, "Create", "create.jar".into(), "why", &has_source);
        assert!(out.is_empty(), "a hand-dropped library stays on");
        linked_actions(&mut out, "Sodium", "sodium.jar".into(), "why", &has_source);
        let got: Vec<_> = out.iter().map(|(a, culprit)| (a.kind.as_str(), a.arg.as_str(), a.in_plan, culprit.is_some())).collect();
        assert_eq!(got, vec![("set-mod-version", "sodium.jar|*", true, false)]);
    }

    #[test]
    fn a_mod_that_is_already_the_newest_does_not_fail_the_plan() {
        let list = |items: &[&str]| items.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        #[allow(clippy::type_complexity)]
        let cases: [(&[&str], &[&str], &[&str], Result<&str, &str>); 5] = [
            (&["A"], &["B newest"], &[], Ok("A. Запусти игру ещё раз.")),
            (&["A", "B"], &[], &[], Ok("A; B. Запусти игру ещё раз.")),
            (&[], &["A newest", "B newest"], &[], Err("A newest. B newest")),
            (&["A"], &["B newest"], &["C broke"], Err("Сделано: A. Не вышло: C broke")),
            (&[], &["B newest"], &["C broke"], Err("C broke. B newest")),
        ];
        for (done, newest, failed, want) in cases {
            let got = plan_outcome(list(done), list(newest), list(failed));
            assert_eq!(got, want.map(String::from).map_err(String::from), "{done:?} {newest:?} {failed:?}");
        }
    }

    /// The fatal cause -> the classes of another mod a linkage error names; the game and the JDK never count.
    #[test]
    fn a_linkage_error_names_the_mod_on_the_other_side() {
        let more_culling = "java.lang.NoSuchMethodError: 'net.caffeinemc.mods.sodium.client.render.frapi.wrapper.MutableQuadViewWrapper net.caffeinemc.mods.sodium.client.render.frapi.mesh.MutableQuadViewImpl.wrapper()'";
        assert_eq!(
            linkage_classes(more_culling),
            vec![
                "net/caffeinemc/mods/sodium/client/render/frapi/wrapper/MutableQuadViewWrapper".to_string(),
                "net/caffeinemc/mods/sodium/client/render/frapi/mesh/MutableQuadViewImpl".to_string(),
            ]
        );
        let slashes = "java.lang.RuntimeException: Could not execute entrypoint | Caused by: java.lang.NoClassDefFoundError: me/jellysquid/mods/sodium/client/gui/SodiumGameOptions$Inner";
        assert_eq!(linkage_classes(slashes), vec!["me/jellysquid/mods/sodium/client/gui/SodiumGameOptions".to_string()]);
        let game_only = "java.lang.NoSuchMethodError: 'void net.minecraft.client.gui.GuiGraphics.blit(java.lang.String, int)'";
        assert!(linkage_classes(game_only).is_empty(), "a game or JDK class is no mod to update");
        assert!(linkage_classes("java.lang.NullPointerException: Cannot invoke \"net.foo.Bar.baz()\"").is_empty(), "only linkage errors name a version mismatch");
        let later = "java.lang.IllegalStateException: boom | Caused by: java.lang.NoSuchFieldError: CONFIG | net.other.Mod.Thing";
        assert!(linkage_classes(later).is_empty(), "the class list ends with the linkage error's own piece of the cause");
    }

    /// Log -> the class a too-old Java refused and the Java it needs.
    #[test]
    fn a_class_built_for_newer_java_is_named_with_its_java() {
        let modern = "java.lang.UnsupportedClassVersionError: net/millida/mod/Millida has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of the Java Runtime only recognizes class file versions up to 52.0";
        assert_eq!(newer_class(modern), Some(("net/millida/mod/Millida".to_string(), 21)));
        let java8 = "Caused by: java.lang.UnsupportedClassVersionError: com.example.Foo : Unsupported major.minor version 61.0\n\tat java.lang.ClassLoader.defineClass1(Native Method)";
        assert_eq!(newer_class(java8), Some(("com/example/Foo".to_string(), 17)));
        assert_eq!(newer_class("[main/ERROR] [mixin/]: Mixin config millida.mixins.json does not specify \"minVersion\" property"), None);
    }

    /// game version -> java major. A wrong answer here is offered to the player
    /// as a button that installs the wrong runtime and leaves the build broken.
    #[test]
    fn java_major_follows_the_game_version() {
        let cases: [(&str, u64, &str); 11] = [
            ("26.3", 25, "новая нумерация 26.x требует Java 25"),
            ("26.1.2", 25, "любая 26.x — Java 25"),
            ("26w14a", 25, "снапшот 26-го года — уже 26.x"),
            ("1.21.4", 21, "современные версии — Java 21"),
            ("1.20.6", 21, "1.20.5 перешла на 21"),
            ("1.20.4", 17, "до 1.20.5 хватает 17"),
            ("1.17", 17, "1.17 — первая на 17"),
            ("1.16.5", 8, "старые версии живут на 8"),
            ("1.12.2", 8, "самая популярная модовая версия"),
            ("1.8.9", 8, "PvP-версии"),
            ("25w05a", 21, "снапшот без 1.x читается как современный"),
        ];
        for (version, want, why) in cases {
            assert_eq!(
                java_major_for(version),
                want,
                "для {version} нужна Java {want}. Зачем случай закреплён: {why}",
            );
        }
    }

    #[test]
    fn missing_minecraft_repairs_the_client_instead_of_changing_every_mod() {
        let log = "[main/ERROR] [net.neoforged.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:\n\
                   Mod ID: 'minecraft', Requested by: 'apotheosis', Expected range: '[1.21.1,)', Actual version: '[MISSING]'\n\
                   Mod ID: 'minecraft', Requested by: 'promenade', Expected range: '[1.21.1,)', Actual version: '[MISSING]'\n\
                   java.lang.NoClassDefFoundError: net/minecraft/client/gui/screens/LoadingOverlay";
        let verdict = super::super::launch::crash_verdict(log);
        assert_eq!(verdict.kind, "corrupt_files");
        let diag = diagnose("Test-no-such-profile", &verdict.reason, "", log);
        assert!(diag.culprits.is_empty());
        let kinds: Vec<_> = diag.actions.iter().map(|action| action.kind.as_str()).collect();
        assert_eq!(kinds, ["repair", "share-log"], "a missing client must not generate a mod repair plan");
        let files = |id: &str| Some(format!("{id}.jar"));
        let sourced = |_: &str| true;
        assert!(finding_actions(&loader_findings(log), &files, &sourced).is_empty());
        let mismatch = log.replace("[MISSING]", "1.20.1");
        assert!(!finding_actions(&loader_findings(&mismatch), &files, &sourced).is_empty());
        assert_eq!(super::super::launch::crash_verdict(&mismatch).kind, "wrong_mc");
    }

    /// The last two actions are the ones that always apply, so a verdict the
    /// analyser could not narrow down still gives the player something to do.
    #[test]
    fn every_crash_offers_a_fallback() {
        let diag = diagnose("Test", "Игра вылетела. Загляни в лог — там причина.", "", "");
        let kinds: Vec<&str> = diag.actions.iter().map(|a| a.kind.as_str()).collect();
        assert!(kinds.contains(&"repair") && kinds.contains(&"share-log"), "получили {kinds:?}");
    }

    /// Sodium version -> whether FRAPI mods need Indium next to it. A wrong
    /// "yes" installs Indium over Sodium 0.6, which refuses to load with it.
    #[test]
    fn sodium_versions_without_frapi_need_indium() {
        let cases: [(&str, bool, &str); 8] = [
            ("0.5.13+mc1.20.1", true, "Sodium для 1.20.1 из жалобы владельца"),
            ("mc1.20.1-0.5.13-fabric", true, "номер версии на Modrinth"),
            ("mc1.20.4-0.5.8", true, "1.20.4 тоже на 0.5"),
            ("0.4.10+build.27", true, "старые 1.19"),
            ("0.6.0+mc1.21.1", false, "0.6 реализует FRAPI сама"),
            ("mc1.21.1-0.8.13-fabric", false, "новые ветки не трогаем"),
            ("1.0.0", false, "гипотетическая 1.x"),
            ("", false, "версию не прочли — Indium не навязываем"),
        ];
        for (version, want, why) in cases {
            assert_eq!(sodium_lacks_frapi(version), want, "Sodium {version}: {why}");
        }
    }

    /// log line -> verdict -> repair action. The renderer crash used to fall
    /// into "загляни в лог" with only a file re-check to offer.
    #[test]
    fn renderer_crash_offers_indium() {
        let cases: [(&str, &str, Option<&str>, &str); 3] = [
            (
                "Caused by: java.lang.NullPointerException: No fabric renderer found
	at net.mehvahdjukaar.supplementaries.common.utils.fabric.VibeCheckerImpl.vibeCheckModels(VibeCheckerImpl.java:131)",
                "missing_renderer",
                Some("indium"),
                "Supplementaries с Sodium 0.5 без Indium",
            ),
            (
                "[main/ERROR]: Fabric Rendering API is not available",
                "missing_renderer",
                Some("indium"),
                "другая формулировка того же отказа",
            ),
            ("java.lang.NullPointerException: Cannot invoke \"Object.toString()\"", "unknown", None, "обычный NPE Indium не лечит"),
        ];
        for (log, kind, action, why) in cases {
            let v = super::super::launch::crash_verdict(log);
            assert_eq!(v.kind, kind, "класс вылета: {why}");
            let diag = diagnose("Test-no-such-profile", &v.reason, "", log);
            let got = diag.actions.iter().find(|a| a.kind == "add-mod").map(|a| a.arg.as_str());
            assert_eq!(got, action, "действие ремонта: {why}");
            if action.is_some() {
                assert_eq!(diag.actions.first().map(|a| a.kind.as_str()), Some("add-mod"), "Indium должен быть главной кнопкой: {why}");
            }
        }
    }

    /// log -> what «Починить сборку» does, for a build with Sodium from
    /// Modrinth, a hand-dropped OptiFabric and two JEI jars. Each case is a
    /// crash the old repair answered by re-hashing files or by switching the
    /// requiring mod off instead of fetching what it asked for.
    #[test]
    fn a_loader_refusal_turns_into_a_repair_plan() {
        let files = |name: &str| -> Option<String> {
            match name.to_lowercase().as_str() {
                "sodium" => Some("sodium-fabric-0.5.3.jar".into()),
                "iris" => Some("iris-1.7.0.jar".into()),
                "optifabric" => Some("optifabric-1.13.0.jar".into()),
                "walkers" => Some("walkers-1.0.jar".into()),
                "jei" => Some("jei-1.20.1-forge-15.3.0.4.jar".into()),
                _ => None,
            }
        };
        let sourced = |file: &str| file == "sodium-fabric-0.5.3.jar" || file == "walkers-1.0.jar";
        #[allow(clippy::type_complexity)]
        let cases: Vec<(&str, &str, Vec<(&str, &str)>)> = vec![
            (
                "Fabric: нет зависимости — ставится она, а не отключается мод",
                "\t - Mod 'Mod Menu' (modmenu) 7.2.2 requires version 0.92.0 or later of fabric-api, which is missing!",
                vec![("install-dep", "fabric-api|>=0.92.0")],
            ),
            (
                "Fabric: зависимость не той версии — меняется версия зависимости",
                "\t - Mod 'Iris' (iris) 1.7.0 requires version 0.5.8 or later of mod 'Sodium' (sodium), but only the wrong version is present: 0.5.3!",
                vec![("set-mod-version", "sodium-fabric-0.5.3.jar|>=0.5.8")],
            ),
            (
                "две надстройки просят свою версию одного мода — одна кнопка с обоими требованиями",
                "\t - Mod 'Iris' (iris) 1.7.0 requires version 0.5.8 or later of mod 'Sodium' (sodium), but only the wrong version is present: 0.5.3!\n\t - Mod 'Walkers' (walkers) 1.0 requires version 0.5.10 or later of mod 'Sodium' (sodium), but only the wrong version is present: 0.5.3!",
                vec![("set-mod-version", "sodium-fabric-0.5.3.jar|>=0.5.8 >=0.5.10")],
            ),
            (
                "Fabric: несовместимый мод отключается",
                "\t - Mod 'Iris' (iris) 1.7.0 is incompatible with any version of mod 'OptiFabric' (optifabric), yet a conflicting version is present: 1.13.0!",
                vec![("disable-mod", "optifabric-1.13.0.jar")],
            ),
            (
                "Forge: мод под другую версию игры с источником — ставится версия под игру",
                "\tMod ID: 'minecraft', Requested by: 'walkers', Expected range: '[1.20.4,)', Actual version: '1.20.1'\n\tMod ID: 'craftedcore', Requested by: 'walkers', Expected range: '[5.8.1,)', Actual version: '[MISSING]'",
                vec![("set-mod-version", "walkers-1.0.jar|*"), ("install-dep", "craftedcore|>=5.8.1")],
            ),
            (
                "мод просит загрузчик новее — обновляется загрузчик, а не отключается мод",
                "\t - Mod 'Iris' (iris) 1.7.0 requires version 0.16.0 or later of fabricloader, but only the wrong version is present: 0.14.21!",
                vec![("update-loader", "fabricloader|>=0.16.0")],
            ),
            (
                "Forge: дубль — остаётся файл, который знает сборка",
                "\tMod ID: 'jei' from mod files: jei-1.20.1-forge-15.2.0.27.jar, jei-1.20.1-forge-15.3.0.4.jar",
                vec![("disable-mod", "jei-1.20.1-forge-15.2.0.27.jar")],
            ),
            (
                "миксин мода с источником — обновление, отключение остаётся кнопкой",
                "[main/ERROR]: Mixin apply for mod sodium failed sodium.mixins.json:WorldRendererMixin from mod sodium",
                vec![("set-mod-version", "sodium-fabric-0.5.3.jar|*")],
            ),
            (
                "наш мод убирается карантином, починка его не трогает",
                "\t - Mod 'Millida' (millida) 0.1.11 requires any version of fabric-api, which is missing!",
                vec![],
            ),
        ];
        for (why, log, want) in cases {
            let actions: Vec<CrashAction> = finding_actions(&loader_findings(log), &files, &sourced).into_iter().map(|(a, _)| a).collect();
            let got: Vec<(String, String)> = actions.iter().filter(|a| a.in_plan).map(|a| (a.kind.clone(), a.arg.clone())).collect();
            let want: Vec<(String, String)> = want.iter().map(|(k, a)| (k.to_string(), a.to_string())).collect();
            assert_eq!(got, want, "{}", why);
            if let Some(plan) = fix_plan(&actions) {
                let steps = plan_steps(&plan.arg).expect("план, собранный ядром, обязан пройти собственную проверку");
                assert_eq!(steps, want, "{}: план — это шаги в том же порядке", why);
                assert_eq!(plan.steps.len(), want.len(), "{}: игрок видит каждый шаг", why);
            } else {
                assert!(want.is_empty(), "{}: шаги есть, а плана нет", why);
            }
        }
    }

    /// The loader's own words for NeoForge 1.21.1 -> what the plan does with the renderers.
    #[test]
    fn of_two_renderers_that_refuse_each_other_one_stays() {
        let files = |id: &str| Some(format!("{}.jar", id.to_lowercase()));
        let sourced = |_: &str| true;
        let refuses = |by: &str, other: &str| format!("\tMod '{by}' is incompatible with '{other}', versions: '[0,)'; Version found: '1.0.15'\n");
        let head = "[main/ERROR] [net.neoforged.fml.loading.ModSorter/LOADING]: Incompatibilities between mods:\n".to_string();
        let asks = "[main/ERROR] [net.neoforged.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:\n\tMod ID: 'embeddium', Requested by: 'oldaddon', Expected range: '[1.0.16,)', Actual version: '1.0.15'\n";
        let cases = [
            (head.clone() + &refuses("embeddium", "sodium") + &refuses("sodium", "embeddium"), vec!["embeddium.jar"], "the pair alone"),
            (head.clone() + &refuses("sodium", "embeddium") + &refuses("embeddium", "sodium") + &refuses("iris", "embeddium"), vec!["embeddium.jar"], "Iris refuses Embeddium too"),
            (head.clone() + &refuses("embeddium", "sodium"), vec!["sodium.jar"], "only one of them refuses: as the loader says"),
            (head.clone() + &refuses("a", "b") + &refuses("b", "a"), vec!["b.jar"], "any other pair: one goes, not both"),
            (head.clone() + &refuses("a", "b") + &refuses("b", "a") + &refuses("c", "a"), vec!["a.jar"], "a third mod decides"),
            (asks.to_string() + &head + &refuses("embeddium", "sodium") + &refuses("sodium", "embeddium"), vec!["embeddium.jar"], "a mod switched off is not moved to a version"),
        ];
        for (log, want, why) in cases {
            let actions: Vec<CrashAction> = finding_actions(&loader_findings(&log), &files, &sourced).into_iter().map(|(a, _)| a).collect();
            let plan: Vec<(&str, &str)> = actions.iter().filter(|a| a.in_plan).map(|a| (a.kind.as_str(), a.arg.as_str())).collect();
            assert_eq!(plan, want.iter().map(|f| ("disable-mod", *f)).collect::<Vec<_>>(), "{why}");
        }
    }

    #[test]
    fn a_missing_dependency_is_one_button_and_its_mod_can_be_switched_off() {
        let files = |name: &str| -> Option<String> {
            match name.to_lowercase().as_str() {
                "aether emissivity" | "aether_emissivity" => Some("aether_emissivity-1.0.jar".into()),
                "tacz addon a" | "taczaddona" => Some("tacz-addon-a.jar".into()),
                "tacz addon b" | "taczaddonb" => Some("tacz-addon-b.jar".into()),
                _ => None,
            }
        };
        let sourced = |_: &str| false;
        let log = "\t - Mod 'Aether Emissivity' (aether_emissivity) 1.0 requires any version of moremcmeta, which is missing!\n\t - Mod 'Tacz Addon A' (taczaddona) 1.0 requires any version of tacz, which is missing!\n\t - Mod 'Tacz Addon B' (taczaddonb) 1.0 requires any version of tacz, which is missing!";
        let actions: Vec<CrashAction> = finding_actions(&loader_findings(log), &files, &sourced).into_iter().map(|(a, _)| a).collect();
        let installs: Vec<&str> = actions.iter().filter(|a| a.kind == "install-dep").map(|a| a.label.as_str()).collect();
        assert_eq!(installs, vec!["Поставить «moremcmeta»", "Поставить «tacz»"], "одна зависимость — одна кнопка");
        let off: Vec<(&str, bool)> = actions.iter().filter(|a| a.kind == "disable-mod").map(|a| (a.arg.as_str(), a.in_plan)).collect();
        assert!(off.contains(&("aether_emissivity-1.0.jar", false)), "зависимости может не быть под загрузчик сборки — мод можно выключить, но не сами: {off:?}");
    }

    #[test]
    fn an_outdated_dependency_is_not_answered_by_looking_for_missing_ones() {
        let outdated = "[main/ERROR] [net.minecraftforge.fml.loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:\n\
                        \tMod ID: 'resourcefullib', Requested by: 'golemoverhaul', Expected range: '[2.1.29,)', Actual version: '2.1.20'\n\
                        \tMod ID: 'terrablender', Requested by: 'yungscavebiomes', Expected range: '(3.0.0.167,)', Actual version: '3.0.0.167'";
        let missing = format!("{}\n\tMod ID: 'craftedcore', Requested by: 'walkers', Expected range: '[5.8.1,)', Actual version: '[MISSING]'", outdated);
        let files = |id: &str| Some(format!("{id}.jar"));
        let sourced = |_: &str| true;
        let fixes: Vec<String> = finding_actions(&loader_findings(outdated), &files, &sourced).into_iter().map(|(a, _)| a.kind).collect();
        assert_eq!(fixes, ["set-mod-version", "set-mod-version"], "each outdated dependency gets its own version change");
        let cases: [(&str, bool, &str); 3] = [
            (outdated, false, "both dependencies are installed, only too old: the audit adds nothing and tells the player the cause is elsewhere"),
            (missing.as_str(), false, "a missing dependency already has its own button"),
            ("", true, "the loader did not say what is missing: the audit stays the main button"),
        ];
        for (log, want, why) in cases {
            let reason = if log.is_empty() { "Не хватает зависимости одного из модов.".to_string() } else { super::super::launch::crash_verdict(log).reason };
            assert!(reason.to_lowercase().contains("зависимост"), "{why}: the verdict must speak of dependencies, got {reason}");
            let diag = diagnose("Test-no-such-profile", &reason, "", log);
            let kinds: Vec<&str> = diag.actions.iter().map(|a| a.kind.as_str()).collect();
            assert_eq!(kinds.contains(&"install-deps"), want, "{why}: {kinds:?}");
            if want {
                assert_eq!(kinds.first(), Some(&"install-deps"), "{why}");
            }
        }
    }

    #[test]
    fn class_files_tell_the_java_they_were_built_for() {
        assert_eq!(class_file_java(&[0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, 69]), Some(25));
        assert_eq!(class_file_java(&[0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, 52]), Some(8));
        assert_eq!(class_file_java(&[0x50, 0x4B, 0x03, 0x04, 0, 0, 0, 69]), None);
        assert_eq!(class_file_java(&[0xCA, 0xFE]), None);
    }

    #[test]
    fn old_forge_on_new_java8_offers_the_java_it_runs_on() {
        let diag = diagnose("Test", OLD_MODLAUNCHER_JAVA8_REASON, "", "");
        let first = diag.actions.first().expect("кнопка есть");
        assert_eq!((first.kind.as_str(), first.arg.as_str()), ("install-java", OLD_FORGE_JAVA_ARG), "свежая Java 8 зацикливала тот же вылет");
    }

    #[test]
    fn a_mod_for_a_newer_java_is_found_by_its_mixins() {
        let log = "[main/ERROR]: Minecraft has crashed!\njava.lang.IllegalArgumentException: The requested compatibility level JAVA_25 could not be set. Level is not supported by the active JRE or ASM version (Java 21, ASM 9.9)\n\tat org.spongepowered.asm.mixin.MixinEnvironment.setCompatibilityLevel(MixinEnvironment.java:1)";
        assert_eq!(refused_java_level(log), Some("JAVA_25"));
        assert_eq!(refused_java_level("[main/INFO]: Compatibility level set to JAVA_21"), None, "said at every healthy start");
        assert_eq!(super::super::launch::crash_verdict(log).kind, "api_mismatch");

        let dir = std::env::temp_dir().join(format!("millida-java-level-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // (entry, text, found, why)
        for (i, (entry, text, found, why)) in [
            ("newer.mixins.json", r#"{"compatibilityLevel":"JAVA_25"}"#, true, "the one"),
            ("mixins.newer.json", r#"{"compatibilityLevel":"JAVA_25"}"#, true, "the other way to name a config"),
            ("own.mixins.json", r#"{"compatibilityLevel":"JAVA_21"}"#, false, "fits this Java"),
            ("own.mixins.json", r#"{"package":"a.b"}"#, false, "names no level"),
            ("fabric.mod.json", r#"{"compatibilityLevel":"JAVA_25"}"#, false, "not a config of mixins"),
            ("assets/a/x.mixins.json", r#"{"compatibilityLevel":"JAVA_25"}"#, false, "a resource, the loader does not read it"),
        ]
        .into_iter()
        .enumerate()
        {
            let path = dir.join(format!("{i}.jar"));
            let mut w = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
            w.start_file(entry, zip::write::SimpleFileOptions::default()).unwrap();
            std::io::Write::write_all(&mut w, text.as_bytes()).unwrap();
            w.finish().unwrap();
            assert_eq!(asks_java_level(&path, "JAVA_25"), found, "{why}");
        }
        assert!(!asks_java_level(&dir.join("no.jar"), "JAVA_25"), "a jar that cannot be read names nobody");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_forge_without_the_backports_is_offered_a_newer_one() {
        let log = "ModLauncher running: args [--fml.forgeVersion, 47.2.0]\n---- Minecraft Crash Report ----\n\
                   java.lang.NoSuchMethodError: 'net.minecraft.resources.ResourceLocation net.minecraft.resources.ResourceLocation.parse(java.lang.String)'\n\
                   \tat com.example.mod.Ids.<clinit>(Ids.java:12) ~[moonlight-1.20-2.16.jar%23213!/:?] {}\n";
        let reason = super::super::launch::crash_verdict(log).reason;
        let first = diagnose("Test-no-such-profile", &reason, "", log).actions.into_iter().next().map(|a| (a.kind, a.arg));
        assert_eq!(first, Some(("update-loader".to_string(), "forge|[47.3.30,)".to_string())), "one button, and the mod stays");
    }

    #[test]
    fn a_loader_update_only_helps_the_loader_the_build_runs() {
        let cases = [
            ("fabric", "fabricloader", true, "мод Fabric просит новый Fabric Loader"),
            ("quilt", "quilt_loader", true, "то же для Quilt"),
            ("forge", "forge", true, "мод Forge просит Forge новее"),
            ("neoforge", "javafml", true, "javafml у NeoForge — его же загрузчик"),
            ("forge", "fabricloader", false, "мод Fabric в сборке Forge — обновление загрузчика не поможет, только отключение"),
            ("vanilla", "fabricloader", false, "у ванильной сборки загрузчика нет"),
        ];
        for (loader, dep, want, why) in cases {
            assert_eq!(loader_serves(loader, dep), want, "{}", why);
        }
    }

    /// arg -> accepted. A plan comes back from the webview; only mod-set
    /// changes the core itself would have listed may run from it.
    #[test]
    fn a_plan_from_the_webview_is_checked_step_by_step() {
        let cases: [(&str, bool, &str); 6] = [
            (r#"[["install-dep","fabric-api|*"],["disable-mod","a.jar"]]"#, true, "обычный план"),
            (r#"[["set-ram","65536"]]"#, false, "память — не шаг починки модов"),
            (r#"[["update-loader","fabricloader|>=0.16.0"]]"#, true, "обновление загрузчика — шаг плана"),
            (r#"[["install-java","8"]]"#, false, "Java — отдельная кнопка"),
            ("[]", false, "пустой план"),
            ("not json", false, "мусор"),
        ];
        for (arg, ok, why) in cases {
            assert_eq!(plan_steps(arg).is_ok(), ok, "{}", why);
        }
        let deps: [(&str, bool, &str); 5] = [
            ("fabric-api|>=0.92.0", true, "id и диапазон"),
            ("craftedcore|>=5.8.1 <6", true, "полуинтервал"),
            ("../x|*", false, "путь вместо id"),
            ("Fabric API|*", false, "заголовок вместо id"),
            ("jei|>=1;rm", false, "лишние символы в диапазоне"),
        ];
        for (arg, ok, why) in deps {
            assert_eq!(dep_arg(arg).is_ok(), ok, "{}: {}", arg, why);
        }
    }

    #[test]
    fn memory_verdict_offers_memory_first() {
        let diag = diagnose("Test", "Не хватило оперативной памяти. Добавь ОЗУ в настройках сборки.", "", "");
        assert_eq!(
            diag.actions.first().map(|a| a.kind.as_str()),
            Some("set-ram"),
            "кнопка с памятью должна быть первой — иначе игрок нажмёт «Починить сборку», которая тут ничего не меняет",
        );
    }

    #[test]
    fn a_driver_verdict_without_vendor_still_gets_a_driver_page() {
        let diag = diagnose("Test", "Видеокарта не справилась с кадром. Обнови драйвер видеокарты до последней версии.", "", "");
        assert!(diag.actions.iter().any(|a| a.kind == "open-url" && a.arg.starts_with("https://")));
    }

    #[test]
    fn advice_already_given_turns_into_buttons() {
        use super::super::driveradvice::{AGAIN_BARE_REASON, AGAIN_REASON};
        let kinds = |d: &CrashDiag| d.actions.iter().map(|a| a.kind.clone()).collect::<Vec<_>>();
        let window = |again: DriverAgain| diagnose("Test-no-such-profile", AGAIN_REASON, "", "").with_driver_again(Some(again));

        let d = window(DriverAgain { other_card: Some(GpuPref::Integrated), on_vulkan: true, latest_mods: true });
        assert_eq!(kinds(&d), ["switch-gpu", "use-opengl", "repair", "share-log"], "the driver page is not offered again");
        assert_eq!((d.actions[0].arg.as_str(), d.reason.as_str(), d.driver_again), ("integrated", AGAIN_REASON, true));

        let d = window(DriverAgain { other_card: None, on_vulkan: false, latest_mods: true });
        assert_eq!((kinds(&d), d.reason.as_str()), (vec!["repair".to_string(), "share-log".to_string()], AGAIN_BARE_REASON), "nothing to press: the words say what to do by hand");

        let first = diagnose("Test-no-such-profile", "Игра упала внутри драйвера видеокарты NVIDIA — сама игра тут ни при чём.", "", "").with_driver_again(None);
        assert!(!first.driver_again && kinds(&first).contains(&"open-url".to_string()), "the first crash keeps the link to the driver");
    }

    #[test]
    fn driver_verdict_links_the_right_vendor() {
        let diag = diagnose("Test", "Игра упала внутри драйвера видеокарты NVIDIA — сама игра тут ни при чём.", "", "");
        let link = diag.actions.iter().find(|a| a.kind == "open-url").map(|a| a.arg.clone());
        assert_eq!(link.as_deref(), Some("https://www.nvidia.com/Download/index.aspx"));
    }

    /// duplicate as the loader printed it x versions in the build -> which copy
    /// goes off. The newest copy stays: switching it off would undo the update
    /// the player most likely just made.
    #[test]
    fn a_duplicate_keeps_its_newest_copy() {
        let versions = |file: &str| -> Option<String> {
            match file {
                "sodium-0.5.3.jar" => Some("0.5.3+mc1.20.1".into()),
                "sodium-0.5.8.jar" => Some("0.5.8+mc1.20.1".into()),
                "jei-old.jar" => Some("15.2.0.27".into()),
                "jei-new.jar" => Some("15.3.0.4".into()),
                _ => None,
            }
        };
        let jars = |id: &str| -> Vec<String> {
            match id {
                "sodium" => vec!["sodium-0.5.8.jar".into(), "sodium-0.5.3.jar".into()],
                _ => vec![],
            }
        };
        let none = |_: &str| -> Option<String> { None };
        let sourced = |_: &str| false;
        let dup = |id: &str, files: &[&str]| LoaderFinding::Duplicate { id: id.into(), files: files.iter().map(|f| f.to_string()).collect() };
        let cases: Vec<(&str, LoaderFinding, Vec<&str>)> = vec![
            ("Quilt/Fabric не назвали файлы — берутся из сборки, выключается старший по возрасту", dup("sodium", &[]), vec!["sodium-0.5.3.jar"]),
            ("загрузчик перечислил новую копию первой — порядок не решает", dup("jei", &["jei-new.jar", "jei-old.jar"]), vec!["jei-old.jar"]),
            ("версия одной копии не прочлась — она и уходит", dup("jei", &["jei-new.jar", "mystery.jar"]), vec!["mystery.jar"]),
            ("в сборке одна копия — выключать нечего", dup("create", &[]), vec![]),
        ];
        for (why, finding, want) in cases {
            let settled = settle_duplicates(vec![finding], &jars, &versions);
            let off: Vec<String> = finding_actions(&settled, &none, &sourced)
                .into_iter()
                .filter(|(a, _)| a.kind == "disable-mod")
                .map(|(a, _)| a.arg)
                .collect();
            assert_eq!(off, want.iter().map(|s| s.to_string()).collect::<Vec<_>>(), "{why}");
        }
    }

    /// Two modules with one package: (the two, files that carry it, what becomes of it, why).
    #[test]
    fn a_package_clash_points_at_the_file_to_go() {
        let clash = |a: &str, b: &str| vec![LoaderFinding::PackageClash { a: a.into(), b: b.into(), package: "net.x.y".into() }];
        let two = |_: &str| vec!["a.jar".to_string(), "b.jar".to_string()];
        let one = |_: &str| vec!["forgeconfigapiport-fabric.jar".to_string()];
        assert_eq!(settle_package_clashes(clash("sodium", "sodium_service"), &two), [LoaderFinding::Duplicate { id: "sodium".into(), files: two("") }]);
        for (a, b) in [("forgeconfigapiport", "fmlcore"), ("fmlcore", "forgeconfigapiport")] {
            let by = ModRef { name: "forgeconfigapiport".into(), id: "forgeconfigapiport-fabric.jar".into() };
            assert_eq!(settle_package_clashes(clash(a, b), &one), [LoaderFinding::FailedToLoad { by }], "{a} and {b}");
        }
        assert_eq!(settle_package_clashes(clash("iris", "sodium"), &one), clash("iris", "sodium"), "the other copy sits inside some jar: nothing to point at");
        assert!(!named_by_loader(&clash("iris", "sodium")));
    }

    #[test]
    fn opengl_is_offered_only_for_an_error_of_vulkan_itself() {
        assert!(vulkan_failed("com.mojang.renderpearl.api.device.gpudevicelossexception: vk_error_device_lost: failed to present image"));
        assert!(!vulkan_failed("[render thread/info]: vulkan device: geforce, vk_error_device_lost handling enabled"));
    }

    /// class -> package that may name its jar. Two levels are shared by
    /// unrelated mods of one author or one host, three are a mod's own.
    #[test]
    fn only_a_deep_package_names_a_jar() {
        let cases: [(&str, Option<&str>, &str); 3] = [
            ("com/simibubi/create/Create", Some("com/simibubi/create/"), "пакет мода"),
            ("com/example/Foo", None, "слишком общий пакет"),
            ("Foo", None, "класс без пакета"),
        ];
        for (class, want, why) in cases {
            assert_eq!(class_package(class).as_deref(), want, "{class}: {why}");
        }
    }

    /// log -> whether the loader named the mod itself. A guess (the crash report's «Suspected Mods»)
    /// and a complaint about our own mod never let the launcher switch mods off without the player.
    #[test]
    fn only_the_loader_naming_a_mod_counts_as_named() {
        let cases: [(&str, bool, &str); 5] = [
            ("\t - Mod 'Iris' (iris) 1.7.0 is incompatible with any version of mod 'OptiFabric' (optifabric), yet a conflicting version is present: 1.13.0!", true, "Fabric: явная несовместимость"),
            ("[main/ERROR]: Mixin apply for mod sodium failed sodium.mixins.json:WorldRendererMixin from mod sodium", true, "миксин назвал мод"),
            ("\t - Mod 'Mod Menu' (modmenu) 7.2.2 requires version 0.92.0 or later of fabric-api, which is missing!", true, "нехватка зависимости"),
            ("\t - Mod 'Millida' (millida) 0.1.11 requires any version of fabric-api, which is missing!", false, "наш мод — у него карантин"),
            ("Игра вылетела без единой строки загрузчика", false, "загрузчик ничего не назвал"),
        ];
        for (log, want, why) in cases {
            assert_eq!(named_by_loader(&loader_findings(log)), want, "{why}");
        }
        let guess = [LoaderFinding::Suspected { by: ModRef { name: "Create".into(), id: "create".into() } }];
        assert!(!named_by_loader(&guess), "«Suspected Mods» — догадка игры, а не слово загрузчика");
        let diag = diagnose("Test-no-such-profile", "Игра вылетела. Загляни в лог — там причина.", "", "");
        assert!(!diag.loader_named, "вылет без находок загрузчика ничего не называет");
    }

    /// A crash nothing explains, in a build that never ran with this kind of
    /// state recorded, gets no «switch off new mods» guess.
    #[test]
    fn no_good_launch_on_record_means_no_new_mods_offer() {
        let diag = diagnose("Test-no-such-profile", "Игра вылетела. Загляни в лог — там причина.", "", "");
        assert!(!diag.actions.iter().any(|a| a.kind == "disable-added"), "без записи об удачном запуске гадать нечего");
    }
}
