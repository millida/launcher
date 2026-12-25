import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { ART_VER } from './itemArtStore'
import { packReader, previewKey } from './itemPackFile'
import { noted } from './noted'

/**
 * Картинки вещей магазина из сборки лаунчера (23.12.2026: «карточки стоят пустыми, картинки появляются очень долго»).
 * Раньше каждая карточка ходила за своим PNG на CDN, а крылья, плащи и питомцы ещё и снимались в WebGL на ПК игрока.
 * Теперь те же картинки и те же снимки лежат в сборке одним файлом. Вещи в нём нет (вышла после сборки) — прежний
 * путь: CDN и живой снимок.
 *
 * Файл собирает scripts/item-art-pack.mjs; самые частые картинки в нём первыми, и он разбирается по мере прихода:
 * первый экран не ждёт хвоста.
 */
const FILE = new URL('../data/item-art/items.bin', import.meta.url).href

/** Столько ждём следующую порцию файла; встал совсем — карточки идут на CDN, а не стоят пустыми. */
const PATIENCE_MS = 3000

type Pic = { data: Uint8Array<ArrayBuffer>; of?: string; url?: string }
const pics = new Map<string, Pic>()
/** Картинки, чьи байты ещё едут; `null` — неизвестно (шапки нет), пустой набор — ждать больше нечего. */
let coming: Set<string> | null = null
let asked: Promise<void> | null = null

const subs = new Set<() => void>()
let telling = false
/** Картинки приходят сотнями: подписчики узнают о них раз в кадр. */
function tell() {
  if (telling) return
  telling = true
  setTimeout(() => {
    telling = false
    for (const f of [...subs]) f()
  }, 16)
}
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

/** WebP в старом WebKit (Safari 13) не рисуется: там остаётся прежний путь. */
const webpWorks = () =>
  new Promise<boolean>((done) => {
    const im = new Image()
    im.onload = () => done(im.width === 1)
    im.onerror = () => done(false)
    im.src = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='
  })

async function read(moving: () => void): Promise<void> {
  const [webp, r] = await Promise.all([webpWorks(), fetch(FILE)])
  if (!webp || !r.ok) throw new Error('item pack: ' + (webp ? r.status : 'no webp'))
  let arts = true
  moving()
  const reader = packReader(
    (h) => {
      arts = h.art === ART_VER
      coming ??= new Set(h.rows.filter((row) => arts || row[2] === 'p').map((row) => row[2] + row[0]))
      tell()
    },
    ([key, , kind, of], data) => {
      coming?.delete(kind + key)
      if (kind === 'a' && !arts) return
      pics.set(kind + key, { data, of })
      tell()
    },
  )
  const stream = r.body?.getReader?.()
  if (stream)
    for (let part = await stream.read(); !part.done; part = await stream.read()) {
      reader.push(part.value)
      moving()
    }
  else reader.push(new Uint8Array(await r.arrayBuffer()))
  if (!reader.whole()) throw new Error('item pack: cut short')
}

/** Начать загрузку картинок (один раз за сеанс): зовут предзагрузка магазина и сами карточки. */
export function loadItemPack(): Promise<void> {
  if (asked) return asked
  const stopWaiting = () => {
    coming = new Set()
    tell()
  }
  let late = setTimeout(stopWaiting, PATIENCE_MS)
  asked = read(() => {
    clearTimeout(late)
    late = setTimeout(stopWaiting, PATIENCE_MS)
  })
    .catch(noted('item-pack'))
    .then(() => {
      clearTimeout(late)
      stopWaiting()
    })
  return asked
}

/** Адрес картинки; `null` — ещё едет, подождать; `undefined` — в сборке её нет. */
function find(key: string, of?: string | null): string | null | undefined {
  const pic = pics.get(key)
  if (!pic) return coming === null || coming.has(key) ? null : undefined
  // Снимок сделан с другой картинкой каталога: вещь перерисовали после сборки лаунчера.
  if (pic.of && of && pic.of !== previewKey(of)) return undefined
  return (pic.url ??= URL.createObjectURL(new Blob([pic.data], { type: 'image/webp' })))
}

function usePic(key: string | null, of?: string | null): string | null | undefined {
  useEffect(() => {
    if (key) void loadItemPack()
  }, [key])
  const read = useCallback(() => (key ? find(key, of) : undefined), [key, of])
  return useSyncExternalStore(subscribe, read, read)
}

/** Превью каталога из сборки по его адресу на CDN. */
export const usePackedPreview = (url: string | null | undefined) => usePic(url ? 'p' + previewKey(url) : null)
/** Объёмный снимок вещи из сборки (крылья, плащи, питомцы); `preview` — нынешняя картинка каталога. */
export const usePackedArt = (code: string | null, preview: string | null | undefined) => usePic(code ? 'a' + code : null, preview)
