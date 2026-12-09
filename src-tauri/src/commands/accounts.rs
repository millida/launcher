// UI commands about accounts: Discord status, Microsoft and Ely.by login, skins and capes.
// The launcher never sees the password: login uses a code on the Microsoft or Ely.by site. Tokens are not given to the UI, they come from secrets.rs.
use crate::{discord, engine};

/// Discord's socket lives on its own thread: a client that accepts the pipe and
/// then answers nothing used to freeze the window, because a synchronous
/// command runs on the main thread.
#[tauri::command]
pub async fn discord_presence(
    details: String,
    state: String,
    playing: bool,
    large_image: Option<String>,
    large_text: Option<String>,
    join_url: Option<String>,
    profile_slug: Option<String>,
) -> discord::DiscordStatus {
    discord::set_activity(discord::Presence {
        details,
        state,
        playing,
        large_image: large_image.unwrap_or_default(),
        large_text: large_text.unwrap_or_default(),
        join_url: join_url.unwrap_or_default(),
        profile_slug: profile_slug.unwrap_or_default(),
    })
    .await;
    discord::status()
}

#[tauri::command]
pub fn discord_status() -> discord::DiscordStatus { discord::status() }

#[tauri::command]
pub async fn discord_reconnect() -> discord::DiscordStatus {
    discord::reconnect().await;
    discord::status()
}

#[tauri::command]
pub async fn discord_clear() { discord::clear().await; }

#[tauri::command]
pub async fn ms_device_start() -> Result<serde_json::Value, String> { engine::ms_device_start().await }

#[tauri::command]
pub async fn ms_device_poll(device_code: String) -> Result<serde_json::Value, String> {
    engine::ms_login_poll(device_code).await
}

/// Binds the finished Microsoft login to the account row the frontend created.
#[tauri::command(async)]
pub fn ms_session_commit(device_code: String, account_id: String) -> Result<(), String> {
    engine::ms_login_commit(&device_code, &account_id)
}

#[tauri::command]
pub async fn ms_session_refresh(account_id: String) -> Result<serde_json::Value, String> {
    engine::ms_session_refresh(&account_id).await
}

#[tauri::command]
pub async fn ms_session_validate(account_id: String) -> Result<serde_json::Value, String> {
    engine::ms_session_validate(&account_id).await
}

#[tauri::command(async)]
pub fn ms_session_forget(account_id: String) -> Result<(), String> {
    engine::ms_forget(&account_id)
}

/// The account list the core keeps (accounts.json); None until the window has handed its list over once.
#[tauri::command(async)]
pub fn accounts_load() -> Option<engine::AccountBook> {
    engine::accounts_book()
}

/// The window's list goes to the core after every change. Rows are cut down to the whitelist there: no token, no face.
#[tauri::command(async)]
pub fn accounts_sync(accounts: Vec<serde_json::Value>, active: String) -> Result<(), String> {
    engine::accounts_replace(accounts, &active).map(|_| ())
}

#[tauri::command]
pub async fn mc_textures(query: String) -> Result<serde_json::Value, String> { engine::mc_textures(query).await }

// The Microsoft token comes from the protected storage and goes only to Microsoft/Mojang requests (profile, cape, skin).
fn licensed_token(account_id: &str) -> Result<String, String> {
    engine::mc_token(account_id).ok_or_else(|| "вход по лицензии Microsoft устарел".to_string())
}

#[tauri::command]
pub async fn ms_profile(account_id: String) -> Result<serde_json::Value, String> {
    engine::ms_profile(licensed_token(&account_id)?).await
}

#[tauri::command]
pub async fn ms_set_cape(account_id: String, cape_id: String) -> Result<serde_json::Value, String> {
    engine::ms_set_cape(licensed_token(&account_id)?, cape_id).await
}

#[tauri::command]
pub async fn ms_upload_skin(account_id: String, png_base64: String, slim: bool) -> Result<serde_json::Value, String> {
    engine::ms_upload_skin_png(licensed_token(&account_id)?, png_base64, slim).await
}

#[tauri::command]
pub async fn ms_reset_skin(account_id: String) -> Result<serde_json::Value, String> {
    engine::ms_reset_skin(licensed_token(&account_id)?).await
}

#[derive(serde::Serialize)]
pub struct SessionStatus {
    pub millida: bool,
    pub accounts: std::collections::HashMap<String, bool>,
}

/// The only session fact the webview gets: which sessions are stored.
#[tauri::command(async)]
pub fn session_status(account_ids: Vec<String>) -> Result<SessionStatus, String> {
    let (millida, accounts) = engine::session_presence(&account_ids)?;
    Ok(SessionStatus { millida, accounts })
}

/// Whether our API answers, for playing without signing in while it is down: no token is sent.
#[tauri::command]
pub async fn api_reachability() -> engine::Reachability {
    engine::api_reachability().await
}

