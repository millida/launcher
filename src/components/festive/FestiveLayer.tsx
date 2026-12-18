import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { liteOn, useLiteMode } from '../../lib/liteMode'
import '../../styles/pixel/festive.css'
import { currentDeviceTier, currentSceneFpsCap } from '../../lib/deviceTier'
import { festiveActive, useFestive, type FestiveScene } from '../../lib/festiveStore'
import { useSnowOn } from '../../lib/festiveSnow'
import { garlandLayout } from '../../lib/festiveMath'
import { GARLAND_CELL, GARLAND_ROWS, buildGarland, drawBulbs, drawGlow, type GarlandArt } from '../../lib/garland'
import { onRenderGate, renderLive } from '../../lib/renderGate'
import { burst, drawDrifts, drawFlakes, drawSparks, makeSnowfall, setSurfaces, stepSnowfall, stepSparks, type Snowfall, type Spark } from '../../lib/snowfall'
import { FestiveSound } from './FestiveSound'
import { PixelField } from '../lobby/PixelField'
import { festiveLook } from './festiveBackdrop'

/** Заставка запуска: праздничные лучи (вариант B) вместо зелёной сцены. */
const WELCOME_LOOK = { ...festiveLook('b'), calm: true }

// Фон лобби едет в том же чанке, что и слой: в карте предзагрузки стартового index нет лишних имён.
export { WinterNight } from './WinterNight'

/** Экранных пикселей в клетке снега. */
const SNOW_CELL = 2
/** Гирлянда не спешит: 24 кадров хватает бегущей волне. */
const GARLAND_FPS = 24
/** Drift redraws at most this often. */
const DRIFT_MS = 200

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Общий цикл кадров слоя: потолок кадров, пауза в трее, пока поверх идёт игра (renderGate)
 * и пока окно не в фокусе; «меньше движения» — один кадр.
 */
function useFrames(draw: (t: number, dt: number) => void, fps: number, deps: unknown[]) {
  const lite = useLiteMode()
  useEffect(() => {
    const still = reduced() || lite
    const frameMs = 1000 / fps
    let raf = 0
    let last = 0
    let blurred = false
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick)
      if (last && t - last < frameMs - 1) return
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0
      last = t
      draw(t, dt)
    }
    const start = () => {
      if (raf || still || blurred || !renderLive()) return
      last = 0
      raf = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }
    const onBlur = () => {
      blurred = true
      stop()
    }
    const onFocus = () => {
      blurred = false
      start()
    }
    const onResize = () => {
      if (!raf) draw(performance.now(), 0)
    }
    draw(performance.now(), 0)
    start()
    const off = onRenderGate(() => (renderLive() ? start() : stop()))
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    window.addEventListener('resize', onResize)
    return () => {
      off()
      stop()
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('resize', onResize)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, lite])
}

/** Кнопки и карточки, на которых копится снег. Окна (modal) выше слоя — их не трогаем. */
// Только неподвижные плитки лобби: шапка рисуется на общем холсте и на прокручиваемых экранах отставала от кнопок (владелец 29.11).
const CAP_TARGETS = '' // шапки на кнопках убраны: владелец 29.11 — «снег странно накладывается на кнопки»
const MAX_CAPS = 24

/** Внутри прокручиваемого блока шапка не успевает за кнопкой — такие пропускаем. */
function inScroller(el: HTMLElement): boolean {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return true
  }
  return false
}

