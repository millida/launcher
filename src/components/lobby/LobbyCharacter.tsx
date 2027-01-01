import { lobbyMotion } from './lobbyMotion'
import { useGame } from '../../state/game'
import { useEffect, useMemo, useRef, useState } from 'react'
import { throttleTail } from '../../lib/throttleTail'
import { whenIdle } from '../../lib/idle'
import { mark3dLoaded } from '../../lib/lazy3d'
import { saveLobbyStill, stageGeom, type StageGeom } from '../../lib/lobbyStill'
import { loadMine3d } from '../../lib/mine3d'
import type { Mine3dModule } from '../../lib/mine3d'
import type { SkinAnimation, SkinViewEngine } from '../../vendor/mine3d'
import { textureSource } from '../../lib/textureSource'
import { keepSpareSkin, spareSkin } from '../../lib/spareSkin'
import { cancelBeat, requestBeat } from '../../lib/beat'
import { loadImg } from '../../lib/skinArms'
import { loadLookSkin, nickLookSkin, type LookSkin } from '../../lib/lobbySkin'
import { guestLook } from '../../lib/guestHero'
import { keepLookOutfit, keepLookSkin, keptLookOutfit, keptLookSkin } from '../../lib/lookCache'
import { lookHint } from '../../lib/lookHint'
import { playerUuid } from '../../lib/playerUuid'
import { noted } from '../../lib/noted'
import { useLaunchHero } from '../../motion/launch/useLaunchHero'
import { useHeroNumber } from '../../motion/plinth/useHeroNumber'
import { usePlinth } from '../../motion/plinth/usePlinth'
import { useViewPrefs } from '../../state/viewPrefs'
import { useLiteMode } from '../../lib/liteMode'
import { picture, pictureNow, wornItem } from '../../lib/wearReady'
import { splitVariantCode } from '../../lib/variantNames'
import { LOOK_EVENT, catalogKnowing, catalogNow, loadCosmeticCatalog, loadWornCosmetics, lookVersion } from '../../lib/gameProfile'
import type { CosmeticItem } from '../../lib/gameProfile'
import { useHasMillida } from '../../state/auth'
import { getAccount, lookOwner, useAccounts } from '../../state/accounts'
import { buildCosmetic } from '../../lib/cosmeticModel'
import { keepWingsOpen } from '../../lib/wingsOpen'
import { wearParticles, type ParticleShow } from '../../lib/cosmeticParticles'
import { SHOWCASE_WARM_SECONDS, fittingParticlesStill, hasParticles, particlesOf, particlesStill } from '../../lib/cosmeticParticleData'
import { HeroBurst } from '../../lib/heroBurst'
import { onLanding } from '../../state/buyMoment'
import { glide } from '../../lib/glide'
import { PLINTH_LIFT, putShadow } from '../../lib/heroRoom'
import { lobbyFigureBox } from '../../lib/lobbyFrame'
import { CLOTH_ASIDE, TURN_MS, stanceOf, stanceYaw, type Stance } from '../../lib/facing'
import { NO_GL, PORTRAIT_FILL, SHOP_FILL, portraitFill, portraitFit, shopDrop, shopFill, shopFit, WHOLE_EDGE } from '../../lib/shopFrame'
import { hidesRegularCape, maskUrls, pieceCover } from '../../lib/cosmeticCover'
import { maskedSkin } from '../../lib/maskedSkin'
import { CosmeticEmote, emoteClip } from '../../lib/cosmeticEmote'
import { duoPair, showPartner } from '../../lib/duoPreview'
import { emoteSequence } from '../../lib/emoteSequence'
import { readAnimations } from '../../lib/cosmeticAnimation'
import { emoteShowMs, showPicker, skinMaskEmote, wornEmoteLoops } from '../../lib/lobbyShow'
import { lookAfterFailedRead, lookAfterRead, lookStages } from '../../lib/lobbyLook'
import { onRealtimeLiveChange } from '../../lib/realtime'
import { defaultVariant } from '../../lib/cosmeticVariants'
import { noteContextCreated, noteContextLost } from '../../lib/gpuLite'
import { webviewFailure } from '../../lib/webviewHealth'
import { Vector3 } from 'three'
import { heroToShop } from '../../lib/heroTap'
import { lightHero } from '../../motion/pet/light'
import { Pet } from '../../motion/pet/pet'
import { usePetNews } from '../../motion/pet/usePetNews'
import { musicClock } from '../../motion/pet/musicClock'
import { backdropLive, onRenderGate } from '../../lib/renderGate'
import { currentSceneFpsCap } from '../../lib/deviceTier'
import {
  IDLE_SHOW,
  SHOP_LIGHT,
  IDLE_SHOW_FIRST_MAX,
  IDLE_SHOW_FIRST_MIN,
  IDLE_SHOW_GAP_MAX,
  IDLE_SHOW_GAP_MIN,
  MILLIDA_LIGHT,
  TURN_PER_PIXEL,
  between,
  cosmeticModel,
  modelHere,
  modelNow,
  releaseEngine,
  paintStill,
  nickSkinUrl,
  lobbyFrame,
  lobbyHitBox,
} from '../../lib/characterStage'
import { releaseSnapshotGl } from '../../lib/glPool'
import { PartyOverlay, usePartyStage } from './PartyStage'
import { heroSpot, keep, notify, useHeroStage } from './lobbyKeep'
import { useT } from '../../i18n'
import { useWornCount } from '../../state/worn'

/** Во что одет игрок: то же, что видят другие на сервере. */
interface Look {
  skin: string
  slim: boolean
  cape: string | null
  /** Надетые вещи с уже выбранной текстурой варианта. */
  items: { item: CosmeticItem; texture: string | undefined; glow?: string }[]
  /** Эмоции для автопоказа в лобби — из каталога, по списку LOBBY_EMOTES. */
  show: CosmeticItem[]
  /** Витрина: для какого состава вещей собран образ. */
  dressKey?: string
  /** Образ с прошлого раза, пока не ответила сеть: показываем, но в снимок следующему запуску не берём. */
  provisional?: boolean
  /** Каталог или надетые вещи не ответили: пустой список тут значит «не знаем», а не «ничего не надето». */
  outfitFailed?: boolean
  skinFailed?: boolean
}

/**
 * Эмоции, которые персонаж сам изредка играет в лобби: только те, что читаются
 * спереди стоя. Полёты, сидячие и лёжа, сальто, «червяк» и бег сюда не идут —
 * фигура уходит из кадра или ложится (приказ владельца 23.09.2026).
 */
const LOBBY_EMOTES = [
  '67',
  'EXCLAIMED_POINT',
  'ANIME_LOVE',
  'WAVE_R',
  'DAB',
  'CLAP',
  'YES',
  'KISS',
  'FLOSS',
  'WHIP_NAE',
  'SHUFFLE_DANCE',
  'VIBE_DANCE',
  'HYPERPOP_DANCE',
  'TAUNT_DANCE',
  'PIGLIN_VICTORY',
  'EVIL_LAUGH',
  'WHEW',
  // Тренды (ноябрь 2026). Без «Дикого танца» (размах уводит из кадра),
  // «Пингвина» (уходит спиной) и «Пиббла» (доска под ногами).
  'MOG',
  'SHOULDER_BOUNCE',
  'LAST_DANCE',
  'TAKE_PHONE',
  'NELUBOV',
  'MURMULI',
  'SHE_BUGGING',
  'VIELLEICHT',
  'KNIGHT_KITTEN',
  'RUNWAY_WALK',
]

/** Встроенные движения, если эмоции не доехали. */
const BUILTIN_SHOW = IDLE_SHOW

/** Последний образ: при возврате на главную персонаж надевается сразу. */
let lastLook: Look | null = null

/**
 * The picture the lobby figure wore last. Every visit builds a new scene with a
 * bare figure, and the skin reaches it only after its textures are asked for
 * again: one stalled answer left the lobby empty for as long as the request
 * lived. The new scene wears this picture at once and swaps it when the real
 * one arrives. The decoded picture is kept, not its address: an address would
 * wait on the same network.
 */
let lastSkin: { nick: string; key: string; src: string; picture: HTMLImageElement } | null = null
/** Scenes that already wear a skin: only a bare one takes the kept picture. */
const dressed = new WeakSet<object>()

/** Тот же ли образ: иначе повторное надевание дёргает кадр на ровном месте. */
/** Состав вещей: по нему вещи надеваются заново. Другой адрес той же картинки скина их не снимает. */
/** Что уже стоит на фигуре витрины: чья сцена, какая картинка и по какому прочтению образа. */
type OnFigure = { engine: SkinViewEngine; key: string; base: Look | null }
const holds = (on: OnFigure | null, engine: SkinViewEngine, key: string, base: Look | null) => !!on && on.engine === engine && on.key === key && on.base === base

type Dress = { key: string; items: Look['items'] }
const BARE: Dress = { key: '', items: [] }
/** Образ примерки из каталога в памяти; null — каталога ещё нет или он не знает вещь. */
function dressOf(key: string): Dress | null {
  if (!key) return BARE
  const cat = catalogNow()
  if (!cat) return null
  const items: Look['items'] = []
  for (const code of key.split(',')) {
    const worn = wornItem(cat.items || [], code)
    if (!worn) return null
    items.push(worn)
  }
  return { key, items }
}

const outfitKey = (l: Look | null) =>
  l ? [l.slim, l.dressKey ?? '', l.items.map((x) => x.item.id + ':' + (x.texture || '')).join(',')].join('|') : ''

const lookKey = (l: Look | null) =>
  l ? [l.skin, l.slim, l.cape, l.items.map((x) => x.item.id + ':' + (x.texture || '')).join(',')].join('|') : ''

/** Сколько раз пробуем снять заглушку лобби за показ (эмоции, пустой кадр). */
const STILL_TRIES = 5
/** Тишина перед снимком заглушки, мс: короткая — игрок, быстро ушедший с главной, снимок всё равно оставит. */
const STILL_QUIET_MS = 300

type Movable = { position?: { x: number; z: number } }

