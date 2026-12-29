import { BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, Quaternion, RGBADepthPacking, Vector3, type Texture } from 'three'
import { withRim } from './stage'
import { bark, basalt, brick, Canvas16, endStone, fossil, hash, hotCracks, hotGlow, masonry, needles, obsidian, PAL, pane, planks, pick, rgb, rock, snow, soul, soulEyes, type RGBA, type Skin } from './paint'

/**
 * Земля сцены: настоящие блоки по сетке, с мягким затенением в углах, как в игре. Все грани каждого блока — целые,
 * поэтому взрыв рвёт остров на блоки, а не на картинки. Движение от волны и взрыва считает вершинный шейдер.
 */
export type Kind = 'end' | 'endDark' | 'obsidian' | 'cry' | 'brick' | 'trim' | 'rune' | 'soul' | 'soil' | 'basalt' | 'fossil' | 'ember' | 'wake' | 'snow' | 'dirt' | 'log' | 'pine' | 'ruin' | 'rack' | 'black' | 'nylium' | 'wart' | 'nbrick' | 'magma' | 'lamp' | 'plank' | 'window' | 'roof' | 'cloud' | 'grass' | 'leaf' | 'oak' | 'cap' | 'stalk' | 'bulbcap' | 'sand' | 'sandbrick' | 'carved' | 'marble' | 'carpet' | 'keep' | 'gild' | 'geode' | 'geodeep'
/** Блок не по сетке: свой наклон и размер — из таких складывается ребро великана. */
export interface Slab {
  at: Vector3
  turn: Quaternion
  size: [number, number, number]
  kind: Kind
  dark?: number
}
interface Tile {
  skin: Skin
  glow?: Skin
  rough: number
  metal: number
}
const S = 16
const VAR = 4
/** Знаки стола зачарований: тонкая черта в точку, 8×8, посреди гладкой плиты. */
const RUNES = [
  '.######.|.#....#.|.#.##.#.|.#.#..#.|.#.#.##.|.#.#....|.#.#####|........',
  '#......#|.#....#.|..####..|..#..#..|..#..#..|..####..|.#....#.|#......#',
  '...##...|..#..#..|.#....#.|#..##..#|#..##..#|.#....#.|..#..#..|...##...',
  '######..|#....#..|#.##.#..|#.#..###|#.#....#|#.####.#|#......#|########',
].map((r) => r.split('|'))
const rune = (seed: number): Skin => (x, y, w, h, f) => {
  const on = RUNES[seed % 4]![y - 4]?.[x - 4] === '#'
  const e = Math.min(x, y, 15 - x, 15 - y)
  return on ? rgb('#f6b8ff') : e === 1 ? pick(PAL.brick, 0.02) : e > 1 ? pick(PAL.brick, 0.2 + (hash(x >> 2, y >> 2, seed) - 0.5) * 0.12) : brick(seed)(x, y, w, h, f)
}
const runeGlow = (seed: number): Skin => (x, y, w, h, f) => {
  const c = rune(seed)(x, y, w, h, f)
  return c[0] === 246 ? (rgb('#e05cff') as RGBA) : [0, 0, 0, 255]
}
const crying = (seed: number): Skin => (x, y, w, h, f) => {
  const drip = hash(x, 0, seed) > 0.62 && y < 3 + hash(x, 2, seed) * 12 && y > hash(x, 5, seed) * 4
  return drip ? pick(['#5a22b8', '#8f3dff', '#c07bff', '#ecc9ff'], hash(x, y, seed)) : obsidian(seed)(x, y, w, h, f)
}
const cryingGlow = (seed: number): Skin => (x, y, w, h, f) => {
  const c = crying(seed)(x, y, w, h, f)
  return c[2] > 180 ? [c[0] * 0.7, c[1] * 0.5, c[2] * 0.95, 255] : [0, 0, 0, 255]
}
const trim: Skin = (x, y, w, h) => {
  const e = Math.min(x, y, w - 1 - x, h - 1 - y)
  const gold = ['#6b3d0d', '#a8691a', '#d99a2c', '#f6c853', '#ffe9a0', '#fff8dc']
  if (e === 0) return pick(gold, y === 0 ? 0.95 : y === h - 1 ? 0.12 : x === 0 ? 0.72 : 0.3)
  if (e === 1) return pick(gold, 0.45)
  if (e === 2) return pick(PAL.obsidian, 0.02)
  return obsidian(3)(x, y, w, h, 0)
}
const TILES: Record<Kind, (v: number) => Tile> = {
  end: (v) => ({ skin: endStone(v), rough: 0.92, metal: 0 }),
  endDark: (v) => ({ skin: (x, y, w, h, f) => { const c = endStone(v + 9)(x, y, w, h, f); return [c[0] * 0.62, c[1] * 0.58, c[2] * 0.74, 255] }, rough: 0.95, metal: 0 }),
  obsidian: (v) => ({ skin: obsidian(v), rough: 0.2, metal: 0.25 }),
  cry: (v) => ({ skin: crying(v), glow: cryingGlow(v), rough: 0.22, metal: 0.2 }),
  brick: (v) => ({ skin: brick(v), rough: 0.55, metal: 0.05 }),
  trim: () => ({ skin: trim, rough: 0.26, metal: 0.92 }),
  rune: (v) => ({ skin: rune(v), glow: runeGlow(v), rough: 0.5, metal: 0.05 }),
  soul: (v) => ({ skin: soul(v), rough: 0.96, metal: 0 }),
  soil: (v) => ({ skin: (x, y, w, h, f) => { const c = soul(v + 20)(x, y, w, h, f); const g = hash(x >> 1, y >> 1, v) > 0.5 ? 0.72 : 0.6; return [c[0] * g, c[1] * g * 1.02, c[2] * g * 1.12, 255] }, rough: 0.96, metal: 0 }),
  basalt: (v) => ({ skin: basalt(v), rough: 0.62, metal: 0.05 }),
  // Песок душ в тотеме: глазницы и рты загораются, когда садится череп.
  wake: (v) => ({ skin: soul(v), glow: soulEyes(v), rough: 0.96, metal: 0 }),
  fossil: (v) => ({ skin: fossil(v), rough: 0.7, metal: 0 }),
  snow: (v) => ({ skin: snow(v), rough: 0.55, metal: 0 }),
  // Пар: почти без рисунка, светится сам — свет внутри облака рассеян.
  cloud: (v) => ({ skin: (x, y) => pick(PAL.cloud, 0.82 + (hash(x >> 3, y >> 3, v) - 0.5) * 0.1), glow: (x, y) => { const k = 96 + hash(x >> 3, y >> 3, v) * 10; return [k, k * 0.8, k * 0.94, 255] }, rough: 1, metal: 0 }),
  grass: (v) => ({ skin: rock(PAL.grass, v, 0.93), rough: 0.95, metal: 0 }),
  leaf: (v) => ({ skin: needles(v + 40, PAL.leaf), rough: 0.85, metal: 0 }),
  oak: (v) => ({ skin: bark(v + 3, PAL.oak), rough: 0.9, metal: 0 }),
  // Шляпа гриба: белые пятна на красном, у ночного гриба пятна светятся.
  cap: (v) => ({ skin: (x, y, w, h, f) => (hash(x >> 2, y >> 2, v + 7) > 0.84 ? pick(['#d8cfc0', '#f4eee2', '#ffffff'], 0.6 + hash(x, y, v) * 0.4) : rock(PAL.cap, v)(x, y, w, h, f)), rough: 0.6, metal: 0 }),
  stalk: (v) => ({ skin: (x, y) => pick(['#8a7f6a', '#b0a48c', '#d2c7ae', '#ece3cd'], 0.55 + (hash(x, y >> 3, v) - 0.5) * 0.5 - (x === 0 || x === 15 ? 0.2 : 0)), rough: 0.8, metal: 0 }),
  bulbcap: (v) => ({ skin: (x, y) => (hash(x >> 2, y >> 2, v + 7) > 0.87 ? rgb('#c8fff0') : pick(['#0d3a4a', '#13566a', '#1b7488', '#2796a4'], 0.5 + (hash(x >> 1, y >> 1, v) - 0.5) * 0.6)), glow: (x, y) => (hash(x >> 2, y >> 2, v + 7) > 0.87 ? [60, 170, 150, 255] : [8, 34, 42, 255]), rough: 0.6, metal: 0 }),
  sand: (v) => ({ skin: rock(PAL.sand, v, 0.95), rough: 0.95, metal: 0 }),
  sandbrick: (v) => ({ skin: masonry(PAL.sand, v), rough: 0.85, metal: 0 }),
  // Резной камень арены: скрещённые клинки в рамке.
  carved: (v) => ({ skin: (x, y, w, h) => { const e = Math.min(x, y, w - 1 - x, h - 1 - y), d = Math.abs(x - y), u = Math.abs(x + y - 15); return pick(PAL.sand, e === 0 ? 0.9 - (y > 8 ? 0.5 : 0) : e === 1 ? 0.12 : d < 1 || u < 1 ? 0.95 : d < 2 || u < 2 ? 0.2 : 0.5 + (hash(x >> 1, y >> 1, v) - 0.5) * 0.2) }, rough: 0.8, metal: 0 }),
  // Тронный зал: полированный чёрный мрамор с золотой жилой, ковёр, кладка и плита с золотым поясом.
  marble: (v) => ({ skin: (x, y, w, h) => { const e = Math.min(x, y, w - 1 - x, h - 1 - y), vein = Math.abs(x - y * 0.7 + Math.sin(y * 0.8 + v * 3) * 2.4 - 3 - v * 2) < 0.7; return e === 0 ? pick(PAL.black, 0.18) : vein ? pick(['#5a4520', '#8a6a2c', '#c99a3c'], hash(x, y, v)) : pick(PAL.black, 0.26 + (hash(x >> 2, y >> 2, v) - 0.5) * 0.3) }, rough: 0.5, metal: 0 }),
  carpet: (v) => ({ skin: (x, y) => pick(PAL.velvet, 0.52 + (hash(x >> 1, y >> 1, v) - 0.5) * 0.2 + ((x + y) % 8 === 0 || (x - y + 16) % 8 === 0 ? 0.16 : 0)), rough: 0.95, metal: 0 }),
  keep: (v) => ({ skin: masonry(PAL.black, v), rough: 0.62, metal: 0.05 }),
  gild: (v) => ({ skin: (x, y) => (y > 4 && y < 11 ? pick(['#6b3d0d', '#a8691a', '#d99a2c', '#f6c853', '#ffe9a0'], y === 5 ? 0.95 : y === 10 ? 0.1 : (x + (y > 7 ? 2 : 0)) % 4 < 2 ? 0.7 : 0.34) : masonry(PAL.black, v)(x, y, 16, 16, 0)), rough: 0.34, metal: 0.6 }),
  // Жеода изнутри: гранёный аметист, глубже — тёмная порода.
  geode: (v) => ({ skin: (x, y, w, h) => { const f = (x + y * 2 + v * 5) % 9 < 1, e = Math.min(x, y, w - 1 - x, h - 1 - y); return pick(PAL.amethyst, 0.3 + (f ? 0.14 : 0) + (hash(x >> 2, y >> 2, v) - 0.5) * 0.2 - (e === 0 ? 0.1 : 0)) }, rough: 0.6, metal: 0 }),
  geodeep: (v) => ({ skin: rock(PAL.amethyst.slice(0, 4), v, 0.9), rough: 0.8, metal: 0 }),
  plank: (v) => ({ skin: planks(v), rough: 0.8, metal: 0 }),
  roof: (v) => ({ skin: planks(v + 5, ['#14101a', '#231a26', '#342634', '#463344', '#5c4456']), rough: 0.75, metal: 0 }),
  window: () => ({ skin: pane(false), glow: pane(true), rough: 0.3, metal: 0 }),
  dirt: (v) => ({ skin: rock(PAL.dirt, v), rough: 0.95, metal: 0 }),
  log: (v) => ({ skin: bark(v), rough: 0.9, metal: 0 }),
  pine: (v) => ({ skin: needles(v), rough: 0.85, metal: 0 }),
  ruin: (v) => ({ skin: masonry(PAL.stone, v, v % 2 ? 0.16 : 0), rough: 0.8, metal: 0 }),
  rack: (v) => ({ skin: rock(PAL.rack, v, 0.84), rough: 0.88, metal: 0 }),
  black: (v) => ({ skin: rock(PAL.black, v, 0.92), rough: 0.5, metal: 0.1 }),
  nylium: (v) => ({ skin: rock(PAL.nylium, v, 0.88), rough: 0.8, metal: 0 }),
  wart: (v) => ({ skin: rock(PAL.wart, v, 0.8), rough: 0.8, metal: 0 }),
  nbrick: (v) => ({ skin: masonry(PAL.nbrick, v), rough: 0.6, metal: 0.05 }),
  magma: (v) => ({ skin: hotCracks(v, PAL.rack, 0.5), glow: hotGlow(v, 0.5), rough: 0.8, metal: 0 }),
  lamp: (v) => ({ skin: hotCracks(v, ['#8a4a16', '#b8701f', '#d9982f'], 0.75), glow: hotGlow(v, 0.75), rough: 0.7, metal: 0 }),
  // Земля, где горит огонь душ: угли в трещинах.
  ember: (v) => ({ skin: soul(v + 7), glow: (x, y) => (hash(x, y >> 1, v) > 0.8 && hash(x >> 1, y >> 1, v + 4) > 0.45 ? [40, 190, 220, 255] : [0, 0, 0, 255]), rough: 0.9, metal: 0 }),
}
const KINDS = Object.keys(TILES) as Kind[]

