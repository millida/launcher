// Minecraft server ping: opens a connection to the server address and reads its public answer (online, version, name).
// Local addresses and addresses inside your network are rejected. Nothing about you is sent to the server except the status request itself.
// Minecraft Server List Ping (1.7+): handshake, status request, status JSON.
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

use crate::engine::host_is_local;

#[derive(serde::Serialize)]
pub struct PingResult {
    pub online: i64,
    pub max: i64,
    pub motd: String,
    pub version: String,
    pub favicon: Option<String>,
    pub ms: u64,
    /// Who is on the server right now: the names the server itself shows in the game's server list.
    pub sample: Vec<String>,
}

/// Servers also put advert lines into `players.sample`; only real player names pass.
fn sample_names(players: &serde_json::Value) -> Vec<String> {
    let is_name = |n: &str| (3..=16).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
    players["sample"]
        .as_array()
        .map(|rows| rows.iter().filter_map(|p| p["name"].as_str()).filter(|n| is_name(n)).take(12).map(str::to_string).collect())
        .unwrap_or_default()
}

fn write_varint(buf: &mut Vec<u8>, mut v: i32) {
    loop {
        let mut b = (v & 0x7f) as u8;
        v = ((v as u32) >> 7) as i32;
        if v != 0 {
            b |= 0x80;
        }
        buf.push(b);
        if v == 0 {
            break;
        }
    }
}

fn read_varint<R: Read>(r: &mut R) -> std::io::Result<i32> {
    let mut num = 0i32;
    let mut shift = 0;
    loop {
        let mut b = [0u8; 1];
        r.read_exact(&mut b)?;
        num |= ((b[0] & 0x7f) as i32) << shift;
        if b[0] & 0x80 == 0 {
            break;
        }
        shift += 7;
        if shift >= 35 {
            break;
        }
    }
    Ok(num)
}

// The MOTD is either a plain string or a chat component {text, extra:[...]}.
fn motd_text(v: &serde_json::Value) -> String {
    if let Some(s) = v.as_str() {
        return s.to_string();
    }
    let mut out = String::new();
    if let Some(t) = v["text"].as_str() {
        out.push_str(t);
    }
    if let Some(arr) = v["extra"].as_array() {
        for e in arr {
            out.push_str(&motd_text(e));
        }
    }
    // Strip legacy formatting codes (section sign plus one character).
    out.chars()
        .collect::<Vec<_>>()
        .split(|c| *c == '§')
        .enumerate()
        .map(|(i, part)| if i == 0 { part.iter().collect::<String>() } else { part.iter().skip(1).collect::<String>() })
        .collect::<Vec<_>>()
        .join("")
}

const LOCAL_REFUSED: &str = "локальные и домашние адреса лаунчер не проверяет";

/// A bracketed IPv6 literal has to be split before the last colon is taken for
/// a port, otherwise `[::1]:25565` and `::1` both end up as garbage hosts.
fn split_host_port(addr: &str) -> (String, u16) {
    if let Some((host, tail)) = addr.strip_prefix('[').and_then(|rest| rest.split_once(']')) {
        let port = tail.strip_prefix(':').and_then(|p| p.parse().ok()).unwrap_or(25565);
        return (host.to_string(), port);
    }
    match addr.rsplit_once(':') {
        Some((h, p)) if !h.contains(':') => (h.to_string(), p.parse().unwrap_or(25565)),
        _ => (addr.to_string(), 25565),
    }
}

const SRV_WAIT: Duration = Duration::from_secs(3);

fn srv_name(addr: &str) -> Option<String> {
    let (host, port) = split_host_port(addr);
    let explicit_port = port != 25565 || addr.ends_with(":25565");
    if explicit_port || host.is_empty() || host.parse::<std::net::IpAddr>().is_ok() {
        return None;
    }
    Some(format!("_minecraft._tcp.{}", host.trim_end_matches('.')))
}

