// Reads and writes servers.dat, the server list inside the game. Only the file in the modpack folder.
//! servers.dat, the in-game server list. Unlike level.dat it is uncompressed
//! NBT: the root Compound holds a "servers" list of Compound{name,ip,...}.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerRecord {
    pub name: String,
    pub ip: String,
    /// Raw NBT of the tags the launcher does not understand (icon, hidden,
    /// acceptTextures, ...), carried through verbatim so rewriting the file to
    /// pin one server does not strip what the game put there.
    pub extra: Vec<u8>,
}

impl ServerRecord {
    pub fn new(name: &str, ip: &str) -> Self {
        Self { name: name.to_string(), ip: ip.to_string(), extra: vec![] }
    }
}

fn pin_tags(name: &str, ip: &str, auto_add: bool) -> Result<Vec<u8>, String> {
    let mut tags = vec![8];
    put_str_raw(&mut tags, if auto_add { "millidaAutoName" } else { "millidaPinName" })?;
    put_str_raw(&mut tags, name)?;
    tags.push(8);
    put_str_raw(&mut tags, "millidaPinAddress")?;
    put_str_raw(&mut tags, ip)?;
    Ok(tags)
}

fn matches_pin(record: &ServerRecord, auto_add: bool) -> bool {
    !record.extra.is_empty() && pin_tags(&record.name, &record.ip, auto_add).is_ok_and(|tags| tags == record.extra)
}

pub(crate) fn pin_record(list: &mut Vec<ServerRecord>, name: &str, ip: &str, auto_add: bool) -> Result<(), String> {
    if let Some(i) = list.iter().position(|s| s.ip == ip) {
        let entry = &list[i];
        let managed = matches_pin(entry, auto_add) || (!auto_add && matches_pin(entry, true));
        if !managed {
            list[..=i].rotate_right(1);
            return Ok(());
        }
        list.remove(i);
    } else if !auto_add && !name.is_empty() {
        if let Some(i) = list.iter().position(|s| s.name == name && matches_pin(s, false)) {
            list.remove(i);
        }
    }
    let extra = pin_tags(name, ip, auto_add)?;
    list.insert(0, ServerRecord { name: name.into(), ip: ip.into(), extra });
    Ok(())
}

pub(crate) fn expire_records(list: &mut Vec<ServerRecord>, ips: &[String]) {
    list.retain(|s| !ips.contains(&s.ip) || !matches_pin(s, true));
}

pub(crate) fn drop_paid_records(list: &mut Vec<ServerRecord>, paid: &[ServerRecord]) {
    list.retain(|s| !matches_pin(s, true) && !paid.iter().any(|p| p.ip == s.ip && p.name == s.name));
}

use std::io::ErrorKind;
use std::path::Path;
use std::sync::Mutex;

pub(crate) static SERVER_FILE_LOCK: Mutex<()> = Mutex::new(());

struct ParsedServers {
    records: Vec<ServerRecord>,
    legacy_encoding: bool,
}

fn parse_servers(b: &[u8]) -> Option<ParsedServers> {
    let mut r = Reader { b, i: 0, depth: 0, legacy_encoding: false };
    if r.u8()? != 10 { return None; }
    r.skip_name()?;
    let mut records = None;
    loop {
        let id = r.u8()?;
        if id == 0 { break; }
        let name = r.str()?;
        if id == 9 && name == "servers" {
            if records.is_some() { return None; }
            let et = r.u8()?;
            let cnt = r.i32()?;
            if cnt < 0 || (et != 10 && !(et == 0 && cnt == 0)) { return None; }
            let mut list = Vec::new();
            for _ in 0..cnt {
                list.push(read_server_compound(&mut r)?);
            }
            records = Some(list);
        } else {
            r.skip(id)?;
        }
    }
    if r.i != b.len() { return None; }
    Some(ParsedServers { records: records?, legacy_encoding: r.legacy_encoding })
}

#[cfg(test)]
fn read_servers(b: &[u8]) -> Vec<ServerRecord> {
    parse_servers(b).map(|p| p.records).unwrap_or_default()
}