let sheet: { map: Texture; glow: Texture; orm: Texture } | null = null
/** Общая картинка всех пород: столбец — порода, строка — один из четырёх рисунков. */
function atlas() {
  if (sheet) return sheet
  const W = KINDS.length * S, H = VAR * S
  const map = new Canvas16(W, H), glow = new Canvas16(W, H), orm = new Canvas16(W, H)
  KINDS.forEach((k, i) => {
    for (let v = 0; v < VAR; v++) {
      const t = TILES[k](v * 3 + i)
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const c = t.skin(x, y, S, S, 0)
          map.set(i * S + x, v * S + y, c)
          glow.set(i * S + x, v * S + y, t.glow ? t.glow(x, y, S, S, 0) : [0, 0, 0, 255])
          // Светлая точка глаже тёмной: скол блестит, впадина матовая.
          const l = (c[0] + c[1] + c[2]) / 765
          orm.set(i * S + x, v * S + y, [255, Math.round(255 * Math.min(1, t.rough + (0.5 - l) * 0.16)), Math.round(255 * t.metal), 255])
        }
    }
  })
  return (sheet = { map: map.texture(), glow: glow.texture(), orm: orm.texture(false) })
}

/** Шейдер движения: волна поднимает блоки кольцом, взрыв уносит их и кружит. Общий для цвета и тени. */
const MOVE = /* glsl */ `
attribute vec3 aHome; attribute vec4 aRnd;
uniform float uPull, uHeld, uLens; uniform vec3 uPullTo;
uniform float uSpread, uWaveR, uWaveK, uBlast, uBlastT, uFree, uTorn, uGone; uniform vec3 uHit;
mat3 spin(vec3 a, float r) { a = normalize(a); float c = cos(r), s = sin(r), k = 1. - c; return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s, a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s, a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k); }
void carry(inout vec3 p, inout vec3 n) {
  vec3 d = aHome - uHit; float r = length(d.xz);
  float w = exp(-pow((r - uWaveR) * .85, 2.)) * uWaveK; p.y += w * (.7 + aRnd.x * .6);
  if (uPull > 0.) {
    // Втягивает: блок отрывается, взлетает, закручивается и уходит в портал. Ближние и лёгкие — раньше.
    float far = length(aHome - uPullTo); float q = (uPull - aRnd.w * 5. - far * .13) / (.9 + far * .045);
    if (q > 0. && aRnd.x > uHeld) {
      q = min(q, 1.); float e = q * q * (3. - 2. * q) * q; vec3 way = mix(aHome, uPullTo, e); way.y += sin(min(1., q * 1.25) * 3.14159) * (1.2 + aRnd.y * 2.6) * (1. - e);
      float a = e * (2.4 + aRnd.z * 3.) * (aRnd.y > .5 ? 1. : -1.) * (1. - e * .5); vec2 o = way.xy - uPullTo.xy; way.xy = uPullTo.xy + vec2(o.x * cos(a) - o.y * sin(a), o.x * sin(a) + o.y * cos(a)) * (1. - e * .25);
      mat3 m = spin(aRnd.yzx - .5, q * (3. + aRnd.x * 9.)); float wide_ = (1. - e * .72) * step(q, .999); if (uLens > 0.) wide_ *= smoothstep(uLens * .45, uLens, length(way - cameraPosition)); p = m * (p - aHome) * wide_ + way; n = m * n;
    }
  }
  if (uBlastT > 0.) {
    // Чем ближе к удару, тем раньше и дальше летит; даль рвётся крупными глыбами.
    float late = max(0., uBlastT - r * uSpread); float go = step(aRnd.w, uTorn + (1. - smoothstep(3., 15., r)) * .4) * step(.0001, late);
    float e = (1. - exp(-late * 2.1)) / 2.1; vec3 out_ = normalize(d * vec3(1., .35, 1.) + vec3(0., 1.5 + aRnd.y * 2., 0.) + (aRnd.xyz - .5) * 1.4);
    vec3 v = out_ * (6. + 22. * aRnd.z * aRnd.z) * uBlast * (1.35 - smoothstep(0., 18., r) * .75);
    vec3 mv = v * e + vec3(0., -1.1 * late * late * uFree, 0.); mat3 m = spin(aRnd.yzx - .5, late * (1. + aRnd.x * 5.) * min(1., 1.4 / (1. + late * .5)));
    // Кадр пустеет: ближние глыбы истаивают, вдали остаются висеть немногие.
    float keep = step(.94, aRnd.x) * step(10., r) * step(9., abs(aHome.x)) * step(aHome.y, 3.); float s_ = mix(1. - smoothstep(aRnd.y * .5, aRnd.y * .5 + .5, uGone), 1., keep);
    p = m * (p - aHome) * s_ + aHome + mv * go; if (go > .5) n = m * n;
  }
}`

