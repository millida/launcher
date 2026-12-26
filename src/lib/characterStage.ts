// Shared scene of the 3D character (light, pose). Cosmetic models are cached in IndexedDB. In development the local folder /__dev/cosmetic-models is used.
import { LAUNCHER_API } from './api'
import { idbGet, idbSet } from './idbCache'
import { spendWarm } from './warmBudget'
import type { SkinAnimId } from '../vendor/mine3d'
import { loadCosmeticModel } from './gameProfile'
import type { CosmeticModelFile } from './gameProfile'

/// Общее для всех сцен с персонажем: гардероб и главная показывают одну и ту же
/// фигуру, и свет, покой и набор движений у них не должны расходиться.

export const MILLIDA_LIGHT = {
  keyAzimuthDeg: 52,
  keyElevationDeg: 38,
  keyIntensity: 2.05,
  ambientIntensity: 0.32,
  fillIntensity: 0.46,
  shadowRadius: 4.8,
  shadowIntensity: 0.66,
}

/// Клипы автопоказа и их длительность. Анимации зациклены и не сообщают о
/// конце, поэтому каждая обрывается по времени: длительность подобрана кратно
/// периоду её собственного цикла, чтобы возврат в покой не резал позу пополам.
/// Из десяти анимаций взяты пять: sneak и glide уводят корпус за пределы сцены
/// 190x270 (position.y -1.5 и наклон -0.72), sad читается как ошибка, а run
/// раскачивает всю фигуру по x — выглядело как «персонаж уезжает вбок»
/// (владелец 23.09.2026).
/**
 * Свет витрины (снимки карточек и сцены наборов в магазине). Тени от
 * карты теней выключены: вещи из каталога (питомцы, реквизит эмоций) теней
 * не отбрасывают и не принимают, а тело отбрасывает — рядом с вороном или
 * поднятой для поцелуя рукой на фигуре появлялись тёмные пятна слева, без
 * видимой причины (владелец 06.10.2026: «рандомные тени»). Объём держат
 * заполняющий свет и мягкая тень-пятно под ногами — одинаково для всего.
 */
export const SHOP_LIGHT = { ...MILLIDA_LIGHT, castShadows: false, ambientIntensity: 0.4, fillIntensity: 0.62 }

/** Витрина: по кругу танец, поза, победа, взмах, оглядеться — без облачков. Смена раз в SHOP_SHOW_EVERY_MS. */
export const SHOP_SHOW: { id: SkinAnimId; ms: number }[] = [
  { id: 'dance', ms: 4245 },
  { id: 'cool', ms: 4500 },
  { id: 'victory', ms: 4054 },
  { id: 'wave', ms: 3770 },
  { id: 'look', ms: 7390 },
]
/** Новое движение витрины начинается раз в 6–8 с; пока клип доиграл, фигура стоит в покое. */
export const SHOP_SHOW_EVERY_MS: [number, number] = [6000, 8000]
/** Страница игрока: своя поза раз в 10–15 с. Танец и прыжки сюда не идут — фигура стоит вплотную к краям сцены. */
export const PORTRAIT_SHOW = SHOP_SHOW.filter((c) => c.id === 'cool' || c.id === 'wave' || c.id === 'look')
export const PORTRAIT_SHOW_EVERY_MS: [number, number] = [10_000, 15_000]
/** Показ вещи при примерке: один оборот и взмах. */
export const SHOP_TRY_SPIN_MS = 1100

export const IDLE_SHOW: { id: SkinAnimId; ms: number }[] = [
  { id: 'wave', ms: 3770 },
  { id: 'look', ms: 7390 },
  { id: 'cool', ms: 4500 },
  { id: 'dance', ms: 4245 },
  { id: 'victory', ms: 4054 },
]

export const IDLE_SHOW_FIRST_MIN = 1200
export const IDLE_SHOW_FIRST_MAX = 2500
export const IDLE_SHOW_GAP_MIN = 2500
export const IDLE_SHOW_GAP_MAX = 5000

export const between = (min: number, max: number) => min + Math.random() * (max - min)

/**
 * Кадр гардероба. Тело — меньше половины высоты сцены и чуть ниже середины:
 * крылья, шляпа и питомец на голове по умолчанию помещаются целиком, а
 * разглядеть мелочь можно колесом (владелец 24.09.2026: «персонаж дальше,
 * чтобы любые вещи помещались»). Было 0.58 по центру — крылья и питомец
 * упирались в край.
 */
export const FULL_FILL_Y = 0.44
/** Центр тела в координатах кадра (-1…1): ниже середины — место над головой. */
export const FULL_OFFSET_Y = -0.1

/** Сколько поворота даёт пиксель движения мыши. */
export const TURN_PER_PIXEL = 0.012

/**
 * Скачанные модели держим в памяти до конца сеанса: сервер отдаёт их под
 * суточный потолок, а на примерке одну и ту же вещь надевают и снимают
 * по нескольку раз.
 */
