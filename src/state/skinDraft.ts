import { create } from 'zustand'

/*
 * Скин из редактора millida.net/skins/editor: ссылка millida://skins?draft=<id>&arms=slim|classic. Файла в ссылке нет —
 * её может открыть любая страница, — только номер черновика на нашем же сервере. Надевает человек, нажатием.
 */
export interface SkinDraft {
  id: string
  /** Что выбрано в редакторе; не прислали — решаем по самой картинке. */
  arms: 'slim' | 'classic' | null
}

const ID = /^[A-Za-z0-9_-]{16,32}$/
/** 64×64 PNG столько не весит: больше — это не скин из редактора. */
const MAX_BYTES = 64 * 1024

export const draftUrl = (id: string) => 'https://api.millida.net/v2/skins/drafts/' + id + '.png'

export function parseSkinDraft(q: URLSearchParams): SkinDraft | null {
  const id = q.get('draft') || ''
  if (!ID.test(id)) return null
  const arms = q.get('arms')
  return { id, arms: arms === 'slim' || arms === 'classic' ? arms : null }
}

/** Файл черновика — PNG ровно 64×64 до 64 КБ; размеры берём из заголовка, до показа. */
export function draftPngOk(dataUrl: string): boolean {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
  if (!m || (m[1]!.length * 3) / 4 > MAX_BYTES + 2) return false
  const head = atob(m[1]!.slice(0, 32))
  if (head.length < 24 || !head.startsWith('\x89PNG\r\n\x1a\n')) return false
  const side = (at: number) => ((head.charCodeAt(at) << 24) | (head.charCodeAt(at + 1) << 16) | (head.charCodeAt(at + 2) << 8) | head.charCodeAt(at + 3)) >>> 0
  return side(16) === 64 && side(20) === 64
}

export const useSkinDraft = create<{ draft: SkinDraft | null }>(() => ({ draft: null }))