/** Земля, постройки, рёбра — всё, что стоит и рвётся на блоки. */
export class Isle {
  readonly mesh: Mesh
  readonly u = { uWaveR: { value: 0 }, uWaveK: { value: 0 }, uBlast: { value: 1 }, uBlastT: { value: 0 }, uFree: { value: 0 }, uTorn: { value: 0.5 }, uGone: { value: 0 }, uSpread: { value: 0.028 }, uPull: { value: 0 }, uHeld: { value: 0.35 }, uLens: { value: 0 }, uPullTo: { value: new Vector3(0, 4, -4) }, uHit: { value: new Vector3() } }
  readonly mat: MeshStandardMaterial
  private readonly depth: MeshDepthMaterial

  constructor(blocks: Map<string, Kind>, slabs: Slab[] = []) {
    const has = (x: number, y: number, z: number) => blocks.has(x + ',' + y + ',' + z)
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], colr: number[] = [], home: number[] = [], rnd: number[] = [], idx: number[] = []
    const DIR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const
    for (const [key, kind] of blocks) {
      const [x, y, z] = key.split(',').map(Number) as [number, number, number]
      if (DIR.every(([a, b, c]) => has(x + a, y + b, z + c))) continue
      const r = [hash(x, z, y), hash(z, y, x + 3), hash(y, x, z + 7), hash(x + 5, y, z)]
      const col = KINDS.indexOf(kind)
      for (const n of DIR) {
        const [a, b, c] = n
        const open = !has(x + a, y + b, z + c)
        const base = pos.length / 3
        // Две оси грани.
        const u: [number, number, number] = a ? [0, 0, a > 0 ? -1 : 1] : c ? [c, 0, 0] : [1, 0, 0]
        const v: [number, number, number] = b ? [0, 0, b > 0 ? -1 : 1] : [0, 1, 0]
        const row = Math.floor(hash(x + a * 3, y + b * 5, z + c * 7) * VAR)
        const ao: number[] = []
        for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          pos.push(x + (a + u[0] * s + v[0] * t) / 2, y + (b + u[1] * s + v[1] * t) / 2, z + (c + u[2] * s + v[2] * t) / 2)
          nor.push(a, b, c)
          uv.push((col * S + (s > 0 ? S - 0.02 : 0.02)) / (KINDS.length * S), 1 - (row * S + (t > 0 ? 0.02 : S - 0.02)) / (VAR * S))
          const s1 = has(x + a + u[0] * s, y + b + u[1] * s, z + c + u[2] * s) ? 1 : 0
          const s2 = has(x + a + v[0] * t, y + b + v[1] * t, z + c + v[2] * t) ? 1 : 0
          const s3 = has(x + a + u[0] * s + v[0] * t, y + b + u[1] * s + v[1] * t, z + c + u[2] * s + v[2] * t) ? 1 : 0
          const k = !open ? 0.75 : [0.36, 0.56, 0.78, 1][s1 && s2 ? 0 : 3 - (s1 + s2 + s3)]!
          ao.push(k)
          colr.push(k, k, k + (1 - k) * 0.08)
          home.push(x, y, z)
          rnd.push(...r)
        }
        // Диагональ — по более светлым углам, иначе затенение ломается.
        if (ao[0]! + ao[2]! > ao[1]! + ao[3]!) idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
        else idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base)
      }
    }
    const w = new Vector3()
    slabs.forEach((b, i) => {
      const col = KINDS.indexOf(b.kind), r = [hash(i, 1, 5), hash(i, 2, 5), hash(i, 3, 5), hash(i >> 1, 4, 5)]
      for (const [a, e, c] of DIR) {
        const base = pos.length / 3, row = Math.floor(hash(i, a + e * 3 + c * 5, 7) * VAR)
        const u = a ? [0, 0, a > 0 ? -1 : 1] : c ? [c, 0, 0] : [1, 0, 0], v = e ? [0, 0, e > 0 ? -1 : 1] : [0, 1, 0]
        for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          w.set(((a + u[0]! * s + v[0]! * t) / 2) * b.size[0], ((e + u[1]! * s + v[1]! * t) / 2) * b.size[1], ((c + u[2]! * s + v[2]! * t) / 2) * b.size[2]).applyQuaternion(b.turn).add(b.at)
          pos.push(w.x, w.y, w.z)
          w.set(a, e, c).applyQuaternion(b.turn)
          nor.push(w.x, w.y, w.z)
          uv.push((col * S + (s > 0 ? S - 0.02 : 0.02)) / (KINDS.length * S), 1 - (row * S + (t > 0 ? 0.02 : S - 0.02)) / (VAR * S))
          const k = (e ? 0.62 : 1) * (1 - (b.dark ?? 0)) * (t < 0 ? 0.8 : 1)
          colr.push(k, k, k)
          home.push(b.at.x, b.at.y, b.at.z)
          rnd.push(...r)
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
      }
    })
    const g = new BufferGeometry()
    const put = (n: string, a: number[], k: number) => g.setAttribute(n, new BufferAttribute(new Float32Array(a), k))
    put('position', pos, 3), put('normal', nor, 3), put('uv', uv, 2), put('color', colr, 3), put('aHome', home, 3), put('aRnd', rnd, 4)
    g.setIndex(idx)
    const t = atlas()
    this.mat = new MeshStandardMaterial({ map: t.map, emissiveMap: t.glow, emissive: 0xffffff, emissiveIntensity: 2.4, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1, vertexColors: true, envMapIntensity: 0.9 })
    this.depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
    for (const m of [this.mat, this.depth])
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.u)
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + MOVE)
        if (m === this.mat) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 moved = position; carry(moved, objectNormal);').replace('#include <begin_vertex>', 'vec3 transformed = moved;')
        else s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 nn = vec3(0., 1., 0.); carry(transformed, nn);')
      }
    withRim(this.mat, 0.5)
    this.mesh = new Mesh(g, this.mat)
    this.mesh.customDepthMaterial = this.depth
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mat.dispose()
    this.depth.dispose()
  }
}

