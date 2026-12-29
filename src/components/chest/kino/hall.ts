import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, PlaneGeometry, ShaderMaterial, Vector3, type Texture } from 'three'
import { NOISE } from './glsl'
import { type Kind } from './isle'
import { Canvas16, hash, PAL, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z
/** Ряды колонн; занавесы висят на трёх из них. */
export const ROWS = [10, 5, 0, -5, -10, -15, -20, -25, -30]
export const DRAPES = [-5, -13, -21]
export const THRONE = -29
/** Верх ступеней у трона. */
export const STEP = 2.5
/** Тронный зал: мрамор, ковёр, колонны со стрельчатыми рёбрами, окна по бокам, ступени и трон. */
export function hall(): { blocks: Map<string, Kind>; candles: Vector3[]; panes: { at: Vector3; side: number }[] } {
  const b = new Map<string, Kind>(), candles: Vector3[] = [], panes: { at: Vector3; side: number }[] = []
  const H = 15, W = 10
  for (let z = -35; z <= 14; z++) {
    for (let x = -W; x <= W; x++) {
      const rug = Math.abs(x) <= 1
      b.set(key(x, 0, z), rug ? 'carpet' : Math.abs(x) === 2 ? 'gild' : 'marble')
      b.set(key(x, H + 2, z), 'keep')
    }
    const bay = ROWS.reduce((m, r) => Math.min(m, Math.abs(z - (r - 2.5))), 9)
    for (const s of [-1, 1])
      for (let y = 1; y < H + 2; y++) {
        // Окно в каждом пролёте: стрельчатый верх.
        const open = bay <= 1 && y >= 4 && y <= 12 - bay
        if (!open) b.set(key(s * W, y, z), y === 2 || y === 13 ? 'gild' : 'keep')
      }
  }
  for (const z of ROWS) {
    if (z - 2.5 > -33) for (const s of [-1, 1]) panes.push({ at: new Vector3(s * (W + 0.1), 8.5, z - 2.5), side: s })
    for (const s of [-1, 1]) {
      for (let y = 1; y <= 11; y++)
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) b.set(key(s * (6 + i), y, z + j), y === 1 || y === 11 ? 'trim' : y === 6 ? 'gild' : 'keep')
      // Рёбра свода сходятся к середине.
      for (let i = 0; i <= 6; i++) {
        const y = 11 + Math.round(Math.sqrt(1 - ((i - 0.5) / 7) ** 2) * 0 + Math.sin((1 - i / 6.5) * Math.PI * 0.5) * 4.6)
        for (let q = y - 1; q <= y; q++) b.set(key(s * i, q, z), i === 0 ? 'trim' : 'keep')
      }
      if (z < 9) candles.push(new Vector3(s * 5.1, 3.1, z + 0.5))
    }
  }
  for (const c of candles) for (let y = 1; y <= 2; y++) b.set(key(Math.round(c.x), y, Math.round(c.z - 0.5)), y === 2 ? 'trim' : 'keep')
  // Ступени и трон.
  for (let k = 0; k < 2; k++)
    for (let x = -6 + k; x <= 6 - k; x++) for (let z = THRONE + 3 - k * 2; z >= -35; z--) b.set(key(x, 1 + k, z), Math.abs(x) <= 1 ? 'carpet' : z === THRONE + 3 - k * 2 ? 'gild' : 'marble')
  for (let y = 3; y <= 9; y++)
    for (let x = -2; x <= 2; x++) {
      const back = THRONE - 3
      if (y <= 9 - Math.abs(x) * 1.2) b.set(key(x, y, back), Math.abs(x) === 2 || y >= 8 - Math.abs(x) ? 'trim' : 'carpet')
      if (y === 4 && Math.abs(x) < 2) b.set(key(x, y, back + 1), 'carpet'), b.set(key(x, y - 1, back + 1), 'gild')
      if (Math.abs(x) === 2 && y <= 5) b.set(key(x, y, back + 1), 'trim')
    }
  // Торец с круглым окном.
  for (let x = -W; x <= W; x++)
    for (let y = 1; y < H + 2; y++) if (Math.hypot(x, y - 10.5) > 5.2) b.set(key(x, y, -36), 'keep')
  for (let x = -W; x <= W; x++) for (let y = 1; y < H + 2; y++) b.set(key(x, y, 15), 'keep')
  return { blocks: b, candles, panes }
}

