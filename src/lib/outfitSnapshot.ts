import { loadMine3d } from './mine3d'
import type { SkinViewEngine } from '../vendor/mine3d'
import { SHOP_LIGHT, cosmeticModel, releaseEngine } from './characterStage'
import { ATLAS_FPS, buildCosmetic, cosmeticClock, pickClip } from './cosmeticModel'
import { readAnimations } from './cosmeticAnimation'
import { CosmeticEmote, emoteClip } from './cosmeticEmote'
import { duoPair, showPartner } from './duoPreview'
import { emoteSequence, type EmoteSequence } from './emoteSequence'
import { maskUrls, pieceCover } from './cosmeticCover'
import { maskedSkin } from './maskedSkin'
import { textureSource } from './textureSource'
import { loadCosmeticCatalog, type CosmeticItem } from './gameProfile'
import { wearParticles, type ParticleShow } from './cosmeticParticles'
import { hasParticles, particlesOf, showcaseFrame } from './cosmeticParticleData'
import { gpuLite } from './gpuLite'
import { forgetWants, shotQueue, wantShot } from './shotQueue'
import { textured } from './shotTextures'
import { withSnapshotGl, type GlHolder } from './glPool'
import { screenSettled } from './screenSettle'
import { localCosmetic } from './localCosmetics'
import { shopFill } from './shopFrame'
import { SHOT_FEET, HERO_FEET, HERO_FILL, HERO_H, HERO_YAW, SHOT_H, SHOT_W, focusOf, loopHeight, shotAspect, type ShotFocus } from './outfitShotMeta'
import { fromStored, fullShotKey, saveShot, shotCache, storedShot, type OutfitShot, type StoredShot } from './outfitShotStore'
import { encodeFrame, encodeStrip } from './shotEncode'

export { SHOT_H, SHOT_W, focusOf, shotAspect }
export type { ShotFocus, OutfitShot }
export { shotKey } from './outfitShotStore'

/**
 * Снимки «ты в наборе» для карточек магазина (ТЗ v3, 06.10.2026). Живая 3D-сцена
 * на каждую карточку не поместится (контекстов WebGL у вебвью мало), а плоская
 * фигурка с приклеенными превью давала цветные пятна на руках. Поэтому один
 * невидимый движок по очереди надевает на скин игрока каждый набор и снимает
 * кадр в PNG; снимки живут в памяти до конца сеанса.
 *
 * `dressed` — сколько вещей реально встало на фигуру: 0 значит, что 3D не
 * получилось (модели не пришли) — карточка показывает плоское превью вещи,
 * а не голого персонажа.
 */
/**
 * Размер кадра — ровно как показ в карточке (3:4, CSS-пиксели): движок сам
 * рендерит с запасом плотности экрана, и картинка не пережимается браузером.
 */
/** Тот же поворот три четверти, что у живой сцены. */
export const SHOP_YAW = 0.26
const HERO_LIGHT = { ...SHOP_LIGHT, ambientIntensity: 0.78 }
/** Кадр снимка: ноги у нижнего края (там подиум задника), герой крупный; не входит шляпа или крылья — мельче, но не ниже SHOT_LEAST. */
export const SHOT_FRAME = shotFrame(0.8)
const SHOT_LEAST = 0.66
function shotFrame(fillY: number) {
  return { fillY, offsetY: 1 - 2 * SHOT_FEET + fillY }
}

/**
 * Кадр по месту вещи (витрина дня): вещь занимает около половины плитки.
 * fillY — доля высоты кадра под всё тело (больше 1 — крупный план части),
 * offsetY — где центр тела (в полукадрах); голова на 0.75·fillY выше центра,
 * грудь на 0.375·fillY, ноги на 0.625·fillY ниже.
 */
