import { Group } from 'three'
import { hash, PAL, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/** Лицо гаста, 16 точек: спит, проснулся, кричит. 0 — тень глазницы, 1 — веко, 2 — глаз, 3 — слеза, 4 — пасть, 5 — жар в пасти. */
const SHUT = ['................', '................', '................', '................', '................', '................', '..1111....1111..', '..0000....0000..', '...3........3...', '...3........3...', '................', '.....000000.....', '................', '................', '................', '................']
const OPEN = ['................', '................', '................', '................', '..1111....1111..', '..0220....0220..', '..0220....0220..', '..0000....0000..', '...33......33...', '...3........3...', '....00000000....', '....04444440....', '....04555540....', '....04555540....', '....04444440....', '....00000000....']
const paintOf = (rows: string[]): Skin => (x, y) => {
  const c = rows[Math.min(15, y)]?.[Math.min(15, x)] ?? '.'
  return c === '0' ? rgb('#1c1a22') : c === '1' ? rgb('#8a8792') : c === '2' ? rgb('#ff5236') : c === '3' ? rgb('#7f7c8a') : c === '4' ? rgb('#2a0b08') : c === '5' ? rgb('#ff9a2e') : [0, 0, 0, 0]
}
const glowOf = (rows: string[]): Skin => (x, y) => {
  const c = rows[Math.min(15, y)]?.[Math.min(15, x)] ?? '.'
  return c === '2' ? rgb('#ff3418') : c === '5' ? rgb('#ff8a20') : ([0, 0, 0, 255] as RGBA)
}

/** Гаст: бледный куб с заплаканным лицом и девятью щупальцами; каждое гнётся в трёх местах. */
export class Ghast {
  readonly root = new Group()
  private readonly kit: ReturnType<Sculpt['build']>
  private readonly legs: [string, number][] = []
  constructor(scale: number) {
    const s = new Sculpt()
    const hide = (seed: number): Skin => (x, y, w, h) => {
      let k = 0.76 + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.24 + (hash(x >> 2, y >> 2, seed + 1) - 0.5) * 0.16 - (y / h) * 0.2
      if (y === 0) k += 0.16
      if (x === 0 || x === w - 1) k -= 0.12
      if (hash(x >> 1, y >> 2, seed + 4) > 0.93) k = 0.22
      return pick(PAL.ghast, k)
    }
    s.bone('body', null).bone('shut', 'body').bone('open', 'body')
    s.box('body', [-8, 0, -8], [16, 16, 16], hide(1))
    s.sheet('shut', [-8, 0, 8.06], 16, 16, 'xy', paintOf(SHUT), glowOf(SHUT)).sheet('open', [-8, 0, 8.08], 16, 16, 'xy', paintOf(OPEN), glowOf(OPEN))
    let n = 0
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const id = 'l' + n, len = 4 + Math.floor(hash(a, b, 3) * 3)
        s.bone(id + 'a', 'body', [a * 5.2, 0.4, b * 5.2]).bone(id + 'b', id + 'a', [0, -len, 0]).bone(id + 'c', id + 'b', [0, -len, 0])
        for (const [j, w] of [['a', 2.6], ['b', 2.2], ['c', 1.7]] as const) s.box(id + j, [-w / 2, -len - 0.3, -w / 2], [w, len + 0.3, w], hide(5 + n))
        this.legs.push([id, n++])
      }
    this.kit = s.build(scale, { roughness: 0.6, metalness: 0, envMapIntensity: 1 })
    withRim(this.kit.mat, 1.2)
    this.root.add(this.kit.root)
  }
  /** `wake` — 0 спит, 1 проснулся и кричит. */
  update(t: number, wake: number, mouth: number) {
    const b = this.kit.bones
    b.open!.visible = wake > 0.5
    b.shut!.visible = wake <= 0.5
    this.kit.mat.emissiveIntensity = 1.5 + mouth * 9
    for (const [id, n] of this.legs) {
      const w = t * 1.7 + n * 1.3, k = 0.14 + mouth * 0.3
      b[id + 'a']!.rotation.set(Math.sin(w) * k, 0, Math.cos(w * 0.8) * k)
      b[id + 'b']!.rotation.set(Math.sin(w - 0.9) * k * 1.5, 0, Math.cos(w * 0.8 - 0.9) * k * 1.5)
      b[id + 'c']!.rotation.set(Math.sin(w - 1.8) * k * 1.9, 0, Math.cos(w * 0.8 - 1.8) * k * 1.9)
    }
    const puff = 1 + Math.sin(t * 2.1) * 0.012 + mouth * 0.07
    b.body!.scale.set(puff, puff - mouth * 0.05, puff)
  }
}
