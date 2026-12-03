import { clearCache, disableModsNamed, freeDiskSpace, restoreRemovedDeps, setProfileLoader } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { t } from '../i18n'
import { surfaceLaunchFailure } from './launchHold'
import { uiChoice } from '../state/confirm'
import { useMcVersionList } from '../state/mcVersionList'
import { refreshProfiles, useProfiles } from '../state/profiles'
import { showToast } from '../state/ui'
import { classifyLaunchError, diskShortage, type LaunchFix } from './launchFixKind'

export { classifyLaunchError }
import { loaderFallbacks } from './launchFixLoader'
import { LOADER_IDS, type LoaderId } from './loaderSupport'

const loaderName = (id: LoaderId): string =>
  id === 'vanilla' ? t('Ванилла') : id === 'legacyfabric' ? 'Legacy Fabric' : id === 'neoforge' ? 'NeoForge' : id[0]!.toUpperCase() + id.slice(1)

/// The launch failed on something the player can mend with one button. Resolves true when the
/// launch should be tried again right away.
export async function offerLaunchFix(profile: string, fix: LaunchFix): Promise<boolean> {
  if (fix.kind === 'dep') return offerDep(profile, fix.pairs)
  if (fix.kind === 'loader') return offerLoader(profile, fix.loader)
  return offerDisk(false)
}

async function offerDep(profile: string, pairs: { dep: string; by: string }[]): Promise<boolean> {
  const dep = pairs[0]!.dep
  const by = [...new Set(pairs.map((p) => p.by))]
  const choice = await uiChoice(t('«{dep}» нужен моду «{by}»', { dep, by: by.join(', ') }), {
    title: t('Не хватает мода'),
    confirmLabel: t('Вернуть {dep}', { dep }),
    altLabel: t('Отключить «{title}»', { title: by[0]! }),
    cancelLabel: t('Закрыть'),
    danger: false,
  })
  if (choice === 'yes') {
    const ok = await restoreRemovedDeps(profile).catch(() => false)
    if (!ok) showToast(t('Не удалось вернуть «{dep}»', { dep }), 'error')
    return ok
  }
  if (choice === 'alt') {
    await disableModsNamed(profile, by).catch(() => 0)
    showToast(t('Выключили «{by}»', { by: by.join(', ') }))
    return true
  }
  return false
}

async function offerLoader(profile: string, loader: LoaderId): Promise<boolean> {
  const p = useProfiles.getState().profiles.find((x) => x.name === profile)
  if (!p) return false
  const kind = useMcVersionList.getState().list.find((v) => v.id === p.version)?.kind || 'release'
  const [first, second] = loaderFallbacks(p.version, kind).filter((l) => l !== loader && LOADER_IDS.includes(l))
  if (!first) return false
  const choice = await uiChoice(t('{loader} не поддерживает {version}', { loader: loaderName(loader), version: p.version }), {
    title: t('Нужен другой загрузчик'),
    confirmLabel: t('Сменить на {loader}', { loader: loaderName(first) }),
    altLabel: second ? t('Сменить на {loader}', { loader: loaderName(second) }) : undefined,
    cancelLabel: t('Закрыть'),
    danger: false,
  })
  const to = choice === 'yes' ? first : choice === 'alt' ? second : null
  if (!to) return false
  await setProfileLoader(profile, p.version, to, null)
  await refreshProfiles()
  showToast(t('Загрузчик сменён на {loader}', { loader: loaderName(to) }))
  return false
}

/// «Нужно N ГБ, свободно M ГБ» with a button that empties the launcher's cache. Resolves true when
/// the launch may go on: room was made, or the player chose to play anyway (`early` only).
export async function offerDisk(early: boolean, known?: { need: string; free: string }): Promise<boolean> {
  const short = known ?? diskShortage(await freeDiskSpace().catch(() => null)) ?? { need: '2', free: '0' }
  const choice = await uiChoice(t('Нужно {need} ГБ, свободно {free} ГБ', short), {
    title: t('Не хватает места'),
    confirmLabel: t('Очистить кэш'),
    altLabel: early ? t('Всё равно играть') : undefined,
    cancelLabel: t('Закрыть'),
    danger: false,
  })
  if (choice === 'alt') return true
  if (choice !== 'yes') return false
  await clearCache().catch(() => 0)
  showToast(t('Кэш очищен'))
  const left = diskShortage(await freeDiskSpace().catch(() => null))
  if (left) {
    showToast(t('Нужно {need} ГБ, свободно {free} ГБ', left), 'error')
    return false
  }
  return true
}

/// Before the launch downloads anything: true when it may go on (room, or the player chose to).
export async function roomBeforeLaunch(): Promise<boolean> {
  if (!hasTauri()) return true
  const short = diskShortage(await freeDiskSpace().catch(() => null))
  if (!short) return true
  surfaceLaunchFailure()
  return offerDisk(true, short)
}
