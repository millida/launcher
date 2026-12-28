import { WebGLRenderer, type Camera, type Material, type Scene } from 'three'
import { requestSceneryFrame } from '../../lib/renderGate'
import { noteContextCreated, noteContextLost } from '../../lib/gpuLite'
import { trackSharedParts } from '../../vendor/mine3d/core/shared-parts'

/**
 * Один WebGL-контекст на все 3D-сундуки (06.10.2026). Раньше каждый сундук
 * заводил свой WebGLRenderer: в магазине их десяток (ящики, бонусы, пропуск),
 * вместе с лобби, снимками и соседними вкладками браузер упирался в предел
 * контекстов и отбирал самый старый — персонаж лобби пропадал.
 *
 * Теперь сундуки рисуются по очереди в один невидимый холст и копируются в
 * свои 2D-холсты (drawImage сразу после кадра). Контекст живёт, пока есть
 * хотя бы один сундук, и отдаётся через минуту после последнего.
 */

/** A fresh context recompiles every chest shader, so an emptied shelf keeps it for a minute. */
const IDLE_DROP_MS = 60_000

/** `true` — the chest is being opened: a scrolled feed must not hold it. */
type Tick = (now: number) => boolean
const tickers = new Set<Tick>()
let loopRaf = 0

function loop(now: number) {
  loopRaf = 0
  let plays = false
  for (const tick of [...tickers]) plays = tick(now) || plays
  if (tickers.size && !loopRaf) loopRaf = plays ? requestAnimationFrame(loop) : requestSceneryFrame(loop)
}

/** One animation loop for every chest on screen instead of one per chest. While a feed scrolls the resting chests stand still. */
export function onChestFrame(tick: Tick): () => void {
  tickers.add(tick)
  if (!loopRaf) loopRaf = requestSceneryFrame(loop)
  return () => {
    tickers.delete(tick)
    if (!tickers.size && loopRaf) {
      cancelAnimationFrame(loopRaf)
      loopRaf = 0
    }
  }
}

type Shared = { r: WebGLRenderer; canvas: HTMLCanvasElement; w: number; h: number; onLost: (e: Event) => void; letGo: () => void }
let shared: Shared | null = null
let users = 0
let idle = 0
const lostSubs = new Set<() => void>()

function drop() {
  if (!shared) return
  const s = shared
  shared = null
  s.canvas.removeEventListener('webglcontextlost', s.onLost)
  try {
    // The beams and the glow outlive the context (chestScene, effects): without this they would keep it alive.
    s.letGo()
    s.r.dispose()
    s.r.forceContextLoss()
  } catch {}
}

/** Outside `release` on purpose: a timer made in there would hold the last chest, and the shop page around it, for a minute. */
const dropIfIdle = () => void (!users && drop())

function get(): Shared | null {
  if (shared) return shared
  try {
    noteContextCreated()
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    const r = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: true })
    r.debug.checkShaderErrors = false
    r.setPixelRatio(1)
    r.setClearColor(0x000000, 0)
    const onLost = (e: Event) => {
      e.preventDefault()
      noteContextLost()
      drop()
      for (const f of [...lostSubs]) f()
    }
    canvas.addEventListener('webglcontextlost', onLost)
    shared = { r, canvas, w: 2, h: 2, onLost, letGo: trackSharedParts(r) }
    return shared
  } catch {
    return null
  }
}

/** The shaders of a scene that are still being built; a driver that never answers does not hold the chest longer than this. */
const BUILD_WAIT_MS = 2500
const programReady = (r: WebGLRenderer, m: Material) => {
  const p = (r.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram
  return !p || p.isReady()
}

export interface ChestGl {
  /** Builds the shaders of the scene in the background. `false` — not there yet, ask on the next frame: a draw would stop the window until they are. */
  ready(scene: Scene, camera: Camera): boolean
  /** Нарисовать сцену в холст сундука размером w×h пикселей. */
  draw(scene: Scene, camera: Camera, target: CanvasRenderingContext2D, w: number, h: number): void
  release(): void
}

export function acquireChestGl(onLost: () => void): ChestGl | null {
  window.clearTimeout(idle)
  const s0 = get()
  if (!s0) return null
  users++
  lostSubs.add(onLost)
  let done = false
  let building: { r: WebGLRenderer; left: Set<Material>; until: number } | null = null
  return {
    ready(scene, camera) {
      const s = shared
      if (!s) return true
      if (building?.r !== s.r) building = { r: s.r, left: s.r.compile(scene, camera), until: performance.now() + BUILD_WAIT_MS }
      for (const m of building.left) if (programReady(s.r, m)) building.left.delete(m)
      return !building.left.size || performance.now() > building.until
    },
    draw(scene, camera, target, w, h) {
      const s = shared
      if (!s || w < 1 || h < 1) return
      // Общий холст только растёт: смена размера сбрасывает буфер кадра.
      if (w > s.w || h > s.h) {
        s.w = Math.max(s.w, w)
        s.h = Math.max(s.h, h)
        s.r.setSize(s.w, s.h, false)
      }
      s.r.setViewport(0, 0, w, h)
      s.r.setScissor(0, 0, w, h)
      s.r.setScissorTest(true)
      s.r.render(scene, camera)
      // Начало координат WebGL — снизу слева: кадр лежит в нижней части холста.
      target.clearRect(0, 0, w, h)
      target.drawImage(s.canvas, 0, s.h - h, w, h, 0, 0, w, h)
    },
    release() {
      if (done) return
      done = true
      lostSubs.delete(onLost)
      users = Math.max(0, users - 1)
      if (!users) {
        window.clearTimeout(idle)
        idle = window.setTimeout(dropIfIdle, IDLE_DROP_MS)
      }
    },
  }
}
