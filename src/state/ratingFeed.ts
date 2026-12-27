import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import type { SnapshotServer } from '../lib/snapshot'
import { ensureMcVersions } from './mcVersions'
import { toRatingCard } from './ratingCard'
import type { RatingServer } from './servers'

export type FeedSortId = 'rating' | 'online' | 'votes' | 'new' | 'name' | 'youtube' | 'discord'

/** Фильтры экрана «Серверы»: всё решает API рейтинга по всему каталогу, «русские» — по полю рынка. */
export interface FeedFilters {
  category?: string
  version?: string
  live?: boolean
  /** Язык по полю рынка: ru — русскоязычные, int — остальные; решается на клиенте с догрузкой. */
  lang?: '' | 'ru' | 'int'
  /** Лицензия: LICENSE — только лицензионные, CRACKED — пускают без неё. */
  license?: '' | 'LICENSE' | 'CRACKED'
}

interface Page {
  servers?: RatingServer[]
  total?: number
}

/** Запрос списка — тот же, что у millida.net/rating: /v2/rating/servers, sort=rating по умолчанию, без своих фильтров. */
const url = (offset: number, limit: number, sort: FeedSortId, search: string, f: FeedFilters = {}) => {
  const q = new URLSearchParams({ limit: String(limit), offset: String(offset), sort })
  if (search) q.set('search', search.slice(0, 60))
  if (f.category) q.set('category', f.category)
  if (f.version) q.set('version', f.version.slice(0, 16))
  if (f.live) q.set('minOnline', '1')
  if (f.license) q.set('license', f.license)
  return '/rating/servers?' + q.toString()
}

/** Не чаще раза в полминуты: возврат в окно обновляет список, но не заваливает рейтинг запросами. */
const REFRESH_MS = 30_000
const REFRESH_CAP = 40

/**
 * Список серверов рейтинга порциями: первые `step`, «Показать ещё» добавляет по `step`.
 * Порядок мест — как у API без перестановок и без склейки дублей. Сам обновляется
 * при открытии и при возврате в окно. Фильтры (режим, версия, онлайн) идут в запрос;
 * язык — отбор по полю рынка с догрузкой, пока порция не наберётся.
 */
export function useRatingFeed({
  sort = 'rating',
  search = '',
  step = 10,
  on = true,
  filters = {},
}: {
  sort?: FeedSortId
  search?: string
  step?: number
  on?: boolean
  filters?: FeedFilters
}) {
  const [list, setList] = useState<SnapshotServer[]>([])
  const [total, setTotal] = useState(0)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [busy, setBusy] = useState(false)
  const gen = useRef(0)
  const at = useRef(0)
  const len = useRef(0)
  const cursor = useRef(0)
  len.current = list.length
  const fk = (filters.category || '') + '|' + (filters.version || '') + '|' + (filters.live ? 1 : 0) + '|' + (filters.lang || '') + '|' + (filters.license || '')
  const fr = useRef(filters)
  fr.current = filters

  /** Набирает `want` серверов с места `from`; для «русских» читает порции подряд, пока не наберёт или не кончится список. */
  const collect = useCallback(
    async (from: number, want: number) => {
      const f = fr.current
      const out: RatingServer[] = []
      let pos = from
      let all = Infinity
      for (let tries = 0; out.length < want && pos < all && tries < (f.lang ? 6 : 1); tries++) {
        const d = await api<Page>(url(pos, f.lang ? Math.max(want * 2, 30) : want, sort, search, f))
        const raw = d.servers || []
        all = d.total ?? pos + raw.length
        pos += raw.length
        for (const s of raw) if (!f.lang || (f.lang === 'ru') === (s.market === 'RU')) out.push(s)
        if (!raw.length) break
      }
      return { out, pos, all }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sort, search, fk],
  )

  const first = useCallback(
    (silent: boolean, keep = 0) => {
      const my = ++gen.current
      if (!silent) setState('loading')
      const limit = Math.min(Math.max(step, keep), REFRESH_CAP)
      void ensureMcVersions()
        .then(() => collect(0, limit))
        .then((r) => {
          if (my !== gen.current) return
          at.current = Date.now()
          cursor.current = r.pos
          setList(r.out.map((s, i) => toRatingCard(s, i + 1)))
          setTotal(fr.current.lang ? (r.pos >= r.all ? r.out.length : r.all) : r.all)
          setState('ok')
        })
        .catch(() => {
          if (my !== gen.current || silent) return
          setState('error')
        })
    },
    [step, collect, gen],
  )

  useEffect(() => {
    if (on) first(false)
  }, [on, first])

  // Возврат в окно и открытие экрана: список не старше полуминуты.
  useEffect(() => {
    if (!on) return
    const wake = () => {
      if (document.visibilityState === 'hidden' || Date.now() - at.current < REFRESH_MS) return
      first(true, len.current)
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [on, first])

  const more = useCallback(() => {
    if (busy || state !== 'ok') return
    const my = gen.current
    setBusy(true)
    collect(cursor.current, step)
      .then((r) => {
        if (my !== gen.current) return
        cursor.current = r.pos
        setList((l) => {
          const seen = new Set(l.map((x) => x.slug))
          const add = r.out.filter((s) => !seen.has(s.slug))
          const next = l.concat(add.map((s, i) => toRatingCard(s, l.length + i + 1)))
          setTotal(fr.current.lang ? (r.pos >= r.all ? next.length : r.all) : r.all)
          return next
        })
      })
      .catch(() => {})
      .finally(() => setBusy(false))
  }, [busy, state, step, collect, gen])

  return { list, total, state, busy, hasMore: list.length < total, more, retry: () => first(false) }
}
