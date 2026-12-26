// What Windows can still promise to programs: the RAM and the page file together (the commit limit).
//
// «There is insufficient memory for the Java Runtime Environment» is not about the heap: Windows had
// nothing left to promise. December 2026: 6,089 such crashes and 1,998 players in fourteen days, most of
// them on 16 GB with a heap of 4 to 8. Such a machine runs dry when its page file is off or its system
// disk is full, and a bigger heap only brings the end closer.
#[cfg(windows)]
use crate::engine::free_disk_bytes;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct SystemMemory {
    pub ram_mb: u64,
    pub page_file_mb: u64,
    /// What is left to promise right now. Zero when the system does not say.
    pub free_mb: u64,
    pub disk_free_mb: Option<u64>,
}

/// Left by hand at a few hundred megabytes, a page file helps no more than none at all.
const PAGE_FILE_OFF_MB: u64 = 1024;
/// Windows grows its page file while the disk has room for it.
const DISK_FULL_MB: u64 = 4 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Shortage {
    PageFileOff,
    DiskFull { free_gb: u64 },
    /// The page file is there and has room: other programs took the memory.
    Busy,
}

impl SystemMemory {
    #[cfg(windows)]
    pub(crate) fn now() -> SystemMemory {
        use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mb = |bytes: u64| bytes / 1024 / 1024;
        let mut m: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
        m.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        // SAFETY: the structure is ours and carries its own length, as the call requires.
        // Windows system call: how much RAM and page file the computer has (read-only).
        if unsafe { GlobalMemoryStatusEx(&mut m) } == 0 {
            return SystemMemory::default();
        }
        SystemMemory {
            ram_mb: mb(m.ullTotalPhys),
            page_file_mb: mb(m.ullTotalPageFile.saturating_sub(m.ullTotalPhys)),
            free_mb: mb(m.ullAvailPageFile),
            disk_free_mb: free_disk_bytes(std::path::Path::new(&format!("{}\\", system_drive()))).map(mb),
        }
    }

    #[cfg(not(windows))]
    pub(crate) fn now() -> SystemMemory {
        SystemMemory::default()
    }

    pub(crate) fn shortage(&self) -> Shortage {
        match self.disk_free_mb {
            _ if self.ram_mb == 0 => Shortage::Busy,
            _ if self.page_file_mb < PAGE_FILE_OFF_MB => Shortage::PageFileOff,
            Some(free) if free < DISK_FULL_MB => Shortage::DiskFull { free_gb: free / 1024 },
            _ => Shortage::Busy,
        }
    }

    /// Numbers for the statistics, no names of anything.
    pub(crate) fn facts(&self) -> String {
        if self.ram_mb == 0 {
            return String::new();
        }
        let disk = self.disk_free_mb.map_or(String::new(), |d| format!(" disk={d}"));
        format!("ram={} page={} free={}{disk}", self.ram_mb, self.page_file_mb, self.free_mb)
    }
}

fn system_drive() -> String {
    std::env::var("SystemDrive").ok().filter(|d| d.len() == 2 && d.ends_with(':')).unwrap_or_else(|| "C:".into())
}

pub(crate) const PAGE_FILE_REASON: &str = "Компьютеру не хватило памяти: файл подкачки Windows выключен. Включи его кнопкой ниже и перезагрузи компьютер.";

pub(crate) fn disk_full_reason(free_gb: u64) -> String {
    format!("Компьютеру не хватило памяти: на диске {} осталось {} ГБ, и файлу подкачки некуда расти. Освободи место и запусти игру снова.", system_drive(), free_gb)
}

/// The reason to show for a game that Windows left without memory; `None` keeps the general one.
pub(crate) fn reason(m: &SystemMemory) -> Option<String> {
    match m.shortage() {
        Shortage::PageFileOff => Some(PAGE_FILE_REASON.to_string()),
        Shortage::DiskFull { free_gb } => Some(disk_full_reason(free_gb)),
        Shortage::Busy => None,
    }
}

pub(crate) const PAGE_FILE_STEPS: &str = "Вкладка «Дополнительно» → «Изменить» → галочка «Автоматически», затем перезагрузи компьютер";