function measureSurfaces(): { key: object; left: number; right: number; top: number }[] {
  const out: { key: object; left: number; right: number; top: number }[] = []
  const vh = window.innerHeight
  if (!CAP_TARGETS) return out
  for (const el of document.querySelectorAll<HTMLElement>(CAP_TARGETS)) {
    if (out.length >= MAX_CAPS) break
    if (el.closest('.modal, [role="dialog"], .titlebar')) continue
    if (inScroller(el)) continue
    const r = el.getBoundingClientRect()
    if (r.width < 48 || r.height < 24 || r.top < 52 || r.top > vh - 8) continue
    // Кромка должна быть видна: не уехала под шапку экрана, не закрыта окном или оверлеем.
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 3)
    if (!hit || !(el === hit || el.contains(hit))) continue
    // Срез угла кнопки — 5 px: шапка начинается за ним.
    out.push({ key: el, left: Math.ceil((r.left + 4) / SNOW_CELL), right: Math.floor((r.right - 4) / SNOW_CELL), top: Math.round(r.top / SNOW_CELL) })
  }
  return out
}

function Snow({ scene }: { scene: FestiveScene }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const flakesRef = useRef<HTMLCanvasElement>(null)
  // В лобби хлопья идут между фоном и плитками (внутри .hero-live), на остальных экранах — поверх окна.
  const [host, setHost] = useState<Element | null>(null)
  useEffect(() => {
    // Заставка запуска перекрывает лобби — пока она есть, хлопья идут за её карточкой.
    const look = () => setHost(document.querySelector('.welcome') ?? document.querySelector('.hero-live'))
    look()
    const id = setInterval(look, 500)
    return () => clearInterval(id)
  }, [])
  const state = useRef<{ s: Snowfall | null; drifts: HTMLCanvasElement | null; sparks: Spark[]; nextBurst: number; measured: number; driftAt: number }>({
    s: null,
    drifts: null,
    sparks: [],
    nextBurst: 0,
    measured: 0,
    driftAt: -Infinity,
  })

  useFrames(
    (t, dt) => {
      const canvas = ref.current
      const g = canvas?.getContext('2d')
      if (!canvas || !g) return
      const st = state.current
      const w = Math.max(1, Math.floor(canvas.clientWidth / SNOW_CELL))
      const h = Math.max(1, Math.floor(canvas.clientHeight / SNOW_CELL))
      if (!st.s || st.s.w !== w || st.s.h !== h) {
        canvas.width = w
        canvas.height = h
        const tier = currentDeviceTier()
        st.s = makeSnowfall(w, h, (tier === 'low' ? 0.55 : tier === 'mid' ? 0.8 : 1) * (liteOn() ? 0.45 : 1))
        setSurfaces(st.s, measureSurfaces())
        st.drifts = document.createElement('canvas')
        st.drifts.width = w
        st.drifts.height = h
        st.driftAt = -Infinity
      }
      const s = st.s
      // Кромки кнопок перемеряем в том же цикле кадров, раз в 300 мс: снег стоит — и замер стоит.
      if (t - st.measured > 300) {
        st.measured = t
        setSurfaces(s, measureSurfaces())
      }
      stepSnowfall(s, dt, t)
      const fireworks = scene === 'newyear'
      const leftover = !fireworks && st.sparks.length > 0
      if (leftover) st.sparks.length = 0
      // The drift grows a fraction of a cell per landing, so a few redraws a second look the same. Redrawing this
      // window-sized canvas every frame made the compositor redraw the whole window (the shop under it) every frame.
      const driftDue = s.dirty && !!st.drifts && t - st.driftAt >= DRIFT_MS
      if (driftDue && st.drifts) {
        drawDrifts(st.drifts.getContext('2d')!, s)
        s.dirty = false
        st.driftAt = t
      }
      if (driftDue || fireworks || leftover) {
        g.clearRect(0, 0, w, h)
        if (st.drifts) g.drawImage(st.drifts, 0, 0)
      }
      const fc = flakesRef.current
      const fg = fc?.getContext('2d')
      if (fc && fg) {
        if (fc.width !== w || fc.height !== h) {
          fc.width = w
          fc.height = h
        }
        fg.clearRect(0, 0, w, h)
        drawFlakes(fg, s)
      }
      // Нет своего фона у экрана (магазин, гардероб) — хлопьев нет: поверх окна они закрывали бы содержимое.
      if (fireworks) {
        if (t > st.nextBurst) {
          burst(st.sparks, w, h, s.rnd)
          st.nextBurst = t + 900 + s.rnd() * 1500
        }
        stepSparks(st.sparks, dt)
        drawSparks(g, st.sparks)
      }
    },
    currentSceneFpsCap(),
    [scene],
  )

  const flakes = <canvas ref={flakesRef} className="fx-snow fx-flakes" aria-hidden="true" />
  return (
    <>
      {/* Хлопья только в лобби, за плитками и персонажем; на экранах магазина, гардероба и списков их нет — не закрывают персонажа и кнопки (владелец 29.11). */}
      {host ? createPortal(flakes, host) : null}
      {host?.classList.contains('welcome') ? createPortal(<PixelField on look={WELCOME_LOOK} />, host) : null}
      <canvas ref={ref} className="fx-snow" />
    </>
  )
}

