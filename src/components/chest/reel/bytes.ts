/**
 * Ролик приезжает по порядку, как снят, поэтому играть можно с первых мегабайт, а не ждать весь файл. Удар ждёт только
 * свой кусок. Начать можно и с середины — для развязки без сцены.
 */
import { disk, nameOf, PART, type Shelf } from './shelf'

/** Столько без единого байта — связи нет. */
const STALL_MS = 15000
/** Оборвалось на полпути: столько пробуем вернуться. Сундук ждёт молчащую сеть чуть дольше (MUTE_MS в chest.ts). */
const BACK_MS = 7000

/** Что знаем о связи: сколько байт пришло всего и с какой скоростью (байт/с, 0 — ещё не мерили). */
export const net = { got: 0, rate: 0 }
/** Меньше этого скорость не мерим: первые килобайты идут рывками. */
const SAMPLE = 400_000

export class Bytes {
  readonly data: Uint8Array
  /** До какого места файла всё уже здесь. */
  have: number
  lost = false
  /** Докуда качаем: у витрины только вход. */
  private limit: number
  private idle = false
  private wait: { to: number; ok: () => void; no: (e: Error) => void }[] = []
  private cut: AbortController | null = null
  private quit = false
  /** Которая по счёту загрузка: бросили и тут же попросили снова — прежняя ещё не узнала об этом и сама не продолжается. */
  private turn = 0
  /** Имя на диске; пусто — не храним: начат с середины или без отпечатка в имени. */
  private readonly name: string
  /** Сколько кусков уже на диске или едет туда; пишем по одному. */
  private laid = 0
  private laying = Promise.resolve()
  constructor(private readonly url: string, readonly size: number, readonly from = 0, private readonly shelf: Shelf = disk) {
    this.name = from ? '' : nameOf(url)
    this.data = new Uint8Array(size)
    this.have = from
    this.limit = size
    this.start()
  }
  private start() {
    const my = ++this.turn
    this.idle = false
    // Место остановки ставят сразу после создания: первый запрос уходит уже с ним.
    void Promise.resolve()
      .then(() => this.shelved(my))
      .then(() => this.whole(this.url, my))
      .then(() => my === this.turn && (this.idle = true))
      .catch(() => my === this.turn && !this.quit && this.fail())
  }
  /** Этот файл не понадобится: связь отдаём другому. Просто не читать мало — браузер докачивает впрок. */
  drop() {
    if (this.have >= this.size) return
    this.quit = true
    this.turn++
    this.cut?.abort()
  }
  /** Сначала то, что уже на диске: дальше сеть продолжает с этого места. */
  private async shelved(my: number) {
    while (this.name && this.have < this.limit) {
      const n = Math.floor(this.have / PART), at = n * PART, part = await this.shelf.take(this.name, n)
      if (my !== this.turn) throw new Error('ролик брошен')
      if (!part || part.length !== Math.min(PART, this.size - at)) return
      this.laid = Math.max(this.laid, n + 1)
      this.data.set(part.subarray(this.have - at), this.have)
      this.came(at + part.length)
    }
  }
  /** Приехало до этого места: будим тех, кто ждал. */
  private came(to: number) {
    this.have = to
    this.wait = this.wait.filter((w) => (this.have >= w.to ? (w.ok(), false) : true))
  }
  /** Целые куски — на диск. */
  private lay() {
    for (let a: number; this.name && (a = this.laid * PART) < this.size && this.have >= Math.min(a + PART, this.size); this.laid++) {
      const n = this.laid, part = this.data.slice(a, Math.min(a + PART, this.size))
      this.laying = this.laying.then(() => this.shelf.put(this.name, this.size, n, part)).catch(() => {})
    }
  }
  /** Оборвалось — продолжаем с того же места: лифт и смена точки доступа — это несколько секунд. Ничего не приехало вовсе — три попытки. */
  private async whole(url: string, my: number) {
    for (let miss = 0, last = performance.now(); my === this.turn && this.have < this.limit; ) {
      const was = this.have
      try {
        await this.run(url, my)
        miss = 0
      } catch (e) {
        if (this.have > was) (miss = 0), (last = performance.now())
        else miss++
        if (my !== this.turn || (miss >= 3 && (this.have === this.from || performance.now() - last > BACK_MS))) throw e
        await new Promise((ok) => setTimeout(ok, Math.min(300 * 3 ** miss, this.have === this.from ? Infinity : 1200)))
        if (my !== this.turn) throw e
      }
    }
  }
  private async run(url: string, my: number) {
    const stop = (this.cut = new AbortController()), start = this.have
    let timer = setTimeout(() => stop.abort(), STALL_MS), t0 = 0, sum = 0
    try {
      const r = await fetch(url, { signal: stop.signal, ...(start && { headers: { Range: `bytes=${start}-` } }) })
      if (!r.ok || !r.body) throw new Error('нет ролика')
      // Сервер мог не понять просьбу о середине и отдать файл с начала.
      let at = r.status === 206 ? start : 0
      const read = r.body.getReader()
      while (this.have < this.limit) {
        clearTimeout(timer)
        timer = setTimeout(() => stop.abort(), STALL_MS)
        const { done, value } = await read.read()
        if (my !== this.turn) throw new Error('ролик брошен')
        if (done) throw new Error('ролик оборвался')
        const now = performance.now()
        net.got += value.length
        if (!t0) (t0 = now), (sum = 0)
        else if ((sum += value.length) >= SAMPLE) (net.rate = (sum * 1000) / Math.max(1, now - t0)), (t0 = now), (sum = 0)
        const end = Math.min(this.size, at + value.length)
        // Кладём только новое и только встык: дыр в файле не бывает.
        if (end > this.have) this.data.set(value.subarray(this.have - at, end - at), this.have), this.came(end), this.lay()
        at += value.length
      }
      // Обрываем запрос, а не перестаём читать: иначе браузер докачал бы впрок ещё несколько мегабайт.
      void read.cancel().catch(() => {})
      if (this.have < this.size) stop.abort()
    } finally {
      clearTimeout(timer)
      if (my !== this.turn) stop.abort()
    }
  }
  private fail() {
    this.lost = true
    for (const w of this.wait) w.no(new Error('ролик не доехал'))
    this.wait = []
  }
  /** Дождаться места в файле. */
  reach(to: number): Promise<void> {
    if (this.have >= to) return Promise.resolve()
    if (this.lost) return Promise.reject(new Error('ролик не доехал'))
    return new Promise((ok, no) => this.wait.push({ to, ok, no }))
  }
  /** Качаем только начало, до этого места: сундук ещё не купили. */
  hold(to: number) {
    this.limit = Math.max(this.have, Math.min(this.size, to))
  }
  /** Нужен целиком. Брошенный или остановленный продолжается с того же байта. */
  free() {
    this.limit = this.size
    if (!this.quit && !this.idle) return
    this.quit = false
    if (this.have < this.size) this.start()
  }
}
