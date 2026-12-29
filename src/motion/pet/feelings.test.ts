import { describe, expect, test } from 'bun:test'
import { BORED, CLIPS, type ClipId } from './clips'
import { Feelings } from './feelings'
import { calm, type Pose } from './rig'
import { Stroke } from './stroke'

const DT = 1 / 60
const run = (f: Feelings, s: number, free = true, idle = true, each?: (p: Pose, id: ClipId | null) => void) => {
  for (let t = 0; t < s; t += DT) {
    const p = f.step(DT, calm(), free, idle)
    each?.(p, f.now)
  }
}
/** Самый большой скачок любого угла между кадрами. */
const jerk = (f: Feelings, s: number, act?: (t: number) => void) => {
  let was: Pose | null = null
  let worst = 0
  let at = ''
  for (let t = 0; t < s; t += DT) {
    act?.(t)
    const p = { ...f.step(DT, calm(), true, false) }
    if (was) for (const k of Object.keys(p) as (keyof Pose)[]) {
      const d = Math.abs(p[k] - was[k]) / (k === 'sx' || k === 'sy' || k === 'sz' ? 4 : 1)
      if (d > worst) (worst = d), (at = `${f.now} ${k}`)
    }
    was = p
  }
  return { worst, at }
}

describe('feelings', () => {
  for (const id of Object.keys(CLIPS) as ClipId[])
    test(`${id}: no jerk, ends in rest`, () => {
      const f = new Feelings(() => 0.5)
      f.play(id)
      const { worst, at } = jerk(f, CLIPS[id].s + 1)
      // Удар мечом и должен быть резким.
      expect(worst, at).toBeLessThan(id === 'slash' ? 0.5 : 0.42)
      for (const [k, v] of Object.entries(f.step(DT, calm(), true, false))) expect(Math.abs(v - (k === 'eyes' ? 1 : 0))).toBeLessThan(0.01)
    })
  test('poked once — ouch, poked again and again — sulks and makes peace', () => {
    const f = new Feelings(() => 0.3)
    f.poke()
    expect(f.now).toMatch(/^ouch/)
    const seen = new Set<string>()
    for (let i = 0; i < 3; i++) {
      run(f, 0.5)
      f.poke()
    }
    let away = false
    run(f, 9, true, false, (_, id) => {
      if (id) seen.add(id)
      away ||= f.sulking
    })
    expect([...seen]).toEqual(['angry', 'sulk', 'forgive'])
    expect(away).toBe(true)
    expect(f.sulking).toBe(false)
    expect(f.now).toBeNull()
  })
  test('poked without a pause he still turns away', () => {
    const f = new Feelings(() => 0.3)
    let away = false
    for (let i = 0; i < 14; i++) {
      f.poke()
      run(f, 0.25)
      away ||= f.sulking
    }
    expect(away).toBe(true)
  })
  test('the same poke never looks the same twice in a row', () => {
    let n = 0
    const f = new Feelings(() => (n = (n * 7 + 3) % 10) / 10)
    let last = ''
    for (let i = 0; i < 12; i++) {
      f.poke()
      expect(f.now).not.toBe(last as ClipId)
      last = f.now!
      run(f, 5, true, false)
    }
  })
  test('bored only when nothing calls him, and never the same thing soon again', () => {
    const f = new Feelings()
    run(f, 60, true, false)
    expect(f.now).toBeNull()
    const seen: ClipId[] = []
    run(f, 240, true, true, (_, id) => {
      if (id && seen[seen.length - 1] !== id) seen.push(id)
    })
    expect(seen.length).toBeGreaterThan(6)
    seen.forEach((id, i) => {
      expect(BORED).toContain(id)
      expect(seen.slice(Math.max(0, i - 3), i)).not.toContain(id)
    })
  })
  test('the launch cuts any feeling at once', () => {
    const f = new Feelings()
    f.play('angry', 'sulk')
    run(f, 2)
    f.step(DT, calm(), false, false)
    expect(f.now).toBeNull()
    expect(f.sulking).toBe(false)
  })
  test('stroking lasts while the hand goes, one pass by is not stroking', () => {
    const s = new Stroke()
    let x = 0
    let stroked = false
    for (let i = 0; i < 40; i++) stroked ||= s.step(DT, (x += 4), true)
    expect(stroked).toBe(false)
    for (let i = 0; i < 90; i++) stroked ||= s.step(DT, 80 + 30 * Math.sin(i / 5), true)
    expect(stroked).toBe(true)
    const f = new Feelings()
    f.stroke()
    run(f, 0.3)
    expect(f.now).toBe('pleased')
    run(f, 1)
    expect(f.now).toBeNull()
  })
})
