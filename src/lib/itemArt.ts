import { loadMine3d } from './mine3d'
import type { SkinViewEngine } from '../vendor/mine3d'
import { SHOP_LIGHT, cosmeticModel, releaseEngine } from './characterStage'
import { buildCosmetic, cosmeticClock } from './cosmeticModel'
import { DARK_EDGE } from './darkMaterial'
import { loadCosmeticCatalog, type CosmeticItem } from './gameProfile'
import { gpuLite } from './gpuLite'
import { shotQueue } from './shotQueue'
import { textured } from './shotTextures'
import { withSnapshotGl, type GlHolder } from './glPool'
import { screenSettled } from './screenSettle'
import { artKey, artMount, mark, saveArt, type ArtMount } from './itemArtStore'

/*
 * Рендер вещи для карточки магазина (владелец 19.12.2026): объёмная вещь в нашем 3D, один ракурс на тип,
 * свет магазина (SHOP_LIGHT), прозрачный фон — цвет редкости рисует карточка. Одна офскрин-сцена на
 * всех, вещи по одной; вещь снимается сама по себе (крылья, плащи, питомцы), шапки и маски — на
 * голове-манекене, одежда — на сером манекене. Кадр обрезается по габаритам вещи и вписывается в квадрат.
 */

const RENDER = 640
const OUT = 256
/** Длинная сторона снимка главной награды батл-паса. */
const BIG = 512
const PAD = 0.86
/** Светлая кромка тёмной вещи (darkMaterial) в пикселях готовой картинки. */
const EDGE = 2.2
/** Вещь уже этой доли своей высоты стоит к зрителю ребром. */
const NARROW = 0.25
const IDLE_MS = 60_000
const TEXTURE_WAIT_MS = 1500
const SHOWCASE_T = 7.4
const TURN = 0.26
const BACK_TURN = Math.PI - 0.62

/** Кадр тела по типу вещи; вещь потом обрезается по своим габаритам, кадр лишь не должен её резать. */
const FRAME: Record<string, { fillY: number; offsetY: number; yaw: number }> = {
  head: { fillY: 1.15, offsetY: -0.24 - 0.75 * 1.15, yaw: TURN },
  body: { fillY: 0.7, offsetY: 1 - 2 * 0.86 + 0.7, yaw: TURN },
  pet: { fillY: 0.5, offsetY: 1 - 2 * 0.82 + 0.5, yaw: TURN },
  cape: { fillY: 0.72, offsetY: -0.02 - 0.3 * 0.72, yaw: BACK_TURN },
  wings: { fillY: 0.5, offsetY: -0.02 - 0.3 * 0.5, yaw: BACK_TURN },
}
const frameOf = (mount: ArtMount, slot: string) => (mount === 'head' ? FRAME.head! : mount === 'body' ? FRAME.body! : slot === 'PET' ? FRAME.pet! : slot === 'WINGS' ? FRAME.wings! : FRAME.cape!)

/** Крылья — лицом, оба видны поровну; эффект у ног — кадр во весь рост. */
const frontOf = (mount: ArtMount, slot: string) => ({ ...(slot === 'EFFECT' ? FRAME.pet! : frameOf(mount, slot)), yaw: slot === 'WINGS' ? -0.12 : TURN })

const enqueue = shotQueue(screenSettled)

let engine: SkinViewEngine | null = null
let idle = 0

async function getEngine(): Promise<SkinViewEngine | null> {
  window.clearTimeout(idle)
  if (engine && !engine.disposed) {
    const gl = (engine as unknown as { renderer?: { getContext?: () => WebGLRenderingContext } }).renderer?.getContext?.()
    if (!gl?.isContextLost?.()) return engine
    releaseEngine(engine)
    engine = null
  }
  if (gpuLite()) return null
  const m3d = await loadMine3d()
  const canvas = document.createElement('canvas')
  canvas.width = RENDER
  canvas.height = RENDER
  const e = new m3d.SkinViewEngine(canvas, {
    autoResize: false,
    autoDetectModel: false,
    transparent: true,
    enableControls: false,
    enableEffects: false,
    preserveDrawingBuffer: true,
    premultipliedAlpha: true,
  })
  e.applyLightSettings(SHOP_LIGHT)
  e.setContactShadowVisible(false)
  e.setPresentationMode('full')
  e.setSize(RENDER, RENDER)
  engine = e
  return e
}

