use crate::engine;

#[tauri::command]
pub async fn bedrock_state() -> Result<engine::BedrockState, String> {
    super::blocking(engine::bedrock_state).await
}

#[tauri::command]
pub async fn bedrock_launch() -> Result<(), String> {
    super::blocking(engine::bedrock_launch).await?
}

#[tauri::command]
pub async fn bedrock_join(host: String, port: u16) -> Result<(), String> {
    super::blocking(move || engine::bedrock_join(&host, port)).await?
}

#[tauri::command]
pub async fn bedrock_ownership(account_id: String) -> Result<engine::BedrockOwnership, String> {
    engine::bedrock_ownership(&account_id).await
}

#[tauri::command]
pub async fn bedrock_install(app: tauri::AppHandle) -> Result<engine::BedrockInstall, String> {
    engine::bedrock_install(app).await
}
