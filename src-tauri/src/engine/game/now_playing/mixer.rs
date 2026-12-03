// Windows: the volume of the player app in the system mixer (its WASAPI audio session), found by the player's process name. Read and changed only on the mod's request from the local socket.
use super::protocol::MAX_VOLUME;
use windows::core::{Interface, PWSTR};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::Media::Audio::{
    eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
    ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};

const MAX_PATH_CHARS: usize = 1024;

struct Channel {
    volume: ISimpleAudioVolume,
    active: bool,
}

/// The player's level 0-100: the session that is sounding now, else the first one found.
pub(super) fn level(app_id: &str) -> Option<u8> {
    let found = channels(app_id).ok()?;
    let chosen = found.iter().find(|c| c.active).or(found.first())?;
    unsafe { chosen.volume.GetMasterVolume() }.ok().map(percent)
}

/// Every session of the player gets the level: a browser plays through several processes.
pub(super) fn set_level(app_id: &str, level: u8) {
    let scalar = f32::from(level.min(MAX_VOLUME)) / f32::from(MAX_VOLUME);
    for channel in channels(app_id).unwrap_or_default() {
        let _ = unsafe { channel.volume.SetMasterVolume(scalar, std::ptr::null()) };
    }
}

fn percent(scalar: f32) -> u8 {
    if !scalar.is_finite() {
        return 0;
    }
    (scalar.clamp(0.0, 1.0) * f32::from(MAX_VOLUME)).round() as u8
}

fn channels(app_id: &str) -> windows::core::Result<Vec<Channel>> {
    let mut found = Vec::new();
    if stem(app_id).is_empty() {
        return Ok(found);
    }
    let devices: IMMDeviceEnumerator = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)? };
    let endpoints = unsafe { devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)? };
    let device_count = unsafe { endpoints.GetCount()? };
    for d in 0..device_count {
        let Ok(device) = (unsafe { endpoints.Item(d) }) else { continue };
        let Ok(manager) = (unsafe { device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) }) else { continue };
        let Ok(sessions) = (unsafe { manager.GetSessionEnumerator() }) else { continue };
        let session_count = unsafe { sessions.GetCount() }.unwrap_or(0);
        for s in 0..session_count {
            let Ok(control) = (unsafe { sessions.GetSession(s) }) else { continue };
            let Ok(control) = control.cast::<IAudioSessionControl2>() else { continue };
            let pid = unsafe { control.GetProcessId() }.unwrap_or(0);
            if pid == 0 {
                continue;
            }
            let Some(image) = image_path(pid) else { continue };
            if !same_app(app_id, &image) {
                continue;
            }
            let Ok(volume) = control.cast::<ISimpleAudioVolume>() else { continue };
            let active = unsafe { control.GetState() }.is_ok_and(|state| state == AudioSessionStateActive);
            found.push(Channel { volume, active });
        }
    }
    Ok(found)
}

fn image_path(pid: u32) -> Option<String> {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let mut buffer = [0u16; MAX_PATH_CHARS];
    let mut size = buffer.len() as u32;
    let read = unsafe { QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut size) };
    let _ = unsafe { CloseHandle(process) };
    read.ok()?;
    let length = (size as usize).min(buffer.len());
    Some(String::from_utf16_lossy(&buffer[..length]))
}

fn stem(path: &str) -> String {
    let tail = path.rsplit(['\\', '/', '!']).next().unwrap_or(path).trim().to_lowercase();
    tail.strip_suffix(".exe").map(str::to_string).unwrap_or(tail)
}

/// SMTC names a player by its AppUserModelID: the exe for desktop apps ("Spotify.exe",
/// "Chrome", "MSEdge"), "Family_hash!App" for Store apps, whose exe lives under the
/// package folder in WindowsApps and may be named unlike the app.
pub(super) fn same_app(app_id: &str, image_path: &str) -> bool {
    let want = stem(app_id);
    if want.is_empty() {
        return false;
    }
    if stem(image_path) == want {
        return true;
    }
    let Some((family, _)) = app_id.split_once('!') else { return false };
    let Some((package, _)) = family.split_once('_') else { return false };
    let package = package.trim().to_lowercase();
    !package.is_empty() && image_path.to_lowercase().contains(&format!("\\windowsapps\\{package}_"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn players_are_matched_to_their_process() {
        let cases = [
            ("Spotify.exe", "C:\\Users\\me\\AppData\\Roaming\\Spotify\\Spotify.exe", true, "a desktop player by its exe"),
            ("Chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", true, "a browser names itself without .exe"),
            ("MSEdge", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", true, "case does not matter"),
            ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "C:\\Program Files\\WindowsApps\\SpotifyAB.SpotifyMusic_1.2.3.0_x64__zpdnekdrzrea0\\Spotify.exe", true, "a Store app by its app name"),
            ("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic", "C:\\Program Files\\WindowsApps\\Microsoft.ZuneMusic_11.2.0.0_x64__8wekyb3d8bbwe\\Music.UI.exe", true, "a Store app whose exe is named otherwise, by its package folder"),
            ("Spotify.exe", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", false, "another app's volume is never touched"),
            ("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic", "C:\\Games\\Microsoft.ZuneMusic_fake\\Music.UI.exe", false, "the package folder counts only inside WindowsApps"),
            ("", "C:\\Windows\\explorer.exe", false, "a session without an id matches nothing"),
        ];
        for (app_id, image, expected, why) in cases {
            assert_eq!(same_app(app_id, image), expected, "{}: {} vs {}", why, app_id, image);
        }
    }

    #[test]
    fn levels_are_whole_percent() {
        let cases = [(0.0, 0), (0.404, 40), (1.0, 100), (1.7, 100), (-0.2, 0), (f32::NAN, 0)];
        for (scalar, expected) in cases {
            assert_eq!(percent(scalar), expected, "mixer scalar {scalar}");
        }
    }
}
