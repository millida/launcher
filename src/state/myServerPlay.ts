import { create } from 'zustand'
import { t } from '../i18n'
import { api } from '../lib/api'
import { apiErrorText } from '../lib/apiError'
import { buildForMine, joinMine } from '../lib/joinMine'
import { withLaunchPrep } from '../lib/launch'
import { clock, serverKind, wakePercent } from '../lib/myServer'
import { track } from '../lib/telemetry'
import type { HostServer } from '../screens/Hosting'
import { noteOwnServer } from './ownServers'
import { showToast, useUi } from './ui'

/**
 * «Играть» на своём сервере одним нажатием: разбудить, дождаться, войти. Раньше это были три шага, и до игры за десять минут
 * доходила половина (замер 26.12.2026). Окно и отмена — те же, что у обычного запуска.
 */
interface Flow {
  /** Какой сервер будим; null — никакой. */
  id: string | null
  since: number
  /** Имя сервера — его показывает полка лобби, пока он просыпается. */
  name: string
}

export const useMyServerPlay = create<Flow>(() => ({ id: null, since: 0, name: '' }))

const ASK_MS = 4000
const GIVE_UP_MS = 10 * 60_000
/** Сервер ещё падает по старой памяти: сразу после «Запустить» ответ бывает прежним. */
const SETTLE_MS = 12_000

const path = (id: string) => '/hosting/servers/' + encodeURIComponent(id)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type WakeEnd = 'up' | 'crash' | 'off' | 'slow' | 'refused'

/** Ждёт, пока сервер встанет. `say` — что показать в окне запуска. */
export async function wakeMine(s: HostServer, wanted: () => boolean, say: (msg: string, pct: number) => void): Promise<WakeEnd> {
  const since = Date.now()
  if (serverKind(s.status) !== 'wait') {
    try {
      await api(path(s.id) + '/start', { method: 'POST' })
    } catch (e) {
      showToast(apiErrorText(e, t('Сервис хостинга не ответил, попробуй позже')), 'error')
      return 'refused'
    }
  }
  let started = false
  for (;;) {
    const gone = Date.now() - since
    if (!wanted()) return 'refused'
    if (gone > GIVE_UP_MS) return 'slow'
    const fresh = await api<HostServer>(path(s.id)).catch(() => null)
    if (fresh) {
      noteOwnServer(fresh)
      const kind = serverKind(fresh.status)
      if (kind === 'wait') started = true
      if (kind === 'play') return 'up'
      if (kind === 'off') return 'off'
      if (kind === 'crash' && (started || gone > SETTLE_MS)) return 'crash'
      say(fresh.status === 'QUEUED' ? t('Ждём место на машине') : t('Будим сервер… {time}', { time: clock(gone) }), wakePercent(gone))
    }
    await wait(ASK_MS)
  }
}

/** `src` — откуда нажали (плитка лобби, экран). `onTrouble` — открыть страницу сервера: там причина и «Починить». */
export async function playMine(s: HostServer, src: string, onTrouble?: () => void): Promise<void> {
  if (useMyServerPlay.getState().id) return
  const kind = serverKind(s.status)
  track('hosting_action', { action: 'play', from: kind, src })
  if (kind === 'off') return onTrouble?.()
  useMyServerPlay.setState({ id: s.id, since: Date.now(), name: s.name || t('Мой сервер') })
  const say = (msg: string, pct: number) => useUi.getState().setPrelaunch({ stage: 0, pct, msg, label: t('Сервер'), raw: 'wake' })
  try {
    await withLaunchPrep(s.name || t('Мой сервер'), async (wanted) => {
      // Сборка собирается, пока сервер встаёт: на первом заходе это дольше самого пробуждения.
      const build = buildForMine(s).catch(() => null)
      if (kind !== 'play') {
        const end = await wakeMine(s, wanted, say)
        if (!wanted()) return
        track('hosting_action', { action: 'wake', end, src })
        if (end === 'slow') showToast(t('Сервер запускается дольше обычного'), 'error')
        if (end !== 'up') return end === 'refused' ? undefined : onTrouble?.()
      }
      const made = await build
      if (made && wanted()) await joinMine({ ...s, status: 'RUNNING' }, made)
    })
  } finally {
    useMyServerPlay.setState({ id: null, since: 0, name: '' })
  }
}