const plain = 'varying vec2 vU; varying vec3 vW; void main() { vU = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }'
/** Витраж: рисунок по точкам, свинцовый переплёт; разгорается от середины к краям. */
export class Glass {
  readonly mesh: Mesh
  readonly u: { tMap: { value: Texture }; uK: { value: number }; uOpen: { value: number }; uC: { value: Color }; uT: { value: number } }
  constructor(w: number, h: number, dots: number, skin: Skin) {
    const W = Math.round(w * dots), H = Math.round(h * dots), c = new Canvas16(W, H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) c.set(x, y, skin(x, y, W, H, 4))
    this.u = { tMap: { value: c.texture() }, uK: { value: 1 }, uOpen: { value: 1 }, uC: { value: new Color(1, 1, 1) }, uT: { value: 0 } }
    this.mesh = new Mesh(new PlaneGeometry(w, h), new ShaderMaterial({
      uniforms: this.u, side: DoubleSide, vertexShader: plain,
      fragmentShader: `varying vec2 vU; uniform sampler2D tMap; uniform float uK, uOpen, uT; uniform vec3 uC; ${NOISE} void main() { vec4 t = texture2D(tMap, vU); if (t.a < .5) discard; float r = length(vU - .5) * 1.42; float on = smoothstep(r - .12, r + .12, uOpen * 1.3); float shine = .8 + .35 * vnoise(vec3(vU * 5., uT * .3)); gl_FragColor = vec4(t.rgb * uC * uK * shine * (.02 + on), 1.); }`,
    }))
  }
}
/** Круглое окно: солнце о двенадцати лучах, лепестки, кольца. */
export const roseSkin: Skin = (x, y, w, h) => {
  const a = Math.atan2(y - h / 2 + 0.5, x - w / 2 + 0.5), r = Math.hypot(x - w / 2 + 0.5, y - h / 2 + 0.5) / (w / 2)
  if (r > 0.995) return [0, 0, 0, 0]
  const lead: RGBA = [6, 4, 6, 255], u = ((a / Math.PI) * 6 + 12.5) % 1, s = Math.abs(u - 0.5) * 2, n = Math.floor((a / Math.PI) * 6 + 12.5) % 2
  const rings = [0.17, 0.3, 0.62, 0.9]
  if (rings.some((q) => Math.abs(r - q) < 0.014) || r > 0.975) return lead
  const j = hash(x >> 1, y >> 1, 3)
  if (r < 0.17) return pick(['#ffc94a', '#ffe08a', '#fff6d0'], 0.4 + j * 0.6)
  if (r < 0.3) return s > 0.92 ? lead : pick(['#ff7a1c', '#ffa53a', '#ffd06a'], j)
  if (r < 0.62) {
    const petal = Math.sin(((r - 0.3) / 0.32) * Math.PI) * 0.86
    if (Math.abs(s - petal) < 0.09) return lead
    return s < petal ? pick(['#a80f24', '#d62436', '#ff4a50'], j) : pick(['#1c2a7a', '#2c44b0', '#4a6ae0'], j)
  }
  if (r < 0.9) {
    const drop = 1 - ((r - 0.76) / 0.12) ** 2
    if (Math.abs(s - drop * 0.7) < 0.08) return lead
    return s < drop * 0.7 ? pick(['#ffb02a', '#ffd05a', '#fff0b0'], j) : pick(n ? ['#6a0a1c', '#92142a', '#b82a3a'] : ['#142060', '#203490', '#3450c0'], j)
  }
  return ((a / Math.PI) * 24 + 48) % 1 < 0.14 ? lead : pick(['#ff8a2a', '#ffb04a', '#ffd88a'], j)
}
/** Узкое боковое окно: ромбы, холодное стекло, герб. */
export const laneSkin: Skin = (x, y, w, h) => {
  const cx = x - w / 2 + 0.5, top = w / 2
  if (y < top && Math.hypot(cx, (y - top) * 0.8) > w / 2) return [0, 0, 0, 0]
  const e = Math.min(x, w - 1 - x)
  if (e < 1 || y > h - 2) return [5, 6, 10, 255]
  const d = (x + y) % 8 === 0 || (x - y + 800) % 8 === 0
  if (d) return [5, 6, 10, 255]
  const k = hash((x + y) >> 3, (x - y + 800) >> 3, 5)
  if (Math.hypot(cx, y - h * 0.42) < w * 0.26) return pick(['#c98a2a', '#ffc04a', '#ffe6a0'], k)
  return pick(['#3a5ab0', '#5a86e0', '#8ab4ff', '#c8e0ff'], k)
}

