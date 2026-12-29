import type { CosmeticItem } from './gameProfile'
import { splitVariantCode } from './variantNames'
import { loadImg } from './skinArms'

/**
 * Что уже лежит в памяти готовым к примерке (23.12.2026). Модель, картинка и каталог отдавались
 * обещаниями, и даже скачанная вещь ждала несколько оборотов очереди между наведением и кадром:
 * на слабом ПК это 250–300 мс. Здесь готовое берётся сразу, без ожидания.
 */

/** Картинок в памяти: вещь — это 64×64…256×256, четыреста штук весят единицы мегабайт. */
const KEEP = 400
const asked = new Map<string, Promise<HTMLImageElement>>()
const ready = new Map<string, HTMLImageElement>()

/** Картинка вещи для сцены: один запрос на адрес за сеанс. */
export function picture(url: string): Promise<HTMLImageElement> {
  const was = asked.get(url)
  if (was) return was
  const task = loadImg(url).then((img) => {
    if (asked.get(url) === task) ready.set(url, img)
    // Разбор PNG уходит с главного потока: иначе он ложится на первый кадр примерки.
    void img.decode?.().catch(() => {})
    return img
  })
  asked.set(url, task)
  task.catch(() => asked.delete(url))
  if (asked.size > KEEP) {
    const oldest = asked.keys().next().value as string
    asked.delete(oldest)
    ready.delete(oldest)
  }
  return task
}

/** Картинка, если она уже загружена. */
export const pictureNow = (url: string): HTMLImageElement | undefined => ready.get(url)

type Worn = { item: CosmeticItem; texture: string | undefined; glow?: string }
const indexes = new WeakMap<CosmeticItem[], Map<string, CosmeticItem>>()

/** Вещь каталога по коду примерки. Вещь с расцветками живёт в каталоге как «КОД~имя»: сюда приходит и такой код, и голый базовый. */
export function wornItem(items: CosmeticItem[], code: string): Worn | null {
  let index = indexes.get(items)
  if (!index) {
    index = new Map()
    for (const c of items) if (!index.has(c.id)) index.set(c.id, c)
    for (const c of items) if (c.baseId && !index.has(c.baseId)) index.set(c.baseId, c)
    indexes.set(items, index)
  }
  const want = splitVariantCode(code)
  const item = index.get(code) ?? (want.variant ? items.find((c) => c.baseId === want.code && c.variants?.[0]?.name === want.variant) : undefined) ?? index.get(want.code)
  if (!item || !item.model) return null
  const variant = item.variants?.[0]
  const glow = variant?.emissive ?? item.emissive
  return { item, texture: variant?.texture ?? item.texture, ...(glow ? { glow } : null) }
}
