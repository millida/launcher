import type { LobbyMode } from '../state/lobbyMode'
import { targetsAnarchy } from './ownServer'

/** Сцена за интерфейсом: картинка во всё окно. */
export interface Scene {
  src: string
  /** Что кадрирование держит в поле зрения. */
  at?: string
  /** Тон и насыщенность подложек; у чужой обложки считается на месте (motion/palette.ts). */
  ink?: string
  /** Поверх сцены — плотный экран (каталог): картинка темнее по всему окну, ярче только справа сверху. */
  dim?: boolean
  /** Обложка сборки: на ней обычно логотип крупными буквами, и он спорит с названием. От картинки остаются цвет и свет. */
  soft?: boolean
}

/** Арты обновлений Mojang 1280×720: сами версии — public/versions, остальные — public/scenes. Тон снят с картинки. */
const ARTS: Record<string, { at: string; ink: string }> = {
  '1.12.2': { at: '50% 60%', ink: '197 48%' },
  '1.16.5': { at: '50% 50%', ink: '11 48%' },
  '1.19.2': { at: '60% 40%', ink: '45 42%' },
  '1.20.1': { at: '50% 0%', ink: '17 42%' },
  '1.21.1': { at: '55% 50%', ink: '18 37%' },
  '1.21.4': { at: '60% 40%', ink: '18 38%' },
  '1.21.11': { at: '60% 60%', ink: '39 42%' },
  '26.1.2': { at: '50% 60%', ink: '46 48%' },
  '26.2': { at: '60% 50%', ink: '203 48%' },
  '26.3': { at: '55% 50%', ink: '12 48%' },
  aquatic: { at: '55% 50%', ink: '216 47%' },
  village: { at: '55% 50%', ink: '21 35%' },
  bees: { at: '60% 50%', ink: '77 48%' },
  caves: { at: '50% 50%', ink: '265 31%' },
  cliffs: { at: '60% 50%', ink: '203 41%' },
  swamp: { at: '65% 50%', ink: '132 44%' },
  trails: { at: '80% 50%', ink: '265 34%' },
  spring: { at: '50% 50%', ink: '110 34%' },
  skies: { at: '60% 50%', ink: '18 48%' },
  copper: { at: '55% 50%', ink: '20 41%' },
  trials: { at: '65% 50%', ink: '12 48%' },
  harvest: { at: '60% 50%', ink: '18 48%' },
}
/** Крупный кадр лежит с артами версий; у 1.20.1 там логотип под самым меню, поэтому у сцены свой, без него. */
const OLD_HOME = new Set(['1.12.2', '1.16.5', '1.19.2', '1.21.1', '1.21.4', '1.21.11', '26.1.2', '26.2', '26.3'])

/** Самая новая версия со своим артом. */
export const NEWEST = '26.3'

/** Линия версии → её арты, первый — главный. Соседние сборки одной версии берут следующие. */
const LINES: [from: [number, number], arts: string[]][] = [
  [[26, 0], ['26.3', '26.2', '26.1.2', 'harvest']],
  [[1, 21], ['1.21.1', 'copper', 'spring', '1.21.11', 'skies', '1.21.4', 'trials']],
  [[1, 20], ['1.20.1', 'trails', 'bees', 'swamp']],
  [[1, 19], ['1.19.2', 'swamp', 'cliffs', 'caves']],
  [[1, 17], ['caves', 'cliffs', 'swamp']],
  [[1, 14], ['1.16.5', 'bees', 'village', 'aquatic']],
  [[0, 0], ['1.12.2', 'aquatic', 'village', 'bees']],
]
/** Внутри линии у малых версий свои главные: 1.21.4 — не Tricky Trials. */
const OWN: [test: RegExp, art: string][] = [
  [/^1\.21\.[234]$/, '1.21.4'],
  [/^1\.21\.5$/, 'spring'],
  [/^1\.21\.[678]$/, 'skies'],
  [/^1\.21\.(9|10)$/, 'copper'],
  [/^1\.21\.11$/, '1.21.11'],
  [/^1\.15/, 'bees'],
  [/^1\.14/, 'village'],
  [/^1\.13/, 'aquatic'],
  [/^26\.1(\.|$)/, '26.1.2'],
  [/^26\.2(\.|$)/, '26.2'],
]

function artsOf(version: string): string[] {
  const [a = 0, b = 0] = version.split('.').map((x) => parseInt(x, 10) || 0)
  const arts = LINES.find(([[x, y]]) => a > x || (a === x && b >= y))![1]
  const own = OWN.find(([re]) => re.test(version))?.[1]
  return own ? [own, ...arts.filter((x) => x !== own)] : arts
}

const sceneOf = (id: string): Scene => ({
  src: OLD_HOME.has(id) ? '/versions/' + id + '@2x.webp' : '/scenes/' + id + '.webp',
  ...ARTS[id]!,
})

export const versionScene = (version: string): Scene => sceneOf(artsOf(version)[0]!)

let made: { key: string; by: Map<string, Scene> } | null = null

/** Сцена своей сборки без обложки. Три сборки на 1.21.1 — три разных арта: берётся наименее занятый, свой — первым. */
export function buildScene(name: string, version: string, all: readonly { name: string; version: string }[]): Scene {
  const key = all.map((p) => p.name + '\n' + p.version).join('\n')
  if (made?.key !== key) {
    const by = new Map<string, Scene>()
    const used = new Map<string, number>()
    for (const p of all) {
      const id = artsOf(p.version).reduce((best, x) => ((used.get(x) ?? 0) < (used.get(best) ?? 0) ? x : best))
      used.set(id, (used.get(id) ?? 0) + 1)
      by.set(p.name, sceneOf(id))
    }
    made = { key, by }
  }
  return made.by.get(name) ?? versionScene(version)
}

export const coverScene = (cover: string): Scene => ({ src: cover, at: '50% 30%' })

/** Что стоит в «Сегодня играем». У сервера баннер рекламный и мелкий, поэтому сцена — арт версии, на которой он живёт. */
export function modeScene(mode: LobbyMode | null): Scene | null {
  if (!mode) return null
  if (mode.kind === 'version') return versionScene(mode.version)
  if (mode.kind === 'premium') return mode.cover ? coverScene(mode.cover) : null
  if (mode.kind === 'server') return targetsAnarchy(mode) ? sceneOf('1.16.5') : versionScene(mode.versions[mode.versions.length - 1] ?? NEWEST)
  return null
}
