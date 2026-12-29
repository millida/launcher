import { isLinuxDesktop } from './renderGate'
import { seasonOf } from './ambience'
import { hydratePrefs, readPref } from './prefs'
import { loadRules } from './rubies'
import { loadEventClock, shiftOn } from './eventClock'
import { createBackoff } from './net/backoff'
import { FESTIVE_KEY, festiveActive, useFestive, type FestiveScene } from './festiveStore'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { appVersion } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'

/**
 * Новогодняя тема (владелец 11.11.2026): снег во всём окне, сугробы у нижнего края,
 * фейерверки в новогоднюю ночь, гирлянда сверху, праздничные кнопки. Бесплатно всем.
 *
 * Идёт сама у всех с 01.12 по 20.01 (lib/ambience, seasonOf), фейерверки — с 31.12 по 02.01.
 * День берётся у службы (`now` в /rubies/rules), а не по часам ПК: иначе тему до сезона включал бы
 * перевод даты. Пока служба не ответила, темы нет; подтверждённый сезон запоминается с датой конца
 * и идёт без сети. FESTIVE_IN_PROD = false прячет её в обычных сборках. Локальная сборка с версией 99.x
 * (BUILDING.md: «version": "99.0.0» в tauri.conf.json) показывает её всегда, чтобы
 * проверить до сезона.
 *
 * Тема — атрибут `data-festive="winter|newyear"` на <html> и слой поверх окна
 * (components/festive: снег, гирлянда, festive.css) в своём корне React у <body>.
 * Этот файл main.tsx грузит через import(), слой — только когда тема на экране:
 * стартовый бюджет тема не трогает, обычная сборка слой не скачивает.
 * Состояние — lib/festiveStore (его же читают настройки и лобби).
 */
export const FESTIVE_IN_PROD = true

/** Старший номер версии локальной тестовой сборки. */
export const TEST_BUILD_MAJOR = 99

export { festiveActive, useFestive, type FestiveScene }

/** Подмена даты для проверки в тестовой сборке и в DEV: «MM-DD», например «12-31». */
export const FESTIVE_DATE_KEY = 'm-festive-date'
const DATE_KEY = FESTIVE_DATE_KEY

/**
 * Тема как в тестовой сборке на этом ПК: включает тестировщик в разделе «Новый год · тест»
 * (components/staff/NewYearLab). Меняет только оформление этого окна, данные службы — нет.
 */
export const FESTIVE_FORCE_KEY = 'm-festive-force'

function forcedHere(): boolean {
  try {
    return localStorage.getItem(FESTIVE_FORCE_KEY) === '1'
  } catch {
    return false
  }
}

export function isTestBuild(version: string): boolean {
  const major = Number(/^\s*v?(\d+)\./.exec(version)?.[1])
  return Number.isFinite(major) && major >= TEST_BUILD_MAJOR
}

/** Праздничный сезон на эту дату: снег или снег с фейерверками. */
export function festiveSeason(d: Date): FestiveScene | null {
  const s = seasonOf(d)
  return s === 'winter' || s === 'newyear' ? s : null
}

/**
 * Что показывать. Тестовая сборка — всегда (вне сезона — снег), обычная — только
 * в сезон и только когда тема включена для всех.
 */
export function festiveScene(o: { test: boolean; prod: boolean; date: Date | null }): FestiveScene | null {
  const s = o.date ? festiveSeason(o.date) : null
  if (o.test) return s ?? 'winter'
  return o.prod ? s : null
}

/** «MM-DD» → дата этого года; что-то другое — сегодня. */
export function festiveDate(override: string | null, now = new Date()): Date {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(override?.trim() ?? '')
  if (!m) return now
  const d = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]), 12)
  return Number.isNaN(d.getTime()) ? now : d
}

const MSK_MS = 3 * 3_600_000
const DAY_MS = 86_400_000
const ASK_MS = 30 * 60_000
const ASK_RETRY_BASE_MS = 60_000

/** Московский день момента (граница суток службы) как местная дата: её поля читает seasonOf. */
export function mskDay(ms: number): Date {
  const m = new Date(ms + MSK_MS)
  return new Date(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate(), 12)
}

/** Конец сезона, в который попал момент: 21 января 00:00 МСК. */
export function seasonEnd(ms: number): number {
  const d = mskDay(ms)
  return Date.UTC(d.getFullYear() + (d.getMonth() === 11 ? 1 : 0), 0, 21) - MSK_MS
}

/**
 * День для темы обычной сборки: по службе, а без неё — по часам ПК, но только пока
 * идёт сезон, который служба уже подтвердила (`until` — его конец, 0 — не подтверждала).
 */
export function releaseDay(o: { server: number | null; until: number; pc: number }): Date | null {
  if (o.server !== null) return mskDay(o.server)
  return o.pc < o.until ? mskDay(o.pc) : null
}

/** Где искать сезон: вне этих месяцев службу ради темы не спрашиваем. */
const nearSeason = (d: Date) => d.getMonth() === 10 || d.getMonth() === 11 || d.getMonth() === 0

const UNTIL_KEY = 'm-festive-until'

function readUntil(): number {
  try {
    const v = Number(localStorage.getItem(UNTIL_KEY))
    return Number.isFinite(v) ? v : 0
  } catch {
    return 0
  }
}

function writeUntil(until: number) {
  try {
    if (until) localStorage.setItem(UNTIL_KEY, String(until))
    else localStorage.removeItem(UNTIL_KEY)
  } catch {
    /* хранилище недоступно: без сети темы не будет */
  }
}

