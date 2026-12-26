import { CatmullRomCurve3, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { bone, CLEAR, hash, PAL, pick, rgb, scales, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/**
 * Дракон Края в полный объём: голова с рогами, челюстью и зубами, шея из шести звеньев, хвост из двенадцати с шипами,
 * крылья из двух суставов с рваной перепонкой. Летит по кривой: шея и хвост повторяют путь головы с опозданием.
 */
const NECK = 6
const TAIL = 13
const PATCH = 64

/** Перепонка: жилки-пальцы расходятся от сустава, край выеден дугами, у кости темнее, к краю просвечивает. */
const membrane = (seed: number, far: boolean): Skin => (x, y, w, h) => {
  const u = x / (w - 1), v = y / (h - 1)
  const fingers = far ? [0.02, 0.3, 0.62, 0.98] : [0.02, 0.34, 0.68, 0.99]
  // Дуги между пальцами.
  let edge = 1
  for (let i = 0; i < fingers.length - 1; i++) {
    const a = fingers[i]!, b = fingers[i + 1]!
    if (u >= a && u <= b) edge = 1 - Math.sin(((u - a) / (b - a)) * Math.PI) * (far ? 0.3 : 0.2) - (far ? u * u * 0.55 : 0.02)
  }
  edge += (hash(x >> 1, 3, seed) - 0.5) * 0.05
  if (v > edge) return CLEAR
  // Дыры у края: старый дракон.
  const hx = hash(Math.floor(x / 5), Math.floor(y / 5), seed + 2)
  if (hx > 0.955 && v > 0.45 && Math.hypot((x % 5) - 2, (y % 5) - 2) < 1.8) return CLEAR
  let near = 1
  for (const f of fingers) near = Math.min(near, Math.abs(u - (f * (0.55 + 0.45 * v) + (far ? 0 : 0.02))))
  if (near < 0.016) return pick(PAL.scale, 0.62 - v * 0.2)
  if (near < 0.034) return pick(PAL.skin, 0.06)
  const vein = Math.abs(Math.sin(u * 26 + v * 9 + hash(x >> 3, y >> 3, seed) * 1.4)) < 0.11
  let k = 0.12 + v * 0.42 + (hash(x >> 1, y >> 2, seed) - 0.5) * 0.12 - (vein ? 0.16 : 0)
  if (v > edge - 0.035) k = 0.05
  return pick(PAL.skin, k)
}
/** На просвет перепонка теплее: свет проходит через неё. */
const lit = (skin: Skin, k: number): Skin => (x, y, w, h, f) => {
  const c = skin(x, y, w, h, f)
  return c[3] ? ([c[0] * k, c[1] * k * 0.55, c[2] * k, 255] as RGBA) : [0, 0, 0, 255]
}
const face = (base: Skin): Skin => base

export class Dragon {
  readonly root = new Group()
  readonly bones: Record<string, Group>
  private readonly kit: ReturnType<Sculpt['build']>
  private readonly tmp = { p: new Vector3(), q: new Vector3(), up: new Vector3(0, 1, 0), m: new Matrix4(), r: new Quaternion() }
  private readonly links: Group[] = []
  readonly jawAt = new Vector3()

  constructor(scale = 0.05) {
    const s = new Sculpt()
    const sc = scales(3), top = scales(5, 0.12), dark = scales(8, -0.1), b = bone(4)
    s.bone('body', null).bone('head', null).bone('jaw', 'head', [0, -3, -6])
    for (let i = 0; i < NECK; i++) s.bone('neck' + i, null)
    for (let i = 0; i < TAIL; i++) s.bone('tail' + i, null)
    // Туловище: грудь шире таза, хребет гребнем, светлое брюхо пластинами.
    s.box('body', [-12, -12, -20], [24, 23, 26], sc).box('body', [-10, -10, 6], [20, 20, 24], sc).box('body', [-8, -14, -18], [16, 3, 44], bone(7))
    for (let i = 0; i < 6; i++) s.box('body', [-1.5, 9.5 - i * 0.35, -18 + i * 8], [3, 9 - Math.abs(i - 2), 5], b, { taper: 0.25, turn: [-0.35, 0, 0] })
    for (const k of [-1, 1]) {
      s.box('body', [k * 11 - 4, -4, -19], [8, 12, 13], top, { turn: [0, 0, k * -0.25] })
      // Лапы поджаты, когти — кость.
      s.box('body', [k * 9 - 4, -20, -12], [8, 13, 9], dark, { turn: [0.5, 0, 0] }).box('body', [k * 9 - 3, -27, -4], [6, 12, 6], dark, { turn: [-0.7, 0, 0] })
      s.box('body', [k * 9 - 5, -19, 14], [10, 15, 11], dark, { turn: [-0.4, 0, 0] }).box('body', [k * 9 - 3.5, -28, 20], [7, 13, 7], dark, { turn: [0.6, 0, 0] })
      for (const c of [-2, 0.5, 3]) s.box('body', [k * 9 + c - 1.5, -31, -1], [2, 6, 2], b, { taper: 0.2, turn: [2.6, 0, 0] })
    }
    // Голова: лоб, морда, надбровья, глаза, ноздри, зубы.
    const nose = (x: number, y: number, w: number, f: number) => f === 5 && y > 1 && y < 5 && ((x > 1 && x < 4) || (x > w - 5 && x < w - 2))
    const snout: Skin = (x, y, w, h, f) => (nose(x, y, w, f) ? rgb(y === 2 ? '#3a0a52' : '#ff63ff') : f === 5 && y > h - 3 ? pick(PAL.scale, 0.08) : sc(x, y, w, h, f))
    s.box('head', [-8, -4, -8], [16, 12, 15], top).box('head', [-6, -3, -24], [12, 7, 17], snout, { glow: (x, y, w, _h, f) => (nose(x, y, w, f) && y > 2 ? rgb('#d020ff') : [0, 0, 0, 255]) })
    for (let i = 0; i < 4; i++) s.box('head', [-5 + i * 3 - 0.2, -5.4 - (i % 3 ? 0 : 1), -24.4], [1.6, 3 + (i % 3 ? 0 : 1), 1.6], b, { taper: 0.1, turn: [Math.PI, 0, 0] })
    s.box('head', [-7, 5, -11], [14, 4, 8], top, { turn: [0.18, 0, 0] })
    s.box('head', [-5, 3.2, -23.5], [3, 2, 4], dark).box('head', [2, 3.2, -23.5], [3, 2, 4], dark)
    const eye: Skin = (x, y, w, h) => (y === 0 || y === h - 1 ? rgb('#1a0626') : x > w * 0.35 && x < w * 0.62 ? rgb('#fff2ff') : rgb('#f04bff'))
    const eyeGlow: Skin = (x, y, w, h) => (y === 0 || y === h - 1 ? [0, 0, 0, 255] : x > w * 0.35 && x < w * 0.62 ? rgb('#ffe2ff') : rgb('#e02bff'))
    for (const k of [-1, 1]) {
      s.box('head', [k * 7.4 - 1.2, 1.4, -10.5], [2.4, 4, 6], eye, { glow: eyeGlow, turn: [0, 0, k * -0.12] })
      s.box('head', [k * 5.6 - 1.5, 7, 1], [4, 12, 4], b, { taper: 0.7, turn: [-0.95, 0, k * -0.22] }).box('head', [k * 7.2 - 1.2, 13, 9], [3, 12, 3], b, { taper: 0.15, turn: [-1.25, 0, k * -0.35] })
      s.box('head', [k * 8.4 - 1, -2, 3], [2.5, 9, 2.5], b, { taper: 0.15, turn: [-1.5, 0, k * -0.7] })
      for (let i = 0; i < 5; i++) s.box('head', [k * 5 - 0.8, -5.6, -22 + i * 3.4], [1.6, 3.4 - (i % 2), 1.6], b, { taper: 0.1, turn: [Math.PI, 0, 0] })
    }
    s.box('jaw', [-5.5, -3.5, -17], [11, 4, 18], dark).box('jaw', [-4, -0.2, -15], [8, 1, 14], (x, y) => pick(PAL.skin, 0.5 + (hash(x, y, 3) - 0.5) * 0.3))
    for (const k of [-1, 1]) for (let i = 0; i < 4; i++) s.box('jaw', [k * 4.5 - 0.7, 0.2, -16 + i * 3.8], [1.5, 3 - (i % 2) * 0.8, 1.5], b, { taper: 0.1 })
    for (let i = 0; i < NECK; i++) {
      const w = 11 + i * 0.9
      s.box('neck' + i, [-w / 2, -w / 2, -6], [w, w, 12], i % 2 ? sc : top).box('neck' + i, [-1.2, w / 2 - 0.5, -3], [2.4, 6, 5], b, { taper: 0.2, turn: [-0.4, 0, 0] })
    }
    for (let i = 0; i < TAIL; i++) {
      const w = Math.max(3, 13 - i * 0.85)
      s.box('tail' + i, [-w / 2, -w / 2, -6], [w, w, 12.5], i % 2 ? sc : dark)
      if (i % 2 === 0) s.box('tail' + i, [-1, w / 2 - 0.4, -2], [2, 6 - i * 0.3, 4], b, { taper: 0.2, turn: [-0.5, 0, 0] })
    }
    const last = 'tail' + (TAIL - 1)
    s.box(last, [-1.5, -1.5, 5], [3, 3, 9], b, { taper: 1 })
    for (const k of [-1, 1]) s.box(last, [k * 3 - 1.5, -1, 5], [3, 9, 2], b, { taper: 0.1, turn: [1.2, k * 0.6, 0] })
    // Крылья: плечо, предплечье, пальцы листом, коготь на сгибе.
    for (const k of [-1, 1] as const) {
      const n = k < 0 ? 'L' : 'R'
      s.bone('wing' + n, 'body', [k * 11, 7, -14]).bone('tip' + n, 'wing' + n, [k * PATCH, 0, 0])
      const x0 = k > 0 ? 0 : -PATCH
      s.box('wing' + n, [x0, -3.5, -3.5], [PATCH, 7, 7], top).box('tip' + n, [x0, -2, -2], [PATCH, 4, 4], top)
      s.box('tip' + n, [k * 1 - 1.5, 1, -8], [3, 11, 3], b, { taper: 0.1, turn: [-0.9, 0, 0] })
      const near = membrane(11, false), far = membrane(17, true)
      const flip = (f: Skin): Skin => (k > 0 ? f : (x, y, w, h, q) => f(w - 1 - x, y, w, h, q))
      s.sheet('wing' + n, [x0, 0.2, 2], PATCH, 58, 'xz', flip(near), flip(lit(near, 0.5)))
      s.sheet('tip' + n, [x0, 0.1, 1], PATCH, 60, 'xz', flip(far), flip(lit(far, 0.62)))
    }
    void face
    this.kit = s.build(1, { roughness: 0.5, metalness: 0.12, envMapIntensity: 1.1 })
    withRim(this.kit.mat, 1.7)
    this.bones = this.kit.bones
    this.root.add(this.kit.root)
    this.root.scale.setScalar(scale)
    this.scale = scale
    this.kit.root.traverse((o) => (o.frustumCulled = false))
    for (let i = 0; i < NECK; i++) this.links.push(this.bones['neck' + i]!)
  }
  private readonly scale: number

  set glow(k: number) {
    this.kit.mat.emissiveIntensity = k
  }

  /**
   * `path` — путь головы в мире, `s` — где она сейчас (в тех же единицах длины, что и мир). Остальное тянется следом.
   * `flap` — фаза крыла, `spread` — насколько раскрыто (0 — сложено в пике), `jaw` — пасть 0…1.
   */
  fly(path: CatmullRomCurve3, s: number, flap: number, spread: number, jaw: number, bank = 0) {
    const len = path.getLength()
    const k = this.scale
    const at = (d: number, g: Group, extraY = 0) => {
      const u = Math.max(0.0001, Math.min(0.9999, (s - d * k) / len))
      const { p, q, up, m, r } = this.tmp
      path.getPointAt(u, p)
      path.getTangentAt(u, q)
      m.lookAt(q.set(p.x + q.x, p.y + q.y, p.z + q.z), p, up)
      r.setFromRotationMatrix(m)
      g.quaternion.copy(r)
      g.rotateZ(Math.PI * 0 + bank)
      g.rotateY(Math.PI)
      g.position.copy(p).divideScalar(k)
      g.position.y += extraY
    }
    const beat = Math.sin(flap)
    at(0, this.bones.head!)
    this.bones.head!.rotateX(-0.08 + jaw * 0.32)
    this.bones.jaw!.rotation.x = jaw * 0.85
    for (let i = 0; i < NECK; i++) at(12 + i * 11, this.links[i]!, Math.sin(flap - 0.5 - i * 0.35) * 1.6)
    at(12 + NECK * 11 + 16, this.bones.body!, beat * -3.2)
    for (let i = 0; i < TAIL; i++) at(12 + NECK * 11 + 52 + i * 11.6, this.bones['tail' + i]!, Math.sin(flap - 1.4 - i * 0.42) * (2 + i * 0.7))
    for (const [n, d] of [['L', 1], ['R', -1]] as const) {
      const w = this.bones['wing' + n]!, t = this.bones['tip' + n]!
      // Взмах: плечо ведёт, кисть догоняет; в пике крылья прижаты назад.
      w.rotation.set(0.12 * Math.cos(flap) * spread, d * (0.12 + (1 - spread) * 1.05), d * (-0.18 - beat * 0.62) * (0.35 + 0.65 * spread))
      t.rotation.set(0, d * (0.1 + (1 - spread) * 0.95), d * (0.32 + Math.sin(flap - 1.0) * 0.72) * (0.4 + 0.6 * spread))
    }
    this.bones.jaw!.updateWorldMatrix(true, false)
    this.jawAt.set(0, 2, -16)
    this.bones.jaw!.localToWorld(this.jawAt)
  }

  dispose() {
    this.kit.dispose()
  }
}
