import { beforeEach, describe, expect, mock, test } from 'bun:test'

interface Build { name: string; version: string; loader: string }
let builds: Build[] = []
let worlds: Record<string, { folder: string; version: string }[]> = {}
let saved = ''
const calls: string[] = []
let refuseBuild = false
let refuseDownload = false

mock.module('../../ipc/commands', () => ({
  createProfile: async (name: string, version: string) => {
    if (refuseBuild) throw new Error('нет такой версии')
    calls.push(`сборка ${name} ${version}`)
    builds.push({ name, version, loader: 'vanilla' })
    return { name }
  },
  deleteProfile: async (name: string) => {
    calls.push(`убрать сборку ${name}`)
    builds = builds.filter((b) => b.name !== name)
    return builds
  },
  deleteWorld: async (build: string, folder: string) => {
    calls.push(`убрать мир ${build}/${folder}`)
    worlds[build] = (worlds[build] ?? []).filter((w) => w.folder !== folder)
  },
  installCatalogFile: async (build: string) => {
    if (refuseDownload) throw new Error('сеть')
    calls.push(`скачать в ${build}`)
    worlds[build] = [...(worlds[build] ?? []), { folder: 'Карта', version: saved }]
    return { file: 'Карта' }
  },
  listWorlds: async (build: string) => worlds[build] ?? [],
  worldDetails: async (build: string) => worlds[build] ?? [],
}))
mock.module('../../lib/telemetry', () => ({ track() {}, trackFailure() {} }))
mock.module('../../state/mods', () => ({ useMods: { getState: () => ({ scopeTo() {} }) } }))
mock.module('../../state/ui', () => ({ showToast() {} }))
mock.module('../../i18n', () => ({ t: (s: string) => s }))
mock.module('../../state/profiles', () => ({
  useProfiles: { getState: () => ({ profiles: builds, refresh: async () => {}, setSelected() {} }) },
}))

const { buildForMap, buildOfVersion, firstGuess, settleMap } = await import('./mapBuild')
const MAP = { slug: 'voidblock', title: 'Voidblock', fileId: 'f1' }

/** Мир скачан в [build] и сохранён в версии [version]. */
const lay = (build: string, version: string) => {
  saved = version
  worlds = { [build]: [{ folder: 'Карта', version }] }
}

beforeEach(() => {
  builds = []
  worlds = {}
  calls.length = 0
  refuseBuild = refuseDownload = false
})

describe('версия карты', () => {
  test('начинает с самой старой из перечисленных, снапшоты не считает', () => {
    expect(firstGuess(['26.3', '26.1-snapshot', '26.1.2', '26.1'])).toBe('26.1')
    expect(firstGuess(['1.9', '1.12.2', '1.10'])).toBe('1.9')
    expect(firstGuess(['25w05a'])).toBeNull()
    expect(firstGuess([])).toBeNull()
  })

  test('своя сборка этой версии важнее новой, без модов важнее, чем с модами', () => {
    const list = [
      { name: 'Моды', version: '26.1', loader: 'fabric' },
      { name: 'Чистая', version: '26.1', loader: 'vanilla' },
    ]
    expect(buildOfVersion(list, '26.1')?.name).toBe('Чистая')
    expect(buildOfVersion(list.slice(0, 1), '26.1')?.name).toBe('Моды')
    expect(buildOfVersion(list, '1.20.1')).toBeNull()
  })

  test('нет сборки — заводит, нет версии у нас — выбирает игрок', async () => {
    expect(await buildForMap('Voidblock', '26.1')).toEqual({ name: 'Voidblock', made: true })
    refuseBuild = true
    expect(await buildForMap('Старая', '1.2.5')).toBeNull()
  })
})

describe('мир сохранён не в той версии, что угадали', () => {
  test('совпало — ничего не трогает', async () => {
    builds = [{ name: 'Voidblock', version: '26.1', loader: 'vanilla' }]
    lay('Voidblock', '26.1')
    expect(await settleMap(MAP, { name: 'Voidblock', made: true }, 'Карта')).toEqual({ build: 'Voidblock', folder: 'Карта' })
    expect(calls).toEqual([])
  })

  test('переезжает в сборку версии мира, заведённую зря сборку убирает', async () => {
    builds = [
      { name: 'Voidblock', version: '1.12', loader: 'vanilla' },
      { name: 'Моя', version: '1.12.1', loader: 'vanilla' },
    ]
    lay('Voidblock', '1.12.1')
    expect(await settleMap(MAP, { name: 'Voidblock', made: true }, 'Карта')).toEqual({ build: 'Моя', folder: 'Карта' })
    expect(calls).toEqual(['скачать в Моя', 'убрать мир Voidblock/Карта', 'убрать сборку Voidblock'])
  })

  test('сборку игрока не удаляет, даже опустевшую', async () => {
    builds = [{ name: 'Моя', version: '26.3', loader: 'vanilla' }]
    lay('Моя', '26.1')
    expect((await settleMap(MAP, { name: 'Моя', made: false }, 'Карта')).build).toBe('Voidblock')
    expect(calls).not.toContain('убрать сборку Моя')
  })

  test('сеть пропала или версии нет — мир остаётся, где лёг', async () => {
    builds = [{ name: 'Моя', version: '26.3', loader: 'vanilla' }]
    lay('Моя', '26.1')
    refuseDownload = true
    expect(await settleMap(MAP, { name: 'Моя', made: false }, 'Карта')).toEqual({ build: 'Моя', folder: 'Карта' })
    expect(builds.map((b) => b.name)).toEqual(['Моя'])
    refuseBuild = true
    builds = [{ name: 'Моя', version: '26.3', loader: 'vanilla' }]
    expect((await settleMap(MAP, { name: 'Моя', made: false }, 'Карта')).build).toBe('Моя')
    expect(worlds['Моя']).toHaveLength(1)
  })

  test('мир без версии (до 1.9) и снапшот остаются в угаданной сборке', async () => {
    builds = [{ name: 'Моя', version: '1.8', loader: 'vanilla' }]
    for (const version of ['', '26.2 Snapshot 3']) {
      lay('Моя', version)
      expect((await settleMap(MAP, { name: 'Моя', made: false }, 'Карта')).build).toBe('Моя')
    }
  })
})
