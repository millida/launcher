// Reads mod info straight from the jar files on disk: name, version, dependencies, icon (fabric.mod.json, mods.toml). No network, nothing leaves the computer.
use crate::engine::*;
use base64::Engine as _;
use serde_json::Value;
use std::collections::HashMap;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};

mod legacy_mod;

const DESC_LIMIT: usize = 600;
const ICON_LIMIT: usize = 320_000;

/// Guards against a crafted jar: a nested archive is read into memory whole, so
/// both how deep the walk goes and how much it may unpack are bounded.
const MAX_ENTRY: u64 = 64 * 1024 * 1024;
const MAX_NESTED: usize = 128;
const NESTED_DEPTH: u32 = 3;

/// Bumped whenever the parser starts extracting a new field: cache entries are
/// keyed by (size, mtime), so without it an old cache would keep answering with
/// fields the previous version never filled in.
const META_REV: u32 = 20;

/// A `breaks` entry as the mod author wrote it: which mod, and under what
/// version range. `"breaks": {"fabric-api": "<0.144.3+26.1"}` means "needs a
/// newer Fabric API than that", not "never install with Fabric API" — collapsing
/// it to a bare id would report every such minimum-version guard as a hard
/// conflict, even once the newer version is the one being installed.
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct BreakRule {
    pub id: String,
    pub range: String,
}

/// Relations as one loader's manifest states them. A multi-loader jar carries a
/// manifest per loader, and each loader reads only its own: Explorify's
/// fabric.mod.json asks for Fabric API, its neoforge.mods.toml asks for nothing.
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct LoaderRelations {
    pub loader: String,
    pub requires: Vec<String>,
    pub breaks: Vec<BreakRule>,
    /// The version of this loader the manifest demands, as the author wrote it:
    /// a Maven range in mods.toml (`[21.1.252,)`), a predicate in fabric.mod.json
    /// (`>=0.16.0`). Empty when it asks for none.
    #[serde(default)]
    pub loader_range: String,
    /// The version each required mod must have, and an optional Forge one when it
    /// is there, as the author wrote it. A requirement written as a list of
    /// alternatives is kept as `*`.
    #[serde(default)]
    pub require_ranges: Vec<BreakRule>,
    /// The game version this manifest accepts, as its author wrote it: a Fabric/Quilt predicate list
    /// (alternatives joined by `||`) or a Maven range from mods.toml. Empty when it names none,
    /// or only a bare version, which Forge reads as «recommended» and not as a requirement.
    #[serde(default)]
    pub game_range: String,
}

/// Metadata read from the content file itself (fabric.mod.json, mods.toml,
/// mcmod.info, pack.mcmeta): works offline and for files unknown to Modrinth.
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct LocalMeta {
    pub kind: String,
    pub file_name: String,
    #[serde(default)] pub size: u64,
    #[serde(default)] pub mtime: u64,
    #[serde(default)] pub title: String,
    #[serde(default)] pub description: String,
    #[serde(default)] pub version: String,
    #[serde(default)] pub authors: String,
    #[serde(default)] pub icon: String,
    #[serde(default)] pub mc: String,
    #[serde(default)] pub loader: String,
    /// Every loader the file answers for. A multi-loader release ships one jar
    /// with metadata for several loaders, and `loader` alone names only the
    /// first one the parse chain matched.
    #[serde(default)] pub loaders: Vec<String>,
    /// Loader-level identity and relations, used by the dependency resolver for
    /// files that no catalog knows.
    #[serde(default)] pub mod_id: String,
    #[serde(default)] pub provides: Vec<String>,
    #[serde(default)] pub requires: Vec<String>,
    #[serde(default)] pub breaks: Vec<BreakRule>,
    #[serde(default)] pub relations: Vec<LoaderRelations>,
    #[serde(default)] pub meta_rev: u32,
    /// SHA-1 of the file, filled in by the content scan for files no catalog installed. Valid
    /// while `size` and `mtime` stay what they were: a changed file is read again and this empties.
    #[serde(default)] pub sha1: String,
}

/// Ids the loader itself answers for: asking the user to install "minecraft" or
/// "fabricloader" as a missing dependency would be noise, not a finding.
const ENV_IDS: &[&str] = &[
    "minecraft", "java", "mcp", "forge", "neoforge", "fml", "javafml", "lowcodefml",
    "mod_minecraftforge", "minecraftforge", "forgemodloader",
    "fabricloader", "fabric-loader", "quilt_loader", "quilt_base", "quilt_loader_api",
];

pub fn is_env_mod_id(id: &str) -> bool {
    let low = id.to_ascii_lowercase();
    ENV_IDS.contains(&low.as_str())
}

fn push_id(out: &mut Vec<String>, id: &str) {
    let id = id.trim();
    if id.is_empty() || is_env_mod_id(id) || out.iter().any(|x| x == id) {
        return;
    }
    out.push(id.to_string());
}

type Jar = zip::ZipArchive<std::fs::File>;

fn clean_text(s: &str, limit: usize) -> String {
    let mut plain = String::with_capacity(s.len());
    let mut it = s.chars();
    while let Some(c) = it.next() {
        if c == '§' {
            it.next();
            continue;
        }
        plain.push(c);
    }
    let joined = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    if joined.chars().count() > limit {
        joined.chars().take(limit).collect::<String>() + "…"
    } else {
        joined
    }
}

fn entry_bytes<R: Read + Seek>(jar: &mut zip::ZipArchive<R>, name: &str) -> Option<Vec<u8>> {
    let mut f = jar.by_name(name).ok()?;
    if f.size() > MAX_ENTRY {
        return None;
    }
    let mut b = Vec::new();
    f.read_to_end(&mut b).ok()?;
    Some(b)
}

fn entry_text<R: Read + Seek>(jar: &mut zip::ZipArchive<R>, name: &str) -> Option<String> {
    entry_bytes(jar, name).map(|b| String::from_utf8_lossy(&b).to_string())
}

/// Fabric API ships as one jar with ~50 modules nested inside META-INF/jars,
/// and mods depend on those module ids directly ("fabric-rendering-fluids-v1").
/// Reading only the outer manifest makes every such module look absent, so the
/// audit reports missing mods that are already installed and offers no fix,
/// because no catalog sells a module separately.
///
/// Forge and NeoForge do the same through JarJar (META-INF/jarjar), and there
/// the bundled jar is a whole mod, not a module: Create 6 ships Flywheel that
/// way. Its manifest is a toml, so both metadata shapes are read here.
///
/// What the bundled Forge mods require counts as well: Create Aeronautics is an empty shell around
/// three mods, and Sable, which all three demand, is named only in their manifests. A bundled Fabric
/// mod whose requirement is not met is left out by the loader without a word, so it demands nothing.
fn bundled_mods<R: Read + Seek>(jar: &mut zip::ZipArchive<R>, depth: u32, out: &mut Bundled) {
    if depth == 0 {
        return;
    }
    let names: Vec<String> = jar
        .file_names()
        .filter(|n| n.to_ascii_lowercase().ends_with(".jar"))
        .take(MAX_NESTED)
        .map(String::from)
        .collect();
    for name in names {
        let Some(bytes) = entry_bytes(jar, &name) else { continue };
        let Ok(mut inner) = zip::ZipArchive::new(std::io::Cursor::new(bytes)) else { continue };
        for file in ["fabric.mod.json", "quilt.mod.json"] {
            let Some(text) = entry_text(&mut inner, file) else { continue };
            let Some(v) = lenient_json(&text) else { continue };
            let root = if v["quilt_loader"].is_object() { v["quilt_loader"].clone() } else { v.clone() };
            push_id(&mut out.ids, root["id"].as_str().unwrap_or(""));
            for id in id_list(&root["provides"], false) {
                push_id(&mut out.ids, &id);
            }
        }
        for file in [NEOFORGE_TOML, FORGE_TOML] {
            let Some(text) = entry_text(&mut inner, file) else { continue };
            for id in forge_mod_ids(&text) {
                push_id(&mut out.ids, &id);
            }
            // The folder JarJar loads mods from; a jar lying elsewhere is not loaded as a mod.
            if name.starts_with("META-INF/jarjar/") {
                out.needs.push(forge_loader_relations(&text, file));
            }
        }
        bundled_mods(&mut inner, depth - 1, out);
    }
}

/// The mods shipped inside a jar: the ids they answer for, and what each Forge/NeoForge one of them
/// requires, by the loader that reads its manifest.
#[derive(Default)]
struct Bundled {
    ids: Vec<String>,
    needs: Vec<LoaderRelations>,
}

impl Bundled {
    /// Adds the requirements of the bundled mods to those of the jar that carries them. What the jar
    /// itself answers for is not asked of the build, and a version the jar asks for wins.
    fn add_needs(self, meta: &mut LocalMeta) {
        for need in self.needs {
            let lost: Vec<String> = need.requires.into_iter().filter(|id| id != &meta.mod_id && !meta.provides.contains(id)).collect();
            if lost.is_empty() {
                continue;
            }
            let at = match meta.relations.iter().position(|r| r.loader == need.loader) {
                Some(at) => at,
                // The jar's own manifest is for the other one of the pair: a second entry with nothing
                // but this need in it would be read instead of that manifest.
                None if meta.relations.iter().any(|r| matches!(r.loader.as_str(), "forge" | "neoforge")) => continue,
                None => {
                    meta.relations.push(LoaderRelations { loader: need.loader.clone(), ..Default::default() });
                    meta.relations.len() - 1
                }
            };
            let own = &mut meta.relations[at];
            for range in need.require_ranges {
                if lost.contains(&range.id) && !own.require_ranges.iter().any(|r| r.id == range.id) {
                    own.require_ranges.push(range);
                }
            }
            for id in &lost {
                push_id(&mut own.requires, id);
            }
        }
    }
}

const NEOFORGE_TOML: &str = "META-INF/neoforge.mods.toml";
const FORGE_TOML: &str = "META-INF/mods.toml";

/// What one mods.toml says, under the loader that reads it.
fn forge_loader_relations(text: &str, file: &str) -> LoaderRelations {
    let neo = file == NEOFORGE_TOML || shared_toml_is_neoforge(text);
    let loader = if neo { "neoforge" } else { "forge" };
    let (_, requires, breaks) = forge_relations(text);
    LoaderRelations {
        loader: loader.into(),
        requires,
        breaks,
        loader_range: forge_loader_range(text, loader),
        require_ranges: forge_require_ranges(text),
        game_range: forge_game_range(text),
    }
}

/// Every `[[mods]]` block of a Forge/NeoForge manifest. A bundled jar may carry
/// more than one mod, and each of those ids is something another mod can require.
fn forge_mod_ids(text: &str) -> Vec<String> {
    let mut out = vec![];
    for (header, kv) in toml_sections(text) {
        if header != "mods" {
            continue;
        }
        if let Some(id) = kv.get("modId") {
            push_id(&mut out, id);
        }
        // `provides = ["fabric-api-base"]`: Fabric API for Forge names its modules fabric_api_base
        // and answers for the Fabric spelling this way, which Sinytra Connector goes by.
        for id in kv.get("provides").into_iter().flat_map(|list| list.split(['[', ']', ',', '"', '\''])) {
            push_id(&mut out, id);
        }
    }
    out
}

/// Some mods ship fabric.mod.json with raw newlines inside string values,
/// which strict JSON rejects; retry with those characters escaped.
fn lenient_json(text: &str) -> Option<Value> {
    if let Ok(v) = serde_json::from_str::<Value>(text) {
        return Some(v);
    }
    let mut fixed = String::with_capacity(text.len());
    let mut in_str = false;
    let mut escaped = false;
    for c in text.chars() {
        match c {
            '"' if !escaped => {
                in_str = !in_str;
                fixed.push(c);
            }
            '\\' if in_str && !escaped => {
                escaped = true;
                fixed.push(c);
                continue;
            }
            '\n' | '\r' | '\t' if in_str => fixed.push(' '),
            _ => fixed.push(c),
        }
        escaped = false;
    }
    serde_json::from_str(&fixed).ok()
}

fn names_of(v: &Value) -> String {
    let one = |x: &Value| {
        x.as_str()
            .map(str::to_string)
            .or_else(|| x["name"].as_str().map(str::to_string))
    };
    if let Some(a) = v.as_array() {
        let list: Vec<String> = a.iter().filter_map(one).collect();
        return list.join(", ");
    }
    one(v).unwrap_or_default()
}

