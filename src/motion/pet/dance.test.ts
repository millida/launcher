import { describe, expect, test } from 'bun:test'
import { Dance, MOVES, type MoveId, type Playing } from './dance'
import type { Pose } from './rig'
import { tempoOf } from './tempo'

const DT = 1 / 30
const track = '/music/m1-first-block.mp3'
const seq = () => {
  let n = 3
  return () => (n = (n * 7 + 3) % 10) / 10
}
/** Играет дорожку с секунды `from`; каждый кадр отдаёт позу. */
const play = (d: Dance, s: number, from = 0, each: (p: Pose | null, at: number) => void = () => {}, now: (at: number) => Playing | null = (at) => ({ src: track, at }), free = true) => {
  for (let t = 0; t < s; t += DT) each(d.step(DT, now(from + t), free), from + t)
}

describe('the dance', () => {
  test('nods first, dances in a couple of seconds, and only from the start of a phrase', () => {
    const d = new Dance(seq())
    let began = 0
    play(d, 12, 0, (_, at) => {
      if (d.moving && !began) began = at
    })
    expect(began).toBeGreaterThan(2.3)
    expect(began).toBeLessThan(8)
    const { bpm, first } = tempoOf(track)
    const beat = ((began - first) * bpm) / 60
    expect(Math.abs(beat - Math.round(beat / 8) * 8)).toBeLessThan(0.12)
  })
  test('lands on the beat of the track and stays there for a minute', () => {
    const d = new Dance(seq())
    const { bpm, first } = tempoOf(track)
    const nods: number[] = []
    let was = 0
    let rising = false
    // Часы дорожки в браузере идут рывками по четверти секунды.
    play(d, 60, 0, (p, at) => {
      const v = p!.hx
      if (!d.moving && rising && v < was) nods.push(((at - DT - first) * bpm) / 60)
      rising = v > was
      was = v
    }, (at) => ({ src: track, at: Math.floor(at * 4) / 4 }))
    expect(nods.length).toBeGreaterThan(8)
    const off = nods.map((b) => Math.abs(b - Math.round(b)))
    expect(off.reduce((a, b) => a + b, 0) / off.length).toBeLessThan(0.15)
  })
  test('moves change and do not repeat in a row, then he rests and listens', () => {
    const d = new Dance(seq())
    const seen: (MoveId | null)[] = []
    play(d, 75, 0, () => {
      if (seen[seen.length - 1] !== d.moving) seen.push(d.moving)
    })
    const moves = seen.filter((m): m is MoveId => m !== null)
    expect(new Set(moves).size).toBeGreaterThan(3)
    moves.forEach((m, i) => expect(moves.slice(Math.max(0, i - 3), i)).not.toContain(m))
    expect(seen.lastIndexOf(null)).toBeGreaterThan(0)
  })
  test('the music is switched off in the middle: freezes, then asks what happened', () => {
    const d = new Dance(seq())
    play(d, 9)
    expect(d.moving).not.toBeNull()
    const held = { ...d.step(DT, null, true)! }
    let asked = 0
    for (let t = 0; t < 1; t += DT) {
      const p = d.step(DT, null, true)
      if (p && !asked) expect(p.rx).toBeCloseTo(held.rx, 5)
      if (d.stopped) asked++
    }
    expect(asked).toBe(1)
    expect(d.on).toBe(false)
  })
  test('unknown music only makes him sway', () => {
    const d = new Dance(seq())
    play(d, 40, 0, () => expect(d.moving).toBeNull(), (at) => ({ src: 'asset://my.mp3', at }))
  })
  test('the listening motion reaches the beat without snapping the head', () => {
    const d = new Dance(seq())
    let previous = 0
    let largestStep = 0
    play(d, 10, 0, (pose) => {
      const pitch = pose?.hx ?? 0
      largestStep = Math.max(largestStep, Math.abs(pitch - previous))
      previous = pitch
    }, (at) => ({ src: 'asset://my.mp3', at }))
    expect(largestStep).toBeLessThan(0.1)
  })
  test('slow music is danced slowly and smoothly', () => {
    const d = new Dance(seq())
    const seen = new Set<MoveId>()
    play(d, 90, 0, () => d.moving && seen.add(d.moving), (at) => ({ src: '/music/new.mp3', at, beat: [72, 0.4] }))
    expect(seen.size).toBeGreaterThan(1)
    for (const m of seen) expect(['step', 'wave', 'twist', 'bounce']).toContain(m)
  })
  test('called away he stops dancing at once', () => {
    const d = new Dance(seq())
    play(d, 9)
    d.step(DT, { src: track, at: 9 }, false)
    expect(d.moving).toBeNull()
  })
  for (const id of Object.keys(MOVES) as MoveId[])
    test(`${id}: smooth from frame to frame and in reach of the stage`, () => {
      let was: Partial<Pose> | null = null
      for (let p = 0; p < 8; p += (DT * 128) / 60) {
        const now: Partial<Pose> = MOVES[id](p)
        expect(Math.abs(now.sx ?? 0)).toBeLessThan(3)
        expect(now.sy ?? 0).toBeLessThan(2)
        if (was) for (const k of Object.keys(now) as (keyof Pose)[]) if (k !== 'sx' && k !== 'sy') expect(Math.abs((now[k] ?? 0) - (was[k] ?? 0)), k).toBeLessThan(id === 'robot' ? 1.6 : 0.62)
        was = now
      }
    })
})
