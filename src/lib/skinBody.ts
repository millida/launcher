import { loadMine3d } from './mine3d'
import { textureSource } from './textureSource'
import { drawable } from './drawable'
import { gpuLite, noteContextCreated } from './gpuLite'
import { releaseEngine } from './characterStage'
import { withSnapshotGl, type GlHolder } from './glPool'
import { t } from '../i18n'
import { encodeBitmap } from './shotEncode'

/** Кадр по нейтральной стойке, а снимается поза с отведённой рукой: в 300 точек кисть не помещалась (владелец 25.12.2026). */
export const BODY_W = 384
export const BODY_H = 480

export type BodyModel = 'default' | 'slim' | 'auto-detect'

const cache = new Map<string, string>()
const inflight = new Map<string, Promise<string>>()
let engine: any = null
/** Когда движок не создался. Не навсегда: в WKWebView контекст WebGL не
 *  выдаётся, пока браузер не отберёт чужой, и через пару секунд он есть. Раньше
 *  одна неудача переводила все фигурки до перезапуска в плоский 2D-вид —
 *  «мой скин стоит как партизан» (владелец 24.09.2026). */
let engineFailedAt = 0
const ENGINE_RETRY_MS = 4000
let queue: Promise<unknown> = Promise.resolve()

/** Снимок — 8–12 КБ WebP: держим весь пролистанный каталог, назад он показывается сразу. */
const BODY_CACHE_MAX = 240
/** The shared renderer holds a WebGL context and its buffers; pictures are rendered in bursts, so it is freed between them. */
const ENGINE_IDLE_MS = 20_000
let idleTimer: ReturnType<typeof setTimeout> | null = null

/** Общий контекст снимков (glPool): отдать движок, когда снимает другой. */
const holder: GlHolder = {
  release() {
    if (!engine) return
    const e = engine
    engine = null
    releaseEngine(e)
  },
}

function releaseWhenIdle() {
  if (idleTimer) clearTimeout(idleTimer)
  const tail = queue
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (queue !== tail || !engine) return
    const e = engine
    engine = null
    releaseEngine(e)
  }, ENGINE_IDLE_MS)
}

function enqueue<T>(task: Promise<T>) {
  queue = task.then(
    () => undefined,
    () => undefined,
  )
  void queue.then(releaseWhenIdle)
}

const drop = (key: string) => {
  const was = cache.get(key)
  cache.delete(key)
  if (was?.startsWith('blob:')) URL.revokeObjectURL(was)
}

/** Кадр с холста — в картинку вне главного потока: toDataURL держал его по 160 мс на карточку, и каталог скинов лагал (владелец 24.12.2026). */
async function pictureOf(canvas: HTMLCanvasElement): Promise<string> {
  if (typeof createImageBitmap === 'function') {
    const blob = await encodeBitmap(await createImageBitmap(canvas)).catch(() => null)
    if (blob) return URL.createObjectURL(blob)
  }
  return canvas.toDataURL('image/png')
}

/** Кому снимок ещё нужен. Карточку пролистали — снимать её незачем: очередь из пролистанных держала поток, пока человек уже смотрит другие. */
const wanted = new Map<string, Set<() => boolean>>()
const stillWanted = (key: string) => {
  const asks = wanted.get(key)
  return !asks || [...asks].some((alive) => alive())
}

function remember(key: string, data: string) {
  cache.delete(key)
  cache.set(key, data)
  while (cache.size > BODY_CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    drop(oldest)
  }
}

/** Контекст WebGL отобрали: рисовать им больше нельзя, нужен новый движок. */
function contextLost(e: any): boolean {
  try {
    const gl = e?.renderer?.getContext?.()
    return !!gl && typeof gl.isContextLost === 'function' && gl.isContextLost()
  } catch {
    return false
  }
}

async function ensureEngine(): Promise<any> {
  if (engine && contextLost(engine)) {
    try {
      engine.dispose()
    } catch {}
    engine = null
  }
  if (engine) return engine
  // Лёгкая графика после сбоя видеокарты: превью рисуют плоские заглушки.
  if (gpuLite()) throw new Error(t('лёгкая графика: 3D-превью выключено'))
  if (engineFailedAt && Date.now() - engineFailedAt < ENGINE_RETRY_MS) throw new Error(t('3D-превью недоступно'))
  try {
    const m3d = await loadMine3d()
    const canvas = document.createElement('canvas')
    noteContextCreated()
    engine = new m3d.SkinViewEngine(canvas, {
      idleAnimation: new m3d.CoolPoseAnimation(),
      enableControls: false,
      enableEffects: false,
      autoResize: false,
      transparent: true,
      preserveDrawingBuffer: true,
    })
    engine.setSize(BODY_W, BODY_H)
    // Тень сцены шире снимка: её срезало краем, и под фигурой стоял тёмный квадрат. Тень рисует карточка (.skin-body3d-slot).
    engine.setContactShadowVisible(false)
  } catch (e) {
    engine = null
    engineFailedAt = Date.now()
    throw e
  }
  engineFailedAt = 0
  return engine
}

