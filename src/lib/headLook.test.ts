import { expect, test } from 'bun:test'
import { Object3D, PerspectiveCamera } from 'three'
import type { PoseHookContext } from '../vendor/mine3d'
import { headLook } from './headLook'

const DT = 1 / 30
const STEADY = { body: 0.05, head: 0.26 }

/** Кадр: анимация покоя ставит голову прямо, потом идёт поправка. Возвращает поворот головы относительно тела. */
function figure(busy: () => boolean, options = { reach: 0.2, steady: STEADY } as Parameters<typeof headLook>[1]) {
  const hook = headLook(busy, options)
  const head = new Object3D()
  const body = new Object3D()
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 400 }) } as unknown as HTMLCanvasElement
  return (facing: number, frames = 1) => {
    let turn = 0
    for (let i = 0; i < frames; i++) {
      head.rotation.set(0, 0, 0)
      body.rotation.set(0, 0, 0)
      hook({ head, body, camera: new PerspectiveCamera(), canvas, dt: DT, facing, idle: true } as unknown as PoseHookContext)
      turn = head.rotation.y
    }
    return turn
  }
}

test.each([['the shop', undefined], ['the lobby', {}]])('a figure turned by hand in %s carries its head with the body', (_, options) => {
  let drag = false
  const frame = figure(() => drag, options)
  frame(0, 60)
  drag = true
  for (let facing = 0; facing < 3.1; facing += 0.1) expect(Math.abs(frame(facing))).toBeLessThanOrEqual(1)
  expect(Math.abs(frame(3.1, 30))).toBeLessThan(0.05)
})

test('the head never turns further than a neck can, however fast the body goes', () => {
  const frame = figure(() => false)
  frame(0, 60)
  for (const facing of [0.4, 0.9, 1.3, 2, 3.1, -3.1, -1.2, 0]) for (let i = 0; i < 8; i++) expect(Math.abs(frame(facing))).toBeLessThanOrEqual(1)
})

test('facing the player, the figure looks at the player', () => {
  const frame = figure(() => false)
  expect(Math.abs(frame(0, 60))).toBeLessThan(0.05)
  expect(frame(0.3, 60)).toBeGreaterThan(0.2)
})

test.each([['the shop', undefined], ['the lobby', {}]])('let go in %s: the look comes back without a jerk', (_, options) => {
  let drag = true
  const frame = figure(() => drag, options)
  let was = frame(2.6, 60)
  drag = false
  // turnBack возвращает тело лицом за полсекунды.
  for (let i = 0; i <= 30; i++) {
    const now = frame(2.6 * (1 - Math.min(1, i / 15)))
    expect(Math.abs(now - was)).toBeLessThan(0.15)
    was = now
  }
  expect(Math.abs(was)).toBeLessThan(0.1)
})
