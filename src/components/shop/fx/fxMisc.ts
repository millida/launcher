import { t } from '../../../i18n'
import { CX, GY, Pix, TAU, W, cssOf, hex, hot, hsv, mix, outCubic, pick, type Look, type RGB } from './fxCore'
import { drawFigure, partRect, type Figure } from './fxFigure'

/* =====================================================================
   След меча (SwingTrail + FxSwing мода). Лента за кончиком клинка: дуга
   сверху справа вниз налево за 240 мс (outCubic), каждая точка живёт 300 мс
   и гаснет как (1−age/life)², ширина у кончика 0,11 блока и к хвосту 25 %,
   второй проход — свечение ×2,4. Цвет вдоль следа — голова → хвост.
   Стилей огонь/лёд/яд/бездна/радуга в моде нет (служба продаёт их заранее,
   модуль в PR мода #26): цвета — из пресетов витрины, радуга — режим chroma.
   ===================================================================== */

export const TRAIL_LOOK: Record<string, Look> = {
  fire: { mode: 'gradient', c1: hex('#ffd23a'), c2: hex('#ff5a1f'), glow: 0.6 },
  ice: { mode: 'gradient', c1: hex('#e8fbff'), c2: hex('#7fd8ff'), glow: 0.6 },
  toxic: { mode: 'gradient', c1: hex('#b6ff5a'), c2: hex('#2f9a1c'), glow: 0.6 },
  void: { mode: 'gradient', c1: hex('#b78cff'), c2: hex('#5a2ccf'), glow: 0.6 },
  rainbow: { mode: 'chroma', c1: hex('#ff5c5c'), c2: hex('#5cb8ff'), glow: 0.6 },
}
export const TRAIL_STYLES = Object.keys(TRAIL_LOOK)

const SWING = 240
const LIFE = 300
const POINTS = 22
/** Взмахи в петле (мс). */
const SWINGS = [180, 960]
export const TRAIL_LOOP = 1700
export const TRAIL_PEAK = SWINGS[0] + 150
/** Дуга кончика вокруг плеча, градусы экрана: сверху справа → вниз налево. */
const A0 = (-50 * Math.PI) / 180
const A1 = (150 * Math.PI) / 180
const REST = Math.PI / 2
const REACH = 25

/** Угол руки (направление от плеча) в момент t петли и время от начала взмаха. */
function armAt(t: number): { a: number; tau: number } {
  let best = { a: REST, tau: -1 }
  for (const s of SWINGS) {
    const tau = t - s
    if (tau < -130 || tau > SWING + 320) continue
    if (tau < 0) {
      const k = outCubic((tau + 130) / 130)
      return { a: REST + (A0 - REST) * k, tau }
    }
    if (tau <= SWING) return { a: A0 + (A1 - A0) * outCubic(tau / SWING), tau }
    const k = outCubic((tau - SWING) / 320)
    best = { a: A1 + (REST - A1) * k, tau }
  }
  return best
}

const tipAngle = (tau: number) => A0 + (A1 - A0) * outCubic(Math.min(1, tau / SWING))