const holder: GlHolder = {
  release() {
    window.clearTimeout(idle)
    if (engine) releaseEngine(engine)
    engine = null
  },
}

function sleepLater() {
  window.clearTimeout(idle)
  idle = window.setTimeout(() => {
    if (engine) releaseEngine(engine)
    engine = null
  }, IDLE_MS)
}

/** Манекен: «голова» — серый череп без тела, «тело» — серая фигура, «сам по себе» — пустой скин; «тень» — тёмная фигура под разрядами. */
type Dummy = ArtMount | 'shade'
const dummies = new Map<Dummy, string>()
function dummySkin(mount: Dummy): string {
  const hit = dummies.get(mount)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const g = c.getContext('2d')
  if (g && mount !== 'solo') {
    g.fillStyle = mount === 'shade' ? '#2c3340' : '#8b93a0'
    g.fillRect(0, 0, 64, mount === 'head' ? 16 : 64)
  }
  const url = c.toDataURL('image/png')
  dummies.set(mount, url)
  return url
}
const dressedWith = new WeakMap<SkinViewEngine, Dummy>()

let catalogAsked: Promise<CosmeticItem[]> | null = null
function catalogItems(): Promise<CosmeticItem[]> {
  if (!catalogAsked)
    catalogAsked = loadCosmeticCatalog()
      .then((c) => c.items || [])
      .catch(() => {
        catalogAsked = null
        return []
      })
  return catalogAsked
}

/** Вещь каталога по коду карточки: «КОД~расцветка» — базовая вещь и её расцветка. */
function resolve(catalog: CosmeticItem[], code: string): { item: CosmeticItem; variant?: NonNullable<CosmeticItem['variants']>[number] } | null {
  const [base, tint] = code.split('~')
  const item = catalog.find((c) => c.id === code) ?? catalog.find((c) => c.id === base) ?? catalog.find((c) => c.id.startsWith(base + '~'))
  if (!item) return null
  const list = item.variants ?? []
  const variant = (tint ? list.find((v) => v.code === code || v.name === tint) : undefined) ?? list[0]
  return { item, variant }
}

async function texturesReady(e: SkinViewEngine): Promise<void> {
  const until = performance.now() + TEXTURE_WAIT_MS
  const scene = (e as unknown as { scene?: import('three').Object3D }).scene
  while (scene && performance.now() < until) {
    if (textured(scene)) return
    await new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r(null)) : setTimeout(r, 16)))
  }
}

type Box = { x: number; y: number; w: number; h: number }

/** Габариты вещи по непрозрачным пикселям кадра. */
function boxOf(src: HTMLCanvasElement): Box | null {
  const w = src.width
  const h = src.height
  const probe = document.createElement('canvas')
  probe.width = w
  probe.height = h
  const g = probe.getContext('2d', { willReadFrequently: true })
  if (!g) return null
  g.drawImage(src, 0, 0)
  const data = g.getImageData(0, 0, w, h).data
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3]! > 12) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return x1 < x0 || y1 < y0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

const scaleOf = (box: Box) => (OUT * PAD) / Math.max(box.w, box.h)
const cut = (box: Box, side: number) => box.x < 2 || box.y < 2 || box.x + box.w > side - 2 || box.y + box.h > side - 2

/** Обрезка по габаритам и вписывание в квадрат OUT: один отступ у всех вещей. */
export function fitted(src: HTMLCanvasElement): HTMLCanvasElement | null {
  const box = boxOf(src)
  if (!box) return null
  const k = scaleOf(box)
  const out = document.createElement('canvas')
  out.width = OUT
  out.height = OUT
  const o = out.getContext('2d')
  if (!o) return null
  o.imageSmoothingEnabled = true
  o.imageSmoothingQuality = 'high'
  o.drawImage(src, box.x, box.y, box.w, box.h, Math.round((OUT - box.w * k) / 2), Math.round((OUT - box.h * k) / 2), Math.round(box.w * k), Math.round(box.h * k))
  return out
}

/** Вещь ровно по своим краям, без полей: в клетке её ставит object-fit. */
function tight(src: HTMLCanvasElement): HTMLCanvasElement | null {
  const box = boxOf(src)
  if (!box) return null
  const k = Math.min(1, BIG / Math.max(box.w, box.h))
  const out = document.createElement('canvas')
  out.width = Math.round(box.w * k)
  out.height = Math.round(box.h * k)
  const o = out.getContext('2d')
  if (!o) return null
  o.imageSmoothingQuality = 'high'
  o.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height)
  return out
}

