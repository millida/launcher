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

/// `true` — the address was already in the list without our tag: the entry stays as it is and only moves to the top.
pub(crate) fn pin_record(
    list: &mut Vec<ServerRecord>,
    name: &str,
    ip: &str,
    auto_add: bool,
    replaces: &[ServerRecord],
) -> Result<bool, String> {
    list.retain(|s| s.ip == ip || !replaces.iter().any(|p| p.ip == s.ip && p.name == s.name));
    if let Some(i) = list.iter().position(|s| s.ip == ip) {
        let entry = &list[i];
        let managed = matches_pin(entry, auto_add) || (!auto_add && matches_pin(entry, true));
        if !managed {
            list[..=i].rotate_right(1);
            return Ok(true);
        }
        list.remove(i);
    } else if !auto_add && !name.is_empty() {
        if let Some(i) = list.iter().position(|s| s.name == name && matches_pin(s, false)) {
            list.remove(i);
        }
    }
    let extra = pin_tags(name, ip, auto_add)?;
    list.insert(0, ServerRecord { name: name.into(), ip: ip.into(), extra });
    Ok(false)
}

fn pinned_place(record: &ServerRecord, place: &ServerRecord) -> bool {
    record.ip == place.ip && (matches_pin(record, true) || (!place.name.is_empty() && record.name == place.name))
}

pub(crate) fn expire_records(list: &mut Vec<ServerRecord>, expired: &[ServerRecord]) {
    list.retain(|s| !expired.iter().any(|place| pinned_place(s, place)));
}

pub(crate) fn drop_paid_records(list: &mut Vec<ServerRecord>, paid: &[ServerRecord]) {
    list.retain(|s| !matches_pin(s, true) && !paid.iter().any(|p| p.ip == s.ip));
}

/// Takes the auto-added servers out when the player switches them off. `written` are the places the launcher has on
/// record as entries of its own making, `listed` the servers the service adds to every build.
///
/// Nothing uncertain leaves the list. The game drops our tag when it saves the file, and an untagged entry under our
/// name and address may as well be the player's: it goes only when it is on record. A listed server carries the tag of
/// a server pinned for a join, so it needs the name and the address besides the tag. A server the player has been on
/// stays whoever added it.
pub(crate) fn forget_auto_records(
    list: &mut Vec<ServerRecord>,
    written: &[ServerRecord],
    listed: &[ServerRecord],
    visited: &dyn Fn(&str) -> bool,
) {
    let among = |s: &ServerRecord, places: &[ServerRecord]| places.iter().any(|p| p.ip == s.ip && p.name == s.name);
    list.retain(|s| {
        let joined = matches_pin(s, false);
        let ours = matches_pin(s, true) || (!joined && among(s, written)) || (joined && among(s, listed));
        !ours || visited(&s.ip)
    });
}

/// What a new build takes from the build played before it: every server but the ones the launcher
/// added by itself. Those have their own terms and come to the new build on their own.
fn own_records(list: Vec<ServerRecord>) -> Vec<ServerRecord> {
    list.into_iter().filter(|s| !matches_pin(s, true)).collect()
}