const FOCUS: Record<ShotFocus, { fillY: number; offsetY: number; yaw: number }> = {
  full: { ...SHOT_FRAME, yaw: SHOP_YAW },
  body: { fillY: 0.7, offsetY: 1 - 2 * 0.86 + 0.7, yaw: SHOP_YAW },
  head: { fillY: 1.15, offsetY: -0.24 - 0.75 * 1.15, yaw: SHOP_YAW },
  upper: { fillY: 1.0, offsetY: -0.05 - 0.375 * 1.0, yaw: SHOP_YAW },
  legs: { fillY: 1.0, offsetY: 0.3, yaw: SHOP_YAW },
  back: { fillY: 0.72, offsetY: -0.02 - 0.3 * 0.72, yaw: Math.PI - 0.62 },
  // Крылья шире плеч в разы: тело мельче, чтобы размах целиком лёг в рамку плитки.
  wide: { fillY: 0.5, offsetY: -0.02 - 0.3 * 0.5, yaw: Math.PI - 0.62 },
  winged: { ...SHOT_FRAME, yaw: SHOP_YAW },
  brim: { ...SHOT_FRAME, yaw: SHOP_YAW },
  hero: { fillY: HERO_FILL, offsetY: 1 - 2 * HERO_FEET + HERO_FILL, yaw: HERO_YAW },
}

/** Размах крыльев и поля шляпы на узкой карточке: чем она уже, тем мельче фигура, чтобы вещь поместилась целиком. */
const SPAN: Partial<Record<ShotFocus, number>> = { winged: 0.52, brim: 0.98 }
/** Выше этой доли кадра фигура не растёт, как бы широка ни была карточка. */
const TOP_FILL = 0.62
/** Рост образа в ростах фигуры: шляпа с крыльями — «Звёздный водоворот» с шаром над ней. По нему образ встаёт по центру карточки. */
const TALL: Partial<Record<ShotFocus, number>> = { winged: 1.7, brim: 1.36 }
/** Доля высоты кадра под образ целиком, остальное — поля. */
const ROOM = 0.94
function frameOf(focus: ShotFocus, aspect: number) {
  const k = SPAN[focus]
  if (!k) return FOCUS[focus]
  const tall = TALL[focus] ?? 1
  const fillY = Math.min(TOP_FILL, aspect * k, ROOM / tall)
  const feet = 0.5 + (fillY * tall) / 2
  return { ...FOCUS[focus], fillY, offsetY: 1 - 2 * feet + fillY }
}

/** Навести кадр: образ целиком снимаем с запасом под его вещи, крупные планы — как заданы. */
function aim(e: SkinViewEngine, focus: ShotFocus, frame: { fillY: number; offsetY: number }): void {
  const r = e.fitPlayerToFrame({ fillY: frame.fillY, offsetY: frame.offsetY, alone: focus === 'full' })
  if (focus !== 'full' || !r) return
  const fill = shopFill(r.outfit, frame.fillY, frame.fillY, SHOT_LEAST)
  if (fill < frame.fillY - 0.004) e.fitPlayerToFrame({ ...shotFrame(fill), alone: true })
}

type Shot = StoredShot & { partial: boolean; moving?: boolean }

const enqueue = shotQueue(screenSettled)

let engine: SkinViewEngine | null = null
let idle = 0
/** Без новых снимков минуту — движок отдаёт контекст WebGL. Короче нельзя:
 *  новый контекст заново компилирует шейдеры, и возврат в магазин подвисал. */
const IDLE_MS = 60_000
/** Сколько ждать картинки вещей перед кадром: пришедшие грузятся за 0,1–0,3 с,
 *  а битая не придёт и за 4 — дольше ждать значит держать очередь наборов. */
const TEXTURE_WAIT_MS = 1500

/**
 * Пропорции кадра (ширина/высота) — те же, что у плитки: иначе браузер
 * растягивал снимок 3:4 в квадрат, и персонаж с крыльями выходил сплюснутым.
 * Округляем до 0,05, чтобы соседние плитки делили кэш.
 */