/// The address the game itself would connect to: a name without a port is
/// looked up as `_minecraft._tcp.<name>` first, because its A record often
/// points at the website instead of the game server. Any lookup failure keeps
/// the address as given, as the game does.
pub async fn resolve_srv(addr: &str) -> String {
    use hickory_resolver::TokioResolver;
    static RESOLVER: std::sync::OnceLock<Option<TokioResolver>> = std::sync::OnceLock::new();
    let Some(name) = srv_name(addr) else { return addr.to_string() };
    let resolver = RESOLVER.get_or_init(|| TokioResolver::builder_tokio().map(|b| b.build()).ok());
    let Some(resolver) = resolver else { return addr.to_string() };
    let found = match tokio::time::timeout(SRV_WAIT, resolver.srv_lookup(name)).await {
        Ok(Ok(found)) => found,
        _ => return addr.to_string(),
    };
    found
        .iter()
        .min_by_key(|r| r.priority())
        .map(|r| (r.target().to_utf8().trim_end_matches('.').to_string(), r.port()))
        .filter(|(target, port)| !target.is_empty() && *port != 0)
        .map(|(target, port)| format!("{target}:{port}"))
        .unwrap_or_else(|| addr.to_string())
}

pub fn ping(addr: &str) -> Result<PingResult, String> {
    let (host, port) = split_host_port(addr);
    // The webview picks the address, so without this the command is a probe for
    // the local machine, the LAN and cloud metadata. The literal host is judged
    // before any resolution, so a machine without IPv6 still refuses `::1`
    // instead of failing with a lookup error.
    if host_is_local(&host) {
        return Err(LOCAL_REFUSED.into());
    }
    let sock = (host.as_str(), port)
        .to_socket_addrs()
        .map_err(|e| e.to_string())?
        .next()
        .ok_or("не удалось разрешить адрес")?;
    // The address a name resolved to is judged too, so DNS rebinding gains
    // nothing.
    if host_is_local(&sock.ip().to_string()) {
        return Err(LOCAL_REFUSED.into());
    }
    let start = std::time::Instant::now();
    // The only network connection in this file: TCP to a server you added to the list yourself.
    let mut s = TcpStream::connect_timeout(&sock, Duration::from_secs(4)).map_err(|e| e.to_string())?;
    let connect_ms = start.elapsed().as_millis() as u64;
    s.set_read_timeout(Some(Duration::from_secs(4))).ok();
    s.set_write_timeout(Some(Duration::from_secs(4))).ok();

    // Handshake (next state = 1 = status)
    let mut data = Vec::new();
    write_varint(&mut data, 0x00);
    write_varint(&mut data, -1);
    write_varint(&mut data, host.len() as i32);
    data.extend_from_slice(host.as_bytes());
    data.extend_from_slice(&port.to_be_bytes());
    write_varint(&mut data, 1);
    let mut pkt = Vec::new();
    write_varint(&mut pkt, data.len() as i32);
    pkt.extend_from_slice(&data);
    s.write_all(&pkt).map_err(|e| e.to_string())?;

    // Status request: empty packet 0x00.
    let mut req = Vec::new();
    write_varint(&mut req, 0x00);
    let mut pkt2 = Vec::new();
    write_varint(&mut pkt2, req.len() as i32);
    pkt2.extend_from_slice(&req);
    s.write_all(&pkt2).map_err(|e| e.to_string())?;

    // Response: packet length, packet id, JSON length, JSON.
    let _len = read_varint(&mut s).map_err(|e| e.to_string())?;
    let _pid = read_varint(&mut s).map_err(|e| e.to_string())?;
    let jlen = read_varint(&mut s).map_err(|e| e.to_string())? as usize;
    if jlen == 0 || jlen > 2_000_000 {
        return Err("некорректный ответ".into());
    }
    let mut json = vec![0u8; jlen];
    s.read_exact(&mut json).map_err(|e| e.to_string())?;
    // The delay a player feels is one round trip. Connect + status + the JSON with its favicon is two
    // round trips and a download: from Yerevan to Moscow that read 336 ms for a 97 ms server and every
    // room showed one red bar (15.12.2026). The ping packet the game itself sends measures it; a server
    // that closes after the status falls back to the TCP connect, also one round trip.
    let ms = pong_rtt(&mut s).unwrap_or(connect_ms);
    let v: serde_json::Value = serde_json::from_slice(&json).map_err(|e| e.to_string())?;
    Ok(PingResult {
        online: v["players"]["online"].as_i64().unwrap_or(0),
        max: v["players"]["max"].as_i64().unwrap_or(0),
        version: v["version"]["name"].as_str().unwrap_or("").to_string(),
        motd: motd_text(&v["description"]),
        favicon: v["favicon"].as_str().map(|s| s.to_string()),
        ms,
        sample: sample_names(&v["players"]),
    })
}

