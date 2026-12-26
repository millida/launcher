import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { ART_VER } from './itemArtStore'
import { freshFiles, isPackKey, packReader, pictureId, previewKey, type PackHead, type PackRow } from './itemPackFile'
import { noted } from './noted'

/**
 * Картинки вещей магазина из сборки лаунчера (23.12.2026: «карточки стоят пустыми, картинки появляются очень долго»).
 * Раньше каждая карточка ходила за своим PNG на CDN, а крылья, плащи и питомцы ещё и снимались в WebGL на ПК игрока.
 * Теперь те же картинки и те же снимки лежат в сборке одним файлом. Вещи в нём нет (вышла после сборки) — прежний
 * путь: CDN и живой снимок.
 *
 * Файл собирает scripts/item-art-pack.mjs; самые частые картинки в нём первыми, и он разбирается по мере прихода:
 * первый экран не ждёт хвоста.
 *
 * A thing drawn again or released after the build comes from a small pack on the CDN (FRESH): one file for all such things
 * instead of a PNG each and a 3D shot on the PC of the player. No index there, or no such picture in it: CDN and a live shot.
 */
const FILE = new URL('../data/item-art/items.bin', import.meta.url).href
/** Next to the previews, one folder per camera of the shots: a launcher with another camera does not see them. */
const FRESH = 'https://cdn.millida.net/t/cosmetics/previews/pack/' + ART_VER + '/'

/** Столько ждём следующую порцию файла; встал совсем — карточки идут на CDN, а не стоят пустыми. */
const PATIENCE_MS = 3000
/** A preview waits for a pack from the CDN no longer than this: its own PNG is a few kilobytes. A shot waits while bytes come. */
const PREVIEW_WAIT_MS = 1500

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

async function readPack(url: string, moving: () => void, onHead: (h: PackHead) => void, onRow: (row: PackRow, data: Uint8Array<ArrayBuffer>) => void): Promise<void> {
  const r = await fetch(url)
  if (!r.ok) throw new Error('item pack: ' + r.status)
  moving()
  const reader = packReader(onHead, onRow)
  const stream = r.body?.getReader?.()
  if (stream)
    for (let part = await stream.read(); !part.done; part = await stream.read()) {
      reader.push(part.value)
      moving()
    }
  else reader.push(new Uint8Array(await r.arrayBuffer()))
  if (!reader.whole()) throw new Error('item pack: cut short')
}

/** `enough` is called when the work is over or stands still for too long; the work itself goes on. */
function impatient(work: (moving: () => void) => Promise<void>, enough: () => void): Promise<void> {
  let late = setTimeout(enough, PATIENCE_MS)
  return work(() => {
    clearTimeout(late)
    late = setTimeout(enough, PATIENCE_MS)
  })
    .catch(noted('item-pack'))
    .then(() => {
      clearTimeout(late)
      enough()
    })
}