export function outfitShot(
  skin: string,
  slim: boolean,
  codes: readonly string[],
  focus: ShotFocus = 'full',
  aspect = SHOT_W / SHOT_H,
  /** Плитка снимка: видимые снимаются первыми. */
  el?: Element | null,
  /**
   * The loop of a moving item (an emote, an animated prop). The tile first gets one frame, which is
   * cheap and fills every visible tile fast; the loop is made next and arrives here.
   */
  onLoop?: (shot: OutfitShot) => void,
): Promise<OutfitShot | null> {
  const loopH = loopHeight(el)
  const key = fullShotKey(skin, slim, codes, focus, aspect, loopH)
  const ask: ShotAsk = { skin, slim, codes, focus, aspect, loopH }
  wantShot(key, el)
  if (!shotCache.has(key)) {
    // A shot from memory or disk (IndexedDB) first: sets appear at once, without 3D.
    const run = storedShot(key)
      .then((saved) => saved ?? render(key, ask))
      .catch((e) => {
        console.warn('[shop] снимок набора', e)
        return null
      })
    // A failed shot is not kept: the next visit tries again.
    shotCache.set(
      key,
      run.then((r) => {
        if (!r) shotCache.delete(key)
        return r
      }),
    )
  }
  return shotCache.get(key)!.then((shot) => {
    forgetWants(key)
    if (shot?.pending && onLoop) {
      wantShot(loopKey(key), el)
      void loopFor(key, ask).then((loop) => {
        forgetWants(loopKey(key))
        if (loop) onLoop(loop)
      })
    }
    return shot
  })
}

type ShotAsk = { skin: string; slim: boolean; codes: readonly string[]; focus: ShotFocus; aspect: number; loopH: number }
const loopKey = (key: string) => key + '|loop'

function render(key: string, a: ShotAsk): Promise<OutfitShot | null> {
  // The network starts now, while the shot waits in the queue: models, item pictures, the skin.
  // The shot itself is then only GPU work (about 0.3 s instead of 1.5).
  void prefetch(a.skin, a.codes)
  return enqueue(key, () => withSnapshotGl(holder, () => shoot(a, 'first'))).then((r) => {
    if (!r) return null
    const stored: StoredShot = { blob: r.blob, dressed: r.dressed, frames: r.frames, seconds: r.seconds, pending: r.moving || undefined }
    // Missing pictures may arrive next time: keep the shot neither on disk nor in memory.
    if (r.partial) shotCache.delete(key)
    else if (stored.dressed > 0) saveShot(key, stored)
    return fromStored(stored)
  })
}

/** Loops being made now: two tiles of one item wait for one loop. */
const loops = new Map<string, Promise<OutfitShot | null>>()

function loopFor(key: string, a: ShotAsk): Promise<OutfitShot | null> {
  const was = loops.get(key)
  if (was) return was
  const run = enqueue(loopKey(key), () => withSnapshotGl(holder, () => shoot(a, 'loop')), 1)
    .then((r) => {
      if (!r || r.partial || !r.frames) return null
      const stored: StoredShot = { blob: r.blob, dressed: r.dressed, frames: r.frames, seconds: r.seconds }
      saveShot(key, stored)
      const shot = fromStored(stored)
      shotCache.set(key, Promise.resolve(shot))
      return shot
    })
    .catch(() => null)
    .then((shot) => {
      // A failed loop is retried on the next visit; a finished one is already in shotCache.
      loops.delete(key)
      return shot
    })
  loops.set(key, run)
  return run
}

/**
 * Прогрев: 3D-модуль и каталог вещей грузятся, как только открыт магазин, а
 * не когда первая плитка набора доехала до экрана (первый снимок ждал их ~3 с).
 * Контекст WebGL не берёт.
 */
let warmed = false
export function warmOutfitShots(): void {
  if (gpuLite()) return
  void loadMine3d().catch(() => undefined)
  void catalogItems()
  if (warmed) return
  warmed = true
  // Первый кадр движка компилирует шейдеры (~1–2 с): делаем его заранее,
  // последним в очереди — видимые снимки его обгоняют.
  void enqueue('warm', () =>
    withSnapshotGl(holder, async () => {
      const e = await getEngine()
      try {
        await e?.compileAsync()
        e?.renderFrame()
      } finally {
        sleepLater()
      }
    }),
  ).catch(() => {
    warmed = false
  })
}

