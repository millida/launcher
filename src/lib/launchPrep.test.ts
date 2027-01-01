import { expect, test } from 'bun:test'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

// Vite defines these at build time; the launch module pulls in modules that read them.
Object.defineProperty(globalThis, '__HAS_BUNDLED_MUSIC__', { value: false, configurable: true })
Object.defineProperty(globalThis, '__BUNDLED_VIDEOS__', { value: [], configurable: true })

const { awaitGameWindow, cancelPrelaunch, gameWindowNever, joinWithAuth, withLaunchPrep } = await import('./launch')
const { useGame } = await import('../state/game')
const { useUi } = await import('../state/ui')

test('the launch window is open while the build is prepared and closes before the launch', async () => {
  let openDuring = false
  const prep = await withLaunchPrep('Minecraft 1.20.1', async () => {
    openDuring = useUi.getState().prelaunch.open
    return 'Minecraft 1.20.1'
  })
  expect(openDuring, 'the player sees the window at once, not after the preparation').toBe(true)
  expect(prep).toEqual({ value: 'Minecraft 1.20.1' })
  expect(useUi.getState().prelaunch.open, 'the launch opens its own window').toBe(false)
})

test('a preparation cancelled midway never starts the game', async () => {
  const prep = await withLaunchPrep('Minecraft 1.20.1', async () => {
    cancelPrelaunch()
    return 'Minecraft 1.20.1'
  })
  expect(prep).toBeNull()
  expect(useUi.getState().prelaunch.open).toBe(false)
})

test('a lobby join is visible immediately and can be cancelled before the core starts the game', async () => {
  const commands: string[] = []
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const window = Object.assign(new EventTarget(), {
    __TAURI_INTERNALS__: {
      invoke: (name: string) => {
        commands.push(name)
        if (name === 'plugin:event|listen') return Promise.resolve(1)
        return Promise.resolve({ status: 'current' })
      },
      transformCallback: () => 1,
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window })
  try {
    const join = joinWithAuth('Minecraft 1.20.1', null, 'example.org', 'Example', { showProgress: true })
    expect(useUi.getState().prelaunch).toMatchObject({ open: true, sub: 'Example' })
    cancelPrelaunch()
    await expect(join).rejects.toThrow('Запуск отменён')
    expect(useUi.getState().prelaunch.open).toBe(false)
    expect(commands).not.toContain('quick_play')
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('cancelling while waiting for the game window stops the process that already started', () => {
  const profile = 'Minecraft 1.20.1'
  const commands: Array<{ name: string; args: unknown }> = []
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __TAURI_INTERNALS__: {
        invoke: (name: string, args: unknown) => {
          commands.push({ name, args })
          return Promise.resolve()
        },
      },
    },
  })
  try {
    useGame.getState().addRunning(profile)
    awaitGameWindow(profile, true)
    cancelPrelaunch()
    expect(commands, 'a completed launch has a process to stop').toEqual([{ name: 'stop_game', args: { profile } }])
    expect(useUi.getState().prelaunch.waiting).toBe('')
  } finally {
    gameWindowNever(profile)
    useGame.getState().removeRunning(profile)
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('work with later steps sees the cancel, so a join behind the preparation can stop before it starts the game', async () => {
  const seen: boolean[] = []
  await withLaunchPrep('Anarchy', async (wanted) => {
    seen.push(wanted())
    cancelPrelaunch()
    seen.push(wanted())
  })
  expect(seen).toEqual([true, false])
})

test('the window stays open for as long as the work runs and closes when it fails too', async () => {
  let openAtLastStep = false
  await expect(
    withLaunchPrep('Anarchy', async () => {
      await Promise.resolve()
      openAtLastStep = useUi.getState().prelaunch.open
      throw new Error('no-profile')
    }),
  ).rejects.toThrow('no-profile')
  expect(openAtLastStep, 'a join inside the work keeps the window on screen').toBe(true)
  expect(useUi.getState().prelaunch.open, 'a failed join must not leave the window hanging').toBe(false)
})
