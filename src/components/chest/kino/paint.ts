import { CanvasTexture, Color, NearestFilter, SRGBColorSpace, type Texture } from 'three'

/**
 * Рисуем по точкам, 16 на блок. Правило — ПРАВИЛО-МОДЕЛЕЙ.md: 5–9 тонов на материал, тень меняет оттенок, вместо шума —
 * мотив, блик сверху и тень снизу у каждого края.
 */
export type RGBA = [number, number, number, number]
const cache = new Map<string, RGBA>()
export const rgb = (hex: string): RGBA => {
  let c = cache.get(hex)
  if (!c) {
    const n = parseInt(hex.slice(1), 16)
    cache.set(hex, (c = [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]))
  }
  return c
}
export const CLEAR: RGBA = [0, 0, 0, 0]
export const hash = (x: number, y: number, s = 0) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}
/** Тон из палитры, 0…1 от тёмного к светлому. */
export const pick = (pal: readonly string[], k: number): RGBA => rgb(pal[Math.max(0, Math.min(pal.length - 1, Math.floor(k * pal.length)))]!)

export class Canvas16 {
  readonly el = document.createElement('canvas')
  private readonly g: CanvasRenderingContext2D
  private readonly img: ImageData
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.el.width = w
    this.el.height = h
    this.g = this.el.getContext('2d')!
    this.img = this.g.createImageData(w, h)
  }
  set(x: number, y: number, c: RGBA) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    this.img.data.set(c, (y * this.w + x) * 4)
  }
  texture(color = true): Texture {
    this.g.putImageData(this.img, 0, 0)
    const t = new CanvasTexture(this.el)
    t.magFilter = NearestFilter
    t.minFilter = NearestFilter
    t.generateMipmaps = false
    if (color) t.colorSpace = SRGBColorSpace
    return t
  }
}

/* ── Материалы: функция точки. x, y — точка грани, w, h — её размер ── */
export type Skin = (x: number, y: number, w: number, h: number, face: number) => RGBA

export const PAL = {
  end: ['#6f6a58', '#8f8a66', '#aeaa78', '#c8c78c', '#dadb9f', '#e9ebb4', '#f7f9d2'],
  obsidian: ['#07040e', '#0f0919', '#191028', '#25183d', '#372359', '#553788', '#8a63c8'],
  brick: ['#17131f', '#241d31', '#332a45', '#453a5c', '#5b4d78', '#7a699c', '#a597c4'],
  scale: ['#08060f', '#120d1d', '#1f1730', '#30244a', '#473569', '#68508f', '#9a80c4'],
  soul: ['#1c120e', '#2a1c16', '#3a2820', '#4c362b', '#5f4637', '#755a46', '#8f7159'],
  basalt: ['#121318', '#1d1f26', '#2a2d36', '#3a3e48', '#4d525e', '#666c78', '#878d98'],
  fossil: ['#4a4238', '#6f6553', '#968a70', '#b9ae90', '#d6cdb0', '#ebe5cd', '#faf7e8'],
  wither: ['#08090b', '#101215', '#1a1d21', '#272b30', '#383d43', '#50565d', '#747b82'],
  bone: ['#3b3148', '#5a4c68', '#83738c', '#ad9fae', '#d3c8cf', '#f2ebee'],
  plank: ['#3a2416', '#553621', '#6f482c', '#8a5c39', '#a67248', '#bf8a5c'],
  pumpkin: ['#7a3408', '#a84c0c', '#cf6a14', '#ec8a22', '#ffab3d', '#ffc96a'],
  cloth: ['#4a0810', '#7a0f1a', '#a81a26', '#d42a34', '#ef4a4a', '#ff7a70'],
  amethyst: ['#140a2a', '#221244', '#351d66', '#4d2c8e', '#6c43b8', '#996fde', '#cfb0ff'],
  velvet: ['#22030a', '#3d0610', '#610c1a', '#8a1526', '#b32536', '#d9444c'],
  indigo: ['#080a2a', '#101646', '#1a2468', '#28368c', '#3c50b4', '#6a80e0'],
  amber: ['#3a1c06', '#66350c', '#985616', '#c87d24', '#eaa93c', '#ffd878'],
  sand: ['#26201f', '#3c342f', '#574b41', '#736455', '#91806c', '#b09c84', '#d0bda2'],
  grass: ['#0f2430', '#16343c', '#1f4a48', '#2c6452', '#40805c', '#62a070'],
  leaf: ['#0b1c2a', '#122c3a', '#1a4048', '#245654', '#347060', '#4c8c70'],
  oak: ['#24170e', '#382415', '#4e341f', '#66472b', '#7f5b39', '#98724b'],
  cap: ['#5a0f14', '#86161c', '#b32428', '#d63c36', '#f0644e'],
  cloud: ['#b9b6d6', '#cfcbe6', '#e2deef', '#f1eef6', '#fdfbfd'],
  snow: ['#6d86ad', '#8fa9cc', '#b3c9e4', '#d2e2f3', '#e8f2fb', '#f8fcff'],
  dirt: ['#2c2024', '#3f2e2c', '#553f36', '#6c5243', '#826653'],
  log: ['#1d140f', '#2c1f16', '#3d2c1e', '#523c29', '#694f37', '#82664a'],
  pine: ['#0c1f1e', '#122c28', '#1b3d34', '#275243', '#356a52', '#4a8664'],
  stone: ['#2b2f3a', '#3b404d', '#4d5362', '#626978', '#7b8291', '#99a0ac'],
  rack: ['#1f0a0c', '#331013', '#4b181a', '#672323', '#84322d', '#a34a3b'],
  black: ['#0c0a0f', '#16131b', '#221d29', '#312a39', '#443b4d', '#5c5166'],
  nylium: ['#4a0d14', '#74141b', '#a01f22', '#c9332b', '#e85a3a'],
  wart: ['#3d060b', '#610b11', '#8a1418', '#b02220', '#d33a2c'],
  nbrick: ['#12070b', '#1f0c12', '#2f141b', '#421e26', '#5a2c33'],
  lava: ['#7a1a06', '#b8330a', '#e85d10', '#ff8f1f', '#ffc445', '#fff0a0'],
  ghast: ['#8d8a94', '#a9a6af', '#c4c2c9', '#dcdbe0', '#efeef1', '#fbfbfc'],
  skin: ['#190b26', '#2a103c', '#421856', '#642278', '#8f319f', '#c14cc4', '#ee86e6'],
} as const

