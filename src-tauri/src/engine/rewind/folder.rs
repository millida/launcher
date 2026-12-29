//! The native picker alone chooses a parent. Keep it separate from recording
//! settings so neither a stale settings update nor IPC can supply a disk path.
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use crate::engine::core::{data_dir, sha256_hex, write_json_atomic};

pub const NAME: &str = "Millida Clips";
pub const UNAVAILABLE: &str = "Папка клипов недоступна. Проверь диск и права на запись.";

fn preference() -> PathBuf {
    data_dir().join("rewind-folder.json")
}

fn default_parent() -> PathBuf {
    dirs::video_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Videos")))
        .unwrap_or_else(std::env::temp_dir)
}

pub struct Folder {
    pub path: PathBuf,
    pub custom: bool,
}

// A junction is not necessarily reported as a symlink on Windows.
pub fn linked(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const REPARSE_POINT: u32 = 0x400;
        if meta.file_attributes() & REPARSE_POINT != 0 {
            return true;
        }
    }
    meta.is_symlink()
}

impl Folder {
    fn new(parent: Option<PathBuf>) -> Self {
        Self { custom: parent.is_some(), path: parent.unwrap_or_else(default_parent).join(NAME) }
    }

    fn load(file: &Path) -> Result<Self, String> {
        let parent: Option<PathBuf> = match fs::read(file) {
            Ok(raw) => serde_json::from_slice(&raw).map_err(|_| UNAVAILABLE)?,
            Err(e) if e.kind() == ErrorKind::NotFound => None,
            Err(_) => return Err(UNAVAILABLE.into()),
        };
        if parent.as_ref().is_some_and(|p| !p.is_absolute()) {
            return Err(UNAVAILABLE.into());
        }
        Ok(Self::new(parent))
    }

    pub fn current() -> Result<Self, String> {
        Self::load(&preference())
    }

    // Only the picker creates a custom directory. Never recreate a missing
    // mount point, or silently redirect an offline drive to the system disk.
    pub fn check(&self) -> Result<(), String> {
        if self.custom && !fs::symlink_metadata(&self.path).is_ok_and(|m| m.is_dir() && !linked(&m)) {
            return Err(UNAVAILABLE.into());
        }
        Ok(())
    }

    pub fn id(&self) -> String {
        sha256_hex(self.path.as_os_str().as_encoded_bytes())
    }

    pub fn for_clip(self, id: &str) -> Result<Self, String> {
        if self.id() != id {
            return Err("Папка клипов изменилась. Выбери клип заново.".into());
        }
        self.check()?;
        Ok(self)
    }
}

pub fn change(picked: Option<PathBuf>) -> Result<(), String> {
    store(&preference(), picked)
}

fn store(file: &Path, picked: Option<PathBuf>) -> Result<(), String> {
    let parent = picked
        .map(|mut p| {
            if p.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(NAME)) {
                p.pop();
            }
            p
        })
        .filter(|p| *p != default_parent());
    let folder = Folder::new(parent.clone());
    if let Some(dir) = &parent {
        if !dir.is_absolute() || !dir.is_dir() {
            return Err(UNAVAILABLE.into());
        }
        match fs::create_dir(&folder.path) {
            Err(e) if e.kind() != ErrorKind::AlreadyExists => return Err(UNAVAILABLE.into()),
            _ => {}
        }
        folder.check()?;
    } else {
        fs::create_dir_all(&folder.path).map_err(|_| UNAVAILABLE)?;
    }
    let probe = folder.path.join(format!(".millida-write-{}-{}", std::process::id(), chrono::Utc::now().timestamp_micros()));
    let mut probe_file = fs::File::create_new(&probe).map_err(|_| UNAVAILABLE)?;
    let written = probe_file.write_all(b"ok").and_then(|_| probe_file.sync_all());
    drop(probe_file);
    fs::remove_file(probe).map_err(|_| UNAVAILABLE)?;
    written.map_err(|_| UNAVAILABLE)?;
    write_json_atomic(file, &parent).map_err(|e| format!("Не удалось сохранить настройки клипов: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switching_only_changes_the_preference() {
        let root = std::env::temp_dir().join(format!("millida-rewind-{}-{}", std::process::id(), chrono::Utc::now().timestamp_micros()));
        fs::create_dir(&root).unwrap();
        let file = root.join("choice.json");
        assert!(!Folder::load(&file).unwrap().custom);
        let first = root.join("first");
        let second = root.join("second");
        fs::create_dir(&first).unwrap();
        fs::create_dir(&second).unwrap();
        store(&file, Some(first.clone())).unwrap();
        let original = Folder::load(&file).unwrap();
        assert_eq!(original.path, first.join(NAME));
        assert!(original.custom);
        let old_clip = original.path.join("clip.mp4");
        fs::write(&old_clip, b"old").unwrap();
        store(&file, Some(original.path.clone())).unwrap();
        assert_eq!(Folder::load(&file).unwrap().path, original.path);
        assert!(!original.path.join(NAME).exists());

        fs::write(second.join(NAME), b"not a folder").unwrap();
        assert!(store(&file, Some(second.clone())).is_err());
        assert_eq!(Folder::load(&file).unwrap().id(), original.id());
        fs::remove_file(second.join(NAME)).unwrap();
        store(&file, Some(second.clone())).unwrap();
        assert!(Folder::load(&file).unwrap().for_clip(&original.id()).is_err());
        fs::remove_dir(second.join(NAME)).unwrap();
        assert!(Folder::load(&file).unwrap().check().is_err());
        assert_eq!(fs::read(old_clip).unwrap(), b"old");
        write_json_atomic(&file, &None::<PathBuf>).unwrap();
        assert!(!Folder::load(&file).unwrap().custom);
        fs::remove_dir_all(root).unwrap();
    }
}