export const AVATAR_SIZE = 512

const AVATAR_LOOK_Y = 12.2
const AVATAR_DISTANCE = 40
const AVATAR_YAW = -0.4

export function renderAvatar(url: string, model: BodyModel): Promise<string> {
  const task = queue.then(() => withSnapshotGl(holder, async () => {
    const e = await ensureEngine()
    const m3d = await loadMine3d()
    const img = await loadTexture(url)
    await e.setSkin(img)
    if (model !== 'auto-detect') {
      e.setModelType(model === 'slim' ? m3d.SkinModelType.Slim : m3d.SkinModelType.Classic)
    }
    e.clearCape()
    try {
      e.setSize(AVATAR_SIZE, AVATAR_SIZE)
      e.setAnimation(null)
      e.setBodyPartsVisible(false)
      e.setPlayerYaw(AVATAR_YAW)
      e.setLookTargetY(AVATAR_LOOK_Y)
      e.setCameraDistance(AVATAR_DISTANCE)
      e.renderFrame()
      return e.canvas.toDataURL('image/png')
    } finally {
      e.clearShotPreset()
      e.setPlayerYaw(0)
      e.setBodyPartsVisible(true)
      e.setPresentationMode('full')
      e.setAnimation(new m3d.CoolPoseAnimation())
      e.clearCape()
      e.resetCamera()
      e.setSize(BODY_W, BODY_H)
    }
  }))
  enqueue(task)
  return task
}

const TEXTURE_TIMEOUT = 12000

// A stalled texture request must not hold the shared renderer queue hostage.
function loadTexture(url: string): Promise<HTMLImageElement> {
  return textureSource(url).then(
    (src) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        // data:/blob: — свои байты: crossOrigin им не нужен, а blob: в WKWebView
        // с ним не грузится вовсе.
        if (!/^(data|blob):/i.test(src)) img.crossOrigin = 'anonymous'
        const timer = window.setTimeout(() => {
          img.src = ''
          reject(new Error(t('текстура не загрузилась: {url}', { url })))
        }, TEXTURE_TIMEOUT)
        img.onload = () => {
          window.clearTimeout(timer)
          resolve(img)
        }
        img.onerror = () => {
          window.clearTimeout(timer)
          reject(new Error(t('текстура недоступна: {url}', { url })))
        }
        img.src = src
      }).then(async (img) => {
        if (await drawable(img)) return img
        throw new Error(t('текстура недоступна: {url}', { url }))
      }),
  )
}

/** Забыть отрисованные фигурки текстуры: она сменилась, а ключ кеша остался прежним. */
export function forgetSkinBody(url: string): void {
  for (const key of Array.from(cache.keys())) if (key.endsWith('|' + url)) drop(key)
}

/**
 * Фигурка в позе CoolPose. yaw — поворот корпуса: карточки образов ставят
 * фигуры под разными углами, иначе ряд одинаковых силуэтов не различить.
 */
export function renderSkinBody(url: string, model: BodyModel = 'auto-detect', yaw = 0, alive?: () => boolean): Promise<string> {
  const key = model + '|' + (yaw ? yaw.toFixed(2) + '|' : '') + url
  const hit = cache.get(key)
  if (hit) {
    remember(key, hit)
    return Promise.resolve(hit)
  }
  const running = inflight.get(key)
  if (!alive) wanted.delete(key)
  else if (!running) wanted.set(key, new Set([alive]))
  else wanted.get(key)?.add(alive)
  if (running) return running
  const task = loadTexture(url).then((img) => {
    const gpu = queue.then(() => withSnapshotGl(holder, async () => {
      if (!stillWanted(key)) throw new Error('пролистали')
      const e = await ensureEngine()
      const m3d = await loadMine3d()
      await e.setSkin(img)
      if (model !== 'auto-detect') {
        e.setModelType(model === 'slim' ? m3d.SkinModelType.Slim : m3d.SkinModelType.Classic)
      }
      e.clearCape()
      e.setPlayerYaw(yaw)
      e.fitPlayerToFrame({ fillY: 0.86, offsetY: 0 })
      e.renderFrame()
      e.setPlayerYaw(0)
      // Контекст отобрали посреди кадра — картинка пустая, в кеш её не кладём.
      if (contextLost(e)) throw new Error(t('3D-превью потеряло контекст'))
      const data = await pictureOf(e.canvas)
      remember(key, data)
      return data
    }))
    enqueue(gpu)
    return gpu
  })
  inflight.set(key, task)
  const done = () => (inflight.delete(key), wanted.delete(key))
  void task.then(done, done)
  return task
}