const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z
/** Остров: рваный край, бугры, снизу — сосульки корней. */
export function endIsle(R: number, seed: number, out = new Map<string, Kind>(), ox = 0, oy = 0, oz = 0, deep = 0.75) {
  for (let x = -R - 2; x <= R + 2; x++)
    for (let z = -R - 2; z <= R + 2; z++) {
      const a = Math.atan2(z, x)
      const rim = R * (0.82 + 0.16 * Math.sin(a * 3 + seed) + 0.08 * Math.sin(a * 7 + seed * 2)) + hash(x, z, seed) * 1.2
      const r = Math.hypot(x, z)
      if (r > rim) continue
      const k = 1 - r / rim
      const top = r < R * 0.45 ? 0 : Math.round((hash(x >> 1, z >> 1, seed) - 0.55) * 1.6 * (r / R))
      const root = hash(x >> 1, z >> 1, seed + 4) > 0.72 ? 1.5 : 1
      const h = Math.max(1, Math.round((Math.pow(k, 0.62) * R * deep + hash(x, z, seed + 1) * 2.2) * root))
      for (let y = top; y > top - h; y--) {
        if (top - y > 2 && y > top - h + 3 && k > 0.18) continue // Нутро не видно и не нужно.
        out.set(key(ox + x, oy + y - 1, oz + z), y < top - 2 - hash(x, y, z) * 3 ? 'endDark' : 'end')
      }
    }
  return out
}
/** Обсидиановая башня с рваной вершиной и поясом слёз. */
export function tower(out: Map<string, Kind>, cx: number, cz: number, h: number, r: number, seed: number) {
  for (let x = -Math.ceil(r); x <= r; x++)
    for (let z = -Math.ceil(r); z <= r; z++) {
      if (Math.hypot(x, z) > r + 0.25) continue
      const edge = Math.hypot(x, z) > r - 0.9
      const top = h - (edge && hash(x, z, seed) > 0.55 ? 1 + Math.floor(hash(z, x, seed) * 2) : 0)
      for (let y = -4; y < top; y++) out.set(key(cx + x, y, cz + z), hash(x + y, z, seed + 2) > 0.9 || (edge && y > h - 5 && hash(x, y, seed) > 0.62) ? 'cry' : 'obsidian')
    }
  return out
}
/** Алтарь: ступени, кольцо рун и золотой постамент. */
export function altar(out: Map<string, Kind>) {
  for (let x = -5; x <= 5; x++)
    for (let z = -5; z <= 5; z++) {
      const r = Math.hypot(x, z)
      if (r <= 5.2) out.set(key(x, 0, z), r > 4.3 ? 'brick' : r > 3.4 ? 'rune' : 'brick')
      if (r <= 3.3 && r > 2.3) out.set(key(x, 1, z), (Math.abs(x) === 3 && z === 0) || (Math.abs(z) === 3 && x === 0) ? 'rune' : 'brick')
    }
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) out.set(key(x, 1, z), x && z ? 'trim' : 'rune')
  for (const [x, z] of [[4, -3], [-4, -3]] as const) for (let y = 1; y < 4; y++) out.set(key(x, y, z), y === 3 ? 'trim' : 'obsidian')
  return out
}

