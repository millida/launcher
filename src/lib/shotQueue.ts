/** Очередь снимков (outfitSnapshot, itemArt): видимые плитки — первыми, ушедшие со страницы — никогда. */

/** На экране сейчас: 0 — видна, 1 — рядом (до полэкрана), 2 — далеко или не знаем. */
export function shotRank(el: Element | null | undefined, vh = typeof window === 'undefined' ? 0 : window.innerHeight): number {
  if (!el || !el.isConnected) return 2
  const r = el.getBoundingClientRect()
  if (!r.width && !r.height) return 2
  if (r.bottom > 0 && r.top < vh && r.right > 0 && r.left < (typeof window === 'undefined' ? 0 : window.innerWidth)) return 0
  return r.bottom > -vh / 2 && r.top < vh * 1.5 ? 1 : 2
}

/**
 * Index of the next job: first the tier (0 is the first frame of a tile, 1 a loop), then the most
 * visible, then the one that asked first. Every visible tile thus gets a frame before the first
 * loop starts.
 */
export function pickJob(list: { at: number; rank: number; tier?: number }[]): number {
  let best = -1
  for (let i = 0; i < list.length; i++) {
    const j = list[i]!
    const b = best < 0 ? null : list[best]!
    const jt = j.tier ?? 0
    const bt = b ? (b.tier ?? 0) : 0
    if (!b || jt < bt || (jt === bt && (j.rank < b.rank || (j.rank === b.rank && j.at < b.at)))) best = i
  }
  return best
}

type Ref = { deref(): Element | undefined }
const refTo = (el: Element): Ref => (typeof WeakRef === 'undefined' ? { deref: () => el } : new WeakRef(el))

/** Кому нужен снимок: карточки, что его попросили. `null` — просили не для карточки, снимок делается в любом случае. */
const wants = new Map<string, Ref[] | null>()

/** Карточка ждёт снимок `key`. Зовёт и та, что пришла второй: снимок у них один, и уход первой его не отменяет. */
export function wantShot(key: string, el: Element | null | undefined): void {
  const list = wants.get(key)
  if (list === null) return
  if (!el) return void wants.set(key, null)
  if (list) list.push(refTo(el))
  else wants.set(key, [refTo(el)])
}

/** Снимок готов: спрашивать больше некого. */
export const forgetWants = (key: string) => void wants.delete(key)

const waiting = (key: string): Element[] | null => {
  const list = wants.get(key)
  return list ? list.flatMap((r) => r.deref() ?? []).filter((el) => el.isConnected) : null
}

/**
 * Очередь снимков с приоритетом видимого (06.10.2026: «наборы долго коллажем»): движок один, снимки по одному, но
 * следующей берётся плитка, которая сейчас на экране, а не та, что раньше попросила (лента «Скидок дня» за краем окна
 * стояла впереди наборов). Между снимками — пауза в кадр, чтобы прокрутка не подвисала.
 *
 * Карточка ушла со страницы — её снимок не нужен. Раньше он ждал своей очереди: выход из магазина оставлял сотни снимков,
 * лобби делало их за спиной игрока, а каждый держал в памяти снятый экран (24.12.2026). Ответ такому — null, как сорванному.
 */
export function shotQueue(settled: () => Promise<void>) {
  type Job = { key: string; at: number; tier: number; run: () => Promise<unknown>; drop: () => void }
  let jobs: Job[] = []
  let busy = false
  let asked = 0

  const sweep = () => {
    const gone = jobs.filter((j) => waiting(j.key)?.length === 0)
    if (!gone.length) return
    jobs = jobs.filter((j) => !gone.includes(j))
    for (const j of gone) j.drop()
  }

  const pump = () => {
    sweep()
    if (busy || !jobs.length) return
    busy = true
    void settled()
      .then(() => {
        sweep()
        if (!jobs.length) return
        const i = pickJob(jobs.map((j) => ({ at: j.at, tier: j.tier, rank: Math.min(2, ...(waiting(j.key) ?? []).map((el) => shotRank(el))) })))
        return jobs.splice(i, 1)[0]!.run()
      })
      .catch(() => null)
      .then(() => {
        busy = false
        if (!jobs.length) return
        // Кадр отдыха между снимками: сборка модели держит поток.
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(pump, 0))
        else setTimeout(pump, 0)
      })
  }

  /** tier 0 is the first frame of a tile, 1 a loop: every visible tile gets a frame before the first loop. */
  return function enqueue<T>(key: string, run: () => Promise<T>, tier = 0): Promise<T | null> {
    return new Promise<T | null>((ok, fail) => {
      const done = () => forgetWants(key)
      jobs.push({
        key,
        at: asked++,
        tier,
        run: () => (done(), run().then(ok, fail)),
        drop: () => (done(), ok(null)),
      })
      pump()
    })
  }
}
