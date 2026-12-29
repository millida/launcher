import { create } from 'zustand'
import { api, hasMillidaAccount } from '../lib/api'

/** Служба держит список пять минут, новых в нём единицы в месяц — раз в полчаса хватает. */
const FRESH_MS = 30 * 60_000

const norm = (nick?: string | null): string => (nick || '').trim().toLowerCase()

interface State {
  ids: ReadonlySet<string>
  nicks: ReadonlySet<string>
  at: number
  load: () => Promise<void>
}

/** Кто привёл пятьдесят друзей (GET /launcher/referrals/legends): у их ников стоит значок. */
export const useLegends = create<State>((set, get) => ({
  ids: new Set(),
  nicks: new Set(),
  at: 0,
  load: async () => {
    if (!hasMillidaAccount() || Date.now() - get().at < FRESH_MS) return
    set({ at: Date.now() })
    try {
      const r = await api<{ legends?: { userId?: string; nickname?: string | null }[] }>('/launcher/referrals/legends')
      const list = Array.isArray(r?.legends) ? r.legends : []
      set({ ids: new Set(list.flatMap((x) => x.userId || [])), nicks: new Set(list.flatMap((x) => norm(x.nickname) || [])) })
    } catch {
      /* старая служба списка не знает — значков у ников просто нет */
    }
  },
}))

export const isLegend = (s: Pick<State, 'ids' | 'nicks'>, id?: string | null, nick?: string | null): boolean => (!!id && s.ids.has(id)) || (!!norm(nick) && s.nicks.has(norm(nick)))