/** Время службы: ответ плюс ход процесса. Часы ПК не участвуют, поэтому перевод даты его не сдвигает. */
let server: { at: number; tick: number; wall: number } | null = null
const serverNow = () => (server ? server.at + (performance.now() - server.tick) : null)

/** Время для экранов события: служба, а пока она не ответила — часы ПК. */
export const festiveNow = (): number => serverNow() ?? Date.now()

const DRIFT_MS = 2_000
/** Времени службы ещё нет, или ПК спал: ход процесса во сне стоит, а часы ПК ушли вперёд. Пора спросить службу заново. */
export const serviceTimeStale = (): boolean => !server || Math.abs(Date.now() - server.wall - (performance.now() - server.tick)) > DRIFT_MS

/** Служба назвала время: сезон подтверждён — запоминаем конец, не идёт — забываем. */
export function noteServerTime(iso: string | undefined): boolean {
  const at = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(at)) return false
  server = { at, tick: performance.now(), wall: Date.now() }
  writeUntil(festiveSeason(mskDay(at)) ? seasonEnd(at) : 0)
  return true
}

function paint() {
  const root = document.documentElement
  const scene = festiveActive(useFestive.getState())
  if ((root.dataset.festive ?? null) === scene) return
  const apply = () => {
    if (scene) root.dataset.festive = scene
    else delete root.dataset.festive
  }
  const fade = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition
  // WebKitGTK can abort in the compositor before the transition returns a promise.
  if (fade && !isLinuxDesktop() && !document.hidden && !calmMotion()) {
    // A transition skipped by the page (hidden window, a newer transition) rejects its promises:
    // the theme is applied either way, so the rejection is not an error worth a crash report.
    const vt = fade.call(document, apply) as { ready?: Promise<unknown>; finished?: Promise<unknown>; updateCallbackDone?: Promise<unknown> } | undefined
    for (const p of [vt?.ready, vt?.finished, vt?.updateCallbackDone]) p?.catch(() => {})
  } else apply()
}

function calmMotion(): boolean {
  return document.documentElement.classList.contains('m-lite') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function devWanted(): boolean {
  if (!import.meta.env.DEV) return false
  try {
    return new URLSearchParams(location.search).has('festive')
  } catch {
    return false
  }
}

function dateOverride(test: boolean): string | null {
  if (!test) return null
  try {
    return localStorage.getItem(DATE_KEY)
  } catch {
    return null
  }
}

let mounted = false

/** Слой — свой корень React у <body>: position: fixed, под окнами (400) и тостами (500). */
function mountLayer() {
  if (mounted) return
  mounted = true
  void import('../components/festive/FestiveLayer')
    .then(({ FestiveLayer }) => {
      const el = document.createElement('div')
      el.id = 'fx-root'
      document.body.appendChild(el)
      createRoot(el).render(createElement(FestiveLayer))
    })
    .catch(() => {
      mounted = false
    })
}

function onState() {
  paint()
  if (festiveActive(useFestive.getState())) mountLayer()
}

let started = false

/** Один раз из main.tsx. В обычной сборке без флага только спрашивает версию и больше ничего не делает. */
export function initFestive() {
  if (started || typeof document === 'undefined') return
  started = true
  useFestive.subscribe(onState)
  void hydratePrefs().then(() => useFestive.setState({ on: readPref(FESTIVE_KEY, '1') !== '0' }))

  const version = hasTauri() ? appVersion().catch(() => '') : Promise.resolve('')
  void version.then((v) => {
    const test = devWanted() || isTestBuild(v) || forcedHere()
    const day = () => (test ? festiveDate(dateOverride(test)) : releaseDay({ server: serverNow(), until: readUntil(), pc: Date.now() }))
    const check = () => {
      const date = day()
      useFestive.setState({ scene: festiveScene({ test, prod: FESTIVE_IN_PROD, date }), season: date ? festiveSeason(date) : null })
    }
    check()
    // Время службы: сразу после старта (ждать простоя — тема опаздывала на 8-9 с) и снова, когда окно в фокусе
    // (после сна ПК ход процесса отстаёт), но не чаще раза в полчаса; сбой — с нарастающей паузой.
    let nextAskAt = 0
    let askedOnce = false
    const retry = createBackoff({ baseMs: ASK_RETRY_BASE_MS, capMs: ASK_MS })
    const ask = () => {
      // Вне ноября–января по часам ПК службу ради темы не опрашиваем, но один раз за запуск спрашиваем всё равно:
      // у игрока со сбитой датой на ПК тема иначе не пришла бы и в сезон.
      if (test || performance.now() < nextAskAt || (askedOnce && !nearSeason(new Date()) && !readUntil())) return
      askedOnce = true
      nextAskAt = performance.now() + ASK_MS
      // Сотрудник со сдвинутой датой: тема идёт по времени события его аккаунта.
      const now = shiftOn() ? loadEventClock().then((c) => c.now) : loadRules().then((r) => r.now)
      void now
        .then((at) => {
          retry.ok()
          if (noteServerTime(at)) check()
        })
        .catch((e: unknown) => {
          nextAskAt = performance.now() + retry.fail(e)
        })
    }
    ask()
    // Сезон меняется только в полночь (31.12 — фейерверки, 21.01 — конец снега): один таймер
    // до следующей полуночи по Москве, а не опрос.
    const atMidnight = () => {
      const now = serverNow() ?? Date.now()
      const next = (Math.floor((now + MSK_MS) / DAY_MS) + 1) * DAY_MS - MSK_MS
      window.setTimeout(() => {
        check()
        atMidnight()
      }, next - now + 5_000)
    }
    atMidnight()
    window.addEventListener('focus', () => {
      check()
      ask()
    })
    window.addEventListener('online', ask)
  })
}
