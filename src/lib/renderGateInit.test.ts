import { afterAll, expect, mock, test } from 'bun:test'

mock.module('../ipc/events', () => ({ listenWindowVisibility: async () => null }))
mock.module('../ipc/tauri', () => ({ hasTauri: () => true, tauri: () => null }))
mock.module('../state/game', () => ({ useGame: { getState: () => ({ list: [] as string[] }), subscribe: () => () => {} } }))

class Film {
  muted = true
  srcObject = null
  isConnected = true
  paused = false
  pause() {
    this.paused = true
  }
  play() {
    this.paused = false
    return Promise.resolve()
  }
}

const film = new Film()
let introEnds = () => {}
const nothing = () => 0
const g = globalThis as unknown as Record<string, unknown>
const had = { window: g.window, document: g.document, HTMLVideoElement: g.HTMLVideoElement, __intro: g.__intro }

g.HTMLVideoElement = Film
g.window = {
  addEventListener: nothing,
  removeEventListener: nothing,
  requestAnimationFrame: nothing,
  cancelAnimationFrame: nothing,
  setTimeout: nothing,
  clearTimeout: nothing,
  setInterval: nothing,
  clearInterval: nothing,
}
g.document = {
  hidden: false,
  hasFocus: () => false,
  addEventListener: nothing,
  removeEventListener: nothing,
  querySelectorAll: () => [film],
  documentElement: { classList: { toggle: nothing } },
}
g.__intro = { whenOver: (done: () => void) => void (introEnds = done) }

const { initRenderGate } = await import('./renderGateInit')
const { windowPace } = await import('./renderGate')

afterAll(() => void Object.assign(g, had))

test('the opening film is not paused in a window that has no focus yet, and the window rests after it', async () => {
  initRenderGate()
  expect([film.paused, windowPace()], 'a paused film answers play() with AbortError, and the launcher opens without its intro').toEqual([false, 'full'])
  introEnds()
  await new Promise((done) => setTimeout(done, 0))
  expect([film.paused, windowPace()], 'without the focus silent videos stand as before').toEqual([true, 'still'])
})