type Shot = { blob: Blob; partial: boolean }

type Node3 = import('three').Object3D
/** Что скрыто у тела на время снимка: вернуть ровно это, а не «всё видимым» (часть слоёв скина скрыта намеренно). */
const hidden: Node3[] = []

function restoreBody() {
  for (const n of hidden) n.visible = true
  hidden.length = 0
}

/**
 * Тело игрока в кадр не идёт: прозрачный скин движок рисует чёрным, поэтому скрываем сетки тела.
 * Голова-манекен остаётся у шапок и масок; сетки самих вещей не трогаем. Кадр меряется до этого
 * (по скрытому телу границ нет).
 */
function hideBody(e: SkinViewEngine, mount: ArtMount, pieces: { object: Node3 }[]) {
  const scene = (e as unknown as { scene?: Node3 }).scene
  const skin = (scene?.getObjectByName('player') as unknown as { skin?: Node3 & { head?: Node3 } } | undefined)?.skin
  if (!skin || mount === 'body') return
  const keep = new Set<Node3>()
  for (const p of pieces) p.object.traverse((n) => keep.add(n))
  const head = mount === 'head' ? skin.head : undefined
  const inHead = (n: Node3) => {
    for (let t: Node3 | null = n; t; t = t.parent) if (t === head) return true
    return false
  }
  skin.traverse((n) => {
    if (!(n as { isMesh?: boolean }).isMesh || !n.visible || keep.has(n) || (head && inHead(n))) return
    n.visible = false
    hidden.push(n)
  })
}

type Camera = import('three').PerspectiveCamera
const cameraOf = (e: SkinViewEngine) => (e as unknown as { camera?: Camera }).camera

/** Мелкая вещь (глаза, браслет) занимает угол кадра: снимок растянул бы два десятка точек. Камера смотрит только на неё. */
function zoom(e: SkinViewEngine, draw: () => void) {
  const box = boxOf(e.canvas)
  const side = e.canvas.width
  if (!box) return
  const s = Math.max(box.w, box.h) / PAD
  cameraOf(e)?.setViewOffset(side, side, box.x + box.w / 2 - s / 2, box.y + box.h / 2 - s / 2, s, s)
  draw()
}

/**
 * Снимки пачки картинок (scripts/item-art-pack.mjs) вместо негодного превью каталога. `bare` — вещь одна, без манекена;
 * `shade` — на тёмной фигуре: разряды молнии сами по себе — обрывки, а на теле видно, что это костюм.
 */
/** `front` — главная награда батл-паса: вещь одна, крупно и лицом (у крыльев светлая сторона спереди). */
export type ShotKind = 'card' | 'bare' | 'shade' | 'front'