/** Камень Края: ямки со светлым верхним краем и тёмным дном, а не рябь. */
export const endStone = (seed: number): Skin => {
  const pits = Array.from({ length: 3 }, (_, i) => [Math.floor(hash(i, 1, seed) * 16), Math.floor(hash(i, 2, seed) * 16), hash(i, 3, seed) > 0.6 ? 2 : 1] as const)
  return (x, y, w, h) => {
    // Пятна в три-четыре точки, как лежит порода, поверх — редкие ямки.
    let k = 0.66 + (hash(Math.floor((x + (y >> 2)) / 4), y >> 2, seed) - 0.5) * 0.24 + (hash(x >> 1, y >> 1, seed + 3) - 0.5) * 0.08
    for (const [px, py, r] of pits) {
      const dx = ((x - px + 24) % 16) - 8 + 0.5
      const dy = ((y - py + 24) % 16) - 8 + 0.5
      if (Math.abs(dx) <= r && Math.abs(dy) <= r) k = dy < 0 ? 0.3 : 0.44
      else if (Math.abs(dx) <= r && dy > r && dy <= r + 1) k = 0.97
    }
    if (y === 0) k += 0.16
    if (y === h - 1 || x === w - 1) k -= 0.2
    return pick(PAL.end, k)
  }
}
/** Обсидиан: сколы с острым бликом по диагонали. */
export const obsidian = (seed: number): Skin => (x, y, w, h) => {
  const v = Math.floor((x + y * 0.6 + hash(x >> 2, y >> 2, seed) * 5) / 3)
  let k = 0.14 + hash(v, seed) * 0.34
  const edge = (x + y * 0.6 + hash(x >> 2, y >> 2, seed) * 5) % 3 < 1
  if (edge && hash(v, 9, seed) > 0.62) k = 0.78
  if (hash(x, y, seed + 5) > 0.985) k = 0.99
  if (y === 0) k += 0.18
  if (y === h - 1 || x === w - 1) k -= 0.14
  return pick(PAL.obsidian, k)
}
/** Плиты алтаря: кирпич со швом и вытертой гранью. */
export const brick = (seed: number): Skin => (x, y) => {
  const row = y >> 3
  const bx = (x + (row % 2 ? 4 : 0)) % 8
  const by = y % 8
  if (by === 7 || bx === 7) return pick(PAL.brick, 0.05)
  let k = 0.42 + (hash((x + (row % 2 ? 4 : 0)) >> 3, row, seed) - 0.5) * 0.3 + (hash(x, y, seed) - 0.5) * 0.12
  if (by === 0) k = 0.88
  if (by === 6 || bx === 6) k -= 0.18
  return pick(PAL.brick, k)
}
/** Чешуя: ряды внахлёст, у каждой светлый верх и тёмный подол. */
export const scales = (seed: number, lift = 0): Skin => (x, y, _w, h) => {
  const row = Math.floor(y / 4)
  const sx = (x + (row % 2) * 3) % 6
  const sy = y % 4
  let k = 0.36 - (y / Math.max(8, h)) * 0.16 + lift + (hash(Math.floor((x + (row % 2) * 3) / 6), row, seed) - 0.5) * 0.18
  if (sy === 0) k += sx > 0 && sx < 5 ? 0.34 : 0.1
  if (sy === 3) k -= 0.26
  if (sx === 0 || sx === 5) k -= sy > 1 ? 0.24 : 0.08
  return pick(PAL.scale, k)
}
export const bone = (seed: number): Skin => (x, y, w, h) => {
  let k = 0.78 - (y / h) * 0.35 + (hash(x, y >> 1, seed) - 0.5) * 0.18
  if (x === 0) k += 0.16
  if (x === w - 1 || y === h - 1) k -= 0.26
  return pick(PAL.bone, k)
}

