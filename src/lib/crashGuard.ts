// Самопочинка сборок: после вылета с известной причиной, перед «Играть» и фоном после старта
// лаунчера. Решения — в crashGuardPlan.ts; здесь только шаги ядра (те же, что у окна вылета:
// apply_crash_fix), уведомление и телеметрия `crash_guard`. Грузится лениво, по событию.
import { applyCrashFix, listContent, listProfiles, loadProfileSettings, setProfileRam, settleBuildDeps, toggleContent } from '../ipc/commands'
import type { BuildHealed, CrashInfo } from '../ipc/events'
import { hasTauri } from '../ipc/tauri'
import { useCrash } from '../state/crash'
import { useGame } from '../state/game'
import { showToast, useUi, type ToastAction } from '../state/ui'
import { t, tx } from '../i18n'
import { waitGameGone } from './autoHeal'
import { launchInProgress, realLaunch } from './launch'
import { markFixApplied } from './repair'
import { track } from './telemetry'
import * as P from './crashGuardPlan'
import { isUnknownKind, type CulpritVerdict } from './crashCulprit'

type Result = 'ok' | 'fail' | 'recrash'

/** Уведомление с «Вернуть» держим, пока идёт перезапуск игры: 7 секунд его никто не успевал прочесть. */
export const REVERT_TOAST_MS = 30_000
/** Обход сборок — после того как интерфейс открылся и успокоился. */
export const SWEEP_DELAY_MS = 45_000
/** Пауза между сборками обхода. */
const SWEEP_GAP_MS = 8_000
/** Сколько обход ждёт, пока закроют игру или закончится запуск. */
const SWEEP_WAIT_MS = 20 * 60_000

/** role — suspectRole: кто подозреваемый в вылете с неизвестной причиной (crashCulprit.ts). */
export function send(action: P.GuardAction | 'culprit_window', kind: string, steps: string, result: Result, role?: string) {
  track('crash_guard', { action, kind, steps, result, ...(role ? { suspectRole: role } : {}) }, { ok: result === 'ok' })
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms))

/** Сборки, чей вылет оставили окну: дальше игрок чинит сам (manual) или запускает как есть (force). */
const waiting = new Map<string, string>()

export function toWindow(info: CrashInfo, verdict?: CulpritVerdict | null) {
  waiting.set(info.profile, info.kind || 'unknown')
  useCrash.getState().show(info, verdict)
}

/** «Вернуть»: выключенные моды снова в сборке, и сами мы их больше не выключаем. */
export function revertAction(profile: string, kind: string, files: string[]): ToastAction {
  const steps = files.map((f) => 'enable:' + P.modName(f)).join(',')
  return {
    label: t('Вернуть'),
    run: () => {
      P.keepMods(profile, files)
      void Promise.all(files.map((f) => toggleContent(profile, 'mod', f, true)))
        .then(() => {
          send('revert', kind, steps, 'ok')
          showToast(t('Моды снова включены'), 'ok')
        })
        .catch((e) => {
          send('revert', kind, steps, 'fail')
          showToast(tx(e), 'error')
        })
    },
  }
}

function notify(profile: string, kind: string, healed: P.Healed, off: string[]) {
  const text = P.healedText(healed)
  if (!text) return
  if (off.length) showToast(text, 'ok', undefined, revertAction(profile, kind, off), REVERT_TOAST_MS)
  else showToast(text, 'ok')
}

/** Моды из списка, которые сейчас включены в сборке. */
async function enabledOf(profile: string, files: readonly string[]): Promise<string[]> {
  const have = new Set((await listContent(profile, 'mod')).filter((m) => m.enabled !== false).map((m) => m.name))
  return files.filter((f) => have.has(f))
}

/** «Вернуть» память: прежнее значение сборки, 0 — «авто». */
function revertRamAction(profile: string, prev: number): ToastAction {
  const steps = 'set-ram:' + prev
  return {
    label: t('Вернуть'),
    run: () => {
      void setProfileRam(profile, prev)
        .then(() => {
          send('revert', 'oom', steps, 'ok')
          showToast(t('Память сборки вернули'), 'ok')
        })
        .catch((e) => {
          send('revert', 'oom', steps, 'fail')
          showToast(tx(e), 'error')
        })
    },
  }
}

/** Нехватка памяти Java: ставим объём, что предложило ядро (как кнопка окна вылета), и запускаем ещё раз. */
async function healRam(info: CrashInfo, mb: number): Promise<void> {
  const { profile } = info
  const code = 'set-ram:' + mb
  const prev = (await loadProfileSettings(profile).catch(() => null))?.ramMb ?? 0
  P.recordAttempt(profile, { action: 'auto_after_crash', kind: 'oom', steps: code })
  const setPrelaunch = useUi.getState().setPrelaunch
  setPrelaunch({ open: true, sub: profile, stage: 0, pct: 4, msg: t('Чиним сборку…'), mode: 'repair' })
  try {
    await applyCrashFix(profile, 'set-ram', String(mb))
  } catch {
    setPrelaunch({ open: false })
    send('auto_after_crash', 'oom', code, 'fail')
    return toWindow(info)
  }
  send('auto_after_crash', 'oom', code, 'ok')
  markFixApplied(profile, 'auto:oom')
  const free = await waitGameGone(profile)
  setPrelaunch({ open: false })
  showToast(P.ramText(mb), 'ok', undefined, revertRamAction(profile, prev), REVERT_TOAST_MS)
  if (free) realLaunch(profile)
}