/** Препятствия шапки в клетках гирлянды: название по центру, «светофор» macOS, кнопки окна. */
function titlebarBoxes(width: number) {
  const c = GARLAND_CELL
  const title = document.querySelector('.titlebar .tb-center')?.getBoundingClientRect()
  const btns = document.querySelector('.titlebar .tb-btns')?.getBoundingClientRect()
  const mac = !!document.querySelector('.titlebar.mac')
  const vw = width * c
  const t = title && title.width > 0 ? title : { left: vw / 2 - 100, right: vw / 2 + 100 }
  return {
    width,
    title: { left: t.left / c, right: t.right / c },
    leftWall: (mac ? 84 : 14) / c,
    rightWall: (btns && btns.width > 0 ? btns.left - 14 : vw - 14) / c,
    gap: 12,
    target: 62,
  }
}

function Garland() {
  const body = useRef<HTMLCanvasElement>(null)
  const glow = useRef<HTMLCanvasElement>(null)
  const art = useRef<{ key: string; a: GarlandArt | null }>({ key: '', a: null })

  useFrames(
    (t) => {
      const bc = body.current
      const gc = glow.current
      if (!bc || !gc) return
      const width = Math.max(1, Math.floor(window.innerWidth / GARLAND_CELL))
      const boxes = titlebarBoxes(width)
      const key = [width, boxes.title.left, boxes.title.right, boxes.leftWall, boxes.rightWall].map((v) => Math.round(v)).join(',')
      if (art.current.key !== key) {
        const layout = garlandLayout(boxes)
        art.current = { key, a: layout ? buildGarland(layout, width) : null }
        for (const c of [bc, gc]) {
          c.width = width
          c.height = GARLAND_ROWS
          c.style.width = width * GARLAND_CELL + 'px'
          c.style.height = GARLAND_ROWS * GARLAND_CELL + 'px'
        }
      }
      const a = art.current.a
      const bg = bc.getContext('2d')!
      const gg = gc.getContext('2d')!
      bg.clearRect(0, 0, width, GARLAND_ROWS)
      gg.clearRect(0, 0, width, GARLAND_ROWS)
      if (!a) return
      const still = reduced()
      drawGlow(gg, a, t, still)
      bg.drawImage(a.body, 0, 0)
      drawBulbs(bg, a, t, still)
    },
    GARLAND_FPS,
    [],
  )

  return (
    <>
      <canvas ref={glow} className="fx-garland-glow" />
      <canvas ref={body} className="fx-garland" />
    </>
  )
}

/** Новогодняя тема поверх окна (lib/festive): гирлянда, снег (выключатель в настройках), звук. */
export function FestiveLayer() {
  const scene = useFestive(festiveActive)
  const snow = useSnowOn()
  if (!scene) return null
  return (
    <div className="fx-layer" aria-hidden="true">
      <Garland />
      {snow ? <Snow scene={scene} /> : null}
      <FestiveSound />
    </div>
  )
}
