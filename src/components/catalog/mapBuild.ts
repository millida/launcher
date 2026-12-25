import { createProfile, deleteProfile, deleteWorld, installCatalogFile, listWorlds, worldDetails } from '../../ipc/commands'
import type { ContentInstall } from '../../ipc/commands'
import { track, trackFailure } from '../../lib/telemetry'
import { useMods } from '../../state/mods'
import { useProfiles } from '../../state/profiles'
import { showToast } from '../../state/ui'
import { t } from '../../i18n'

/*
 * Карта открывается в той версии игры, в которой сохранён её мир. В версии новее игра встречает
 * игрока вопросом «Создать резервную копию перед обновлением мира?», в версии старее мир не
 * открывает вовсе. На странице карты этой версии нет: из 53 карт каталога в 13 мир сохранён не в
 * самой старой из перечисленных версий (24.12.2026), поэтому её читают из самого мира.
 */

const RELEASE = /^\d+\.\d+(\.\d+)?$/

function older(a: string, b: string): number {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** С какой версии начать: самая старая из перечисленных угадывает версию мира чаще других. */
export function firstGuess(versions: readonly string[]): string | null {
  return versions.filter((v) => RELEASE.test(v)).sort(older)[0] ?? null
}

interface BuildLike {
  name: string
  version: string
  loader?: string | null
  fabric?: boolean
}

/** Своя сборка этой версии: без загрузчика вперёд, моды в чужой карте только мешают. */
export function buildOfVersion<T extends BuildLike>(builds: readonly T[], version: string): T | null {
  const same = builds.filter((b) => b.version === version)
  return same.find((b) => (b.loader || (b.fabric ? 'fabric' : 'vanilla')) === 'vanilla') ?? same[0] ?? null
}

export interface MapBuild {
  name: string
  /** Сборку завели ради этой карты: не подошла по версии — её можно убрать. */
  made: boolean
}

/** Сборка нужной версии: своя или новая. null — такой версии у нас нет. */
export async function buildForMap(title: string, version: string): Promise<MapBuild | null> {
  const own = buildOfVersion(useProfiles.getState().profiles, version)
  if (own) return { name: own.name, made: false }
  try {
    const p = await createProfile(title.slice(0, 24), version, false, 'vanilla', null)
    track('build_create', { mc: version, loader: 'vanilla', from: 'map' })
    await useProfiles.getState().refresh()
    return { name: p.name, made: true }
  } catch (e) {
    trackFailure('build_create', e, { step: 'create', from: 'map', mc: version, loader: 'vanilla' })
    return null
  }
}

async function worldVersion(build: string, folder: string): Promise<string> {
  const all = await worldDetails(build).catch(() => [])
  return all.find((w) => w.folder === folder)?.version ?? ''
}

export interface MapFile {
  slug: string
  title: string
  fileId: string
  sha1?: string | null
}

export interface PlacedMap {
  build: string
  folder: string
}

/**
 * Мир уже лежит в [at]; если он сохранён в другой версии игры, переезжает в сборку этой версии.
 * Не вышло завести сборку или скачать ещё раз — мир остаётся где лёг: играть в него можно и так.
 */
export async function settleMap(map: MapFile, at: MapBuild, folder: string): Promise<PlacedMap> {
  const here: PlacedMap = { build: at.name, folder }
  const wanted = await worldVersion(at.name, folder)
  const mine = useProfiles.getState().profiles.find((p) => p.name === at.name)?.version ?? ''
  if (!RELEASE.test(wanted) || wanted === mine) return here
  const right = await buildForMap(map.title, wanted)
  if (!right || right.name === at.name) return here
  // Второе скачивание идёт уже без кнопки: без этой строки большая карта выглядела бы зависшей.
  showToast(t('Скачивание…'))
  const placed: ContentInstall | null = await installCatalogFile(right.name, 'world', map.slug, map.fileId, map.title, map.sha1).catch(() => null)
  if (!placed?.file) {
    if (right.made) await dropEmpty(right.name)
    return here
  }
  await leave(at, folder)
  return { build: right.name, folder: placed.file }
}

/** Убрать за собой: мир из неподошедшей сборки, а если её завели ради карты и она пуста — и саму сборку. */
async function leave(at: MapBuild, folder: string): Promise<void> {
  try {
    await deleteWorld(at.name, folder)
  } catch {
    /* лишний мир в сборке игре не мешает */
  }
  if (at.made) await dropEmpty(at.name)
}

/** Сборку, заведённую ради карты, — только пока в ней нет ни одного мира. */
async function dropEmpty(build: string): Promise<void> {
  try {
    if ((await listWorlds(build)).length > 0) return
    await deleteProfile(build)
    await useProfiles.getState().refresh()
  } catch {
    /* пустая сборка останется в списке, игрок уберёт её сам */
  }
}

/** Дальше каталог и лобби показывают сборку, в которой карта и открыта. */
export function followMap(build: string): void {
  useProfiles.getState().setSelected(build)
  useMods.getState().scopeTo(build)
}