/// One round trip of the status protocol's ping packet (0x01 with a payload the server echoes).
fn pong_rtt<S: Read + Write>(s: &mut S) -> Option<u64> {
    let payload: i64 = 0x4d_49_4c_4c_49_44_41;
    let mut body = Vec::new();
    write_varint(&mut body, 0x01);
    body.extend_from_slice(&payload.to_be_bytes());
    let mut pkt = Vec::new();
    write_varint(&mut pkt, body.len() as i32);
    pkt.extend_from_slice(&body);
    let sent = std::time::Instant::now();
    s.write_all(&pkt).ok()?;
    let _len = read_varint(s).ok()?;
    let pid = read_varint(s).ok()?;
    let mut echo = [0u8; 8];
    s.read_exact(&mut echo).ok()?;
    (pid == 0x01 && i64::from_be_bytes(echo) == payload).then(|| sent.elapsed().as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A pong that echoes the payload is one round trip; anything else falls back.
    #[test]
    fn pong_is_measured_only_when_the_server_echoes_it() {
        struct Echo { out: Vec<u8>, inp: std::io::Cursor<Vec<u8>> }
        impl Read for Echo { fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> { self.inp.read(b) } }
        impl Write for Echo { fn write(&mut self, b: &[u8]) -> std::io::Result<usize> { self.out.extend_from_slice(b); Ok(b.len()) } fn flush(&mut self) -> std::io::Result<()> { Ok(()) } }
        let payload: i64 = 0x4d_49_4c_4c_49_44_41;
        let mut good = Vec::new();
        write_varint(&mut good, 9);
        write_varint(&mut good, 0x01);
        good.extend_from_slice(&payload.to_be_bytes());
        let mut s = Echo { out: Vec::new(), inp: std::io::Cursor::new(good) };
        assert!(pong_rtt(&mut s).is_some());
        assert_eq!(s.out[1], 0x01, "the request is the ping packet");
        let mut wrong = Vec::new();
        write_varint(&mut wrong, 9);
        write_varint(&mut wrong, 0x01);
        wrong.extend_from_slice(&7i64.to_be_bytes());
        assert!(pong_rtt(&mut Echo { out: Vec::new(), inp: std::io::Cursor::new(wrong) }).is_none());
        assert!(pong_rtt(&mut Echo { out: Vec::new(), inp: std::io::Cursor::new(Vec::new()) }).is_none());
    }

    /// address -> verdict. The webview reaches this command directly, so a ping
    /// must never turn into a port scan of the user's machine or LAN.
    #[test]
    fn srv_is_looked_up_only_for_a_bare_name() {
        let cases = [
            ("mcru.me", Some("_minecraft._tcp.mcru.me"), "a bare name is how players type a server that lives behind SRV"),
            ("Play.Example.org.", Some("_minecraft._tcp.Play.Example.org"), "a trailing root dot must not double into the query"),
            ("mcru.me:25565", None, "an explicit port means the player already chose the endpoint"),
            ("mcru.me:25577", None, "a non-default port bypasses SRV in the game too"),
            ("203.0.113.40", None, "an IP literal has no SRV record to look up"),
            ("[2001:db8::1]:25565", None, "an IPv6 literal must not be turned into a DNS name"),
        ];
        for (addr, want, why) in cases {
            assert_eq!(srv_name(addr).as_deref(), want, "{addr}: {why}");
        }
    }

    #[test]
    fn local_targets_are_refused_before_any_connect() {
        let cases = [
            ("127.0.0.1:22", "loopback exposes services bound to the user's machine"),
            ("localhost:8080", "loopback by name is the same target"),
            ("192.168.1.1:80", "private ranges expose the user's router"),
            ("169.254.169.254:80", "link-local is where cloud metadata lives"),
            ("[::1]:25565", "IPv6 loopback must be refused too"),
            ("::1", "a bare IPv6 literal must not be mangled into a port"),
            ("[fd00::1]:25565", "unique local IPv6 is the user's own network"),
        ];
        for (addr, why) in cases {
            let err = match ping(addr) {
                Ok(_) => panic!("{addr} was pinged instead of refused: {why}"),
                Err(e) => e,
            };
            assert!(
                err.contains("локальные"),
                "{addr} failed with «{err}» instead of the local-address refusal: {why}",
            );
        }
    }
}
