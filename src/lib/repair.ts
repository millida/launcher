import { hasTauri } from '../ipc/tauri'
import { applyCrashFix, auditDeps, checkUpdates, installDepItems, repairProfile } from '../ipc/commands'
import type { PlanItem, RepairReport } from '../ipc/commands'
import { listenLaunchProgress } from '../ipc/events'
import type { UnlistenFn } from '../ipc/tauri'
import { showToast, useUi } from '../state/ui'
import { trackFailure } from './telemetry'
import { forgetCrash, lastCrash, markFixApplied, type SavedCrash } from './crashMemory'
import { t, tx } from '../i18n'

export { fixMark, forgetCrash, lastCrash, markFixApplied, rememberCrash, type SavedCrash } from './crashMemory'

const STAGE_IDX: Record<string, number> = { files: 0, java: 1, assets: 2, content: 3, mod: 0, launch: 3 }

let running = false

/// Crash actions that change the set of mods. «Починить сборку» performs the
/// whole plan when the core made one, else the first of them: re-checking
/// hashes never removes a missing dependency or a conflicting jar, and that
/// is what the player pressed the button for.
const MOD_FIXES: readonly string[] = ['fix-plan', 'add-mod', 'install-deps', 'disable-mod']

export function modFixOf<T extends { kind: string; arg?: string }>(actions: readonly T[] | null | undefined): T | null {
  for (const kind of MOD_FIXES) {
    const hit = (actions ?? []).find((a) => a.kind === kind)
    if (hit) return hit
  }
  return null
}

export function repairChangedFiles(r: Pick<RepairReport, 'restored'>): boolean {
  return r.restored > 0
}

export const NOTHING_TO_REPAIR =
  t('Файлы игры в порядке — эту причину вылета автоматически не убрать. Нажми «Поддержка» или поделись логом')

export const repairRunning = () => running
let lastSummary = ''

/** Недостающие обязательные зависимости из аудита — без повторов. */
export function missingDeps(issues: { kind: string; fix: { source: string; project_id: string; version_id: string } | null }[]): PlanItem[] {
  const seen = new Set<string>()
  const out: PlanItem[] = []
  for (const i of issues) {
    if (i.kind !== 'missing' || !i.fix?.project_id) continue
    const key = i.fix.source + ':' + i.fix.project_id
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ source: i.fix.source, project_id: i.fix.project_id, ...(i.fix.version_id ? { version_id: i.fix.version_id } : {}) })
  }
  return out
}

const errMsg = (e: unknown) => String(e && (e as Error).message ? (e as Error).message : e).replace(/^Error:\s*/, '')

export interface PackRepair {
  /** Что поменяли — короткими строками. */
  done: string[]
  failed: string[]
  /** Вылет был, а автоматом его причину не убрать: дальше — Милли или поддержка. */
  unresolved: SavedCrash | null
  files: RepairReport | null
  filesText: string
}

/**
 * «Починить» на странице сборки: план последнего вылета → недостающие
 * зависимости → файлы по хешам. Всё локально и без аккаунта: те же команды
 * ядра, что у окна вылета и у Милли, с их проверками.
 */
export async function repairPack(profile: string): Promise<PackRepair | null> {
  if (!hasTauri()) {
    showToast(t('Доступно в приложении'), 'error')
    return null
  }
  if (running) {
    showToast(t('Починка уже идёт'))
    return null
  }
  const done: string[] = []
  const failed: string[] = []
  const crash = lastCrash(profile)
  const fix = modFixOf(crash?.actions)
  if (fix) {
    try {
      const msg = await applyCrashFix(profile, fix.kind, fix.arg ?? '')
      done.push(String(msg || t('причина вылета убрана')).replace(/\.?\s*Запусти игру ещё раз\.?$/, ''))
      forgetCrash(profile)
    } catch (e) {
      failed.push(errMsg(e))
    }
  }
  const audit = await auditDeps(profile).catch(() => null)
  const deps = missingDeps(audit?.issues ?? [])
  if (deps.length) {
    try {
      const rep = await installDepItems(profile, 'mod', deps)
      if (rep.installed.length) done.push(t('поставлены зависимости: {list}', { list: fileList(rep.installed) }))
      if (rep.failed.length) failed.push(t('не встали: {list}', { list: fileList(rep.failed) }))
    } catch (e) {
      failed.push(errMsg(e))
    }
  }
  const files = await runRepair(profile, { quiet: true })
  if (files && repairChangedFiles(files)) done.push(t('перекачано файлов — {n}', { n: files.restored }))
  const unresolved = crash && !fix ? crash : null
  if (done.length) markFixApplied(profile, fix ? 'pack:' + fix.kind : deps.length ? 'pack:deps' : 'pack:files')
  const res: PackRepair = { done, failed, unresolved, files, filesText: lastSummary }
  showToast(packRepairText(res), failed.length && !done.length ? 'error' : 'ok')
  return res
}

