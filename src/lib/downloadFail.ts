import { classifyError } from './errorKind'
import type { Rescue } from './downloadRescue'

/** The core's words for a file that stops at the same byte every time (`Stops::report` in core/http.rs). */
const BROKEN = /(https?:\/\/\S+?): файл обрывается на одном месте \(([\d, ]+) из (\d+), ответ (\d{3})\)/

export interface BrokenFile {
  /** The last part of the address: the name with the hash of the stored file, without a signature. */
  file: string
  /** Bytes at which the attempts stopped. */
  stops: number[]
  size: number
  status: number
}

export const errorText = (e: unknown): string => String((e as { message?: string } | null)?.message ?? e ?? '')

export function brokenFile(e: unknown): BrokenFile | null {
  const m = BROKEN.exec(errorText(e))
  if (!m) return null
  return {
    file: m[1]!.split('?')[0]!.split('/').pop() || '',
    stops: m[2]!.split(',').map((n) => Number(n.trim())),
    size: Number(m[3]),
    status: Number(m[4]),
  }
}

/** The same as flat fields of the `error` event: from them we find a damaged file before players write to us. */
export function brokenFileFields(e: unknown): Record<string, string | number> {
  const b = brokenFile(e)
  return b ? { file: b.file.slice(-80), stops: b.stops.join(','), tries: b.stops.length, size: b.size, http: b.status } : {}
}

const LINE_KINDS = new Set(['network_reset', 'network_timeout', 'network_dns', 'network_other', 'http_5xx', 'broken_file'])

/** The file did not come, as opposed to a refusal of the service: only the download errors carry the file's address. */
export function fileNotCame(e: unknown): boolean {
  const raw = errorText(e)
  return /https?:\/\/\S+(?:\.(?:jar|zip)\b|\/catalog\/files\/)/i.test(raw) && (LINE_KINDS.has(classifyError(raw)) || /контрольная сумма не сошлась|: размер \d+ вместо \d+/.test(raw))
}

/** Whether the failed address is this very file and not one of its dependencies. */
export function isFileOf(e: unknown, file: { id: string; fileName: string }): boolean {
  const raw = errorText(e)
  const stem = (file.fileName || '').replace(/\.[a-z]+$/i, '')
  return raw.includes('/files/' + file.id + '/') || (!!stem && (raw.includes(stem) || raw.includes(encodeURIComponent(stem))))
}

/** The window itself loads when it is needed: this file is in the startup code. */
export const offerAfterFailedDownload = (e: unknown, o: Rescue): Promise<void> => import('./downloadRescue').then((m) => m.askAfterFailedDownload(e, o))
