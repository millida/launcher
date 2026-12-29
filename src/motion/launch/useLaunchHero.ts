import { useEffect, useRef, useState } from 'react'
import type { SkinViewEngine } from '../../vendor/mine3d'
import { whenIdle } from '../../lib/idle'
import { noted } from '../../lib/noted'
import { useGame } from '../../state/game'
import { partyWithOthers, usePartyStore } from '../../state/party'
import { useUi } from '../../state/ui'
import { useViewPrefs } from '../../state/viewPrefs'
import { motionLevel } from '../level'
import type { LaunchHero, Stand } from './hero'

/** Подготовка закрылась, а списка игр ещё нет: ядро присылает его чуть позже. */
const GAME_LIST_MS = 1500

const allowed = () => motionLevel() === 'full' && useViewPrefs.getState().charAnim && !partyWithOthers(usePartyStore.getState().party)

/**
 * Связь героя с настоящим запуском. Плёнка портала = ход подготовки, вход = процесс игры поднят и ждём её окно,
 * выход = игра закрыта. Отмена и ошибка разбирают портал. Возвращает, занят ли герой сценой. `rested` — куда он
 * повёрнут на своём месте, `stand` — на чём стоит (hero.ts).
 */
export function useLaunchHero(engine: SkinViewEngine | null, ready: number, enabled: boolean, rested: () => number, stand: () => Stand) {
  const [acting, setActing] = useState(false)
  const hero = useRef<LaunchHero | null>(null)
  const restedRef = useRef(rested)
  restedRef.current = rested
  const standRef = useRef(stand)
  standRef.current = stand
  useEffect(() => {
    if (!engine || !ready || !enabled) return
    let alive = true
    let late = 0
    let before = 0
    let played = false
    let made: Promise<void> | null = null
    const make = () =>
      (made ??= import('./hero').then((m) => {
        if (alive) hero.current = new m.LaunchHero(engine, () => alive && setActing(false), () => restedRef.current(), () => standRef.current())
      }, noted('launch-hero')))
    const sync = () => {
      const pl = useUi.getState().prelaunch
      const games = useGame.getState().list.length
      const launching = pl.open && pl.mode === 'launch'
      const h = hero.current
      if (!h) {
        if (launching && allowed()) void make().then(() => alive && sync())
        return
      }
      const up = games > before
      if (launching && (!h.busy || h.goal === 'out')) {
        if (!allowed()) return
        before = games
        played = false
        h.begin()
        setActing(true)
      }
      if (!h.busy) return void (before = games)
      if (launching) h.build(pl.pct / 100)
      if ((launching && pl.waiting) || up) {
        window.clearTimeout(late)
        late = 0
        played ||= up
        h.enter()
      } else if (played) {
        played = false
        h.leave()
      } else if (!launching && h.goal !== 'out' && !late) {
        // Окно игры показано: подготовка закрыта, список игр вот-вот придёт. Отмена — то же самое без списка.
        late = window.setTimeout(() => {
          late = 0
          if (!useUi.getState().prelaunch.open && useGame.getState().list.length <= before) h.leave()
        }, h.goal === 'in' ? GAME_LIST_MS : 0)
      }
      if (games < before) before = games
    }
    const offs = [useUi.subscribe((s, p) => s.prelaunch !== p.prelaunch && sync()), useGame.subscribe((s, p) => s.list !== p.list && sync())]
    const quiet = whenIdle(() => void make().then(() => alive && sync()), 1500, 9000)
    sync()
    return () => {
      alive = false
      quiet()
      window.clearTimeout(late)
      offs.forEach((f) => f())
      hero.current?.dispose()
      hero.current = null
      setActing(false)
    }
  }, [engine, ready, enabled])
  return { acting, hero }
}
