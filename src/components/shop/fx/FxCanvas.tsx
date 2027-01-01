import { useEffect, useRef } from 'react'
import type { EffectKind } from '../effectsData'
import { usePlayerSkin } from '../ShopStage'
import { defaultFigure, loadFigure } from './fxFigure'
import { addSlot, hoverSlot, refreshSlot, removeSlot } from './fxPlayer'
import { sceneFor } from './fxScenes'
import { KillFilm, killFilmed } from './KillFilm'

/**
 * Петля карточки без пустого хвоста: после убийства сцена до секунды стоит пустой, и в ленте это выглядит карточкой
 * без картинки (23.12.2026). Конец петли — последний кадр, где ещё есть что показать; считается один раз на эффект.
 */
const loops = new Map<string, number>()
function fullLoop(key: string, loop: number, size: number, g: CanvasRenderingContext2D, draw: (t: number, now: number) => void): number {
  const known = loops.get(key)
  if (known) return known
  let end = loop
  for (const step = loop / 24; end > loop / 3; end -= step) {
    draw(end - 1, 0)
    const px = g.getImageData(0, 0, size, size).data
    let solid = 0
    for (let i = 3; i < px.length; i += 4) if (px[i]! > 120) solid++
    if (solid >= 60) break
  }
  loops.set(key, end)
  return end
}

/**
 * Живое превью эффекта: холст 100×100 (аура и след — 64×64 вокруг игрока), растянутый без сглаживания. Петля идёт, пока
 * холст виден; в лёгком режиме и при «меньше движения» — самый эффектный кадр.
 * Наведение на карточку (`[data-fx-hover]`) проигрывает петлю сначала.
 */
interface Props {
  kind: EffectKind
  style: string
  big?: boolean
  bare?: boolean
}

export function FxCanvas(p: Props) {
  const drawn = <FxDrawn {...p} />
  return p.kind === 'kill_effect' && killFilmed(p.style) ? <KillFilm key={p.style} style={p.style} big={!!p.big} fallback={drawn} /> : drawn
}

function FxDrawn({ kind, style, big = false, bare = false }: Props) {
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
    let fig = bare ? { ...defaultFigure(), blank: true } : defaultFigure()
    let alive = true
    const draw = (t: number, now: number) => {
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'
      g.imageSmoothingEnabled = false
      g.clearRect(0, 0, view.size, view.size)
      g.setTransform(1, 0, 0, 1, -view.x, -view.y)
      scene.draw({ g, hi: hg, t, now, fig })
    }
    const slot = addSlot(cv, big, big || !scene.loop ? scene.loop : fullLoop(kind + ':' + style, scene.loop, view.size, g, draw), scene.peak, draw, big && kind === 'kill_effect')
    if (url && !bare)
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
  }, [scene, kind, style, big, url, slim, bare])

  const hiSize = big ? 768 : 384
  return (
    <>
      <canvas ref={lo} className="fx-canvas" width={scene.view.size} height={scene.view.size} aria-hidden="true" />
      {scene.text ? <canvas ref={hi} className="fx-canvas fx-text" width={hiSize} height={hiSize} aria-hidden="true" /> : null}
    </>
  )
}
