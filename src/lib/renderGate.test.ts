import { expect, test } from 'bun:test'
import { quietFor } from './renderGate'

const base = { hidden: false, shown: true, focused: true, game: false, blurQuiet: false, idle: false }

// Жалоба 25.09.2026: лобби рисовалось поверх идущей игры и забирало FPS.
test('лаунчер замирает, когда поверх идёт игра или окно не видно', () => {
  const cases: [Partial<typeof base>, boolean, string][] = [
    [{}, false, 'обычная работа в лаунчере'],
    [{ focused: false }, false, 'без игры потеря фокуса не глушит всё окно'],
    [{ game: true, focused: false }, true, 'игра в фокусе — лаунчер не рисует'],
    [{ game: true, focused: true }, false, 'игрок вернулся в лаунчер — он живой'],
    [{ blurQuiet: true, focused: false }, true, 'Linux: без фокуса тихо и без игры'],
    [{ blurQuiet: true, focused: true }, false, 'Linux: фокус вернулся'],
    [{ hidden: true }, true, 'свёрнуто'],
    [{ shown: false }, true, 'убрано в трей'],
    [{ shown: false, game: true, focused: true }, true, 'в трее во время игры'],
    [{ idle: true }, true, '09.12: минута без рук — окно не рисует'],
    [{ blurQuiet: true, focused: false, game: false }, true, '09.12: на ПК без фокуса тихо и без игры (Mac держал 111 % CPU)'],
  ]
  for (const [patch, quiet, why] of cases) expect([why, quietFor({ ...base, ...patch })]).toEqual([why, quiet])
})

test('кадры в тишине паркуются и идут дальше, когда окно оживает', async () => {
  const { gateAnimationFrames, _resetRenderGate, _setQuietForTest } = await import('./renderGate')
  const ran: string[] = []
  const fake = { requestAnimationFrame: (cb: FrameRequestCallback) => (cb(0), 1), cancelAnimationFrame: () => {} } as unknown as Window
  _resetRenderGate()
  gateAnimationFrames(fake)
  _setQuietForTest(true)
  fake.requestAnimationFrame(() => ran.push('a'))
  const id = fake.requestAnimationFrame(() => ran.push('cancelled'))
  fake.cancelAnimationFrame(id)
  expect(ran).toEqual([])
  _setQuietForTest(false)
  expect(ran).toEqual(['a'])
})
