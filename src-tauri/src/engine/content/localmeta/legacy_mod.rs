// What Forge 1.7.10-1.12.2 itself reads about a mod: the `@Mod` annotation in its classes (the mod
// id and `dependencies = "required-after:malilib@[...]"`). The relations written in mcmod.info are
// ignored by that loader unless the file says `useDependencyInformation`, and authors fill them with
// whatever comes to mind. Reads the jar on disk, no network.
use super::*;

/// Both homes of the annotation: Forge up to 1.7.10, and since 1.8.
const MOD_ANNOTATIONS: [&[u8]; 2] = [b"Lcpw/mods/fml/common/Mod;", b"Lnet/minecraftforge/fml/common/Mod;"];

/// A class and a jar are read within these bounds: a crafted archive must not eat the memory.
const MAX_CLASS: u64 = 4 * 1024 * 1024;
const MAX_CLASSES_TOTAL: u64 = 512 * 1024 * 1024;
/// Annotations nest inside annotations; Forge's own go one deep.
const MAX_DEPTH: u32 = 8;

/// One `@Mod` class: a mod the loader registers.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(super) struct ForgeMod {
    pub id: String,
    /// Ids it does not start without.
    pub requires: Vec<String>,
    /// `useMetadata = false`: mcmod.info is not asked even when it wants to be.
    pub ignores_metadata: bool,
}

/// Every mod the jar registers with the loader. Empty for a coremod, which has no `@Mod`.
pub(super) fn forge_mods(jar: &mut Jar) -> Vec<ForgeMod> {
    let mut out: Vec<ForgeMod> = vec![];
    let mut budget = MAX_CLASSES_TOTAL;
    let mut class: Vec<u8> = vec![];
    for i in 0..jar.len() {
        let Ok(entry) = jar.by_index(i) else { continue };
        if !entry.name().ends_with(".class") || entry.size() > MAX_CLASS {
            continue;
        }
        if budget < entry.size() {
            break;
        }
        budget -= entry.size();
        class.clear();
        if entry.take(MAX_CLASS).read_to_end(&mut class).is_err() {
            continue;
        }
        if let Some(found) = mod_in_class(&class) {
            if !out.iter().any(|m| m.id == found.id) {
                out.push(found);
            }
        }
    }
    out
}

/// What the loader will not start the jar without: the `@Mod` requirements, or the list of mcmod.info
/// (`info` is its first entry) when that one is in force. What the jar brings itself is left out.
pub(super) fn hard_requirements(mods: &[ForgeMod], info: &Value) -> Vec<String> {
    let in_force = match &info["useDependencyInformation"] {
        Value::Bool(on) => *on,
        Value::String(s) => s.eq_ignore_ascii_case("true"),
        _ => false,
    };
    let mut out: Vec<String> = vec![];
    if in_force && mods.first().is_none_or(|m| !m.ignores_metadata) {
        out = mcmod_ids(&info["requiredMods"]);
    } else if mods.is_empty() {
        // A coremod: there is no annotation to go by, so the author's list is all there is.
        out = mcmod_ids(&info["requiredMods"]);
        if out.is_empty() {
            out = mcmod_ids(&info["dependencies"]);
        }
    } else {
        for id in mods.iter().flat_map(|m| &m.requires) {
            push_id(&mut out, id);
        }
    }
    out.retain(|id| !mods.iter().any(|m| &m.id == id));
    out
}

/// `dependencies` of `@Mod`: "required-after:Forge@[14,);required-after:malilib@[0.5,);after:jei".
/// Only the `required` ones stop the loader, and `required-server` never does on a player's side.
fn required_ids(spec: &str) -> Vec<String> {
    let mut out = vec![];
    for (order, target) in spec.split(';').filter_map(|s| s.split_once(':')) {
        let order = order.trim().to_ascii_lowercase();
        if !order.split('-').any(|w| w == "required") || order.split('-').any(|w| w == "server") {
            continue;
        }
        let id = target.split('@').next().unwrap_or("").trim();
        if id != "*" {
            push_id(&mut out, id);
        }
    }
    out
}