export function packRepairText(r: Pick<PackRepair, 'done' | 'failed' | 'unresolved' | 'filesText'>): string {
  const head = r.done.length ? t('Готово: {list}. Запусти игру', { list: r.done.join('; ') }) : ''
  const fail = r.failed.length ? t('Не вышло: {list}', { list: r.failed.join('; ') }) : ''
  if (head || fail) return [head, fail].filter(Boolean).join('. ')
  if (r.unresolved) return t('Файлы в порядке, а причину вылета автоматом не убрать — Милли разберёт лог')
  return r.filesText || t('Всё на месте: файлы игры сверены по хешам')
}

function fileList(names: string[]): string {
  const head = names.slice(0, 3).join(', ')
  return names.length > 3 ? t('{names} и ещё {n}', { names: head, n: names.length - 3 }) : head
}

// Починка сверяет файлы по хешам, но устаревший мод — целый файл: сборка
// падает, а отчёт говорит «всё на месте». Число обновлений досчитываем тем же
// проверяльщиком, что и экран сборок, и дописываем в тот же итог.
function summary(r: RepairReport, outdated: number): string {
  const tail = outdated ? '. ' + t('Устарело модов — {n}, обнови их на экране сборки', { n: outdated }) : ''
  const refused = r.refused.length
    ? t('Починка не качает моды с незнакомых адресов: {list} — поставь их заново из каталога', { list: fileList(r.refused) })
    : ''
  if (r.broken.length) {
    return t('Файлы игры на месте, но не удалось восстановить: {list} — удали их и поставь заново', { list: fileList(r.broken) }) + (refused ? '. ' + refused : '') + tail
  }
  if (refused) return t('Файлы игры на месте.') + ' ' + refused + tail
  if (r.restored) return t('Готово: перекачано файлов — {restored}, проверено модов — {checked}', { restored: r.restored, checked: r.checked }) + tail
  if (r.checked) return t('Всё на месте: проверено модов — {n}, файлы игры сверены по хешам', { n: r.checked }) + tail
  return t('Всё на месте: файлы игры сверены по хешам') + tail
}

/// Progress travels on the same `launch-progress` channel as a launch, so the
/// repair reuses the prelaunch panel instead of leaving the button silent for
/// the minutes a full rehash takes.
export async function runRepair(profile: string, opts: { quiet?: boolean } = {}): Promise<RepairReport | null> {
  if (!hasTauri()) {
    showToast(t('Доступно в приложении'), 'error')
    return null
  }
  if (running) {
    showToast(t('Починка уже идёт'))
    return null
  }
  running = true
  const setPrelaunch = useUi.getState().setPrelaunch
  setPrelaunch({
    open: true,
    sub: profile === 'default' ? t('Быстрый запуск') : profile,
    stage: 0,
    pct: 2,
    msg: t('Готовимся…'),
    mode: 'repair',
  })
  let unlisten: UnlistenFn | null = null
  let finished = false
  const stop = () => {
    finished = true
    if (unlisten) unlisten()
    unlisten = null
  }
  listenLaunchProgress((p) => {
    setPrelaunch({ stage: STAGE_IDX[p.stage] ?? 0, pct: p.pct, msg: p.msg })
  }).then((u) => {
    if (!u) return
    if (finished) u()
    else unlisten = u
  })
  try {
    const report = await repairProfile(profile)
    // Сеть каталога могла не ответить — это не отменяет успешной починки.
    const outdated = await checkUpdates(profile, 'mod')
      .then((ups) => (ups ? ups.length : 0))
      .catch(() => 0)
    lastSummary = summary(report, outdated)
    if (!opts.quiet) showToast(lastSummary, report.broken.length || report.refused.length ? 'error' : 'ok')
    return report
  } catch (e) {
    const msg = String(e && (e as Error).message ? (e as Error).message : e).replace(/^Error:\s*/, '')
    trackFailure('repair', profile.length >= 2 ? msg.split(profile).join('<build>') : msg)
    showToast(/отмен/i.test(msg) ? t('Починка отменена') : t('Не удалось починить: {error}', { error: tx(msg) }), 'error')
    return null
  } finally {
    stop()
    running = false
    setPrelaunch({ open: false })
  }
}