async function shoot(code: string, kind: ShotKind = 'card'): Promise<Shot | null> {
  mark('shoot')
  const [e, catalog] = await Promise.all([getEngine(), catalogItems()])
  mark('engine+catalog')
  if (!e) return null
  try {
    const hit = resolve(catalog, code)
    const item = hit?.item
    const place = item ? artMount(item.slot) ?? (kind === 'front' ? 'solo' : null) : null
    if (!hit || !item || !item.model || !place) return null
    const mount = kind === 'bare' || kind === 'front' ? 'solo' : kind === 'shade' ? 'body' : place
    const dummy: Dummy = kind === 'shade' ? 'shade' : mount
    const texture = hit.variant?.texture ?? item.texture
    if (!texture) return null
    const m3d = await loadMine3d()
    if (dressedWith.get(e) !== dummy) {
      dressedWith.delete(e)
      e.setModelType(m3d.SkinModelType.Classic)
      await e.setSkin(dummySkin(dummy))
      dressedWith.set(e, dummy)
    }
    restoreBody()
    e.clearCape()
    e.clearCosmetics()
    void e.setPartner(null)
    mark('dressed')
    const file = await cosmeticModel(item.model)
    mark('model')
    if (!file || !file.geometry) return null
    const pieces = buildCosmetic(file.geometry, texture, item.slot, file.animations, item.animation, undefined, undefined, hit.variant?.emissive ?? item.emissive)
    if (!pieces.length) return null
    for (const piece of pieces) e.attachCosmetic(piece.anchor, piece.object)
    await texturesReady(e)
    mark('textures')
    const partial = !pieces.every((p) => textured(p.object))
    const frame = kind === 'front' ? frontOf(place, item.slot) : frameOf(place, item.slot)
    e.setSize(RENDER, RENDER)
    const pose = m3d.createSkinAnimation('idle')
    e.setAnimation(pose)
    pose.progress = SHOWCASE_T
    e.setPlayerYaw(frame.yaw)
    await e.compileAsync()
    mark('compiled')
    try {
      // Эффект в нулевой миг ещё не вырос: главную награду снимаем в середине его хода.
      cosmeticClock.now = () => (kind === 'front' && item.slot === 'EFFECT' ? 1.5 : 0)
      cosmeticClock.still = true
      const draw = () => {
        // Позу всей вещи ставит одна кость-хозяин (как в снимках набора): по куску на каждую ставила части вразнос.
        pieces[0]!.pose()
        e.renderFrame()
        pieces[0]!.pose()
        e.renderFrame()
      }
      // Вещь шире кадра снимается заново мельче: обрезанный край на карточке хуже мягкого.
      for (const shrink of [1, 0.62, 0.4]) {
        restoreBody()
        e.fitPlayerToFrame({ fillY: frame.fillY * shrink, offsetY: frame.offsetY * shrink })
        hideBody(e, mount, pieces)
        draw()
        const seen = mount === 'solo' || kind === 'shade' ? boxOf(e.canvas) : null
        if (!seen || !cut(seen, e.canvas.width)) break
      }
      // Хвост и знамя с этого ракурса — ребром, полоска в несколько точек: тогда вещь разворачивается к зрителю.
      const flat = mount === 'solo' && kind !== 'front' ? boxOf(e.canvas) : null
      if (flat && Math.min(flat.w, flat.h) < Math.max(flat.w, flat.h) * NARROW) {
        e.setPlayerYaw(frame.yaw + 1)
        draw()
        const turned = boxOf(e.canvas)
        if (!turned || cut(turned, e.canvas.width) || Math.min(turned.w, turned.h) <= Math.min(flat.w, flat.h)) {
          e.setPlayerYaw(frame.yaw)
          draw()
        }
      }
      if (kind !== 'card') zoom(e, draw)
      // Кадр обрежут и растянут по габаритам вещи: кромка тёмной вещи берётся с поправкой, чтобы у всех вышла одной толщины.
      const box = pieces.some((p) => p.object.getObjectByName(DARK_EDGE)) ? boxOf(e.canvas) : null
      if (box) {
        e.canvas.dataset.edge = String((EDGE * RENDER) / (scaleOf(box) * e.canvas.width))
        e.renderFrame()
        delete e.canvas.dataset.edge
      }
    } finally {
      cosmeticClock.now = null
      cosmeticClock.still = false
      if (kind !== 'card') cameraOf(e)?.clearViewOffset()
    }
    const out = kind === 'front' ? tight(e.canvas) : fitted(e.canvas)
    if (!out) return null
    const blob = await new Promise<Blob | null>((ok) => out.toBlob((b) => ok(b), 'image/png'))
    return blob ? { blob, partial } : null
  } finally {
    restoreBody()
    e.clearCosmetics()
    sleepLater()
  }
}

/** Рендер вещи в очереди: видимые карточки первыми, снимок хранится на диске. Адрес картинки или null. */
export async function renderItemArt(code: string): Promise<string | null> {
  mark('render-req')
  const shot = await enqueue(artKey(code), () => withSnapshotGl(holder, () => shoot(code)))
  mark('shot-done')
  if (!shot) return null
  // Картинка, что не доехала, в кэш не идёт: в следующий заход вещь снимется целой.
  if (!shot.partial) saveArt(artKey(code), shot.blob)
  return URL.createObjectURL(shot.blob)
}

/** Снимок вещи без манекена для пачки картинок; в кэш карточек не идёт. */
export async function renderPackArt(code: string, kind: ShotKind): Promise<string | null> {
  const shot = await enqueue('pack:' + kind + ':' + code, () => withSnapshotGl(holder, () => shoot(code, kind)))
  return shot && !shot.partial ? URL.createObjectURL(shot.blob) : null
}

/** Прогрев: каталог и сцена готовы к первому снимку (после того как экран осел). */
export async function warmItemArt(): Promise<void> {
  await screenSettled()
  await Promise.all([getEngine(), catalogItems()]).catch(() => null)
  sleepLater()
}