/** Песок душ: лица, что проступают из грязи, — глазницы и разинутый рот. */
export const soul = (seed: number): Skin => {
  const faces = Array.from({ length: 2 }, (_, i) => [2 + Math.floor(hash(i, 1, seed) * 7), 1 + i * 8 + Math.floor(hash(i, 2, seed) * 2)] as const)
  return (x, y, w, h) => {
    let k = 0.52 + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.26 + (hash(x, y, seed + 2) - 0.5) * 0.1
    for (const [a, b] of faces) {
      const u = x - a, v = y - b
      if ((v === 1 || v === 2) && (u === 0 || u === 1 || u === 4 || u === 5)) k = v === 1 ? 0.02 : 0.1
      else if (v === 0 && u >= 0 && u < 6 && u !== 2 && u !== 3) k = 0.86
      else if (v >= 4 && v <= 6 && u >= 1 && u <= 4 && !(v === 6 && (u === 1 || u === 4))) k = v === 4 ? 0.02 : 0.12
      else if (v === 7 && u >= 1 && u <= 4) k = 0.78
    }
    if (y === 0) k += 0.14
    if (y === h - 1 || x === w - 1) k -= 0.2
    return pick(PAL.soul, k)
  }
}
/** Что в песке душ светится: глаза ярче, рот — тлеет. */
export const soulEyes = (seed: number): Skin => (x, y, w, h, f) => {
  for (let i = 0; i < 2; i++) {
    const u = x - (2 + Math.floor(hash(i, 1, seed) * 7)), v = y - (1 + i * 8 + Math.floor(hash(i, 2, seed) * 2))
    if ((v === 1 || v === 2) && (u === 0 || u === 1 || u === 4 || u === 5)) return [255, 255, 255, 255]
    if (v >= 4 && v <= 6 && u >= 1 && u <= 4 && !(v === 6 && (u === 1 || u === 4))) return v === 4 ? [70, 70, 70, 255] : [130, 130, 130, 255]
  }
  return void w, void h, void f, [0, 0, 0, 255]
}
/** Базальт: столбчатые грани, сверху — спил с кольцами. */
export const basalt = (seed: number): Skin => (x, y, _w, _h, f) => {
  if (f === 2 || f === 3) return pick(PAL.basalt, 0.3 + (Math.floor(Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5))) % 3 === 0 ? 0.4 : 0))
  const c = Math.floor((x + Math.floor(hash(0, y >> 3, seed) * 2)) / 4)
  let k = 0.3 + hash(c, 1, seed) * 0.32 + (hash(x, y >> 2, seed) - 0.5) * 0.12
  if (x % 4 === 0) k += 0.26
  if (x % 4 === 3) k -= 0.24
  return pick(PAL.basalt, k)
}
/** Кость великана: продольные волокна, трещины, стёртый край. */
export const fossil = (seed: number): Skin => (x, y, w, h) => {
  let k = 0.66 + (hash(x, y >> 3, seed) - 0.5) * 0.24 - (hash(x + (y >> 2), 3, seed) > 0.86 ? 0.34 : 0)
  const e = Math.min(x, y, w - 1 - x, h - 1 - y)
  if (e === 0) k += y === 0 || x === 0 ? 0.24 : -0.26
  if (hash(x >> 1, y >> 1, seed + 6) > 0.95) k = 0.14
  return pick(PAL.fossil, k)
}

