import { useEffect, useMemo, useRef, useState } from 'react'
import { throttleTail } from '../../lib/throttleTail'
import { whenIdle } from '../../lib/idle'
import { mark3dLoaded } from '../../lib/lazy3d'
import { saveLobbyStill, stageGeom, type StageGeom } from '../../lib/lobbyStill'
import { loadMine3d } from '../../lib/mine3d'
import { headLook } from '../../lib/headLook'
import type { Mine3dModule } from '../../lib/mine3d'
import type { SkinAnimation, SkinViewEngine } from '../../vendor/mine3d'
import { textureSource } from '../../lib/textureSource'
import { loadImg } from '../../lib/skinArms'
import { loadLookSkin, nickLookSkin, type LookSkin } from '../../lib/lobbySkin'
import { keepLookOutfit, keepLookSkin, keptLookOutfit, keptLookSkin } from '../../lib/lookCache'
import { lookHint } from '../../lib/lookHint'
import { playerUuid } from '../../lib/playerUuid'
import { noted } from '../../lib/noted'
import { useViewPrefs } from '../../state/viewPrefs'
import { useLiteMode } from '../../lib/liteMode'
import { LOOK_EVENT, catalogKnowing, loadCosmeticCatalog, loadWornCosmetics, lookVersion } from '../../lib/gameProfile'
import type { CosmeticItem } from '../../lib/gameProfile'
import { useHasMillida } from '../../state/auth'
import { getAccount, lookOwner, useAccounts } from '../../state/accounts'
import { buildCosmetic } from '../../lib/cosmeticModel'
import { wearParticles, type ParticleShow } from '../../lib/cosmeticParticles'
import { SHOWCASE_WARM_SECONDS, fittingParticlesStill, hasParticles, particlesOf, particlesStill } from '../../lib/cosmeticParticleData'
import { turntable } from '../../lib/turntable'
import { SHOP_YAW } from '../../lib/outfitSnapshot'
import { hidesRegularCape, maskUrls, pieceCover } from '../../lib/cosmeticCover'
import { maskedSkin } from '../../lib/maskedSkin'
import { CosmeticEmote, emoteClip } from '../../lib/cosmeticEmote'
import { duoPair, showPartner } from '../../lib/duoPreview'
import { emoteSequence } from '../../lib/emoteSequence'
import { readAnimations } from '../../lib/cosmeticAnimation'
import { emoteShowMs, showPicker, skinMaskEmote, wornEmoteLoops } from '../../lib/lobbyShow'
import { lookAfterFailedRead, lookStages } from '../../lib/lobbyLook'
import { onRealtimeLiveChange } from '../../lib/realtime'
import { defaultVariant } from '../../lib/cosmeticVariants'
import { Nametag, nametagSpot } from '../character/Nametag'
import { noteContextCreated, noteContextLost } from '../../lib/gpuLite'
import { webviewFailure } from '../../lib/webviewHealth'
import { Vector3 } from 'three'
import { setScreen } from '../../state/ui'
import { onRenderGate, renderLive } from '../../lib/renderGate'
import {
  IDLE_SHOW,
  SHOP_LIGHT,
  SHOP_SHOW,
  IDLE_SHOW_FIRST_MAX,
  IDLE_SHOW_FIRST_MIN,
  IDLE_SHOW_GAP_MAX,
  IDLE_SHOW_GAP_MIN,
  MILLIDA_LIGHT,
  TURN_PER_PIXEL,
  between,
  cosmeticModel,
  releaseEngine,
  paintStill,
  nickSkinUrl,
  lobbyFrame,
  lobbyHitBox,
  tagBox,
} from '../../lib/characterStage'
import { releaseSnapshotGl } from '../../lib/glPool'
import { PartyOverlay, usePartyStage } from './PartyStage'
import { useT } from '../../i18n'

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
  'BOW',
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
  const first = Promise.all([keptLookSkin(nick), signedIn ? keptLookOutfit<Look['items'][number]>(nick) : []]).then(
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
 * Фигуру крутят мышью, как в гардеробе. В гардероб ведёт только кнопка:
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

export function LobbyCharacter({
  on,
  dress,
  shop,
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
  const activeId = useAccounts((s) => s.active)
  // Сессия Millida поднимается из хранилища уже после первого кадра, а лобби
  // монтируется сразу: без этой зависимости образ читался «без входа» и вещи
  // не появлялись до следующего захода на главную (владелец 23.09.2026:
  // «косметика полностью вся пропала»).
  const signedIn = useHasMillida()
  const charAnim = useViewPrefs((s) => s.charAnim)
  const lite = useLiteMode()
  // Light graphics keeps a still frame: the full-window WebGL loop is too costly on WebKitGTK.
  // Лёгкий режим (слабый ПК, идёт игра) — фигура стоит, кадр не перерисовывается; в магазине вещь крутится как прежде.
  const holdStill = !shop && lite
  const liteRef = useRef(lite)
  liteRef.current = lite
  const [m3d, setM3d] = useState<Mine3dModule | null>(null)
  // Номер живой сцены, 0 — сцены нет. Не флаг: при потере контекста WebGL
  // старая сцена гасит его, новая зажигает в том же кадре, React видел то же
  // true — и скин с вещами на новую сцену не надевались.
  const [ready, setReady] = useState(0)
  const [baseLook, setLook] = useState<Look | null>(lastLook)
  const [dressItems, setDressItems] = useState<{ key: string; items: Look['items'] }>({ key: '', items: [] })
  const dressKey = (dress ?? []).map((d) => d.code).join(',')
  useEffect(() => {
    if (!dressKey) return setDressItems({ key: '', items: [] })
    let alive = true
    void catalogKnowing(dressKey.split(','))
      .then((cat) => {
        if (!alive) return
        const out: Look['items'] = []
        for (const code of dressKey.split(',')) {
          const item = (cat.items || []).find((c) => c.id === code)
          if (!item || !item.model) continue
          const variant = item.variants?.[0]
          out.push({ item, texture: variant?.texture ?? item.texture, glow: variant?.emissive ?? item.emissive })
        }
        setDressItems({ key: dressKey, items: out })
      })
      .catch(() => alive && setDressItems({ key: dressKey, items: [] }))
    return () => {
      alive = false
    }
  }, [dressKey])
  const onDressedRef = useRef(onDressed)
  onDressedRef.current = onDressed
  const dressKeyRef = useRef(dressKey)
  dressKeyRef.current = dressKey
  const look = useMemo<Look | null>(
    () => (baseLook && shop ? { ...baseLook, items: dressItems.items, show: [], dressKey: dressItems.key } : baseLook),
    [baseLook, dressItems, shop],
  )
  const showsEffect = !!shop && !!look && look.items.length === 1 && look.items.some((x) => hasParticles(x.item.slot))
  // Показываем только одетого персонажа с окончательным кадром: иначе он
  // появлялся голым, а потом кадр перескакивал под плащ и вещи.
  const [skinFor, setSkinFor] = useState('')
  const [dressedFor, setDressedFor] = useState('')
  const shown = !!look && skinFor === lookKey(look) && dressedFor === outfitKey(look)
  const [shownOn, setShownOn] = useState(0)
  useEffect(() => {
    if (shown && ready) setShownOn(ready)
  }, [shown, ready])
  const visible = shown || (!shop && ready !== 0 && shownOn === ready)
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
  const skinMasks = useMemo(() => {
    if (!look) return ''
    const outfit = look.items.map((x) => x.item)
    return maskUrls(outfit, look.slim, skinMaskEmote(outfit, !!shop && emoting, maskShow)).join('\n')
  }, [look, shop, maskShow, emoting])
  const [awake, setAwake] = useState(false)
  const [tag, setTag] = useState<{ x: number; y: number } | null>(null)
  // Ник следует за головой (правка владельца 23.09.2026: в прыжке и эмоции
  // стоял на месте). При кадрировании запоминаем, где была голова, дальше
  // каждый кадр сдвигаем ник на столько же, на сколько сдвинулась голова.
  const tagWrap = useRef<HTMLSpanElement>(null)
  const pressAt = useRef<{ x: number; y: number } | null>(null)
  const headRest = useRef<{ x: number; y: number } | null>(null)
  // Габарит тела в NDC последнего кадра: по нему считаем зону клика в гардероб.
  const bodyNdc = useRef<{ minX: number; maxX: number; minY: number; maxY: number } | null>(null)
  /** Идёт эмоция — голова её, за мышкой не следим. */
  const busyRef = useRef(false)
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
        if (lookKey(l) === lookKey(lastLook) && lastLook) return setLook((cur) => (cur && !cur.provisional ? cur : lastLook))
        lastLook = l
        setLook(l)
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
  useEffect(() => {
    if (!ready || !look || shown) return
    const key = lookKey(look)
    const outfit = outfitKey(look)
    const t = window.setTimeout(() => {
      setSkinFor(key)
      setDressedFor(outfit)
    }, 5000)
    return () => window.clearTimeout(t)
  }, [ready, look, shown])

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
    if (!key || !c || !engine || !g) return Promise.resolve(false)
    const id = key + '@' + [g.w, g.h, g.top, g.scene].join(',')
    if (stillRef.current === id) return Promise.resolve(true)
    engine.renderFrame()
    return saveLobbyStill(c, key, g).then((ok) => {
      if (ok) stillRef.current = id
      return ok
    })
  }
  useEffect(() => {
    if (shownKey && !shop) onShownRef.current?.()
  }, [shownKey, shop])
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
        if (busyRef.current) return void (++tries < STILL_TRIES && snap())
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
  }, [stillKey, shop])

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

  const headScreen = (): { x: number; y: number } | null => {
    const engine = viewerRef.current as unknown as {
      camera?: import('three').Camera
      playerObject?: { skin?: { head?: import('three').Object3D } }
    } | null
    const stage = stageRef.current
    const head = engine?.playerObject?.skin?.head
    if (!engine?.camera || !head || !stage) return null
    const v = new Vector3()
    head.getWorldPosition(v)
    v.project(engine.camera)
    return { x: ((v.x + 1) / 2) * stage.clientWidth, y: ((1 - v.y) / 2) * stage.clientHeight }
  }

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
      // An effect reaches past the figure: rings of flame and lightning need room above the head.
      const fill = showsEffect ? 0.53 : 0.6
      const frame = shop ? { fillY: fill, offsetY: 1 - 2 * 0.86 + fill } : lobbyFrame(h, g.top, scene)
      // Размер фигуры всегда один, при любых вещах (владелец 22:35).
      const r = engine.fitPlayerToFrame(frame)
      if (!shop) geomRef.current = { w, h, top: g.top, scene }
      if (r) {
        setTag(nametagSpot(tagBox(r), w, h))
        headRest.current = headScreen()
        bodyNdc.current = r.ndc
      }
      // A stopped loop draws nothing: a look that lands while the window stands
      // still (the game has the focus) would leave the stage empty until the
      // next focus, and a resize would wipe the picture that was there.
      if (pausedRef.current) paintStill(engine)
    } catch {}
  }


  // Ник ходит за головой, только пока сцена живая: остановленная модель не
  // двигается, а пустой цикл кадров будил бы видеокарту и поверх игры.
  useEffect(() => {
    if (!shown || !awake) return
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const el = tagWrap.current
      const rest = headRest.current
      const now = headScreen()
      if (!el || !rest || !now) return
      el.style.transform = 'translate(' + (now.x - rest.x).toFixed(1) + 'px,' + (now.y - rest.y).toFixed(1) + 'px)'
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [shown, awake])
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
    engine.setPoseHook(headLook(() => busyRef.current))
    engine.setPresentationMode('full')
    engine.setSoloFrame(true)
    // Витрина: три четверти, как на снимках карточек (lib/outfitSnapshot).
    if (shop) engine.setPlayerYaw(SHOP_YAW)
    viewerRef.current = engine
    // Только в разработке: замер «персонаж не сдвигается» (scripts/лобби) читает
    // движок отсюда. В сборку не попадает.
    if (import.meta.env.DEV) (window as unknown as { __lobbyEngine?: SkinViewEngine }).__lobbyEngine = engine
    setReady(glEpoch + 1)
    fit()
    engine.start()
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost)
      viewerRef.current = null
      // Ссылка для замеров не должна держать снесённую сцену с её холстом.
      if (import.meta.env.DEV) {
        const w = window as unknown as { __lobbyEngine?: SkinViewEngine }
        if (w.__lobbyEngine === engine) delete w.__lobbyEngine
      }
      setReady(0)
      releaseEngine(engine)
    }
  }, [m3d, glEpoch])

  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !m3d || !look) return
    let alive = true
    engine.setModelType(look.slim ? m3d.SkinModelType.Slim : m3d.SkinModelType.Classic)
    const outfit = look.items.map((x) => x.item)
    const masks = skinMasks ? skinMasks.split('\n') : []
    const resting = maskUrls(outfit, look.slim, skinMaskEmote(outfit, !!shop, null)).join('\n') === skinMasks
    const key = lookKey(look)
    const reveal = () => {
      if (!alive) return
      fit()
      requestAnimationFrame(() => requestAnimationFrame(() => alive && setSkinFor(key)))
    }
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
    void textureSource(look.skin)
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
        if (!alive) return
        const remember = () => {
          if (shop || !resting) return
          void loadImg(src).then(
            (picture) => {
              lastSkin = { nick, key, src, picture }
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
            if (!alive) return
            remember()
            reveal()
          })
          // Скин не прочитался — всё равно показываем персонажа (запасной
          // скин по нику), а не оставляем его невидимым навсегда.
          .catch(() =>
            engine
              .setSkin(nickSkinUrl(nick))
              .catch(() => {})
              .finally(() => {
                if (!alive) return
                fit()
                setSkinFor(lookKey(look))
              }),
          )
      })
    if (look.cape && !hidesRegularCape(outfit)) {
      void textureSource(look.cape).then((src) => {
        if (alive)
          engine
            .setCape(src)
            .then(() => {
              if (alive) fit()
            })
            .catch(() => {})
      })
    } else engine.clearCape()
    return () => {
      alive = false
    }
  }, [look, ready, m3d, skinMasks])

  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !ready || !look || typeof engine.clearCosmetics !== 'function') return
    let alive = true
    let emoteDone: ReturnType<typeof setTimeout> | undefined
    engine.clearCosmetics()
    setEmoting(false)
    const outfit = look.items.map((x) => x.item)
    const worn = look.items.filter((x) => x.texture || x.item.slot === 'EMOTE')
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
        if (pair)
          void showPartner(engine, pair, () => alive)
            .then(() => alive && fit())
            .catch((e: unknown) => console.warn('[lobby] duo partner', e))
        // The fitting room shows a tried-on emote long enough to read, then rests:
        // an endless loop looked like the figure shaking its head forever.
        if (playing && sequence)
          emoteDone = setTimeout(
            () => {
              if (!alive) return
              for (const piece of emoteProps) piece.object.parent?.remove(piece.object)
              if (hasPartner && pair) {
                void engine.setPartner(null)
                fit()
              }
              setEmoting(false)
            },
            emoteShowMs(sequence.intro?.length ?? 0, sequence.main.length),
          )
      }
      if (!got.file || !got.texture) {
        if (dressed) dressedCount += 1
        return
      }
      const geometry = look.slim && got.file.geometrySlim ? got.file.geometrySlim : got.file.geometry
      try {
        for (const piece of buildCosmetic(
          geometry,
          got.texture,
          got.item.slot,
          got.file.animations,
          got.item.animation,
          emote?.playing && emote.sequence ? { sequence: emote.sequence, clock: () => emote!.playing!.progress } : undefined,
          pieceCover(outfit, got.item),
          got.glow,
        )) {
          engine.attachCosmetic(piece.anchor, piece.object)
          if (emote?.playing) emoteProps.push(piece)
          dressed = true
        }
      } catch {
        // Кривая модель не гасит главную: вещь просто не покажется.
      }
      if (hasParticles(got.item.slot)) {
        const raw = await particlesOf(got.item.model)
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
      if (shop && look.dressKey === dressKeyRef.current) onDressedRef.current?.(0)
    }
    for (const x of worn) {
      void cosmeticModel(x.item.model as string).then(async (file) => {
        if (!alive) return
        const dressing = dressOne({ ...x, file })
        // In the lobby the figure does not wait for the particles of an effect.
        if (!shop) reveal()
        await dressing
        if (!alive) return
        reveal()
        settled += 1
        if (settled === worn.length) {
          fit()
          if (shop && look.dressKey === dressKeyRef.current) onDressedRef.current?.(dressedCount)
        }
      })
    }
    return () => {
      alive = false
      clearTimeout(emoteDone)
      engine.clearCosmetics()
      if (shop && hasPartner) void engine.setPartner(null)
      for (const show of shows) show.dispose()
    }
    // Вещи — по составу: смена одного адреса скина (сохранённая картинка → свежая) их не снимает и не мигает.
  }, [outfitKey(look), ready])

  // Покой и изредка эмоция: стоит спокойно, а время от времени сам играет
  // «67», жест или танец из каталога. Эмоции нет — встроенное движение.
  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !m3d || emoting) return
    const rest = () => {
      const e = viewerRef.current
      if (!e) return
      e.setAnimation(m3d.createSkinAnimation('idle'))
    }
    rest()
    if (!awake) return
    // «Настройки → Вид»: без периодических движений — только спокойная стойка.
    if (!charAnim) return
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Витрина: стоит и дышит, изредка оглядывается или машет — без эмоций
    // из каталога и облачков (владелец 06.10.2026: «персонажи должны двигаться сами»).
    if (shop) {
      let live = true
      let wait: ReturnType<typeof setTimeout> | undefined
      let k = Math.floor(Math.random() * SHOP_SHOW.length)
      const play = () => {
        const e = viewerRef.current
        if (!e || !live) return
        const clip = SHOP_SHOW[k++ % SHOP_SHOW.length]
        e.setAnimation(m3d.createSkinAnimation(clip.id))
        wait = setTimeout(() => {
          if (!live) return
          rest()
          wait = setTimeout(play, between(IDLE_SHOW_GAP_MIN * 1.6, IDLE_SHOW_GAP_MAX * 1.6))
        }, clip.ms)
      }
      wait = setTimeout(play, between(IDLE_SHOW_FIRST_MAX, IDLE_SHOW_GAP_MAX))
      return () => {
        live = false
        clearTimeout(wait)
      }
    }
    // Персонаж перестаёт танцевать по выбору в «Настройки → Вид»: остаётся
    // спокойная стойка без периодических эмоций (владелец 25.09.2026).
    if (!charAnim) return
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let alive = true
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
    return () => {
      alive = false
      clearTimeout(timer)
      dropProps()
      setMaskShow(null)
    }
  }, [m3d, ready, awake, emoting, look, charAnim])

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
  }, [ready, on])

  // Вне главной и в свёрнутом окне сцена стоит: видеокарта нужна игре.
  useEffect(() => {
    if (!ready) return
    const setPaused = (v: boolean) => {
      const engine = viewerRef.current
      if (!engine) return
      // Уход с главной (или окно спрятали) — последний кадр снимаем сразу: простоя после быстрого
      // клика могло не случиться, а 3D следующего экрана может тут же вытеснить наш контекст —
      // отложенный снимок вышел бы пустым. Тот же образ того же размера заново не снимается.
      if (v && !pausedRef.current && !shop && !busyRef.current) void takeStill(shownKeyRef.current)
      pausedRef.current = v
      if (v) engine.stop()
      else engine.start()
      setAwake(!v)
    }
    // Окно без фокуса (человек смотрит, а курсор в другой программе) — персонаж
    // живёт дальше: стоп только когда окна не видно или поверх игра
    // (владелец 06.10.2026: «персонажи стоят как статуи»).
    const sync = () => setPaused(document.hidden || !on || holdStill || !renderLive())
    document.addEventListener('visibilitychange', sync)
    const offGate = onRenderGate(sync)
    sync()
    return () => {
      document.removeEventListener('visibilitychange', sync)
      offGate()
    }
  }, [ready, on, holdStill])

  // Нет контекста — снова через 1,5 / 3 / 4,5… с, не дольше 10 попыток.
  useEffect(() => {
    if (!glFail || glFail > 10) return
    const t = window.setTimeout(() => {
      setGlTry(true)
      setGlEpoch((n) => n + 1)
    }, 1500 * Math.min(glFail, 4))
    return () => window.clearTimeout(t)
  }, [glFail])

  const drag = useRef<{ x: number; yaw: number } | null>(null)
  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !showsEffect || !awake || !shown || particlesStill(lite)) return
    return turntable(engine, () => drag.current !== null)
  }, [showsEffect, awake, shown, lite, ready])
  const stageParty = usePartyStage(ready ? viewerRef.current : null, m3d, ready, !shop && on)

  // Возврат в лобби: сцена, потерявшая контекст вне лобби, собирается заново.
  useEffect(() => {
    if (!on || !lostAway.current) return
    lostAway.current = false
    setGlEpoch((n) => n + 1)
  }, [on])

  // No WebGL context in the shop yet: the stage shows the item previews (ShopStage) until a retry gets one.
  if (shop && glFail > 0 && !glTry) {
    queueMicrotask(() => onDressedRef.current?.(0))
    return <div className="lobby-char shop-stage" />
  }

  return (
    <div
      ref={stageRef}
      className={'lobby-char' + (shop ? ' shop-stage' : '') + (visible ? ' shown' : '')}
      onPointerDown={(e) => {
        const engine = viewerRef.current
        if (!engine || e.button !== 0) return
        drag.current = { x: e.clientX, yaw: engine.playerYaw }
        pressAt.current = { x: e.clientX, y: e.clientY }
        e.currentTarget.style.cursor = 'grabbing'
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {}
      }}
      onPointerMove={(e) => {
        const engine = viewerRef.current
        const held = drag.current
        if (engine && held) {
          engine.setPlayerYaw(held.yaw + (e.clientX - held.x) * TURN_PER_PIXEL)
          if (pausedRef.current) paintStill(engine)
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
        drag.current = null
        e.currentTarget.style.cursor = 'grab'
        // Клик без перетаскивания и по самой фигуре — в «Мой скин» (правка
        // владельца 21:56; зона сужена до рамки тела 25.09.2026). Перетаскивание
        // по-прежнему крутит персонажа.
        const p = pressAt.current
        pressAt.current = null
        if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 6) return
        const stage = stageRef.current
        const ndc = bodyNdc.current
        if (!stage || !ndc) return
        const rect = stage.getBoundingClientRect()
        const box = lobbyHitBox(ndc, rect.width, rect.height)
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top
        if (!shop && x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height) setScreen('skins')
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
    >
      <canvas key={glEpoch} ref={canvasRef} aria-label={t('Персонаж {nick}', { nick })} />
      <span ref={tagWrap} className="lobby-tag-follow">
        {shop ? null : <Nametag nick={nick} at={visible ? tag : null} />}
      </span>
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
