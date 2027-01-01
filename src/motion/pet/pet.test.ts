import { expect, test } from 'bun:test'
import { Object3D, PerspectiveCamera } from 'three'
import type { PoseHookContext, SkinViewEngine } from '../../vendor/mine3d'
import { Pet } from './pet'

/** Герой в малом: фигура, камера и кадры по 1/60 с. */
function stand(busy: { on: boolean }, keepDragYaw = false) {
  const parts = Object.fromEntries(['head', 'body', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'].map((n) => [n, new Object3D()]))
  const figure = Object.assign(new Object3D(), { skin: parts, cape: new Object3D() })
  figure.add(...Object.values(parts))
  const engine = { playerObject: figure, setPlayerYaw: (y: number) => void (figure.rotation.y = y), handOf: () => parts.rightArm, addStageProp() {} } as unknown as SkinViewEngine
  const pet = new Pet(engine, { keepDragYaw, perPixel: 0.012, home: () => 0, lively: () => false, busy: () => busy.on, onCalled: () => void (busy.on = false) })
  const camera = new PerspectiveCamera(30, 1)
  camera.position.z = 80
  camera.updateMatrixWorld()
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 800 }) } as unknown as HTMLCanvasElement
  const run = (s: number, each?: () => void) => {
    for (let t = 0; t < s; t += 1 / 60) {
      figure.position.set(0, 0, 0)
      pet.step({ head: parts.head, body: parts.body, camera, canvas, dt: 1 / 60, facing: 0, idle: !busy.on } as unknown as PoseHookContext)
      each?.()
    }
  }
  return { pet, run, figure }
}

test.each([22, 400])('the fitting keeps the chosen angle after a release at %d ms until the stance changes', (at) => {
  const { pet, run, figure } = stand({ on: false }, true)
  pet.grab({ clientX: 0, clientY: 0, timeStamp: 0 })
  pet.drag({ clientX: 180, clientY: 0, timeStamp: 20 })
  expect(pet.drop({ clientX: 180, clientY: 0, timeStamp: at })).toBe(false)
  run(2, () => expect(figure.rotation.y).toBeCloseTo(2.16, 5))
  expect(pet.occupied).toBe(false)
  pet.turn()
  run(3)
  expect(figure.rotation.y).toBeCloseTo(0, 3)
})

test('poked enough he turns his back, stays so and comes round again', () => {
  const { pet, run, figure } = stand({ on: false })
  for (let i = 0; i < 4; i++) {
    pet.poke()
    run(0.4)
  }
  let back = 0
  run(8, () => void (back += Math.abs(figure.rotation.y) > 2 ? 1 / 60 : 0))
  expect(back).toBeGreaterThan(1.5)
  expect(figure.rotation.y).toBeCloseTo(0, 1)
})

test('touched in the middle of a catalog emote he answers at once', () => {
  const busy = { on: true }
  const { pet, run } = stand(busy)
  run(0.5)
  pet.poke()
  run(0.1)
  expect(busy.on).toBe(false)
  expect(pet.occupied).toBe(true)
})

test('thrown by hand he spins, not feels, and gets dizzy when he stops', () => {
  const { pet, run, figure } = stand({ on: false })
  pet.grab({ clientX: 0, clientY: 0, timeStamp: 0 })
  for (let i = 1; i <= 12; i++) pet.drag({ clientX: i * 60, clientY: 0, timeStamp: i * 16 })
  pet.drop({ clientX: 720, clientY: 0, timeStamp: 200 })
  let clouded = false
  run(5, () => void (clouded ||= Math.abs(figure.rotation.z) > 0.08))
  expect(clouded).toBe(true)
})