export function drawTrail(px: Pix, fig: Figure, style: string, t: number, now: number) {
  const L = TRAIL_LOOK[style] ?? TRAIL_LOOK.fire
  const g = px.g
  const [ax, ay, aw] = partRect('armR', fig.slim)
  const shoulderX = CX - 8 + ax + aw / 2
  const shoulderY = GY - 32 + ay + 2
  const { a } = armAt(t)
  drawFigure(g, fig, { x: CX, y: GY, armR: a - REST })
  // лента: точки кончика за последние 300 мс
  g.globalCompositeOperation = 'lighter'
  for (const s of SWINGS) {
    const tau = t - s
    if (tau < 0 || tau > SWING + LIFE) continue
    const pts: { x: number; y: number; age: number }[] = []
    for (let j = 0; j < POINTS; j++) {
      const age = (j * LIFE) / POINTS
      const at = tau - age
      if (at < 0) break
      const ang = tipAngle(at)
      pts.push({ x: shoulderX + Math.cos(ang) * REACH, y: shoulderY + Math.sin(ang) * REACH, age })
    }
    for (let pass = 0; pass < 2; pass++)
      for (let j = 1; j < pts.length; j++) {
        const p0 = pts[j - 1]
        const p1 = pts[j]
        const f = p1.age / LIFE
        const fade = (1 - f) ** 2
        const half = 0.11 * 18 * (0.25 + 0.75 * (1 - f))
        const c = L.mode === 'chroma' ? hsv((now % 4000) / 4000 + f, 0.75, 1) : mix(pick(L, 0, now), pick(L, 1, now), f)
        const w = Math.max(1, Math.round(half * 2 * (pass ? 1 : 2.4)))
        const al = pass ? fade * 0.9 : fade * L.glow * 0.45
        if (px.paint(pass ? hot(c, 0.25) : c, al)) px.line(p0.x, p0.y, p1.x, p1.y, w)
      }
  }
  g.globalCompositeOperation = 'source-over'
  // алмазный меч в руке
  const dx = Math.cos(a)
  const dy = Math.sin(a)
  const at = (d: number) => [shoulderX + dx * d, shoulderY + dy * d] as const
  const [hx0, hy0] = at(9)
  const [hx1, hy1] = at(12)
  const [bx1, by1] = at(REACH)
  if (px.paint(hex('#5a3a1e'), 1)) px.line(hx0, hy0, hx1, hy1, 2)
  if (px.paint(hex('#1d4d4a'), 1)) px.line(hx1 - dy * 3, hy1 + dx * 3, hx1 + dy * 3, hy1 - dx * 3, 2)
  if (px.paint(hex('#2bc6b4'), 1)) px.line(hx1, hy1, bx1, by1, 3)
  if (px.paint(hex('#c9fff6'), 1)) px.line(hx1, hy1, bx1, by1, 1)
}

/* =====================================================================
   Баннер серии убийств (KillStreakBanner мода): «Двойное убийство», «Тройное
   убийство», под ним «x2». Появление 260 мс с 1,5× до 1×, показ, затухание.
   Цвета уровней из мода: 1 — белый, 2 — #FFD45E, 3 — #FF9F43, 4 — #FF6B5E,
   5 — #B78CFF. Стилей pixel/flame/gold/legend в моде нет (модуль в PR мода #25):
   оформление — по цветам уровней мода.
   ===================================================================== */

interface StreakStyle {
  colors: [RGB, RGB]
  shadow: RGB
  deco: 'none' | 'flame' | 'gold' | 'legend'
}

const STREAK: Record<string, StreakStyle> = {
  pixel: { colors: [hex('#ffffff'), hex('#ffd45e')], shadow: hex('#1b1f1c'), deco: 'none' },
  flame: { colors: [hex('#ff9f43'), hex('#ff6b5e')], shadow: hex('#4a1408'), deco: 'flame' },
  gold: { colors: [hex('#ffd45e'), hex('#ffb300')], shadow: hex('#6e4c08'), deco: 'gold' },
  legend: { colors: [hex('#b78cff'), hex('#d7beff')], shadow: hex('#3a1c78'), deco: 'legend' },
}
export const STREAK_STYLES = Object.keys(STREAK)

const KILLS = [150, 1250]
export const STREAK_LOOP = 2400
export const STREAK_PEAK = KILLS[1] + 140
const POP = 260
/** Центр баннера на холсте, px. */
const BY = 22

let font = ''
function fontFamily(): string {
  if (!font) font = (typeof document !== 'undefined' && getComputedStyle(document.body).fontFamily) || 'sans-serif'
  return font
}

const frac = (v: number) => v - Math.floor(v)

