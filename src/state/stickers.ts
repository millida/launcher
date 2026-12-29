import { create } from 'zustand'
import { api } from '../lib/api'

export interface Sticker {
  id: string
  url: string
  alt: string
}
export interface StickerPack {
  slug: string
  title: string
  stickers: Sticker[]
}

/** Девять смайлов, с которых набор начинался: владелец их убрал (24.09.2026), в старой переписке они остались. */
const RETIRED = 'millida-basic'
const RECENT_KEY = 'm-chat-stickers'
const RECENT = 8
const KEEP_MS = 60 * 60_000

export const useStickers = create<{ packs: StickerPack[]; recent: string[] }>(() => ({ packs: [], recent: savedRecent() }))
let askedAt = 0

function savedRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT) : []
  } catch {
    return []
  }
}

/** Наборы спрашиваем, когда открыли выбор, и держим час. */
export async function loadStickers(): Promise<void> {
  if (Date.now() - askedAt < KEEP_MS) return
  askedAt = Date.now()
  try {
    const r = await api<{ packs?: StickerPack[] }>('/chat/stickers')
    useStickers.setState({ packs: (r?.packs || []).filter((p) => p.slug !== RETIRED && p.stickers.length) })
  } catch {
    askedAt = 0
  }
}

export function rememberSticker(id: string) {
  const recent = [id, ...useStickers.getState().recent.filter((x) => x !== id)].slice(0, RECENT)
  useStickers.setState({ recent })
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent))
  } catch {
    /* приватное окно — недавние просто не запомнятся */
  }
}
