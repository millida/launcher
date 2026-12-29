import { api } from './api'
import { micConstraint } from './audioDevices'
import { bytesToBase64 } from './voice'
import type { ChatAttachment } from '../state/friends'
import { t } from '../i18n'

export const CIRCLE_MAX_MS = 60_000
export const CIRCLE_MIN_MS = 700
const MAX_BYTES = 8 * 1024 * 1024
/** Минута при таком потоке — 6,4 МБ: в предел службы укладывается с запасом. */
const VIDEO_BPS = 800_000
const AUDIO_BPS = 48_000
const SIDE = 480
/** Mac пишет MP4, Windows — WebM: служба приводит оба к одному MP4. */
const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']

export interface CircleTake {
  blob: Blob
  durationMs: number
}

export interface CircleRecorder {
  stream: MediaStream
  startedAt: number
  stop: () => Promise<CircleTake>
  cancel: () => void
}

const typeOf = (): string => (typeof MediaRecorder === 'undefined' ? '' : TYPES.find((x) => MediaRecorder.isTypeSupported(x)) || '')

export const canRecordCircle = (): boolean => !!typeOf() && !!navigator.mediaDevices?.getUserMedia

export async function recordCircle(): Promise<CircleRecorder> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: micConstraint(),
    video: { width: { ideal: SIDE }, height: { ideal: SIDE }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
  })
  const free = () => stream.getTracks().forEach((x) => x.stop())
  try {
    const parts: Blob[] = []
    const rec = new MediaRecorder(stream, { mimeType: typeOf(), videoBitsPerSecond: VIDEO_BPS, audioBitsPerSecond: AUDIO_BPS })
    rec.ondataavailable = (e) => void (e.data.size && parts.push(e.data))
    rec.start(1000)
    const startedAt = performance.now()
    return {
      stream,
      startedAt,
      stop: () =>
        new Promise((resolve, reject) => {
          const durationMs = Math.round(performance.now() - startedAt)
          rec.onstop = () => (free(), resolve({ blob: new Blob(parts, { type: rec.mimeType }), durationMs }))
          rec.onerror = () => (free(), reject(new Error(t('Кружок не записался'))))
          rec.stop()
        }),
      cancel: () => {
        rec.ondataavailable = null
        if (rec.state !== 'inactive') rec.stop()
        free()
      },
    }
  } catch (e) {
    free()
    throw e
  }
}

export async function uploadCircle(take: CircleTake): Promise<ChatAttachment> {
  if (take.blob.size > MAX_BYTES) throw new Error(t('Кружок больше 8 МБ'))
  const bytes = new Uint8Array(await take.blob.arrayBuffer())
  const r = await api<{ url: string; name?: string; durationMs?: number | null }>('/friends/chat/upload', {
    method: 'POST',
    body: JSON.stringify({ kind: 'video', dataBase64: bytesToBase64(bytes) }),
  })
  return { url: r.url, kind: 'video', name: r.name || '', durationMs: r.durationMs ?? take.durationMs, peaks: [] }
}

export function cameraErrorText(error: unknown): string {
  const name = (error as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return t('Нет доступа к камере — разреши его лаунчеру в настройках приватности')
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return t('Камера не найдена')
  return t('Камера недоступна — проверь, не занята ли она другой программой')
}
