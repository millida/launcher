import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { liteOn } from '../../lib/liteMode'
import '../../styles/pixel/festive.css'
import { currentDeviceTier } from '../../lib/deviceTier'
import { festiveActive, useFestive, type FestiveScene } from '../../lib/festiveStore'
import { useSnowOn } from '../../lib/festiveSnow'
import { backdropLive, onRenderGate } from '../../lib/renderGate'
import { onStrain, strained } from '../../lib/strain'
import { useUi } from '../../state/ui'
import { liveInterval } from '../../lib/liveInterval'
import { cancelBeat, requestBeat } from '../../lib/beat'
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
/** Размер холста спрашиваем не каждый кадр: вопрос заставляет браузер считать вёрстку всего окна. */
const SIZE_MS = 500
/** Drift redraws at most this often. */
const DRIFT_MS = 200

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Общий цикл кадров слоя: такт 30 в секунду вместе с героем и волной (lib/beat), пауза в трее, пока поверх идёт игра (renderGate)
 * и пока окно не в фокусе; «меньше движения» — один кадр.
 */
function useFrames(draw: (t: number, dt: number) => void, deps: unknown[]) {
  useEffect(() => {
    const still = reduced()
    let raf = 0
    let last = 0
    let blurred = false
    const tick = (t: number) => {
      raf = requestBeat(tick)
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0
      last = t
      draw(t, dt)
    }
    const start = () => {
      if (raf || still || blurred || strained() || !backdropLive()) return
      last = 0
      raf = requestBeat(tick)
    }
    const stop = () => {
      cancelBeat(raf)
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
    const off = onRenderGate(() => (backdropLive() ? start() : stop()))
    const offStrain = onStrain((on) => (on ? stop() : start()))
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    window.addEventListener('resize', onResize)
    return () => {
      off()
      offStrain()
      stop()
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('resize', onResize)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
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
  const screen = useUi((st) => st.screen)
  useEffect(() => {
    // Заставка запуска перекрывает лобби — пока она есть, хлопья идут за её карточкой.
    const look = () => {
      // Лобби на других экранах остаётся в документе скрытым (motion/Keep) — снега там не рисуем. Экран знает стор:
      // спросить об этом вёрстку (offsetParent) значило считать её посреди открытия экрана, 25 мс на слабом ПК.
      setHost(document.querySelector('.welcome') ?? (screen === 'play' ? document.querySelector('.hero-live') : null))
    }
    look()
    return liveInterval(look, 500)
  }, [screen])
  const state = useRef<{ s: Snowfall | null; drifts: HTMLCanvasElement | null; sparks: Spark[]; nextBurst: number; measured: number; driftAt: number; sizedAt: number; w: number; h: number }>({
    s: null,
    drifts: null,
    sparks: [],
    nextBurst: 0,
    measured: 0,
    driftAt: -Infinity,
    sizedAt: -Infinity,
    w: 1,
    h: 1,
  })
  useEffect(() => {
    const again = () => void (state.current.sizedAt = -Infinity)
    window.addEventListener('resize', again)
    return () => window.removeEventListener('resize', again)
  }, [])

  const inLobby = !!host
  useFrames(
    (t, dt) => {
      const canvas = ref.current
      const g = canvas?.getContext('2d')
      if (!canvas || !g) return
      const st = state.current
      if (!dt || t - st.sizedAt >= SIZE_MS) {
        st.w = Math.max(1, Math.floor(canvas.clientWidth / SNOW_CELL))
        st.h = Math.max(1, Math.floor(canvas.clientHeight / SNOW_CELL))
        st.sizedAt = t
      }
      const { w, h } = st
      if (!st.s || st.s.w !== w || st.s.h !== h) {
        canvas.width = w
        canvas.height = h
        const tier = currentDeviceTier()
        st.s = makeSnowfall(w, h, (tier === 'low' ? 0.55 : tier === 'mid' ? 0.8 : 1) * (liteOn() ? 0.45 : 1) * (inLobby ? 0.5 : 1))
        setSurfaces(st.s, measureSurfaces())
        st.drifts = document.createElement('canvas')
        st.drifts.width = w
        st.drifts.height = h
        st.driftAt = -Infinity
      }
      const s = st.s
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        st.driftAt = -Infinity
        s.dirty = true
      }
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
        if (st.drifts && inLobby) g.drawImage(st.drifts, 0, 0)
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
    [scene, inLobby],
  )

  const flakes = <canvas ref={flakesRef} className="fx-snow fx-flakes" aria-hidden="true" />
  return (
    <>
      {/* Хлопья только в лобби, за плитками и персонажем; на экранах магазина, гардероба и списков их нет — не закрывают персонажа и кнопки (владелец 29.11). */}
      {host ? createPortal(flakes, host) : null}
      {host?.classList.contains('welcome') ? createPortal(<PixelField on look={WELCOME_LOOK} />, host) : null}
      {/* Сугроб — в сцене лобби, за доком и плитками. На других экранах поверх окна остаётся только салют. */}
      {host ? createPortal(<canvas ref={ref} className="fx-snow fx-drift" aria-hidden="true" />, host.classList.contains('welcome') ? host : host.parentElement!) : scene === 'newyear' ? <canvas ref={ref} className="fx-snow" /> : null}
    </>
  )
}

/** Новогодняя тема поверх окна (lib/festive): снег (выключатель в настройках), звук. */
export function FestiveLayer() {
  const scene = useFestive(festiveActive)
  const snow = useSnowOn()
  if (!scene) return null
  return (
    <div className="fx-layer" aria-hidden="true">
      {/* Гирлянды в шапке нет: владельцу «очень стрёмная» (18.12.2026). */}
      {snow ? <Snow scene={scene} /> : null}
      <FestiveSound />
    </div>
  )
}