export const MODEL_CACHE = new Map<string, Promise<CosmeticModelFile | null>>()

/**
 * Модель с прошлого запуска берётся из IndexedDB без сети; старше шести часов
 * - обновляется в фоне. Новая вещь качается как раньше.
 */
const MODEL_REFRESH_MS = 6 * 3600_000
/** Копия, которую греют заранее, терпит дольше: видимых карточек много, а суточный потолок моделей один на игрока. */
const WARM_REFRESH_MS = 3 * 24 * 3600_000
// A copy older than this holds a drink that lies in the hand wrongly; the shop stores its shots for
// good, so such a copy is replaced before it is drawn instead of in the background.
const MODEL_FIXED_AT: Readonly<Record<string, number>> = {
  'geometry.hot_cocoa': Date.UTC(2026, 10, 24, 18),
  'geometry.boba_sip': Date.UTC(2026, 10, 25, 23),
}

async function storedModel(modelId: string, warm = false): Promise<CosmeticModelFile> {
  if (import.meta.env.CUP_BETA && /^geometry\.(cup27|hp26)_/.test(modelId)) {
    const local = await import('./cupFitAssets').then((m) => m.fitModel(modelId))
    if (local) return local
  }
  const key = 'cosmetic-model:' + modelId
  const row = await idbGet<CosmeticModelFile>(key)
  if (row && row.value && row.value.geometry && row.at >= (MODEL_FIXED_AT[modelId] ?? 0)) {
    if (warm ? Date.now() - row.at > WARM_REFRESH_MS && spendWarm() : Date.now() - row.at > MODEL_REFRESH_MS) {
      void loadCosmeticModel(modelId)
        .then((m) => m && m.geometry && idbSet(key, m))
        .catch(() => {})
    }
    return row.value
  }
  if (warm && !spendWarm()) throw new WarmLimit()
  const fresh = await loadCosmeticModel(modelId)
  if (fresh && fresh.geometry) void idbSet(key, fresh)
  return fresh
}

/** Суточный запас фоновой загрузки моделей исчерпан: вещь скачается по наведению. */
class WarmLimit extends Error {}

/** The file of every paired emote: it has no mesh, only clips. */
const DUO_MODEL = 'geometry.duo'

const MODEL_RETRY_MS = 1500
const MODEL_GIVE_UP_MS = 15_000

// The API sheds load with a 503 for a few seconds; one late retry keeps a try-on from failing on a blip.
function storedModelRetried(modelId: string): Promise<CosmeticModelFile> {
  return storedModel(modelId).catch(() => new Promise<void>((ok) => setTimeout(ok, MODEL_RETRY_MS)).then(() => storedModel(modelId)))
}

const MODEL_READY = new Map<string, CosmeticModelFile>()
/** Модель, если она уже в памяти: примерка ставит вещь в том же кадре, а не после очереди обещаний. */
export const modelNow = (modelId: string): CosmeticModelFile | undefined => MODEL_READY.get(modelId)

/**
 * Модель заранее, для карточки на экране: из памяти, с диска, а из сети — в пределах суточного запаса
 * (lib/warmBudget). Запас вышел или связь сорвалась — в память ничего не попадает, и наведение качает вещь само.
 */
export async function warmModel(modelId: string): Promise<void> {
  if (MODEL_CACHE.has(modelId) || warming.has(modelId)) return
  if (import.meta.env.DEV && devModels()) return void (await cosmeticModel(modelId))
  const task = storedModel(modelId, true).catch(() => null)
  warming.set(modelId, task)
  const file = await task
  warming.delete(modelId)
  if (file) await cosmeticModel(modelId, file)
}
/** Модели, которые греются сейчас: наведение ждёт тот же запрос, а не шлёт второй. */
const warming = new Map<string, Promise<CosmeticModelFile | null>>()

export function cosmeticModel(modelId: string, stored?: CosmeticModelFile): Promise<CosmeticModelFile | null> {
  const ready = MODEL_CACHE.get(modelId)
  if (ready) return ready
  // Неудачу не держим: сорванный запрос иначе запоминал бы вещь как пустую до
  // перезапуска, и примерка у неё не работала бы весь вечер.
  // Запрос без ответа не держит примерку вечно: через MODEL_GIVE_UP_MS вещь считается не загрузившейся (и в память не попадает).
  const slow = new Promise<null>((ok) => setTimeout(() => ok(null), MODEL_GIVE_UP_MS))
  const warm = warming.get(modelId)
  const asked = Promise.race([stored ? Promise.resolve(stored) : import.meta.env.DEV && devModels() ? devModel(modelId).then((m) => m ?? storedModel(modelId)) : warm ? warm.then((m) => m ?? storedModelRetried(modelId)) : storedModelRetried(modelId), slow])
    .then((m) => {
      if (!m) MODEL_CACHE.delete(modelId)
      return m
    })
    .catch(() => {
      MODEL_CACHE.delete(modelId)
      return null
    })
    .then((m) => (modelId === DUO_MODEL ? import('./duoModel').then((d) => d.withDuoClips(m)).catch(() => m) : m))
    .then((m) => {
      if (m && MODEL_CACHE.get(modelId) === asked) MODEL_READY.set(modelId, m)
      return m
    })
  MODEL_CACHE.set(modelId, asked)
  return asked
}