fn icon_of(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        return s.to_string();
    }
    v.as_object()
        .map(|o| {
            let mut best: (u32, String) = (0, String::new());
            for (k, val) in o {
                let px = k.parse::<u32>().unwrap_or(0);
                if px >= best.0 {
                    if let Some(p) = val.as_str() {
                        best = (px, p.to_string());
                    }
                }
            }
            best.1
        })
        .unwrap_or_default()
}

fn versions_of(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        return s.to_string();
    }
    v.as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", "))
        .unwrap_or_default()
}

/// Loader manifests spell relations three ways — {"id": "range"}, ["id"] and
/// [{"id": …, "optional": true}] — and all three mean the same list of ids.
fn id_list(v: &Value, drop_optional: bool) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    if let Some(o) = v.as_object() {
        for k in o.keys() {
            push_id(&mut out, k);
        }
        return out;
    }
    for x in v.as_array().into_iter().flatten() {
        if let Some(s) = x.as_str() {
            push_id(&mut out, s);
            continue;
        }
        if drop_optional && x["optional"].as_bool() == Some(true) {
            continue;
        }
        if let Some(s) = x["id"].as_str() {
            push_id(&mut out, s);
        }
    }
    out
}

fn push_break(out: &mut Vec<BreakRule>, id: &str, range: &str) {
    let id = id.trim();
    if id.is_empty() || is_env_mod_id(id) || out.iter().any(|b| b.id == id) {
        return;
    }
    out.push(BreakRule { id: id.to_string(), range: range.trim().to_string() });
}

/// The versions a manifest names for one mod: a string, or a list of alternatives. A list used to read as «any version».
fn range_of(v: &Value) -> String {
    let raw = match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" || "),
        _ => String::new(),
    };
    super::deps::plain_fabric_range(&raw)
}

/// Same three shapes as `id_list`, but keeps the version range each id applies
/// to instead of discarding it.
fn break_list(v: &Value) -> Vec<BreakRule> {
    let mut out: Vec<BreakRule> = vec![];
    if let Some(o) = v.as_object() {
        for (k, val) in o {
            push_break(&mut out, k, &range_of(val));
        }
        return out;
    }
    for x in v.as_array().into_iter().flatten() {
        if let Some(s) = x.as_str() {
            push_break(&mut out, s, "*");
            continue;
        }
        if let Some(s) = x["id"].as_str() {
            push_break(&mut out, s, &range_of(&x["versions"]));
        }
    }
    out
}

fn read_icon(jar: &mut Jar, candidates: &[String]) -> String {
    for name in candidates {
        let name = name.trim_start_matches('/');
        if name.is_empty() {
            continue;
        }
        let Some(bytes) = entry_bytes(jar, name) else { continue };
        if bytes.len() > ICON_LIMIT || bytes.len() < 8 {
            continue;
        }
        let mime = if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
            "image/png"
        } else if bytes.starts_with(&[0xFF, 0xD8]) {
            "image/jpeg"
        } else {
            continue;
        };
        // The mod icon goes into a data: link as base64 only to show it in the UI.
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        return format!("data:{};base64,{}", mime, b64);
    }
    String::new()
}

/// One value on its line, without the comment that may follow it. The MDK template comments every
/// line, bare values included: `mandatory=true #mandatory` read whole is not `true`, so JEI for
/// 1.20.1 looked as if it could do without mezz_config.
fn toml_scalar(raw: &str) -> String {
    let raw = raw.trim();
    for quote in ['"', '\''] {
        let Some(body) = raw.strip_prefix(quote) else { continue };
        let mut escaped = false;
        let end = body.char_indices().find_map(|(i, c)| {
            let closes = c == quote && !escaped;
            escaped = quote == '"' && c == '\\' && !escaped;
            closes.then_some(i)
        });
        let Some(end) = end else { return raw.to_string() };
        let tail = body[end + quote.len_utf8()..].trim_start();
        if tail.is_empty() || tail.starts_with('#') {
            return body[..end].to_string();
        }
        // Quotes left unescaped inside a text: whole up to the last one.
        return body[..body.rfind(quote).unwrap_or(end)].to_string();
    }
    raw.split('#').next().unwrap_or("").trim_end().to_string()
}

fn toml_values(text: &str) -> HashMap<String, String> {
    let mut out: HashMap<String, String> = HashMap::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        let t = line.trim();
        if t.starts_with('#') || t.starts_with('[') {
            continue;
        }
        let Some(eq) = t.find('=') else { continue };
        let key = t[..eq].trim().trim_matches('"').to_string();
        if key.is_empty() || key.contains(char::is_whitespace) {
            continue;
        }
        let raw = t[eq + 1..].trim();
        let mut value = String::new();
        let mut multi = false;
        for fence in ["'''", "\"\"\""] {
            let Some(rest) = raw.strip_prefix(fence) else { continue };
            multi = true;
            match rest.find(fence) {
                Some(end) => value = rest[..end].to_string(),
                None => {
                    value = rest.to_string();
                    for next in lines.by_ref() {
                        if let Some(end) = next.find(fence) {
                            value.push('\n');
                            value.push_str(&next[..end]);
                            break;
                        }
                        value.push('\n');
                        value.push_str(next);
                    }
                }
            }
            break;
        }
        if !multi {
            value = toml_scalar(raw);
        }
        if value.contains("${") {
            continue;
        }
        out.entry(key).or_insert(value);
    }
    out
}

/// `toml_values` flattens the whole file, which is enough for display fields but
/// loses which `[[dependencies.x]]` block a `modId` belongs to. Splitting on
/// header lines first keeps every block separate while reusing one value parser.
fn toml_sections(text: &str) -> Vec<(String, HashMap<String, String>)> {
    let mut chunks: Vec<(String, Vec<&str>)> = vec![(String::new(), vec![])];
    for line in text.lines() {
        // Manifests generated from the MDK template keep its notes on header
        // lines ("[[mods]] #mandatory"), and TOML allows a comment there.
        let head = line.split('#').next().unwrap_or("").trim();
        if head.starts_with('[') && head.ends_with(']') {
            chunks.push((head.trim_matches(|c| c == '[' || c == ']').to_string(), vec![]));
        } else if let Some(last) = chunks.last_mut() {
            last.1.push(line);
        }
    }
    chunks.into_iter().map(|(h, body)| (h, toml_values(&body.join("\n")))).collect()
}

/// The `[[dependencies.<id>]]` blocks the loader reads: those named after a mod of this same file. A
/// block left from the MDK template (`[[dependencies.examplemod]]` in Spore, `[[dependencies.template]]`
/// in DeltaForce Melee Pack) belongs to nobody, and Forge and NeoForge never look at it. A file that
/// names no mod at all is read whole.
fn forge_dependencies(text: &str) -> Vec<HashMap<String, String>> {
    let sections = toml_sections(text);
    let own: Vec<String> = sections.iter().filter(|(header, _)| header == "mods").filter_map(|(_, kv)| kv.get("modId").cloned()).collect();
    sections
        .into_iter()
        .filter_map(|(header, kv)| {
            let of = header.strip_prefix("dependencies.")?.trim().trim_matches(['"', '\'']).to_string();
            (own.is_empty() || own.contains(&of)).then_some(kv)
        })
        .collect()
}

/// Returns (own mod id, hard dependencies, incompatible mods). Forge marks a
/// dependency with `mandatory`, NeoForge switched to `type`, and files in the
/// wild carry either — a missing marker means required in both. An
/// `incompatible` block keeps its `versionRange`: most of them only reject old
/// releases ("[,2.1.0)" = "update Inventory Interactions"), not the mod itself.
fn forge_relations(text: &str) -> (String, Vec<String>, Vec<BreakRule>) {
    let own = toml_sections(text).into_iter().filter(|(header, _)| header == "mods").find_map(|(_, kv)| kv.get("modId").cloned()).unwrap_or_default();
    let (mut requires, mut breaks) = (vec![], vec![]);
    for kv in forge_dependencies(text) {
        let Some(id) = kv.get("modId") else { continue };
        if server_only(&kv) {
            continue;
        }
        let ty = kv.get("type").map(|s| s.to_ascii_lowercase()).unwrap_or_default();
        let mandatory = match kv.get("mandatory") {
            Some(v) => v.trim() == "true",
            None => ty.is_empty() || ty == "required",
        };
        if !mandatory && kv.get("versionRange").is_some_and(|r| takes_no_version(r)) {
            push_break(&mut breaks, id, "*");
        } else if ty == "incompatible" {
            push_break(&mut breaks, id, kv.get("versionRange").map(String::as_str).unwrap_or("*"));
        } else if mandatory {
            push_id(&mut requires, id);
        }
    }
    (own, requires, breaks)
}

/// A relation that holds on a dedicated server alone: the game of a player never checks it.
fn server_only(kv: &HashMap<String, String>) -> bool {
    kv.get("side").is_some_and(|s| s.trim().eq_ignore_ascii_case("server"))
}

/// Forge has no word for «does not get along with», so authors ask for a version that does not
/// exist: Chloride wants Toast Control `[0.0.0-NOT-COMPATIBLE]`.
fn takes_no_version(range: &str) -> bool {
    let low = range.to_ascii_lowercase();
    low.contains("not-compatible") || low.contains("incompatible")
}

/// The versions a mods.toml asks of other mods, in predicate syntax (`>=1.5.2`): the Forge twin of
/// fabric.mod.json's `depends`. The launch moves a mod that does not meet them to a file that does,
/// before the loader refuses the build. An optional mod counts too: it may be absent, but once it is
/// there Forge and NeoForge stop on a version outside the range (Veil with Sodium 0.8.13). A bare
/// version is only a recommendation to them. A list of alternative ranges and the environment ids
/// are left out: those are the loader's to judge.
fn forge_require_ranges(text: &str) -> Vec<BreakRule> {
    let mut out: Vec<BreakRule> = vec![];
    for kv in forge_dependencies(text) {
        let Some(id) = kv.get("modId") else { continue };
        let ty = kv.get("type").map(|s| s.to_ascii_lowercase()).unwrap_or_default();
        // `discouraged` only prints a warning.
        let checked = matches!(ty.as_str(), "" | "required" | "optional") && !server_only(&kv);
        let range = kv.get("versionRange").map(|r| r.trim().to_string()).unwrap_or_default();
        let bounded = range.starts_with(['[', '(']) && !takes_no_version(&range);
        let one_range = !range.contains("],") && !range.contains("),");
        let environment = matches!(id.as_str(), "minecraft" | "forge" | "neoforge");
        if !checked || !bounded || environment || !one_range || out.iter().any(|b| &b.id == id) {
            continue;
        }
        out.push(BreakRule { id: id.clone(), range: maven_range(&range) });
    }
    out
}

fn shared_toml_is_neoforge(text: &str) -> bool {
    let deps: Vec<HashMap<String, String>> =
        toml_sections(text).into_iter().filter(|(header, _)| header.starts_with("dependencies.")).map(|(_, kv)| kv).collect();
    if deps.is_empty() {
        return text.to_lowercase().contains("neoforge");
    }
    deps.iter().any(|kv| {
        let ty = kv.get("type").map(|s| s.to_ascii_lowercase()).unwrap_or_default();
        let required = match kv.get("mandatory") {
            Some(v) => v.trim() == "true",
            None => ty.is_empty() || ty == "required",
        };
        required && kv.get("modId").is_some_and(|id| id == "neoforge")
    })
}

/// The range a mods.toml puts on the loader itself. The loader is never a
/// dependency to install, so `forge_relations` drops it with the other
/// environment ids; this is the one place its version survives.
fn forge_loader_range(text: &str, loader: &str) -> String {
    forge_dependencies(text)
        .into_iter()
        .find(|kv| kv.get("modId").is_some_and(|id| id == loader) && kv.get("type").is_none_or(|t| !t.eq_ignore_ascii_case("incompatible")))
        .and_then(|kv| kv.get("versionRange").cloned())
        .map(|r| r.trim().to_string())
        .unwrap_or_default()
}

/// What a mods.toml asks of the game itself: the `minecraft` dependency, when it is a range.
fn forge_game_range(text: &str) -> String {
    forge_dependencies(text)
        .into_iter()
        .find(|kv| kv.get("modId").is_some_and(|id| id == "minecraft") && kv.get("type").is_none_or(|t| !t.eq_ignore_ascii_case("incompatible")))
        .and_then(|kv| kv.get("versionRange").cloned())
        .map(|r| r.trim().to_string())
        .filter(|r| r.starts_with(['[', '(']))
        .unwrap_or_default()
}