enum Const<'a> {
    Text(&'a [u8]),
    Int(u32),
    Other,
}

enum Element<'a> {
    Text(&'a [u8]),
    Flag(bool),
    Other,
}

/// A class file read front to back; anything out of bounds ends the reading.
struct Reader<'a> {
    left: &'a [u8],
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        if n > self.left.len() {
            return None;
        }
        let (head, tail) = self.left.split_at(n);
        self.left = tail;
        Some(head)
    }
    fn u1(&mut self) -> Option<u8> {
        self.take(1).map(|b| b[0])
    }
    fn u2(&mut self) -> Option<usize> {
        self.take(2).map(|b| usize::from(u16::from_be_bytes([b[0], b[1]])))
    }
    fn u4(&mut self) -> Option<u32> {
        self.take(4).map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }
    fn block(&mut self) -> Option<&'a [u8]> {
        let len = usize::try_from(self.u4()?).ok()?;
        self.take(len)
    }
}

fn holds(hay: &[u8], needle: &[u8]) -> bool {
    hay.windows(needle.len()).any(|w| w == needle)
}

fn mod_in_class(class: &[u8]) -> Option<ForgeMod> {
    // Nearly every class of a jar ends here: the name of the annotation is a plain constant.
    if !holds(class, b"/fml/common/Mod;") {
        return None;
    }
    let mut r = Reader { left: class };
    if r.u4()? != 0xCAFE_BABE {
        return None;
    }
    r.take(4)?;
    let pool = constants(&mut r)?;
    r.take(6)?;
    let interfaces = r.u2()?;
    r.take(interfaces * 2)?;
    skip_members(&mut r)?;
    skip_members(&mut r)?;
    for _ in 0..r.u2()? {
        let name = text(&pool, r.u2()?);
        let body = r.block()?;
        if name != Some(b"RuntimeVisibleAnnotations".as_slice()) {
            continue;
        }
        let mut a = Reader { left: body };
        for _ in 0..a.u2()? {
            let (kind, fields) = annotation(&mut a, &pool, MAX_DEPTH)?;
            if MOD_ANNOTATIONS.contains(&kind) {
                return forge_mod(&fields);
            }
        }
    }
    None
}

fn forge_mod(fields: &[(&[u8], Element)]) -> Option<ForgeMod> {
    let mut out = ForgeMod::default();
    for (key, value) in fields {
        match (*key, value) {
            (b"modid", Element::Text(v)) => out.id = String::from_utf8_lossy(v).trim().to_string(),
            (b"dependencies", Element::Text(v)) => out.requires = required_ids(&String::from_utf8_lossy(v)),
            (b"useMetadata", Element::Flag(on)) => out.ignores_metadata = !on,
            _ => {}
        }
    }
    // The annotation of Forge 1.13+ has the same name and no `modid`: that jar has a mods.toml.
    (!out.id.is_empty()).then_some(out)
}

fn constants<'a>(r: &mut Reader<'a>) -> Option<Vec<Const<'a>>> {
    let count = r.u2()?;
    let mut pool = vec![Const::Other];
    while pool.len() < count {
        let tag = r.u1()?;
        match tag {
            1 => {
                let len = r.u2()?;
                pool.push(Const::Text(r.take(len)?));
                continue;
            }
            3 => {
                pool.push(Const::Int(r.u4()?));
                continue;
            }
            4 | 9..=12 | 17 | 18 => r.take(4)?,
            5 | 6 => {
                // A long or a double takes two places in the table.
                pool.push(Const::Other);
                r.take(8)?
            }
            7 | 8 | 16 | 19 | 20 => r.take(2)?,
            15 => r.take(3)?,
            _ => return None,
        };
        pool.push(Const::Other);
    }
    Some(pool)
}

fn text<'a>(pool: &[Const<'a>], at: usize) -> Option<&'a [u8]> {
    match pool.get(at) {
        Some(Const::Text(t)) => Some(t),
        _ => None,
    }
}