/** Лучи из окон: косые полосы света с пылью. Разгораются по очереди вместе с залом. */
export class Shafts {
  readonly mesh: Mesh
  readonly u = { uK: { value: 1 }, uT: { value: 0 }, uC: { value: new Color('#8fb4ff') }, uSpan: { value: -1 } }
  constructor(from: Vector3[], dir: Vector3) {
    const pos: number[] = [], uv: number[] = [], idx: number[] = []
    for (const p of from)
      for (const dz of [-0.9, 0, 0.9]) {
        const b = pos.length / 3
        const long = (y: number) => (y - 0.6) / -dir.y
        for (const [y, v] of [[12, 1], [4, 0]] as const) {
          const l = long(y)
          pos.push(p.x, y, p.z + dz, p.x + dir.x * l, y + dir.y * l, p.z + dz + dir.z * l)
          uv.push(0, v, 1, v)
        }
        idx.push(b, b + 1, b + 3, b, b + 3, b + 2)
      }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    g.setIndex(idx)
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: this.u, vertexShader: plain,
      fragmentShader: `varying vec2 vU; varying vec3 vW; uniform float uK, uT, uSpan; uniform vec3 uC; ${NOISE} void main() { float e = smoothstep(0., .16, vU.y) * smoothstep(1., .84, vU.y); float dust = .55 + .8 * vnoise(vW * vec3(.9, 1.3, .9) + vec3(uT * .12, uT * .05, 0.)); float a = e * pow(max(0., 1. - vU.x), .8) * dust * smoothstep(uSpan - 1.5, uSpan + 1.5, vW.z); gl_FragColor = vec4(uC * a * uK * .075, 1.); }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }
}

const GOLD = ['#5a3208', '#9a5e14', '#d6952a', '#f8c850', '#ffeaa0'] as const
const STEEL = ['#232634', '#383d50', '#545b72', '#767e98', '#a0a8c0', '#d6dcec'] as const
/** Пустые доспехи: внутри никого, только два огонька. Сидят понурые, на ударе поднимают голову и меч. */
export class Guard {
  readonly root = new Group()
  private readonly kit: ReturnType<Sculpt['build']>
  constructor(scale: number, private readonly seed: number) {
    const s = new Sculpt()
    const plate = (k0 = 0.5): Skin => (x, y, w, h) => { const e = Math.min(x, w - 1 - x, y, h - 1 - y); return e === 0 && w > 4 && h > 4 ? pick(GOLD, y === 0 ? 0.9 : x === 0 ? 0.6 : 0.35) : pick(STEEL, k0 + (x < w * 0.35 ? 0.16 : x > w * 0.7 ? -0.16 : 0) - (y / h) * 0.2 + (hash(x, y >> 1, this.seed) - 0.5) * 0.08) }
    const gold: Skin = (x, y, w, h) => pick(GOLD, 0.55 + (y === 0 ? 0.4 : y === h - 1 ? -0.4 : 0) + (x === 0 ? 0.2 : x === w - 1 ? -0.2 : 0))
    const velvet: Skin = (x, y, w, h) => (x === 0 || x === w - 1 || y >= h - 2 ? pick(GOLD, 0.5 + (y & 1) * 0.2) : pick(PAL.velvet, 0.5 + Math.sin(x * 1.1) * 0.2 - (y / h) * 0.2))
    const eye = (x: number, y: number) => y >= 4 && y <= 5 && ((x >= 1 && x <= 3) || (x >= 6 && x <= 8))
    const helm: Skin = (x, y, w, h, f) => (f === 4 && y >= 3 && y <= 6 && x >= 1 && x <= w - 2 && !(x === 4 && y > 3) ? (eye(x, y) ? rgb('#ffd890') : rgb('#050508')) : plate(0.56)(x, y, w, h, f))
    const helmGlow: Skin = (x, y, _w, _h, f) => (f === 4 && eye(x, y) ? pick(['#ff9a2a', '#ffc860'], y === 4 ? 0.9 : 0.1) : [0, 0, 0, 255])
    s.bone('hip', null, [0, 12, 0]).bone('body', 'hip').bone('head', 'body', [0, 12, 0]).bone('armL', 'body', [-5.5, 10.5, 0]).bone('armR', 'body', [5.5, 10.5, 0]).bone('sword', 'armR', [0, -9, 1]).bone('legL', 'hip', [-2.2, 0, 0]).bone('legR', 'hip', [2.2, 0, 0]).bone('cape', 'body', [0, 12, -2.6])
    s.box('body', [-4.5, 0, -2.5], [9, 12, 5], plate()).box('body', [-2, 5, 2.4], [4, 4, 1], gold).box('hip', [-5, -3, -3], [10, 4, 6], gold)
    s.box('head', [-4.5, 0.5, -4.5], [9, 9, 9], helm, { glow: helmGlow }).box('head', [-1, 9, -5], [2, 3, 10], (x, y) => pick(PAL.velvet, 0.55 + (hash(x, y, 2) - 0.5) * 0.4)).box('head', [-5, 7.4, -5], [10, 1.2, 10], gold)
    for (const [n, k] of [['armL', -1], ['armR', 1]] as const) s.box(n, [-1.8, -10, -2], [3.6, 11, 4], plate(0.44)).box(n, [-2.8, -1.4, -2.8], [5.6, 4, 5.6], plate(0.62)).box(n, [-2.2, -10.6, -2.3], [4.4, 3, 4.6], gold), void k
    for (const n of ['legL', 'legR']) s.box(n, [-2.1, -12, -2.1], [4.2, 12, 4.2], plate(0.4)).box(n, [-2.4, -7, -2.6], [4.8, 3, 5], gold).box(n, [-2.4, -12, -2.6], [4.8, 3, 6], plate(0.3))
    s.sheet('cape', [-5.5, -21, 0], 11, 21, 'xy', velvet)
    const blade: Skin = (x, y, w) => pick(['#6a7084', '#a2a9ba', '#dfe4ee', '#ffffff'], x === 0 ? 0.9 : x === w - 1 ? 0.2 : 0.55 + ((y >> 2) & 1) * 0.1)
    s.box('sword', [-1, 1.5, -0.6], [2, 21, 1.2], blade).box('sword', [-3.4, 0, -1], [6.8, 1.8, 2], gold).box('sword', [-0.7, -4, -0.7], [1.4, 4, 1.4], (_x, y) => pick(PAL.velvet, 0.4 + (y & 1) * 0.3)).box('sword', [-1, -5.6, -1], [2, 2, 2], gold)
    this.kit = s.build(scale, { roughness: 0.3, metalness: 0.72, envMapIntensity: 1.5 })
    withRim(this.kit.mat, 1.5)
    this.root.add(this.kit.root)
  }
  /** `wake` — поднялся, `salute` — меч перед лицом, `look` — куда повернул голову, `w` — ход покоя, кратный петле. */
  pose(t: number, w: number, wake: number, salute: number, look: number, wind: number) {
    const b = this.kit.bones, s = Math.sin(t * w + this.seed) * 0.5 + 0.5, low = 1 - wake
    b.hip!.position.y = 12 - low * 0.8
    b.body!.rotation.set(low * 0.34 + s * 0.02, 0, 0)
    b.head!.rotation.set(low * 0.62 - s * 0.03, look * wake, 0)
    b.armL!.rotation.set(-low * 0.3 - salute * 0.5, 0, -0.1 - s * 0.02)
    b.armR!.rotation.set(-0.25 - low * 0.15 - salute * 1.35, -salute * 0.62, 0.1 + s * 0.02)
    // Опущен — остриём в пол; салют — клинок вверх перед лицом.
    b.sword!.rotation.set(mix3(Math.PI + 0.35, 1.7, salute) , 0, 0)
    b.legL!.rotation.x = 0.03
    b.legR!.rotation.x = -0.05
    b.cape!.rotation.set(0.08 + wind * (0.55 + Math.sin(t * w * 3 + this.seed) * 0.16) + s * 0.05, Math.PI * 0, Math.sin(t * w * 2 + this.seed) * 0.05 * (0.3 + wind))
    this.kit.mat.emissiveIntensity = wake * 3.4
  }
}
const mix3 = (a: number, b: number, k: number) => a + (b - a) * k

/** Полотно занавеса: бархат, частый узор корон, золотая кайма понизу. */
export const drapeSkin = (seed: number, flip: boolean, pal: readonly string[] = PAL.velvet): Skin => (x, y, w, h) => {
  const e = flip ? x : w - 1 - x, foot = h - 1 - y
  if (foot < 3) return foot === 1 ? pick(GOLD, 0.2) : (x + foot) % 3 === 0 ? pick(GOLD, 0.95) : pick(GOLD, 0.55)
  if (e < 3) return pick(GOLD, e === 1 ? 0.85 : 0.4)
  if (foot > 5 && foot < 8) return (x >> 1) % 2 ? pick(GOLD, 0.6) : pick(pal, 0.2)
  const u = (x + ((Math.floor(y / 14) % 2) * 6)) % 12, v = y % 14
  const crown = ['#..#..#', '#.###.#', '#######', '.#####.'][v - 5]?.[u - 2] === '#'
  if (crown) return pick(GOLD, 0.34 + (v === 5 ? 0.3 : 0))
  return pick(pal, 0.5 + (hash(x, y >> 2, seed) - 0.5) * 0.12 + Math.sin(x * 0.7) * 0.16)
}

const CROWN = ['..#.......#.......#..', '.###.....###.....###.', '..#.......#.......#..', '..##.....###.....##..', '..###...#####...###..', '..####.#######.####..', '..#################..', '..#################..', '..##.###.###.###.##..', '..#################..', '.....................', '..#################..']
/** Полотно великого плаща: корона во весь кадр, мелкие короны вокруг, кайма. Золото помечено прозрачностью. */
const shroudSkin: Skin = (x, y, w, h) => {
  const au = (k: number): RGBA => { const c = pick(GOLD, k); return [c[0], c[1], c[2], 128] }
  const e = Math.min(x, y, w - 1 - x, h - 1 - y)
  if (e < 10) return e < 2 || (e > 3 && e < 7 && (x + y) % 6 < 3) || e > 8 ? au(0.6 + (e % 3) * 0.12) : pick(PAL.velvet, 0.25)
  const cx = Math.floor((x - w / 2) / 4) + 10, cy = Math.floor((y - h / 2) / 4) + 6, on = (a: number, b: number) => CROWN[b]?.[a] === '#'
  if (on(cx, cy)) return cy === 8 && (cx + 2) % 4 !== 0 ? au(0.95) : au(!on(cx, cy - 1) ? 0.95 : !on(cx, cy + 1) ? 0.3 : 0.55 + (hash(x >> 1, y >> 1, 2) - 0.5) * 0.2)
  const far = Math.hypot((x - w / 2) / 1.25, y - h / 2)
  if (Math.abs(far - 46) < 1.4 || Math.abs(far - 50) < 0.8) return au(0.6)
  if (far > 54) {
    const u = (x + (Math.floor(y / 16) % 2) * 11) % 22, v = y % 16
    if (['#...#...#', '##.###.##', '#########', '.#######.', '.#######.'][v - 5]?.[u - 6] === '#') return au(0.5 + (v === 5 ? 0.4 : 0))
  }
  return pick(PAL.velvet, 0.55 + Math.sin(x * 0.9) * 0.14 + (hash(x, y >> 2, 7) - 0.5) * 0.14)
}

/**
 * Великий плащ: вырывается из сундука, раскрывается на весь кадр, и одним рывком его сдёргивает. Живёт перед самой камерой,
 * поэтому под ним можно сменить место.
 */
export class Shroud {
  readonly mesh: Mesh
  readonly u = { uGrow: { value: 0 }, uAway: { value: 0 }, uT: { value: 0 }, uFrom: { value: new Vector3() }, uEye: { value: new Vector3() }, uRight: { value: new Vector3(1, 0, 0) }, uUp: { value: new Vector3(0, 1, 0) }, uAhead: { value: new Vector3(0, 0, -1) }, uK: { value: 1 }, tMap: { value: null as Texture | null } }
  constructor() {
    const W = 300, H = 212, c = new Canvas16(W, H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) c.set(x, y, shroudSkin(x, y, W, H, 4))
    this.u.tMap.value = c.texture(false)
    this.mesh = new Mesh(new PlaneGeometry(1, 1, 150, 100), new ShaderMaterial({
      side: DoubleSide, uniforms: this.u,
      vertexShader: `varying vec2 vU; varying vec3 vN, vP; uniform float uGrow, uAway, uT; uniform vec3 uFrom, uEye, uRight, uUp, uAhead; ${NOISE}
vec3 put(vec2 q) {
  float r = length(q * vec2(1., .8)); float g = clamp(uGrow * 1.7 - r * .7, 0., 1.); g = 1. - pow(1. - g, 2.4);
  // Край отстаёт: полотно раскрывается зонтом, середина летит первой.
  vec3 far = uEye + uAhead * 2.5 + uRight * q.x * 7.6 + uUp * q.y * 5.4; vec3 p = mix(uFrom + (uRight * q.x + uUp * q.y) * .8, far, g);
  float a = clamp(uAway * 1.75 - (.5 - q.x * .45 + q.y * .5) * .75, 0., 1.); a *= a; p += (uRight * -6.5 + uUp * 6.2 - uAhead * .4) * a;
  float w = sin(q.x * 11. + q.y * 5. - uT * 9.) * .5 + sin(q.x * 23. - q.y * 9. + uT * 13.) * .2 + (vnoise(vec3(q * 5., uT * 2.2)) - .5) * 1.5; p -= uAhead * w * (.26 + .3 * a) * mix(.35, 1., g); p += uUp * sin(q.x * 7. - uT * 6.) * .12;
  return p;
}
void main() { vU = uv; vec2 q = position.xy; vec3 p = put(q), a = put(q + vec2(.006, 0.)), b = put(q + vec2(0., .006)); vN = normalize(cross(a - p, b - p)); vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `varying vec2 vU; varying vec3 vN, vP; uniform float uK, uT; uniform vec3 uEye, uUp, uRight; uniform sampler2D tMap;
void main() {
  vec4 t = texture2D(tMap, vU); float gold = t.a < .75 ? 1. : 0.; vec3 n = normalize(vN); vec3 v = normalize(uEye - vP); if (dot(n, v) < 0.) n = -n;
  vec3 c = pow(t.rgb, vec3(2.2)) * 1.5;
  float d = max(0., dot(n, normalize(uUp * .8 - uRight * .5 + v * .7))); float f = pow(1. - abs(dot(n, v)), 2.2);
  vec3 col = c * (.25 + d * 1.5) + vec3(.85, .1, .12) * f * .55; vec3 au = c * 1.4 * (.12 + pow(d, 3.) * 2.2 + pow(max(0., dot(reflect(-v, n), normalize(uUp + v))), 14.) * 3.); col = mix(col, au, gold);
  gl_FragColor = vec4(col * uK, 1.);
}`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 8
    this.mesh.visible = false
  }
}