/// The window of Windows where the page file is switched on. The program is fixed here: the page
/// cannot choose what the system opens.
pub(crate) fn open_page_file_settings() -> Result<(), String> {
    let tool = std::path::Path::new(&std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into())).join("System32").join("SystemPropertiesPerformance.exe");
    if !cfg!(windows) {
        return Err("Файл подкачки настраивается только в Windows".into());
    }
    tauri_plugin_opener::open_path(tool, None::<&str>).map_err(|e| format!("Не удалось открыть настройки Windows: {}", e))
}

/// What the game takes from the system beside its heap: classes, compiled code, the buffers of the
/// driver and of the mods.
const BESIDE_HEAP_MB: u64 = 1536;
const PER_MOD_MB: u64 = 6;

/// The heap Windows can really back at this moment, for a build whose memory the launcher chooses. A
/// third at most is taken off: a heap that does not hold the build ends the game as surely.
pub(crate) fn backed_heap(heap: u32, mods: u32, free_mb: u64) -> u32 {
    if free_mb == 0 {
        return heap;
    }
    let room = free_mb.saturating_sub(BESIDE_HEAP_MB + PER_MOD_MB * u64::from(mods));
    if room >= u64::from(heap) {
        return heap;
    }
    (room as u32).max(heap - heap / 3)
}

/// Windows ran out, not the heap: every such reason (`launch::SYSTEM_MEMORY_REASON` is the general one)
/// says the same before its colon.
pub(crate) fn is_reason(reason: &str) -> bool {
    let head = |r: &str| r.split(':').next().map(str::to_string);
    head(reason) == head(PAGE_FILE_REASON)
}

/// The heap to offer after Windows ran out: a quarter less, in whole gigabytes, while there is
/// something to give back.
pub(crate) fn smaller_heap(heap: u32) -> Option<u32> {
    let less = (heap - heap / 4) / 1024 * 1024;
    (less >= 2048 && less < heap).then_some(less)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pc(ram_gb: u64, page_mb: u64, disk_mb: u64) -> SystemMemory {
        SystemMemory { ram_mb: ram_gb * 1024, page_file_mb: page_mb, free_mb: 900, disk_free_mb: Some(disk_mb) }
    }

    #[test]
    fn the_player_is_told_what_took_the_memory() {
        for (m, want, why) in [
            (pc(16, 0, 90_000), Shortage::PageFileOff, "switched off to «speed Windows up»"),
            (pc(16, 200, 90_000), Shortage::PageFileOff, "a page file of 200 MB is none"),
            (pc(16, 9_000, 1_500), Shortage::DiskFull { free_gb: 1 }, "it cannot grow"),
            (pc(8, 12_000, 90_000), Shortage::Busy, "a browser took the rest"),
            (SystemMemory::default(), Shortage::Busy, "the system did not say"),
        ] {
            assert_eq!(m.shortage(), want, "{why}");
        }
        assert_eq!(pc(16, 0, 90_000).facts(), "ram=16384 page=0 free=900 disk=90000");
        assert_eq!(SystemMemory::default().facts(), "");
        assert!(reason(&pc(8, 12_000, 90_000)).is_none(), "the general words stay");
    }

    #[test]
    fn every_reason_is_known_by_its_first_words_and_offers_less_memory_not_more() {
        for r in [PAGE_FILE_REASON.to_string(), disk_full_reason(1), super::super::launch::SYSTEM_MEMORY_REASON.to_string()] {
            assert!(is_reason(&r), "{r}");
        }
        assert!(!is_reason("Не хватило оперативной памяти. Добавь ОЗУ в настройках сборки."), "a full heap asks for more, not less");
        for (heap, want) in [(8192, Some(6144)), (6144, Some(4096)), (4096, Some(3072)), (3000, Some(2048)), (2048, None), (1024, None)] {
            assert_eq!(smaller_heap(heap), want, "{heap}");
        }
    }

    #[test]
    fn the_heap_is_cut_only_to_what_windows_can_back_and_never_to_less_than_two_thirds() {
        for (heap, mods, free, want, why) in [
            (6144, 100, 20_000, 6144, "plenty"),
            (6144, 100, 0, 6144, "unknown"),
            (6144, 100, 7_200, 5064, "a machine without a page file, half of it taken"),
            (6144, 100, 3_000, 4096, "less than two thirds does not hold the build"),
            (2048, 0, 1_000, 1366, "even an empty build keeps two thirds"),
        ] {
            assert_eq!(backed_heap(heap, mods, free), want, "{why}");
        }
    }
}