export function drawStreak(px: Pix, hi: CanvasRenderingContext2D | null, fig: Figure, style: string, ms: number) {
  const S = STREAK[style] ?? STREAK.pixel
  const g = px.g
  drawFigure(g, fig, { x: CX, y: GY })
  let level = -1
  let age = 0
  for (let i = KILLS.length - 1; i >= 0; i--)
    if (ms >= KILLS[i]) {
      level = i
      age = ms - KILLS[i]
      break
    }
  const end = STREAK_LOOP - 250
  const alpha = level < 0 ? 0 : ms > end ? Math.max(0, 1 - (ms - end) / 200) : 1
  const scale = level < 0 ? 1 : 1 + 0.5 * (1 - outCubic(Math.min(1, age / POP)))
  const c = S.colors[Math.max(0, level)]
  // убийство: короткая вспышка в теле
  g.globalCompositeOperation = 'lighter'
  for (const k of KILLS) {
    const d = ms - k
    if (d >= 0 && d < 220 && px.paint(c, 0.5 * (1 - d / 220))) px.disc(CX, GY - 16, 6 + d / 30)
  }
  if (alpha > 0) {
    if (S.deco === 'legend') {
      const rot = ms / 2200
      for (let i = 0; i < 12; i++) {
        const a = rot + (i / 12) * TAU
        if (px.paint(hex('#ffd45e'), 0.16 * alpha)) px.line(CX, BY, CX + Math.cos(a) * 70, BY + Math.sin(a) * 70, 2)
      }
    }
    if (S.deco === 'flame')
      for (let i = 0; i < 28; i++) {
        const u = frac(i * 0.618 + ms / 650)
        const x = CX - 44 + ((i * 37) % 88)
        const y = BY + 8 - u * 22
        if (px.paint(mix(hex('#ffd23a'), hex('#ff3a1f'), u), alpha * (1 - u) * 0.9)) px.dot(x, y, u < 0.5 ? 2 : 1)
      }
    if (S.deco === 'gold' || S.deco === 'legend')
      for (let i = 0; i < 9; i++) {
        const x = CX - 50 + ((i * 41) % 100)
        const y = BY - 16 + ((i * 23) % 34)
        const tw = 0.5 + 0.5 * Math.sin(ms / 120 + i * 1.7)
        if (px.paint(S.deco === 'gold' ? hex('#fff0a8') : hex('#ffd45e'), alpha * tw)) px.star(x, y, 1 + Math.round(tw * 2), alpha * tw)
      }
  }
  g.globalCompositeOperation = 'source-over'
  g.globalAlpha = 1
  if (!hi) return
  const k = hi.canvas.width / W
  hi.clearRect(0, 0, hi.canvas.width, hi.canvas.height)
  if (alpha <= 0) return
  const title = level === 1 ? t('Тройное убийство') : t('Двойное убийство')
  let size = Math.round(8.6 * k * scale)
  hi.save()
  hi.globalAlpha = alpha
  hi.textAlign = 'center'
  hi.textBaseline = 'middle'
  hi.font = `900 ${size}px ${fontFamily()}`
  // заголовок не шире холста и в момент появления (1,5×)
  const fit = (hi.canvas.width * 0.94) / Math.max(1, hi.measureText(title).width)
  if (fit < 1) {
    size = Math.floor(size * fit)
    hi.font = `900 ${size}px ${fontFamily()}`
  }
  const off = Math.max(1, Math.round(k * 1.2))
  hi.fillStyle = cssOf(S.shadow)
  hi.fillText(title, CX * k + off, BY * k + off)
  hi.fillStyle = cssOf(c)
  hi.fillText(title, CX * k, BY * k)
  hi.font = `900 ${Math.round(7 * k)}px ${fontFamily()}`
  hi.globalAlpha = alpha * 0.85
  hi.fillStyle = '#edefee'
  hi.fillText('x' + (level + 2), CX * k, (BY + 11) * k)
  hi.restore()
}