/** Обломок — клин из точек, 16 на блок: скол с прожилкой, а не кубик. */
function chip(pal: readonly string[], seed: number): BufferGeometry {
  const n = 5
  const on = (x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < n && y < n && z < n && x * 0.9 + y * (0.5 + hash(seed, 1)) + z * 0.7 < 6.4 + hash(x * 3 + y, z, seed) * 1.9 && x + z * 0.6 + (n - y) * 0.4 > 1.6 + hash(z, y, seed + 2)
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = []
  const c = new Color()
  for (let x = 0; x < n; x++)
    for (let y = 0; y < n; y++)
      for (let z = 0; z < n; z++) {
        if (!on(x, y, z)) continue
        const vein = Math.abs(((x + y * 2 + z + seed) % 6) - 2.5) < 0.6
        for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
          if (on(x + a, y + b, z + d)) continue
          const base = pos.length / 3
          const p = pick(pal, vein ? 0.1 : 0.42 + (b > 0 ? 0.36 : b < 0 ? -0.3 : 0) + (hash(x + y * 5, z, seed) - 0.5) * 0.26)
          c.setRGB(p[0] / 255, p[1] / 255, p[2] / 255, 'srgb')
          const u = a ? [0, 0, 1] : [1, 0, 0], v = b ? [0, 0, 1] : [0, 1, 0]
          for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
            pos.push(x - n / 2 + 0.5 + (a + u[0]! * s + v[0]! * t) / 2, y - n / 2 + 0.5 + (b + u[1]! * s + v[1]! * t) / 2, z - n / 2 + 0.5 + (d + u[2]! * s + v[2]! * t) / 2)
            nor.push(a, b, d)
            col.push(c.r, c.g, c.b)
          }
          const flip = a + b * -1 + d * -1 > 0 !== !!a
          if (flip) idx.push(base, base + 2, base + 1, base, base + 3, base + 2)
          else idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
        }
      }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setIndex(idx)
  return g
}

