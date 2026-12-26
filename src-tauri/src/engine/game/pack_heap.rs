// The memory a catalogue pack is known to need, counted on our server every night from the launches of
// three weeks: the smallest heap with which about two launches of a hundred run out of it. Refreshed once
// after the launcher starts and kept on disk; until an answer comes the table in tuning.rs stands.
use crate::engine::*;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::RwLock;

const PATH: &str = "/launcher/pack-passports/heap";
const TTL: std::time::Duration = std::time::Duration::from_secs(12 * 60 * 60);
/// What the server counts by; any other number is not from it.
const STEPS: [u32; 5] = [4096, 6144, 8192, 10240, 12288];

static KNOWN: RwLock<Option<HashMap<String, u32>>> = RwLock::new(None);

fn cache() -> std::path::PathBuf {
    data_dir().join("pack-heap.json")
}

fn read(v: &Value) -> HashMap<String, u32> {
    v["heapMb"]
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(slug, mb)| Some((slug.clone(), u32::try_from(mb.as_u64()?).ok().filter(|mb| STEPS.contains(mb))?)))
        .collect()
}

/// The heap in MB, or `None` when the server has not counted this pack yet.
pub(crate) fn known(slug: &str) -> Option<u32> {
    if slug.is_empty() {
        return None;
    }
    if let Some(map) = KNOWN.read().ok()?.as_ref() {
        return map.get(slug).copied();
    }
    let map = std::fs::read(cache()).ok().and_then(|b| serde_json::from_slice(&b).ok()).map(|v| read(&v)).unwrap_or_default();
    let found = map.get(slug).copied();
    if let Ok(mut k) = KNOWN.write() {
        k.get_or_insert(map);
    }
    found
}

/// Asked once after the start. No network and no summary yet change nothing.
pub fn refresh_pack_heap() {
    tauri::async_runtime::spawn(async {
        // Launchers started by the same evening do not ask in the same second.
        tokio::time::sleep(std::time::Duration::from_secs(5) + std::time::Duration::from_secs(15).mul_f64(jitter_unit())).await;
        let Ok(v) = get_json_fresh(&format!("{}{}", MILLIDA_API, PATH), &cache(), TTL).await else { return };
        let map = read(&v);
        if let Ok(mut k) = KNOWN.write() {
            *k = Some(map);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_steps_of_the_server_are_taken() {
        let v = serde_json::json!({ "updatedAt": "2026-12-25T01:37:00.000Z", "heapMb": { "tlou": 8192, "odd": 999_999, "text": "8192", "minus": -1, "immortal": 4096 } });
        let got = read(&v);
        assert_eq!((got.get("tlou"), got.get("immortal"), got.len()), (Some(&8192), Some(&4096), 2));
        for empty in [serde_json::json!({ "updatedAt": "1970-01-01T00:00:00.000Z", "heapMb": {} }), serde_json::json!({ "message": "Not Found" }), Value::Null] {
            assert!(read(&empty).is_empty(), "no summary yet: the launcher's own table stands");
        }
    }
}
