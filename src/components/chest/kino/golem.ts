import { Group } from 'three'
import { hash, PAL, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/** Прорезь на тыкве: глаза и рот, 26 точек в ширину. */
const FACE = ['..........................', '..........................', '..........................', '..........................', '..........................', '.....##............##.....', '....####..........####....', '...######........######...', '...######........######...', '...######........######...', '..........................', '............##............', '...........####...........', '..........................', '...##................##...', '...####..##....##..####...', '....##################....', '.....####.######.####.....', '.......##..####..##.......', '..........................', '..........................', '..........................']

/** Снежный голем выше домов: три кома, тыква со светом внутри, красный шарф, руки-брёвна в варежках держат подарок. */
export class Golem {
  readonly root = new Group()
  readonly bones: Record<string, Group>
  private readonly kit: ReturnType<Sculpt['build']>
  constructor(scale: number) {
    const s = new Sculpt()
    const snow = (seed: number): Skin => (x, y, w, h) => {
      let k = 0.76 + (hash((x + (y >> 2)) >> 2, y >> 2, seed) - 0.5) * 0.26 - (y / h) * 0.22
      if (y < 2) k += 0.2
      if (x === 0 || x === w - 1) k -= 0.1
      if (hash(x, y, seed + 2) > 0.985) k = 1
      return pick(PAL.snow, k)
    }
    const coal: Skin = (x, y) => pick(['#0c0d12', '#1b1e27', '#2e3340', '#555d70'], 0.35 + (x === 0 || y === 0 ? 0.5 : 0))
    const bark: Skin = (x, y, w, h) => pick(PAL.log, 0.5 + (hash(w > h ? y : x, (w > h ? x : y) >> 2, 5) - 0.5) * 0.6)
    const cloth = (seed: number): Skin => (x, y) => pick(PAL.cloth, ((x >> 2) + (y >> 2)) % 4 === 0 ? 0.86 : 0.5 + (hash(x, y, seed) - 0.5) * 0.2)
    const gourd: Skin = (x, y, _w, h, f) => {
      if (f === 4 && FACE[Math.min(21, y)]?.[Math.min(25, x)] === '#') return rgb('#ffe08a')
      const rib = x % 6
      return pick(PAL.pumpkin, 0.52 + (rib === 0 ? -0.34 : rib === 2 ? 0.26 : 0) - (y / h) * 0.24 + (y < 2 ? 0.2 : 0) + (hash(x >> 1, y >> 1, 4) - 0.5) * 0.12)
    }
    const fire: Skin = (x, y, _w, _h, f) => (f === 4 && FACE[Math.min(21, y)]?.[Math.min(25, x)] === '#' ? pick(['#ff7a10', '#ffa52a', '#ffd060'], 1 - Math.abs(y - 11) / 14) : ([0, 0, 0, 255] as RGBA))
    s.bone('base', null).bone('mid', 'base', [0, 32, 0]).bone('head', 'mid', [0, 27, 0]).bone('armL', 'mid', [-19, 17, 4]).bone('armR', 'mid', [19, 17, 4]).bone('tail', 'mid', [-9, 26, 17])
    // Комья ступенями: шар, а не куб.
    s.box('base', [-25, 0, -21], [50, 26, 42], snow(1)).box('base', [-21, 26, -17], [42, 6, 34], snow(2)).box('base', [-21, 3, -25], [42, 20, 50], snow(3))
    s.box('mid', [-18, 0, -15], [36, 22, 30], snow(4)).box('mid', [-15, 22, -12], [30, 5, 24], snow(5)).box('mid', [-15, 3, -18], [30, 16, 36], snow(6))
    for (let i = 0; i < 3; i++) s.box('mid', [-2, 3 + i * 6, 18], [4, 4, 2], coal)
    s.box('mid', [-16, 23, -14], [32, 5, 28], cloth(1))
    s.box('tail', [0, -15, 0], [7, 17, 3], cloth(2)).box('tail', [0, -18, 0], [2, 3, 3], cloth(3)).box('tail', [4, -18, 0], [2, 3, 3], cloth(3))
    s.box('head', [-13, 0, -13], [26, 22, 26], gourd, { glow: fire })
    // Красный колпак, кромка из снега.
    s.box('head', [-14.5, 21, -14.5], [29, 5, 29], snow(8)).box('head', [-11, 26, -11], [22, 6, 22], cloth(4)).box('head', [-8, 32, -8], [15, 5, 15], cloth(5)).box('head', [-3, 36, -5], [12, 5, 9], cloth(6)).box('head', [6, 33, -4], [7, 7, 7], snow(9))
    for (const k of [-1, 1]) {
      const n = k < 0 ? 'armL' : 'armR'
      s.box(n, [-2.5, -2.5, 0], [5, 5, 25], bark)
      s.box(n, [-4.5, -4.5, 21], [9, 9, 10], cloth(7)).box(n, [-5, -5, 19], [10, 10, 3], snow(10)).box(n, [k > 0 ? -7 : 4, -2, 23], [3, 4, 6], cloth(8))
    }
    this.kit = s.build(scale, { roughness: 0.72, metalness: 0, envMapIntensity: 0.8 })
    withRim(this.kit.mat, 1.2)
    this.bones = this.kit.bones
    this.root.add(this.kit.root)
  }
  /** `glee` — радость: качается и приседает; `up` — поднимает подарок над головой; `gleam` — свет в прорезях. */
  update(t: number, glee: number, up: number, squeeze: number, gleam: number) {
    const b = this.bones
    const breath = Math.sin(t * 1.7) * 0.012
    b.base!.scale.set(1 + glee * 0.05 - breath, 1 - glee * 0.07 + breath, 1 + glee * 0.05 - breath)
    b.mid!.rotation.set(-up * 0.12, Math.sin(t * 0.9) * 0.03, Math.sin(t * 1.3) * 0.02 + Math.sin(t * 12) * 0.03 * glee)
    b.head!.rotation.set(0.1 - up * 0.5 + Math.sin(t * 1.1) * 0.03, Math.sin(t * 0.7) * 0.06, Math.sin(t * 0.9) * 0.05 + glee * 0.1 * Math.sin(t * 10))
    for (const [n, k] of [['armL', -1], ['armR', 1]] as const) b[n]!.rotation.set(0.62 - up * 1.95, -k * (0.34 + squeeze * 0.1 - up * 0.1), 0), b[n]!.scale.set(1, 1, 1 + up * 0.7)
    b.tail!.rotation.set(0.12 + Math.sin(t * 2.1) * 0.1, 0, Math.sin(t * 1.6) * 0.09)
    this.kit.mat.emissiveIntensity = gleam
  }
}