let catalogAsked: Promise<CosmeticItem[]> | null = null

function prefetch(skin: string, codes: readonly string[]) {
  void textureSource(skin).catch(() => undefined)
  void catalogItems().then((catalog) => {
    for (const code of codes) {
      const hit = resolve(catalog, code)
      const item = hit?.item
      if (!item?.model) continue
      void cosmeticModel(item.model)
      const tex = hit?.variant?.texture ?? item.texture
      if (typeof tex === 'string') {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.src = tex
      }
    }
  })
}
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

async function getEngine(): Promise<SkinViewEngine | null> {
  window.clearTimeout(idle)
  if (engine && !engine.disposed) {
    // Контекст отобрали (предел браузера) — движок мёртв, нужен новый.
    const gl = (engine as unknown as { renderer?: { getContext?: () => WebGLRenderingContext } }).renderer?.getContext?.()
    if (!gl?.isContextLost?.()) return engine
    releaseEngine(engine)
    engine = null
  }
  if (gpuLite()) return null
  const m3d = await loadMine3d()
  const canvas = document.createElement('canvas')
  canvas.width = SHOT_W
  canvas.height = SHOT_H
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
  // Без пятна-тени под ногами: на карточке оно читалось серой полосой (владелец 06.10.2026).
  e.setContactShadowVisible(false)
  e.setPresentationMode('full')
  e.setSize(SHOT_W, SHOT_H)
  engine = e
  return e
}

/** Общий контекст снимков (glPool): отдать движок, когда снимает другой. */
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

/**
 * Поза снимка: кадр покоя лобби в миг, когда голова чуть повёрнута к зрителю,
 * а вес на одной ноге, — живее «солдатика» по стойке смирно и ничего не
 * закрывает. Берём встроенную стойку, а не свою: питомцы и вещи с
 * анимацией привязаны к её костям.
 */
const SHOWCASE_T = 7.4

/** Картинки вещей грузятся сами (TextureLoader): кадр снимаем, когда пришли все. */
async function texturesReady(e: SkinViewEngine): Promise<void> {
  const until = performance.now() + TEXTURE_WAIT_MS
  const scene = (e as unknown as { scene?: import('three').Object3D }).scene
  while (scene && performance.now() < until) {
    if (textured(scene)) return
    // Every frame rather than every 60 ms: a picture that arrived does not wait extra frames.
    await new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r(null)) : setTimeout(r, 16)))
  }
}

/** Вещь каталога по коду карточки: «КОД~расцветка» — базовая вещь и её расцветка. */
function resolve(catalog: CosmeticItem[], code: string): { item: CosmeticItem; variant?: NonNullable<CosmeticItem['variants']>[number] } | null {
  const local = localCosmetic(code)
  if (local) return { item: local }
  const [base, tint] = code.split('~')
  const item = catalog.find((c) => c.id === code) ?? catalog.find((c) => c.id === base)
  if (!item) return null
  const list = item.variants ?? []
  const variant = (tint ? list.find((v) => v.code === code || v.name === tint) : undefined) ?? list[0]
  return { item, variant }
}

/** Слоты, чья вещь — частицы вокруг фигуры. */
const GLOW_SLOTS = new Set(['EFFECT', 'AURA'])

/** Loop length: 8 frames per second, 12-16 frames. More cannot be seen on a tile. */
const LOOP_MIN = 12
const LOOP_MAX = 16
/** Дольше трёх секунд не снимаем: длинный клип (ореол частиц — 10 с) шёл бы двумя кадрами в секунду. */
const LOOP_WINDOW = 3
const loopFrames = (seconds: number) => Math.max(LOOP_MIN, Math.min(LOOP_MAX, Math.round(seconds * 8)))
/** Particles have no clip: their loop is a window of this length, in more frames than a swing of a prop needs. */
const PARTICLE_WINDOW = 2.4
const PARTICLE_FRAMES = 24
/** A wider picture is refused by some webviews. */
const STRIP_MAX = 16000
/** Last frames dissolve into the first ones: a particle field never returns to where it started. */
const SEAM = 0.3
/** Render density of strip frames: a third more pixels than the strip takes smooths the silhouette, more is lost. */
const loopDensity = (loopH: number) => Math.max(1, Math.min(2, (loopH * 4) / 3 / SHOT_H))
/** How long strip frames render in one task before the thread is given back. */
const STRIP_SLICE_MS = 12

