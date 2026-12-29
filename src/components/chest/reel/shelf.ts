/**
 * Ролики сундуков на диске: второй раз с сети не едут (штаб 25.12.2026). Лежат кусками по мегабайту: недокачанный продолжается с
 * последнего куска, а запись не сбивает кадр. Одно и то же на сайте и в лаунчере — IndexedDB. Любая ошибка (приватный режим,
 * кончилось место) — просто нет полки: ролик едет с сети, как раньше.
 */
const DB = 'millida-films'
/** Куски: ключ [имя, номер]. */
const PARTS = 'parts'
/** Файлы: имя → сколько весит целиком, сколько лежит подряд с начала, когда смотрели. */
const FILES = 'files'
export const PART = 1 << 20
/** Больше на диске не держим: первыми уходят те, что давно не смотрели. */
const LIMIT = 400e6
/** База молчит дольше — играем с сети: в WebKit она иногда не открывается вовсе. */
const OPEN_MS = 700
/** One question to it takes milliseconds. Another window writes, or the disk is slow: past this the film goes from the network (26.12.2026, eight seconds of nothing). */
const ASK_MS = 900
interface Row {
  size: number
  have: number
  used: number
}
/** Полка: в проверке вместо диска — память. */
export interface Shelf {
  take(name: string, n: number): Promise<Uint8Array | null>
  put(name: string, size: number, n: number, part: Uint8Array): Promise<void>
}

/** Под именем с отпечатком содержимое не меняется никогда; остальное не храним. */
export const nameOf = (url: string): string => /[^/?#]+\.[0-9a-f]{10}[-.][^/?#]*$/.exec(url)?.[0] ?? ''

let opened: Promise<IDBDatabase | null> | null = null
/** Место кончилось — до конца страницы больше не пишем. */
let full = false
function open(): Promise<IDBDatabase | null> {
  return (opened ??= new Promise<IDBDatabase | null>((ok) => {
    setTimeout(ok, OPEN_MS, null)
    try {
      const r = indexedDB.open(DB, 1)
      r.onupgradeneeded = () => {
        r.result.createObjectStore(PARTS)
        r.result.createObjectStore(FILES)
      }
      r.onsuccess = () => {
        // Другая вкладка обновляет базу или браузер её чистит — не держим.
        r.result.onversionchange = () => r.result.close()
        r.result.onclose = () => (opened = null)
        ok(r.result)
      }
      r.onerror = r.onblocked = () => ok(null)
    } catch {
      ok(null)
    }
  }))
}
/** Одно обращение к базе: `null` вместо любой ошибки. */
async function ask<T>(mode: IDBTransactionMode, work: (parts: IDBObjectStore, files: IDBObjectStore, done: (v: T) => void) => void): Promise<T | null> {
  const db = await open()
  if (!db) return null
  return new Promise((ok) => {
    setTimeout(ok, ASK_MS, null)
    try {
      const t = db.transaction([PARTS, FILES], mode)
      let out: T | null = null
      t.oncomplete = () => ok(out)
      t.onerror = t.onabort = () => {
        if (t.error?.name === 'QuotaExceededError') full = true
        ok(null)
      }
      work(t.objectStore(PARTS), t.objectStore(FILES), (v) => (out = v))
    } catch {
      ok(null)
    }
  })
}
const all = (name: string) => IDBKeyRange.bound([name, 0], [name, Infinity])

/** Сколько байт каждого файла уже лежит на диске. */
export async function kept(names: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  await ask('readonly', (_, files) => {
    for (const n of names) {
      const r = nameOf(n) && files.get(n)
      if (r) r.onsuccess = () => r.result && out.set(n, (r.result as Row).have)
    }
  })
  return out
}
/** Лишнее с диска долой: давно не смотрели — раньше всех. `but` — тот, что пишем сейчас. */
const trim = (but: string) =>
  ask('readwrite', (parts, files) => {
    const rows: (Row & { name: string })[] = [], c = files.openCursor()
    c.onsuccess = () => {
      const at = c.result
      if (at) return rows.push({ name: String(at.key), ...(at.value as Row) }), at.continue()
      let sum = rows.reduce((s, r) => s + r.have, 0)
      for (const r of rows.sort((a, b) => a.used - b.used)) {
        if (sum <= LIMIT) break
        if (r.name === but) continue
        parts.delete(all(r.name))
        files.delete(r.name)
        sum -= r.have
      }
    }
  })
export const disk: Shelf = {
  take: async (name, n) => {
    const b = await ask<ArrayBuffer>('readonly', (parts, _, done) => {
      const r = parts.get([name, n])
      r.onsuccess = () => r.result && done(r.result as ArrayBuffer)
    })
    // Взяли с полки — значит, смотрят. Отдельно и следом: запись ждёт очереди, а чтение нет.
    if (b && !n)
      void ask('readwrite', (_, files) => {
        const f = files.get(name)
        f.onsuccess = () => f.result && files.put({ ...(f.result as Row), used: Date.now() }, name)
      })
    return b && new Uint8Array(b)
  },
  put: async (name, size, n, part) => {
    if (full) return
    await ask('readwrite', (parts, files) => {
      const f = files.get(name)
      f.onsuccess = () => {
        const was = f.result as Row | undefined, have = was?.size === size ? was.have : 0
        // Дыр на полке не бывает: кусок ложится только встык.
        if (have < n * PART) return
        parts.put(part.buffer, [name, n])
        files.put({ size, have: Math.max(have, n * PART + part.length), used: Date.now() } satisfies Row, name)
      }
    })
    if (!n || n * PART + part.length >= size) await trim(name)
  },
}

/** Маленький файл целиком — указатель, звук: с диска, а нет его там — с сети и на диск. */
export async function grab(url: string, wait: number, shelf: Shelf = disk): Promise<ArrayBuffer> {
  const name = nameOf(url), parts: Uint8Array[] = []
  for (let n = 0; name; n++) {
    const p = await shelf.take(name, n)
    if (p) parts.push(p)
    if (!p || p.length < PART) break
  }
  const size = parts.reduce((s, p) => s + p.length, 0)
  // Последний кусок всегда короче мегабайта: по нему видно, что файл здесь весь.
  if (parts.length && size % PART) {
    const out = new Uint8Array(size)
    parts.forEach((p, i) => out.set(p, i * PART))
    return out.buffer
  }
  const r = await fetch(url, { signal: AbortSignal.timeout(wait) })
  if (!r.ok) throw new Error('нет файла ' + url)
  const b = await r.arrayBuffer()
  if (name && b.byteLength % PART) void (async () => {
    for (let n = 0; n * PART < b.byteLength; n++) await shelf.put(name, b.byteLength, n, new Uint8Array(b.slice(n * PART, (n + 1) * PART)))
  })()
  return b
}