/** Рой обломков: четыре разных скола, полёт считает видеокарта. */
export class Rubble {
  readonly root = new Group()
  private readonly u = { uT: { value: -1 }, uAt: { value: new Vector3() }, uG: { value: 9 }, uDrag: { value: 1.6 }, uSp: { value: 14 }, uDir: { value: new Vector3(0, 0.6, 0) }, uGone: { value: 0 } }
  private t0 = Infinity
  constructor(pal: readonly string[], n: number, opts: { size: number; speed: number; gravity: number; drag: number; rough: number; metal: number; dir?: Vector3; box?: number; glow?: number }, seed = 1) {
    this.u.uG.value = opts.gravity
    this.u.uDrag.value = opts.drag
    this.u.uSp.value = opts.speed
    if (opts.dir) this.u.uDir.value.copy(opts.dir)
    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: opts.rough, metalness: opts.metal, side: 2 })
    if (opts.glow) (mat.emissive = new Color(pal[pal.length - 2])), (mat.emissiveIntensity = opts.glow)
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 iA; attribute vec4 iB; uniform float uT, uG, uDrag, uSp, uGone; uniform vec3 uAt, uDir;
mat3 sp(vec3 a, float r) { a = normalize(a); float c = cos(r), s = sin(r), k = 1. - c; return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s, a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s, a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k); }`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nmat3 im_ = sp(iB.xyz - .5, iB.w * 6.28 + uT * (iA.w - .5) * 16. * exp(-uT * .5)); objectNormal = im_ * objectNormal;')
        .replace('#include <begin_vertex>', `float z_ = iA.x * 2. - 1., a_ = iA.y * 6.28318; vec3 d_ = vec3(sqrt(1. - z_ * z_) * cos(a_), z_, sqrt(1. - z_ * z_) * sin(a_));
