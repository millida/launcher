import type { FieldLook } from '../lobby/PixelField'

/**
 * Фон лобби в новогоднюю тему — тот же приём, что у обычного лобби (лучи из центра, свет за
 * героем, редкие квадраты), только в праздничных красках и плоско. Два вида:
 *  a — «Тёплый свет ёлки»: синие ночные лучи, золотой центр, две пиксельные ёлки и подарки;
 *  b — «Праздничные лучи»: лучи красный / зелёный, золотой центр.
 * Снизу у обоих сугроб. Рисуется один раз на размер окна (PixelField.base).
 */

export type FestiveBackdrop = 'a' | 'b'

type G = CanvasRenderingContext2D

function make(W: number, H: number): [HTMLCanvasElement, G] {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(W))
  c.height = Math.max(1, Math.ceil(H))
  const g = c.getContext('2d')!
  g.imageSmoothingEnabled = false
  return [c, g]
}

const GOLD = '255,196,92'

function rays(g: G, W: number, H: number, colors: (i: number) => string, count: number, fade: number) {
  const cx = W / 2
  const cy = H * 0.5
  const R = Math.hypot(W, H) * 0.6
  g.save()
  g.translate(cx, cy)
  for (let i = 0; i < count; i++) {
    const a0 = (i / count) * Math.PI * 2 + 0.11
    const a1 = a0 + (Math.PI * 2) / count
    g.fillStyle = colors(i)
    g.beginPath()
    g.moveTo(0, 0)
    g.arc(0, 0, R, a0, a1)
    g.closePath()
    g.fill()
  }
  g.restore()
  // Лучи гаснут к краям — как в обычном лобби, кнопки по краям читаются.
  const v = g.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 0.8)
  v.addColorStop(0, 'rgba(4,8,24,0)')
  v.addColorStop(1, 'rgba(4,8,24,' + fade + ')')
  g.fillStyle = v
  g.fillRect(0, 0, W, H)
}

function glow(g: G, x: number, y: number, r: number, a: number) {
  const rg = g.createRadialGradient(x, y, 0, x, y, r)
  rg.addColorStop(0, 'rgba(' + GOLD + ',' + a + ')')
  rg.addColorStop(0.35, 'rgba(255,160,50,' + a * 0.4 + ')')
  rg.addColorStop(1, 'rgba(255,140,40,0)')
  g.fillStyle = rg
  g.fillRect(x - r, y - r, r * 2, r * 2)
}

function squares(g: G, W: number, H: number, dpr: number, tint: string) {
  let seed = 1337
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const count = Math.round((W * H) / (dpr * dpr * 26000))
  for (let i = 0; i < count; i++) {
    const size = Math.round((10 + Math.floor(rnd() * 3) * 7) * dpr)
    g.fillStyle = 'rgba(' + tint + ',' + (0.05 + rnd() * 0.07).toFixed(3) + ')'
    g.fillRect(Math.round(rnd() * W), Math.round(rnd() * H), size, size)
  }
}

const BANK = ['#f2f6ff', '#cdd9f3', '#9fb2df']

/** Низкий ступенчатый сугроб по нижней кромке. */
function bank(g: G, W: number, H: number, u: number) {
  for (let x = 0; x * u < W; x++) {
    const h = 2 + Math.round(Math.sin(x * 0.21) * 0.9 + Math.sin(x * 0.07 + 1.3) * 0.9)
    const top = H - h * u
    g.fillStyle = BANK[0]!
    g.fillRect(x * u, top, u, u)
    g.fillStyle = BANK[1]!
    g.fillRect(x * u, top + u, u, u)
    g.fillStyle = BANK[2]!
    g.fillRect(x * u, top + 2 * u, u, H)
  }
}

const LIGHTS = ['#ff5a4a', '#ffd25a', '#fff0c8', '#ff8a3a']

/** Ёлка из клеток по u: ярусы, огоньки по диагонали, звезда, ствол. cx, base — центр и низ в пикселях. */
function tree(g: G, cx: number, base: number, u: number, scale: number) {
  const s = Math.max(2, Math.round(u * scale))
  const tiers = 6
  const per = 5
  const rows = tiers * per
  const px = (x: number, y: number, c: string, w = 1, h = 1) => {
    g.fillStyle = c
    g.fillRect(Math.round(cx + x * s), Math.round(base - (rows + 3) * s + y * s), w * s, h * s)
  }
  glow(g, cx, base - rows * s * 0.55, rows * s * 0.9, 0.3)
  // Ствол.
  px(-1, rows, '#6b3f22', 3, 3)
  px(1, rows, '#4d2c17', 1, 3)
  for (let t = 0; t < tiers; t++) {
    for (let i = 0; i < per; i++) {
      const y = t * per + i
      const half = Math.round(1 + t * 1.7 + i * 0.9)
      for (let x = -half; x <= half; x++) {
        const edge = Math.abs(x) === half
        let c = x > half * 0.35 ? '#12582d' : x < -half * 0.45 ? '#2f9a52' : '#1d7a3f'
        if (i === per - 1) c = x > 0 ? '#0e4524' : '#15612f'
        if (edge && i === per - 1) c = '#e9f1ff'
        px(x, y + 1, c)
        if (!edge && i > 0 && i < per - 1 && (x * 2 + y * 3) % 7 === 0) px(x, y + 1, LIGHTS[Math.abs(x + y) % 4]!)
      }
    }
  }
  // Звезда.
  px(0, -1, '#ffe27a', 1, 3)
  px(-1, 0, '#ffe27a', 3, 1)
  px(0, 0, '#fffbe0')
}

