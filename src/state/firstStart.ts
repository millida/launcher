import { create } from 'zustand'
import { hasTauri } from '../ipc/tauri'
import { importInstance, moveInstance, scanImports, type FoundInstance } from '../ipc/commands'
import { writePref } from '../lib/prefs'
import { noted } from '../lib/noted'
import { startFirstDay } from '../lib/firstDay'
import { foundKey, leftBehindNote, onePerFolder } from '../lib/imports'
import { track } from '../lib/telemetry'
import { trackImportFailure } from '../lib/importTrack'
import { useProfiles } from './profiles'
import { showToast } from './ui'
import { t } from '../i18n'

/**
 * Первый запуск (владелец 26.12.2026): перенос найденного → во что играть → игра. Не нашли — переноса нет вовсе.
 * Экран — components/firststart/FirstStart, поверх лобби; обычное лобби ждёт под ним.
 */
export type FirstPhase = 'off' | 'wait' | 'move' | 'play'
export type Mark = 'now' | 'done' | 'fail'

interface State {
  phase: FirstPhase
  found: FoundInstance[]
  marks: Record<string, Mark>
  /** Имена перенесённых сборок в лаунчере, в порядке переноса. */
  moved: string[]
  moving: boolean
}

export const useFirstStart = create<State>(() => ({ phase: 'off', found: [], marks: {}, moved: [], moving: false }))

const DONE = 'm-onb-done'
/** Диск ищем со входа, а входят минутами. Не успел и за это время — сразу версии. */
const SCAN_WAIT_MS = 4000

let scan: Promise<FoundInstance[]> | null = null
export const warmFirstScan = (): Promise<FoundInstance[]> =>
  (scan ??= hasTauri()
    ? scanImports()
        .then(onePerFolder)
        .catch((e) => {
          console.warn('[first-start] scan', e)
          return []
        })
    : Promise.resolve([]))

let startedNow = false
/** Первый запуск открывали в этом же сеансе: второго захода ещё не было. */
export const firstVisit = (): boolean => startedNow

export async function openFirstStart(): Promise<void> {
  if (useFirstStart.getState().phase !== 'off') return
  startedNow = true
  startFirstDay()
  useFirstStart.setState({ phase: 'wait' })
  void quietSetup()
  const found = await Promise.race([warmFirstScan(), new Promise<FoundInstance[]>((ok) => setTimeout(() => ok([]), SCAN_WAIT_MS))])
  if (useFirstStart.getState().phase !== 'wait') return
  const have = new Set(useProfiles.getState().profiles.map((p) => p.name))
  const fresh = found.filter((f) => !have.has(f.name))
  useFirstStart.setState({ found: fresh, phase: fresh.length ? 'move' : 'play' })
}

/** Всё, о чём раньше спрашивали окнами: запуск с системой, код друга из ссылки, скин. Любой отказ молча. */
async function quietSetup(): Promise<void> {
  void import('../lib/autostart').then((m) => m.autostartForNewcomer()).catch(noted('first-autostart'))
  void import('./firstFriend').then((m) => m.settleFirstFriend()).catch(noted('first-friend'))
  void import('../lib/heroSkin').then((m) => m.wearHero()).catch(noted('first-hero'))
}

/** Сборку Prism и Modrinth App ядро переносит целиком; занята своим лаунчером — копируем как любую другую. */
async function bring(it: FoundInstance): Promise<{ name: string; left: string[] }> {
  if (import.meta.env.DEV && !hasTauri()) return import('../lib/demoFirst').then((m) => m.demoBring(it))
  if (it.movable) {
    const whole = await moveInstance(it.path).catch((e) => {
      console.warn('[first-start] whole move', it.path, e)
      return null
    })
    if (whole) return { name: whole.profile.name, left: [] }
  }
  const { profile, left_behind } = await importInstance(it.path, it.name, it.version, it.loader)
  return { name: profile.name, left: left_behind }
}

export const goPlay = (): void => {
  if (useFirstStart.getState().phase === 'move') useFirstStart.setState({ phase: 'play' })
}

/** «Перенести всё». Переносит по одной; человек может идти дальше, перенос продолжится. */
export async function moveAll(one = bring): Promise<void> {
  if (useFirstStart.getState().moving) return
  useFirstStart.setState({ moving: true })
  const left: string[] = []
  const mark = (it: FoundInstance, m: Mark) => useFirstStart.setState((s) => ({ marks: { ...s.marks, [foundKey(it)]: m } }))
  let failed = 0
  for (const it of useFirstStart.getState().found) {
    mark(it, 'now')
    try {
      const got = await one(it)
      left.push(...got.left)
      track('build_import', { source: it.source, mc: it.version, loader: it.loader })
      useFirstStart.setState((s) => ({ moved: [...s.moved, got.name] }))
      mark(it, 'done')
    } catch (e) {
      failed += 1
      console.error('[first-start]', it.path, e)
      trackImportFailure(it.source, e, it)
      mark(it, 'fail')
    }
    void useProfiles.getState().refresh()
  }
  useFirstStart.setState({ moving: false })
  const note = leftBehindNote(left)
  if (note) showToast(note, 'error')
  if (failed) showToast(t('Не перенеслось сборок: {n}. Они остались на месте', { n: failed }), 'error')
  goPlay()
}

/** Не новичок: метки «пройден» нет, а играл. */
export const passFirstStart = (): void => writePref(DONE, '1')

/** Человек выбрал, во что играть: дальше обычное лобби, первый запуск больше не откроется. */
export function finishFirstStart(): void {
  writePref(DONE, '1')
  useFirstStart.setState({ phase: 'off' })
}
