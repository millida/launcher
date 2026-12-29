import { beforeEach, describe, expect, mock, test } from 'bun:test'

// Скачанное обновление живёт на диске у ядра, а не в памяти окна (R2 ревью 27.10.2026):
// новая страница его подхватывает, не качает заново, а выход ставит готовое.
const realTimeout = globalThis.setTimeout
// «Через 15 с тишины» в тесте — сразу.
globalThis.setTimeout = ((fn: () => void, ms?: number) => realTimeout(fn, (ms ?? 0) >= 10_000 ? 0 : ms)) as typeof setTimeout
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  configurable: true,
})

interface Staged {
  version: string
  path: string
  started: boolean
}
let staged: Staged | null = null
const calls = { stage: 0, stageSkipsDelta: [] as Array<boolean | undefined>, deltaAsked: 0, run: [] as Array<[string, boolean | undefined]>, showAfter: 0, exit: 0, pluginDownload: 0, pluginCheck: 0, fallbackCheck: 0 }
let flatpak = false
let manifest = { version: '2.0.302', critical: false }
let stageFails = false
let pluginFindsVersion: string | null = '2.0.302'
let pluginHangs = false
let pluginFailsTimes = 0
const reported: unknown[] = []
let games: string[] = []
let runFails = ''
let undone: string | null = null
const pluginCheckOptions: Array<{ timeout?: number } | undefined> = []
const toasts: Array<[string, string | undefined]> = []
/** С чем ядро спрашивали о запасном канале: ручная проверка берёт раздачу по долям, какой бы доля ни была. */
const askedByHand: boolean[] = []

mock.module('../ipc/tauri', () => ({ hasTauri: () => true, tauri: () => null }))
mock.module('../ipc/commands', () => ({
  appVersion: async () => '2.0.300',
  isFlatpak: async () => flatpak,
  runningGames: async () => games,
  showAfterUpdate: async () => void calls.showAfter++,
  updateFallbackCheck: async (byHand?: boolean) => {
    calls.fallbackCheck++
    askedByHand.push(!!byHand)
    return manifest.version === undone ? null : { version: manifest.version, notes: '', url: '', file: 'f', signature: 's', source: '', critical: manifest.critical }
  },
  updateFallbackRun: async (path: string, restart?: boolean) => {
    calls.run.push([path, restart])
    if (runFails) throw new Error(runFails)
    return { version: '', path, started: true }
  },
  updateFallbackStage: async (skipDelta?: boolean) => {
    calls.stage++
    calls.stageSkipsDelta.push(skipDelta)
    if (stageFails) throw new Error('нет сети')
    staged = { version: manifest.version, path: '/updates/new.exe', started: false }
    return staged
  },
  updateStaged: async () => staged,
  updateUndone: async () => undone,
  updateStableReturnStage: async () => null,
  // Патча в этих сценариях нет: обычный путь.
  updateDeltaStage: async () => {
    calls.deltaAsked++
    return null
  },
}))
mock.module('@tauri-apps/plugin-updater', () => ({
  check: async (opts?: { timeout?: number }) => {
    calls.pluginCheck++
    pluginCheckOptions.push(opts)
    if (pluginFailsTimes > 0) {
      pluginFailsTimes--
      throw new Error('error sending request for url (https://launcher-storage.millida.net/v2/latest.json)')
    }
    if (pluginHangs) return new Promise(() => {})
    if (!pluginFindsVersion) return null
    return {
      version: pluginFindsVersion,
      body: '',
      rawJson: {},
      download: async () => void calls.pluginDownload++,
      install: async () => {},
    }
  },
}))
mock.module('@tauri-apps/plugin-process', () => ({
  exit: async () => void calls.exit++,
  relaunch: async () => {},
}))
mock.module('./prefs', () => ({ readPref: (_k: string, d: string) => d, writePref: () => {}, hydratePrefs: async () => {}, flushPrefs: async () => {} }))
mock.module('../state/ui', () => ({ showToast: (text: string, kind?: string) => void toasts.push([text, kind]) }))
mock.module('./api', () => ({ openExt: () => {} }))
mock.module('./crash', () => ({ reportError: async (_w: string, e: unknown) => void reported.push(e) }))
mock.module('./telemetry', () => ({
  cancelAppExit: () => {},
  track: () => {},
  trackAppExit: () => {},
  trackFailure: () => {},
}))

const U = await import('./updater')
const { useUpdate } = await import('../state/update')
const settle = () => new Promise((r) => realTimeout(r, 30))