/// The game range of a fabric.mod.json (`depends.minecraft`) or quilt.mod.json (the `minecraft`
/// entry of `quilt_loader.depends`); a list is alternatives.
fn fabric_game_range(v: &Value, quilt: bool) -> String {
    let versions = |x: &Value| -> String {
        match x {
            Value::String(s) => s.trim().to_string(),
            Value::Array(a) => a.iter().filter_map(|i| i.as_str()).map(str::trim).collect::<Vec<_>>().join(" || "),
            _ => String::new(),
        }
    };
    if !quilt {
        return versions(&v["depends"]["minecraft"]);
    }
    v["quilt_loader"]["depends"]
        .as_array()
        .and_then(|a| a.iter().find(|d| d["id"].as_str() == Some("minecraft")))
        .map(|d| versions(&d["versions"]))
        .unwrap_or_default()
}

fn fabric_loader_range(v: &Value) -> String {
    v["depends"]["fabricloader"].as_str().unwrap_or("").trim().to_string()
}

fn fabric_rules(v: &Value, quilt: bool) -> (Vec<String>, Vec<BreakRule>) {
    let root = if quilt { &v["quilt_loader"] } else { v };
    let mut requires = id_list(&root["depends"], true);
    // An entrypoint read by the Kotlin adapter: Fabric Loader refuses the mod without the library that
    // brings the adapter. Zoomify 2.17 uses it and does not list the library (187 crashes in a week).
    if entrypoint_adapters(&root["entrypoints"]).any(|a| a == "kotlin") {
        push_id(&mut requires, "fabric-language-kotlin");
    }
    (requires, break_list(&root["breaks"]))
}

/// Adapters the entrypoints of a Fabric manifest ask for: `{"client": [{"adapter": "kotlin", ...}]}`.
fn entrypoint_adapters(v: &Value) -> impl Iterator<Item = &str> {
    v.as_object()
        .into_iter()
        .flat_map(|groups| groups.values())
        .flat_map(|group| group.as_array().into_iter().flatten().chain(group.is_object().then_some(group)))
        .filter_map(|e| e["adapter"].as_str())
}

/// Relations of every manifest in the jar, keyed by the loader that reads it.
/// Same loader naming as `declared_loaders`, and neoforge.mods.toml wins over a
/// shared mods.toml exactly as in `from_forge`.
fn loader_relations(jar: &mut Jar) -> Vec<LoaderRelations> {
    let mut out: Vec<LoaderRelations> = vec![];
    for (file, quilt) in [("fabric.mod.json", false), ("quilt.mod.json", true)] {
        let Some(v) = entry_text(jar, file).and_then(|t| lenient_json(&t)) else { continue };
        let (requires, breaks) = fabric_rules(&v, quilt);
        let loader_range = if quilt { String::new() } else { fabric_loader_range(&v) };
        let require_ranges = if quilt { vec![] } else { break_list(&v["depends"]) };
        out.push(LoaderRelations { loader: (if quilt { "quilt" } else { "fabric" }).into(), requires, breaks, loader_range, require_ranges, game_range: fabric_game_range(&v, quilt) });
    }
    for file in [NEOFORGE_TOML, FORGE_TOML] {
        let Some(text) = entry_text(jar, file) else { continue };
        let relations = forge_loader_relations(&text, file);
        if !out.iter().any(|r| r.loader == relations.loader) {
            out.push(relations);
        }
    }
    out
}

/// Old Forge lists dependencies as "jei@[1.0,)", and the @Mod spelling puts the
/// load order in front: "required-after:Thaumcraft" demands Thaumcraft, while
/// "after:NotEnoughItems" only orders loading when that mod happens to be there.
/// Cutting at the colon reported «required-after» itself as a missing mod.
fn mcmod_dep_id(spec: &str) -> Option<&str> {
    let id = match spec.split_once(':') {
        Some((order, rest)) if order.trim().to_ascii_lowercase().starts_with("required") => rest,
        Some(_) => return None,
        None => spec,
    };
    id.split(['@', '[', '(']).next().map(str::trim).filter(|s| !s.is_empty() && *s != "*")
}

/// One line may name several mods, by `;` or by a comma: "Forge@[10.13,),CoFHCore". A comma inside
/// brackets belongs to the version range. Left whole, the launch looked for a mod called
/// «forge,cofhcore» and told the player the build would not start.
fn mcmod_specs(line: &str) -> Vec<&str> {
    let (mut out, mut start, mut depth) = (vec![], 0, 0i32);
    for (i, c) in line.char_indices() {
        match c {
            '[' | '(' => depth += 1,
            ']' | ')' => depth -= 1,
            ';' => {
                out.push(&line[start..i]);
                (start, depth) = (i + 1, 0);
            }
            ',' if depth <= 0 => {
                out.push(&line[start..i]);
                start = i + 1;
            }
            _ => {}
        }
    }
    out.push(&line[start..]);
    out
}

fn mcmod_ids(v: &Value) -> Vec<String> {
    let specs: Vec<&str> = match v.as_str() {
        Some(s) => vec![s],
        None => v.as_array().into_iter().flatten().filter_map(Value::as_str).collect(),
    };
    let mut out = vec![];
    for spec in specs.into_iter().flat_map(mcmod_specs) {
        if let Some(id) = mcmod_dep_id(spec) {
            push_id(&mut out, id);
        }
    }
    out
}

fn pack_description(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        return s.to_string();
    }
    if let Some(a) = v.as_array() {
        return a.iter().map(pack_description).collect::<Vec<_>>().join("");
    }
    if v.is_object() {
        let mut s = v["text"].as_str().unwrap_or("").to_string();
        if let Some(extra) = v["extra"].as_array() {
            for e in extra {
                s.push_str(&pack_description(e));
            }
        }
        return s;
    }
    String::new()
}

/// Every loader the jar carries metadata for.
///
/// Mods like Collective and Balm ship a SINGLE file that answers for Fabric,
/// Forge and NeoForge at once, and for some of them no per-loader build exists
/// at all. The parse chain below stops at the first match, so such a file was
/// labelled by whichever manifest came first — `fabric` — and the audit then
/// refused it on a NeoForge build the author does support.
fn declared_loaders(jar: &mut Jar) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let add = |id: &str, out: &mut Vec<String>| {
        if !out.iter().any(|x| x == id) {
            out.push(id.to_string());
        }
    };
    if entry_text(jar, "fabric.mod.json").is_some() {
        add("fabric", &mut out);
    }
    if entry_text(jar, "quilt.mod.json").is_some() {
        add("quilt", &mut out);
    }
    if entry_text(jar, "META-INF/neoforge.mods.toml").is_some() {
        add("neoforge", &mut out);
    }
    // Same rule as `from_forge`: before NeoForge split the file off, its mods
    // declared themselves inside the shared mods.toml.
    if let Some(text) = entry_text(jar, "META-INF/mods.toml") {
        add(if shared_toml_is_neoforge(&text) { "neoforge" } else { "forge" }, &mut out);
    }
    let named = !out.is_empty();
    if entry_text(jar, "mcmod.info").is_some() {
        add("forge", &mut out);
    }
    // A mod that hooks the loader instead of registering with it (I18nUpdateMod)
    // has no Forge manifest at all: launchwrapper finds it by the TweakClass or
    // FMLCorePlugin of the jar manifest, ModLauncher by its transformation service.
    if entry_text(jar, "META-INF/MANIFEST.MF").is_some_and(|m| launchwrapper_entry(&m)) {
        add("forge", &mut out);
    }
    // `FMLModType` is read by Forge since 1.17 and by NeoForge alike. Mezz Config, which JEI for 1.21.1 needs, wraps its
    // NeoForge jar in one with this line and an `mcmod.info`: it was called a Forge mod in every build with JEI (28.12.2026).
    // A jar with a manifest of its own is judged by that.
    if !named && entry_text(jar, "META-INF/MANIFEST.MF").is_some_and(|m| m.lines().any(|l| l.starts_with("FMLModType:"))) || entry_text(jar, MODLAUNCHER_SERVICE).is_some() {
        add("forge", &mut out);
        add("neoforge", &mut out);
    }
    out
}

const MODLAUNCHER_SERVICE: &str = "META-INF/services/cpw.mods.modlauncher.api.ITransformationService";

/// Mixin's own tweaker is shipped by Fabric jars too, so it says nothing about Forge.
const MIXIN_TWEAKER: &str = "org.spongepowered.asm.launch.MixinTweaker";

fn launchwrapper_entry(manifest: &str) -> bool {
    manifest.lines().filter_map(|l| l.split_once(':')).any(|(key, value)| match key.trim() {
        "FMLCorePlugin" => !value.trim().is_empty(),
        "TweakClass" => !value.trim().is_empty() && value.trim() != MIXIN_TWEAKER,
        _ => false,
    })
}

fn from_fabric(jar: &mut Jar, meta: &mut LocalMeta, quilt: bool) -> bool {
    let file = if quilt { "quilt.mod.json" } else { "fabric.mod.json" };
    let Some(text) = entry_text(jar, file) else { return false };
    let Some(v) = lenient_json(&text) else { return false };
    let root = if quilt { v["quilt_loader"]["metadata"].clone() } else { v.clone() };
    let id = if quilt {
        v["quilt_loader"]["id"].as_str().unwrap_or("").to_string()
    } else {
        v["id"].as_str().unwrap_or("").to_string()
    };
    meta.loader = if quilt { "quilt".into() } else { "fabric".into() };
    meta.title = clean_text(root["name"].as_str().unwrap_or(&id), 90);
    meta.description = clean_text(root["description"].as_str().unwrap_or(""), DESC_LIMIT);
    meta.version = clean_text(
        if quilt { v["quilt_loader"]["version"].as_str().unwrap_or("") } else { v["version"].as_str().unwrap_or("") },
        40,
    );
    let authors = if quilt { names_of(&root["contributors"]) } else { names_of(&v["authors"]) };
    meta.authors = clean_text(&authors, 120);
    meta.mc = clean_text(
        &versions_of(if quilt { &v["quilt_loader"]["depends"] } else { &v["depends"]["minecraft"] }),
        60,
    );
    meta.mod_id = id.clone();
    (meta.requires, meta.breaks) = fabric_rules(&v, quilt);
    meta.provides = id_list(if quilt { &v["quilt_loader"]["provides"] } else { &v["provides"] }, false);
    let mut icons = vec![icon_of(&root["icon"])];
    if !id.is_empty() {
        icons.push(format!("assets/{}/icon.png", id));
    }
    meta.icon = read_icon(jar, &icons);
    true
}

fn from_forge(jar: &mut Jar, meta: &mut LocalMeta) -> bool {
    let neo = entry_text(jar, "META-INF/neoforge.mods.toml");
    let is_neo = neo.is_some();
    let Some(text) = neo.or_else(|| entry_text(jar, "META-INF/mods.toml")) else { return false };
    let kv = toml_values(&text);
    meta.loader = if is_neo || shared_toml_is_neoforge(&text) { "neoforge".into() } else { "forge".into() };
    meta.title = clean_text(kv.get("displayName").map(String::as_str).unwrap_or(""), 90);
    meta.description = clean_text(kv.get("description").map(String::as_str).unwrap_or(""), DESC_LIMIT);
    meta.version = clean_text(kv.get("version").map(String::as_str).unwrap_or(""), 40);
    meta.authors = clean_text(kv.get("authors").map(String::as_str).unwrap_or(""), 120);
    let (own, requires, breaks) = forge_relations(&text);
    for id in forge_mod_ids(&text) {
        if id != own {
            push_id(&mut meta.provides, &id);
        }
    }
    meta.mod_id = own;
    meta.requires = requires;
    meta.breaks = breaks;
    let mut icons: Vec<String> = vec![];
    if let Some(logo) = kv.get("logoFile") {
        icons.push(logo.clone());
    }
    if let Some(id) = kv.get("modId") {
        icons.push(format!("assets/{}/icon.png", id));
    }
    meta.icon = read_icon(jar, &icons);
    true
}