async function heal(info: CrashInfo, move: Exclude<P.GuardMove, { do: 'window' | 'ram' }>): Promise<void> {
  const { profile } = info
  const kind = info.kind || 'unknown'
  const off = move.do === 'disable' ? await enabledOf(profile, move.off).catch(() => []) : move.off
  if (move.do === 'disable' && !off.length) return toWindow(info)
  const steps: P.Step[] = move.do === 'plan' ? move.steps : off.map((f): P.Step => ['disable-mod', f])
  const code = P.stepsCode(steps)
  P.recordAttempt(profile, { action: 'auto_after_crash', kind, steps: code })
  const setPrelaunch = useUi.getState().setPrelaunch
  setPrelaunch({ open: true, sub: profile, stage: 0, pct: 4, msg: t('Чиним сборку…'), mode: 'repair' })
  try {
    if (move.do === 'plan') await applyCrashFix(profile, 'fix-plan', JSON.stringify(steps))
    else for (const f of off) await applyCrashFix(profile, 'disable-mod', f)
  } catch {
    // План не выполнился (нет сети, мода нет под версию): дальше решает человек в окне вылета.
    setPrelaunch({ open: false })
    send('auto_after_crash', kind, code, 'fail')
    toWindow(info)
    return
  }
  send('auto_after_crash', kind, code, 'ok')
  markFixApplied(profile, 'auto:' + kind)
  const free = await waitGameGone(profile)
  setPrelaunch({ open: false })
  notify(profile, kind, P.healedBy(steps), off)
  if (free) realLaunch(profile)
}

/**
 * Вылет игры. Известную причину чиним сами и запускаем ещё раз — один раз; повтор той же
 * причины после починки, неизвестная причина и неудачная починка — окно вылета.
 */
export function guardCrash(info: CrashInfo, startedAt: number): void {
  const now = Date.now()
  const again = P.takeRecrash(info.profile, now)
  if (again) send(again.action, again.kind, again.steps, 'recrash')
  if (!hasTauri()) return toWindow(info)
  // Причины нет: ищем виновный мод по подозреваемому ядра.
  if (isUnknownKind(info.kind)) return void import('./crashCulpritRun').then((m) => m.culpritCrash(info, now)).catch(() => toWindow(info))
  const move = P.guardMove({ info, startedAt, now, history: P.guardHistory(info.profile, now), kept: P.keptMods(info.profile) })
  if (move.do === 'window') return toWindow(info)
  if (move.do === 'ram') void healRam(info, move.mb)
  else void heal(info, move)
}

/** Запуск сам доставил зависимости или переставил моды на нужную версию: одно уведомление. */
export function buildHealed(n: BuildHealed): void {
  const kind = P.prelaunchKind(n)
  const steps = healedSteps(n)
  const done = n.installed.length + n.moved.length > 0
  send('auto_prelaunch', kind, steps, done ? 'ok' : 'fail')
  if (!done) return
  P.recordAttempt(n.profile, { action: 'auto_prelaunch', kind, steps })
  showToast(P.healedText({ installed: n.installed.map(P.depTitle), moved: n.moved, off: [] }), 'ok')
}

function healedSteps(n: Pick<BuildHealed, 'installed' | 'moved' | 'failed'>): string {
  return [...n.installed.map((x) => 'install-dep:' + x), ...n.moved.map((x) => 'version:' + x), ...n.failed.map((x) => 'version-fail:' + x)].join(',').slice(0, 200)
}

/** Игрок починил сборку из окна вылета сам. */
export function guardManual(profile: string, kind: string | undefined, fix: string, arg: string | undefined, ok: boolean): void {
  waiting.delete(profile)
  const steps = fix === 'fix-plan' ? P.stepsCode(P.planSteps([{ kind: fix, label: '', arg }]) ?? []) : P.stepsCode([[fix, arg ?? '']])
  send('manual', kind || 'unknown', steps, ok ? 'ok' : 'fail')
}

/** «Играть» по сборке, окно вылета которой закрыли без починки: запуск как есть. */
export function guardLaunch(profile: string): void {
  const kind = waiting.get(profile)
  if (!kind) return
  waiting.delete(profile)
  send('force', kind, '', 'ok')
}

/** Ждём тишины: ни игры, ни запуска. false — так и не дождались. */
async function quiet(): Promise<boolean> {
  const until = Date.now() + SWEEP_WAIT_MS
  while (launchInProgress() || useGame.getState().list.length) {
    if (Date.now() > until) return false
    await sleep(60_000)
  }
  return true
}

let sweeping = false

/**
 * Обход сборок после старта лаунчера: те же проверки и шаги, что у «Играть» (недостающие
 * зависимости, моды под другую версию), по одной сборке с паузами. Так чинятся сборки, сломанные
 * до этой версии, — у всех, при следующем открытии. Итог — одно уведомление.
 */
export async function sweepBuilds(): Promise<void> {
  if (sweeping || !hasTauri() || !P.sweepDue()) return
  sweeping = true
  try {
    const names = P.sweepList(await listProfiles().catch(() => []))
    let fixed = 0
    for (const name of names) {
      await sleep(SWEEP_GAP_MS)
      if (!(await quiet())) return
      const n = await settleBuildDeps(name).catch(() => null)
      if (!n || !(n.installed.length + n.moved.length + n.failed.length)) continue
      const kind = P.prelaunchKind(n)
      const steps = healedSteps(n)
      const done = n.installed.length + n.moved.length > 0
      send('auto_startup', kind, steps, done ? 'ok' : 'fail')
      if (!done) continue
      fixed++
      P.recordAttempt(name, { action: 'auto_startup', kind, steps })
    }
    P.markSwept()
    if (fixed) showToast(P.sweepText(fixed), 'ok')
  } finally {
    sweeping = false
  }
}