async function readBuilt(moving: () => void): Promise<void> {
  webp = await webpWorks()
  if (!webp) throw new Error('item pack: no webp')
  let arts = true
  await readPack(
    FILE,
    moving,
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
}

let builtDone!: () => void
/** The pack of the build has said everything it has (or stands still): what is missing is asked from the CDN. */
const built = new Promise<void>((ok) => (builtDone = ok))

/** Начать загрузку картинок (один раз за сеанс): зовут предзагрузка магазина и сами карточки. */
export function loadItemPack(): Promise<void> {
  return (asked ??= impatient(readBuilt, () => {
    coming = new Set()
    builtDone()
    tell()
  }))
}

let webp = true
/** Pictures on the CDN: id → file; `null` — the index is not here yet. */
let fresh: Map<string, string> | null = null
let askedFresh: Promise<void> | null = null
/** A file of the CDN: on its way, too slow for previews, over. */
const files = new Map<string, 'way' | 'slow' | 'over'>()

const askIndex = () =>
  (askedFresh ??= impatient(
    async () => {
      // The index changes in place: the stamp gets past the caches between us and the storage.
      const r = await fetch(FRESH + 'index.json?t=' + Math.floor(Date.now() / 600_000))
      const known = r.ok ? freshFiles(await r.json()) : null
      // Too late: the cards have gone to the CDN by themselves and must not turn blank again.
      if (known) fresh ??= known
      else if (r.status !== 404) throw new Error('item pack index: ' + r.status)
    },
    () => {
      fresh ??= new Map()
      tell()
    },
  ))

function readFresh(file: string): void {
  if (files.has(file)) return
  files.set(file, 'way')
  const slow = setTimeout(() => {
    files.set(file, 'slow')
    tell()
  }, PREVIEW_WAIT_MS)
  void impatient(
    (moving) =>
      readPack(FRESH + file, moving, (h) => {
        if (h.art !== ART_VER) throw new Error('item pack: another camera')
      }, ([key, , kind, of], data) => {
        const id = pictureId(kind, key, of)
        // A card that gave up waiting already shows this very preview from the CDN: swapping it would only blink.
        if (fresh?.get(id) !== file || (kind === 'p' && files.get(file) !== 'way')) return
        pics.set(id, { data, of })
        tell()
      }),
    () => {
      clearTimeout(slow)
      files.set(file, 'over')
      tell()
    },
  )
}

/** Does the pack of the build lack this picture: then its place is on the CDN. */
async function seekFresh(kind: 'p' | 'a', key: string, of?: string | null): Promise<void> {
  await built
  const id = pictureId(kind, key, of)
  if (!webp || !isPackKey(key) || ours(kind, key, of) || pics.has(id)) return
  await askIndex()
  const file = fresh?.get(id)
  if (file) readFresh(file)
}

/** Картинка из сборки. Снимок сделан с другой картинкой каталога — вещь перерисовали после сборки, он не годится. */
function ours(kind: 'p' | 'a', key: string, of?: string | null): Pic | undefined {
  const pic = pics.get(kind + key)
  return pic && !(pic.of && of && pic.of !== previewKey(of)) ? pic : undefined
}

/** Адрес картинки; `null` — ещё едет, подождать; `undefined` — нет ни в сборке, ни в пачках на CDN; пустая строка — см. usePackedArt. */
function find(kind: 'p' | 'a', key: string, of?: string | null): string | null | undefined {
  const id = pictureId(kind, key, of)
  const pic = ours(kind, key, of) ?? pics.get(id)
  if (pic) return (pic.url ??= URL.createObjectURL(new Blob([pic.data], { type: 'image/webp' })))
  if (!pics.has(kind + key) && (coming === null || coming.has(kind + key))) return null
  if (!webp || !isPackKey(key)) return undefined
  if (!fresh) return null
  const file = fresh.get(id)
  const state = file && (files.get(file) ?? 'way')
  if (state === 'slow' && kind === 'a') return ''
  return state === 'way' ? null : undefined
}

function usePic(kind: 'p' | 'a', key: string | null, of?: string | null): string | null | undefined {
  useEffect(() => {
    if (!key) return
    void loadItemPack()
    void seekFresh(kind, key, of)
  }, [kind, key, of])
  const read = useCallback(() => (key ? find(kind, key, of) : undefined), [kind, key, of])
  return useSyncExternalStore(subscribe, read, read)
}

/** Превью каталога из сборки по его адресу на CDN. */
export const usePackedPreview = (url: string | null | undefined) => usePic('p', url ? previewKey(url) : null)
/**
 * Объёмный снимок вещи из сборки (крылья, плащи, питомцы); `preview` — нынешняя картинка каталога.
 * An empty string: the shot is on its way over a slow line. The card shows the preview meanwhile and does not shoot by itself.
 */
export const usePackedArt = (code: string | null, preview: string | null | undefined) => usePic('a', code || null, preview)