/**
 * Эмоция не должна уводить фигуру с места: корень по горизонтали прибит
 * к центру сцены после каждого кадра клипа (владелец 23.09.2026).
 */
function pinned<A extends { update(player: unknown, dt: number): void }>(anim: A): A {
  const step = anim.update.bind(anim)
  anim.update = (player: unknown, dt: number) => {
    step(player, dt)
    const root = player as Movable
    if (root.position) {
      root.position.x = 0
      root.position.z = 0
    }
  }
  return anim
}

/**
 * How long the figure waits for its worn items before it stands in its skin
 * alone. A stalled catalog or outfit answer used to hold the whole look, and
 * with no look there is no figure, no nametag and no watchdog to reveal them.
 */
const OUTFIT_WAIT_MS = 2500


/**
 * How long the figure waits for the wardrobe before it stands in the skin found
 * by nick. The wardrobe answer has no limit of its own, and while it hung the
 * scene stayed empty; the wardrobe skin replaces the stand-in when it arrives.
 */
const WARDROBE_WAIT_MS = 3500
/** Главный герой магазина: скин уже на нём, а вещи ещё едут — столько ждём их, потом показываем героя, и вещи встают по приходу. */
const CLOTHES_WAIT_MS = 400

/** Герой в покое рисуется в общем такте со снегом и волной (lib/beat). */
const REST_PACE = { request: requestBeat, cancel: cancelBeat }


/** Через сколько снова спросить скин, который не скачался. */
const SKIN_AGAIN_MS = [4000, 12000, 30000, 60000]

function loadLook(nick: string, signedIn: boolean): { first: Promise<Look>; full: Promise<Look> } {
  const skin = loadLookSkin(nick, signedIn)
  const staged = lookStages<LookSkin, Pick<Look, 'items' | 'show' | 'outfitFailed'>>(
    {
      skin,
      nickSkin: () => nickLookSkin(nick),
      outfit: loadLookOutfit(signedIn),
      noOutfit: { items: [], show: [] },
    },
    { skinMs: WARDROBE_WAIT_MS, outfitMs: OUTFIT_WAIT_MS },
  )
  void skin.then((s) => keepLookSkin(nick, s), noted('lobby-look-keep'))
  // С прошлого раза — скин и вещи: первый кадр уже одет, а не голый скин до ответа сети.
  // Гостю запомненный образ не нужен: герой лежит в сборке, а прошлый запуск был с другим.
  const first = Promise.all([guestLook(signedIn) ? null : keptLookSkin(nick), signedIn ? keptLookOutfit<Look['items'][number]>(nick) : []]).then(
    ([k, items]): Promise<Look> => (k ? Promise.resolve({ ...k, items, show: [] }) : staged.first),
  )
  return { first, full: staged.full }
}

/** Образ, запрошенный заранее (prefetchLobbyLook): сцена берёт его, а не просит заново. */
let prefetched: { key: string; at: number; look: ReturnType<typeof loadLook> } | null = null
/** Заранее запрошенный образ годен недолго: заход в лобби должен видеть свежий (смена на сайте). */
const PREFETCH_FRESH_MS = 15_000
const lookAsk = (nick: string, signedIn: boolean) => nick + '|' + signedIn + '|' + lookVersion

/** Начать грузить образ, пока сцена ещё не собрана (первый кадр лобби, LobbyFigure). */
export function prefetchLobbyLook(nick: string, signedIn: boolean): void {
  const key = lookAsk(nick, signedIn)
  if (prefetched?.key !== key || Date.now() - prefetched.at > PREFETCH_FRESH_MS) prefetched = { key, at: Date.now(), look: loadLook(nick, signedIn) }
}

function takeLook(nick: string, signedIn: boolean): ReturnType<typeof loadLook> {
  const p = prefetched
  prefetched = null
  return p && p.key === lookAsk(nick, signedIn) && Date.now() - p.at <= PREFETCH_FRESH_MS ? p.look : loadLook(nick, signedIn)
}

/** Вне лобби образ меняют гардероб и магазин («Надеть»): отложенная сцена переодевается, когда
 *  интерфейс затих, — не в такте, где открывается гардероб и надеваются вещи (кнопки подвисали). */
const AWAY_LOOK_QUIET_MS = 1000
const AWAY_LOOK_MAX_MS = 8000

async function loadLookOutfit(signedIn: boolean): Promise<Pick<Look, 'items' | 'show' | 'outfitFailed'>> {
  const look: Pick<Look, 'items' | 'show' | 'outfitFailed'> = { items: [], show: [] }
  let failed = false
  const catalogAsked = loadCosmeticCatalog().catch(() => {
    failed = true
    return { items: [] as CosmeticItem[] }
  })
  const pickShow = (items: CosmeticItem[]) =>
    LOBBY_EMOTES.map((id) => items.find((c) => c.id === id)).filter((c): c is CosmeticItem => Boolean(c && c.model))
  if (!signedIn) {
    useWornCount.setState({ count: 0 })
    look.show = pickShow((await catalogAsked).items || [])
    return look
  }
  // Вещи только что надели здесь же (lib/lookHint) — тот список, что приняла служба, без запросов.
  const applied = lookHint(lookOwner())?.worn
  const [catalog, worn] = await Promise.all([
    catalogAsked,
    applied ??
      playerUuid()
        .then((uuid) => (uuid ? loadWornCosmetics(uuid) : []))
        .catch(() => {
          failed = true
          return []
        }),
  ])
  look.show = pickShow(catalog.items || [])
  // Unread is not «wears nothing»: the line about the switched-off mod waits for a real answer.
  if (!failed) useWornCount.setState({ count: worn.filter((w) => w.slot !== 'EMOTE').length })
  // Каталог в памяти живёт час: надетую вещь, которой в нём ещё нет, досматриваем в свежем.
  const known = worn.length ? await catalogKnowing(worn.map((w) => w.id)).catch(() => catalog) : catalog
  for (const w of worn) {
    // Служба отдаёт базовый код вещи; если ответ пришёл раньше каталога, fromServer
    // не развернул его в «КОД~расцветка» — ищем карточку по baseId и имени расцветки.
    const all = known.items || []
    const item =
      all.find((c) => c.id === w.id) ??
      all.find((c) => c.baseId === w.id && c.variants?.[0]?.name === w.variant) ??
      all.find((c) => c.baseId === w.id)
    if (!item || !item.model) continue
    const list = item.variants ?? []
    const variant = list.find((v) => v.name === w.variant) ?? (list.length ? defaultVariant(list) : null)
    look.items.push({ item, texture: variant?.texture ?? item.texture, glow: variant?.emissive ?? item.emissive })
  }
  if (failed) look.outfitFailed = true
  return look
}

/**
 * Персонаж на главной — тот, которого собирают в «Персонаже»: скин, плащ и
 * вся надетая косметика. Голый скин по умолчанию выглядит скучно, и это
 * задумано: главная — витрина того, что человек на себя надел.
 *
 * Фигуру крутят мышью, как в гардеробе; щелчок по ней открывает магазин (lib/heroTap):
 * клик по пустой сцене уводил туда случайно.
 */
/** Настроение эмоции по названию: облачко показывает смайл того же тона. */
export type EmoteMood = 'happy' | 'sad' | 'love' | 'angry' | 'think' | 'cool' | 'wow' | 'sleepy'

/**
 * Настроение, которое название угадывает неверно: «Нелюбовь» по слову —
 * сердечки, а это грусть.
 */
const EMOTE_MOOD: Record<string, EmoteMood> = {
  MOG: 'cool',
  SHE_BUGGING: 'cool',
  KNIGHT_KITTEN: 'cool',
  SURF_PIBBLE: 'cool',
  RUNWAY_WALK: 'cool',
  NELUBOV: 'sad',
  NIHIL_PENGUIN: 'sad',
  TAKE_PHONE: 'cool',
  MANIAC_DANCE: 'wow',
}

function emoteMood(name: string, id?: string): EmoteMood {
  const known = id ? EMOTE_MOOD[id] : undefined
  if (known) return known
  const n = name.toLowerCase()
  if (/sad|cry|tear|груст|плач|слез|печал|рыда/.test(n)) return 'sad'
  if (/love|heart|kiss|hug|любов|серд|поцел|обним/.test(n)) return 'love'
  if (/angry|rage|mad|зл|ярост|бешен/.test(n)) return 'angry'
  if (/think|look|hmm|дума|смотр|огляд/.test(n)) return 'think'
  if (/cool|swag|крут|стил/.test(n)) return 'cool'
  if (/sleep|yawn|tired|сон|сп(ит|ать)|зев|устал/.test(n)) return 'sleepy'
  if (/wow|shock|scare|surpr|удив|испуг|шок/.test(n)) return 'wow'
  return 'happy'
}

/** Головные уборы: общий кадр → голова (fillY, offsetY — как у fitPlayerToFrame), поворот головой к зрителю. */
// Крупный план только для шляп: шлем, капюшон или балаклава (HEAD) закрывают всю голову, и вблизи на сцене остаётся один куб.
const HEAD_SLOTS = new Set(['HAT'])
const HEAD_ZOOM = false
/** Холст ровно по сцене: стили экрана лобби при входе сразу в магазин ещё не загружены, и он вставал в размер своего буфера, вдвое больше. */
const FILL = { display: 'block', width: '100%', height: '100%' } as const
/** Щелчок по герою лобби: столько видно прыжок до перехода в магазин. */
const HOP_MS = 250
/** Витрина: голова идёт за курсором по карточкам, плечи почти стоят — вещь на герое видно (владелец 23 и 26.12.2026). */
const SHOP_GAZE = { reach: 0.85, shoulders: 0.12 }
/** Корпус фигуры витрины в клипах — в пределах 10° от взгляда на игрока (7° стойка + 3° движение). */
const SHOP_STEADY = 0.05
const HEAD_FILL = 1.9
const HEAD_OFFSET = -1.5
const HEAD_TURN = 0.32
const lerp = (a: number, b: number, k: number) => a + (b - a) * k