/**
 * Только dev: в ?preview (и в витрине экономики) модели берутся из репозитория
 * мода через dev-сервер Vite (scripts/dev-cosmetic-models.mjs) — прод отдаёт их
 * лишь вошедшему, и демо-персонаж стоял голым. В сборке ветки нет.
 */
function devModels(): boolean {
  try {
    return (
      !('__TAURI_INTERNALS__' in window) &&
      (new URLSearchParams(location.search).has('preview') || import.meta.env.VITE_ECONOMY_SHOWCASE === '1')
    )
  } catch {
    return false
  }
}

function devModel(modelId: string): Promise<CosmeticModelFile | null> {
  return fetch('/__dev/cosmetic-models/' + encodeURIComponent(modelId))
    .then((r) => (r.ok ? (r.json() as Promise<CosmeticModelFile>) : null))
    .then((m) => (m && m.geometry ? m : null))
    .catch(() => null)
}

/** Скин по нику — тот же адрес, что у гардероба. */
export const nickSkinUrl = (nick: string) => LAUNCHER_API + '/heads/skin/' + encodeURIComponent(nick)
/** Скин для публичных мест (топ): сервер подменяет непроверенный и недопустимый стандартным. */
export const safeSkinUrl = (nick: string) => nickSkinUrl(nick) + '?safe=1'

/**
 * Снести сцену и отдать её графический контекст сразу. mine3d.dispose() зовёт
 * renderer.dispose(), но контекст WebGL остаётся жить до сборки мусора, а экраны
 * лаунчера пересоздают сцену при каждом заходе. В WKWebView контекстов мало:
 * при переполнении браузер отбирает самый старый — и живой персонаж оставался
 * без скина (владелец 23.09.2026: «иногда скины пропадают»).
 */
export function releaseEngine(engine: { dispose(): void }): void {
  const renderer = (engine as unknown as { renderer?: { forceContextLoss?: () => void } }).renderer
  engine.dispose()
  try {
    renderer?.forceContextLoss?.()
  } catch {}
}

/**
 * One frame of a scene whose loop stands still. The loop takes a single turn
 * and is stopped again: the picture matches a live frame, and the scene does
 * not go back to rendering over the game.
 */
export function paintStill(engine: { start(): void; stop(): void }): void {
  engine.start()
  engine.stop()
}

type Ndc = { minX: number; maxX: number; minY: number; maxY: number }

/**
 * Где встаёт ник: по центру тела и над самой высокой вещью. Кадр движок
 * считает по одному телу, а габарит с вещами отдаёт отдельно (outfit) —
 * центр по нему съезжал бы за крылом. Выше края кадра ник не уходит.
 */
export function tagBox(r: { ndc: Ndc; outfit?: Ndc }): { minX: number; maxX: number; maxY: number } {
  const top = Math.max(r.ndc.maxY, r.outfit ? r.outfit.maxY : r.ndc.maxY)
  return { minX: r.ndc.minX, maxX: r.ndc.maxX, maxY: Math.min(top, 0.9) }
}

/** Кадр фигуры лобби — в lib/lobbyFrame: его же читает стартовая заглушка (LobbyFigure). */
export { lobbyFrame } from './lobbyFrame'

/**
 * Где клик по лобби ведёт в «Мой скин»: коробка вокруг самой фигуры, а не
 * вся сцена на 80% ширины окна (владелец 25.09.2026: «кликаю далеко от
 * персонажа и попадаю в гардероб»). На окне по умолчанию площадь вдвое
 * меньше прежней: ширина — полтора роста, по высоте запас над головой.
 */
export const LOBBY_HIT_WIDTH = 1.5
export const LOBBY_HIT_ABOVE = 0.3
export const LOBBY_HIT_BELOW = 0.1

export function lobbyHitBox(ndc: Ndc, w: number, h: number): { left: number; top: number; width: number; height: number } {
  const top = ((1 - ndc.maxY) / 2) * h
  const bottom = ((1 - ndc.minY) / 2) * h
  const tall = Math.max(0, bottom - top)
  const cx = ((ndc.minX + ndc.maxX) / 2 + 1) / 2 * w
  const width = Math.min(w, tall * LOBBY_HIT_WIDTH)
  const y0 = Math.max(0, top - tall * LOBBY_HIT_ABOVE)
  const y1 = Math.min(h, bottom + tall * LOBBY_HIT_BELOW)
  return { left: Math.max(0, cx - width / 2), top: y0, width, height: Math.max(0, y1 - y0) }
}
