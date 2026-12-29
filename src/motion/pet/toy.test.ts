import { expect, test } from 'bun:test'
import { Object3D, Vector3, type Mesh } from 'three'
import type { SkinViewEngine } from '../../vendor/mine3d'
import { flight, juggle, JUGGLE_S, Toy } from './toy'

/** Кадр движка в малом: обёртка сцены, в ней фигура, у неё рука. */
function stand() {
  const root = new Object3D()
  const arm = new Object3D()
  arm.position.set(-5, 2, 0)
  root.add(arm)
  const props: Object3D[] = []
  const engine = { handOf: () => arm, addStageProp: (o: Object3D) => (props.push(o), root.add(o)) } as unknown as SkinViewEngine
  return { arm, props, toy: new Toy(engine) }
}

test('the sword leaves the hand and comes back without a jump', () => {
  const { arm, props, toy } = stand()
  const was = new Vector3()
  let worst = 0
  let top = -99
  for (let t = 0; t < JUGGLE_S; t += 1 / 60) {
    const p = juggle(t)
    arm.rotation.set(p.rx ?? 0, 0, p.rz ?? 0)
    toy.step(t)
    const sword = props[0] as Mesh
    if (t > 0.5 && t < 4.3) {
      if (was.lengthSq()) worst = Math.max(worst, was.distanceTo(sword.position))
      was.copy(sword.position)
      if (flight(t)) top = Math.max(top, sword.position.y)
    }
  }
  // Быстрее всего — взмах из-за плеча и удар: рука длиной 9 проходит дугу.
  expect(worst).toBeLessThan(4.2)
  expect(top).toBeGreaterThan(9)
})

test('no game — no sword on the stage, stopped halfway — it is gone', () => {
  const { props, toy } = stand()
  toy.step(null)
  expect(props.length).toBe(0)
  toy.step(1.2)
  expect(props[0]!.visible).toBe(true)
  toy.step(null)
  expect(props[0]!.visible).toBe(false)
})
