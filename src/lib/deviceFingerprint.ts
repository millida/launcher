import { installId } from './telemetry'

/**
 * Отпечаток для бесплатного тарифа хостинга: `fingerprint` в `POST /hosting/servers`, как у сайта (32 hex).
 * Сайт строит его из экрана и видеокарты браузера, лаунчер — из своего стабильного идентификатора установки.
 * Он нужен бэкенду, чтобы видеть серии бесплатных серверов с одной машины; на платных тарифах не отправляется.
 */
export async function deviceFingerprint(): Promise<string | undefined> {
  try {
    const data = new TextEncoder().encode('millida-launcher|' + installId())
    const digest = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32)
  } catch {
    return undefined
  }
}