fn from_mcmod_info(jar: &mut Jar, meta: &mut LocalMeta) -> bool {
    let Some(text) = entry_text(jar, "mcmod.info") else { return false };
    let Some(v) = lenient_json(&text) else { return false };
    let entries: Vec<Value> = v.as_array().cloned().or_else(|| v["modList"].as_array().cloned()).unwrap_or_else(|| vec![v.clone()]);
    let first = entries.first().cloned().unwrap_or(v);
    // A composite jar (UniMixins) lists every module it loads as its own entry,
    // and FML registers each one: reading only the first hid that the jar already
    // is GTNHMixins and SpongeMixins, and the launcher put the standalone copy
    // next to it, which FML 1.7.10 refuses to start with.
    for extra in entries.iter().skip(1) {
        if let Some(id) = extra["modid"].as_str() {
            push_id(&mut meta.provides, id);
        }
    }
    meta.loader = "forge".into();
    meta.title = clean_text(first["name"].as_str().unwrap_or(""), 90);
    meta.description = clean_text(first["description"].as_str().unwrap_or(""), DESC_LIMIT);
    meta.version = clean_text(first["version"].as_str().unwrap_or(""), 40);
    meta.authors = clean_text(&names_of(&first["authorList"]), 120);
    meta.mc = clean_text(first["mcversion"].as_str().unwrap_or(""), 60);
    meta.mod_id = first["modid"].as_str().unwrap_or("").to_string();
    let mods = legacy_mod::forge_mods(jar);
    // mcmod.info may carry the id of the example mod, or forget a module: the loader goes by the classes.
    for m in &mods {
        if meta.mod_id.is_empty() {
            meta.mod_id = m.id.clone();
        } else if m.id != meta.mod_id {
            push_id(&mut meta.provides, &m.id);
        }
    }
    meta.requires = legacy_mod::hard_requirements(&mods, &first);
    let mut icons: Vec<String> = vec![];
    if let Some(logo) = first["logoFile"].as_str() {
        icons.push(logo.to_string());
    }
    meta.icon = read_icon(jar, &icons);
    true
}

fn from_pack(jar: &mut Jar, meta: &mut LocalMeta) -> bool {
    let Some(text) = entry_text(jar, "pack.mcmeta") else { return false };
    let Some(v) = lenient_json(&text) else { return false };
    meta.description = clean_text(&pack_description(&v["pack"]["description"]), DESC_LIMIT);
    meta.icon = read_icon(jar, &["pack.png".to_string()]);
    true
}

/// Shader packs are plain zips without a manifest, so fall back to a cover
/// image and a readable name derived from the file name.
fn from_shader(jar: &mut Jar, meta: &mut LocalMeta) -> bool {
    let candidates: Vec<String> = jar
        .file_names()
        .filter(|n| {
            let low = n.to_lowercase();
            low.ends_with("pack.png") || low.ends_with("shader.png") || low.ends_with("thumbnail.png")
        })
        .map(str::to_string)
        .take(4)
        .collect();
    if candidates.is_empty() {
        return false;
    }
    meta.icon = read_icon(jar, &candidates);
    !meta.icon.is_empty()
}

/// Build classifiers that follow the version in a file name: without dropping
/// them `kotlinforforge-4.11.0-all.jar` never reads as "kotlinforforge".
const FILE_CLASSIFIERS: [&str; 4] = ["-all", "-universal", "-slim", "-shadow"];

fn title_from_file(name: &str) -> String {
    let mut base = name
        .trim_end_matches(".disabled")
        .trim_end_matches(".jar")
        .trim_end_matches(".zip")
        .trim_end_matches(".litemod");
    for c in FILE_CLASSIFIERS {
        base = base.strip_suffix(c).unwrap_or(base);
    }
    let cut = base
        .split(['+'])
        .next()
        .unwrap_or(base)
        .rsplit_once('-')
        .filter(|(head, tail)| !head.is_empty() && tail.chars().next().is_some_and(|c| c.is_ascii_digit()))
        .map(|(head, _)| head.to_string())
        .unwrap_or_else(|| base.to_string());
    clean_text(&cut.replace(['_', '.'], " "), 90)
}

pub fn read_file_meta(path: &Path, kind: &str, file_name: &str) -> LocalMeta {
    let mut meta = LocalMeta {
        kind: kind.to_string(),
        file_name: file_name.to_string(),
        meta_rev: META_REV,
        ..Default::default()
    };
    if let Ok(md) = std::fs::metadata(path) {
        meta.size = md.len();
        meta.mtime = md
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
    }
    if let Ok(f) = std::fs::File::open(path) {
        if let Ok(mut jar) = zip::ZipArchive::new(f) {
            let modern = from_fabric(&mut jar, &mut meta, false)
                || from_fabric(&mut jar, &mut meta, true)
                || from_forge(&mut jar, &mut meta);
            let known = modern || from_mcmod_info(&mut jar, &mut meta) || from_pack(&mut jar, &mut meta);
            if !known {
                from_shader(&mut jar, &mut meta);
            }
            // Kotlin for Forge ships no manifest of its own: its mod id lives
            // only in the jars bundled under META-INF/jarjar.
            let mut bundled = Bundled::default();
            if modern || !known {
                bundled_mods(&mut jar, NESTED_DEPTH, &mut bundled);
            }
            for id in &bundled.ids {
                push_id(&mut meta.provides, id);
            }
            meta.loaders = declared_loaders(&mut jar);
            meta.relations = loader_relations(&mut jar);
            bundled.add_needs(&mut meta);
        }
    }
    if meta.title.is_empty() {
        meta.title = title_from_file(file_name);
    }
    meta
}

fn local_meta_path(profile: &str) -> PathBuf { profile_dir(profile).join("millida-local-meta.json") }

