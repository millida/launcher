import { useEffect, useRef } from 'react'
import type { EffectKind } from '../effectsData'
import { usePlayerSkin } from '../ShopStage'
import { defaultFigure, loadFigure } from './fxFigure'
import { addSlot, hoverSlot, refreshSlot, removeSlot } from './fxPlayer'
import { sceneFor } from './fxScenes'

/**
 * Живое превью эффекта: холст 100×100 (аура и след — 64×64 вокруг игрока), растянутый без сглаживания. Петля идёт, пока
 * холст виден; в лёгком режиме и при «меньше движения» — самый эффектный кадр.
 * Наведение на карточку (`[data-fx-hover]`) проигрывает петлю сначала.
 */
export function FxCanvas({ kind, style, big = false }: { kind: EffectKind; style: string; big?: boolean }) {
  const lo = useRef<HTMLCanvasElement>(null)
  const hi = useRef<HTMLCanvasElement>(null)
  const scene = sceneFor(kind, style)
  const skin = usePlayerSkin()
  const own = scene.own ? skin : null
  const url = own?.url ?? ''
  const slim = !!own?.slim

  useEffect(() => {
    const cv = lo.current
    // холст 64–100 px из сотен fillRect: в памяти дешевле, чем командами в процесс видеокарты (замер 01.12: GPU 25 % → см. PR)
    const g = cv?.getContext('2d', { willReadFrequently: true })
    if (!cv || !g) return
    const hg = scene.text ? (hi.current?.getContext('2d') ?? null) : null
    const view = scene.view
    let fig = defaultFigure()
    let alive = true
    const slot = addSlot(cv, big, scene.loop, scene.peak, (t, now) => {
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'
      g.imageSmoothingEnabled = false
      g.clearRect(0, 0, view.size, view.size)
      g.setTransform(1, 0, 0, 1, -view.x, -view.y)
      scene.draw({ g, hi: hg, t, now, fig })
    })
    if (url)
      loadFigure(url, slim)
        .then((f) => {
          if (!alive) return
          fig = f
          refreshSlot(slot)
        })
        .catch(() => {})
    const host = big ? null : (cv.closest('[data-fx-hover]') ?? cv.parentElement)
    const enter = () => hoverSlot(slot, true)
    const leave = () => hoverSlot(slot, false)
    host?.addEventListener('pointerenter', enter)
    host?.addEventListener('pointerleave', leave)
    host?.addEventListener('focusin', enter)
    host?.addEventListener('focusout', leave)
    return () => {
      alive = false
      removeSlot(cv)
      host?.removeEventListener('pointerenter', enter)
      host?.removeEventListener('pointerleave', leave)
      host?.removeEventListener('focusin', enter)
      host?.removeEventListener('focusout', leave)
    }
  }, [scene, big, url, slim])

  const hiSize = big ? 768 : 384
  return (
    <>
      <canvas ref={lo} className="fx-canvas" width={scene.view.size} height={scene.view.size} aria-hidden="true" />
      {scene.text ? <canvas ref={hi} className="fx-canvas fx-text" width={hiSize} height={hiSize} aria-hidden="true" /> : null}
    </>
  )
}
