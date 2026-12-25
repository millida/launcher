import { Group } from 'three'
import { hash, PAL, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/** Иссушитель: три черепа с челюстями, плечи, хребет и рёбра, между которых помещается сундук. */
export class Witherling {
  readonly root = new Group()
  readonly bones: Record<string, Group>
  private readonly kit: ReturnType<Sculpt['build']>
  constructor(scale: number) {
    const s = new Sculpt()
    const rib = (seed: number): Skin => (x, y, w, h) => {
      const long = w > h ? x : y, across = w > h ? y : x, n = w > h ? h : w
      let k = 0.56 + (hash(long >> 1, across, seed) - 0.5) * 0.24
      if (across === 0) k += 0.36
      if (across === n - 1) k -= 0.3
      if (long % 7 === 3) k -= 0.2
      return pick(PAL.wither, k)
    }
    // Лицо черепа рисуем руками: глазницы, нос, зубы.
    const FACE = ['23333332', '33333333', '33233233', '20033002', '20033002', '23300332', '13233231', '03030300']
    const skull = (seed: number): Skin => (x, y, w, h, f) => {
      if (f === 5) {
        const c = FACE[Math.min(7, y)]?.[Math.min(7, Math.floor((x * 8) / w))] ?? '1'
        return pick(PAL.wither, [0.02, 0.5, 0.74, 0.96][+c]!)
      }
      let k = 0.6 + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.3 - (y / h) * 0.16
      if (y === 0) k += 0.3
      if (hash(x, y, seed + 3) > 0.93) k = 0.06
      return pick(PAL.wither, k)
    }
    const eyes: Skin = (x, y, w, _h, f) => (f === 5 && (y === 3 || y === 4) && [1, 2, 5, 6].includes(Math.floor((x * 8) / w)) ? (y === 3 ? rgb('#ffffff') : (rgb('#8fe9ff') as RGBA)) : [0, 0, 0, 255])
    s.bone('spine', null)
    s.box('spine', [-13, 9.5, -1.8], [26, 4, 4], rib(1)).box('spine', [-1.5, -3, 3.4], [3, 13, 3], rib(2)).box('spine', [-1.2, -11, 3.6], [2.4, 9, 2.4], rib(3), { taper: 1 })
    // Рёбра обнимают сундук дугой: бок, перёд.
    for (let i = 0; i < 3; i++) {
      const y = 5.4 - i * 4
      s.box('spine', [-9.4 + i * 0.6, y, 2.6], [18.8 - i * 1.2, 2.6, 2.4], rib(5 + i))
      for (const k of [-1, 1]) {
        s.box('spine', [k * (8.6 - i * 0.6) - 1, y, -7.6], [2.4, 2.6, 10.6], rib(9 + i)).box('spine', [k * (6.6 - i * 0.6) - 1.8, y, -8.8], [4.6, 2.6, 2.4], rib(12 + i), { turn: [0, k * 0.3, 0] })
      }
    }
    const head = (n: string, x: number, size: number, seed: number) => {
      s.bone(n, null, [x, 13.2, 0]).bone(n + 'j', n, [0, 1.4, 1])
      const r = size / 2
      s.box(n, [-r, 1.4, -r], [size, size - 1, size], skull(seed), { glow: eyes })
      s.box(n + 'j', [-r + 0.8, -2, -r - 0.8], [size - 1.6, 2, size - 1.4], rib(20 + seed))
      for (let i = 0; i < 4; i++) s.box(n + 'j', [-r + 1.4 + i * ((size - 3) / 3) - 0.4, -0.2, -r - 0.7], [0.9, 1.2, 0.9], (a, b) => pick(PAL.fossil, 0.8 - (a + b) * 0.1))
    }
    head('mid', 0, 10, 1)
    head('left', -11.5, 8, 2)
    head('right', 11.5, 8, 3)
    this.kit = s.build(scale, { roughness: 0.5, metalness: 0.1, envMapIntensity: 1 })
    withRim(this.kit.mat, 1.5)
    this.bones = this.kit.bones
    this.root.add(this.kit.root)
    this.kit.root.rotation.y = Math.PI
  }
  set glow(k: number) {
    this.kit.mat.emissiveIntensity = k
  }
  /** Моргание перед взрывом: весь белеет, как динамит. */
  white(k: number) {
    this.kit.mat.color.setScalar(1 + k * 14)
  }
}