export function LobbyCharacter({
  on,
  dress,
  shop,
  early,
  portrait,
  number: given,
  fill: height = SHOP_FILL,
  whole,
  cape,
  skinOverride,
  lead,
  emoteReplay,
  behind,
  onDressed,
  onShown,
  onHidden,
}: {
  on: boolean
  /**
   * Витрина магазина (v2, 06.10.2026): вместо надетого на игроке стоят эти вещи
   * поверх его скина и плаща. Без ника, эмоций и перехода в гардероб.
   */
  dress?: { code: string }[]
  shop?: boolean
  /** Главный герой магазина: первый раз показать его, не дожидаясь вещей. */
  early?: boolean
  /** Страница игрока (вместе с `shop`): фигура крупно и целиком, голова идёт за курсором, позы реже. */
  portrait?: boolean
  /** Страница игрока: номер вещи на пьедестале под ним. */
  number?: number | null
  /** Витрина: рост фигуры, доля высоты сцены. */
  fill?: number
  /** Витрина: не выше `fill`, а с высокой или широкой вещью мельче — вещь видна целиком. */
  whole?: boolean
  /** Плащ вместо своего: на чужой странице плаща зрителя быть не должно (null). */
  cape?: string | null
  /** Витрина: примерка скина — этот скин вместо надетого. */
  skinOverride?: { url: string; slim: boolean } | null
  /** Витрина: код вещи, на которую смотрят. Она за спиной — фигура показывает спину. */
  lead?: string
  /** Explicit try-on can replay an emote after its hover preview has ended. */
  emoteReplay?: number
  /** Витрина: показать со спины (итог сундуков). */
  behind?: boolean
  /** Витрина: сколько вещей из `dress` встало на фигуру (0 — 3D не вышло, покажи превью). */
  onDressed?: (n: number) => void
  /** Лобби: фигура одета и показана — снимок-заглушка (LobbyFigure) можно убирать. */
  onShown?: () => void
  /** Лобби: показанной 3D-фигуры больше нет (контекст WebGL потерян, новый не дали) — нужна заглушка. */
  onHidden?: () => void
}) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<SkinViewEngine | null>(null)
  /** Кручение, взгляд и чувства фигуры (motion/pet). */
  const pet = useRef<Pet | null>(null)
  const activeId = useAccounts((s) => s.active)
  // Сессия Millida поднимается из хранилища уже после первого кадра, а лобби
  // монтируется сразу: без этой зависимости образ читался «без входа» и вещи
  // не появлялись до следующего захода на главную (владелец 23.09.2026:
  // «косметика полностью вся пропала»).
  const signedIn = useHasMillida()
  const charAnim = useViewPrefs((s) => s.charAnim)
  const charAnimRef = useRef(charAnim)
  charAnimRef.current = charAnim
  const lite = useLiteMode()
  const playing = useGame((s) => s.list.length > 0)
  const liteRef = useRef(lite)
  const burst = useRef<HeroBurst | null>(null)
  liteRef.current = lite
  const [m3d, setM3d] = useState<Mine3dModule | null>(null)
  // Номер живой сцены, 0 — сцены нет. Не флаг: при потере контекста WebGL
  // старая сцена гасит его, новая зажигает в том же кадре, React видел то же
  // true — и скин с вещами на новую сцену не надевались.
  const [ready, setReady] = useState(0)
  const [baseLook, setLook] = useState<Look | null>(lastLook)
  const dressKey = (dress ?? []).map((d) => d.code).join(',')
  // Каталог в памяти и знает вещи — образ готов в этом же проходе; иначе спрашиваем каталог, а на фигуре остаётся прежнее.
  const dressNow = useMemo(() => dressOf(dressKey), [dressKey])
  const [dressLate, setDressLate] = useState<Dress>(BARE)
  const dressWas = useRef<Dress>(BARE)
  const dressItems = dressNow ?? (dressLate.key === dressKey ? dressLate : dressWas.current)
  dressWas.current = dressItems
  useEffect(() => {
    if (dressNow) return
    let alive = true
    const codes = dressKey.split(',')
    void catalogKnowing(codes)
      .then((cat) => alive && setDressLate({ key: dressKey, items: codes.map((code) => wornItem(cat.items || [], code)).filter((x) => x !== null) }))
      .catch(() => alive && setDressLate({ key: dressKey, items: [] }))
    return () => {
      alive = false
    }
  }, [dressKey, dressNow])
  const onDressedRef = useRef(onDressed)
  onDressedRef.current = onDressed
  const dressKeyRef = useRef(dressKey)
  dressKeyRef.current = dressKey
  // Первые шаги (components/lobby/FirstSteps): герой примеряет скин до сохранения, лобби само ничего не играет.
  const held = useHeroStage((s) => s.held) && !shop
  const tried = useHeroStage((s) => s.skin)
  const look = useMemo<Look | null>(
    () =>
      baseLook && shop
        ? { ...baseLook, ...(skinOverride ? { skin: skinOverride.url, slim: skinOverride.slim } : null), ...(cape === undefined ? null : { cape }), items: dressItems.items, show: [], dressKey: dressItems.key }
        : baseLook && tried
          ? { ...baseLook, skin: tried.url, slim: tried.slim, provisional: true }
          : baseLook,
    [baseLook, dressItems, shop, skinOverride?.url, skinOverride?.slim, cape, tried],
  )
  // Показываем только одетого персонажа с окончательным кадром: иначе он
  // появлялся голым, а потом кадр перескакивал под плащ и вещи.
  const [skinFor, setSkinFor] = useState('')
  const [dressedFor, setDressedFor] = useState('')
  const shown = !!look && skinFor === lookKey(look) && dressedFor === outfitKey(look)
  const [shownOn, setShownOn] = useState(0)
  useEffect(() => {
    if (shown && ready) setShownOn(ready)
  }, [shown, ready])
  // Магазин: раз фигура показана, она остаётся на экране, пока за кадром собирается следующий образ (пустой сцены не бывает).
  const shopShownOnce = useRef(false)
  if (shown) shopShownOnce.current = true
  const visible = shown || (shop && shopShownOnce.current) || (!shop && ready !== 0 && shownOn === ready)
  const replayEnded = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (emoteReplay) replayEnded.current?.()
  }, [emoteReplay])
  const [emoting, setEmoting] = useState(false)
  const onShownRef = useRef(onShown)
  onShownRef.current = onShown
  const onHiddenRef = useRef(onHidden)
  onHiddenRef.current = onHidden
  const onRef = useRef(on)
  onRef.current = on
  // Контекст отобрали, пока сцена отложена (лобби закрыто): собираем её по возврату, не сразу.
  const lostAway = useRef(false)
  const [maskShow, setMaskShow] = useState<CosmeticItem | null>(null)
  // Маска режет скин только под тем, что уже встало на фигуру: костюм, чья модель едет или не пришла, оставлял дыру в теле.
  const [landed, setLanded] = useState(0)
  const onFigure = useMemo(() => (look ? look.items.map((x) => x.item).filter(modelHere) : []), [look, landed])
  /** Не пришли с сервера у этого набора: соседей они не прячут. */
  const [lost, setLost] = useState<{ key: string; ids: string }>({ key: '', ids: '' })
  const lostIds = lost.key === outfitKey(look) ? lost.ids : ''
  const skinMasks = useMemo(() => {
    if (!look) return ''
    return maskUrls(onFigure, look.slim, skinMaskEmote(onFigure, !!shop && emoting, maskShow)).join('\n')
  }, [look, onFigure, shop, maskShow, emoting])
  const [awake, setAwake] = useState(false)
  // Габарит тела в NDC последнего кадра: по нему считаем зону щелчка.
  const bodyNdc = useRef<{ minX: number; maxX: number; minY: number; maxY: number } | null>(null)
  /** Идёт эмоция — голова её, за мышкой не следим. */
  const busyRef = useRef(false)
  /** Кончить эмоцию каталога раньше: игрок позвал. */
  const endShow = useRef<(() => void) | null>(null)
  const pausedRef = useRef(false)
  // Контекст WebGL всё-таки отобрали — сцену собираем заново на новом холсте:
  // на старом новый движок получил бы тот же потерянный контекст.
  const [glEpoch, setGlEpoch] = useState(0)
  /** Сколько раз подряд браузер не дал контекст WebGL (все заняты): пока 0 —
   *  3D, иначе плоская фигурка и новая попытка через паузу (06.10.2026). */
  const [glFail, setGlFail] = useState(0)
  const [glTry, setGlTry] = useState(false)
  const nick = (getAccount() || { nick: '' }).nick || 'MHF_Steve'
  // Переоделись в гардеробе — образ перечитываем со свежей картинкой.
  const [lookVer, setLookVer] = useState(lookVersion)
  useEffect(() => {
    const on = () => setLookVer(lookVersion)
    window.addEventListener(LOOK_EVENT, on)
    return () => window.removeEventListener(LOOK_EVENT, on)
  }, [])

  // Образ перечитываем при каждом заходе на главную и сразу, как он сменился в гардеробе, — и у
  // отложенной сцены (LobbyKeeper): к возврату в лобби новые вещи уже надеты (04.11.2026).
  const readVer = useRef(-1)
  const readMissed = useRef(false)
  const [netBack, setNetBack] = useState(0)
  useEffect(() => {
    const retry = () => {
      if (readMissed.current) setNetBack((n) => n + 1)
    }
    window.addEventListener('online', retry)
    const offLive = onRealtimeLiveChange((live) => {
      if (live) retry()
    })
    return () => {
      window.removeEventListener('online', retry)
      offLive()
    }
  }, [])
  useEffect(() => {
    if (!on && readVer.current === lookVer) return
    let alive = true
    const read = () => {
      readMissed.current = false
      const { first, full } = takeLook(nick, signedIn)
      void first.then((l) => alive && setLook((cur) => cur ?? { ...l, provisional: true }))
      void full.then((l) => {
        if (!alive) return
        // Сеть не ответила: фигура остаётся как есть, кэш вещей и снимок не трогаем, образ прочтётся при следующем заходе.
        // Вещи не пришли, а скин и плащ — свежие: первый кадр из кэша получает их, вещи остаются прежними.
        // Раньше кадр из кэша оставался целиком, и в лобби висел старый скин (обращения 13.11.2026).
        if (l.outfitFailed) {
          readMissed.current = true
          return setLook((cur) => lookAfterFailedRead(cur, l, lastLook))
        }
        // Прочитанным образ считается, только когда он пришёл: ушли из лобби до ответа — чтение
        // отменилось, и отложенная сцена прочтёт его снова, а не останется раздетой.
        readVer.current = lookVer
        if (signedIn) void keepLookOutfit(nick, l.items)
        const read = lastLook && lookKey(l) === lookKey(lastLook) ? lastLook : l
        lastLook = read
        setLook((cur) => lookAfterRead(cur, read, lookKey))
      })
    }
    // Первое чтение — сразу; повторное вне лобби (смена в гардеробе) — в простое.
    const now = on || readVer.current < 0
    if (now) read()
    const cancel = now ? () => {} : whenIdle(read, AWAY_LOOK_QUIET_MS, AWAY_LOOK_MAX_MS)
    return () => {
      alive = false
      cancel()
    }
  }, [on, nick, activeId, signedIn, lookVer, netBack])

  // Сторож (09.10.2026: «персонаж иногда пропадает»): если сцена готова, а одетый
  // кадр так и не пришёл (скин или вещь зависли в загрузке), через 5 с показываем как есть.
  // Магазин: отсчёт идёт от скина, а не от вещей. На экране PLUS образ сменяется каждые 4 с и сбрасывал сторожа, пьедестал
  // стоял пустым, пока не придёт скин. Своего ещё нет — фигура встаёт в запасном (lib/spareSkin), свой сменит его, как придёт.
  const lookRef = useRef(look)
  lookRef.current = look
  const waitsFor = look && !shown ? (shop ? look.skin + '|' + look.slim : lookKey(look)) : ''
  useEffect(() => {
    if (!ready || !waitsFor) return
    const t = window.setTimeout(() => {
      const show = () => {
        if (!lookRef.current) return
        if (shop) fit()
        setSkinFor(lookKey(lookRef.current))
        setDressedFor(outfitKey(lookRef.current))
      }
      const engine = viewerRef.current
      if (!shop || !engine || dressed.has(engine)) return show()
      void engine.setSkin(spareSkin(nick).url).then(() => void dressed.add(engine), () => {}).then(show)
    }, 5000)
    return () => window.clearTimeout(t)
  }, [ready, waitsFor, shop, nick])

  // Магазин ждал все вещи разом: одна медленная модель держала плоскую картинку до сторожа, пять секунд. Только первый показ:
  // дальше новый образ собирается за кадром, а прежний стоит.
  const bareKey = early && shop && ready && look && !shopShownOnce.current && skinFor === lookKey(look) && dressedFor !== outfitKey(look) ? outfitKey(look) : ''
  useEffect(() => {
    if (!bareKey) return
    const timer = window.setTimeout(() => {
      fit()
      setDressedFor(bareKey)
    }, CLOTHES_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [bareKey])

  // Номер лучшей из надетых вещей: под героем встаёт пьедестал с ним.
  const wornIds = useMemo(() => (shop ? [] : (look?.items ?? []).map((x) => x.item.id)), [look, shop])
  const own = useHeroNumber(nick, wornIds, !shop && !held)
  const number = shop ? (given ?? null) : own

  // Фигура показана: сообщаем лобби и, в простое, снимаем её для следующего запуска (lib/lobbyStill).
  const shownKey = shown ? lookKey(look) : ''
  // Образ с прошлого раза, пока сеть не ответила, снимком не становится: иначе следующий запуск
  // начинался бы с него, даже если вещи с тех пор сменились.
  const stillKey = shown && !look?.provisional ? shownKey : ''
  const shownKeyRef = useRef(stillKey)
  shownKeyRef.current = stillKey
  // Место сцены при последней подгонке кадра: отложенную сцену (LobbyKeeper, вне страницы) снимаем по нему.
  const geomRef = useRef<StageGeom | null>(null)
  // Что уже лежит снимком: тот же образ того же размера заново не снимаем.
  const stillRef = useRef('')
  /** Снять заглушку для следующего запуска (lib/lobbyStill). Кадр и toBlob — в одной задаче:
   *  буфер WebGL ещё не очищен, даже если цикл пропустил кадр под потолком FPS. */
  const takeStill = (key: string): Promise<boolean> => {
    const c = canvasRef.current
    const engine = viewerRef.current
    const g = geomRef.current
    // На сцене первые шаги (ряд бойцов, портал): в снимок лобби им нельзя.
    if (!key || !c || !engine || !g || useHeroStage.getState().held) return Promise.resolve(false)
    const id = key + '@' + [g.w, g.h, g.top, g.scene, number ?? ''].join(',')
    if (stillRef.current === id) return Promise.resolve(true)
    engine.renderFrame()
    return saveLobbyStill(c, key, g).then((ok) => {
      if (ok) stillRef.current = id
      return ok
    })
  }
  useEffect(() => {
    if (shownKey) onShownRef.current?.()
  }, [shownKey])
  useEffect(() => {
    if (!stillKey || shop) return
    const stage = stageRef.current
    let alive = true
    let tries = 0
    let cancel = () => {}
    const snap = () => {
      cancel()
      cancel = whenIdle(() => {
        if (!alive) return
        // Идёт эмоция — поза не та: снимаем в следующем простое, а не никогда. Стоящую сцену снимать
        // можно (renderFrame рисует кадр сам): так отложенная сцена, переодетая в гардеробе, оставляет
        // свежий снимок следующему запуску.
        if (busyRef.current || pet.current?.occupied || plinth.current?.moving) return void (++tries < STILL_TRIES && snap())
        void takeStill(stillKey).then((ok) => alive && !ok && ++tries < STILL_TRIES && snap())
      }, STILL_QUIET_MS)
    }
    snap()
    // Окно сменило размер — переснимаем: следующий запуск не будет растягивать старый снимок.
    // Первый вызов при observe и нулевой размер отложенной сцены (лобби закрыто) — не смена.
    let resized = 0
    let size = stage ? stage.clientWidth + 'x' + stage.clientHeight : ''
    const ro =
      stage && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            const now = stage.clientWidth + 'x' + stage.clientHeight
            if (!stage.clientWidth || !stage.clientHeight || now === size) return
            size = now
            window.clearTimeout(resized)
            resized = window.setTimeout(() => {
              tries = 0
              snap()
            }, 1000)
          })
        : null
    ro?.observe(stage!)
    return () => {
      alive = false
      cancel()
      ro?.disconnect()
      window.clearTimeout(resized)
    }
  }, [stillKey, shop, number])

  useEffect(() => {
    // Лобби собирает сцену и в фоне (LobbyKeeper): ушли с главной до показа — вернутся к готовой.
    if ((!on && shop) || m3d) return
    let alive = true
    webviewFailure()
      .then(() => loadMine3d())
      .then((mod) => {
        if (!mod) return
        mark3dLoaded()
        if (alive) setM3d(mod)
      })
      .catch((e) => console.error('[lobby] 3d', e))
    return () => {
      alive = false
    }
  }, [on, m3d])


  /** Голова на экране: центр и полуширина в пикселях сцены. */
  const headBox = (): { x: number; y: number; r: number } | null => {
    const engine = viewerRef.current as unknown as {
      camera?: import('three').Camera
      playerObject?: { skin?: { head?: import('three').Object3D } }
    } | null
    const stage = stageRef.current
    const head = engine?.playerObject?.skin?.head
    if (!engine?.camera || !head || !stage) return null
    const a = new Vector3()
    head.getWorldPosition(a)
    const b = a.clone().add(new Vector3(4, 0, 0))
    a.project(engine.camera)
    b.project(engine.camera)
    const w = stage.clientWidth
    const h = stage.clientHeight
    return { x: ((a.x + 1) / 2) * w, y: ((1 - a.y) / 2) * h, r: Math.abs(b.x - a.x) * w * 0.5 }
  }

  // Примерка головного убора (владелец 18.12.2026): камера подъезжает к голове и чуть поворачивает её, снял — кадр назад.
  // k — доля пути от общего кадра к голове; меняется за 300 мс и прерывается, если вещь сменилась на полпути.
  const shopCam = useRef({ k: 0 })
  // Поколение образа: поздние ответы загрузки скина и моделей с прошлого образа не применяются.
  const skinGen = useRef(0)
  const shopSkin = useRef<OnFigure | null>(null)
  /** Вещи, в которых фигура магазина была в прошлый раз. */
  const shopDress = useRef<string | undefined>(undefined)
  const shopCape = useRef<OnFigure | null>(null)
  const lookGen = useRef(0)
  // Только когда на фигуре одни головные вещи: набор или образ с шапкой показывается целиком, а не одной головой.
  // Крупный план головы выключен: у шляп с широкой моделью (чепчик, шлемы) голова уезжала за нижний край кадра. Возвращать — только с проверкой на всех шляпах.
  const headTry = HEAD_ZOOM && !!shop && !!look && look.items.length > 0 && look.items.every((x) => HEAD_SLOTS.has(String(x.item.slot).toUpperCase()))
  useEffect(() => {
    if (!shop || !ready) return
    const to = headTry ? 1 : 0
    if (shopCam.current.k === to) return
    const from = shopCam.current.k
    const t0 = performance.now()
    let raf = 0
    const step = (now: number) => {
      const e = viewerRef.current
      if (!e) return
      const x = Math.min(1, (now - t0) / 300)
      const k = from + (to - from) * (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2)
      const dk = k - shopCam.current.k
      shopCam.current.k = k
      try {
        // Поворот головы — приращением: фигура крутится сама, абсолютный угол дал бы рывок.
        e.setPlayerYaw(e.playerYaw + HEAD_TURN * dk)
        fit()
      } catch {}
      if (x < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [headTry, ready, shop])

  // Вещь выше сцены: фигура съезжает вниз сдвигом кадра (рост и перспектива прежние), круг под ногами едет с ней.
  const sink = useRef<{ at: number; to: number; stop: (() => void) | null }>({ at: 0, to: 0, stop: null })
  const putDown = (engine: SkinViewEngine, px: number) => {
    const stage = stageRef.current
    const cam = (engine as unknown as { camera?: import('three').PerspectiveCamera }).camera
    if (!stage || !cam) return
    sink.current.at = px
    const w = stage.clientWidth || 300
    const h = stage.clientHeight || 430
    if (px) cam.setViewOffset(w, h, 0, -px, w, h)
    else cam.clearViewOffset()
    stage.closest<HTMLElement>('.sv-stage')?.style.setProperty('--fig-drop', px + 'px')
  }
  const sinkTo = (engine: SkinViewEngine, to: number) => {
    const s = sink.current
    putDown(engine, s.at)
    if (s.to === to && s.stop) return
    s.stop?.()
    s.stop = null
    s.to = to
    if (s.at === to) return
    if (pausedRef.current || !shopShownOnce.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return putDown(engine, to)
    const from = s.at
    s.stop = glide(TURN_MS, (u) => {
      if (u === 1) s.stop = null
      if (viewerRef.current === engine) putDown(engine, u < 1 ? from + (to - from) * (1 - (1 - u) ** 3) : to)
    })
  }

  // Магазин: рост по телу, реквизит эмоции в него не входит (lib/shopFrame). Меряем фигуру строго лицом: тогда ось тела — ровно середина сцены, какой бы стороной она ни стояла.
  const shopFrame = (engine: SkinViewEngine) => {
    const yaw = engine.playerYaw
    engine.setPlayerYaw(engine.viewYaw)
    // Меряем без сдвига: он к вещи не относится.
    ;(engine as unknown as { camera?: import('three').PerspectiveCamera }).camera?.clearViewOffset()
    const k = shopCam.current.k
    if (portrait || whole) {
      let fill = 0.5
      const lift = plinth.current ? PLINTH_LIFT : 0
      let r = engine.fitPlayerToFrame(portraitFit(fill, lift))
      // Второй проход — уточнение: вблизи камеры край крыла растёт быстрее роста.
      for (let i = 0; r && i < 2; i++) {
        fill = portraitFill(r.outfit, fill, whole ? height : PORTRAIT_FILL / (1 + 1.4 * lift), whole ? WHOLE_EDGE : undefined)
        r = engine.fitPlayerToFrame(portraitFit(fill, lift))
      }
      engine.setPlayerYaw(yaw)
      sinkTo(engine, 0)
      return r
    }
    let full = shopFit(height)
    let r = engine.fitPlayerToFrame({ ...full, alone: true })
    for (let i = 0; r && i < 2; i++) {
      const fill = shopFill(r.outfit, full.fillY, height)
      if (Math.abs(fill - full.fillY) < 0.004) break
      full = shopFit(fill)
      r = engine.fitPlayerToFrame({ ...full, alone: true })
    }
    if (k > 0) r = engine.fitPlayerToFrame({ fillY: lerp(full.fillY, HEAD_FILL, k), offsetY: lerp(full.offsetY, HEAD_OFFSET, k), maxFillX: 1, alone: true })
    engine.setPlayerYaw(yaw)
    sinkTo(engine, r ? shopDrop(r.outfit.maxY, stageRef.current?.clientHeight || 430) : 0)
    return r
  }

  const { acting, hero: launchHero } = useLaunchHero(ready ? viewerRef.current : null, ready, !shop, () => pet.current?.yaw ?? 0, () => ({ now: plinth.current?.stand ?? 0, floor: plinth.current ? -32 * PLINTH_LIFT : 0 }))
  const plinth = usePlinth(ready ? viewerRef.current : null, ready, number, () => shownOn === ready, () => fit())
  useEffect(() => {
    busyRef.current = acting
  }, [acting])
  const { paused: holdStill, cap: motionCap } = lobbyMotion(!shop && lite, playing, acting, charAnim)

  const fit = () => {
    const engine = viewerRef.current
    const stage = stageRef.current
    // Отложенная сцена (LobbyKeeper, лобби закрыто) вне страницы: мерить нечего, кадр подгонится по возврату.
    if (!engine || !stage || !stage.isConnected) return
    try {
      // Та же мерка, что у заглушки лобби (LobbyFigure, FlatStand): фигура встаёт ровно на её место.
      const g = stageGeom(stage)
      const w = g.w || 300
      const h = g.h || 430
      engine.setSize(w, h)
      // Кадр — по одному телу: крылья, питомец и плащ его не двигают. Ник —
      // над самой высокой вещью в нейтральной стойке, по центру тела.
      const scene = g.scene || h
      // Кадр ставится по герою в центре сцены, даже если первые шаги отвели его в сторону.
      const aside = shop ? null : heroSpot.at
      if (aside) engine.setMainSpot({ x: 0, y: 0, z: 0, yaw: 0 })
      const back = launchHero.current?.park()
      const set = plinth.current?.park()
      // На пьедестале герой выше: подножие стоит там, где стояли бы подошвы.
      const floor = lobbyFigureBox(h, g.top, scene, g.feetAt, g.k)
      const feetAt = plinth.current ? (floor.feet + g.top - PLINTH_LIFT * floor.tall) / scene : g.feetAt
      const r = shop ? shopFrame(engine) : engine.fitPlayerToFrame(lobbyFrame(h, g.top, scene, feetAt, g.k))
      back?.()
      set?.()
      if (aside) engine.setMainSpot(aside)
      if (!shop) {
        putShadow(stage, floor.feet, floor.tall)
      }
      if (!shop) geomRef.current = { w, h, top: g.top, scene, feetAt: g.feetAt, k: g.k }
      if (r) {
        // В магазине ника нет: перерисовывать фигуру из-за него незачем.
        bodyNdc.current = r.ndc
      }
      // A stopped loop draws nothing: a look that lands while the window stands
      // still (the game has the focus) would leave the stage empty until the
      // next focus, and a resize would wipe the picture that was there.
      if (pausedRef.current) paintStill(engine)
    } catch {}
  }


  useEffect(() => {
    const canvas = canvasRef.current
    if (!m3d || !canvas) return
    const onLost = (ev: Event) => {
      ev.preventDefault()
      console.warn('[lobby] webgl context lost')
      noteContextLost()
      setSkinFor('')
      setDressedFor('')
      // Фигура пропала до пересборки — лобби показывает снимок, а не пустоту и не 2D.
      if (!shop) onHiddenRef.current?.()
      // Браузер держит лишь несколько контекстов и выкидывает самый старый (lib/gpuLite): отложенную
      // сцену вытесняет 3D открытого экрана (гардероб, магазин, сундуки). Новый контекст сейчас
      // вытеснил бы уже его, поэтому сцена соберётся, когда лобби откроют снова.
      if (!shop && !onRef.current) lostAway.current = true
      else setGlEpoch((n) => n + 1)
    }
    canvas.addEventListener('webglcontextlost', onLost)
    let engine: SkinViewEngine
    try {
      noteContextCreated()
      engine = new m3d.SkinViewEngine(canvas, {
        autoResize: false,
        autoDetectModel: false,
        transparent: true,
        enableControls: false,
        premultipliedAlpha: true,
      })
    } catch (e) {
      console.warn('[lobby] engine: нет контекста WebGL, пока плоская фигурка', e)
      canvas.removeEventListener('webglcontextlost', onLost)
      // Освободить контексты снимков магазина и превью — следующая попытка их получит.
      releaseSnapshotGl()
      setGlTry(false)
      setGlFail((n) => n + 1)
      if (!shop) onHiddenRef.current?.()
      return
    }
    setGlFail(0)
    setGlTry(false)
    engine.applyLightSettings(shop ? SHOP_LIGHT : MILLIDA_LIGHT)
    engine.setContactShadowVisible(true)
    // За курсором не следит: корпус поворачивался за мышью, пока человек
    // тянулся к кнопкам, — «персонаж скачет» (владелец 23.09.2026).
    engine.setCursorFollow(false)
    // Зато голова следит за мышкой в покое — корпус стоит (владелец 24.09.2026).
    const living = (pet.current = new Pet(engine, {
      keepDragYaw: !!shop,
      perPixel: TURN_PER_PIXEL,
      home: () => stanceYaw(stanceRef.current, engine.viewYaw),
      busy: () => busyRef.current,
      onCalled: () => endShow.current?.(),
      led: () => !!launchHero.current?.busy,
      gaze: shop && !portrait ? SHOP_GAZE : {},
      steady: shop && !portrait ? SHOP_STEADY : undefined,
      lively: () => charAnimRef.current && !matchMedia('(prefers-reduced-motion: reduce)').matches,
      music: shop ? undefined : musicClock,
      emptyHand: shop ? undefined : () => !lookRef.current?.items.some((x) => x.item.slot === 'HAND'),
      onMood: (mood) => !shop && window.dispatchEvent(new CustomEvent('lobby-emote', { detail: { mood, head: headBox() } })),
      onMoving: (moving) => (moving ? setStageFps(true) : hoverStage.current || setStageFps(false)),
    }))
    engine.setPoseHook((ctx) => {
      living.step(ctx)
      plinth.current?.step(ctx.dt, !!launchHero.current?.busy)
      burst.current?.tick(ctx.dt)
    })
    engine.setPresentationMode('full')
    engine.setSoloFrame(true)
    viewerRef.current = engine
    // Только в разработке: замер «персонаж не сдвигается» (scripts/лобби) читает
    // движок отсюда. В сборку не попадает.
    if (import.meta.env.DEV) (window as unknown as { __lobbyEngine?: SkinViewEngine }).__lobbyEngine = engine
    if (import.meta.env.DEV) (window as unknown as { __pet?: Pet }).__pet = living
    setReady(glEpoch + 1)
    fit()
    if (!shop) lightHero(engine)
    engine.start()
    if (!shop) {
      keep.engine = engine
      notify()
    }
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost)
      viewerRef.current = null
      pet.current = null
      burst.current?.dispose()
      burst.current = null
      if (keep.engine === engine) {
        keep.engine = null
        notify()
      }
      // Ссылка для замеров не должна держать снесённую сцену с её холстом.
      if (import.meta.env.DEV) {
        const w = window as unknown as { __lobbyEngine?: SkinViewEngine }
        if (w.__lobbyEngine === engine) delete w.__lobbyEngine
      }
      setReady(0)
      releaseEngine(engine)
    }
  }, [m3d, glEpoch])

  // Скин не скачался: пробуем ещё, пока не придёт настоящий.
  const [skinTry, setSkinTry] = useState(0)
  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !m3d || !look) return
    let alive = true
    let retry = 0
    // Номер поколения: скин применяется, только если за время загрузки образ не сменился.
    const gen = ++skinGen.current
    const fresh = () => alive && gen === skinGen.current
    engine.setModelType(look.slim ? m3d.SkinModelType.Slim : m3d.SkinModelType.Classic)
    const masks = skinMasks ? skinMasks.split('\n') : []
    const resting = maskUrls(onFigure, look.slim, skinMaskEmote(onFigure, !!shop, null)).join('\n') === skinMasks
    const key = lookKey(look)
    const reveal = () => {
      if (!alive) return
      fit()
      requestAnimationFrame(() => requestAnimationFrame(() => alive && setSkinFor(key)))
    }
    // Магазин: сменилась вещь, а не скин — картинку заново не качаем и не разбираем, остаётся только «переоделся».
    const skinKey = [look.skin, look.slim, skinMasks].join('|')
    // Примеренный скин от гардероба не зависит: его надели — фигура уже в нём, второй раз не переодевается и не искрит.
    const skinBase = skinOverride ? null : baseLook
    const sameSkin = !!shop && holds(shopSkin.current, engine, skinKey, skinBase)
    const keep = () => {
      if (shop) shopSkin.current = { engine, key: skinKey, base: skinBase }
    }
    // Скин с карточки уже в памяти — встаёт на фигуру в этом же кадре.
    const quick = shop && !sameSkin && !masks.length && dressed.has(engine) ? pictureNow(look.skin) : undefined
    const settle = () => {
      if (!fresh()) return
      keep()
      setSkinFor(key)
    }
    if (!sameSkin) shopSkin.current = null
    const sameDress = shopDress.current === look.dressKey
    shopDress.current = look.dressKey
    const kept = !shop && !dressed.has(engine) && lastSkin && lastSkin.nick === nick ? lastSkin : null
    const wearing: Promise<string | null> = kept
      ? engine.setSkin(kept.picture).then(
          () => {
            dressed.add(engine)
            if (kept.key === key) reveal()
            return kept.src
          },
          () => null,
        )
      : Promise.resolve(null)
    const viaNet = () => void textureSource(look.skin)
      // Картинка скина не прочиталась — дальше со скином по нику, а не с невидимым персонажем.
      .catch(() => nickSkinUrl(nick))
      .then((src) =>
        maskedSkin(src, masks, look.slim).catch((e: unknown) => {
          console.warn('[lobby] skin under the outfit was not cut', e)
          return src
        }),
      )
      .then((src) => wearing.then((worn) => ({ src, worn })))
      .then(({ src, worn }) => {
        if (!fresh()) return
        const remember = () => {
          if (shop || !resting) return
          void loadImg(src).then(
            (picture) => {
              lastSkin = { nick, key, src, picture }
              keepSpareSkin(nick, picture, look.slim)
            },
            () => {},
          )
        }
        if (worn === src) {
          remember()
          reveal()
          return
        }
        return engine
          .setSkin(src)
          .then(() => {
            dressed.add(engine)
            if (!fresh()) return
            keep()
            remember()
            reveal()
          })
          // Скин не прочитался — всё равно показываем персонажа (запасной
          // скин по нику), а не оставляем его невидимым навсегда.
          .catch(() => {
            // Новая текстура не пришла: прежняя остаётся на фигуре (движок меняет холст только после загрузки). Скин по нику — лишь пока фигура голая.
            const held = dressed.has(engine)
            // Служба скинов молчит — фигура стоит в запасном скине (lib/spareSkin), а настоящий спрашиваем снова.
            const stand = () => {
              const spare = spareSkin(nick)
              engine.setModelType(spare.slim ? m3d.SkinModelType.Slim : m3d.SkinModelType.Classic)
              return engine.setSkin(spare.url).then(
                () => void dressed.add(engine),
                () => {},
              )
            }
            const again = () => {
              if (fresh()) retry = window.setTimeout(() => setSkinTry((n) => n + 1), SKIN_AGAIN_MS[Math.min(skinTry, SKIN_AGAIN_MS.length - 1)])
            }
            return (held ? Promise.resolve().then(again) : engine.setSkin(nickSkinUrl(nick)).catch(() => stand().then(again))).finally(() => {
              if (!fresh()) return
              fit()
              setSkinFor(lookKey(look))
            })
          })
      })
    if (sameSkin) {
      // Сервер ответил, что скин надет: на фигуре ничего не сменилось, искрить нечему.
      if (!sameDress) engine.redress()
      setSkinFor(key)
    } else if (quick) {
      void engine.setSkin(quick).then(settle, settle)
      keep()
      engine.drawNow()
    } else viaNet()
    const cape = look.cape && !hidesRegularCape(look.items.map((x) => x.item)) ? look.cape : ''
    if (!cape) {
      shopCape.current = null
      engine.clearCape()
    } else if (!shop || !holds(shopCape.current, engine, cape, baseLook)) {
      shopCape.current = null
      void textureSource(cape).then((src) => {
        if (alive)
          engine
            .setCape(src)
            .then(() => {
              if (!alive) return
              shopCape.current = { engine, key: cape, base: baseLook }
              fit()
            })
            .catch(() => {})
      })
    }
    return () => {
      alive = false
      window.clearTimeout(retry)
    }
  }, [look, ready, m3d, skinMasks, skinTry])

  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !ready || !look || typeof engine.clearCosmetics !== 'function') return
    let alive = true
    let emoteDone: ReturnType<typeof setTimeout> | undefined
    const gen = ++lookGen.current
    const current = () => alive && gen === lookGen.current
    const gone = new Set(lostIds ? lostIds.split(' ') : [])
    const outfit = look.items.map((x) => x.item).filter((item) => !gone.has(item.id))
    const worn = look.items.filter((x) => x.texture || x.item.slot === 'EMOTE')
    const awaited = look.items.some((x) => !modelHere(x.item))
    /** Модели приехали: скин под ними можно резать, а не приехавшие соседей больше не прячут. */
    const land = () => {
      if (!awaited && !lostIds) return
      setLanded((n) => n + 1)
      const key = outfitKey(look)
      const ids = look.items.flatMap((x) => (modelHere(x.item) ? [] : [x.item.id])).join(' ')
      setLost((was) => (was.key === key && was.ids === ids ? was : { key, ids }))
    }
    // Магазин: новый образ собирается за кадром (модели и картинки загружены заранее), прежний стоит на фигуре до подмены.
    const images = new Map<string, HTMLImageElement>()
    let teardown: (() => void) | null = null
    const begin = () => {
    if (!current()) return
    engine.clearCosmetics()
    setEmoting(false)
    // Вещи надеваются по мере загрузки моделей, а не пачкой: персонаж появляется
    // с первой готовой вещью, остальные подтягиваются следом (жалоба 10.10.2026:
    // «медленно надевается»). Кадр от вещей не зависит.
    let dressedCount = 0
    const emoteProps: { object: import('three').Object3D }[] = []
    const shows: ParticleShow[] = []
    let settled = 0
    let revealed = false
    const reveal = () => {
      if (revealed) return
      revealed = true
      fit()
      setDressedFor(outfitKey(look))
    }
    const hasPartner = typeof engine.setPartner === 'function'
    if (shop && hasPartner) void engine.setPartner(null)
    const dressOne = async (got: (typeof worn)[number] & { file: Awaited<ReturnType<typeof cosmeticModel>> }): Promise<void> => {
      if (got.item.slot === 'EMOTE' && !wornEmoteLoops(!!shop)) return
      let dressed = false
      let emote: { sequence: ReturnType<typeof emoteSequence>; playing: CosmeticEmote | null } | null = null
      if (got.item.slot === 'EMOTE' && got.file?.animations) {
        const clips = readAnimations(got.file.animations)
        const chosen = emoteClip(clips, got.item.animation)
        const pair = duoPair(got.item.id, clips, chosen)
        const sequence = pair ? pair.sequence : emoteSequence(clips, chosen)
        const playing = pair ? pair.playing : sequence ? new CosmeticEmote(sequence, got.file.geometry) : null
        if (playing) engine.setAnimation(pinned(playing) as unknown as SkinAnimation)
        setEmoting(!!playing)
        emote = { sequence, playing }
        // An emote is seen on the figure itself: most have no picture of their own, and without this the stage took
        // them for a failed model and hid the dancing figure.
        if (playing) dressed = true
        if (playing && sequence) {
          const play = () => {
            let active = true
            if (pair)
              void showPartner(engine, pair, () => active && current())
                .then(() => active && current() && fit())
                .catch((e: unknown) => console.warn('[lobby] duo partner', e))
            emoteDone = setTimeout(() => {
              active = false
              if (!current()) return
              const props = emoteProps.map(({ object }) => ({ object, parent: object.parent }))
              for (const { object, parent } of props) parent?.remove(object)
              if (hasPartner && pair) {
                void engine.setPartner(null)
                fit()
              }
              setEmoting(false)
              // Reuse the loaded gesture and its props without resetting the rest of the outfit.
              if (shop) replayEnded.current = () => {
                replayEnded.current = null
                if (!current() || dressKeyRef.current !== look.dressKey) return
                playing.progress = 0
                if (pair?.partner) pair.partner.progress = 0
                for (const { object, parent } of props) parent?.add(object)
                engine.setAnimation(playing as unknown as SkinAnimation)
                setEmoting(true)
                play()
              }
            }, emoteShowMs(sequence.intro?.length ?? 0, sequence.main.length))
          }
          play()
        }
      }
      if (!got.texture || (!got.file && !hasParticles(got.item.slot))) {
        if (dressed) dressedCount += 1
        return
      }
      const geometry: unknown = got.file ? (look.slim && got.file.geometrySlim ? got.file.geometrySlim : got.file.geometry) : null
      try {
        // Эффект из одних частиц обходится без сетки: без файла модели его частицы всё равно запускаются ниже.
        if (got.file) {
          const pieces = buildCosmetic(
            geometry,
            got.texture,
            got.item.slot,
            got.file.animations,
            got.item.animation,
            emote?.playing && emote.sequence ? { sequence: emote.sequence, clock: () => emote!.playing!.progress } : undefined,
            pieceCover(outfit, got.item),
            got.glow,
            got.texture ? images.get(got.texture) : undefined,
            got.glow ? images.get(got.glow) : undefined,
          )
          if (shop && got.item.slot === 'WINGS') keepWingsOpen(got.item.id + '|' + look.slim, pieces)
          for (const piece of pieces) {
            engine.attachCosmetic(piece.anchor, piece.object)
            if (emote?.playing) emoteProps.push(piece)
            dressed = true
          }
        }
      } catch {
        // Кривая модель не гасит главную: вещь просто не покажется.
      }
      if (hasParticles(got.item.slot, got.file?.animations)) {
        const raw = await particlesOf(got.item.model, got.file?.animations)
        if (!alive) return
        const still = shop ? fittingParticlesStill() : particlesStill(liteRef.current)
        const show = wearParticles(
          raw,
          geometry,
          got.texture,
          got.item.animation,
          shop ? { still, lit: true, warm: SHOWCASE_WARM_SECONDS } : { still },
          (anchor, object) => engine.attachCosmetic(anchor, object),
        )
        // Most effects are particles alone, without a single cube: they are worn all the same.
        if (show) {
          shows.push(show)
          dressed = true
        }
      }
      if (dressed) dressedCount += 1
    }
    if (!worn.length) {
      reveal()
      if (shop) engine.drawNow()
      if (shop && look.dressKey === dressKeyRef.current) onDressedRef.current?.(0)
    }
    for (const x of worn) {
      const put = async (file: Awaited<ReturnType<typeof cosmeticModel>>) => {
        if (!current()) return
        const dressing = dressOne({ ...x, file })
        // In the lobby the figure does not wait for the particles of an effect.
        if (!shop) reveal()
        await dressing
        if (!current()) return
        settled += 1
        // Магазин: кадр и показ — когда встали все вещи сразу, а не по первой: иначе фигура сжималась и росла по мере прихода моделей.
        if (!shop || settled === worn.length) reveal()
        if (settled === worn.length) {
          if (!shop) land()
          // Витрина уже подогнана в reveal, второй раз мерить нечего; вещь видна сразу, не дожидаясь своего кадра в цикле.
          if (shop) engine.drawNow()
          else fit()
          if (shop && look.dressKey === dressKeyRef.current) onDressedRef.current?.(dressedCount)
        }
      }
      const here = shop ? modelNow(x.item.model as string) : undefined
      if (here) void put(here)
      else void cosmeticModel(x.item.model as string).then(put)
    }
    teardown = () => {
      clearTimeout(emoteDone)
      if (!shop) engine.clearCosmetics()
      if (shop && hasPartner) void engine.setPartner(null)
      for (const show of shows) show.dispose()
    }
    }
    const pictures = shop ? worn.flatMap((x) => [x.texture, x.glow]).filter((url): url is string => !!url) : []
    for (const url of pictures) {
      const img = pictureNow(url)
      if (img) images.set(url, img)
    }
    // Вещь уже в памяти — встаёт на фигуру сейчас, без очереди обещаний.
    const inHand = worn.every((x) => modelNow(x.item.model as string)) && pictures.every((url) => images.has(url))
    if (shop && !inHand)
      void Promise.all([
        ...worn.map((x) => cosmeticModel(x.item.model as string)),
        ...pictures.map((url) => picture(url).then((img) => void images.set(url, img), () => undefined)),
      ]).then(() => {
        if (!current()) return
        land()
        begin()
      })
    else begin()
    return () => {
      alive = false
      replayEnded.current = null
      clearTimeout(emoteDone)
      if (teardown) teardown()
      else if (!shop) engine.clearCosmetics()
    }
    // Вещи — по составу: смена одного адреса скина (сохранённая картинка → свежая) их не снимает и не мигает.
  }, [outfitKey(look), ready, lostIds])

  // Покой и изредка эмоция: стоит спокойно, а время от времени сам играет
  // «67», жест или танец из каталога. Эмоции нет — встроенное движение.
  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !m3d || emoting || acting) return
    const rest = () => {
      const e = viewerRef.current
      if (!e) return
      e.setAnimation(m3d.createSkinAnimation('idle'))
    }
    // Первые шаги ведут героя сами: его движение не сбиваем, пустым не оставляем.
    if (!held || !engine.animation) rest()
    if (!awake || held) return
    // «Настройки → Вид»: без периодических движений — только спокойная стойка.
    if (!charAnim) return
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Витрина и страница игрока: без эмоций из каталога и облачков, живёт сам (motion/pet).
    if (shop) return
    // Персонаж перестаёт танцевать по выбору в «Настройки → Вид»: остаётся
    // спокойная стойка без периодических эмоций (владелец 25.09.2026).
    if (!charAnim) return
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let alive = true
    let mine = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const wornEmote = look?.items.find((x) => x.item.slot === 'EMOTE' && x.item.model) ?? null
    const next = showPicker(look?.show ?? [], wornEmote?.item ?? null)
    // Реквизит эмоции (сердечки, монета) снимается точечно, надетое не трогаем:
    // полное переодевание мигало крыльями и шляпой.
    let props: { anchor: string; object: import('three').Object3D }[] = []
    const dropProps = () => {
      const e = viewerRef.current as unknown as { _cosmetics?: { object: unknown }[] } | null
      for (const piece of props) {
        piece.object.parent?.remove(piece.object)
        piece.object.traverse((node) => {
          const mesh = node as { geometry?: { dispose(): void } }
          mesh.geometry?.dispose()
        })
      }
      if (e && Array.isArray(e._cosmetics)) {
        const gone = new Set<unknown>(props.map((x) => x.object))
        e._cosmetics = e._cosmetics.filter((x) => !gone.has(x.object))
      }
      props = []
    }
    // Облачко над эмоцией — по её настроению (владелец 24.09.2026, 07:45).
    const emote = (name: string, id?: string) => {
      busyRef.current = true
      // Где голова и какого она размера на экране — облачко встаёт справа
      // от неё (владелец 24.09.2026: «сверху неудобно, справа»).
      window.dispatchEvent(new CustomEvent('lobby-emote', { detail: { mood: emoteMood(name, id), head: headBox() } }))
    }
    const toRest = (dressed: boolean) => {
      busyRef.current = false
      if (!alive) return
      rest()
      setMaskShow(null)
      if (dressed) dropProps()
      timer = setTimeout(() => void toShow(), between(IDLE_SHOW_GAP_MIN, IDLE_SHOW_GAP_MAX))
    }
    const builtin = () => {
      const e = viewerRef.current
      if (!e) return
      const clip = BUILTIN_SHOW[Math.floor(Math.random() * BUILTIN_SHOW.length)]
      emote(clip.id)
      e.setAnimation(m3d.createSkinAnimation(clip.id))
      timer = setTimeout(() => toRest(false), clip.ms)
    }
    const toShow = async () => {
      const e = viewerRef.current
      if (!e || !alive) return
      const later = () => void (timer = setTimeout(() => void toShow(), between(IDLE_SHOW_GAP_MIN, IDLE_SHOW_GAP_MAX)))
      // Танцует, играет, крутится или его зовут: эмоция каталога подождёт. После неё — очередь его собственных дел.
      if (pet.current?.occupied || pet.current?.called) return later()
      mine = !mine
      if (mine && pet.current?.fuss()) return later()
      const item = next()
      const file = item?.model ? await cosmeticModel(item.model) : null
      if (!alive) return
      const clips = file?.animations ? readAnimations(file.animations) : {}
      const chosen = emoteClip(clips, item?.animation)
      const pair = duoPair(item?.id, clips, chosen)
      const sequence = pair ? pair.sequence : item && file ? emoteSequence(clips, chosen) : null
      if (!item || !file || !sequence) return builtin()
      emote(item.name + ' ' + (item.animation || ''), item.id)
      const playing = pinned(pair ? pair.playing : new CosmeticEmote(sequence, file.geometry))
      e.setAnimation(playing as unknown as SkinAnimation)
      const list = item.variants ?? []
      const base = list.length ? defaultVariant(list) : undefined
      const own = wornEmote && wornEmote.item === item ? wornEmote : null
      setMaskShow(own ? own.item : null)
      const texture = own ? own.texture : (base?.texture ?? item.texture)
      if (texture) {
        try {
          for (const piece of buildCosmetic(
            look?.slim && file.geometrySlim ? file.geometrySlim : file.geometry,
            texture,
            item.slot,
            file.animations,
            item.animation,
            { sequence, clock: () => playing.progress },
            pieceCover([...(look?.items ?? []).map((x) => x.item), item], item),
            own ? own.glow : (base?.emissive ?? item.emissive),
          )) {
            e.attachCosmetic(piece.anchor, piece.object)
            props.push(piece)
          }
        } catch {}
      }
      timer = setTimeout(() => toRest(true), emoteShowMs(sequence.intro?.length ?? 0, sequence.main.length))
    }
    timer = setTimeout(() => void toShow(), between(IDLE_SHOW_FIRST_MIN, IDLE_SHOW_FIRST_MAX))
    endShow.current = () => {
      if (!busyRef.current) return
      clearTimeout(timer)
      toRest(true)
    }
    return () => {
      alive = false
      endShow.current = null
      busyRef.current = false
      clearTimeout(timer)
      dropProps()
      setMaskShow(null)
    }
  }, [m3d, ready, awake, emoting, acting, look, charAnim, held])

  useEffect(() => {
    if (!ready) return
    const stage = stageRef.current
    if (!stage) return
    fit()
    if (typeof ResizeObserver === 'undefined') return
    // Тянут рамку окна — WebGL и ник подгоняются раз в 100 мс, не каждый кадр (лаг при ресайзе).
    const resizing = throttleTail(() => fit(), 100)
    const ro = new ResizeObserver(resizing.call)
    ro.observe(stage)
    return () => {
      ro.disconnect()
      resizing.cancel()
    }
  }, [ready, on, held])

  // Облегчённая графика включилась посреди запуска: иначе блоки портала застыли бы в воздухе.
  useEffect(() => {
    if (!holdStill || !launchHero.current?.busy) return
    launchHero.current.cut()
    pet.current?.put()
    if (viewerRef.current) paintStill(viewerRef.current)
  }, [holdStill])

  // Вне главной и в свёрнутом окне сцена стоит: видеокарта нужна игре.
  useEffect(() => {
    if (!ready) return
    const setPaused = (v: boolean) => {
      const engine = viewerRef.current
      if (!engine) return
      // Уход с главной (или окно спрятали) — последний кадр снимаем сразу: простоя после быстрого
      // клика могло не случиться, а 3D следующего экрана может тут же вытеснить наш контекст —
      // отложенный снимок вышел бы пустым. Тот же образ того же размера заново не снимается.
      if (v && !pausedRef.current && pet.current?.rest()) paintStill(engine)
      if (v && !pausedRef.current && !shop && !busyRef.current) void takeStill(shownKeyRef.current)
      pausedRef.current = v
      if (v) engine.stop()
      else engine.start()
      setAwake(!v)
    }
    // Окно без фокуса (человек смотрит, а курсор в другой программе) — персонаж
    // живёт дальше: стоп только когда окна не видно или поверх игра
    // (владелец 06.10.2026: «персонажи стоят как статуи»).
    viewerRef.current?.setMaxFps(Math.min(currentSceneFpsCap(), motionCap))
    const sync = () => setPaused(document.hidden || !on || holdStill || !backdropLive(stageRef.current))
    document.addEventListener('visibilitychange', sync)
    const offGate = onRenderGate(sync)
    sync()
    return () => {
      document.removeEventListener('visibilitychange', sync)
      offGate()
    }
  }, [ready, on, holdStill, motionCap])

  // Нет контекста — снова через 1,5 / 3 / 4,5… с, не дольше 10 попыток.
  useEffect(() => {
    if (!glFail || glFail > 10) return
    const t = window.setTimeout(() => {
      setGlTry(true)
      setGlEpoch((n) => n + 1)
    }, 1500 * Math.min(glFail, 4))
    return () => window.clearTimeout(t)
  }, [glFail])

  const hoverStage = useRef(false)
  // Поза: лицом к игроку, с вещью за спиной корпус повёрнут чуть сильнее. Прежняя держится, пока каталог не ответил, что за вещь под мышью.
  const stanceRef = useRef<Stance>('face')
  if (!shop) stanceRef.current = 'face'
  else if (look && look.dressKey === dressKey) {
    const first = lead ? look.items.find((x) => x.item.id === lead || x.item.baseId === splitVariantCode(lead).code)?.item.slot : undefined
    const stance: Stance = behind ? 'behind' : stanceOf(first, look.items.map((x) => x.item.slot))
    stanceRef.current = portrait && stance === 'face' ? 'portrait' : stance
  }
  const stance = stanceRef.current
  /** Поворот к своей позе: сцена стоит или движения выключены — сразу. */
  const turnBack = (now = false) => {
    if (!pet.current) return
    if (now || pausedRef.current || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) pet.current.put()
    else pet.current.turn()
    if (pausedRef.current && viewerRef.current) paintStill(viewerRef.current)
  }
  /** Руку убрали: фигура летит по инерции и сама встаёт лицом. Ответ — это был щелчок. */
  const letGo = (e: { clientX: number; clientY: number; timeStamp: number }): boolean => {
    const tapped = pet.current?.drop(e) ?? false
    if (!shop && (pausedRef.current || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches))) turnBack(true)
    return tapped
  }
  // Примерил — показывает вещь: плащом взмахнул, шапку поправил, питомца погладил; снял — пожал плечами.
  useEffect(() => {
    if (!shop || !look || dressedFor !== outfitKey(look)) return
    pet.current?.wear(
      look.items.map((x) => ({ id: x.item.baseId ?? x.item.id, slot: String(x.item.slot) })),
      !charAnimRef.current || matchMedia('(prefers-reduced-motion: reduce)').matches,
    )
  }, [dressedFor, shop])
  usePetNews(pet, !shop && on && !held)
  const calmFps = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (ready && !pet.current?.held) turnBack(!shopShownOnce.current)
  }, [stance, ready])
  // Вещь села на героя (lib/heroBurst): кубики её цвета, купленной он радуется.
  useEffect(() => {
    if (!shop || !ready) return
    return onLanding((l) => {
      const engine = viewerRef.current
      if (!engine || pausedRef.current || liteRef.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      setStageFps(true)
      clearTimeout(calmFps.current)
      calmFps.current = setTimeout(() => hoverStage.current || pet.current?.held || setStageFps(false), 1700)
      burst.current ??= new HeroBurst(engine.figure)
      burst.current.fire(l)
      if (!l.power) return
      pet.current?.bought()
    })
  }, [shop, ready])
  // Плащ за спиной с лица почти не виден: ткань чуть отходит вбок, и край выглядывает из-за руки.
  useEffect(() => {
    if (shop && ready) viewerRef.current?.setClothAside(stance === 'aside' ? CLOTH_ASIDE : 0)
  }, [stance, ready, shop])
  // Герой в покое — на 30 кадрах, под мышью и на повороте — на полном потолке: в лобби он рисуется всё время, пока окно открыто.
  const setStageFps = (fast: boolean) => {
    const cap = currentSceneFpsCap()
    viewerRef.current?.setMaxFps(fast ? cap : Math.min(30, cap))
    viewerRef.current?.setPace?.(fast ? null : REST_PACE)
  }
  useEffect(() => {
    if (ready) setStageFps(false)
  }, [shop, ready])
  const stageParty = usePartyStage(ready ? viewerRef.current : null, m3d, ready, !shop && on && !held)

  // Возврат в лобби: сцена, потерявшая контекст вне лобби, собирается заново.
  useEffect(() => {
    if (!on || !lostAway.current) return
    lostAway.current = false
    setGlEpoch((n) => n + 1)
  }, [on])

  // No WebGL context in the shop yet: the stage shows a flat figure (ShopStage) until a retry gets one.
  // Сообщаем об этом после отрисовки и один раз: вызов прямо в ней гонял родителя по кругу и занимал поток на 80 %.
  const noStage = shop && glFail > 0 && !glTry
  const dressKeyNow = noStage ? dressKeyRef.current : null
  useEffect(() => {
    if (noStage) onDressedRef.current?.(NO_GL)
  }, [noStage, dressKeyNow])
  if (noStage) return <div className="lobby-char shop-stage" />

  return (
    <div
      ref={stageRef}
      className={'lobby-char' + (shop ? ' shop-stage' : '') + (visible ? ' shown' : '')}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') { hoverStage.current = true; setStageFps(true) } }}
      onPointerLeave={() => { hoverStage.current = false; if (!pet.current?.held) setStageFps(false) }}
      onPointerDown={(e) => {
        if (!pet.current || e.button !== 0) return
        pet.current.grab(e)
        e.currentTarget.style.cursor = 'grabbing'
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {}
      }}
      onPointerMove={(e) => {
        if (pet.current?.drag(e)) {
          if (pausedRef.current && viewerRef.current) paintStill(viewerRef.current)
          return
        }
        // Указатель — только над самой фигурой (клик туда открывает гардероб);
        // на остальной сцене это перетаскивание, курсор обычный (владелец
        // 25.09.2026: «не указательный, там область перетаскивания»).
        const stage = stageRef.current
        const ndc = bodyNdc.current
        if (!stage || !ndc) return
        const rect = stage.getBoundingClientRect()
        const box = lobbyHitBox(ndc, rect.width, rect.height)
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top
        const over = x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
        stage.style.cursor = over ? 'pointer' : 'grab'
      }}
      onPointerUp={(e) => {
        const tapped = letGo(e)
        e.currentTarget.style.cursor = 'grab'
        // Щелчок по самой фигуре — в магазин (владелец 26.12.2026; зона сужена до рамки тела 25.09.2026).
        // Перетаскивание крутит героя.
        if (!tapped) return
        const stage = stageRef.current
        const ndc = bodyNdc.current
        if (!stage || !ndc) return
        const rect = stage.getBoundingClientRect()
        const box = lobbyHitBox(ndc, rect.width, rect.height)
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top
        if (x < box.left || x > box.left + box.width || y < box.top || y > box.top + box.height) return
        if (shop) return pet.current?.poke()
        // Подпрыгнул, поправил шапку — и пошёл выбирать.
        if (pausedRef.current || !pet.current || launchHero.current?.busy) return heroToShop()
        pet.current.feel('hop')
        window.setTimeout(heroToShop, HOP_MS)
      }}
      onPointerCancel={(e) => void letGo(e)}
    >
      <canvas key={glEpoch} ref={canvasRef} style={FILL} aria-label={t('Персонаж {nick}', { nick })} />
      {shop ? null : (
        <PartyOverlay
          engine={ready ? viewerRef.current : null}
          stage={stageRef}
          seats={stageParty.seats}
          pads={stageParty.pads}
          awake={awake}
        />
      )}
    </div>
  )
}