fn read_optional(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match std::fs::read(path) {
        Ok(data) => Ok(Some(data)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {}", path.display(), e)),
    }
}

pub(crate) fn load_server_file(path: &Path) -> Result<Option<Vec<ServerRecord>>, String> {
    let current_raw = read_optional(path)?;
    let current = current_raw.as_deref().and_then(parse_servers);
    let backup_path = path.with_file_name("servers.dat_old");
    let backup_raw = read_optional(&backup_path)?;
    let backup = backup_raw.as_deref().and_then(parse_servers);
    let recovered_path = path.with_file_name("servers.dat.millida-recovered");
    let recovered = read_optional(&recovered_path)?;
    let current_bad = current.as_ref().is_some_and(|p| p.legacy_encoding);
    let backup_bad = backup.as_ref().is_some_and(|p| p.legacy_encoding) && backup_raw != recovered;
    let missing_or_invalid = current.is_none();
    if !current_bad && !backup_bad && !(missing_or_invalid && backup.is_some()) {
        return match current {
            Some(p) => Ok(Some(p.records)),
            None if current_raw.is_none() => Ok(None),
            None => Err(format!("Не удалось прочитать {}", path.display())),
        };
    }
    let mut records = current.map(|p| p.records).unwrap_or_default();
    if current_bad || backup_bad || missing_or_invalid {
        if let Some(backup) = backup {
            for entry in backup.records {
                if !records.iter().any(|r| r.ip == entry.ip) {
                    records.push(entry);
                }
            }
        }
    }
    let data = write_servers(&records)?;
    if let Some(raw) = current_raw.as_ref() {
        if current_bad || missing_or_invalid {
            crate::engine::write_bytes_atomic(&path.with_file_name("servers.dat.millida-damaged"), raw)?;
        }
    }
    crate::engine::write_bytes_atomic(path, &data)?;
    if let Some(raw) = backup_raw.as_ref().filter(|_| backup_bad) {
        crate::engine::write_bytes_atomic(&recovered_path, raw)?;
    }
    Ok(Some(records))
}

pub(crate) fn repair_server_file(path: &Path) -> Result<(), String> {
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    load_server_file(path).map(|_| ())
}

fn read_server_compound(r: &mut Reader) -> Option<ServerRecord> {
    let mut rec = ServerRecord::new("", "");
    loop {
        let start = r.i;
        match r.u8()? {
            0 => break,
            8 => {
                let key = r.str()?;
                let val = r.str()?;
                match key.as_str() {
                    "name" => rec.name = val,
                    "ip" => rec.ip = val,
                    _ => rec.extra.extend_from_slice(r.slice(start)?),
                }
            }
            // Every tag carries a name before its payload, including the byte
            // flags vanilla writes (acceptTextures, hidden). Skipping straight
            // to the payload misaligns the reader for the whole rest of the
            // file, and the launcher rewrites servers.dat from what it read.
            id => {
                r.skip_name()?;
                r.skip(id)?;
                rec.extra.extend_from_slice(r.slice(start)?);
            }
        }
    }
    Some(rec)
}

/// The first entry becomes the first slot in the in-game list.
pub fn write_servers(list: &[ServerRecord]) -> Result<Vec<u8>, String> {
    let mut o = vec![];
    o.push(10u8);
    put_str_raw(&mut o, "")?;
    o.push(9u8);
    put_str_raw(&mut o, "servers")?;
    o.push(10u8);
    let count = i32::try_from(list.len()).map_err(|_| "Слишком много серверов")?;
    o.extend_from_slice(&count.to_be_bytes());
    for rec in list {
        o.push(8u8); put_str_raw(&mut o, "name")?; put_str_raw(&mut o, &rec.name)?;
        o.push(8u8); put_str_raw(&mut o, "ip")?; put_str_raw(&mut o, &rec.ip)?;
        o.extend_from_slice(&rec.extra);
        o.push(0u8);
    }
    o.push(0u8);
    Ok(o)
}

fn put_str_raw(o: &mut Vec<u8>, s: &str) -> Result<(), String> {
    let mut encoded = Vec::new();
    for unit in s.encode_utf16() {
        match unit {
            1..=0x7f => encoded.push(unit as u8),
            0..=0x7ff => {
                encoded.push((0xc0 | (unit >> 6)) as u8);
                encoded.push((0x80 | (unit & 0x3f)) as u8);
            }
            _ => {
                encoded.push((0xe0 | (unit >> 12)) as u8);
                encoded.push((0x80 | ((unit >> 6) & 0x3f)) as u8);
                encoded.push((0x80 | (unit & 0x3f)) as u8);
            }
        }
    }
    let len = u16::try_from(encoded.len()).map_err(|_| "Слишком длинная строка в списке серверов")?;
    o.extend_from_slice(&len.to_be_bytes());
    o.extend_from_slice(&encoded);
    Ok(())
}

fn decode_modified_utf8(bytes: &[u8]) -> Option<(String, bool)> {
    if let Ok(text) = std::str::from_utf8(bytes) {
        let legacy = text.chars().any(|c| c as u32 > 0xffff || c == '\0');
        return Some((text.to_owned(), legacy));
    }
    let mut units = Vec::new();
    let mut bytes = bytes.iter().copied();
    let continuation = |b: u8| (b & 0xc0 == 0x80).then_some((b & 0x3f) as u16);
    while let Some(first) = bytes.next() {
        let unit = match first {
            1..=0x7f => first as u16,
            0xc0..=0xdf => {
                let unit = ((first & 0x1f) as u16) << 6 | continuation(bytes.next()?)?;
                if unit != 0 && unit < 0x80 { return None; }
                unit
            }
            0xe0..=0xef => {
                let unit = ((first & 0x0f) as u16) << 12 | continuation(bytes.next()?)? << 6 | continuation(bytes.next()?)?;
                if unit < 0x800 { return None; }
                unit
            }
            _ => return None,
        };
        units.push(unit);
    }
    Some((String::from_utf16(&units).ok()?, false))
}

/// The game itself refuses NBT nested deeper than this.
const MAX_DEPTH: u32 = 512;

struct Reader<'a> { b: &'a [u8], i: usize, depth: u32, legacy_encoding: bool }

