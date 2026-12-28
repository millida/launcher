import { beforeEach, describe, expect, test } from 'bun:test'
import { Object3D, PerspectiveCamera } from 'three'
import { Gaze } from './gaze'
import { pointer } from './interest'

const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }) } as unknown as HTMLCanvasElement
const setup = (o = {}, random = () => 0.5) => {
  const g = new Gaze(o, random)
  const head = new Object3D()
  head.position.set(0, 0, -10)
  const cam = new PerspectiveCamera(40, 1.25, 1, 100)
  cam.updateMatrixWorld()
  return (seconds: number, { facing = 0, on = true, dt = 1 / 60 } = {}) => {
    const path: { yaw: number; turn: number }[] = []
    for (let t = 0; t < seconds; t += dt) {
      const l = g.step(dt, head, cam, canvas, facing, on, 1)
      path.push({ yaw: l.yaw, turn: l.turn })
    }
    return { look: g.look, path }
  }
}
const cursor = (x: number, y: number) => Object.assign(pointer, { x, y, at: performance.now(), inside: true, over: null })

describe('the look of the hero', () => {
  beforeEach(() => cursor(500, 400))
  test('the head goes first, the shoulders follow and turn less', () => {
    const step = setup()
    step(1)
    cursor(950, 400)
    const { path, look } = step(1.6)
    const early = path[9]!
    expect(early.yaw).toBeGreaterThan(0.15)
    expect(early.turn).toBeLessThan(early.yaw * 0.35)
    expect(look.yaw).toBeGreaterThan(0.6)
    expect(look.turn).toBeGreaterThan(0.15)
    expect(look.turn).toBeLessThan(look.yaw)
  })
  test('no jerk when the cursor jumps across the screen', () => {
    const step = setup()
    cursor(20, 700)
    step(1)
    cursor(980, 20)
    const { path } = step(1)
    let worst = 0
    for (let i = 1; i < path.length; i++) worst = Math.max(worst, Math.abs(path[i]!.yaw - path[i - 1]!.yaw))
    expect(worst).toBeLessThan(0.17)
  })
  test('turned away or busy he does not look at the screen', () => {
    const step = setup()
    cursor(950, 400)
    expect(step(2, { facing: 3 }).look.weight).toBeLessThan(0.01)
    expect(step(2, { on: false }).look.weight).toBeLessThan(0.01)
  })
  test('the cursor left the window: he looks around on his own and comes back to the player', () => {
    let n = 0
    const step = setup({}, () => [0.9, 0.2, 0.7, 0.3, 0.6, 0.1][n++ % 6]!)
    pointer.inside = false
    const { path } = step(20)
    const yaws = path.map((p) => p.yaw)
    expect(Math.max(...yaws) - Math.min(...yaws)).toBeGreaterThan(0.4)
    expect(yaws.some((y, i) => i > 120 && Math.abs(y) < 0.03)).toBe(true)
  })
})
