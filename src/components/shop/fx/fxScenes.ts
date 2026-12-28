import type { EffectKind } from '../effectsData'
import { B, CX, GY, Pix, W, ZK, between, drawParticles, hex, outQuad, rng, seedOf, spread, sx, sy } from './fxCore'
import { AURA_STYLES, drawAura } from './fxAura'
import { drawFigure, drawGlitchFigure, drawPart, partRect, PARTS, type Figure, type PartName } from './fxFigure'
import { KILL_STYLES, RAGDOLL_CRUMBLE, killScene, snapOrder, type KillScene } from './fxKill'
import { STREAK_LOOP, STREAK_PEAK, STREAK_STYLES, TRAIL_LOOP, TRAIL_PEAK, TRAIL_STYLES, drawStreak, drawTrail } from './fxMisc'

/**
 * Сцена превью: петля 1,5–2,5 с (ауры — без петли, фаза идёт непрерывно) и самый
 * эффектный кадр для лёгкого режима и «меньше движения».
 */
export interface Scene {
  /** мс; 0 — непрерывная (аура) */
  loop: number
  /** время статичного кадра, мс петли */
  peak: number
  /** Нужен второй холст в полном разрешении (текст баннера). */
  text: boolean
  /** Кому принадлежит фигура: убитый — Стив, остальное — скин игрока. */
  own: boolean
  /** Окно холста в координатах сцены 100×100: аура и след — крупнее (64×64 вокруг игрока). */
  view: View
  draw(f: FrameArgs): void
}

export interface View {
  size: number
  x: number
  y: number
}

const FULL: View = { size: W, x: 0, y: 0 }
/** Убийство: чуть крупнее, кольца по земле ещё входят. */
const KILL_VIEW: View = { size: 84, x: 8, y: 8 }
const NEAR: View = { size: 64, x: 18, y: 20 }
const TRAIL_VIEW: View = { size: 64, x: 18, y: 24 }

export interface FrameArgs {
  g: CanvasRenderingContext2D
  hi: CanvasRenderingContext2D | null
  /** мс петли */
  t: number
  /** абсолютное время, мс (радуга) */
  now: number
  fig: Figure
}

/** Тень под ногами и тёмный круг подиума: фигура стоит, а не висит. */
function floor(px: Pix, figAlpha: number, rad = 2.1) {
  if (px.paint([0, 0, 0], 0.22)) px.oval(CX, GY + 1, rad * B, rad * B * ZK)
  if (px.paint([255, 255, 255], 0.07)) px.ring(CX, GY + 1, rad * B, rad * B * ZK)
  if (figAlpha > 0 && px.paint([0, 0, 0], 0.4 * figAlpha)) px.oval(CX, GY + 1, 7, 2)
}

/* ---------- убийство ---------- */

const LEAD = 320
const TAIL = 260
const HURT = hex('#ff2020')
const ICE = hex('#9fdcff')
const DUST = hex('#8c7a66')

interface Limb {
  name: PartName
  x0: number
  y0: number
  vx: number
  vy: number
  w: number
  rest: number
}

/** Рэгдолл: 6 частей тела с толчком вбок и вверх, удар о землю, отскок 0,2, трение; гравитация 24 блок/с². */
function ragdollLimbs(fig: Figure, side: number): Limb[] {
  const r = rng(seedOf('ragdoll'))
  return PARTS.map((name) => {
    const [x, y, w, h] = partRect(name, fig.slim)
    return {
      name,
      x0: (x + w / 2 - 8) / B,
      y0: (32 - (y + h / 2)) / B,
      vx: side * between(r, 1.1, 2.6) + spread(r) * 0.5,
      vy: between(r, 1.4, 2.2),
      w: (name === 'body' ? 3.5 : between(r, 2, 6)) * (r() < 0.5 ? -1 : 1),
      rest: Math.min(w, h) / 2 / B,
    }
  })
}

function limbAt(l: Limb, ts: number): { x: number; y: number; rot: number } {
  const G = 12
  const tl = (l.vy + Math.sqrt(l.vy * l.vy + 4 * G * Math.max(0, l.y0 - l.rest))) / (2 * G)
  if (ts <= tl) return { x: l.x0 + l.vx * ts, y: l.y0 + l.vy * ts - G * ts * ts, rot: l.w * ts }
  const tp = ts - tl
  const vImpact = Math.abs(l.vy - 2 * G * tl)
  const vb = 0.2 * vImpact
  const xl = l.x0 + l.vx * tl
  const rl = l.w * tl
  const target = Math.round(rl / (Math.PI / 2)) * (Math.PI / 2)
  return {
    x: xl + l.vx * 0.8 * ((1 - Math.exp(-5 * tp)) / 5),
    y: Math.max(l.rest, l.rest + vb * tp - G * tp * tp),
    rot: target + (rl - target) * Math.exp(-10 * tp),
  }
}

