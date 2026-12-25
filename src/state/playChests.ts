import { useEffect } from 'react'
import { create } from 'zustand'
import { liveInterval } from '../lib/liveInterval'
import { claimPlayChest, loadPlayChests, type PlayChests } from '../lib/rubies'
import { hasMillidaAccount } from '../lib/api'
import { apiErrorText } from '../lib/apiError'
import { showToast } from './ui'
import { openChestFlow } from '../components/daily/ChestOpen'
import { t } from '../i18n'

/**
 * Сундуки за игру (06.10.2026, служба 47ea1c7d8): час игры за сутки — обычный
 * сундук, до трёх в сутки. Одно состояние на строку под «Играть» и блок
 * «Бонусы» в магазине; забранный сундук открывается обычным путём сундуков.
 */
interface PlayChestsState {
  view: PlayChests | null
  /** Когда пришёл ответ: «через N мин» считается от него. */
  at: number
  busy: boolean
  load: () => Promise<void>
  claim: () => Promise<void>
}

export const usePlayChests = create<PlayChestsState>((set, get) => ({
  view: null,
  at: 0,
  busy: false,
  load: async () => {
    if (!hasMillidaAccount()) return
    try {
      set({ view: await loadPlayChests(), at: Date.now() })
    } catch {
      /* старая служба без ручки — строки и слотов просто нет */
    }
  },
  claim: async () => {
    if (get().busy) return
    set({ busy: true })
    try {
      const res = await claimPlayChest()
      set({ view: res, at: Date.now() })
      openChestFlow([{ id: res.chestId, tier: 'COMMON', source: 'play', title: res.chest, createdAt: new Date().toISOString(), theme: res.theme }], { from: t('Сундуки за игру') })
    } catch (e) {
      showToast(apiErrorText(e, t('Сундук не забрался, попробуй позже')), 'error')
      void get().load()
    } finally {
      set({ busy: false })
    }
  },
}))

const PLAY_CHESTS_REFRESH_MS = 60_000

export function usePlayChestsLive(on: boolean): void {
  useEffect(() => {
    if (!on) return
    const load = () => void usePlayChests.getState().load()
    load()
    return liveInterval(load, PLAY_CHESTS_REFRESH_MS)
  }, [on])
}

/** «34 мин» / «1 ч 05 мин» до следующего сундука. */
export function playLeftText(seconds: number): string {
  const m = Math.max(1, Math.ceil(seconds / 60))
  if (m < 60) return t('{m} мин', { m })
  return t('{h} ч {m} мин', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') })
}
