import { expect, test } from 'bun:test'
import { BoxGeometry, Texture, type EventDispatcher, type WebGLRenderer } from 'three'
import { trackSharedParts } from './shared-parts'

/** As three does it: the first frame with a part hangs a 'dispose' listener that holds the renderer. */
function fake() {
  const freed: unknown[] = []
  const onDispose = (e: { target: unknown }) => void freed.push(e.target)
  const met = new Set<unknown>()
  const r = {
    render(parts: EventDispatcher<{ dispose: object }>[]) {
      for (const p of parts) if (!met.has(p)) met.add(p), p.addEventListener('dispose', onDispose as never)
    },
  }
  return { r: r as unknown as WebGLRenderer & { render(p: unknown): void }, freed, onDispose }
}
const listeners = (p: unknown) => ((p as { _listeners?: { dispose?: unknown[] } })._listeners?.dispose ?? []).length

test('снятая сцена не остаётся слушателем на общих частях', () => {
  const shared = new BoxGeometry(1, 1, 1)
  for (let visit = 0; visit < 5; visit++) {
    const { r } = fake()
    const release = trackSharedParts(r)
    r.render([shared, new Texture()])
    expect(listeners(shared)).toBe(1)
    release()
    expect(listeners(shared), '24.12.2026: каждый заход в магазин добавлял слушатель, а с ним холст и весь экран').toBe(0)
  }
})

test('живая сцена своих слушателей не теряет, а её части освобождаются как прежде', () => {
  const shared = new BoxGeometry(1, 1, 1)
  const a = fake(), b = fake()
  const releaseA = trackSharedParts(a.r)
  trackSharedParts(b.r)
  a.r.render([shared])
  b.r.render([shared])
  releaseA()
  shared.dispose()
  expect([a.freed.length, b.freed.length]).toEqual([0, 1])
})

test('слушатель, повешенный не кадром, — чужой, его не трогаем', () => {
  const part = new Texture()
  const { r } = fake()
  const release = trackSharedParts(r)
  let told = 0
  part.addEventListener('dispose', () => void told++)
  r.render([part])
  release()
  part.dispose()
  expect(told).toBe(1)
})