function killWrap(style: string): Scene {
  const sc: KillScene = killScene(style, rng(seedOf('kill:' + style)))
  const k = Math.max(1, sc.dur / 1900)
  // Короткий удар (молния 0,6 с) не ждёт 0,3 с вхолостую и не лежит пустым до конца петли: иначе карточка в части кадров пустая.
  const short = sc.dur < 900
  const lead = short ? 120 : LEAD
  const loop = Math.min(2500, Math.max(short ? 800 : 1500, Math.round(lead + sc.dur / k + (short ? 80 : TAIL))))
  const side = seedOf(style) % 2 ? 1 : -1
  let limbs: Limb[] | null = null
  let limbsFor: Figure | null = null
  return {
    loop,
    peak: Math.round(lead + sc.peak / k),
    text: false,
    own: false,
    view: KILL_VIEW,
    draw({ g, t, fig }) {
      const px = new Pix(g)
      const tau = (t - lead) * k
      const dim = t > loop - 200 ? Math.max(0, (loop - t) / 200) : 1
      const appear = Math.min(1, t / 160)
      let figA = appear
      if (tau >= 0)
        figA =
          sc.body === 'fall' ? (tau < 260 ? 1 : Math.max(0, 1 - (tau - 260) / 160)) : sc.body === 'glitch' || sc.body === 'freeze' ? (tau < 650 ? 1 : 0) : sc.body === 'snap' ? 1 : Math.max(0, 1 - tau / 60)
      if (!fig.blank) floor(px, sc.body === 'ragdoll' && tau >= 0 ? 0 : figA)
      if (tau < 0) drawFigure(g, fig, { x: CX, y: GY, alpha: appear })
      else if (sc.body === 'fall') drawFigure(g, fig, { x: CX, y: GY, alpha: figA, tint: HURT, tintK: 0.5, roll: side * (Math.PI / 2) * outQuad(Math.min(1, tau / 260)) })
      else if (sc.body === 'gone') drawFigure(g, fig, { x: CX, y: GY, alpha: figA, tint: HURT, tintK: 0.5 })
      else if (sc.body === 'glitch') {
        if (tau < 650) drawGlitchFigure(g, fig, CX, GY, tau, 1)
      } else if (sc.body === 'freeze') {
        if (tau < 650) drawFigure(g, fig, { x: CX, y: GY, tint: ICE, tintK: 0.45 + 0.15 * Math.min(1, tau / 200) })
      } else if (sc.body === 'snap') {
        drawFigure(g, fig, {
          x: CX,
          y: GY,
          tint: DUST,
          tintK: Math.min(0.5, tau / 1400),
          erase: (u, v) => snapOrder((u + 0.5) / 8, 1 - (v + 0.5) / 16) * 700 + 40 < tau,
        })
      } else if (sc.body === 'ragdoll' && tau < RAGDOLL_CRUMBLE + 200) {
        if (limbsFor !== fig) {
          limbs = ragdollLimbs(fig, side)
          limbsFor = fig
        }
        const a = tau < RAGDOLL_CRUMBLE ? 1 : 1 - (tau - RAGDOLL_CRUMBLE) / 200
        for (const l of limbs!) {
          const s = limbAt(l, tau / 1000)
          drawPart(g, fig, l.name, sx(s.x), sy(s.y), s.rot, a)
        }
      }
      drawParticles(px, sc.parts, tau, dim)
    },
  }
}

/* ---------- реестр ---------- */

const cache = new Map<string, Scene>()

export function sceneFor(kind: EffectKind, style: string): Scene {
  const key = kind + ':' + style
  const known = cache.get(key)
  if (known) return known
  let scene: Scene
  if (kind === 'kill_effect') scene = killWrap(style)
  else if (kind === 'aura')
    scene = {
      loop: 0,
      peak: 900,
      text: false,
      own: true,
      view: NEAR,
      draw: ({ g, t, now, fig }) => {
        const px = new Pix(g)
        floor(px, 1, 1.3)
        drawAura(px, fig, style, t, now)
      },
    }
  else if (kind === 'swing_trail')
    scene = {
      loop: TRAIL_LOOP,
      peak: TRAIL_PEAK,
      text: false,
      own: true,
      view: TRAIL_VIEW,
      draw: ({ g, t, now, fig }) => {
        const px = new Pix(g)
        floor(px, 1, 1.3)
        drawTrail(px, fig, style, t, now)
      },
    }
  else
    scene = {
      loop: STREAK_LOOP,
      peak: STREAK_PEAK,
      text: true,
      own: true,
      view: FULL,
      draw: ({ g, hi, t, fig }) => {
        const px = new Pix(g)
        floor(px, 1)
        drawStreak(px, hi, fig, style, t)
      },
    }
  cache.set(key, scene)
  return scene
}

/** Виды, у которых есть своя сцена (остальные рисуются похожей). */
export const KNOWN_STYLES: Record<EffectKind, readonly string[]> = {
  kill_effect: KILL_STYLES,
  aura: AURA_STYLES,
  swing_trail: TRAIL_STYLES,
  streak_banner: STREAK_STYLES,
}