/// A build made for another game version is a separate folder, so its server list starts empty and
/// the player reads it as «changing the version deletes my servers» (23.12.2026). `sources` go from
/// the build played last; the first with servers of the player's own seeds the list. A list that
/// already exists is never touched. Returns how many servers came over.
pub(crate) fn seed_server_file(target: &Path, sources: &[PathBuf]) -> Result<usize, String> {
    let _guard = SERVER_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if load_server_file(target)?.is_some() { return Ok(0); }
    for source in sources {
        // One unreadable list must not cost the player the readable one behind it.
        let Ok(Some(list)) = load_server_file(source) else { continue };
        let own = own_records(list);
        if own.is_empty() { continue; }
        if let Some(dir) = target.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        crate::engine::write_bytes_atomic(target, &write_servers(&own)?)?;
        return Ok(own.len());
    }
    Ok(0)
}

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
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

    fn pinned(name: &str, ip: &str, auto_add: bool) -> ServerRecord {
        let mut list = Vec::new();
        pin_record(&mut list, name, ip, auto_add, &[]).unwrap();
        list.remove(0)
    }

    fn rewritten_by_game(mut record: ServerRecord) -> ServerRecord {
        record.extra = vec![1, 0, 6, 104, 105, 100, 100, 101, 110, 0];
        record
    }

    fn verdicts(list: &[ServerRecord], cases: &[(ServerRecord, bool, &str)]) {
        for (record, kept, why) in cases {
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
    fn expired_places_leave_the_list_unless_the_player_made_them_their_own() {
        let mut own = ServerRecord::new("Mine", "own.example");
        own.extra = vec![1, 0, 6, 104, 105, 100, 100, 101, 110, 1];
        let mut renamed = pinned("Offer", "renamed.example", true);
        renamed.name = "Mine".into();
        let mut edited = pinned("Offer", "changed.example", true);
        edited.ip = "edited.example".into();
        let cases: [(ServerRecord, bool, &str); 11] = [
            (pinned("Offer", "gone.example", true), false, "an expired place auto-add pinned, its tag intact"),
            (rewritten_by_game(pinned("Offer", "rewritten.example", true)), false, "the game rewrote servers.dat and dropped our tag, name and address are still the expired place"),
            (ServerRecord::new("Old offer", "untagged.example"), false, "a place pinned before 2.24.1 never had a tag, name and address are ours"),
            (pinned("Legacy", "legacy.example", true), false, "an older launcher remembered only the address, the tag still says auto-add"),
            (ServerRecord::new("Legacy", "legacy-bare.example"), true, "an older launcher remembered only the address and the tag is gone: nothing ties the entry to auto-add"),
            (ServerRecord::new("", "nameless.example"), true, "auto-add never pins a nameless entry, so an unknown remembered name matches none"),
            (own, true, "the player added the expired server under a name of their own, auto-add pinned nothing over it"),
            (renamed, true, "an expired place the player renamed is theirs now"),
            (edited, true, "an expired place the player pointed at another address is theirs now"),
            (pinned("Offer", "paid.example", true), true, "a place that is still paid stays"),
            (pinned("Host", "host.example", false), true, "the player's hosting server pinned by the launcher is not an auto-add place"),
        ];
        let expired = [
            ServerRecord::new("Offer", "gone.example"),
            ServerRecord::new("Offer", "rewritten.example"),
            ServerRecord::new("Old offer", "untagged.example"),
            ServerRecord::new("", "legacy.example"),
            ServerRecord::new("", "legacy-bare.example"),
            ServerRecord::new("", "nameless.example"),
            ServerRecord::new("Offer", "own.example"),
            ServerRecord::new("Offer", "renamed.example"),
            ServerRecord::new("Offer", "changed.example"),
            ServerRecord::new("", "host.example"),
        ];
        let list = cases.iter().map(|(record, _, _)| record.clone()).collect::<Vec<_>>();
        let mut list = read_servers(&write_servers(&list).unwrap());
        pin_record(&mut list, "Offer", "own.example", true, &[]).unwrap();
        expire_records(&mut list, &expired);
        verdicts(&list, &cases);
    }

    #[test]
    fn a_hosting_server_on_a_new_route_replaces_its_old_entry_even_without_our_tag() {
        let cases: [(ServerRecord, bool, &str); 5] = [
            (rewritten_by_game(pinned("Host", "pl.example", false)), false, "the game dropped our tag: name and a previous route address are still ours"),
            (pinned("Host", "direct.example", false), false, "a previous route pinned, its tag intact"),
            (ServerRecord::new("Host", "friend.example"), true, "a server of the player under the same name at an address the launcher never pinned"),
            (ServerRecord::new("Mine", "msk.example"), true, "the player renamed the entry of a previous route"),
            (ServerRecord::new("Friend", "other.example"), true, "an unrelated server of the player"),
        ];
        let replaces = [ServerRecord::new("Host", "pl.example"), ServerRecord::new("Host", "msk.example")];
        let list = cases.iter().map(|(record, _, _)| record.clone()).collect::<Vec<_>>();
        let mut list = read_servers(&write_servers(&list).unwrap());
        pin_record(&mut list, "Host", "new.example", false, &replaces).unwrap();
        verdicts(&list, &cases);
        assert_eq!((list[0].name.as_str(), list[0].ip.as_str()), ("Host", "new.example"), "the current route goes first");
        assert_eq!(list.iter().filter(|s| s.name == "Host").count(), 2, "one entry for the current route besides the player's own one");

        let current = rewritten_by_game(ServerRecord::new("Host", "new.example"));
        let mut list = vec![current.clone()];
        pin_record(&mut list, "Host", "new.example", false, &[ServerRecord::new("Host", "new.example")]).unwrap();
        assert_eq!(list, [current], "a previous address equal to the current one keeps the entry with the icon and flags the game wrote");
    }

    #[test]
    fn a_pack_without_paid_places_loses_only_what_auto_add_wrote() {
        let mut own = ServerRecord::new("Мой SkyBars", "paid.example");
        own.extra = vec![1, 0, 6, 104, 105, 100, 100, 101, 110, 1];
        let mut renamed = pinned("Offer", "renamed.example", true);
        renamed.name = "Mine".into();
        let cases: [(ServerRecord, bool, &str); 8] = [
            (pinned("Offer", "paid.example", true), false, "a paid place pinned by auto-add today"),
            (pinned("Old offer", "old.example", true), false, "an auto-add pin of a place that is no longer paid is still ours"),
            (ServerRecord::new("Offer", "rewritten.example"), false, "the game rewrote servers.dat and dropped our tag, name and address are still the paid ones"),
            (ServerRecord::new("Offer before its owner renamed it", "retitled.example"), false, "the owner renamed the paid server after it was pinned and the game dropped our tag: the address is still the paid one"),
            (own, false, "the partner pack cannot join a paid server, so its address goes under any name"),
            (renamed, true, "an address that is not a paid place stays under the player's name"),
            (pinned("Host", "host.example", false), true, "the player's own hosting server pinned by the launcher"),
            (ServerRecord::new("Friend", "friend.example"), true, "an unrelated server of the player"),
        ];
        let paid = ["paid.example", "rewritten.example", "retitled.example"].map(|ip| ServerRecord::new("Offer", ip));
        let list = cases.iter().map(|(record, _, _)| record.clone()).collect::<Vec<_>>();
        let mut list = read_servers(&write_servers(&list).unwrap());
        drop_paid_records(&mut list, &paid);
        verdicts(&list, &cases);
    }

    #[test]
    fn a_pin_says_when_the_address_was_the_players_already() {
        let mut list = vec![ServerRecord::new("Friend", "friend.example"), ServerRecord::new("Offer", "own.example")];
        assert_eq!(pin_record(&mut list, "Offer", "own.example", true, &[]), Ok(true), "the player added it first, even under the same name");
        assert_eq!(list[0], ServerRecord::new("Offer", "own.example"), "and it gets no tag of ours");
        assert_eq!(pin_record(&mut list, "Offer", "paid.example", true, &[]), Ok(false), "a new entry is ours");
        assert_eq!(pin_record(&mut list, "Offer", "paid.example", true, &[]), Ok(false), "and stays ours on the next launch");
    }

    #[test]
    fn switching_auto_add_off_takes_only_what_the_player_never_joined_and_never_added() {
        let icon = |mut r: ServerRecord| {
            r.extra = vec![8, 0, 4, 105, 99, 111, 110, 0, 1, 65];
            r
        };
        let mut renamed = pinned("Offer", "renamed.example", true);
        renamed.name = "Mine".into();
        let cases: [(ServerRecord, bool, &str); 14] = [
            (pinned("Offer", "paid.example", true), false, "a paid place, our tag intact"),
            (pinned("Forgotten", "forgotten.example", true), false, "the tag alone is enough: a place the launcher no longer remembers"),
            (rewritten_by_game(ServerRecord::new("Offer", "written.example")), false, "the game dropped our tag, the launcher has it on record that it wrote the entry"),
            (pinned("Listed", "listed.example", false), false, "a server the service adds to every build, the tag it was pinned with intact"),
            (rewritten_by_game(ServerRecord::new("Offer", "unknown.example")), true, "our name and address without the tag and without a record: it may be the player's own"),
            (rewritten_by_game(ServerRecord::new("Listed", "listed-bare.example")), true, "the same for a server the service added"),
            (pinned("Offer", "visited.example", true), true, "the player has been on it, so it is theirs now"),
            (pinned("Listed", "visited-listed.example", false), true, "the same for a server the service added"),
            (icon(ServerRecord::new("Мой любимый", "own.example")), true, "the player added the paid server under a name of their own"),
            (renamed, true, "a paid place the player renamed"),
            (pinned("Offer", "joined.example", false), true, "pinned for a join from the launcher: the player pressed the button"),
            (pinned("Мой сервер", "host.example", false), true, "the player's own hosting server"),
            (ServerRecord::new("Listed", "friend2.example"), true, "a name of ours at an address that is not ours"),
            (icon(ServerRecord::new("Сервер друга", "friend.example")), true, "an unrelated server of the player with its icon"),
        ];
        let written = ["paid.example", "written.example", "visited.example", "own.example", "renamed.example", "joined.example"].map(|ip| ServerRecord::new("Offer", ip));
        let listed = ["listed.example", "listed-bare.example", "visited-listed.example"].map(|ip| ServerRecord::new("Listed", ip));
        let list = cases.iter().map(|(record, _, _)| record.clone()).collect::<Vec<_>>();
        let mut list = read_servers(&write_servers(&list).unwrap());
        forget_auto_records(&mut list, &written, &listed, &|ip| ip.starts_with("visited"));
        verdicts(&list, &cases);
        let kept = cases.iter().filter(|(_, kept, _)| *kept).map(|(record, _, _)| record.clone()).collect::<Vec<_>>();
        assert_eq!(list, kept, "what stays keeps its order, its icon and its flags byte for byte");
    }

    #[test]
    fn a_build_for_another_version_starts_with_the_players_servers() {
        let dir = std::env::temp_dir().join(format!("millida-seed-servers-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let list = |build: &str| dir.join(build).join("servers.dat");
        let put = |build: &str, records: &[ServerRecord]| {
            std::fs::create_dir_all(dir.join(build)).unwrap();
            std::fs::write(list(build), write_servers(records).unwrap()).unwrap();
        };
        let ips = |build: &str| -> Vec<String> {
            load_server_file(&list(build)).unwrap().unwrap_or_default().into_iter().map(|s| s.ip).collect()
        };
        let mine = ServerRecord { name: "Mine".into(), ip: "mine.example".into(), extra: vec![1, 0, 6, b'h', b'i', b'd', b'd', b'e', b'n', 0] };
        put("only-ours", &[pinned("Offer", "offer.example", true)]);
        put("played", &[pinned("Offer", "offer.example", true), mine.clone(), pinned("Room", "room.example", false)]);
        put("older", &[ServerRecord::new("Old", "old.example")]);
        std::fs::create_dir_all(dir.join("broken")).unwrap();
        std::fs::write(list("broken"), b"not nbt").unwrap();
        let sources = [list("missing"), list("broken"), list("only-ours"), list("played"), list("older")];

        assert_eq!(seed_server_file(&list("new"), &sources).unwrap(), 2);
        assert_eq!(ips("new"), ["mine.example", "room.example"], "the player's servers in their order, without what the launcher added");
        assert_eq!(load_server_file(&list("new")).unwrap().unwrap()[0], mine, "the game's own tags come over too");
        assert_eq!(ips("played").len(), 3, "the old build keeps its list");

        put("has-list", &[]);
        assert_eq!(seed_server_file(&list("has-list"), &sources).unwrap(), 0, "a list the player emptied stays empty");
        assert!(ips("has-list").is_empty());

        assert_eq!(seed_server_file(&list("alone"), &[list("only-ours")]).unwrap(), 0);
        assert!(!list("alone").exists(), "nothing to bring, no file");
        std::fs::remove_dir_all(&dir).unwrap();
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