describe('обновление лаунчера лежит на диске у ядра', () => {
  beforeEach(() => {
    U.__resetUpdaterForTests()
    useUpdate.setState({ version: null, staged: false, busy: false, manual: false, failed: false, bootPhase: 'idle', bootPct: 0 })
    staged = null
    flatpak = false
    stageFails = false
    manifest = { version: '2.0.302', critical: false }
    pluginFindsVersion = '2.0.302'
    pluginHangs = false
    pluginFailsTimes = 0
    reported.length = 0
    games = []
    pluginCheckOptions.length = 0
    toasts.length = 0
    calls.stage = 0
    calls.stageSkipsDelta = []
    calls.deltaAsked = 0
    calls.run = []
    calls.showAfter = 0
    calls.exit = 0
    calls.pluginDownload = 0
    calls.pluginCheck = 0
    calls.fallbackCheck = 0
  })

  describe('Flatpak', () => {
    beforeEach(() => {
      flatpak = true
    })

    test.each([
      ['bootUpdate', U.bootUpdate, false],
      ['autoUpdate', U.autoUpdate, null],
    ] as const)('%s не запрашивает общий CDN', async (_name, update, result) => {
      expect(await update()).toBe(result)
      expect(calls.pluginCheck).toBe(0)
      expect(calls.fallbackCheck).toBe(0)
    })

    test('ручная проверка не объявляет версию и подсказывает команду Flatpak', async () => {
      expect(await U.checkForUpdate(true)).toBeNull()
      expect(U.pendingUpdate()).toBeNull()
      expect(useUpdate.getState().version).toBeNull()
      expect(toasts).toHaveLength(1)
      expect(toasts[0]?.[0]).toContain('flatpak update net.millida.launcher')
    })

    test('тихая проверка не показывает тост', async () => {
      expect(await U.checkForUpdate()).toBeNull()
      expect(toasts).toEqual([])
    })
  })

  test('новое окно подхватывает скачанное ядром и показывает «готово», ничего не качая', async () => {
    staged = { version: '2.0.302', path: '/updates/x.exe', started: false }
    expect(await U.adoptStaged()).toBe('2.0.302')
    expect(U.updateReady(), 'выход из трея теперь знает, что ставить').toBe(true)
    expect(useUpdate.getState().staged).toBe(true)
    expect(U.pendingUpdate()?.version).toBe('2.0.302')
    expect(calls.stage + calls.pluginDownload).toBe(0)
  })

  test('на диске ничего нет — окно остаётся без «готово»', async () => {
    expect(await U.adoptStaged()).toBeNull()
    expect(U.updateReady()).toBe(false)
  })

  test('скачанное в прошлый раз ставится при запуске, ничего не качая заново', async () => {
    staged = { version: '2.0.302', path: '/updates/x.exe', started: false }
    expect(await U.bootUpdate(), 'запуск уходит в установку').toBe(true)
    expect(calls.pluginCheck).toBe(1)
    expect(calls.stage, 'ядро не просят скачать то, что уже лежит на диске').toBe(0)
    expect(calls.pluginDownload, 'плагин не качает в память окна').toBe(0)
    expect(calls.run, 'игрок ждёт, что запуск обновит лаунчер, а не только выход из трея').toEqual([['/updates/x.exe', undefined]])
    expect(calls.exit).toBe(1)
  })

  test('идёт игра — скачанное ждёт выхода: окно открыли заново, а ядро держит игру', async () => {
    staged = { version: '2.0.302', path: '/updates/x.exe', started: false }
    games = ['arcania']
    expect(await U.bootUpdate()).toBe(false)
    await settle()
    expect(calls.run, 'установка убила бы запущенную игру').toEqual([])
    expect(calls.stage).toBe(0)
    expect(useUpdate.getState().staged).toBe(true)
  })

  test('вышла версия новее скачанной — ядро качает её на диск, плагин не нужен', async () => {
    staged = { version: '2.0.301', path: '/updates/old.exe', started: false }
    await U.bootUpdate()
    await settle()
    expect(calls.stage).toBe(1)
    expect(calls.pluginDownload).toBe(0)
    expect(calls.run, 'старое скачанное не ставится, когда вышла версия новее').toEqual([])
    expect(U.updateReady()).toBe(true)
  })

  test('первая загрузка обычного выпуска идёт через ядро, на диск', async () => {
    await U.bootUpdate()
    await settle()
    expect(calls.stage).toBe(1)
    expect(calls.pluginDownload, 'скачанное плагином пропало бы вместе с окном').toBe(0)
  })

  // С3 второго ревью: патч пробовался дважды за проход — окно, а потом ещё раз ядро, когда стало качать установщик.
  test('патч пробуется один раз за проход: после него ядру велено сразу взять установщик', async () => {
    await U.bootUpdate()
    await settle()
    expect(calls.deltaAsked, 'окно спросило ядро про патч').toBe(1)
    expect(calls.stage).toBe(1)
    expect(calls.stageSkipsDelta, 'ядро не пробует патч второй раз').toEqual([true])
  })

  test('ядро не смогло скачать — запасной путь через плагин остаётся', async () => {
    stageFails = true
    const warn = console.warn
    console.warn = () => {}
    try {
      await U.bootUpdate()
      await settle()
    } finally {
      console.warn = warn
    }
    expect(calls.stage).toBe(1)
    expect(calls.pluginDownload).toBe(1)
  })

  test('выход сразу после открытия окна ставит скачанное ядром, без перезапуска', async () => {
    staged = { version: '2.0.302', path: '/updates/x.exe', started: false }
    expect(await U.installUpdateOnExit()).toBe(true)
    expect(calls.run).toEqual([['/updates/x.exe', false]])
    expect(calls.exit, 'лаунчер закрыт, как просил игрок').toBe(1)
  })

  test('нечего ставить — выход идёт как обычно', async () => {
    expect(await U.installUpdateOnExit()).toBe(false)
    expect(calls.run).toEqual([])
  })

  test('кнопка «Обновить» ставит скачанное без нового запроса манифеста и просит показать окно после обновления', async () => {
    staged = { version: '2.0.302', path: '/updates/x.exe', started: false }
    await U.adoptStaged()
    await U.applyUpdate()
    expect(calls.run).toEqual([['/updates/x.exe', undefined]])
    expect(calls.showAfter).toBe(1)
  })

  // 27.12.2026, Windows: вместо мастера установки — свой экран до самого закрытия; сорвалось — лаунчер на месте.
  test('пока ставится, на экране «Обновляем…», после неудачи экран уходит', async () => {
    const shown: boolean[] = []
    const g = globalThis as { __updScreen?: (on: boolean) => void }
    g.__updScreen = (on) => void shown.push(on)
    try {
      staged = { version: '2.0.302', path: '/updates/x.exe', started: false }
      await U.adoptStaged()
      await U.applyUpdate()
      expect(shown).toEqual([true])
      shown.length = 0
      runFails = 'установщик закончил с кодом 2'
      useUpdate.getState().set({ busy: false })
      await U.applyFallback()
      expect(shown).toEqual([true, false])
      expect(useUpdate.getState()).toMatchObject({ busy: false, failed: true })
      expect(toasts[toasts.length - 1]?.[0]).toContain('установщик закончил с кодом 2')
    } finally {
      runFails = ''
      delete g.__updScreen
    }
  })

  test('версия, которая здесь не открылась и откатилась, больше не предлагается; следующая — предлагается', async () => {
    undone = '2.0.302'
    manifest = { version: '2.0.302', critical: false }
    try {
      expect(await U.autoUpdate()).toBeNull()
      expect(calls.stage).toBe(0)
      pluginFindsVersion = '2.0.303'
      expect((await U.autoUpdate())?.version).toBe('2.0.303')
    } finally {
      undone = null
    }
  })

  test('проверка плагина ограничена таймаутом: иначе зависшее соединение держит её вечно', async () => {
    pluginFindsVersion = null
    manifest = { version: '2.0.300', critical: false }
    await U.checkForUpdate()
    expect(pluginCheckOptions[0]?.timeout).toBeGreaterThan(0)
  })

  test('кнопка «Проверить» отвечает за предел, даже если проверка повисла', async () => {
    pluginHangs = true
    const res = await U.checkForUpdate(true)
    expect(res).toBeNull()
    expect(toasts).toEqual([['Сервер не ответил вовремя — повтори попытку', 'error']])
  })

  test('один обрыв проверки плагина — тихий повтор, ошибки игроку и в отчёт нет', async () => {
    pluginFailsTimes = 1
    const res = await U.autoUpdate()
    expect(res?.version).toBe('2.0.302')
    expect(calls.pluginCheck, 'вторая попытка прошла').toBe(2)
    expect(reported).toEqual([])
  })

  test('плагин не достучался дважды — проверку делает ядро, и сбоя плагина в отчёте нет', async () => {
    pluginFailsTimes = 2
    const res = await U.autoUpdate()
    expect(res?.version, 'ядро нашло ту же версию по своему каналу').toBe('2.0.302')
    expect(reported, 'ядро ответило — жаловаться не на что').toEqual([])
    expect(useUpdate.getState().version).toBe('2.0.302')
  })

  test('при запуске обрыв проверки не мешает: лаунчер открывается, проверка идёт в фоне', async () => {
    pluginFailsTimes = 1
    expect(await U.bootUpdate()).toBe(false)
    expect(useUpdate.getState().bootPhase).toBe('idle')
    expect(reported).toEqual([])
  })

  test('доля раздачи не касается только кнопки «Проверить»', async () => {
    const cases: [string, () => Promise<unknown>, boolean][] = [
      ['сам, по расписанию', () => U.autoUpdate(), false],
      ['тихая проверка экрана', () => U.checkForUpdate(false), false],
      ['человек нажал «Проверить»', () => U.checkForUpdate(true), true],
    ]
    for (const [why, ask, want] of cases) {
      pluginFindsVersion = null
      U.__resetUpdaterForTests()
      askedByHand.length = 0
      await ask()
      expect([why, ...askedByHand]).toEqual([why, want])
    }
  })
})
