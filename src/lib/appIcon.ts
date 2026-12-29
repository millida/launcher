import { hasTauri } from '../ipc/tauri'
import { setAppIcon } from '../ipc/commands'
import { readPref, writePref } from './prefs'
import { hasMillidaAccount } from './api'
import { loadInvites } from './referrals'
import { usePlus } from '../state/plus'
import { loadPlus } from './gameProfile'
import { effectiveIcon, isIconId } from './appIconRules'
import type { AppIconId, IconAccess } from './appIconRules'

export { effectiveIcon, iconUnlocked, isIconId, shownIcons } from './appIconRules'
export type { AppIconDef, AppIconId, IconAccess } from './appIconRules'

export function chosenIcon(): AppIconId {
  const v = readPref('m-app-icon', 'default')
  return isIconId(v) ? v : 'default'
}

export async function applyAppIcon(id: AppIconId): Promise<void> {
  if (!hasTauri()) return
  await setAppIcon(id).catch(() => {})
}

export function pickAppIcon(id: AppIconId) {
  writePref('m-app-icon', id)
  return applyAppIcon(id)
}

/// На каждом старте: macOS возвращает Dock к иконке бандла после перезапуска,
/// а Windows — к иконке из .exe.
export async function syncAppIcon(): Promise<void> {
  const chosen = chosenIcon()
  if (chosen === 'default' || !hasTauri()) return
  if (!hasMillidaAccount()) return
  const [invites, progress, status] = await Promise.all([
    loadInvites().catch(() => null),
    import('./rubies').then((m) => m.loadEconomyProgress()).catch(() => null),
    loadPlus().catch(() => null),
  ])
  // A missing answer reads as «locked» and would swap the chosen icon for the default one while the API is down.
  if (!invites || !progress || !status) return
  usePlus.getState().setTier(status.active ? status.tier ?? 'PLUS' : null)
  const plus = usePlus.getState()
  const access: IconAccess = {
    plus: plus.active,
    diamond: plus.diamond,
    perks: (invites.perks ?? []).map((p) => p.id),
    hours: progress.hours ?? 0,
    points: progress.points ?? 0,
  }
  await applyAppIcon(effectiveIcon(chosen, access))
}