fn skip_members(r: &mut Reader) -> Option<()> {
    for _ in 0..r.u2()? {
        r.take(6)?;
        for _ in 0..r.u2()? {
            r.take(2)?;
            r.block()?;
        }
    }
    Some(())
}

type Annotation<'a> = (&'a [u8], Vec<(&'a [u8], Element<'a>)>);

fn annotation<'a>(r: &mut Reader<'a>, pool: &[Const<'a>], depth: u32) -> Option<Annotation<'a>> {
    let kind = text(pool, r.u2()?)?;
    let mut fields = vec![];
    for _ in 0..r.u2()? {
        let key = text(pool, r.u2()?)?;
        fields.push((key, element(r, pool, depth)?));
    }
    Some((kind, fields))
}

fn element<'a>(r: &mut Reader<'a>, pool: &[Const<'a>], depth: u32) -> Option<Element<'a>> {
    let depth = depth.checked_sub(1)?;
    Some(match r.u1()? {
        b's' => text(pool, r.u2()?).map(Element::Text).unwrap_or(Element::Other),
        b'Z' => Element::Flag(matches!(pool.get(r.u2()?), Some(Const::Int(n)) if *n != 0)),
        b'B' | b'C' | b'D' | b'F' | b'I' | b'J' | b'S' | b'c' => {
            r.take(2)?;
            Element::Other
        }
        b'e' => {
            r.take(4)?;
            Element::Other
        }
        b'@' => {
            annotation(r, pool, depth)?;
            Element::Other
        }
        b'[' => {
            for _ in 0..r.u2()? {
                element(r, pool, depth)?;
            }
            Element::Other
        }
        _ => return None,
    })
}

/// A class with one `@Mod` annotation, laid out as javac does it: enough for a jar in a test.
#[cfg(test)]
pub(super) fn class_with_mod(annotation: &str, modid: &str, dependencies: &str, use_metadata: Option<bool>) -> Vec<u8> {
    let texts = ["RuntimeVisibleAnnotations", annotation, "modid", modid, "dependencies", dependencies, "useMetadata", "field", "I", "Code"];
    let n = |i: usize| (i as u16).to_be_bytes();
    let mut c: Vec<u8> = vec![0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, 52];
    // Texts take 1..=10, a long 11 and 12, the flag 13.
    c.extend(n(texts.len() + 4));
    for t in &texts {
        c.push(1);
        c.extend(n(t.len()));
        c.extend(t.as_bytes());
    }
    c.push(5);
    c.extend_from_slice(&[0u8; 8]);
    c.push(3);
    c.extend((use_metadata.unwrap_or(false) as u32).to_be_bytes());
    // access, this, super; one interface; one field with an attribute; no methods.
    c.extend_from_slice(&[0, 1, 0, 0, 0, 0]);
    c.extend_from_slice(&[0, 1, 0, 0]);
    c.extend_from_slice(&[0, 1, 0, 0]);
    c.extend(n(8));
    c.extend(n(9));
    c.extend_from_slice(&[0, 1]);
    c.extend(n(10));
    c.extend_from_slice(&[0, 0, 0, 2, 7, 7]);
    c.extend_from_slice(&[0, 0]);
    // the annotation
    let mut a: Vec<u8> = vec![0, 1];
    a.extend(n(2));
    a.extend(n(if use_metadata.is_some() { 3 } else { 2 }));
    for (key, value) in [(3, 4), (5, 6)] {
        a.extend(n(key));
        a.push(b's');
        a.extend(n(value));
    }
    if use_metadata.is_some() {
        a.extend(n(7));
        a.push(b'Z');
        a.extend(n(13));
    }
    c.extend_from_slice(&[0, 1]);
    c.extend(n(1));
    c.extend((a.len() as u32).to_be_bytes());
    c.extend(a);
    c
}

#[cfg(test)]
mod tests {
    use super::*;

    const NEW: &str = "Lnet/minecraftforge/fml/common/Mod;";
    const OLD: &str = "Lcpw/mods/fml/common/Mod;";

    #[test]
    fn the_annotation_names_the_mod_and_what_it_cannot_start_without() {
        // Spec strings as they are in the published jars of Litematica, Wawla, RFTools and Quark.
        let cases: [(&str, &str, &str, &[&str], &str); 6] = [
            (NEW, "litematica", "required-after:malilib@[0.51.0,);", &["malilib"], "Litematica 1.12.2 stops without MaLiLib, and its mcmod.info says nothing"),
            (OLD, "wawla", "required-after:Waila", &["Waila"], "the annotation of 1.7.10 lives in another package"),
            (OLD, "rftools", "required-after:Forge@[10.13.2.1291,);required-after:CoFHLib@[1.0.3,);required-after:McJtyLib@[1.8.1,)", &["CoFHLib", "McJtyLib"], "Forge answers for itself"),
            (NEW, "quark", "required-after:autoreglib;after:jei;before:foo", &["autoreglib"], "load order is not a requirement"),
            (NEW, "x", " required-after:a ; required:b;required-client:c;required-server:d;required-before:*", &["a", "b", "c"], "a server-only requirement does not stop the player, a wildcard names nobody"),
            (NEW, "plain", "", &[], "nothing asked"),
        ];
        for (annotation, id, spec, want, why) in cases {
            let got = mod_in_class(&class_with_mod(annotation, id, spec, None)).unwrap_or_default();
            assert_eq!(got.id, id, "{why}");
            assert_eq!(got.requires, want, "{why}");
            assert!(!got.ignores_metadata);
        }
        assert!(mod_in_class(&class_with_mod(NEW, "x", "", Some(false))).unwrap().ignores_metadata);
        assert!(!mod_in_class(&class_with_mod(NEW, "x", "", Some(true))).unwrap().ignores_metadata);
    }

    #[test]
    fn a_class_cut_short_or_of_another_kind_is_nobody() {
        let whole = class_with_mod(NEW, "litematica", "required-after:malilib", Some(true));
        for end in 0..whole.len() {
            assert_eq!(mod_in_class(&whole[..end]), None, "cut at {end}");
        }
        assert_eq!(mod_in_class(b"not a class but it says Lnet/minecraftforge/fml/common/Mod;"), None);
        assert_eq!(mod_in_class(&class_with_mod("Lnet/minecraftforge/fml/common/Mod$EventBusSubscriber;", "x", "", None)), None);
        assert_eq!(mod_in_class(&class_with_mod(NEW, "", "", None)), None, "@Mod of 1.13+ has no modid");
    }

    #[test]
    fn mcmod_info_binds_only_where_forge_obeys_it() {
        let m = |requires: &[&str], ignores_metadata: bool| ForgeMod { id: "own".into(), requires: requires.iter().map(|s| s.to_string()).collect(), ignores_metadata };
        let says = |flag: Value| serde_json::json!({ "requiredMods": ["cofhcore@[1,)"], "dependencies": ["metallurgy", "galaticraft api"], "useDependencyInformation": flag });
        let cases: [(&[ForgeMod], Value, &[&str], &str); 6] = [
            (&[m(&["malilib"], false)], says(false.into()), &["malilib"], "FMLModContainer.bindMetadata takes the annotation"),
            (&[m(&[], false)], says(Value::Null), &[], "24.12.2026: «MinecraftForge», «forge,cofhcore», «galaticraft api» were looked for though the game never asks for them"),
            (&[m(&["malilib"], false)], says(true.into()), &["cofhcore"], "the file asked to be obeyed"),
            (&[m(&["malilib"], true)], says("true".into()), &["malilib"], "useMetadata=false wins over it"),
            (&[], says(Value::Null), &["cofhcore"], "a coremod has no annotation: the author's list is all there is"),
            (&[m(&["own", "own-api"], false), ForgeMod { id: "own-api".into(), ..Default::default() }], Value::Null, &[], "what the jar brings itself is not asked for"),
        ];
        for (mods, info, want, why) in cases {
            assert_eq!(hard_requirements(mods, &info), want, "{why}");
        }
    }
}