#[tauri::command]
pub async fn millida_login_poll(device_code: String) -> Result<serde_json::Value, String> {
    engine::millida_login_poll(device_code).await
}

#[tauri::command(async)]
pub fn millida_logout() -> Result<(), String> {
    engine::millida_sign_out()
}

#[tauri::command]
pub async fn millida_api(
    path: String,
    method: String,
    body: Option<serde_json::Value>,
    market: Option<String>,
    lang: Option<String>,
    tz: Option<String>,
) -> Result<serde_json::Value, String> {
    if !engine::webview_path_allowed(&path) {
        return Err("bad path".into());
    }
    let market = engine::market_header(market.as_deref())?;
    let lang = engine::lang_header(lang.as_deref())?;
    let zone = engine::tz_header(tz.as_deref());
    engine::millida_api_auth_in(path, method, body, market, lang, zone).await
}

/// Raw-body upload for the website hosting screens (files, resource pack). The webview sends the bytes as
/// the invoke body and names the target in headers (`x-path`, `x-method`, `x-upload-id`); the token is
/// added here, and only the hosting upload routes pass `upload_route_allowed`. Progress goes out as the
/// `remote-upload-progress` event `{ id, sent, total }`.
#[tauri::command]
pub async fn millida_upload_raw(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<serde_json::Value, String> {
    use tauri::Emitter;
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
    let path = header("x-path");
    let method = header("x-method").to_uppercase();
    let id = header("x-upload-id");
    if id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("bad path".into());
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("bad body".into());
    };
    if !engine::upload_route_allowed(&path, &method) {
        return Err("bad path".into());
    }
    let total = bytes.len() as u64;
    let data = std::sync::Arc::new(bytes.to_vec());
    let last = std::sync::atomic::AtomicU64::new(0);
    let progress: std::sync::Arc<dyn Fn(u64) + Send + Sync> = std::sync::Arc::new(move |sent| {
        use std::sync::atomic::Ordering;
        let before = last.load(Ordering::Relaxed);
        if sent == total || sent >= before + 256 * 1024 {
            last.store(sent, Ordering::Relaxed);
            let _ = app.emit("remote-upload-progress", serde_json::json!({ "id": id, "sent": sent, "total": total }));
        }
    });
    engine::millida_upload_raw_auth(path, method, data, progress).await
}

#[tauri::command(async)]
pub fn set_local_skin(skin: Option<String>, cape: Option<String>, slim: bool) -> Result<(), String> {
    engine::set_local_skin(skin, cape, slim)
}

/// Why the applied skin is not in the game. The webview names the account it
/// shows, never a URL: the address of our own API is the core's to know.
#[tauri::command]
pub async fn skin_diagnose(nick: String, online: bool, kind: Option<String>) -> serde_json::Value {
    engine::skin_diagnose(&nick, online, kind.as_deref() == Some("microsoft")).await
}

#[tauri::command(async)]
pub fn list_textures(kind: String) -> Result<Vec<engine::TextureEntry>, String> {
    engine::list_textures(&kind)
}

#[tauri::command(async)]
pub fn save_texture(kind: String, name: String, data: String, slim: bool) -> Result<Vec<engine::TextureEntry>, String> {
    engine::save_texture(&kind, &name, &data, slim)
}

#[tauri::command]
pub async fn fetch_texture(url: String) -> Result<String, String> {
    engine::fetch_texture(url).await
}

#[tauri::command]
pub async fn export_png(name: String, data: String) -> Result<Option<String>, String> {
    let bytes = engine::png_bytes(&data)?;
    let suggested = engine::file_stem(&name) + ".png";
    let dest = engine::save_file(engine::dialog().set_file_name(&suggested).set_title(crate::engine::ui("Куда сохранить"))).await;
    let Some(dest) = dest else { return Ok(None) };

    std::fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    Ok(Some(dest.to_string_lossy().to_string()))
}

#[tauri::command(async)]
pub fn delete_texture(kind: String, file: String) -> Result<Vec<engine::TextureEntry>, String> {
    engine::delete_texture(&kind, &file)
}

#[tauri::command(async)]
pub fn set_texture_slim(kind: String, file: String, slim: bool, manual: bool) -> Result<Vec<engine::TextureEntry>, String> {
    engine::set_texture_slim(&kind, &file, slim, manual)
}

#[tauri::command(async)]
pub fn rename_texture(kind: String, file: String, name: String) -> Result<Vec<engine::TextureEntry>, String> {
    engine::rename_texture(&kind, &file, &name)
}

#[tauri::command]
pub async fn head_avatar(nick: String, size: Option<u32>) -> Result<String, String> {
    engine::head_avatar(nick, size).await
}
