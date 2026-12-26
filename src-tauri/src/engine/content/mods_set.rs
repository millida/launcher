// Which catalogue mods a build starts with, for the statistics: project and version numbers only.
//
// A mod without a number was put in by hand and is only counted: its file name can hold anything. The set
// has a fingerprint, so the launch, the exit and a crash carry sixteen letters instead of the list.
use crate::engine::*;
use serde::Serialize;
use std::collections::HashSet;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModsSet {
    /// First sixteen letters of the SHA-1 of the sorted `source:project:version` lines.
    pub set: String,
    /// `source:project:version`, with `:1` at the end when the launcher itself put the mod in.
    pub items: Vec<String>,
    /// Mods without a project number.
    pub unknown: u32,
    /// `source:project` of the shader pack that is switched on, empty without one.
    pub shader: String,
}

/// Where a project number comes from: `m` Modrinth, `c` CurseForge, `k` our own catalogue.
fn source_of(project_id: &str) -> Option<(char, &str)> {
    let (source, id) = match project_id.strip_prefix("millida:") {
        Some(own) => ('k', own),
        None if !project_id.is_empty() && project_id.bytes().all(|b| b.is_ascii_digit()) => ('c', project_id),
        None => ('m', project_id),
    };
    let sane = !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    sane.then_some((source, id))
}

fn version_of(version_id: &str) -> &str {
    let sane = version_id.len() <= 40 && version_id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'+'));
    if sane { version_id } else { "" }
}

fn describe(files: &[String], content: &[ContentEntry], ours: &HashSet<String>, shader: Option<&str>) -> ModsSet {
    let entry = |kind: &str, file: &str| content.iter().find(|e| e.kind == kind && e.file_name.eq_ignore_ascii_case(file));
    let (mut lines, mut unknown) = (Vec::new(), 0);
    for file in files {
        // Our own mod has no catalogue number, and its version is worth knowing.
        if is_millida_mod_file(file) {
            continue;
        }
        match entry("mod", file).and_then(|e| source_of(&e.project_id).map(|(s, id)| format!("{s}:{id}:{}", version_of(&e.version_id)))) {
            Some(line) => lines.push((line, ours.contains(&file.to_lowercase()))),
            None => unknown += 1,
        }
    }
    lines.sort();
    lines.dedup_by(|a, b| a.0 == b.0);
    let fingerprint = lines.iter().map(|(l, _)| l.as_str()).collect::<Vec<_>>().join("\n");
    use sha1::Digest as _;
    let sum = sha1::Sha1::digest(fingerprint.as_bytes());
    ModsSet {
        set: sum.iter().take(8).map(|b| format!("{b:02x}")).collect(),
        items: lines.into_iter().map(|(l, own)| if own { l + ":1" } else { l }).collect(),
        unknown,
        shader: shader
            .and_then(|file| entry("shader", file))
            .and_then(|e| source_of(&e.project_id))
            .map(|(s, id)| format!("{s}:{id}"))
            .unwrap_or_default(),
    }
}

pub fn mods_set(profile: &str) -> ModsSet {
    let ours = fps_boost_state(profile).mods.iter().map(|f| f.to_lowercase()).collect();
    let files: Vec<String> = enabled_mod_files(profile).into_iter().collect();
    describe(&files, &load_content_manifest(profile), &ours, active_shader(profile).as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(kind: &str, file: &str, project: &str, version: &str) -> ContentEntry {
        serde_json::from_value(serde_json::json!({ "kind": kind, "file_name": file, "project_id": project, "version_id": version })).unwrap()
    }

    #[test]
    fn only_numbers_leave_the_computer_and_the_order_of_files_does_not_matter() {
        let content = [
            entry("mod", "sodium.jar", "AANobbMI", "xyz123"),
            entry("mod", "jei.jar", "238222", "5101366"),
            entry("mod", "cosmetica.jar", "millida:cosmetica", "12"),
            entry("mod", "odd.jar", "../../etc", "1"),
            entry("shader", "BSL.zip", "Q1vvjJYV", "9"),
        ];
        let files: Vec<String> = ["Sodium.jar", "jei.jar", "cosmetica.jar", "odd.jar", "мой мод Вася.jar", "millida-mod-fabric-1.21.11-0.3.35.jar"].iter().map(|s| s.to_string()).collect();
        let ours = HashSet::from(["sodium.jar".to_string()]);
        let got = describe(&files, &content, &ours, Some("BSL.zip"));
        assert_eq!(got.items, ["c:238222:5101366", "k:cosmetica:12", "m:AANobbMI:xyz123:1"]);
        assert_eq!(got.unknown, 2, "a hand-made mod and an entry with a broken number are only counted");
        assert_eq!(got.shader, "m:Q1vvjJYV");
        assert_eq!(got.set.len(), 16);
        let text = serde_json::to_string(&got).unwrap();
        assert!(!text.contains(".jar") && !text.contains("Вася"), "{text}");

        let mut back = files.clone();
        back.reverse();
        let same = describe(&back, &content, &HashSet::new(), None);
        assert_eq!(same.set, got.set, "neither the order, nor who installed a mod, nor the shader change the set");
        assert_ne!(describe(&files[1..], &content, &ours, None).set, got.set, "a mod less is another set");
        assert_eq!(describe(&[], &content, &ours, None).unknown, 0);
    }
}
