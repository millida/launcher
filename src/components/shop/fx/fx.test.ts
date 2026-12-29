import { describe, expect, it } from 'bun:test'
import { demoEffectShelves } from '../demoEffects'
import { LAND, part, rng, stateAt } from './fxCore'
import { killScene } from './fxKill'
import { CAP, choosePlaying, type Candidate } from './fxPlayer'
import { KNOWN_STYLES, sceneFor } from './fxScenes'
import { killFilmed } from './KillFilm'

describe('превью эффектов', () => {
  it('у каждого вида из каталога службы своя сцена: рисунок или съёмка из игры', () => {
    for (const shelf of demoEffectShelves().shelves)
      for (const item of shelf.items) {
        // Сцены с версией игры сняты в самой игре: холст их не рисует, показывает ролик.
        if ('note' in item) expect(killFilmed(item.style), item.style).toBe(true)
        else expect(KNOWN_STYLES[shelf.kind], shelf.kind + ':' + item.style).toContain(item.style)
      }
    expect(killFilmed('lightning')).toBe(false)
  })

  // Короткий удар (молния 0,6 с) держит петлю от 0,8 с — без пустых кадров (fix 6b005ec7b, 18.12.2026).
  it('петля 1,5–2,5 с (короткий удар — от 0,8 с), кадр-заставка внутри петли; аура без петли', () => {
    for (const [kind, styles] of Object.entries(KNOWN_STYLES))
      for (const style of styles) {
        const sc = sceneFor(kind as keyof typeof KNOWN_STYLES, style)
        if (kind === 'aura') {
          expect(sc.loop).toBe(0)
          continue
        }
        const short = kind === 'kill_effect' && killScene(style, rng(1)).dur < 900
        expect(sc.loop, style).toBeGreaterThanOrEqual(short ? 800 : 1500)
        expect(sc.loop, style).toBeLessThanOrEqual(2500)
        expect(sc.peak, style).toBeGreaterThan(0)
        expect(sc.peak, style).toBeLessThan(sc.loop)
      }
  })

  it('сцена убийства одинакова при каждом показе', () => {
    const a = killScene('confetti', rng(7)).parts
    const b = killScene('confetti', rng(7)).parts
    expect(a.length).toBe(55 + 1)
    expect(a.map((p) => p.vx)).toEqual(b.map((p) => p.vx))
  })

  it('частица живёт от рождения до конца жизни и не проваливается под землю с LAND', () => {
    const p = part({ kind: 'sprite', born: 100, life: 1000, y: 0.03, vy: 3, grav: -11, flags: LAND })
    expect(stateAt(p, 50)).toBeNull()
    expect(stateAt(p, 1100)).toBeNull()
    expect(stateAt(p, 400)!.y).toBeGreaterThan(0.03)
    expect(stateAt(p, 1050)!.y).toBe(0.03)
  })
})

describe('очередь анимаций', () => {
  const c = (id: number, o: Partial<Candidate> = {}): Candidate => ({ id, prio: false, playing: false, done: false, waitSince: 0, ...o })

  it(`играют не больше ${CAP}`, () => {
    expect(choosePlaying(Array.from({ length: 20 }, (_, i) => c(i))).size).toBe(CAP)
  })

  it('окно и наведённая карточка — вне очереди', () => {
    const list = [...Array.from({ length: 10 }, (_, i) => c(i, { playing: true })), c(99, { prio: true })]
    expect(choosePlaying(list).has(99)).toBe(true)
  })

  it('отыгравшая петлю уступает ждущей', () => {
    const list = [...Array.from({ length: 8 }, (_, i) => c(i, { playing: true, done: i === 0 })), c(50, { waitSince: 10 })]
    const pick = choosePlaying(list)
    expect(pick.has(50)).toBe(true)
    expect(pick.has(0)).toBe(false)
  })
})
