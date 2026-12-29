// Commands for "replay" (recording the last seconds of the game): settings, clip list, delete, show in folder.
use crate::engine::rewind::{self, ClipFile, RewindSettings, RewindState};

#[tauri::command]
pub async fn rewind_state() -> Result<RewindState, String> {
    super::blocking(rewind::state).await
}

#[tauri::command]
pub async fn rewind_set_settings(app: tauri::AppHandle, settings: RewindSettings) -> Result<RewindState, String> {
    super::blocking(move || rewind::save_settings(&app, settings)).await?
}

#[tauri::command]
pub async fn rewind_change_folder(app: tauri::AppHandle, reset: bool) -> Result<Option<RewindState>, String> {
    use crate::engine::core::{dialog, pick_folder, ui};
    if !rewind::supported() {
        return Err("Клипы пока работают только на Windows".into());
    }
    let parent = if reset {
        None
    } else {
        let title = format!("{} — Millida Clips", ui("Куда сохранить"));
        let Some(dir) = pick_folder(dialog().set_title(title)).await else { return Ok(None) };
        Some(dir)
    };
    super::blocking(move || rewind::change_folder(&app, parent)).await?.map(Some)
}

/// Clips are the only files outside the launcher's folders the webview plays,
/// and the grant is per file, the same as for screenshots.
#[tauri::command]
pub async fn rewind_clips(app: tauri::AppHandle) -> Result<Vec<ClipFile>, String> {
    use tauri::Manager;
    let clips = super::blocking(rewind::list_clips).await??;
    let scope = app.asset_protocol_scope();
    for clip in &clips {
        let _ = scope.allow_file(&clip.path);
    }
    Ok(clips)
}

#[tauri::command]
pub async fn rewind_delete_clip(name: String, folder_id: String) -> Result<(), String> {
    super::blocking(move || rewind::delete_clip(&name, &folder_id)).await?
}

#[tauri::command]
pub async fn rewind_open_folder() -> Result<(), String> {
    super::blocking(rewind::open_folder).await?
}

#[tauri::command]
pub async fn rewind_reveal_clip(name: String, folder_id: String) -> Result<(), String> {
    let path = super::blocking(move || rewind::clip_path(&name, &folder_id)).await??;
    crate::engine::reveal_in_folder(&path)
}
