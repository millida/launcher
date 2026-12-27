import { describe, expect, test } from 'bun:test'
import { Color, MeshBasicMaterial } from 'three'
import type { Rarity } from '../../../../lib/rubies'
import { THEMES, type Theme } from '../../../daily/chestThemes'
import { Clock, outCubic } from '../clock'
import { Props, Swarm } from '../cubes'
import { Chains } from '../chains'
import { HAND, planOf } from '../plan'
import { Room } from '../room'
import { shadedCube } from '../voxels'
import type { Kit, Pose } from './kit'
import { actsOf, THEME } from '.'

/** Тема без видеокарты: настоящие часы, комната и кубики, шаг 1/60 с. */
function stage(id: Theme) {
  const clock = new Clock()
  const mat = new MeshBasicMaterial()
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  // До появления сундук висит за кадром, как в сцене.
  const st: Pose = { x: 0, y: 200, z: 0, squash: 1, roll: 0, turn: 0, lid: 0, slit: 0, jitter: 0, lamp: 0, lidUp: 0, lidBack: 0, lidTurn: 0, lidRoll: 0, lidOff: 0, gone: 0, heat: 1, key: 1 }
  const room = new Room()
  room.dress(THEME[id])
  const air = new Props(260, shadedCube(), mat)
  const skin = new Props(150, shadedCube(), mat)
  const tones: Rarity[] = []
  const kit: Kit = {
    clock, room, st, air, skin, rnd,
    bits: new Swarm(shadedCube(), mat, 340, rnd),
    bone: () => null,
    shake() {}, punch() {}, flare() {}, sound() {}, layer() {}, hit() {}, bolt() {}, boltOff() {}, beam() {},
    chains: HAND.has(id) ? new Chains() : null, cracks: null, cam: { roll: 0, orbit: 0, push: 0 },
    num: (key, to, ms, ease = outCubic) => {
      const from = st[key]
      return clock.tween(ms, (k) => (st[key] = from + (to - from) * k), ease)
    },
    roomTo: (key, to, ms) => {
      const from = room[key]
      return clock.tween(ms, (k) => (room[key] = from + (to - from) * k))
    },
    tone: (r) => tones.push(r),
    toneOf: () => new Color('#ffb020'),
    sparksOf: () => [new Color(1, 1, 1)],
  }
  const acts = actsOf(id, kit)
  const most = { air: 0, skin: 0 }
  const step = async (ms = 1000 / 60) => {
    clock.tick(ms)
    air.begin()
    skin.begin()
    acts.frame?.(clock.dt, clock.now)
    air.end()
    skin.end()
    most.air = Math.max(most.air, air.mesh.count)
    most.skin = Math.max(most.skin, skin.mesh.count)
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }
  /** Сколько длится шаг настоящими миллисекундами. */
  const time = async (p: Promise<unknown>) => {
    let done = false
    void p.then(() => (done = true))
    let ms = 0
    for (; !done && ms < 6000; ms += 1000 / 60) await step()
    return ms
  }
  return { acts, st, most, tones, step, time, chains: kit.chains }
}

const item = (rarity: Rarity) => ({ kind: 'item' as const, item: { code: 'X', name: 'X', rarity, slot: 'HAT' } }) as never

describe('темы сундуков держат общий ритм', () => {
  for (const id of THEMES)
    test(id, async () => {
      const s = stage(id)
      const plan = planOf(item('MYTHIC'), { first: true, theme: id })
      // Удар игрока тяжелее толчка изнутри: последний держит стоп-кадр дольше.
      const near = (got: number, want: number, what: string) => expect(Math.abs(got - want), what + ': ' + Math.round(got) + ' вместо ' + want).toBeLessThan(plan.hand ? 140 : 110)
      near(await s.time(s.acts.arrive(plan.arrive)), plan.arrive, 'появление')
      // Свой сундук игрока висит на цепях и покачивается, остальные стоят на полу.
      const hangs = HAND.has(id)
      for (const k of ['x', 'y', 'z', 'roll', 'lid', 'gone', 'lidOff'] as const) expect(Math.abs(s.st[k]), 'после появления ' + k).toBeLessThan(hangs ? { x: 1.5, y: 11, z: 0.01, roll: 0.12, lid: 0.01, gone: 0.01, lidOff: 0.01 }[k] : k === 'y' ? 2 : 0.01)
      if (hangs) expect(s.st.y, 'цепи подняли его над полом').toBeGreaterThan(4)
      for (let i = 0; i < plan.knocks.length; i++) near(await s.time(s.acts.knock(plan.knocks[i]!.rarity, plan.knocks[i]!.ms, i, plan.knocks.length)), plan.knocks[i]!.ms, 'толчок ' + i)
      expect(s.tones, 'лестница цвета — ровно ступени плана').toEqual(plan.knocks.map((k) => k.rarity))
      near(await s.time(s.acts.charge(plan.hush, plan.squash, 5, false)), plan.hush + plan.squash, 'замах')
      s.acts.strike(5, new Color('#ff3b3b'))
      s.acts.open(5, new Color('#ff3b3b'))
      for (let i = 0; i < 150; i++) await s.step()
      await s.time(s.acts.close(200))
      expect(s.st.lidOff, 'крышка вернулась для следующей награды').toBe(0)
      expect(Math.abs(s.st.lidUp), 'крышка на месте').toBeLessThan(0.01)
      expect(s.most.air, 'деталей в комнате меньше запаса').toBeLessThan(260)
      expect(s.most.skin, 'деталей на сундуке меньше запаса').toBeLessThan(150)
    })
})

test('цепи рвутся по одной, порванная ложится на пол и не улетает', async () => {
  const s = stage('mythic')
  const plan = planOf(item('MYTHIC'), { first: true, theme: 'mythic' })
  await s.time(s.acts.arrive(plan.arrive))
  const held = () => s.chains!.held
  expect(held()).toBe(4)
  for (let i = 0; i < 4; i++) {
    await s.time(s.acts.knock(plan.knocks[i]!.rarity, plan.knocks[i]!.ms, i, 4))
    expect(held()).toBe(3 - i)
  }
  for (let i = 0; i < 240; i++) {
    await s.step()
    s.chains!.update(1000 / 60, i * 16, (a, b) => void b.copy(a))
  }
  for (const c of s.chains!.list)
    for (let i = 0; i < c.at.length; i++) {
      expect(Number.isFinite(c.at[i]!)).toBe(true)
      expect(Math.abs(c.at[i]!)).toBeLessThan(140)
    }
})
