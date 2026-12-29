/**
 * Один контекст WebGL на все снимки (06.10.2026, «лаунчер открылся криво»):
 * фигурки скинов (skinBody) и снимки наборов магазина (outfitSnapshot) держали
 * каждый свой невидимый движок, а с лобби, сундуками и вкладками браузер
 * упирался в предел контекстов — лобби не получало свой и оставалось пустым.
 *
 * Теперь движок снимков один на всё: работа идёт по одной через
 * `withSnapshotGl`, и перед работой другого хозяина прежний движок
 * освобождается (dispose + forceContextLoss). `releaseSnapshotGl` отдаёт
 * контекст сразу — так делает лобби, когда браузер не дал ему свой.
 */
export interface GlHolder {
  /** Освободить свой движок (вызывается только между работами). */
  release(): void
}

/**
 * Лента едет под рукой: ни одного снимка, пока она не встанет. Снимок — это сборка фигуры, кадр и чтение его из
 * видеокарты, 10–15 мс на M5 и 50–80 на слабом ПК: на прокрутке карточки давали рваный ход (24.12.2026). До снимка на
 * карточке стоит плоская фигура или превью, пустоты нет.
 */
const CALM_MS = 140
/** Нажали — человек ждёт ответа фигуры, а снимок держит ту же видеокарту: карточки уступают на эти миллисекунды. */
const PRESS_MS = 600
let calmAt = Number.NEGATIVE_INFINITY
const quiet = (ms: number) => () => (calmAt = Math.max(calmAt, performance.now() + ms))
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('scroll', quiet(CALM_MS), { capture: true, passive: true })
  window.addEventListener('pointerdown', quiet(PRESS_MS), { capture: true, passive: true })
}

/** О прокрутке браузер говорит только в начале кадра: после долгого снимка новость о ней ещё в пути, и без кадра снимки шли один за другим. */
const nextFrame = () =>
  new Promise<void>((ok) => {
    if (typeof requestAnimationFrame === 'undefined' || document.hidden) setTimeout(ok, 0)
    else requestAnimationFrame(() => setTimeout(ok, 0))
  })

async function stillPage(): Promise<void> {
  await nextFrame()
  for (let left; (left = calmAt - performance.now()) > 0; ) {
    await new Promise((ok) => setTimeout(ok, left))
    await nextFrame()
  }
}

interface Job {
  holder: GlHolder
  run: () => Promise<void>
}

const jobs: Job[] = []
let owner: GlHolder | null = null
let running = false
let pumping = false
/** Отдать контекст, как только кончится снимок, который идёт сейчас. */
let dropping = false
/** Сколько снимков подряд сделал нынешний хозяин. */
let streak = 0
/** Смена хозяина — это новый контекст и сборка шейдеров, 100–300 мс: сначала все его снимки, но другим тоже надо успеть. */
const IN_A_ROW = 12

function next(): Job {
  const mine = streak < IN_A_ROW
  const i = jobs.findIndex((j) => (j.holder === owner) === mine)
  return jobs.splice(Math.max(0, i), 1)[0]!
}

function letGo() {
  owner?.release()
  owner = null
  streak = 0
}

async function pump(): Promise<void> {
  if (pumping) return
  pumping = true
  while (jobs.length) {
    await stillPage()
    const job = next()
    if (owner && owner !== job.holder) letGo()
    owner = job.holder
    streak++
    running = true
    await job.run()
    running = false
    if (dropping) letGo()
    dropping = false
  }
  pumping = false
}

export function withSnapshotGl<T>(holder: GlHolder, job: () => Promise<T>): Promise<T> {
  return new Promise<T>((ok, fail) => {
    jobs.push({ holder, run: () => Promise.resolve().then(job).then(ok, fail) })
    void pump()
  })
}

/** Отдать контекст снимков. Посреди снимка не рвём — освободится после него. */
export function releaseSnapshotGl(): void {
  if (running) dropping = true
  else letGo()
}

/** Только для тестов: лента только что сдвинулась. */
export const _scrollForTest = () => void quiet(CALM_MS)()

/** Для тестов и замеров: чей движок сейчас жив. */
export const snapshotGlOwner = () => owner