/** Подарок: коробка w×h клеток с лентой. */
function present(g: G, x: number, y: number, w: number, h: number, u: number, body: string, ribbon: string) {
  g.fillStyle = body
  g.fillRect(x, y - h * u, w * u, h * u)
  g.fillStyle = 'rgba(0,0,0,0.22)'
  g.fillRect(x + (w - 1) * u, y - h * u, u, h * u)
  g.fillStyle = ribbon
  g.fillRect(x + Math.floor(w / 2) * u, y - h * u, u, h * u)
  g.fillRect(x, y - Math.ceil(h / 2) * u, w * u, u)
  g.fillRect(x + Math.floor(w / 2) * u - u, y - (h + 1) * u, u, u)
  g.fillRect(x + Math.floor(w / 2) * u + u, y - (h + 1) * u, u, u)
}

function paintA(W: number, H: number, dpr: number) {
  const [c, g] = make(W, H)
  const u = Math.max(3, Math.round(Math.min(W / dpr / 130, H / dpr / 50) * dpr))
  g.fillStyle = '#070c24'
  g.fillRect(0, 0, W, H)
  rays(g, W, H, (i) => (i % 2 ? 'rgba(60,100,210,0.34)' : 'rgba(30,60,150,0.30)'), 14, 0.78)
  glow(g, W / 2, H * 0.5, Math.hypot(W, H) * 0.4, 0.9)
  squares(g, W, H, dpr, '190,215,255')
  const ground = H - 3 * u
  // Большая ёлка чуть левее центра, маленькая справа; подарки под ними.
  tree(g, W * 0.205, ground, u, 1)
  tree(g, W * 0.8, ground, u, 0.6)
  bank(g, W, H, u)
  const p = (cx: number, dx: number, w: number, h: number, a: string, b: string) => present(g, Math.round(cx + dx * u), ground + u, w, h, u, a, b)
  p(W * 0.205, -9, 5, 4, '#d9382f', '#ffd25a')
  p(W * 0.205, 5, 4, 3, '#2f6fd9', '#fff0c8')
  p(W * 0.205, 9, 3, 3, '#ffd25a', '#d9382f')
  p(W * 0.8, -6, 4, 3, '#2fa85a', '#ffd25a')
  p(W * 0.8, 3, 4, 4, '#d9382f', '#fff0c8')
  return c
}

function paintB(W: number, H: number, dpr: number) {
  const [c, g] = make(W, H)
  const u = Math.max(3, Math.round(Math.min(W / dpr / 130, H / dpr / 50) * dpr))
  g.fillStyle = '#12050c'
  g.fillRect(0, 0, W, H)
  rays(g, W, H, (i) => (i % 2 ? '#8a1424' : '#0f4a2a'), 16, 0.8)
  glow(g, W / 2, H * 0.5, Math.hypot(W, H) * 0.36, 0.7)
  squares(g, W, H, dpr, '255,214,120')
  bank(g, W, H, u)
  return c
}

/** Вид сцены лобби в новогоднюю тему; выбран b — праздничные лучи (владелец 29.11). В DEV ?bg=a показывает ёлки. */
export function festiveLook(v: FestiveBackdrop): FieldLook {
  return v === 'b'
    ? { tone: '#b01c30', paint: paintB, colors: ['#ffd25a', '#fff0c8', '#ff8a3a'], wave: '255,214,120' }
    : { tone: '#2f63c9', paint: paintA, colors: ['#ff5a4a', '#ffd25a', '#ff5a4a', '#ffd25a', '#4fa8ff'], wave: '190,215,255' }
}

/**
 * Праздничные краски — только для фона по умолчанию. Свой фон игрока (загруженная картинка или
 * выбранная из галереи) остаётся под снегом и гирляндой: в 2.17 праздничный вид его затирал,
 * и игрок видел чужие лучи вместо своего фона (баг 03.12.2026, «фон съебался»).
 */
export const winterLook = (picture: string | null, festive: FieldLook): FieldLook | undefined => (picture ? undefined : festive)

export function backdropFlag(): FestiveBackdrop {
  if (!import.meta.env.DEV) return 'b'
  try {
    return new URLSearchParams(location.search).get('bg') === 'a' ? 'a' : 'b'
  } catch {
    return 'b'
  }
}
