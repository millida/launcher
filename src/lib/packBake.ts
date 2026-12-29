import { cosmeticModel } from './characterStage'
import { readCosmeticMesh } from './cosmeticGeometry'
import { atlasFrames } from './cosmeticModel'
import { fitted, renderItemArt, renderPackArt, type ShotKind } from './itemArt'
import { ART_FLAT, ART_VER, artKey, artMount, storedArt } from './itemArtStore'
import { outfitShot, type OutfitShot } from './outfitSnapshot'
import type { ShotFocus } from './outfitShotMeta'
import { clearSpecks, finishPicture, pictureFaults } from './pictureCheck'

/** Только DEV (`?bake`): съёмка и доводка картинок магазина для scripts/item-art-pack.mjs, в сборку игрока не входит. */

const base64 = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/png').split(',')[1]!

/** Доля своего прямоугольника, занятая вещью: у костюма из разрядов — обрывки, у куртки — почти всё. */
function fillOf(px: Uint8ClampedArray, w: number, h: number): number {
  let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      if (px[(y * w + x) * 4 + 3]! < 128) continue
      n += 1
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  return n ? n / ((x1 - x0 + 1) * (y1 - y0 + 1)) : 0
}

/** Ореол вокруг светящихся точек в их общем цвете: белый разряд светит голубым. Сами точки остаются чёткими и своего цвета. */
function halo(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = canvas
  const make = () => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
    return [c, c.getContext('2d')!] as const
  }
  const data = canvas.getContext('2d')!.getImageData(0, 0, w, h)
  const px = data.data
  const sum = [0, 0, 0]
  for (let i = 0; i < px.length; i += 4) {
    if (Math.max(px[i]!, px[i + 1]!, px[i + 2]!) < 150) px[i + 3] = 0
    if (px[i + 3]! > 127) for (let c = 0; c < 3; c += 1) sum[c]! += px[i + c]!
  }
  const [sharp, s] = make()
  s.putImageData(data, 0, 0)
  const top = Math.max(...sum) || 1
  const low = Math.min(...sum)
  const pull = Math.max(1, (top * 0.6) / Math.max(top - low, top * 0.02))
  const [light, l] = make()
  l.drawImage(sharp, 0, 0)
  l.globalCompositeOperation = 'source-in'
  l.fillStyle = `rgb(${sum.map((v) => Math.round((255 * (top - (top - v) * pull)) / top)).join()})`
  l.fillRect(0, 0, w, h)
  const [out, o] = make()
  o.drawImage(canvas, 0, 0)
  o.globalCompositeOperation = 'lighter'
  for (const [r, a] of [[w / 80, 0.55], [w / 26, 0.4]] as const) {
    o.filter = `blur(${r}px)`
    o.globalAlpha = a
    o.drawImage(light, 0, 0)
  }
  o.filter = 'none'
  o.globalAlpha = 1
  o.globalCompositeOperation = 'source-over'
  o.drawImage(sharp, 0, 0)
  return out
}

/** Сколько ждать ленту кадров эффекта, мс: на сервере без видеокарты она снимается минутами. */
const LOOP_WAIT_MS = 240_000

const STOCK = { skin: '/skins/steve.png', slim: false }
/** Герой в вещах, WebP в base64: середина ленты — в первом кадре частицы эффекта ещё не разлетелись, а эмоция не началась. */
async function heroShot(codes: string[], focus: ShotFocus = 'full', aspect = 1, hero: { skin: string; slim: boolean } = STOCK): Promise<string | null> {
  const shot = await new Promise<OutfitShot | null>((ok) => {
    void outfitShot(hero.skin, hero.slim, codes, focus, aspect, null, ok).then((first) => (first?.pending ? setTimeout(ok, LOOP_WAIT_MS, null) : ok(first)))
  })
  // The strip did not come: its first frame has no particles yet, such a still is worse than none.
  if (!shot || (!shot.dressed && codes.length)) return null
  const strip = Object.assign(new Image(), { src: shot.url })
  await strip.decode()
  const n = shot.frames ?? 1
  const w = Math.round(strip.naturalWidth / n)
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: strip.naturalHeight })
  canvas.getContext('2d')!.drawImage(strip, -w * Math.floor(n / 2), 0)
  return canvas.toDataURL('image/webp', 0.8).split(',')[1]!
}

export const packBake = {
  effect: (code: string, hero?: { skin: string; slim: boolean }) => heroShot([code], 'full', 1, hero),
  /** Герой в наборе или в вещах подписки: кадр и пропорция — как на карточке. */
  look: heroShot,
  art: ART_VER,
  flat: [...ART_FLAT],
  mount: artMount,
  shoot: async (code: string, kind: ShotKind) => (kind !== 'card' ? renderPackArt(code, kind) : (await renderItemArt(code)) ? storedArt(artKey(code)) : null),
  /** Картинка вещи — лента кадров. */
  moving: async (model: string, texture: string) => {
    const file = await cosmeticModel(model)
    const mesh = file?.geometry ? readCosmeticMesh(file.geometry, 0) : null
    if (!mesh) return false
    const image = Object.assign(new Image(), { crossOrigin: 'anonymous', src: texture })
    await image.decode()
    return atlasFrames(image.naturalWidth, image.naturalHeight, mesh.textureWidth, mesh.textureHeight) > 1
  },
  /** Доводка и проверка готовой картинки, PNG в base64. `own` — свой снимок (тёмная вещь осветлена ещё в сцене), `glow` — светящаяся вещь, `enlarge` — мелкую растянуть на карточку. */
  finish: async (png: string, rarity: string, own: boolean, glow: boolean, enlarge = false) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob())
    let canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    canvas.getContext('2d', { willReadFrequently: true })!.drawImage(image, 0, 0)
    if (glow) canvas = halo(canvas)
    if (enlarge) {
      const g = canvas.getContext('2d')!
      const whole = g.getImageData(0, 0, canvas.width, canvas.height)
      clearSpecks(whole.data, canvas.width, canvas.height)
      g.putImageData(whole, 0, 0)
      canvas = fitted(canvas) ?? canvas
    }
    const g = canvas.getContext('2d', { willReadFrequently: true })!
    const data = g.getImageData(0, 0, canvas.width, canvas.height)
    const fill = fillOf(data.data, canvas.width, canvas.height)
    const stats = finishPicture(data.data, canvas.width, canvas.height, rarity, own)
    g.putImageData(data, 0, 0)
    return { png: base64(canvas), stats, fill, faults: pictureFaults(stats), max: Math.max(canvas.width, canvas.height) }
  },
}