type Pinned = { position?: { x: number; z: number } }

/** The skin already on the shots engine; a new engine starts clean. */
const dressedSkin = new WeakMap<SkinViewEngine, string>()

/** first is one frame (for a moving item, the middle of its loop, framed like the loop); loop is the strip. */
async function shoot(a: ShotAsk, mode: 'first' | 'loop'): Promise<Shot | null> {
  const { skin, slim, codes, focus, aspect } = a
  const [e, catalog] = await Promise.all([getEngine(), catalogItems()])
  if (!e) return null
  try {
    const m3d = await loadMine3d()
    const found = codes.map((code) => resolve(catalog, code)).filter((r): r is NonNullable<typeof r> => !!r && !!r.item.model)
    const wear = found.filter((r) => r.item.slot !== 'EMOTE')
    const emoteRef = found.find((r) => r.item.slot === 'EMOTE') ?? null
    const all = emoteRef ? [...wear, emoteRef] : wear
    const files = await Promise.all(all.map((r) => cosmeticModel(r.item.model as string)))
    // Only what is really on the figure hides its neighbours and cuts the skin.
    const items = wear.filter((r, i) => files[i] || hasParticles(r.item.slot)).map((r) => r.item)
    // The same skin, arms and masks as the last shot: the figure is not rebuilt. setModelType
    // rebuilds the skin layer and shaders even for the same type.
    const masks = maskUrls(items, slim)
    const skinKey = skin + '|' + (slim ? 's' : 'c') + '|' + masks.join(' ')
    if (dressedSkin.get(e) !== skinKey) {
      dressedSkin.delete(e)
      e.setModelType(slim ? m3d.SkinModelType.Slim : m3d.SkinModelType.Classic)
      const src = await textureSource(skin)
      const masked = await maskedSkin(src, masks, slim).catch(() => src)
      await e.setSkin(masked)
      dressedSkin.set(e, skinKey)
    }
    e.clearCape()
    e.clearCosmetics()
    void e.setPartner(null)
    const packs = await Promise.all(all.map((r, i) => (hasParticles(r.item.slot, files[i]?.animations) ? particlesOf(r.item.model, files[i]?.animations) : null)))

    // Эмоция двигает самого игрока: её клип вместо позы покоя, её реквизит (кот,
    // телефон) идёт по тем же часам.
    const emoteFile = emoteRef ? files[all.length - 1] : null
    const clips = emoteFile?.animations ? readAnimations(emoteFile.animations) : {}
    const chosen = emoteRef && emoteFile ? emoteClip(clips, emoteRef.item.animation) : null
    const pair = duoPair(emoteRef?.item.id, clips, chosen)
    const sequence: EmoteSequence | null = pair ? pair.sequence : chosen ? emoteSequence(clips, chosen) : null
    const playing = pair ? pair.playing : sequence ? new CosmeticEmote(sequence, emoteFile?.geometry) : null
    if (playing) playing.paused = true
    if (pair?.partner) pair.partner.paused = true

    const worn: import('three').Object3D[][] = []
    const poses: (() => void)[] = []
    const shows: ParticleShow[] = []
    let clipSeconds = 0
    all.forEach((r, i) => {
      const file = files[i]
      const texture = r.variant?.texture ?? r.item.texture
      if (!file || !texture) return
      const isEmote = r === emoteRef
      if (!isEmote && file.animations) {
        const clip = pickClip(readAnimations(file.animations), r.item.animation)
        if (clip && clip.length > clipSeconds) clipSeconds = clip.length
      }
      try {
        const geometry = slim && file.geometrySlim ? file.geometrySlim : file.geometry
        const pieces = buildCosmetic(
          geometry,
          texture,
          r.item.slot,
          file.animations,
          r.item.animation,
          isEmote && playing && sequence ? { sequence, clock: () => playing.progress } : undefined,
          pieceCover(isEmote ? [...items, r.item] : items, r.item),
          r.variant?.emissive ?? r.item.emissive,
        )
        for (const piece of pieces) e.attachCosmetic(piece.anchor, piece.object)
        const objects: import('three').Object3D[] = pieces.map((p) => p.object)
        const show = packs[i]
          ? wearParticles(packs[i], geometry, texture, r.item.animation, { still: true, lit: true, ...showcaseFrame(r.item.model) }, (anchor, object) => {
              e.attachCosmetic(anchor, object)
              objects.push(object)
            })
          : null
        if (show) shows.push(show)
        if (!objects.length) return
        worn.push(objects)
        if (pieces.length) poses.push(pieces[0]!.pose)
      } catch {
        // Кривая модель не роняет снимок: вещь просто не встанет.
      }
    })
    const partnerLost = pair ? await showPartner(e, pair, () => true).then(() => false, () => true) : false
    await texturesReady(e)
    // An item whose picture never arrived renders invisible: counting it as worn
    // would cache a bare figure on disk for good.
    let dressed = worn.filter((objects) => objects.every(textured)).length
    if (playing) dressed = Math.max(dressed, 1)
    // Without its partner the pair is half a picture: shown, but not kept.
    const partial = dressed < worn.length || partnerLost
    // Высота кадра постоянная, ширина — по пропорции плитки.
    const high = focus === 'hero' ? HERO_H : SHOT_H
    // Крылья и меч за спиной героя стоят против света: без подсветки белые крылья выходили серыми.
    e.applyLightSettings(focus === 'hero' ? HERO_LIGHT : SHOP_LIGHT)
    e.setSize(Math.round(high * aspect), high)
    // Эмоция — всё тело крупнее, чем «полный рост» наборов: сидя и в приседе фигура иначе терялась внизу.
    const frame = playing ? FOCUS.body : frameOf(focus, aspect)
    if (playing) {
      const anim = playing as unknown as { update(p: unknown, dt: number): void }
      const step = anim.update.bind(playing)
      // Эмоция не уводит фигуру из кадра: ходьба/прыжок вбок держатся на месте.
      anim.update = (player, dt) => {
        step(player, dt)
        const root = player as Pinned
        if (root.position) {
          root.position.x = 0
          root.position.z = 0
        }
      }
      e.setAnimation(playing as unknown as Parameters<typeof e.setAnimation>[0])
    } else {
      const pose = m3d.createSkinAnimation('idle')
      e.setAnimation(pose)
      pose.progress = SHOWCASE_T
    }
    e.setPlayerYaw(frame.yaw)
    await e.compileAsync()

    // Сколько длится петля: у эмоции — её повторяемая часть, у вещи — клип или
    // лента кадров текстуры.
    const intro = sequence?.intro ? sequence.intro.length : 0
    const atlas = atlasCount(e)
    const own = sequence ? sequence.main.length : clipSeconds > 0 ? clipSeconds : atlas > 1 ? atlas / ATLAS_FPS : 0
    const full = shows.length ? Math.max(own, PARTICLE_WINDOW) : own
    const seconds = Math.min(full, LOOP_WINDOW)
    const moving = seconds > 0.2
    // Частицы эффекта и ауры в начале клипа только разгораются: окно петли берём из середины
    // длинного клипа, где их уже полно (13.11.2026: на плитке эффект был почти не виден).
    const glow = !playing && wear.some((r) => GLOW_SLOTS.has(r.item.slot))
    // An emote that plays once opens with a wind-up (the mug of "Hot cocoa" is still behind the back),
    // so its window is the middle of the clip too.
    const once = !!sequence && sequence.main.endless !== true
    const lead = glow || once ? Math.max(0, (full - seconds) / 2) : 0
    const at = (t: number) => {
      if (playing) playing.progress = intro + (once ? lead : 0) + t
      if (pair?.partner) pair.partner.progress = intro + (once ? lead : 0) + t
      cosmeticClock.now = () => lead + t
    }
    const draw = () => {
      for (const pose of poses) pose()
      // Particles write their buffers while the frame is drawn, so the frame that shows them is the next one.
      if (shows.length) e.renderFrame()
      e.renderFrame()
    }
    try {
      if (!moving || mode === 'first') {
        at(0)
        aim(e, focus, frame)
        // A worn item's clip starts in its authored rest pose; mid-clip, flapping wings can be folded behind the body.
        if (playing) at(seconds / 2)
        cosmeticClock.still = true
        draw()
        // No await inside try: cosmeticClock is global and must be reset before yielding.
        return encodeFrame(e.canvas).then((blob) => (blob ? { blob, dressed, partial, moving } : null))
      }
      // The strip shrinks a frame to the height of the tile. Density 3 on Retina (960 px tall) rendered many
      // times the pixels that reach the strip.
      const wanted = loopDensity(a.loopH)
      const density = e.canvas.height > SHOT_H * wanted ? e.overridePixelRatio(wanted) : null
      try {
        // The framing is fitted once on the first frame, otherwise the figure would
        // change scale from frame to frame.
        at(0)
        aim(e, focus, frame)
        const fw0 = e.canvas.width
        const fh0 = e.canvas.height
        const fh = Math.min(fh0, a.loopH)
        const fw = Math.round((fw0 * fh) / fh0)
        const n = Math.min(shows.length ? PARTICLE_FRAMES : loopFrames(seconds), Math.floor(STRIP_MAX / fw))
        const strip = document.createElement('canvas')
        strip.width = fw * n
        strip.height = fh
        const ctx = strip.getContext('2d')
        if (!ctx) return null
        const seam = shows.length ? Math.round(n * SEAM) : 0
        if (seam) ctx.globalCompositeOperation = 'lighter'
        let slice = performance.now()
        for (let k = 0; k < n + seam; k += 1) {
          // Up to 31 renders, each read back, ran as one long task: on a weak GPU the shop froze mid-scroll.
          // cosmeticClock is global, so it is cleared while other scenes draw.
          if (performance.now() - slice > STRIP_SLICE_MS) {
            cosmeticClock.now = null
            await new Promise((r) => setTimeout(r, 0))
            slice = performance.now()
          }
          // The middle of a step: right at the seam of intro and loop a prop can still hold its intro pose.
          at((seconds * (k + 0.5)) / n)
          for (const show of shows) show.advance(seconds / n)
          draw()
          const share = (k % n) < seam ? ((k % n) + 1) / (seam + 1) : 1
          ctx.globalAlpha = k < n ? share : 1 - share
          ctx.drawImage(e.canvas, 0, 0, fw0, fh0, (k % n) * fw, 0, fw, fh)
        }
        // WebP where available (Chromium/WebView2) makes the strip far lighter; PNG otherwise. A worker
        // encodes it: a long strip's PNG in WebKit held the main thread.
        return encodeStrip(strip).then((blob) => (blob ? { blob, dressed, frames: n, seconds, partial, moving } : null))
      } finally {
        if (density !== null) e.overridePixelRatio(density)
      }
    } finally {
      cosmeticClock.now = null
      cosmeticClock.still = false
      e.clearCosmetics()
      for (const show of shows) show.dispose()
      if (pair) void e.setPartner(null)
    }
  } finally {
    sleepLater()
  }
}

/** Лента кадров текстуры у надетых вещей (repeat.y = 1/кадров): самая длинная. */
function atlasCount(e: SkinViewEngine): number {
  const scene = (e as unknown as { scene?: import('three').Object3D }).scene
  let most = 1
  scene?.traverse((node) => {
    const mats = (node as { material?: { map?: { repeat?: { y: number } } | null } | { map?: { repeat?: { y: number } } | null }[] }).material
    for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
      const y = m.map?.repeat?.y
      if (y && y > 0 && y < 1) most = Math.max(most, Math.round(1 / y))
    }
  })
  return most
}