impl<'a> Reader<'a> {
    fn u8(&mut self) -> Option<u8> { let v = *self.b.get(self.i)?; self.i += 1; Some(v) }
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let s = self.b.get(self.i..self.i.checked_add(n)?)?; self.i += n; Some(s)
    }
    fn u16(&mut self) -> Option<u16> { Some(u16::from_be_bytes(self.take(2)?.try_into().ok()?)) }
    fn i32(&mut self) -> Option<i32> { Some(i32::from_be_bytes(self.take(4)?.try_into().ok()?)) }
    fn skip_name(&mut self) -> Option<()> { let n = self.u16()? as usize; self.take(n)?; Some(()) }
    /// Bytes consumed since `start`, i.e. one whole tag with its name and payload.
    fn slice(&self, start: usize) -> Option<&'a [u8]> { self.b.get(start..self.i) }
    fn str(&mut self) -> Option<String> {
        let n = self.u16()? as usize;
        let (value, legacy) = decode_modified_utf8(self.take(n)?)?;
        self.legacy_encoding |= legacy;
        Some(value)
    }
    /// Skips the payload of a tag of the given NBT type id.
    fn skip(&mut self, id: u8) -> Option<()> {
        if id != 9 && id != 10 {
            return self.skip_flat(id);
        }
        if self.depth >= MAX_DEPTH {
            return None;
        }
        self.depth += 1;
        let done = self.skip_nested(id);
        self.depth -= 1;
        done
    }
    fn skip_nested(&mut self, id: u8) -> Option<()> {
        match id {
            9 => {
                let et = self.u8()?; let cnt = u32::try_from(self.i32()?).ok()?;
                for _ in 0..cnt { self.skip(et)?; }
            }
            10 => {
                loop {
                    let t = self.u8()?;
                    if t == 0 { break; }
                    self.skip_name()?;
                    self.skip(t)?;
                }
            }
            _ => return None,
        }
        Some(())
    }
    fn skip_flat(&mut self, id: u8) -> Option<()> {
        match id {
            1 => { self.take(1)?; }
            2 => { self.take(2)?; }
            3 | 5 => { self.take(4)?; }
            4 | 6 => { self.take(8)?; }
            7 => { let n = usize::try_from(self.i32()?).ok()?; self.take(n)?; }
            8 => { let n = self.u16()? as usize; self.take(n)?; }
            11 => { let n = usize::try_from(self.i32()?).ok()?; self.take(n.checked_mul(4)?)?; }
            12 => { let n = usize::try_from(self.i32()?).ok()?; self.take(n.checked_mul(8)?)?; }
            _ => return None,
        }
        Some(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_add_never_claims_manual_servers_or_removes_duplicates() {
        let mut own = ServerRecord::new("Mine", "play.example");
        own.extra = vec![1, 0, 6, 104, 105, 100, 100, 101, 110, 1];
        let other = ServerRecord::new("Offer", "other.example");
        let mut list = vec![own.clone(), other.clone()];
        pin_record(&mut list, "Offer", "play.example", true).unwrap();
        expire_records(&mut list, &["play.example".into()]);
        assert_eq!(list, [own.clone(), other.clone()]);
        pin_record(&mut list, "Offer", "new.example", true).unwrap();
        let mut list = read_servers(&write_servers(&list).unwrap());
        let manual = ServerRecord::new("Offer", "new.example");
        list.push(manual.clone());
        expire_records(&mut list, &["new.example".into()]);
        assert_eq!(list, [own, other, manual]);
    }

    fn pinned(name: &str, ip: &str, auto_add: bool) -> ServerRecord {
        let mut list = Vec::new();
        pin_record(&mut list, name, ip, auto_add).unwrap();
        list.remove(0)
    }

    #[test]
    fn a_pack_without_paid_places_loses_only_what_auto_add_wrote() {
        let mut own = ServerRecord::new("Мой SkyBars", "paid.example");
        own.extra = vec![1, 0, 6, 104, 105, 100, 100, 101, 110, 1];
        let mut renamed = pinned("Offer", "renamed.example", true);
        renamed.name = "Mine".into();
        let cases: [(ServerRecord, bool, &str); 7] = [
            (pinned("Offer", "paid.example", true), false, "a paid place pinned by auto-add today"),
            (pinned("Old offer", "old.example", true), false, "an auto-add pin of a place that is no longer paid is still ours"),
            (ServerRecord::new("Offer", "rewritten.example"), false, "the game rewrote servers.dat and dropped our tag, name and address are still the paid ones"),
            (own, true, "the player added the paid server under a name of their own"),
            (renamed, true, "a paid place the player renamed is theirs now"),
            (pinned("Host", "host.example", false), true, "the player's own hosting server pinned by the launcher"),
            (ServerRecord::new("Friend", "friend.example"), true, "an unrelated server of the player"),
        ];
        let paid = [ServerRecord::new("Offer", "paid.example"), ServerRecord::new("Offer", "rewritten.example")];
        let list = cases.iter().map(|(record, _, _)| record.clone()).collect::<Vec<_>>();
        let mut list = read_servers(&write_servers(&list).unwrap());
        drop_paid_records(&mut list, &paid);
        for (record, kept, why) in &cases {
            assert_eq!(
                list.iter().any(|s| s.name == record.name && s.ip == record.ip),
                *kept,
                "{} {}: {why}",
                record.name,
                record.ip,
            );
        }
    }

    #[test]
    fn edited_and_rewritten_pins_survive_expiration() {
        let mut list = Vec::new();
        for ip in ["renamed.example", "rewritten.example", "changed.example", "paid.example"] {
            pin_record(&mut list, "Offer", ip, true).unwrap();
        }
        list[3].name = "Mine".into();
        list[2].extra.clear();
        list[1].ip = "edited.example".into();
        pin_record(&mut list, "Offer", "renamed.example", true).unwrap();
        let expired = list.iter().map(|s| s.ip.clone()).collect::<Vec<_>>();
        expire_records(&mut list, &expired);
        assert_eq!(list.len(), 3);
        assert_eq!(list[0].name, "Mine");
        assert!(!list.iter().any(|s| s.ip == "paid.example"));
    }

    #[test]
    fn roundtrip() {
        let list = vec![
            ServerRecord::new("Мой сервер", "play.example.net"),
            ServerRecord::new("Second", "1.2.3.4:25565"),
        ];
        let bytes = write_servers(&list).unwrap();
        let back = read_servers(&bytes);
        assert_eq!(back, list);
    }

    /// Pinning rewrites the whole file. Icons and flags the game wrote must
    /// survive that trip, otherwise every launch quietly resets them.
    #[test]
    fn keeps_unknown_tags_through_a_rewrite() {
        let mut o = vec![10u8];
        super::put_str_raw(&mut o, "").unwrap();
        o.push(9); super::put_str_raw(&mut o, "servers").unwrap();
        o.push(10); o.extend_from_slice(&1i32.to_be_bytes());
        o.push(8); super::put_str_raw(&mut o, "name").unwrap(); super::put_str_raw(&mut o, "S").unwrap();
        o.push(8); super::put_str_raw(&mut o, "ip").unwrap(); super::put_str_raw(&mut o, "ip1").unwrap();
        o.push(8); super::put_str_raw(&mut o, "icon").unwrap(); super::put_str_raw(&mut o, "BASE64DATA").unwrap();
        o.push(1); super::put_str_raw(&mut o, "hidden").unwrap(); o.push(1);
        o.push(0); o.push(0);

        let first = read_servers(&o);
        assert!(!first[0].extra.is_empty(), "иконка и флаг не сохранены при чтении");
        let second = read_servers(&write_servers(&first).unwrap());
        assert_eq!(second, first, "перезапись servers.dat потеряла иконку или флаг сервера");
    }

    #[test]
    fn skips_extra_tags() {
        let mut o = vec![10u8];
        super::put_str_raw(&mut o, "").unwrap();
        o.push(9); super::put_str_raw(&mut o, "servers").unwrap();
        o.push(10); o.extend_from_slice(&1i32.to_be_bytes());
        o.push(8); super::put_str_raw(&mut o, "name").unwrap(); super::put_str_raw(&mut o, "S").unwrap();
        o.push(8); super::put_str_raw(&mut o, "ip").unwrap(); super::put_str_raw(&mut o, "ip1").unwrap();
        o.push(8); super::put_str_raw(&mut o, "icon").unwrap(); super::put_str_raw(&mut o, "BASE64DATA").unwrap();
        o.push(1); super::put_str_raw(&mut o, "hidden").unwrap(); o.push(0);
        o.push(0); o.push(0);
        let back = read_servers(&o);
        assert_eq!(back.len(), 1);
        assert_eq!((back[0].name.as_str(), back[0].ip.as_str()), ("S", "ip1"));
    }

    /// Vanilla writes non-string tags (acceptTextures, hidden) inside a server
    /// entry, and every tag carries a name before its payload. Losing that name
    /// misaligns the reader for the rest of the file: entries after it vanish,
    /// and the launcher, which rewrites servers.dat on every launch, saves the
    /// truncated list back - the player re-adds their servers each session.
    #[test]
    fn keeps_entries_after_one_with_a_byte_tag() {
        let mut o = vec![10u8];
        super::put_str_raw(&mut o, "").unwrap();
        o.push(9);
        super::put_str_raw(&mut o, "servers").unwrap();
        o.push(10);
        o.extend_from_slice(&2i32.to_be_bytes());
        o.push(8); super::put_str_raw(&mut o, "name").unwrap(); super::put_str_raw(&mut o, "First").unwrap();
        o.push(8); super::put_str_raw(&mut o, "ip").unwrap(); super::put_str_raw(&mut o, "one.example.net").unwrap();
        o.push(1); super::put_str_raw(&mut o, "acceptTextures").unwrap(); o.push(1);
        o.push(0);
        o.push(8); super::put_str_raw(&mut o, "name").unwrap(); super::put_str_raw(&mut o, "Second").unwrap();
        o.push(8); super::put_str_raw(&mut o, "ip").unwrap(); super::put_str_raw(&mut o, "two.example.net").unwrap();
        o.push(0);
        o.push(0);

        let back = read_servers(&o);
        assert_eq!(
            back.iter().map(|s| (s.name.as_str(), s.ip.as_str())).collect::<Vec<_>>(),
            vec![("First", "one.example.net"), ("Second", "two.example.net")],
            "запись с байтовым тегом съела остаток списка — игрок теряет свои серверы"
        );
    }

    /// servers.dat arrives inside other people's packs and is read on launch.
    #[test]
    fn nesting_past_the_game_limit_ends_the_read_instead_of_overflowing_the_stack() {
        let mut o = vec![10u8];
        super::put_str_raw(&mut o, "").unwrap();
        o.push(9);
        super::put_str_raw(&mut o, "junk").unwrap();
        for _ in 0..200_000 {
            o.extend_from_slice(&[9, 0, 0, 0, 1]);
        }
        o.extend_from_slice(&[1, 0, 0, 0, 0, 0]);
        assert!(read_servers(&o).is_empty(), "servers.dat из вложенных списков ронял лаунчер при запуске сборки");
    }

    #[test]
    fn empty_on_garbage() {
        assert!(read_servers(&[1, 2, 3]).is_empty());
    }

    fn incident_records() -> Vec<ServerRecord> {
        vec![
            ServerRecord::new("\u{2705} ВЫЖИВАНИЕ \u{1f3f4} АНАРХИЯ \u{2694}\u{fe0f} ПВП", "promo.example.net"),
            ServerRecord::new("Мой сервер", "one.example.net"),
            ServerRecord::new("Второй сервер", "two.example.net"),
        ]
    }

    fn legacy_incident_file(records: &[ServerRecord]) -> Vec<u8> {
        let mut data = write_servers(records).unwrap();
        let name = &records[0].name;
        let mut correct = Vec::new();
        put_str_raw(&mut correct, name).unwrap();
        let start = data.windows(correct.len()).position(|w| w == correct).unwrap();
        let mut legacy = (name.len() as u16).to_be_bytes().to_vec();
        legacy.extend_from_slice(name.as_bytes());
        data.splice(start..start + correct.len(), legacy);
        data
    }

    #[test]
    fn writes_java_modified_utf8_and_reads_legacy_utf8() {
        let mut bytes = Vec::new();
        put_str_raw(&mut bytes, "\u{1f3f4}\0").unwrap();
        assert_eq!(bytes, [0, 8, 0xed, 0xa0, 0xbc, 0xed, 0xbf, 0xb4, 0xc0, 0x80]);
        assert_eq!(decode_modified_utf8(&bytes[2..]), Some(("\u{1f3f4}\0".into(), false)));
        let records = incident_records();
        let old = parse_servers(&legacy_incident_file(&records)).unwrap();
        assert!(old.legacy_encoding, "the previous writer encoded the flag as four bytes");
        assert_eq!(old.records, records);
        let fixed = parse_servers(&write_servers(&old.records).unwrap()).unwrap();
        assert!(!fixed.legacy_encoding);
        assert_eq!(fixed.records, records);
    }

    #[test]
    fn restores_corrupted_current_and_old_files_without_repeating_recovery() {
        let dir = std::env::temp_dir().join(format!("millida-nbt-recovery-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("servers.dat");
        let backup = dir.join("servers.dat_old");
        let records = incident_records();
        let legacy = legacy_incident_file(&records);
        std::fs::write(&path, &legacy).unwrap();
        assert_eq!(load_server_file(&path).unwrap().unwrap(), records);
        assert!(!parse_servers(&std::fs::read(&path).unwrap()).unwrap().legacy_encoding);
        assert_eq!(std::fs::read(dir.join("servers.dat.millida-damaged")).unwrap(), legacy);

        std::fs::write(&backup, &legacy).unwrap();
        let new = vec![ServerRecord::new("Новый", "new.example.net")];
        std::fs::write(&path, write_servers(&new).unwrap()).unwrap();
        let mut expected = new.clone();
        expected.extend(records);
        assert_eq!(load_server_file(&path).unwrap().unwrap(), expected);
        std::fs::write(&path, write_servers(&new).unwrap()).unwrap();
        assert_eq!(load_server_file(&path).unwrap().unwrap(), new, "deleted servers must stay deleted after recovery");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn refuses_a_partial_list_instead_of_overwriting_it() {
        let records = incident_records();
        let mut raw = write_servers(&records).unwrap();
        raw.truncate(raw.len() - 3);
        assert!(parse_servers(&raw).is_none());
    }
}
