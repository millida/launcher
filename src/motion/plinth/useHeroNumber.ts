import { useEffect, useMemo, useState } from 'react'
import { whenIdle } from '../../lib/idle'
import { noted } from '../../lib/noted'
import { readPref, writePref } from '../../lib/prefs'
import { bestNumber } from './rank'

/** Пьедесталы выходят вместе с вечными номерами вещей (2.29.7): до слова владельца их видно только в разработке. */
const SHOWN = false
const KEY = 'm-hero-numbers'
const QUIET_MS = 2500
const MAX_MS = 15000

type Numbers = Record<string, number>
interface Kept { nick: string; numbers: Numbers }

function kept(nick: string): Numbers {
  try {
    const v = JSON.parse(readPref(KEY, 'null')) as Kept | null
    return v?.nick === nick ? v.numbers : {}
  } catch {
    return {}
  }
}

/** `?plinth=777` — показать пьедестал с любым номером. */
const tried = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('plinth')) || null : null

/** Страница игрока: номера вещей на нём уже пришли с коллекцией. */
export const plinthOf = (numbers: readonly number[]): number | null => tried ?? (SHOWN ? bestNumber(numbers) : null)

/** Лучший номер среди надетых вещей; null — номеров нет. Прошлый ответ службы помним: пьедестал стоит с первого кадра. */
export function useHeroNumber(nick: string, codes: readonly string[], enabled: boolean): number | null {
  const on = SHOWN && enabled
  const [numbers, setNumbers] = useState<Numbers>(() => (on ? kept(nick) : {}))
  useEffect(() => {
    if (!on) return
    let alive = true
    setNumbers(kept(nick))
    const quiet = whenIdle(
      () =>
        void import('../../lib/collection')
          .then((m) => m.loadOwned(nick))
          .then((own) => {
            if (!alive) return
            writePref(KEY, JSON.stringify({ nick, numbers: own.numbers } satisfies Kept))
            setNumbers(own.numbers)
          }, noted('hero-number')),
      QUIET_MS,
      MAX_MS,
    )
    return () => {
      alive = false
      quiet()
    }
  }, [nick, on])
  const worn = codes.join('\n')
  const best = useMemo(() => bestNumber(worn.split('\n').flatMap((c) => numbers[c] ?? numbers[c.split('~')[0]!] ?? [])), [worn, numbers])
  return enabled ? (tried ?? (on ? best : null)) : null
}
