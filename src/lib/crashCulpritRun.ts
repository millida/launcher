// Вылет с неизвестной причиной: виновного мода выключаем сами, библиотеку обновляем или
// отдаём окну. Решения — crashCulprit.ts; общие кирпичи (уведомление «Вернуть», телеметрия,
// окно вылета) — из crashGuard.ts.
import { applyCrashFix, listContent } from '../ipc/commands'
import { modDependents } from '../ipc/modTools'
import type { CrashInfo } from '../ipc/events'
import { showToast, useUi } from '../state/ui'
import { t } from '../i18n'
import { waitGameGone } from './autoHeal'
import { realLaunch } from './launch'
import { markFixApplied } from './repair'
import { REVERT_TOAST_MS, revertAction, send, toWindow } from './crashGuard'
import { culpritCode, culpritMove, disabledText, suspectsOf, type CulpritMove } from './crashCulprit'
import * as P from './crashGuardPlan'

const KIND = 'unknown'

export async function culpritCrash(info: CrashInfo, now = Date.now()): Promise<void> {
  const { profile } = info
  if (!profile) return toWindow(info)
  const mods = await listContent(profile, 'mod').catch(() => null)
  if (!mods) return toWindow(info)
  const suspects = suspectsOf(info)
  const dependents = suspects.length === 1 ? await modDependents(profile, suspects).catch(() => null) : []
  const move = culpritMove({ info, mods, dependents, history: P.guardHistory(profile, now), kept: P.keptMods(profile), now })
  if (move.do === 'window') {
    send('culprit_window', KIND, '', 'ok', move.role)
    return toWindow(info, move.verdict)
  }
  await fix(info, move)
}

async function fix(info: CrashInfo, move: Exclude<CulpritMove, { do: 'window' }>): Promise<void> {
  const { profile } = info
  const off = move.do === 'disable'
  const code = culpritCode(off ? 'disable' : 'update', move.file)
  P.recordAttempt(profile, { action: 'auto_after_crash', kind: KIND, steps: code })
  const setPrelaunch = useUi.getState().setPrelaunch
  setPrelaunch({ open: true, sub: profile, stage: 0, pct: 4, msg: t('Чиним сборку…'), mode: 'repair' })
  try {
    if (off) await applyCrashFix(profile, 'disable-mod', move.file)
    else await applyCrashFix(profile, 'fix-plan', JSON.stringify([['set-mod-version', move.arg]]))
  } catch {
    setPrelaunch({ open: false })
    send('auto_after_crash', KIND, code, 'fail', move.role)
    return toWindow(info, { role: move.role, title: move.title, dependents: move.do === 'update' ? move.dependents : 0 })
  }
  send('auto_after_crash', KIND, code, 'ok', move.role)
  markFixApplied(profile, 'auto:' + KIND)
  const free = await waitGameGone(profile)
  setPrelaunch({ open: false })
  if (off) showToast(disabledText(move.title), 'ok', undefined, revertAction(profile, KIND, [move.file]), REVERT_TOAST_MS)
  else showToast(P.healedText({ installed: [], moved: [move.title], off: [] }), 'ok')
  if (free) realLaunch(profile)
}