pub fn load_local_meta(profile: &str) -> Vec<LocalMeta> {
    std::fs::read(local_meta_path(profile))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_local_meta(profile: &str, all: &[LocalMeta]) {
    if let Some(p) = local_meta_path(profile).parent() {
        std::fs::create_dir_all(p).ok();
    }
    write_json_quiet(&local_meta_path(profile), all);
}

fn content_files(profile: &str, kind: &str) -> Vec<(String, PathBuf)> {
    let dir = profile_dir(profile).join(content_dir(kind));
    let mut out = vec![];
    let Ok(rd) = std::fs::read_dir(&dir) else { return out };
    for e in rd.flatten() {
        let path = e.path();
        if !path.is_file() {
            continue;
        }
        let raw = e.file_name().to_string_lossy().to_string();
        let name = raw.strip_suffix(".disabled").unwrap_or(&raw).to_string();
        if !(name.ends_with(".jar") || name.ends_with(".zip") || name.ends_with(".litemod")) {
            continue;
        }
        out.push((name, path));
    }
    out
}

/// Size and modification time (whole seconds) of a file: what the cache of its metadata and hash is keyed by.
pub(crate) fn file_stamp(path: &Path) -> (u64, u64) {
    let md = std::fs::metadata(path).ok();
    let size = md.as_ref().map(|m| m.len()).unwrap_or(0);
    let mtime = md
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    (size, mtime)
}

/// What a pass over a folder found. `changed`: the stored file differs from `all` and must be written.
struct MetaScan {
    fresh: Vec<LocalMeta>,
    all: Vec<LocalMeta>,
    changed: bool,
}

/// An entry survives while its file keeps size and mtime; only new and changed files are opened.
/// `force` opens every file again.
fn rescan(cached: Vec<LocalMeta>, files: &[(String, PathBuf)], kind: &str, force: bool) -> MetaScan {
    let mut fresh: Vec<LocalMeta> = vec![];
    let mut changed = false;
    for (name, path) in files {
        let (size, mtime) = file_stamp(path);
        let hit = cached.iter().find(|c| {
            c.kind == kind && &c.file_name == name && c.size == size && c.mtime == mtime && c.meta_rev == META_REV
        });
        match hit {
            Some(c) if !force => fresh.push(c.clone()),
            _ => {
                changed = true;
                fresh.push(read_file_meta(path, kind, name));
            }
        }
    }
    // A file that left the folder, or a duplicate entry, is also a change.
    if cached.iter().filter(|c| c.kind == kind).count() != fresh.len() {
        changed = true;
    }
    let mut all: Vec<LocalMeta> = cached.into_iter().filter(|c| c.kind != kind).collect();
    all.extend(fresh.iter().cloned());
    MetaScan { fresh, all, changed }
}

/// Results are cached per file until its size or mtime changes. The stored file is rewritten only
/// when something in it changed: a scan of an unchanged folder writes nothing.
pub fn scan_local_meta(profile: &str, kind: &str, force: bool) -> Vec<LocalMeta> {
    let scan = rescan(load_local_meta(profile), &content_files(profile, kind), kind, force);
    if scan.changed {
        save_local_meta(profile, &scan.all);
    }
    scan.fresh
}

/// A hash computed for a file in the state `(size, mtime)`.
pub(crate) struct HashedFile {
    pub file_name: String,
    pub size: u64,
    pub mtime: u64,
    pub sha1: String,
}

/// Puts hashes into the entries they belong to. An entry whose file changed since the hash was
/// taken (other size or mtime) is left alone. True when anything was set.
fn apply_hashes(all: &mut [LocalMeta], kind: &str, hashed: &[HashedFile]) -> bool {
    let mut touched = false;
    for m in all.iter_mut().filter(|m| m.kind == kind) {
        let Some(h) = hashed.iter().find(|h| h.file_name == m.file_name && h.size == m.size && h.mtime == m.mtime) else { continue };
        if m.sha1 != h.sha1 {
            m.sha1 = h.sha1.clone();
            touched = true;
        }
    }
    touched
}

/// Stores the hashes next to the metadata, so the next scan reads only files that changed.
pub(crate) fn remember_hashes(profile: &str, kind: &str, hashed: &[HashedFile]) {
    if hashed.is_empty() {
        return;
    }
    let mut all = load_local_meta(profile);
    if apply_hashes(&mut all, kind, hashed) {
        save_local_meta(profile, &all);
    }
}

pub fn local_meta_map(profile: &str, kind: &str) -> HashMap<String, LocalMeta> {
    load_local_meta(profile)
        .into_iter()
        .filter(|m| m.kind == kind)
        .map(|m| (m.file_name.clone(), m))
        .collect()
}

/// Ids Sinytra Connector answers for. It is a Forge/NeoForge mod whose whole
/// job is running Fabric mods, so a build that has it is a legitimate mix and
/// not a pile of foreign files.
const CONNECTOR_IDS: &[&str] = &["connectormod", "connector"];

fn name_is_connector(file_name: &str) -> bool {
    let low = file_name.to_lowercase();
    low.starts_with("connector-") || low.starts_with("connector_") || low.contains("sinytra")
}

fn meta_is_connector(m: &LocalMeta) -> bool {
    let id = m.mod_id.to_lowercase();
    CONNECTOR_IDS.contains(&id.as_str())
        || m.provides.iter().any(|p| CONNECTOR_IDS.contains(&p.to_lowercase().as_str()))
}

/// Whether this build runs Fabric mods through Connector. Only enabled files
/// count: a `.disabled` bridge loads nothing, and judging by its presence would
/// green-light Fabric jars the game is about to reject.
pub fn fabric_bridge_installed(profile: &str) -> bool {
    let metas = local_meta_map(profile, "mod");
    let dir = profile_dir(profile).join(content_dir("mod"));
    let Ok(rd) = std::fs::read_dir(&dir) else { return false };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.ends_with(".jar") {
            continue;
        }
        if name_is_connector(&name) {
            return true;
        }
        if metas.get(&name).is_some_and(meta_is_connector) {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What each line is in a published jar, and what Forge and NeoForge do about it on the player's
    /// computer. The mod asked for is in the build.
    #[test]
    fn version_ranges_the_loader_checks_are_kept() {
        let cases: [(&str, &str, &str); 9] = [
            ("mandatory=true\nversionRange=\"[1.5.2,)\"", ">=1.5.2", "required"),
            ("type=\"optional\"\nversionRange=\"[0.8.14-beta.3+mc1.21.1,)\"", ">=0.8.14-beta.3+mc1.21.1", "Veil and Sodium: optional, refused when too old"),
            ("mandatory=false\nversionRange=\"(,2.13.2]\"", "<=2.13.2", "Medieval Origins and Icarus: optional the Forge way"),
            ("type=\"discouraged\"\nversionRange=\"[2,)\"", "", "only a warning"),
            ("type=\"incompatible\"\nversionRange=\"[2,)\"", "", "a break, not a requirement"),
            ("mandatory=true\nversionRange=\"3.1\"", "", "a bare version is a recommendation"),
            ("mandatory=true\nversionRange=\"[2,)\"\nside=\"SERVER\"", "", "not checked in the game of a player"),
            ("mandatory=false\nversionRange=\"[0.0.0-NOT-COMPATIBLE]\"", "", "Chloride and Toast Control: no version will do"),
            ("mandatory=true", "", "any version"),
        ];
        for (lines, want, why) in cases {
            let toml = format!("[[mods]]\nmodId=\"asker\"\n[[dependencies.asker]]\nmodId=\"dep\"\n{lines}\n[[dependencies.asker]]\nmodId=\"minecraft\"\nmandatory=true\nversionRange=\"[1.21.1]\"\n");
            let got: Vec<String> = forge_require_ranges(&toml).into_iter().map(|r| format!("{} {}", r.id, r.range)).collect();
            let want: Vec<String> = if want.is_empty() { vec![] } else { vec![format!("dep {want}")] };
            assert_eq!(got, want, "{why}");
        }
    }

    #[test]
    fn a_version_that_cannot_exist_means_the_mods_do_not_get_along() {
        let toml = "[[mods]]\nmodId=\"chloride\"\n[[dependencies.chloride]]\nmodId=\"toastcontrol\"\nmandatory=false\nversionRange=\"[0.0.0-NOT-COMPATIBLE]\"\nside=\"CLIENT\"\n[[dependencies.chloride]]\nmodId=\"proxy\"\nmandatory=true\nside=\"SERVER\"\n";
        let (_, requires, breaks) = forge_relations(toml);
        assert!(requires.is_empty(), "a mod only a server needs is not missing here");
        assert_eq!(breaks.iter().map(|b| (b.id.as_str(), b.range.as_str())).collect::<Vec<_>>(), [("toastcontrol", "*")]);
    }

    use std::io::Write;
    use zip::write::SimpleFileOptions;

    /// The game a manifest accepts, as each loader's file spells it.
    #[test]
    fn game_range_is_read_from_each_manifest() {
        let fabric = |text: &str| fabric_game_range(&lenient_json(text).unwrap(), false);
        assert_eq!(fabric(r#"{"depends":{"minecraft":">=1.20 <1.21"}}"#), ">=1.20 <1.21");
        assert_eq!(fabric(r#"{"depends":{"minecraft":["1.21","1.21.1"]}}"#), "1.21 || 1.21.1", "a list is alternatives");
        assert_eq!(fabric(r#"{"depends":{"fabric-api":"*"}}"#), "", "no requirement on the game");
        let quilt = lenient_json(r#"{"quilt_loader":{"depends":[{"id":"minecraft","versions":">=1.20"},"fabric-api"]}}"#).unwrap();
        assert_eq!(fabric_game_range(&quilt, true), ">=1.20");
        let toml = "[[dependencies.sodium]]\nmodId=\"minecraft\"\ntype=\"required\"\nversionRange=\"[1.21,1.22)\"\n";
        assert_eq!(forge_game_range(toml), "[1.21,1.22)");
        let bare = "[[dependencies.sodium]]\nmodId=\"minecraft\"\nversionRange=\"1.20.1\"\n";
        assert_eq!(forge_game_range(bare), "", "a bare version is only «recommended» to Forge");
    }

    /// Spore 2.2.1c for Forge 1.20.1 as it is published: its author never renamed the template's block,
    /// and Forge reads only the blocks named after the mods of the file.
    #[test]
    fn a_block_left_from_the_template_asks_for_nothing() {
        let block = |of: &str, id: &str, range: &str| format!("[[dependencies.{of}]]\nmodId=\"{id}\"\nmandatory=true\nversionRange=\"{range}\"\nside=\"BOTH\"\n");
        let spore = "[[mods]]\nmodId=\"spore\"\n".to_string()
            + &block("examplemod", "minecraft", "[1.20,1.20.1)")
            + &block("examplemod", "forge", "[99,)")
            + &block("examplemod", "geckolib", "[9,)");
        assert_eq!(forge_game_range(&spore), "");
        assert_eq!(forge_loader_range(&spore, "forge"), "");
        assert!(forge_require_ranges(&spore).is_empty());
        let (own, requires, _) = forge_relations(&spore);
        assert_eq!((own.as_str(), requires.len()), ("spore", 0));
        let two = "[[mods]]\nmodId=\"a\"\n[[mods]]\nmodId=\"b\"\n".to_string() + &block("b", "minecraft", "[1.20.1]") + &block("\"a\"", "geckolib", "[4,)");
        assert_eq!(forge_game_range(&two), "[1.20.1]", "the second mod of the file is its own too");
        assert_eq!(forge_relations(&two).1, ["geckolib"], "a quoted id is the same id");
    }

    /// The bridge is recognised by file name too, because a jar the metadata
    /// reader could not open is exactly the one that would silently turn the
    /// mix back into "foreign files". Neighbouring mods must not be mistaken
    /// for it: a false bridge green-lights Fabric jars nothing can load.
    #[test]
    fn connector_is_recognised_by_name_without_catching_neighbours() {
        assert!(name_is_connector("Connector-1.0.0-beta.46+1.20.1-full.jar"));
        assert!(name_is_connector("connector_reborn-2.0.jar"));
        assert!(name_is_connector("sinytra-connector.jar"));
        assert!(!name_is_connector("connectivity-1.20.1.jar"), "Connectivity is a different mod");
        assert!(!name_is_connector("forgified-fabric-api-0.92.jar"), "the API port is not the bridge");
    }


    fn make_jar(path: &Path, entries: &[(&str, &[u8])]) {
        let f = std::fs::File::create(path).unwrap();
        let mut w = zip::ZipWriter::new(f);
        for (name, body) in entries {
            w.start_file(*name, SimpleFileOptions::default()).unwrap();
            w.write_all(body).unwrap();
        }
        w.finish().unwrap();
    }

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join("millida-meta-test");
        std::fs::create_dir_all(&p).unwrap();
        p.join(name)
    }

    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];

    #[test]
    fn fabric_mod_gives_title_description_and_icon() {
        let jar = tmp("fabric.jar");
        make_jar(
            &jar,
            &[
                (
                    "fabric.mod.json",
                    br#"{"id":"sodium","version":"0.6.0","name":"Sodium","description":"Fast\nrenderer","authors":["JellySquid"],"icon":"assets/sodium/icon.png","depends":{"minecraft":["1.21","1.21.1"]}}"#,
                ),
                ("assets/sodium/icon.png", PNG),
            ],
        );
        let m = read_file_meta(&jar, "mod", "sodium.jar");
        assert_eq!(m.title, "Sodium");
        assert_eq!(m.description, "Fast renderer");
        assert_eq!(m.version, "0.6.0");
        assert_eq!(m.authors, "JellySquid");
        assert_eq!(m.mc, "1.21, 1.21.1");
        assert_eq!(m.loader, "fabric");
        assert!(m.icon.starts_with("data:image/png;base64,"));
    }

    #[test]
    fn forge_toml_multiline_description_is_read() {
        let jar = tmp("forge.jar");
        make_jar(
            &jar,
            &[(
                "META-INF/mods.toml",
                br#"modLoader="javafml"
[[mods]]
modId="jei"
displayName="Just Enough Items"
version="${file.jarVersion}"
authors="mezz"
logoFile="logo.png"
description='''
Item and recipe
viewing mod.
'''
"#,
            ), ("logo.png", PNG)],
        );
        let m = read_file_meta(&jar, "mod", "jei.jar");
        assert_eq!(m.title, "Just Enough Items");
        assert_eq!(m.description, "Item and recipe viewing mod.");
        assert_eq!(m.authors, "mezz");
        assert_eq!(m.version, "");
        assert_eq!(m.loader, "forge");
        assert!(m.icon.starts_with("data:image/png;base64,"));
    }

    /// Support ticket 28.08.2026: the parse chain stops at the first manifest,
    /// so a file answering for three loaders was labelled `fabric` and dropped
    /// on a NeoForge build its author supports.
    #[test]
    fn multi_loader_jar_answers_for_every_loader_it_declares() {
        let jar = tmp("collective.jar");
        make_jar(
            &jar,
            &[
                ("fabric.mod.json", br#"{"id":"collective","version":"7.8","name":"Collective"}"#),
                ("META-INF/mods.toml", b"modLoader=\"javafml\"\n[[mods]]\nmodId=\"collective\"\n"),
                ("META-INF/neoforge.mods.toml", b"modLoader=\"javafml\"\n[[mods]]\nmodId=\"collective\"\n"),
            ],
        );
        let m = read_file_meta(&jar, "mod", "collective.jar");
        assert_eq!(m.loader, "fabric", "the first manifest still names the file");
        assert!(
            m.loaders.iter().any(|l| l == "neoforge") && m.loaders.iter().any(|l| l == "fabric"),
            "every declared loader must survive the parse, got {:?}",
            m.loaders
        );
    }

    #[test]
    fn shared_mods_toml_is_neoforge_only_by_a_required_neoforge_dependency() {
        let forge_with_url = "modLoader=\"javafml\"\nissueTrackerURL=\"https://github.com/x/y/issues?q=neoforge\"\n[[mods]]\nmodId=\"sophisticatedbackpacks\"\n[[dependencies.sophisticatedbackpacks]]\nmodId=\"forge\"\nmandatory=true\nversionRange=\"[47,)\"\n";
        let forge_optional_neo = "[[mods]]\nmodId=\"x\"\n[[dependencies.x]]\nmodId=\"forge\"\nmandatory=true\n[[dependencies.x]]\nmodId=\"neoforge\"\nmandatory=false\n";
        let neo_required = "[[mods]]\nmodId=\"x\"\n[[dependencies.x]]\nmodId=\"neoforge\"\ntype=\"required\"\nversionRange=\"[20.4,)\"\n";
        let neo_mandatory = "[[mods]]\nmodId=\"x\"\n[[dependencies.x]]\nmodId=\"neoforge\"\nmandatory=true\n";
        let neo_no_deps = "modLoader=\"javafml\"\n[[mods]]\nmodId=\"x\"\ndescription=\"Built for NeoForge\"\n";
        let cases: [(&str, &str, &str, &str); 5] = [
            ("url.jar", forge_with_url, "forge", "a NeoForge link in a Forge manifest is not a NeoForge dependency"),
            ("optional.jar", forge_optional_neo, "forge", "an optional neoforge entry does not make the mod NeoForge-only"),
            ("required.jar", neo_required, "neoforge", "NeoForge 20.2-20.4 manifests require neoforge with type"),
            ("mandatory.jar", neo_mandatory, "neoforge", "older NeoForge manifests require neoforge with mandatory"),
            ("nodeps.jar", neo_no_deps, "neoforge", "a manifest without dependency blocks keeps the text guess"),
        ];
        for (name, toml, want, why) in cases {
            let jar = tmp(&format!("shared-toml-{name}"));
            make_jar(&jar, &[("META-INF/mods.toml", toml.as_bytes())]);
            let m = read_file_meta(&jar, "mod", name);
            assert_eq!(m.loader, want, "{why}");
            assert_eq!(m.loaders, vec![want.to_string()], "{why}: the audit compares the build loader with this list");
            assert!(m.relations.iter().all(|r| r.loader == want), "{why}: relations must be keyed by the same loader");
        }
    }

    /// Explorify 1.6.5 as published: one jar, three manifests, and only the
    /// Fabric one asks for Fabric API. Each loader's relations must stay apart,
    /// or a NeoForge build is told to install Fabric API.
    #[test]
    fn each_manifest_keeps_its_own_relations() {
        let jar = tmp("explorify.jar");
        let toml = b"modLoader=\"lowcodefml\"\n[[mods]]\n  modId=\"explorify\"\n  [[dependencies.explorify]]\n    modId=\"minecraft\"\n    mandatory=true\n";
        make_jar(
            &jar,
            &[
                ("META-INF/mods.toml", toml.as_ref()),
                ("META-INF/neoforge.mods.toml", toml.as_ref()),
                ("fabric.mod.json", br#"{"id":"explorify","name":"Explorify","depends":{"fabric-api":"*","minecraft":">=1.20"}}"#),
            ],
        );
        let m = read_file_meta(&jar, "mod", "explorify.jar");
        let of = |loader: &str| m.relations.iter().find(|r| r.loader == loader).map(|r| r.requires.clone());
        let cases: [(&str, Option<Vec<String>>, &str); 4] = [
            ("fabric", Some(vec!["fabric-api".into()]), "the Fabric half really needs Fabric API"),
            ("neoforge", Some(vec![]), "neoforge.mods.toml asks only for minecraft, which the loader answers"),
            ("forge", Some(vec![]), "lowcodefml mods.toml without a NeoForge mention is the Forge manifest"),
            ("quilt", None, "no quilt.mod.json, no Quilt relations"),
        ];
        for (loader, want, why) in cases {
            assert_eq!(of(loader), want, "{}: {}", loader, why);
        }
    }

    /// manifest -> the range it puts on its own loader. The loader is never a
    /// mod to install, so this is the only trace of what version it must be.
    #[test]
    fn each_manifest_keeps_the_loader_version_it_demands() {
        let quark = b"modLoader=\"javafml\"
[[mods]]
modId=\"quark\"
[[dependencies.quark]]
modId=\"neoforge\"
type=\"required\"
versionRange=\"[21.1.252,)\"
[[dependencies.quark]]
modId=\"minecraft\"
versionRange=\"[1.21.1]\"
";
        let forge = b"modLoader=\"javafml\"
[[mods]]
modId=\"jei\"
[[dependencies.jei]]
modId=\"forge\"
mandatory=true
versionRange=\"[47.2,)\"
";
        let clash = b"[[mods]]
modId=\"x\"
[[dependencies.x]]
modId=\"neoforge\"
type=\"incompatible\"
versionRange=\"[21.0,)\"
";
        let fabric = br#"{"id":"sodium","depends":{"fabricloader":">=0.16.0","minecraft":"1.21.1"}}"#;
        type Case<'a> = (&'a str, &'a str, &'a [u8], &'a str, &'a str, &'a str);
        let cases: [Case; 5] = [
            ("quark.jar", "META-INF/neoforge.mods.toml", quark, "neoforge", "[21.1.252,)", "Quark 487: the range that stopped All of Aeronautics on 21.1.248"),
            ("jei.jar", "META-INF/mods.toml", forge, "forge", "[47.2,)", "Forge spells the requirement with `mandatory`"),
            ("x.jar", "META-INF/neoforge.mods.toml", clash, "neoforge", "", "an incompatibility is not a requirement"),
            ("sodium.jar", "fabric.mod.json", fabric, "fabric", ">=0.16.0", "Fabric puts the loader in `depends`"),
            ("plain.jar", "fabric.mod.json", br#"{"id":"plain","depends":{"minecraft":"*"}}"#, "fabric", "", "no requirement on the loader"),
        ];
        for (name, entry, body, loader, want, why) in cases {
            let jar = tmp(name);
            make_jar(&jar, &[(entry, body)]);
            let m = read_file_meta(&jar, "mod", name);
            let got = m.relations.iter().find(|r| r.loader == loader).map(|r| r.loader_range.clone()).unwrap_or_default();
            assert_eq!(got, want, "{name}: {why}");
        }
    }

    /// input -> header verdict. The MDK template leaves "#mandatory" after
    /// "[[mods]]", and Xaero's Minimap ships exactly that: the header was not
    /// recognised, the bundled XaeroLib in META-INF/jarjar registered no id and
    /// the audit reported «нужен мод «xaerolib»» for a jar that carries it.
    #[test]
    fn toml_headers_with_trailing_comments_still_open_a_section() {
        let cases: [(&str, &str, &str); 4] = [
            ("[[mods]]\nmodId=\"a\"\n", "mods", "plain header"),
            ("[[mods]] #mandatory\nmodId=\"a\"\n", "mods", "Xaero's Minimap: MDK note after the header"),
            ("  [[mods]]   # note\nmodId=\"a\"\n", "mods", "indented header with spaced comment"),
            ("# [[mods]]\nmodId=\"a\"\n", "", "a commented-out header opens nothing"),
        ];
        for (text, want, why) in cases {
            let header = toml_sections(text)
                .into_iter()
                .find(|(_, kv)| kv.get("modId").is_some_and(|v| v == "a"))
                .map(|(h, _)| h)
                .unwrap_or_default();
            assert_eq!(header, want, "{:?}: {}", text, why);
        }
    }

    #[test]
    fn xaero_minimap_bundled_xaerolib_counts_as_installed() {
        let inner = tmp("xaerolib-neoforge-1.21.1-1.7.3.jar");
        make_jar(
            &inner,
            &[("META-INF/neoforge.mods.toml", b"modLoader = \"javafml\" #mandatory\n[[mods]] #mandatory\nmodId = \"xaerolib\" #mandatory\n")],
        );
        let body = std::fs::read(&inner).unwrap();
        let outer = tmp("xaerominimap-neoforge-1.21.1-26.5.0.jar");
        make_jar(
            &outer,
            &[
                (
                    "META-INF/neoforge.mods.toml",
                    b"modLoader = \"javafml\" #mandatory\n[[mods]] #mandatory\nmodId = \"xaerominimap\" #mandatory\ndisplayName = \"Xaero's Minimap\" #mandatory\n[[dependencies.xaerominimap]] #optional\nmodId = \"neoforge\" #mandatory\ntype=\"required\" #mandatory\n[[dependencies.xaerobetterpvp]]\nmodId = \"xaerolib\"\ntype=\"required\"\n".as_ref(),
                ),
                ("META-INF/jarjar/xaerolib-neoforge-1.21.1-1.7.3.jar", body.as_slice()),
            ],
        );
        let m = read_file_meta(&outer, "mod", "xaerominimap-neoforge-1.21.1-26.5.0.jar");
        assert_eq!(m.mod_id, "xaerominimap", "the commented [[mods]] header must still name the jar");
        assert!(
            m.provides.contains(&"xaerolib".to_string()),
            "XaeroLib ships inside the jar; without it the build is told to fetch a mod that has no 1.21.1 NeoForge release, got {:?}",
            m.provides
        );
    }

    #[test]
    fn resourcepack_description_comes_from_pack_mcmeta() {
        let zip = tmp("pack.zip");
        make_jar(
            &zip,
            &[
                ("pack.mcmeta", r#"{"pack":{"pack_format":34,"description":"§aFaithful 32x"}}"#.as_bytes()),
                ("pack.png", PNG),
            ],
        );
        let m = read_file_meta(&zip, "resourcepack", "Faithful32x.zip");
        assert_eq!(m.description, "Faithful 32x");
        assert_eq!(m.title, "Faithful32x");
        assert!(m.icon.starts_with("data:image/png;base64,"));
    }

    /// The resolver only ever sees what this parser extracts: a dependency it
    /// misses is a build that starts and crashes with no warning shown.
    #[test]
    fn fabric_relations_are_read_and_environment_ids_dropped() {
        let jar = tmp("fabric-deps.jar");
        make_jar(
            &jar,
            &[(
                "fabric.mod.json",
                br#"{"id":"rei","version":"14.0","name":"REI","provides":["roughlyenoughitems"],
                     "depends":{"minecraft":"1.21","java":">=17","cloth-config":"*","architectury":"*"},
                     "breaks":{"jei":"<5.0"}}"#,
            )],
        );
        let m = read_file_meta(&jar, "mod", "rei.jar");
        assert_eq!(m.mod_id, "rei");
        assert_eq!(m.provides, vec!["roughlyenoughitems".to_string()]);
        let mut requires = m.requires.clone();
        requires.sort();
        assert_eq!(requires, vec!["architectury".to_string(), "cloth-config".to_string()],
            "minecraft and java are answered by the loader, not by a mod the user must install");
        assert_eq!(m.breaks.len(), 1);
        assert_eq!(m.breaks[0].id, "jei");
        assert_eq!(m.breaks[0].range, "<5.0", "the version range must survive, not just the id");
    }

    /// Sodium asks for "fabric-rendering-fluids-v1"; that module exists only
    /// inside the Fabric API jar and is sold nowhere, so missing it from the
    /// index turns a complete build into three unfixable "missing mod" rows.
    #[test]
    fn nested_jars_answer_for_the_modules_they_bundle() {
        let module = tmp("fabric-rendering-fluids-v1.jar");
        make_jar(
            &module,
            &[("fabric.mod.json", br#"{"id":"fabric-rendering-fluids-v1","version":"3.1.0","name":"Fabric Rendering Fluids"}"#)],
        );
        let body = std::fs::read(&module).unwrap();
        let api = tmp("fabric-api.jar");
        make_jar(
            &api,
            &[
                ("fabric.mod.json", br#"{"id":"fabric-api","version":"0.135.2","name":"Fabric API","provides":["fabric"]}"#.as_ref()),
                ("META-INF/jars/fabric-rendering-fluids-v1.jar", body.as_slice()),
            ],
        );
        let m = read_file_meta(&api, "mod", "fabric-api.jar");
        assert!(
            m.provides.contains(&"fabric-rendering-fluids-v1".to_string()),
            "a module bundled inside the jar is installed; reporting it missing sends the user hunting for a file that does not exist separately",
        );
        assert!(m.provides.contains(&"fabric".to_string()), "the outer manifest's own provides must survive");
    }

    /// The line of JEI for 1.20.1, as published: 727 crashes a week in builds where the launcher had
    /// not noticed that mezz_config is required.
    #[test]
    fn a_comment_after_a_bare_value_is_not_part_of_it() {
        let cases: [(&str, bool, &str); 7] = [
            ("mandatory=true #mandatory", true, "JEI 1.20.1: the MDK note stays on the line"),
            ("mandatory=true#mandatory", true, "no space before the comment"),
            ("mandatory = true   # note", true, "spaces around"),
            ("mandatory=true", true, "plain"),
            ("mandatory=false #mandatory", false, "not required stays so"),
            ("type=\"optional\" #\"required\" on servers", false, "a quoted value ends at its own quote"),
            ("type=\"required\" #mandatory", true, "quoted, with a note"),
        ];
        for (line, required, why) in cases {
            let text = format!("[[mods]]\nmodId=\"jei\"\n[[dependencies.jei]]\nmodId=\"mezz_config\" #mandatory\n{}\nversionRange=\"[0.6.10,1.0.0)\" #mandatory\n", line);
            let (_, requires, _) = forge_relations(&text);
            assert_eq!(requires.contains(&"mezz_config".to_string()), required, "{}: {}", line, why);
            if required {
                assert_eq!(forge_require_ranges(&text).len(), 1, "{}: the version it asks for is known with it", line);
            }
        }
    }

    #[test]
    fn a_quoted_value_keeps_its_hash_and_inner_quotes() {
        let cases = [
            ("\"C# tools\"", "C# tools"),
            ("\"C# tools\" # note", "C# tools"),
            ("'a \"b\" c'", "a \"b\" c"),
            ("\"say \\\"hi\\\" now\" #x", "say \\\"hi\\\" now"),
            ("\"say \"hi\" now\"", "say \"hi\" now"),
            ("\"\"", ""),
            ("\"open", "\"open"),
        ];
        for (raw, want) in cases {
            assert_eq!(toml_scalar(raw), want, "{}", raw);
        }
    }

    /// Create Aeronautics as published for 1.21.1: a shell whose own manifest asks for nothing, with
    /// three mods in META-INF/jarjar that need each other, Create and Sable.
    #[test]
    fn requirements_of_bundled_mods_are_asked_of_the_build() {
        let toml = |id: &str, needs: &[&str]| {
            let mut t = format!("modLoader=\"javafml\"\n[[mods]]\nmodId=\"{}\"\n", id);
            for need in needs {
                t += &format!("[[dependencies.{}]]\nmodId=\"{}\"\ntype=\"required\"\nversionRange=\"[2.0.0,3.0.0)\"\n", id, need);
            }
            t
        };
        let nested = |file: &str, id: &str, needs: &[&str]| {
            let jar = tmp(file);
            make_jar(&jar, &[(NEOFORGE_TOML, toml(id, needs).as_bytes())]);
            std::fs::read(&jar).unwrap()
        };
        let simulated = nested("simulated.jar", "simulated", &["neoforge", "create", "sable"]);
        let offroad = nested("offroad.jar", "offroad", &["neoforge", "create", "sable", "simulated"]);
        let stray = nested("stray.jar", "stray", &["not_loaded"]);
        let outer = tmp("create-aeronautics-bundled.jar");
        make_jar(
            &outer,
            &[
                (NEOFORGE_TOML, toml("aeronautics_bundled", &[]).as_bytes()),
                ("META-INF/jarjar/simulated-neoforge.jar", simulated.as_slice()),
                ("META-INF/jarjar/offroad-neoforge.jar", offroad.as_slice()),
                ("libs/stray.jar", stray.as_slice()),
            ],
        );
        let m = read_file_meta(&outer, "mod", "create-aeronautics-bundled.jar");
        let neo = m.relations.iter().find(|r| r.loader == "neoforge").expect("the jar's own manifest");
        assert_eq!(neo.requires, ["create", "sable"], "simulated is in the jar, neoforge is the loader, a stray jar is not a mod");
        assert_eq!(neo.require_ranges.iter().find(|r| r.id == "sable").map(|r| r.range.as_str()), Some(maven_range("[2.0.0,3.0.0)").as_str()));
    }

    /// Fabric Loader leaves a bundled mod out when its requirement is not met: nothing to ask for.
    #[test]
    fn a_bundled_fabric_mod_asks_nothing_of_the_build() {
        let inner = tmp("inner-fabric.jar");
        make_jar(&inner, &[("fabric.mod.json", br#"{"id":"inner","version":"1","depends":{"absent":"*"}}"#.as_ref())]);
        let body = std::fs::read(&inner).unwrap();
        let outer = tmp("outer-fabric.jar");
        make_jar(&outer, &[("fabric.mod.json", br#"{"id":"outer","version":"1","depends":{"fabric-api":"*"}}"#.as_ref()), ("META-INF/jars/inner.jar", body.as_slice())]);
        let m = read_file_meta(&outer, "mod", "outer-fabric.jar");
        assert_eq!(m.relations.len(), 1);
        assert_eq!(m.relations[0].requires, ["fabric-api"]);
        assert!(m.provides.contains(&"inner".to_string()));
    }

    /// Create 6 requires "flywheel" in its own manifest and ships it inside
    /// META-INF/jarjar. Reading only the outer toml makes a complete build look
    /// broken: "нужен мод «flywheel», в сборке его нет" with no file to add.
    #[test]
    fn jarjar_nested_forge_mods_count_as_installed() {
        let inner = tmp("flywheel-neoforge.jar");
        make_jar(
            &inner,
            &[(
                "META-INF/neoforge.mods.toml",
                b"modLoader=\"javafml\"
[[mods]]
modId=\"flywheel\"
version=\"1.0.6\"
",
            )],
        );
        let body = std::fs::read(&inner).unwrap();
        let outer = tmp("create-neoforge.jar");
        make_jar(
            &outer,
            &[
                (
                    "META-INF/neoforge.mods.toml",
                    b"modLoader=\"javafml\"
[[mods]]
modId=\"create\"
version=\"6.0.10\"
[[dependencies.create]]
modId=\"flywheel\"
type=\"required\"
".as_ref(),
                ),
                ("META-INF/jarjar/flywheel-neoforge.jar", body.as_slice()),
            ],
        );
        let m = read_file_meta(&outer, "mod", "create-neoforge.jar");
        assert_eq!(m.mod_id, "create");
        assert!(m.requires.contains(&"flywheel".to_string()), "the dependency itself is still declared");
        assert!(
            m.provides.contains(&"flywheel".to_string()),
            "the bundled jar answers the dependency; without it the audit blocks a build that runs fine",
        );
    }

    #[test]
    fn quilt_relations_come_from_the_loader_block() {
        let jar = tmp("quilt-deps.jar");
        make_jar(
            &jar,
            &[(
                "quilt.mod.json",
                br#"{"quilt_loader":{"id":"modmenu","version":"9.0","metadata":{"name":"Mod Menu"},
                     "depends":[{"id":"quilt_base","versions":"*"},{"id":"cloth-config","versions":"*"},
                                {"id":"sodium","versions":"*","optional":true}],
                     "breaks":[{"id":"oldmenu"}]}}"#,
            )],
        );
        let m = read_file_meta(&jar, "mod", "modmenu.jar");
        assert_eq!(m.mod_id, "modmenu");
        assert_eq!(m.requires, vec!["cloth-config".to_string()],
            "an optional dependency must never be reported as missing");
        assert_eq!(m.breaks.len(), 1);
        assert_eq!(m.breaks[0].id, "oldmenu");
        assert_eq!(m.breaks[0].range, "*", "a bare id with no versions field means any version");
    }

    /// Forge marks a dependency with `mandatory`, NeoForge with `type`, and both
    /// spellings live side by side in the wild.
    #[test]
    fn forge_dependency_blocks_keep_their_own_mod_ids() {
        let jar = tmp("forge-deps.jar");
        make_jar(
            &jar,
            &[(
                "META-INF/mods.toml",
                br#"modLoader="javafml"
[[mods]]
modId="jei"
displayName="Just Enough Items"
[[dependencies.jei]]
modId="forge"
mandatory=true
[[dependencies.jei]]
modId="architectury"
mandatory=true
[[dependencies.jei]]
modId="sodium"
mandatory=false
[[dependencies.jei]]
modId="rei"
type="incompatible"
"#,
            )],
        );
        let m = read_file_meta(&jar, "mod", "jei.jar");
        assert_eq!(m.mod_id, "jei", "the id must come from [[mods]], not from a dependency block");
        assert_eq!(m.requires, vec!["architectury".to_string()]);
        assert_eq!(m.breaks.len(), 1);
        assert_eq!(m.breaks[0].id, "rei");
        assert_eq!(m.breaks[0].range, "*", "an incompatibility without a versionRange covers every version");
    }

    /// mods.toml incompatible block -> kept range. 31.10: the audit dropped the
    /// range, so Inventory Particles' "update Inventory Interactions" guard and
    /// Supplementaries' "Farmer's Delight older than 1.3.0" were shown as
    /// conflicts in nearly every catalog pack.
    #[test]
    fn neoforge_incompatible_keeps_its_version_range() {
        let body = br#"[[mods]]
modId="inventory_particles"
[[dependencies.inventory_particles]]
modId="inventory_interactions"
type="incompatible"
versionRange="[,2.1.0)"
[[dependencies.inventory_particles]]
modId="cookscollection"
type="incompatible"
versionRange="*"
[[dependencies.inventory_particles]]
modId="oldmod"
type="incompatible"
"#;
        let jar = tmp("inventory-particles.jar");
        make_jar(&jar, &[("META-INF/neoforge.mods.toml", body)]);
        let m = read_file_meta(&jar, "mod", "inventory-particles.jar");
        let got: Vec<(&str, &str)> = m.breaks.iter().map(|b| (b.id.as_str(), b.range.as_str())).collect();
        assert_eq!(
            got,
            vec![("inventory_interactions", "[,2.1.0)"), ("cookscollection", "*"), ("oldmod", "*")],
            "an incompatible range must survive parsing, or a minimum-version guard reads as a ban on the mod"
        );
        let neo = m.relations.iter().find(|r| r.loader == "neoforge").map(|r| r.breaks.len());
        assert!(neo.is_none_or(|n| n == 3), "per-loader relations must carry the same ranged rules");
    }

    #[test]
    fn mcmod_info_dependencies_lose_their_version_ranges() {
        let jar = tmp("legacy-deps.jar");
        make_jar(
            &jar,
            &[(
                "mcmod.info",
                br#"[{"modid":"oldmod","name":"Old Mod","requiredMods":["forge@[14.0,)","cofhcore@[1.0,)"]}]"#,
            )],
        );
        let m = read_file_meta(&jar, "mod", "old.jar");
        assert_eq!(m.mod_id, "oldmod");
        assert_eq!(m.requires, vec!["cofhcore".to_string()]);
    }

    /// The jars behind «Моду X нужен MinecraftForge», «… forge,cofhcore»: an entry is a list of its own,
    /// and the loader is not a mod to look for.
    #[test]
    fn one_mcmod_string_can_name_several_mods() {
        let cases: [(&str, &[&str], &str); 4] = [
            ("forge,cofhcore,thermalfoundation", &["cofhcore", "thermalfoundation"], "a comma parts mods"),
            ("MinecraftForge", &[], "a spelling of the loader itself"),
            ("required-after:a@[1.0,2.0);after:b", &["a"], "a comma inside a range parts nothing"),
            ("a@[1.0,), c", &["a", "c"], "nor does the open end of a range"),
        ];
        for (spec, want, why) in cases {
            assert_eq!(mcmod_ids(&serde_json::json!([spec])), want, "{why}");
        }
    }

    /// A 1.12.2 jar is judged by its classes: what mcmod.info lists is not asked for, what the
    /// annotation requires is, and a module the file forgot is known to be there.
    #[test]
    fn an_old_forge_jar_is_judged_by_its_classes() {
        let class = |id: &str, deps: &str| legacy_mod::class_with_mod("Lnet/minecraftforge/fml/common/Mod;", id, deps, None);
        let (main, module) = (class("litematica", "required-after:malilib@[0.51,)"), class("litematica-api", "required-after:litematica"));
        let jar = tmp("litematica-1.12.2.jar");
        make_jar(
            &jar,
            &[
                ("mcmod.info", br#"[{"modid":"litematica","name":"Litematica","dependencies":["metallurgy","galaticraft api"]}]"#),
                ("fi/dy/masa/litematica/Litematica.class", &main),
                ("fi/dy/masa/litematica/Api.class", &module),
                ("fi/dy/masa/litematica/Broken.class", b"Lnet/minecraftforge/fml/common/Mod;"),
            ],
        );
        let m = read_file_meta(&jar, "mod", "litematica-1.12.2.jar");
        assert_eq!(m.requires, vec!["malilib".to_string()]);
        assert_eq!(m.provides, vec!["litematica-api".to_string()]);
    }

    /// Fabric API built for Forge: the modules are fabric_api_base there, and `provides` keeps the
    /// name the Fabric mods run by Connector ask for.
    #[test]
    fn a_forge_manifest_answers_for_what_it_provides() {
        let inner = tmp("fabric-api-base-forge.jar");
        make_jar(&inner, &[("META-INF/mods.toml", b"[[mods]]\nmodId = \"fabric_api_base\"\nprovides = [\"fabric-api-base\"]\n")]);
        let bytes = std::fs::read(&inner).unwrap();
        let jar = tmp("fabric-api-forge.jar");
        make_jar(
            &jar,
            &[
                ("META-INF/mods.toml", b"[[mods]]\nmodId = \"fabric_api\"\nprovides = [\"fabric\", \"fabric-api\"]\n"),
                ("META-INF/jarjar/fabric-api-base.jar", &bytes),
            ],
        );
        let m = read_file_meta(&jar, "mod", "fabric-api-forge.jar");
        assert_eq!(m.mod_id, "fabric_api");
        for id in ["fabric", "fabric-api", "fabric_api_base", "fabric-api-base"] {
            assert!(m.provides.iter().any(|p| p == id), "«{id}» is there, got {:?}", m.provides);
        }
    }

    /// Fabric Loader: «Could not find adapter 'kotlin'». The manifest is the one of Zoomify 2.17.2.
    #[test]
    fn a_kotlin_entrypoint_needs_the_kotlin_library() {
        let of = |v: Value| fabric_rules(&v, false).0;
        let zoomify = serde_json::json!({
            "depends": { "minecraft": ">=26.3 <26.4", "yet_another_config_lib_v3": "*", "fabricloader": ">=0.19" },
            "entrypoints": { "client": [{ "value": "dev.isxander.zoomify.fabric.ZoomifyBootstrap", "adapter": "kotlin" }] }
        });
        assert_eq!(of(zoomify), ["yet_another_config_lib_v3", "fabric-language-kotlin"]);
        let listed = serde_json::json!({ "depends": { "fabric-language-kotlin": "*" }, "entrypoints": { "main": [{ "value": "x", "adapter": "kotlin" }] } });
        assert_eq!(of(listed), ["fabric-language-kotlin"], "named once");
        assert!(of(serde_json::json!({ "entrypoints": { "main": ["a.B", { "value": "a.C" }] } })).is_empty());
    }

    /// mcmod.info dependency spec -> required id, if any.
    #[test]
    fn mcmod_dependency_specs_keep_only_hard_requirements() {
        let cases: [(&str, Option<&str>, &str); 8] = [
            ("required-after:Thaumcraft", Some("Thaumcraft"), "28.10: TC4 Tweak was fine, but the prefix itself was reported as a missing mod"),
            ("required-after:Forge@[10.13.4,)", Some("Forge"), "the version range after the id is not part of it"),
            ("required-before:CoFHCore", Some("CoFHCore"), "the other hard ordering"),
            ("after:NotEnoughItems", None, "a soft ordering is not a requirement"),
            ("before:Waila", None, "neither is the other soft ordering"),
            ("required-after:*", None, "a wildcard names no mod"),
            ("jei@[1.0,)", Some("jei"), "the plain mcmod.info spelling still works"),
            ("  ", None, "blank entries are skipped"),
        ];
        for (spec, want, why) in cases {
            assert_eq!(mcmod_dep_id(spec), want, "{spec}: {why}");
        }
    }

    #[test]
    fn a_comma_separates_mods_but_not_the_bounds_of_a_range() {
        let ids = |spec: &str| mcmod_ids(&serde_json::json!([spec]));
        assert_eq!(ids("forge,CodeChickenLib,CoFHCore,ThermalFoundation"), ["CodeChickenLib", "CoFHCore", "ThermalFoundation"]);
        assert_eq!(ids("Forge@[10.13.4,11),CoFHCore@[1.7.10R3.1.0,1.7.10R3.2.0);after:Waila"), ["CoFHCore"]);
        assert_eq!(ids("jei@[1.0,)"), ["jei"]);
    }

    #[test]
    fn legacy_forge_ids_are_not_missing_mods() {
        let jar = tmp("inventorypets-1.7.10.jar");
        make_jar(
            &jar,
            &[(
                "mcmod.info",
                br#"[{"modid":"inventorypets","name":"Inventory Pets","dependencies":["mod_MinecraftForge","required-after:Forge;required-after:FML;after:Baubles"]}]"#,
            )],
        );
        let m = read_file_meta(&jar, "mod", "inventorypets-1.7.10.jar");
        assert!(m.requires.is_empty(), "28.10: Forge's own ids were offered as mods to install, got {:?}", m.requires);
    }

    /// Jar manifest of a loader hook -> loaders it runs on.
    #[test]
    fn loader_hooks_without_a_mod_manifest_count_for_forge() {
        let fabric: &[u8] = br#"{"id":"i18nupdatemod","name":"I18nUpdateMod"}"#;
        let tweaker: &[u8] = b"Manifest-Version: 1.0\r\nTweakClass: i18nupdatemod.launchwrapper.LaunchWrapperTweaker\r\n";
        let coremod: &[u8] = b"Manifest-Version: 1.0\nFMLCorePlugin: x.Core\n";
        let mixin: &[u8] = b"Manifest-Version: 1.0\nTweakClass: org.spongepowered.asm.launch.MixinTweaker\n";
        let service: &[u8] = b"i18nupdatemod.modlauncher.Service\n";
        type Case<'a> = (&'a str, Vec<(&'a str, &'a [u8])>, &'a [&'a str], &'a str);
        let library: &[u8] = b"Manifest-Version: 1.0\r\nFMLModType: GAMELIBRARY\r\n";
        let forge: &[u8] = b"modLoader=\"javafml\"\n[[mods]]\nmodId=\"x\"\n";
        let cases: [Case; 6] = [
            ("lib-mezz.jar", vec![("mcmod.info", br#"[{"modid":"mezz_config"}]"#), ("META-INF/MANIFEST.MF", library)], &["forge", "neoforge"], "Mezz Config 0.7.6: a wrapper both loaders open"),
            ("lib-forge.jar", vec![("META-INF/mods.toml", forge), ("META-INF/MANIFEST.MF", library)], &["forge"], "a Forge mod with its own manifest stays Forge"),
            (
                "hook-i18n.jar",
                vec![("fabric.mod.json", fabric), ("META-INF/MANIFEST.MF", tweaker), (MODLAUNCHER_SERVICE, service)],
                &["fabric", "forge", "neoforge"],
                "28.10: I18nUpdateMod was called a Fabric mod on Forge 1.7.10 and Connector was offered for a version it has no build for",
            ),
            ("hook-core.jar", vec![("META-INF/MANIFEST.MF", coremod)], &["forge"], "a coremod is loaded by FML"),
            ("hook-mixin.jar", vec![("fabric.mod.json", fabric), ("META-INF/MANIFEST.MF", mixin)], &["fabric"], "Mixin's tweaker is no sign of Forge"),
            ("hook-plain.jar", vec![("fabric.mod.json", fabric)], &["fabric"], "a plain Fabric mod stays Fabric"),
        ];
        for (name, entries, want, why) in cases {
            let jar = tmp(name);
            make_jar(&jar, &entries);
            let m = read_file_meta(&jar, "mod", name);
            assert_eq!(m.loaders, want.iter().map(|s| s.to_string()).collect::<Vec<_>>(), "{name}: {why}");
        }
    }

    /// mcmod.info -> (own id, what else the jar registers). FML registers every
    /// entry, so a module inside a composite jar is as installed as a standalone
    /// jar of the same id.
    type McmodCase<'a> = (&'a str, &'a [u8], &'a str, &'a [&'a str], &'a str);

    #[test]
    fn every_mcmod_info_entry_counts_as_installed() {
        let unimixins = br#"[{"modid":"unimixins","name":"UniMixins"},{"modid":"spongemixins","parent":"unimixins"},{"modid":"gtnhmixins","parent":"unimixins"},{"modid":"mixinextras","parent":"unimixins"}]"#;
        let v2 = br#"{"modListVersion":2,"modList":[{"modid":"core","name":"Core"},{"modid":"core-api"}]}"#;
        let single = br#"[{"modid":"gtnhmixins","name":"GTNHMixins"}]"#;
        let cases: [McmodCase; 3] = [
            ("+unimixins-all-1.7.10-0.3.1.jar", unimixins, "unimixins", &["spongemixins", "gtnhmixins", "mixinextras"], "OneBlock 28.09: gtnhmixins-2.1.2 went in next to UniMixins and FML refused duplicate mod sources"),
            ("core.jar", v2, "core", &["core-api"], "the second mcmod.info layout keeps its entries under modList"),
            ("gtnhmixins-2.1.2.jar", single, "gtnhmixins", &[], "a standalone jar provides nothing beyond itself"),
        ];
        for (name, body, own, provides, why) in cases {
            let jar = tmp(name);
            make_jar(&jar, &[("mcmod.info", body)]);
            let m = read_file_meta(&jar, "mod", name);
            assert_eq!(m.mod_id, own, "{name}: {why}");
            assert_eq!(m.provides, provides.iter().map(|s| s.to_string()).collect::<Vec<_>>(), "{name}: {why}");
        }
    }

    /// A jar with no manifest of its own still answers for what it bundles:
    /// Kotlin for Forge was reported missing next to ChatPlus while installed.
    #[test]
    fn manifestless_outer_jar_answers_for_its_jarjar_mods() {
        let inner = tmp("kffmod.jar");
        make_jar(
            &inner,
            &[(
                "META-INF/mods.toml",
                b"modLoader=\"kotlinforforge\"
[[mods]]
modId=\"kotlinforforge\"
version=\"4.11.0\"
",
            )],
        );
        let body = std::fs::read(&inner).unwrap();
        let outer = tmp("kotlinforforge-4.11.0-all.jar");
        make_jar(&outer, &[("META-INF/jarjar/kffmod-4.11.0.jar", body.as_slice())]);
        let m = read_file_meta(&outer, "mod", "kotlinforforge-4.11.0-all.jar");
        assert!(
            m.provides.contains(&"kotlinforforge".to_string()),
            "the bundled mod id is what dependents ask for; without it the audit says the mod is missing",
        );
        assert_eq!(m.title, "kotlinforforge", "the -all classifier must not stick to the readable name");
    }

    #[test]
    fn every_forge_mods_block_counts_as_installed() {
        let jar = tmp("twomods.jar");
        make_jar(
            &jar,
            &[(
                "META-INF/mods.toml",
                b"modLoader=\"javafml\"
[[mods]]
modId=\"first\"
[[mods]]
modId=\"second\"
",
            )],
        );
        let m = read_file_meta(&jar, "mod", "twomods-1.0.jar");
        assert_eq!(m.mod_id, "first");
        assert!(m.provides.contains(&"second".to_string()), "a second [[mods]] block is a mod others can require");
        assert!(!m.provides.contains(&"first".to_string()), "the own id is not repeated as provided");
    }

    #[test]
    fn unknown_file_falls_back_to_readable_name() {
        let jar = tmp("plain.jar");
        make_jar(&jar, &[("nothing.txt", b"x")]);
        let m = read_file_meta(&jar, "mod", "CustomSkinLoader_Fabric-14.22.jar");
        assert_eq!(m.title, "CustomSkinLoader Fabric");
        assert!(m.description.is_empty());
    }

    fn scan_dir(name: &str, files: &[(&str, &[u8])]) -> (PathBuf, Vec<(String, PathBuf)>) {
        let dir = std::env::temp_dir().join(format!("millida-rescan-{}-{}", std::process::id(), name));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let list = files
            .iter()
            .map(|(n, body)| {
                std::fs::write(dir.join(n), body).unwrap();
                (n.to_string(), dir.join(n))
            })
            .collect();
        (dir, list)
    }

    /// Вход (папка, прошлый кэш) → что перечитано и надо ли писать файл. Повторный скан нетронутой
    /// папки не должен ни открывать моды, ни переписывать millida-local-meta.json.
    #[test]
    fn an_unchanged_folder_is_not_read_or_written_again() {
        let (dir, files) = scan_dir("unchanged", &[("a.jar", b"aaaa"), ("b.jar", b"bbbbbb")]);
        let first = rescan(vec![], &files, "mod", false);
        assert!(first.changed, "новые файлы — файл метаданных пишется");
        assert_eq!(first.fresh.len(), 2);

        let mut cached = first.all.clone();
        cached[0].sha1 = "planted".into();
        cached[1].sha1 = "planted2".into();
        let second = rescan(cached.clone(), &files, "mod", false);
        assert!(!second.changed, "ничего не изменилось — писать нечего");
        assert!(second.fresh.iter().all(|m| m.sha1.starts_with("planted")), "кэш не перечитывался, хеш на месте");

        let forced = rescan(cached, &files, "mod", true);
        assert!(forced.changed, "force читает всё заново");
        assert!(forced.fresh.iter().all(|m| m.sha1.is_empty()));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn only_the_changed_and_new_files_are_read_again() {
        let (dir, files) = scan_dir("changed", &[("a.jar", b"aaaa"), ("b.jar", b"bbbbbb")]);
        let mut cached = rescan(vec![], &files, "mod", false).all;
        for m in &mut cached {
            m.sha1 = format!("sha-{}", m.file_name);
        }
        // Другой размер — файл другой; новый файл рядом.
        std::fs::write(dir.join("a.jar"), b"aaaaaaaa").unwrap();
        std::fs::write(dir.join("c.jar"), b"cc").unwrap();
        let mut files = files;
        files.push(("c.jar".into(), dir.join("c.jar")));
        let scan = rescan(cached, &files, "mod", false);
        assert!(scan.changed);
        let sha = |n: &str| scan.fresh.iter().find(|m| m.file_name == n).unwrap().sha1.clone();
        assert_eq!(sha("a.jar"), "", "изменённый файл: старый хеш недействителен");
        assert_eq!(sha("b.jar"), "sha-b.jar", "нетронутый файл остался с хешем");
        assert_eq!(sha("c.jar"), "");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_new_mtime_alone_invalidates_the_entry() {
        let (dir, files) = scan_dir("mtime", &[("a.jar", b"aaaa")]);
        let mut cached = rescan(vec![], &files, "mod", false).all;
        cached[0].sha1 = "old".into();
        let f = std::fs::OpenOptions::new().write(true).open(dir.join("a.jar")).unwrap();
        f.set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(3600)).unwrap();
        drop(f);
        let scan = rescan(cached, &files, "mod", false);
        assert!(scan.changed);
        assert_eq!(scan.fresh[0].sha1, "");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_removed_file_is_a_change_and_other_kinds_are_kept() {
        let (dir, files) = scan_dir("removed", &[("a.jar", b"aaaa"), ("b.jar", b"bbbbbb")]);
        let mut cached = rescan(vec![], &files, "mod", false).all;
        cached.push(LocalMeta { kind: "shader".into(), file_name: "s.zip".into(), ..Default::default() });
        std::fs::remove_file(dir.join("b.jar")).unwrap();
        let scan = rescan(cached, &files[..1], "mod", false);
        assert!(scan.changed, "файла нет в папке — запись о нём надо убрать");
        assert_eq!(scan.all.len(), 2, "запись шейдера осталась, мод b.jar ушёл");
        assert!(scan.all.iter().any(|m| m.kind == "shader"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_hash_belongs_only_to_the_file_it_was_taken_from() {
        let a = LocalMeta { kind: "mod".into(), file_name: "a.jar".into(), size: 10, mtime: 100, ..Default::default() };
        let b = LocalMeta { kind: "mod".into(), file_name: "b.jar".into(), size: 20, mtime: 200, ..Default::default() };
        let mut all = vec![a, b];
        let hashed = [
            HashedFile { file_name: "a.jar".into(), size: 10, mtime: 100, sha1: "good".into() },
            HashedFile { file_name: "b.jar".into(), size: 20, mtime: 999, sha1: "stale".into() },
        ];
        assert!(apply_hashes(&mut all, "mod", &hashed));
        assert_eq!(all[0].sha1, "good");
        assert_eq!(all[1].sha1, "", "файл изменился, пока считался хеш, — хеш не запоминаем");
        assert!(!apply_hashes(&mut all, "mod", &hashed[..1]), "то же значение — писать нечего");
        assert!(!apply_hashes(&mut all, "shader", &hashed), "другой вид содержимого не задет");
    }
}
