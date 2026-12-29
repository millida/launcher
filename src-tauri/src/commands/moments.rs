// Публикация момента: файл клипа читает и заливает ядро, а не окно. Подписанная ссылка хранилища
// не отдаёт окну заголовков CORS, а из ядра они не нужны; заодно окно не держит 50 МБ в памяти.
use crate::engine::rewind;
use sha2::{Digest, Sha256};
use tauri::Emitter;

/// Предел службы (`MOMENT_MAX_BYTES` в millida-services).
const MAX_BYTES: u64 = 50 * 1024 * 1024;

#[derive(serde::Serialize)]
pub struct MomentFile {
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Clone, serde::Serialize)]
struct Progress {
    loaded: u64,
    total: u64,
}

/// Размер и sha256 клипа для `POST /moments/uploads`.
#[tauri::command]
pub async fn moment_prepare(name: String, folder_id: String) -> Result<MomentFile, String> {
    super::blocking(move || {
        let path = rewind::clip_path(&name, &folder_id)?;
        let data = std::fs::read(&path).map_err(|e| format!("Не удалось прочитать клип: {}", e))?;
        if data.len() as u64 > MAX_BYTES {
            return Err("Клип больше 50 МБ".to_string());
        }
        let mut hash = Sha256::new();
        hash.update(&data);
        Ok(MomentFile { bytes: data.len() as u64, sha256: format!("{:x}", hash.finalize()) })
    })
    .await?
}

/// Заливает клип по подписанной ссылке `PUT`; ход загрузки уходит событием `moment-upload` `{loaded, total}`.
#[tauri::command]
pub async fn moment_put(app: tauri::AppHandle, name: String, folder_id: String, url: String, content_type: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Ссылка заливки должна быть https".to_string());
    }
    let path = super::blocking(move || rewind::clip_path(&name, &folder_id)).await??;
    let data = tokio::fs::read(&path).await.map_err(|e| format!("Не удалось прочитать клип: {}", e))?;
    let total = data.len() as u64;
    if total > MAX_BYTES {
        return Err("Клип больше 50 МБ".to_string());
    }
    let chunks: Vec<Vec<u8>> = data.chunks(256 * 1024).map(|c| c.to_vec()).collect();
    let mut sent = 0u64;
    let handle = app.clone();
    let stream = futures::stream::iter(chunks.into_iter().map(move |chunk| {
        sent += chunk.len() as u64;
        let _ = handle.emit("moment-upload", Progress { loaded: sent, total });
        Ok::<Vec<u8>, std::io::Error>(chunk)
    }));
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .put(&url)
        .header("Content-Type", content_type)
        .header("Content-Length", total)
        .body(reqwest::Body::wrap_stream(stream))
        .send()
        .await
        .map_err(|e| format!("Не удалось залить клип: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Хранилище ответило {}", resp.status().as_u16()));
    }
    Ok(())
}