vec3 v_ = (d_ + uDir) * uSp * (.25 + iA.z * iA.z); float e_ = (1. - exp(-uDrag * uT)) / uDrag; float live = step(0., uT);
vec3 transformed = im_ * position * ${(opts.size / 80).toFixed(4)} * (.35 + iB.w * iB.w * 1.6) * live * (1. - smoothstep(iB.x * .5, iB.x * .5 + .5, uGone)) + uAt + (iB.xyz - .5) * ${(opts.box ?? 1).toFixed(2)} + v_ * e_ - vec3(0., uG * (uT - e_) / uDrag, 0.);`)
    }
    for (let k = 0; k < 4; k++) {
      const g = chip(pal, seed * 7 + k * 13)
      const m = Math.ceil(n / 4), a = new Float32Array(m * 4), b = new Float32Array(m * 4)
      for (let i = 0; i < m * 4; i++) (a[i] = hash(i, k, seed)), (b[i] = hash(i, k + 9, seed + 1))
      g.setAttribute('iA', new InstancedBufferAttribute(a, 4))
      g.setAttribute('iB', new InstancedBufferAttribute(b, 4))
      const mesh = new InstancedMesh(g, mat, m)
      const id = new Matrix4()
      for (let i = 0; i < m; i++) mesh.setMatrixAt(i, id)
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      this.root.add(mesh)
    }
    this.root.visible = false
  }
  fire(t: number, at: Vector3) {
    this.t0 = t
    this.u.uAt.value.copy(at)
  }
  set gone(k: number) {
    this.u.uGone.value = k
  }
  update(t: number) {
    this.u.uT.value = t - this.t0
    this.root.visible = t >= this.t0 && t - this.t0 < 14
  }
}