/** Снег: наст с мягкими сугробами, у кромки синяя тень. */
export const snow = (seed: number): Skin => (x, y, w, h) => {
  let k = 0.8 + (hash((x + (y >> 2)) >> 2, y >> 1, seed) - 0.5) * 0.24
  if (hash(x, y, seed + 2) > 0.965) k = 1
  if (y === h - 1 || x === w - 1) k -= 0.2
  return pick(PAL.snow, k)
}
/** Общий рисунок зернистой породы: пятна, скол со светлым верхом, тёмная щель. */
export const rock = (pal: readonly string[], seed: number, chips = 0.9): Skin => (x, y, w, h) => {
  let k = 0.5 + (hash(x >> 2, y >> 1, seed) - 0.5) * 0.36 + (hash(x >> 1, y >> 1, seed + 1) - 0.5) * 0.18
  const c = hash(x >> 1, y >> 1, seed + 5)
  if (c > chips) k = y & 1 ? 0.04 : 0.94
  if (y === 0) k += 0.14
  if (y === h - 1 || x === w - 1) k -= 0.18
  return pick(pal, k)
}
/** Доски: четыре в ряд, стык и тёмный шов, сучок. */
export const planks = (seed: number, pal: readonly string[] = PAL.plank): Skin => (x, y) => {
  const row = y >> 2, v = y % 4, cut = Math.floor(hash(row, 1, seed) * 16)
  if (v === 3 || x === cut) return pick(pal, 0.06)
  return pick(pal, 0.5 + (hash(row, 2, seed) - 0.5) * 0.24 + (v === 0 ? 0.26 : 0) + (hash(x >> 2, y, seed) - 0.5) * 0.2)
}
/** Окно: переплёт крестом, за стеклом тепло. */
export const pane = (glow: boolean): Skin => (x, y) => {
  const frame = x < 2 || x > 13 || y < 2 || y > 13 || x === 7 || x === 8 || y === 7 || y === 8
  if (frame) return glow ? [0, 0, 0, 255] : pick(PAL.plank, x < 2 || y < 2 ? 0.8 : 0.3)
  const k = 1 - Math.hypot(x - 7.5, y - 9) / 9
  return glow ? pick(['#8a3a08', '#c8640f', '#f08c1e', '#ffb648', '#ffd98a'], 0.25 + k * 0.7) : pick(['#c8781e', '#f0a83c', '#ffd070', '#ffe9ae'], 0.3 + k * 0.65)
}
/** Кора ели: вертикальные борозды. */
export const bark = (seed: number, pal: readonly string[] = PAL.log): Skin => (x, y) => pick(pal, 0.45 + (hash(x, y >> 2, seed) - 0.5) * 0.5 + (x % 4 === 0 ? -0.3 : x % 4 === 1 ? 0.2 : 0))
/** Хвоя: пучки иголок, просветы тёмные. */
export const needles = (seed: number, pal: readonly string[] = PAL.pine): Skin => (x, y) => {
  const v = (x + y * 2 + Math.floor(hash(x >> 2, y >> 2, seed) * 4)) % 4
  return pick(pal, v === 0 ? 0.92 : v === 1 ? 0.6 : v === 2 ? 0.36 : 0.08 + hash(x, y, seed) * 0.2)
}
/** Кладка из крупного камня: шов, блик по верху, мох в щелях. */
export const masonry = (pal: readonly string[], seed: number, moss = 0): Skin => (x, y) => {
  const row = y >> 3, ox = (x + (row & 1) * 8) % 16, u = ox % 16, v = y % 8
  if (v === 7 || u === 15) return moss && hash(x, y, seed) > 0.6 ? pick(PAL.pine, 0.7) : pick(pal, 0.03)
  let k = 0.5 + (hash((x + (row & 1) * 8) >> 4, row, seed) - 0.5) * 0.3 + (hash(x >> 1, y >> 1, seed + 1) - 0.5) * 0.16
  if (v === 0 || u === 0) k += 0.26
  if (v === 6 || u === 14) k -= 0.2
  return moss && hash(x >> 1, y >> 1, seed + 3) > 1 - moss ? pick(PAL.pine, 0.5 + hash(x, y, seed) * 0.4) : pick(pal, k)
}
/** Светокамень и магма: горячие прожилки между тёмными корками. */
export const hotCracks = (seed: number, crust: readonly string[], amount: number): Skin => (x, y) => {
  const n = hash(x >> 1, y >> 1, seed) * 0.6 + hash((x + 1) >> 2, (y + 1) >> 2, seed + 1) * 0.6
  return n > 1.2 - amount ? pick(PAL.lava, 0.45 + (n - 1.2 + amount) * 1.3) : pick(crust, 0.2 + hash(x, y >> 1, seed) * 0.5)
}
export const hotGlow = (seed: number, amount: number): Skin => (x, y) => {
  const n = hash(x >> 1, y >> 1, seed) * 0.6 + hash((x + 1) >> 2, (y + 1) >> 2, seed + 1) * 0.6
  return n > 1.2 - amount ? pick(PAL.lava, 0.35 + (n - 1.2 + amount) * 1.3) : [0, 0, 0, 255]
}

export const col = (hex: string, k = 1) => new Color(hex).multiplyScalar(k)
