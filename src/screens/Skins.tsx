import { applyCosmetics } from '../lib/applyCosmetics'
import { Overlay } from '../components/v8/Overlay'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Icon } from '../components/Icon'
import { ModOffNote } from '../components/ModOffNote'
import { useVisuals } from '../lib/visualsPreset'
import { useWornCount } from '../state/worn'
import { loadCapeCatalog, loadMojangCapes } from '../lib/capeText'
import { t, tx, useLocale, useT } from '../i18n'
import { LoadFail } from '../components/loadfail/LoadFail'
import { loadState } from '../components/loadfail/loadState'
import { PixelField } from '../components/lobby/PixelField'
import { PageHeader } from '../components/v8/PageHeader'
import { SKINS_IMPORT_EVENT, SKINS_TAKE_OFF_EVENT, SKINS_UPLOAD_EVENT, useTopBar } from '../state/topbar'
import { HEAD_FROM_CPU, getAccount, isMillidaKind, lookOwner, millidaGameNick, useAccounts } from '../state/accounts'
import { ownsNick } from '../state/playAs'
import type { Account } from '../state/accounts'
import { noteCosmeticsSeen } from '../state/newHint'
import { setScreen, showToast } from '../state/ui'
import { accKindLabel, plural } from '../lib/format'
import { onRenderGate, renderLive } from '../lib/renderGate'
import { hasTauri } from '../ipc/tauri'
import {
  deleteTexture,
  fetchTexture,
  listTextures,
  mcTextures,
  msProfile,
  msSetCape,
  msUploadSkin,
  pickTexture,
  saveTexture,
  setLocalSkin,
  setTextureSlim,
} from '../ipc/commands'
import type { MsCape, TextureEntry, TextureKind } from '../ipc/commands'
import { loadMine3d } from '../lib/mine3d'
import { COLD_MS, ColdShiver, RARE, undressed } from '../lib/figureMood'
/** Сколько без движения мыши, прежде чем персонаж заскучает и оглядится. */
const BORED_MS = 12000
import type { Mine3dModule } from '../lib/mine3d'
import type { SkinAnimation, SkinViewEngine } from '../vendor/mine3d'
import { textureSource } from '../lib/textureSource'
import { forgetLocalLook, markLocalLook, syncLocalLook, toPngBase64 } from '../lib/localLook'
import { UNLOAD_EVENT } from '../lib/window'
import { detectSlim, detectSlimFromUrl, loadImg } from '../lib/skinArms'
import { warnHdSkinWithoutPlus } from '../lib/skinLock'
import { capeById, contentFingerprint, dedupeCapes, textureHash } from '../lib/capes'
import { SkinBody } from '../components/SkinBody'
import { SkinAdd, SkinImport, type SkinArms, type StagedSkin } from '../components/skins/SkinAdd'
import { openShopAt } from '../lib/openShopAt'
import {
  addToWardrobe,
  applyCatalogCape,
  loadPlus,
  catalogKnowing,
  loadCosmeticCatalog,
  loadCosmeticOwned,
  loadWornCosmetics,
  applyWardrobeItem,
  claimReward,
  loadRewards,
  loadWardrobe,
  removeWardrobeItem,
  setSkinSource,
  skinSource,
  skinTarget,
  uploadTexture,
} from '../lib/gameProfile'
import type {
  CapeCatalogItem,
  MojangCape,
  CosmeticItem,
  PlusStatus,
  RewardItem,
  WardrobeItem,
  WornCosmetic,
} from '../lib/gameProfile'
import { refreshGameNick, useGameNick } from '../state/gameNick'
import { keptLookOutfit, keptLookSkin } from '../lib/lookCache'
import { lookHint } from '../lib/lookHint'
import { playerUuid } from '../lib/playerUuid'
import { splitVariantCode } from '../lib/variantNames'
import { stanceYaw } from '../lib/facing'
import { Pet } from '../motion/pet/pet'
import { hasMillidaAccount, LAUNCHER_API, openExt, SUPPORT_URL } from '../lib/api'
import { siteUrl } from '../lib/siteUrl'
import { guestLook } from '../lib/guestHero'
import { track, trackFailure } from '../lib/telemetry'
import { purchaseFlow } from '../lib/purchaseTrack'
import { loadMillidaProfile, showLogin } from '../lib/session'
import { ensureMsAuth } from '../state/msLogin'
import { apiErrorText } from '../lib/apiError'
import { buildCosmetic } from '../lib/cosmeticModel'
import { wearParticles, type ParticleShow } from '../lib/cosmeticParticles'
import { fittingParticlesStill, hasParticles, particlesOf } from '../lib/cosmeticParticleData'
import { hidesRegularCape, maskUrls, pieceCover } from '../lib/cosmeticCover'
import { maskedSkin } from '../lib/maskedSkin'
import { sectionTakeOff } from '../lib/sectionTakeOff'
import { CosmeticEmote, emoteClip } from '../lib/cosmeticEmote'
import { emoteShowMs } from '../lib/lobbyShow'
import { emoteSequence } from '../lib/emoteSequence'
import { defaultVariant } from '../lib/cosmeticVariants'
import { starredFirst, starredIds, toggleStar } from '../state/cosmeticStars'
import { readAnimations } from '../lib/cosmeticAnimation'
import { loadShowcase, showcaseSkinUrl, type ShowcaseCard, type ShowcaseKind } from '../lib/skinShowcase'
import { openRubyTopup } from '../state/rubyTopup'
import { ShopFeed, ShopOverlays, useShop } from '../components/shop/ShopKit'
import '../styles/pixel/shop2.css'
import '../styles/pixel/sets.css'
import { priceCut } from '../lib/shopSale'
import { useShopSale } from '../state/shopSale'
import { buyCosmetic, buySet, FRAGMENTS_CHANGED, quoteWardrobe, loadBalance, loadEconomyProgress, loadInventory, loadSets, tierPct, type FragmentCard, type SetColorwayView, type SetView } from '../lib/rubies'
import { cheapest, loadShelves, quoteFitting, type Offer } from '../lib/shelfPrice'
import { useFragmentCards } from '../lib/fragmentCards'
import { refreshMoney } from '../lib/useMoney'
import { topUpFragments, topUpPaysOff } from '../components/shop/topUp'
import { achievementNote, achievementSources } from '../lib/achievementSource'
import { usePlus } from '../state/plus'
import { onRealtime } from '../lib/realtime'
import { useVariantPreview } from '../lib/variantArt'
import { uiConfirm } from '../state/confirm'
import { showPlus } from '../state/plusFlow'
import { normalizeHeadwear, wearSlot } from '../lib/wearSlots'
import { replaceWorn, useWearIntent, wearNow, type SetOffer } from '../state/wearIntent'
import { SectionBar } from '../components/character/Sections'
import type { Section } from '../components/character/Sections'
import { ItemGrid, ItemTile } from '../components/character/ItemTile'
import { onHoverTry, onTryRequest } from '../lib/shopTry'
import { CasesSection } from '../components/shop/Cases'
import { wornOf } from '../components/shop/setFit'
import { FeedSection } from '../components/character/FeedSection'
import { FittingBar } from '../components/character/FittingBar'
import { nametagSpot } from '../components/character/Nametag'
import { Outfits } from '../components/character/Outfits'
import { WearShot } from '../components/character/WearShot'
import { SetLooks } from '../components/character/SetLooks'
import {
  addOutfit,
  loadOutfits,
  OUTFITS_LIMIT,
  removeOutfit,
  renameOutfit,
  sameLook,
  saveOutfits,
  splitWearable,
} from '../state/outfits'
import type { Look, Outfit } from '../state/outfits'
import {
  FULL_FILL_Y,
  FULL_OFFSET_Y,
  MILLIDA_LIGHT,
  MODEL_CACHE,
  TURN_PER_PIXEL,
  cosmeticModel,
  modelHere,
  releaseEngine,
  tagBox,
} from '../lib/characterStage'
import { duoPair, showPartner } from '../lib/duoPreview'
import '../styles/pixel/character.css'
import { showReward } from '../components/reward/RewardReveal'
import { normRarity } from '../components/shop/rarity'
import { drawFront, skinCanvas } from '../lib/skinFlat'
import { noteContextCreated, noteContextLost } from '../lib/gpuLite'
import { artFit } from '../lib/artFit'
import { FEED_SORTS, loadFeedSort, saveFeedSort, sortFeed, type FeedSort } from '../lib/feedSort'

interface CatalogSkin {
  key: string
  label: string
  nick?: string
  url?: string
}

const mojangTexture = (hash: string) => 'https://textures.minecraft.net/texture/' + hash

const EARNED_BY = (): Record<string, string> => ({
  ACHIEVEMENT: t('Достижение'),
  HOURS: t('Часы в игре'),
  QUEST: t('Задание'),
  SEASON: t('Сезон'),
  PLUS_MONTH: 'PLUS',
  WELCOME: t('Подарок'),
  LEGACY: t('Снято с продажи'),
})

const onSale = (c: CosmeticItem) => c.access === 'PURCHASE' && (c.priceRubies ?? 0) > 0

/**
 * Цена на плитке и в итоге «Сета»: подписчику со скидкой. Только для показа — покупка берёт
 * цену у службы (quoteFitting), потому что фрагменты и купленные расцветки здесь не видны.
 */
const priceFor = (c: CosmeticItem, pct: number) => {
  const base = c.priceRubies ?? 0
  return base > 0 && pct ? Math.max(10, Math.round((base * (100 - pct)) / 100 / 10) * 10) : base
}

const earnedNote = (c: CosmeticItem, sources?: Map<string, string>) =>
  c.access === 'PURCHASE' && !onSale(c)
    ? (c.calendar ? t('В календаре PLUS') + ' · ' + c.calendar.day + ' ' + t('дек') : undefined) ?? (c.channel === 'ACHIEVEMENT' && sources ? achievementNote(sources, c.id, c.baseId) : undefined) ?? EARNED_BY()[c.channel ?? ''] ?? t('Не продаётся')
    : undefined


/** Дата словами: «до 14 октября» читается, «2026-10-14T00:00:00Z» - нет. */

/** «1 рубин», «2 рубина», «5 рубинов» — цену читают, а не считают падежи. */
function rubyCount(count: number): string {
  return plural(count, t('{n} рубин', { n: count }), t('{n} рубина', { n: count }), t('{n} рубинов', { n: count }))
}

/** Сколько вещей раздела видно сразу и сколько добавляет подход к концу ленты. */
const COSMETICS_FIRST_PAGE = 24
const COSMETICS_PAGE = 24

/**
 * Хвост ленты: подход к нему раскрывает следующую порцию. Кнопка «Ещё» стояла
 * в конце каждой полки, и листать приходилось кликами (владелец 23.09.2026).
 * Корень наблюдения — панель, если листается она, иначе окно: на узком экране
 * панель не прокручивается сама. Ключ снаружи пересоздаёт наблюдателя после
 * каждой порции, иначе хвост, оставшийся в зоне, второй раз не сработает.
 */
function LoadMore({ onMore }: { onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const more = useRef(onMore)
  more.current = onMore
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const box = el.closest('.ch-scroll, .ch-panel') as HTMLElement | null
    const root = box && /(auto|scroll)/.test(getComputedStyle(box).overflowY) ? box : null
    // Верхняя половина окна не считается: хвост раздела выше открытого (его видно, когда вкладка прыгнула
    // к следующему) не раскрывается, иначе раздел растёт, вкладка сдвигается и так по кругу.
    const cut = Math.ceil((root ? root.clientHeight : window.innerHeight) / 2)
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) more.current()
      },
      { root, rootMargin: '-' + cut + 'px 0px 600px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} className="ch-tail" aria-hidden="true" />
}


/** Отдельная «полка» фильтра: не место на теле, а то, что даёт подписка. */

/**
 * Картинка вещи. У эмоций и эффектов её нет и быть не может: эмоция - движение
 * тела, эффект - частицы, рисовать там нечего. Поэтому вместо пустой плашки
 * показываем знак вида вещи, иначе карточка читается как несработавшая
 * загрузка.
 */
/// Сеть в каталоге на семьсот картинок рвётся регулярно: одна не доехавшая
/// картинка оставляла в сетке пустую рамку до перезахода в раздел. Пробуем
/// столько раз, сколько имеет смысл ждать, и только потом показываем значок.
///
/// CDN под пачкой из сотни превью отвечает 502 с HTML, браузер режет такой
/// ответ (ERR_BLOCKED_BY_ORB), и вместо вещей стояли значки — «ужасные иконки»
/// (владелец 23.09.2026). Поэтому попыток больше, пауза растёт вдвое и
/// разбросана случайно: повторы не бьют в сервер одной волной.
const ART_RETRIES = 6
const artRetryDelay = (tries: number) => Math.min(15_000, 600 * 2 ** tries) * (0.6 + Math.random() * 0.8)

function CosmeticArt({ item, height, onGiveUp }: { item: CosmeticItem; height: number; onGiveUp?: () => void }) {
  // Вещь-расцветка (v3.1): превью своей расцветки, а не базовой.
  const preview = useVariantPreview(item.preview, item.tintFrom, item.tint)
  const [shown, setShown] = useState(false)
  const [fit, setFit] = useState('')
  const [tries, setTries] = useState(0)
  const [gaveUp, setGaveUp] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    setShown(false)
    setTries(0)
    setGaveUp(false)
  }, [preview])

  useEffect(() => () => clearTimeout(timer.current), [])

  if (item.preview && !preview && !gaveUp) {
    // Перекраска ещё идёт: пустое место той же высоты, без мигания базовым цветом.
    return <span style={{ display: 'block', width: height, height }} />
  }
  if (preview && !gaveUp) {
    return (
      <img
        // Новый адрес на каждую попытку: браузер держит неудачу в памяти и по
        // тому же адресу второй раз в сеть не пойдёт. Перекрашенное и картинку из сборки (data:, blob:) не повторяем.
        src={tries && !/^(data|blob):/.test(preview) ? preview + (preview.includes('?') ? '&' : '?') + 'retry=' + tries : preview}
        alt=""
        width={height}
        height={height}
        loading="lazy"
        decoding="async"
        crossOrigin="anonymous"
        onLoad={(e) => {
          setFit(artFit(e.currentTarget))
          setShown(true)
        }}
        onError={() => {
          if (tries >= ART_RETRIES) {
            setGaveUp(true)
            onGiveUp?.()
            return
          }
          // Пауза растёт: сеть после обрыва возвращается не мгновенно, а
          // семьсот карточек, бьющихся разом, добьют её окончательно.
          timer.current = setTimeout(() => setTries((n) => n + 1), artRetryDelay(tries))
        }}
        style={{
          maxWidth: '100%',
          maxHeight: height + 'px',
          height: 'auto',
          imageRendering: 'pixelated',
          // Прячем прозрачностью, а не display: скрытая картинка не попадает в
          // видимую область, и отложенная загрузка не начинается никогда -
          // каталог так и стоит пустым.
          opacity: shown ? 1 : 0,
          transform: fit || undefined,
          transition: 'opacity var(--m-t-base)',
        }}
      />
    )
  }
  const sign = item.slot === 'EMOTE' ? 'i-smile' : item.slot === 'EFFECT' || item.slot === 'AURA' ? 'i-zap' : 'i-shirt'
  return (
    <span className="cosmetic-sign">
      <Icon id={sign} />
    </span>
  )
}

const OFFICIAL_SKINS: CatalogSkin[] = [
  { key: 'off-steve', get label() { return t('Стив') }, url: mojangTexture('31f477eb1a7beee631c2ca64d06f8f68fa93a3386d04452ab27f43acdf1b60cb') },
  { key: 'off-alex', get label() { return t('Алекс') }, url: mojangTexture('46acd06e8483b176e8ea39fc12fe105eb3a2a4970f5100057e9d84d4b60bdfa7') },
  { key: 'off-ari', get label() { return t('Ари') }, url: mojangTexture('6ac6ca262d67bcfb3dbc924ba8215a18195497c780058a5749de674217721892') },
  { key: 'off-efe', get label() { return t('Эфе') }, url: mojangTexture('fece7017b1bb13926d1158864b283b8b930271f80a90482f174cca6a17e88236') },
  { key: 'off-makena', get label() { return t('Макена') }, url: mojangTexture('7cb3ba52ddd5cc82c0b050c3f920f87da36add80165846f479079663805433db') },
  { key: 'off-noor', get label() { return t('Нур') }, url: mojangTexture('6c160fbd16adbc4bff2409e70180d911002aebcfa811eb6ec3d1040761aea6dd') },
  { key: 'off-zuri', get label() { return t('Зури') }, url: mojangTexture('eee522611005acf256dbd152e992c60c0bb7978cb0f3127807700e478ad97664') },
]


/**
 * Разделы гардероба — два уровня, как в Roblox и Essential
 * (~/Documents/Claude/Работа/Проекты/millida/analysis/2026-09-23_wardrobe-research.md).
 * Верхний уровень — крупные разделы по телу, внутри — подкатегории чипами.
 * Девятнадцать вкладок по местам каталога читались как свалка (владелец
 * 23.09.2026: «дохуя всего и непонятно, как с этим работать»).
 */
interface ChipDef {
  key: string
  name: string
  slots: string[]
  /** Подборка внутри мест: только вещи с этой меткой каталога (`tags`). */
  tag?: string
}

/** Вещь лежит в чипе: её место из чипа, а у подборки — ещё и метка. */
const chipHas = (chip: ChipDef, item: { slot: string; tags?: string[] }) =>
  chip.slots.includes(item.slot) && (!chip.tag || !!item.tags?.includes(chip.tag))

interface SectionDef {
  key: string
  name: string
  icon: string
  chips: ChipDef[]
}

const COSMETIC_SECTIONS = (): SectionDef[] => [
  {
    key: 'head',
    name: t('Голова'),
    icon: 'i-hat',
    chips: [
      { key: 'HAT', name: t('Шляпы'), slots: ['HAT'] },
      { key: 'HEAD', name: t('Причёски'), slots: ['HEAD'] },
      { key: 'FACE', name: t('Лицо'), slots: ['FACE'] },
      { key: 'EARS', name: t('Уши и рога'), slots: ['EARS'] },
    ],
  },
  {
    key: 'body',
    name: t('Тело'),
    icon: 'i-shirt',
    chips: [
      { key: 'FULL_BODY', name: t('Костюмы'), slots: ['FULL_BODY'] },
      { key: 'TOP', name: t('Верх'), slots: ['TOP', 'ACCESSORY'] },
      { key: 'PANTS', name: t('Низ'), slots: ['PANTS', 'SKIRT', 'WAIST'] },
      { key: 'SHOES', name: t('Обувь'), slots: ['SHOES', 'FEET'] },
      { key: 'ARMS', name: t('Руки'), slots: ['ARMS', 'HAND', 'SHOULDERS', 'SHOULDER'] },
    ],
  },
  {
    key: 'back',
    name: t('Спина'),
    icon: 'i-wings',
    chips: [
      { key: 'WINGS', name: t('Крылья'), slots: ['WINGS'] },
      { key: 'BACK', name: t('За спиной'), slots: ['BACK'] },
    ],
  },
  { key: 'pet', name: t('Питомцы'), icon: 'i-paw', chips: [{ key: 'PET', name: t('Питомцы'), slots: ['PET'] }] },
  // Эмоции и ауры — одно «живое» место: не вещь на теле, а движение и частицы
  // (у Essential эмоции тоже отдельно от слотов). Так разделов восемь, а не девять.
  {
    key: 'emote',
    name: t('Эмоции'),
    icon: 'i-smile',
    chips: [
      { key: 'EMOTE', name: t('Эмоции'), slots: ['EMOTE'] },
      // Танцы и жесты из трендов: каталог помечает их `tags: ['TREND']`.
      { key: 'TREND', name: t('В тренде'), slots: ['EMOTE'], tag: 'TREND' },
      { key: 'EFFECT', name: t('Ауры'), slots: ['EFFECT', 'AURA', 'ICON'] },
    ],
  },
]

/** Баннер, рамка и значок: картинки профиля без 3D-модели. В гардероб и на фигуру не попадают. */
const PROFILE_ONLY_SLOTS = new Set(['BANNER', 'FRAME', 'BADGE'])
const withoutProfileSlots = <T extends { slot: string }>(items: T[]): T[] =>
  items.filter((i) => !PROFILE_ONLY_SLOTS.has(i.slot))

const KNOWN_SLOTS = new Set(['CAPE', ...COSMETIC_SECTIONS().flatMap((s) => s.chips.flatMap((c) => c.slots))])

/** Разделы с учётом того, что реально есть в каталоге: новое место каталога уходит в «Тело · Другое». */
function cosmeticSections(items: { slot: string; tags?: string[] }[]): SectionDef[] {
  // Каталог ещё грузится — показываем все разделы сразу, иначе первые секунды
  // видны только «Образы, Скины, Плащи» и полоса прыгает (владелец 24.09.2026).
  // Подборки по меткам ждут каталога: пустой чип «В тренде» ни к чему.
  if (!items.length) return COSMETIC_SECTIONS().map((sec) => ({ ...sec, chips: sec.chips.filter((c) => !c.tag) }))
  const unknown = Array.from(new Set(items.map((i) => i.slot).filter((s) => !KNOWN_SLOTS.has(s))))
  return COSMETIC_SECTIONS().map((sec) => ({
    ...sec,
    chips: sec.chips
      .concat(sec.key === 'body' && unknown.length ? [{ key: 'OTHER', name: t('Другое'), slots: unknown }] : [])
      .filter((c) => items.some((item) => chipHas(c, item))),
  })).filter((sec) => sec.chips.length > 0)
}

const SKIN_CHIPS = (): { key: 'mine' | 'search' | ShowcaseKind; name: string }[] => [
  { key: 'mine', name: t('Мои') },
  { key: 'top', name: t('Популярные') },
  { key: 'new', name: t('Новые') },
  { key: 'random', name: t('Случайные') },
  { key: 'search', name: t('Поиск') },
]

const NICK_RE = /^[A-Za-z0-9_]{3,16}$/


/** Сколько живёт «Отменить» после удаления скина: столько же, сколько тост с действием. */
const SKIN_UNDO_MS = 7000

/**
 * Удаления скинов, ждущие «Отменить». Очередь живёт вне экрана: тост с «Отменить» остаётся и после
 * ухода со скинов, и отмена должна сработать. Раньше времени удаления выполняются только при
 * выгрузке окна (лаунчер прячется под игру), чтобы удалённое не вернулось.
 */
const pendingSkinDeletes = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>()
let skinDeletesOnUnload = false
function laterSkinDelete(key: string, run: () => void): () => void {
  if (!skinDeletesOnUnload) {
    skinDeletesOnUnload = true
    window.addEventListener(UNLOAD_EVENT, () => {
      for (const [k, p] of pendingSkinDeletes) {
        clearTimeout(p.timer)
        pendingSkinDeletes.delete(k)
        p.run()
      }
    })
  }
  // Та же вещь уже ждёт удаления: удаление одно, отсчёт заново.
  const was = pendingSkinDeletes.get(key)
  if (was) clearTimeout(was.timer)
  const timer = setTimeout(() => {
    pendingSkinDeletes.delete(key)
    run()
  }, SKIN_UNDO_MS)
  pendingSkinDeletes.set(key, { timer, run })
  return () => {
    if (pendingSkinDeletes.get(key)?.timer !== timer) return
    clearTimeout(timer)
    pendingSkinDeletes.delete(key)
  }
}

const rewardProgress = (r: { unit: string; progress: number; goal: number }) =>
  r.unit === 'seconds'
    ? t('{n} из {goal} ч', { n: Math.floor(r.progress / 3600), goal: Math.floor(r.goal / 3600) })
    : t('{n} из {goal}', { n: r.progress, goal: r.goal })

const MILLIDA_SKINS_URL = 'https://millida.net/skins'

const MILLIDA_CAPE = '/capes/millida.png'


// Kept as files on disk: localStorage hit the webview quota and lost entries silently.
type MySkin = TextureEntry

interface CapeOption {
  id: string
  name: string
  url: string
  sub: string
  onAccount?: boolean
  active?: boolean
  msId?: string
  accId?: string
  wardrobeId?: string
  /// Карточка каталога: плащ надевается по этому идентификатору, PNG на сервер
  /// не уходит — плащ выдаёт сервер, а не файл на диске.
  catalogId?: string
  /// Плащ из каталога Millida, условие которого ещё не выполнено: карточка
  /// затемнена, надеть нельзя, но видно, что и сколько осталось сделать.
  locked?: boolean
  /// Текст условия получения («Наиграть 10 часов»).
  requirement?: string
  /// 0..100 — прогресс по условию.
  progress?: number
  /// «7 / 10 часов» — человеческий счётчик под полоской.
  progressLabel?: string
  rarity?: string
  /// Плащ за задание лаунчера: код задания, чтобы забрать его из окна условия.
  rewardCode?: string
  /// Условие выполнено — плащ можно забрать прямо сейчас.
  rewardReady?: boolean
  /// Подсказка, где выполняется условие.
  hint?: string
  /// Плащ выдаётся за достижение, а не просто лежит на аккаунте. Такие живут во
  /// вкладке украшений вместе с остальной косметикой, ради которой играют.
  earned?: boolean
}


async function migrateStored(kind: TextureKind, key: string): Promise<MySkin[] | null> {
  let stored: { name?: string; data?: string; slim?: boolean }[] = []
  const raw = localStorage.getItem(key)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    stored = Array.isArray(parsed) ? parsed : []
  } catch {
    localStorage.removeItem(key)
    return null
  }
  let list: MySkin[] | null = null
  for (const item of stored.slice(0, 24).reverse()) {
    if (!item || typeof item.data !== 'string') continue
    try {
      list = await saveTexture(kind, item.name || t('Скин'), item.data, !!item.slim)
    } catch {}
  }
  localStorage.removeItem(key)
  return list
}

const skinBust = new Map<string, number>()

const skinUrl = (n: string) => {
  const base = LAUNCHER_API + '/heads/skin/' + encodeURIComponent(n)
  const v = skinBust.get(n.trim().toLowerCase())
  return v ? base + '?v=' + v : base
}

/// Сброс скина проходит на лицензии сразу, а /v2/heads отдаёт прежнюю текстуру:

// Manual arm type wins over autodetect, which misreads skins without transparent areas.
const VARIANT_KEY = 'm-skin-variant'

function readVariants(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(VARIANT_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

// Ручной выбор рук больше не учитываем: руки определяются по текстуре
// (правка владельца 23.09.2026), старые сохранённые выборы игнорируются.
/** Дольше этого фигура не ждёт надетого, мс: дальше показывается как есть. */
const DRESS_WAIT_MS = 2500

/** Тот же ли состав надетого: вещи и расцветки, порядок не важен. */
function sameWorn(a: WornCosmetic[], b: WornCosmetic[]): boolean {
  const key = (l: WornCosmetic[]) => l.map((w) => w.id + '~' + (w.variant || '')).sort().join(',')
  return a.length === b.length && key(a) === key(b)
}

function recallVariant(_key: string): string | null {
  return null
}

function rememberVariant(key: string, variant: string) {
  const map = readVariants()
  map[key] = variant
  const keys = Object.keys(map)
  for (const stale of keys.slice(0, Math.max(0, keys.length - 200))) delete map[stale]
  try {
    localStorage.setItem(VARIANT_KEY, JSON.stringify(map))
  } catch {}
}


// The figure is 32 skin pixels tall, so only a multiple of 32 keeps every pixel
// the same height on screen; 132 px gave rows of 4 and 5 pixels side by side.
const FIGURE_CELLS = 32
const CAPE_CELLS = 16
const snapPx = (px: number, cells: number) => Math.max(1, Math.round(px / cells)) * cells

function SkinThumb({ url, size: askedSize = 128, slim }: { url: string; size?: number; slim?: boolean }) {
  const size = snapPx(askedSize, FIGURE_CELLS)
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    loadImg(url)
      .then((img) => {
        if (!alive) return
        const cv = ref.current
        if (!cv) return
        const g = skinCanvas(cv)
        if (!g) return
        cv.width = 16
        cv.height = 32
        drawFront(g, img, slim === undefined ? detectSlim(img) : slim)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [url, slim])
  return (
    <canvas
      ref={ref}
      style={{ width: (size * 16) / 32 + 'px', height: size + 'px', imageRendering: 'pixelated', display: 'block' }}
    />
  )
}

function SkinCardThumb({ url, slim }: { url: string; slim?: boolean }) {
  return (
    <SkinBody
      url={url}
      model={slim === undefined ? 'auto-detect' : slim ? 'slim' : 'default'}
      fallback={<SkinThumb url={url} slim={slim} />}
    />
  )
}

function CatalogThumb({ nick, url }: { nick?: string; url?: string }) {
  return <SkinCardThumb url={url || skinUrl(nick || 'MHF_Steve')} />
}

interface AccTexture {
  skin: string
  cape: string | null
  slim: boolean
}

const texCache = new Map<string, { at: number; tex: AccTexture }>()
const TEX_TTL = 300000

const DEFAULT_SKIN = OFFICIAL_SKINS[0].url as string

/// Текстуры Mojang запрашиваем только для лицензии. Офлайн- и Millida-аккаунт
/// ищутся по нику, а ник в Mojang принадлежит другому человеку: раньше игрок
/// видел и применял чужой скин, считая его своим.
async function loadAccountTexture(a: Account, millida: AccTexture | null): Promise<AccTexture> {
  if (a.kind === 'microsoft' && hasTauri()) {
    const key = a.uuid || a.nick
    const hit = texCache.get(key)
    if (hit && Date.now() - hit.at < TEX_TTL) return hit.tex
    try {
      const t = await mcTextures(key)
      const tex = { skin: t.skin || DEFAULT_SKIN, cape: t.cape, slim: !!t.slim }
      texCache.set(key, { at: Date.now(), tex })
      return tex
    } catch {}
  }
  if (millida && (a.kind === 'millida' || ownsNick(a, true, millidaGameNick()))) return millida
  return { skin: DEFAULT_SKIN, cape: null, slim: false }
}

/// Offline and Microsoft accounts keep the skin locally.
async function headDataUrl(url: string, size = 64): Promise<string> {
  const img = await loadImg(url)
  const s = img.width / 64
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const g = skinCanvas(c)
  if (!g) throw new Error(t('canvas недоступен'))
  g.imageSmoothingEnabled = false
  g.drawImage(img, 8 * s, 8 * s, 8 * s, 8 * s, 0, 0, size, size)
  if (img.height >= img.width) g.drawImage(img, 40 * s, 8 * s, 8 * s, 8 * s, 0, 0, size, size)
  return c.toDataURL('image/png')
}

const localSkinHash = (file: string) => /-([0-9a-f]{8})\.png$/i.exec(file)?.[1]?.toLowerCase() ?? null
const wardrobeSkinHash = (url: string) => /-([0-9a-f]{32})\.png(?:[?#].*)?$/i.exec(url)?.[1]?.slice(0, 8).toLowerCase() ?? null

/**
 * Повтор запроса при обрыве связи. Наш путь до сервера идёт через щит, и он
 * временами роняет соединение на середине ответа - для игрока это выглядит как
 * «каталог недоступен», хотя сервер жив и следующая попытка проходит.
 */
async function withRetry<T>(run: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown
  for (let at = 0; at < tries; at += 1) {
    try {
      return await run()
    } catch (e) {
      last = e
      if (at + 1 < tries) await new Promise((wait) => setTimeout(wait, 400 * (at + 1)))
    }
  }
  throw last
}


// Cape back face: UV (1,1) sized 10x16 on the standard 64x32 cape texture.
/**
 * Плащ без картинки (награда ещё не выдана — у неё нет файла, или файл не загрузился): вместо значка битой картинки —
 * пиксельный плащ-заготовка той же формы 10×16 (владелец 16.12.2026: «пустые картинки»).
 */
function drawCapeBlank(g: CanvasRenderingContext2D) {
  g.fillStyle = '#1f6f3a'
  g.fillRect(0, 0, 10, 16)
  g.fillStyle = '#2f9a52'
  g.fillRect(1, 1, 8, 14)
  g.fillStyle = '#3fbf66'
  for (let y = 2; y < 14; y += 3) g.fillRect(2 + (y % 2), y, 1, 1)
  g.fillStyle = '#0f3d20'
  g.fillRect(3, 6, 4, 4)
  g.fillStyle = '#ffffff'
  g.fillRect(4, 7, 2, 2)
}

function CapePreview({ url, h: askedH = 64 }: { url: string; h?: number }) {
  const h = snapPx(askedH, CAPE_CELLS)
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    const blank = () => {
      const cv = ref.current
      if (!alive || !cv) return
      const g = skinCanvas(cv)
      if (!g) return
      cv.width = 10
      cv.height = 16
      g.imageSmoothingEnabled = false
      drawCapeBlank(g)
    }
    if (!url) {
      blank()
      return () => {
        alive = false
      }
    }
    loadImg(url)
      .then((img) => {
        const cv = ref.current
        if (!alive || !cv) return
        const g = skinCanvas(cv)
        if (!g) return
        const s = img.width / 64
        cv.width = 10
        cv.height = 16
        g.imageSmoothingEnabled = false
        g.clearRect(0, 0, 10, 16)
        g.drawImage(img, 1 * s, 1 * s, 10 * s, 16 * s, 0, 0, 10, 16)
      })
      .catch(blank)
    return () => {
      alive = false
    }
  }, [url])
  return (
    <canvas
      ref={ref}
      style={{ width: (h * 10) / 16 + 'px', height: h + 'px', imageRendering: 'pixelated', display: 'block', borderRadius: '4px' }}
    />
  )
}

/** Первый свой скин — праздник один раз на компьютер. */
function firstSkinEver(): boolean {
  try {
    if (localStorage.getItem('m-first-skin')) return false
    localStorage.setItem('m-first-skin', '1')
    return true
  } catch {
    return false
  }
}

/** Скин не выбран: гость видит того же героя, что в лобби и магазине, вошедший — скин своего ника. */
const bareSkin = (nick: string): string => guestLook(hasMillidaAccount())?.skin ?? skinUrl(nick)

export function Skins({ on }: { on: boolean }) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<SkinViewEngine | null>(null)
  const accounts = useAccounts((s) => s.list)
  const activeId = useAccounts((s) => s.active)
  const [nick, setNick] = useState(() => (getAccount() || { nick: '' }).nick || 'MHF_Steve')
  const [skinSrc, setSkinSrc] = useState<string | null>(null)
  // Последний применённый скин — для «Вернуть» в уведомлении. Выбор скина сразу
  // применяет его на аккаунт, и случайный клик по каталогу раньше нечем было
  // откатить (аудит 22.09.2026, docs/audit-2026-09-22/social.md).
  const appliedRef = useRef<string | null>(null)
  // Номер последнего выбора скина и очередь запросов к серверу: каждый новый
  // клик делает прежние устаревшими, и они не доходят до сервера.
  const skinPick = useRef(0)
  const skinQueue = useRef<Promise<unknown>>(Promise.resolve())
  /** Выбор сделан руками: обновление каталога больше не переставляет отметку и фигуру. */
  const userPicked = useRef(false)
  const startSkinPick = () => {
    userPicked.current = true
    return ++skinPick.current
  }
  const queueSkin = (token: number, job: () => Promise<void>): Promise<void> => {
    const run = skinQueue.current.then(() => (token === skinPick.current ? job() : undefined))
    skinQueue.current = run.catch(() => {})
    return run
  }
  useEffect(() => {
    if (appliedRef.current == null && skinSrc) appliedRef.current = skinSrc
  }, [skinSrc])
  const [variant, setVariant] = useState('classic')
  const [cape, setCape] = useState('none')
  // Раздел гардероба и выбранный в нём чип. Чип помнится за разделом: вернулся
  // в «Голову» — снова на тех же шляпах.
  // Гардероб открывается с первого раздела — «Образы» (владелец 24.09.2026).
  const [section, setSection] = useState(() => (hasMillidaAccount() ? 'cases' : 'looks'))
  const [trySkin, setTrySkin] = useState<CatalogSkin | null>(null)
  const [feedSort, setFeedSort] = useState<FeedSort>(loadFeedSort)
  /** Блоки магазина в разделе «Магазин» — то же состояние и покупки, что у экрана магазина. */
  const shop = useShop(on)
  const [chipBy, setChipBy] = useState<Record<string, string>>({})
  const [own, setOwn] = useState('all')
  const [catQuery, setCatQuery] = useState('')
  const [catKind, setCatKind] = useState<ShowcaseKind>('top')
  const [catCards, setCatCards] = useState<ShowcaseCard[]>([])
  const [catFailed, setCatFailed] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [svReady, setSvReady] = useState(false)
  const [m3d, setM3d] = useState<Mine3dModule | null>(null)
  const [engineReady, setEngineReady] = useState(0)
  const [modelShown, setModelShown] = useState(false)
  const [viewerAwake, setViewerAwake] = useState(false)
  const [mySkins, setMySkins] = useState<MySkin[]>([])
  const [myCapes, setMyCapes] = useState<MySkin[]>([])
  const [textures, setTextures] = useState<Record<string, AccTexture>>({})
  // Сброс скина знает правду о текстурах раньше их источников: счётчик заставляет
  // перечитать текстуры аккаунтов после того, как кеш уже заполнен этой правдой.
  const [texEpoch] = useState(0)
  const [wardrobe, setWardrobe] = useState<WardrobeItem[]>([])
  const wardrobeSkinHashes = new Set(
    wardrobe.flatMap((w) => {
      const h = w.kind === 'skin' ? wardrobeSkinHash(w.url) : null
      return h ? [h] : []
    }),
  )
  const [millidaTex, setMillidaTex] = useState<AccTexture | null>(null)
  const [rewards, setRewards] = useState<RewardItem[]>([])
  const [claiming, setClaiming] = useState('')
  const [activeWardrobe, setActiveWardrobe] = useState<string | null>(null)
  // Каталог плащей Millida: и открытые, и закрытые — закрытые показываем
  // затемнёнными с условием, ради них и играют.
  const [capeCatalog, setCapeCatalog] = useState<CapeCatalogItem[]>([])
  const [mojangCapes, setMojangCapes] = useState<MojangCape[]>([])
  // Косметика мода: каталог общий, права — личные, надетое приходит тем же
  // адресом, каким его видят другие игроки.
  const [cosmetics, setCosmetics] = useState<CosmeticItem[]>([])
  const [cosmeticOwned, setCosmeticOwned] = useState<string[]>([])
  const [giftLabels, setGiftLabels] = useState<Record<string, string>>({})
  const refreshGiftLabels = () => {
    if (!hasMillidaAccount()) return
    void loadInventory()
      .then((inv) => {
        const labels: Record<string, string> = {}
        for (const it of inv.items) if (it.gift?.label) labels[it.code] = it.gift.label
        setGiftLabels(labels)
      })
      .catch(() => undefined)
  }
  useEffect(() => {
    if (on) refreshGiftLabels()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, activeId])
  /** Каталог, права и надетое доехали (счётчик загрузок) — можно выполнить «Надеть» извне. */
  const [cosReady, setCosReady] = useState(0)
  const wearRefs = useWearIntent((s) => s.refs)
  const [worn, setWorn] = useState<WornCosmetic[]>([])
  const playTarget = useVisuals((s) => s.target?.profile)
  // Empty before the answer is «not known», empty after something was worn is «taken off».
  const hadWorn = useRef(false)
  useEffect(() => {
    if (!worn.length && !hadWorn.current) return
    hadWorn.current = true
    useWornCount.setState({ count: worn.filter((w) => w.slot !== 'EMOTE').length })
  }, [worn])
  // Надетое уже известно (служба ответила или взяли образ с прошлого раза): до этого фигуру не
  // показываем голой (04.11.2026: «в "Мой скин" персонаж при первом рендере голый»).
  const wornLoaded = useRef(false)
  const wornKnown = useRef(false)
  const [dressReady, setDressReady] = useState(false)
  // Гардероб службы уже пришёл: скин с прошлого раза его не перебивает.
  const wardrobeIn = useRef(false)
  // Каталог уже есть (или не пришёл совсем): без него надетое не во что превратить.
  const catalogIn = useRef(false)
  // Скидка магазина началась или кончилась при открытом экране: цены на карточках меняются сами.
  const sale = useShopSale()
  useEffect(() => {
    if (!catalogIn.current) return
    void loadCosmeticCatalog().then((c) => setCosmetics(withoutProfileSlots(c.items || [])), () => {})
  }, [sale])

  const [cosmeticQuery, setCosmeticQuery] = useState('')
  const [cosmeticsFailed, setCosmeticsFailed] = useState(false)
  const [wardrobeFailed, setWardrobeFailed] = useState(false)
  const [plus, setPlus] = useState<PlusStatus | null>(null)
  const shopTier = usePlus((st) => st.tier)
  /**
   * Примерка: вещи, надетые на фигуру в окне, но не на игроке. Мерить надо до
   * покупки и сразу несколько - шляпа с крыльями смотрятся иначе, чем каждая
   * сама по себе, и решение принимают по всему набору.
   */
  const [fitting, setFitting] = useState<CosmeticItem[]>([])
  /** Наборы магазина (раздел «Образы → Наборы») и набор, который сейчас примеряется. */
  const [setList, setSetList] = useState<SetView[]>([])
  const [setOffer, setSetOffer] = useState<SetOffer | null>(null)
  const [setBusy] = useState('')
  const [fitLoading, setFitLoading] = useState<string[]>([])
  const [variantById, setVariantById] = useState<Record<string, string>>({})
  const [emoting, setEmoting] = useState(false)
  const [stars, setStars] = useState<string[]>(() => starredIds())
  // Какое достижение открывает вещь: из прогресса игрока, одной загрузкой. Нет ответа — общая пометка.
  const [achSources, setAchSources] = useState<Map<string, string>>(() => new Map())
  useEffect(() => {
    let alive = true
    loadEconomyProgress()
      .then((p) => alive && setAchSources(achievementSources(p)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  /**
   * Сколько вещей раскрыто в каждом разделе. Каталог на семьсот картинок,
   * выложенный разом, минуту тянет их по сети и всё это время выглядит пустым:
   * показываем первый экран и раскрываем по просьбе.
   */
  const [shownPerSlot, setShownPerSlot] = useState<Record<string, number>>({})
  const [rubies, setRubies] = useState<number | null>(null)
  const [cosmeticBusy, setCosmeticBusy] = useState('')
  // Все плащи лицензии по аккаунтам: сессионный профиль отдаёт только надетый,
  // из-за чего «на аккаунте» помечался ровно один плащ.
  const [msCapes, setMsCapes] = useState<Record<string, MsCape[]>>({})
  // Свой скин отмечается по имени файла, а не по месту в списке: список
  // сдвигается при загрузке и удалении, и отметка переезжала на соседний скин
  // (владелец 24.09.2026: «нажимаю одно — применяет другое»).
  const [activeMy, setActiveMy] = useState<string | null>(null)
  const activeMyRef = useRef<string | null>(null)
  activeMyRef.current = activeMy
  const mySkinOf = (file: string | null) => (file ? mySkins.find((s) => s.file === file) : undefined)
  const activeMyHash = activeMy ? localSkinHash(activeMy) : null
  const capeTouched = useRef(false)
  const wardrobeVariantRef = useRef(false)
  // Request sequence: a late autodetect answer must not override a newer choice.
  const autoSeq = useRef(0)
  // Чей это вариант рук: переключатель на сцене запоминает выбор за тем же
  // скином, за которым его помнит автоопределение.
  const variantKeyRef = useRef('')
  const [, setTagAt] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (!hasTauri()) return
    let alive = true
    const load = async (kind: TextureKind, key: string, apply: (list: MySkin[]) => void) => {
      try {
        const migrated = await migrateStored(kind, key)
        const list = migrated || (await listTextures(kind))
        if (alive) apply(list)
      } catch (e) {
        showToast(t('Не удалось прочитать свои текстуры: {error}', { error: tx(e) }), 'error')
      }
    }
    void load('skins', 'm-my-skins', setMySkins)
    void load('capes', 'm-my-capes', setMyCapes)
    return () => {
      alive = false
    }
  }, [])

  // Локальную копию читает мод скинов в игре. Она обновляется только тем, что
  // делает лаунчер, поэтому скин, надетый на сайте или пришедший из заказа,
  // оставлял в игре текстуру с прошлого «Применить»: другие игроки видели новую,
  // сам игрок — старую.
  // Скин и плащ аккаунта — в копию для игры (lib/localLook). Плащ передаётся, когда он известен:
  // раньше копия жила без плаща, и плащ из лаунчера в игре не появлялся.
  const syncLocalSkin = (url: string | null, slim: boolean, cape?: string | null) => syncLocalLook(url, cape, slim)

  /// Удалённый скин нельзя ни скопировать, ни оставить в сборке: копия на диске
  /// стирается вместе с ним, иначе в игре остаётся текстура, которой у игрока
  /// больше нет, а попытка её обновить падает на пропавшем файле.
  const dropLocalSkin = async () => {
    if (!hasTauri()) return
    forgetLocalLook()
    await setLocalSkin('', null, variant === 'slim').catch(() => {})
  }

  const refreshWardrobe = async () => {
    if (!hasMillidaAccount()) return
    try {
      const w = await withRetry(loadWardrobe)
      wardrobeIn.current = true
      setWardrobe(w.items)
      setMillidaTex(
        w.active.skinUrl
          ? { skin: w.active.skinUrl, cape: w.active.capeUrl, slim: w.active.model === 'slim' }
          : null,
      )
      syncHead(w.active.skinUrl)
      const cur = w.items.find((i) => i.kind === 'skin' && i.url === w.active.skinUrl)
      // Пока человек ничего не выбрал, фигура и отметка — как на аккаунте: его
      // собственный скин, а не скин по нику (там стоял стандартный).
      if (!userPicked.current) {
        setActiveWardrobe(cur ? cur.id : null)
        if (w.active.skinUrl) setSkinSrc(w.active.skinUrl)
      }
      await syncLocalSkin(w.active.skinUrl, w.active.model === 'slim', w.active.capeUrl).catch((e) =>
        showToast(t('На этом компьютере скин не обновился — в сборках останется прежний: {error}', { error: tx(e) }), 'error'),
      )
      if (!wardrobeVariantRef.current) {
        wardrobeVariantRef.current = true
        const key = cur ? 'w:' + cur.id : null
        const saved = key ? recallVariant(key) : null
        if (saved || w.active.skinUrl) {
          autoSeq.current++
          setVariant(saved || (w.active.model === 'slim' ? 'slim' : 'classic'))
        }
      }
      setWardrobeFailed(false)
    } catch (e) {
      setWardrobeFailed(true)
      console.warn('[skins] wardrobe', e)
      trackFailure('skins', e, { step: 'wardrobe_load' })
      showToast(t('Каталог скинов не загрузился'), 'error')
    }
  }

  /// Каталог косметики и права на неё. Каталог открыт всем, права — только
  /// вошедшему, поэтому отказ по правам не должен прятать сам каталог.
  const refreshCosmetics = async () => {
    setCosmeticsFailed(false)
    try {
      const catalog = await withRetry(loadCosmeticCatalog)
      catalogIn.current = true
      setCosmetics(withoutProfileSlots(catalog.items || []))
    } catch {
      catalogIn.current = true
      setCosmetics([])
      // Пустой каталог и не доехавший каталог - разные вещи: во втором случае
      // человеку нужна кнопка, а не сообщение о том, что вещей нет.
      setCosmeticsFailed(true)
      return
    }
    if (!hasMillidaAccount()) {
      setCosReady((n) => n + 1)
      return
    }
    // Права и надетое — разом, а не друг за другом. uuid игрового профиля, а не аккаунта: «кто что
    // носит» спрашивают по нему, и спрашивается он раз на аккаунт (lib/playerUuid).
    const [owned, served] = await Promise.allSettled([
      loadCosmeticOwned(),
      playerUuid().then((uuid) => (uuid ? loadWornCosmetics(uuid) : null)),
    ])
    const ownedIds = owned.status === 'fulfilled' ? owned.value.items || [] : []
    setCosmeticOwned(ownedIds)
    if (ownedIds.length) {
      void catalogKnowing(ownedIds)
        .then((known) => {
          if (known.items?.length) setCosmetics(withoutProfileSlots(known.items))
        })
        .catch(() => {})
    }
    wornLoaded.current = served.status === 'fulfilled' && served.value !== null
    if (served.status === 'fulfilled' && served.value) {
      const list = served.value.filter((w) => !PROFILE_ONLY_SLOTS.has(w.slot))
      // Тот же состав, что уже на фигуре (образ с прошлого раза), — не переодеваем: вещи не мигают.
      setWorn((now) => (sameWorn(now, list) ? now : list))
      if (!list.length) setDressReady(true)
    } else if (!wornKnown.current) {
      setWorn([])
      setDressReady(true)
    }
    // Служба не ответила — остаётся образ с прошлого раза, а не голая фигура.
    wornKnown.current = true
    setCosReady((n) => n + 1)
  }

  // «Надеть» из сундука, пропуска или магазина (владелец 24.09.2026, 19:56):
  // своё сразу надевается и сохраняется, чужое встаёт на фигуру примеркой;
  // гардероб открывается на разделе вещи.
  useEffect(() => {
    if (!wearRefs || !cosReady || !cosmetics.length) return
    const { fit, offer } = useWearIntent.getState()
    useWearIntent.getState().set(null)
    const items = wearRefs.flatMap((r) => {
      const same = cosmetics.filter((c) => c.id === r.code || c.baseId === r.code)
      const hit = (r.variant && same.find((c) => c.id.endsWith('~' + r.variant))) || same.find((c) => c.id === r.code) || same[0]
      return hit ? [hit] : []
    })
    if (!items.length) return
    const first = items[0]!
    if (first.slot === 'CAPE') pickSection('cape')
    else {
      const sec = sections.find((x) => x.chips.some((c) => c.slots.includes(first.slot)))
      const chip = sec?.chips.find((c) => c.slots.includes(first.slot))
      if (sec && chip) {
        setChipBy((now) => ({ ...now, [sec.key]: chip.key }))
        pickSection(sec.key)
      }
    }
    // «Примерить набор»: на фигуру встаёт всё, даже своё, и рядом «Докупить набор».
    const mine = fit ? [] : items.filter((c) => !cosmeticLocked(c))
    const other = fit ? items : items.filter((c) => cosmeticLocked(c))
    if (fit) setSetOffer(offer)
    if (other.length) setFitting((now) => replaceWorn(now, other))
    if (!mine.length) return
    const next = replaceWorn(worn, mine.map((c) => ({ id: c.id, slot: c.slot, variant: variantOf(c)?.name })))
    setCosmeticBusy('fitting')
    // Своё — сразу на фигуру, не дожидаясь службы (04.11.2026: «надевание набора очень долгое»);
    // служба отказала — снимаем обратно и говорим почему.
    const before = worn
    // Примерка на тех же местах уходит вместе с надеванием и возвращается, если служба откажет.
    const tried = fitting.filter((c) => mine.some((m) => wearSlot(m.slot) === wearSlot(c.slot)))
    setWorn(next)
    setFitting((now) => now.filter((c) => !mine.some((m) => wearSlot(m.slot) === wearSlot(c.slot))))
    applyWorn(next)
      .then(() => showToast(t('Надето — видят игроки с Millida'), 'ok'))
      .catch((e) => {
        setWorn((now) => (now === next ? before : now))
        setFitting((now) => now.concat(tried.filter((c) => !now.some((x) => wearSlot(x.slot) === wearSlot(c.slot)))))
        trackFailure('skins', e, { step: 'cosmetic_wear' })
        showToast(apiErrorText(e, t('Не удалось надеть')), 'error')
      })
      .finally(() => setCosmeticBusy(''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wearRefs, cosReady, cosmetics])

  /// Надеть или снять: набор перезаписывается целиком, поэтому здесь и
  /// собирается новый список — сервер не знает про «сними одну».
  /** Вещь закрыта: платная и права на неё пока нет. */
  const cosmeticLocked = (item: CosmeticItem) =>
    item.access !== 'FREE' && !cosmeticOwned.includes(item.id)

  /**
   * Надеть набор и сказать, если служба приняла не всё. Экран оставлял вещь на фигуре и писал
   * «Надето», а на аккаунте её не было — в игре её и не видно (11.11.2026, «капюшон не
   * отображается»).
   */
  const applyWorn = async (items: WornCosmetic[]) => {
    if (!wornLoaded.current) {
      await refreshCosmetics()
      // The pending list was built without the saved outfit. Retry from the refreshed state.
      throw new Error(t('Не удалось надеть'))
    }
    return applyCosmetics(items).then((r) => {
      // После «Надето» вызывающего кода: предупреждение должно остаться последним словом.
      if (r.ok && r.applied < items.length)
        window.setTimeout(() => showToast(t('Надето не всё: служба приняла {applied} из {total} вещей. Остальных нет на аккаунте — в игре их не будет', { applied: r.applied, total: items.length }), 'error'), 0)
      return r
    })
  }

  const shownIn = (slot: string) => shownPerSlot[slot] ?? COSMETICS_FIRST_PAGE

  const showMoreIn = (slot: string) =>
    setShownPerSlot((now) => ({ ...now, [slot]: (now[slot] ?? COSMETICS_FIRST_PAGE) + COSMETICS_PAGE }))

  const refreshPlus = () => loadPlus().then(setPlus).catch(() => setPlus(null))

  const refreshRubies = () => loadBalance().then((b) => setRubies(b.balance)).catch(() => setRubies(null))

  /** Выбранный цвет вещи и его картинка: по умолчанию тот же, что на картинке. */
  const variantOf = (item: CosmeticItem) => {
    const list = item.variants ?? []
    if (!list.length) return null
    const picked = variantById[item.id]
    return list.find((v) => v.name === picked) ?? defaultVariant(list)
  }

  const textureOf = (item: CosmeticItem) => variantOf(item)?.texture ?? item.texture
  const glowOf = (item: CosmeticItem) => variantOf(item)?.emissive ?? item.emissive

  // Примеряемое вытесняет надетое на том же месте: на голове не может быть
  // двух шляп, и показывать обе - врать о том, как это будет выглядеть.
  // Наведение на плитку — временная примерка (мышь, без клика): вещь на фигуре, пока мышь над плиткой.
  const [hoverId, setHoverId] = useState<string | null>(null)
  const hoverTimer = useRef(0)
  const previewOf = (id: string) => (on: boolean) => {
    window.clearTimeout(hoverTimer.current)
    if (on) hoverTimer.current = window.setTimeout(() => setHoverId(id), 120)
    else setHoverId((now) => (now === id ? null : now))
  }
  const dressed = useMemo(() => {
    const hover = hoverId ? cosmetics.find((c) => c.id === hoverId) : undefined
    const trial = hover && !fitting.some((c) => c.id === hover.id) ? fitting.filter((c) => wearSlot(c.slot) !== wearSlot(hover.slot)).concat(hover) : fitting
    const busySlots = new Set(trial.map((c) => wearSlot(c.slot)))
    return worn
      .filter((w) => !busySlots.has(wearSlot(w.slot)))
      .map((w) => cosmetics.find((c) => c.id === w.id))
      .concat(trial)
      .filter((c): c is CosmeticItem => Boolean(c))
  }, [worn, fitting, cosmetics, hoverId])
  // Маска режет скин только под тем, чья модель уже здесь: вещь, которая не пришла, оставляла дыру в теле.
  const [landed, setLanded] = useState(0)
  const skinMasks = useMemo(() => {
    const here = dressed.filter(modelHere)
    return maskUrls(here, variant === 'slim', emoting ? here.find((c) => c.slot === 'EMOTE') : undefined).join(' ')
  }, [dressed, variant, emoting, landed])
  const capeCovered = useMemo(() => hidesRegularCape(dressed), [dressed])

  /** Надеть вещь на фигуру в окне или снять её оттуда. Покупка тут ни при чём. */
  const tryOn = (item: CosmeticItem) => {
    // В слоте одна вещь: вторые уши вытесняют первые из сета. Раньше молча — игрок
    // думал, что покупает обе пары, а приходила одна (обращение 14.11.2026).
    const pushed = fitting.find((c) => wearSlot(c.slot) === wearSlot(item.slot) && c.id !== item.id)
    if (pushed && !fitting.some((c) => c.id === item.id) && cosmeticLocked(pushed))
      showToast(t('«{old}» убрано из сета: в этом слоте одна вещь. Купить обе — по очереди', { old: pushed.name }))
    setFitting((now) =>
      now.some((c) => c.id === item.id)
        ? now.filter((c) => c.id !== item.id)
        : now.filter((c) => wearSlot(c.slot) !== wearSlot(item.slot)).concat(item),
    )
  }

  /**
   * Сет помнится между заходами: собрал, ушёл копить — вернулся и докупил
   * (владелец 24.09.2026). Храним только id, вещи берём из свежего каталога:
   * цена и доступ могли поменяться. Своё и исчезнувшее из каталога отпадает.
   */
  const fitKey = 'm-fitset:' + (activeId || 'guest')
  const fitRestored = useRef('')
  useEffect(() => {
    if (!cosmetics.length || fitRestored.current === fitKey) return
    fitRestored.current = fitKey
    let ids: string[] = []
    try {
      const raw = JSON.parse(localStorage.getItem(fitKey) || '[]')
      if (Array.isArray(raw)) ids = raw.filter((x): x is string => typeof x === 'string')
    } catch {}
    const bySlot = new Map<string, CosmeticItem>()
    for (const id of ids) {
      const item = cosmetics.find((c) => c.id === id)
      if (item && item.access !== 'FREE' && !cosmeticOwned.includes(item.id)) bySlot.set(item.slot, item)
    }
    // Примерка, пришедшая снаружи (набор, «Примерить»), уже на фигуре — её не затираем.
    setFitting((now) => (now.length ? now : Array.from(bySlot.values())))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cosmetics, fitKey])
  useEffect(() => {
    if (fitRestored.current !== fitKey) return
    try {
      localStorage.setItem(fitKey, JSON.stringify(fitting.map((c) => c.id)))
    } catch {}
  }, [fitting, fitKey])

  // The catalog first comes from disk and then fresh from the server: tried-on items must follow it,
  // or the bill and the reward keep the stale price and rarity.
  useEffect(() => {
    if (!cosmetics.length) return
    setFitting((now) => {
      const next = now.map((c) => cosmetics.find((x) => x.id === c.id) ?? c)
      return next.every((c, i) => c === now[i]) ? now : next
    })
  }, [cosmetics])

  const fragCards = useFragmentCards()
  const [wholePrices, setWholePrices] = useState<ReadonlyMap<string, number | null>>(new Map())
  const startedFitting = fitting.filter((c) => fragCards.has(c.id)).map((c) => c.id).join(',')
  useEffect(() => {
    if (!startedFitting || !hasMillidaAccount()) return
    let live = true
    quoteWardrobe(startedFitting.split(','))
      .then((prices) => live && setWholePrices(prices))
      .catch((e) => console.warn('[wardrobe] quote', e))
    return () => {
      live = false
    }
  }, [startedFitting, fragCards, shopTier, cosmeticOwned])
  // Вещь дня в примерке стоит столько же, сколько на своей карточке в магазине.
  const [shelves, setShelves] = useState<ReadonlyMap<string, Offer>>(new Map())
  const shopping = fitting.some((c) => cosmeticLocked(c) && onSale(c)) && hasMillidaAccount()
  useEffect(() => {
    if (!shopping) return
    let live = true
    loadShelves()
      .then((got) => live && setShelves(got))
      .catch((e) => console.warn('[wardrobe] shelves', e))
    return () => {
      live = false
    }
  }, [shopping, shopTier, cosmeticOwned])
  const wholePriceOf = (c: CosmeticItem) => {
    const price = wholePrices.has(c.id) ? wholePrices.get(c.id) : priceFor(c, tierPct(shopTier))
    return cheapest(shelves, c.id, price)?.price ?? price
  }
  const topUpOf = (c: CosmeticItem): (FragmentCard & { topUp: number }) | undefined => {
    if (!cosmeticLocked(c) || c.caseOnly || c.calendar) return undefined
    const f = fragCards.get(c.id)
    if (!f || !f.topUp || f.topUp <= 0 || f.buyable === false || f.have >= f.need) return undefined
    return topUpPaysOff(f.topUp, onSale(c) ? wholePriceOf(c) : null) ? { ...f, topUp: f.topUp } : undefined
  }
  const topUpPiece = async (id: string) => {
    const item = fitting.find((c) => c.id === id)
    const f = item ? topUpOf(item) : undefined
    if (!item || !f || cosmeticBusy) return
    if (!hasMillidaAccount()) return showLogin()
    setCosmeticBusy('fitting')
    try {
      if (onSale(item)) {
        const quoted = await quoteFitting([id]).catch(() => null)
        if (!quoted) {
          showToast(t('Не удалось узнать цену, попробуй ещё раз'), 'error')
          return
        }
        if (!topUpPaysOff(f.topUp, quoted.get(id)?.price)) {
          setWholePrices((now) => new Map([...now, ...[...quoted].map(([code, offer]) => [code, offer?.price ?? null] as const)]))
          await buyFitting([item])
          return
        }
      }
      const res = await topUpFragments({ code: item.id, name: item.name }, f.topUp, { have: f.have, need: f.need }, { from: 'wardrobe', balance: rubies })
      if (!res) return
      setRubies(res.balance)
      void refreshMoney()
      setCosmeticOwned((now) => Array.from(new Set(now.concat(item.id))))
      window.dispatchEvent(new Event(FRAGMENTS_CHANGED))
      showToast(t('{name} собрана', { name: item.name }), 'ok', undefined, { label: t('Надеть'), run: () => wearNow([{ code: item.id }]) })
    } finally {
      setCosmeticBusy('')
    }
  }

  /** Что из примеренного придётся купить и сколько это стоит. */
  const fittingBill = fitting.filter((c) => cosmeticLocked(c) && onSale(c) && !topUpOf(c))
  const fittingTotal = fittingBill.reduce((sum, c) => sum + (wholePriceOf(c) ?? priceFor(c, tierPct(shopTier))), 0)

  /**
   * Купить весь сет разом — и сразу надеть. Покупаем по одной вещи: сервер
   * списывает и выдаёт право одной проводкой, и частичная неудача не должна
   * отменять уже купленное.
   *
   * Купленное считается своим сразу, не дожидаясь списка прав: раньше вещь
   * после покупки оставалась «закрытой» до ответа /cosmetics/owned, и «Надеть»
   * молча ничего не делало (владелец 24.09.2026).
   */
  const buyFitting = async (wanted: CosmeticItem[] = fittingBill) => {
    if (!wanted.length || cosmeticBusy) return
    // Цена каждой вещи — от службы (shop/quote): ровно её она примет в expect. Скидки PLUS,
    // фрагменты и уже купленную расцветку считает она; формула priceFor здесь разошлась бы.
    setCosmeticBusy('fitting')
    const quoted = await quoteFitting(wanted.map((c) => c.id)).catch(() => null)
    setCosmeticBusy('')
    if (!quoted) {
      showToast(t('Не удалось узнать цену, попробуй ещё раз'), 'error')
      return
    }
    const bill = wanted.filter((c) => quoted.get(c.id) != null)
    const priceOf = (c: CosmeticItem) => quoted.get(c.id)?.price ?? 0
    if (bill.length < wanted.length) {
      const gone = wanted.filter((c) => !bill.includes(c)).map((c) => '«' + c.name + '»').join(', ')
      showToast(t('Уже твои или сняты с продажи: {items}', { items: gone }), 'error')
      if (!bill.length) return
    }
    const total = bill.reduce((sum, c) => sum + priceOf(c), 0)
    // Воронка покупки сета в гардеробе: id — вещь или число вещей сета.
    const result = purchaseFlow('item', bill.length > 1 ? 'set:' + bill.length : bill[0].id, total, 'rubies')
    const ok = await uiConfirm(
      bill.length > 1
        ? t('{items} за {price}. Купить и надеть?', { items: bill.map((c) => '«' + c.name + '»').join(', '), price: rubyCount(total) })
        : t('«{name}» за {price}. Купить и надеть?', { name: bill[0].name, price: rubyCount(total) }),
      { title: t('Покупка'), confirmLabel: t('Купить'), cancelLabel: t('Не сейчас'), danger: false },
    )
    if (!ok) return result(false, 'cancel')
    setCosmeticBusy('fitting')
    const failed: string[] = []
    const bought: CosmeticItem[] = []
    for (const item of bill) {
      try {
        // Цена, что была в подтверждении: изменилась — служба откажет, а не спишет другую сумму.
        await buyCosmetic(item.id, priceOf(item), quoted.get(item.id)?.source)
        bought.push(item)
      } catch (e) {
        failed.push(item.name + (e ? ' (' + apiErrorText(e, t('отказ')) + ')' : ''))
      }
    }
    const got = bought.map((c) => c.id)
    setCosmeticOwned((now) => Array.from(new Set(now.concat(got))))
    const owned = await loadCosmeticOwned().catch(() => null)
    if (owned) setCosmeticOwned(Array.from(new Set(owned.items.concat(got))))
    await refreshRubies()
    result(bought.length > 0, bought.length ? undefined : 'error')
    if (failed.length) showToast(t('Не удалось купить: {items}', { items: failed.join(', ') }), 'error')
    if (!bought.length) {
      setCosmeticBusy('')
      return
    }
    // Купленное — сразу на игрока. Примерка этих вещей закончилась.
    const next = replaceWorn(worn, bought.map((c) => ({ id: c.id, slot: c.slot, variant: variantOf(c)?.name })))
    let wore = true
    try {
      await applyWorn(next)
      setWorn(next)
      setFitting((now) => now.filter((c) => !got.includes(c.id)))
    } catch (e) {
      wore = false
      showToast(apiErrorText(e, t('Куплено, но не наделось — нажми «Надеть»')), 'error')
    } finally {
      setCosmeticBusy('')
    }
    showReward({
      // Same rarity the wardrobe card shows: the price is discounted and cannot tell the rank.
      items: bought.map((c) => ({ name: c.name, preview: c.preview, rarity: normRarity(variantOf(c)?.rarity) ?? normRarity(c.rarity) })),
      kicker: bought.length > 1 ? (bought.length < 5 ? t('{n} вещи', { n: bought.length }) : t('{n} вещей', { n: bought.length })) : t('Твоя вещь'),
      title: bought.length > 1 ? t('Сет собран') : undefined,
      sub: wore ? t('Уже на тебе') : undefined,
      // Надеть заново — если сервер не принял набор с первого раза.
      onWear: wore ? undefined : () => wearFittingRef.current(),
    })
  }

  /**
   * Нажатие на вещь — сборка сета. Надетое снимается. Своё надевается сразу и
   * сохраняется на аккаунте. Чужое встаёт на фигуру примеркой и попадает в
   * панель «Сет»; повторный клик убирает его оттуда.
   */
  const cardAction = (item: CosmeticItem) => {
    if (worn.some((w) => w.id === item.id)) {
      void toggleCosmetic(item)
      return
    }
    if (fitting.some((c) => c.id === item.id) || cosmeticLocked(item)) {
      tryOn(item)
      return
    }
    void toggleCosmetic(item)
  }

  /** Надеть всё примеренное, что уже открыто (например, после оформления PLUS). */
  const wearFittingRef = useRef<() => void>(() => {})
  const wearFitting = async () => {
    const ready = fitting.filter((c) => !cosmeticLocked(c))
    if (!ready.length) return
    const next = replaceWorn(worn,
      ready.map((c) => ({
        id: c.id,
        slot: c.slot,
        variant: variantOf(c)?.name,
      })),
    )
    setCosmeticBusy('fitting')
    try {
      await applyWorn(next)
      setWorn(next)
      setFitting((now) => now.filter((c) => !ready.some((r) => r.id === c.id)))
      showToast(t('Надето — видят игроки с Millida'), 'ok')
    } catch (e) {
      showToast(apiErrorText(e, t('Не удалось надеть')), 'error')
    } finally {
      setCosmeticBusy('')
    }
  }
  wearFittingRef.current = () => void wearFitting()

  const toggleCosmetic = async (item: CosmeticItem) => {
    if (cosmeticBusy) return
    if (cosmeticLocked(item)) {
      showToast(t('Эта вещь ещё не открыта'))
      return
    }
    const already = worn.some((w) => w.id === item.id)
    const next = worn.filter((w) => (already || wearSlot(w.slot) !== wearSlot(item.slot)) && w.id !== item.id)
    if (!already) {
      next.push({ id: item.id, slot: item.slot, variant: variantOf(item)?.name })
    }
    setCosmeticBusy(item.id)
    try {
      await applyWorn(next)
      setWorn(next)
      // Своё надетое вытесняет примерку на том же месте.
      if (!already) setFitting((now) => now.filter((c) => wearSlot(c.slot) !== wearSlot(item.slot)))
      showToast(already ? t('Снято') : t(t('Надето — видят игроки с Millida')))
    } catch (e) {
      showToast(apiErrorText(e, t('Не удалось изменить косметику')), 'error')
    } finally {
      setCosmeticBusy('')
    }
  }

  /**
   * Плитка «Снять»: место на теле пустеет на аккаунте тем же запросом, каким
   * надевают, — набор целиком без вещей этого места. Примерка в том же месте
   * тоже уходит, иначе фигура продолжала бы показывать снятое.
   */

  // «Снять» и «Снять всё» (правка владельца 23.09.2026, 22:00: кнопок снять
  // нигде не было). Набор уходит на аккаунт тем же запросом, что и «надеть».
  const takeOffSlots = async (slots: string[]) => {
    if (cosmeticBusy) return
    setFitting((now) => now.filter((c) => !slots.includes(c.slot)))
    if (!worn.some((w) => slots.includes(w.slot))) return
    const next = worn.filter((w) => !slots.includes(w.slot))
    setCosmeticBusy('off')
    try {
      await applyWorn(next)
      setWorn(next)
      showToast(t('Снято'))
    } catch (e) {
      showToast(apiErrorText(e, t('Не удалось снять')), 'error')
    } finally {
      setCosmeticBusy('')
    }
  }

  const refreshRewards = async () => {
    if (!hasMillidaAccount()) return
    try {
      const r = await loadRewards()
      setRewards(r.items)
    } catch (e) {
      console.warn('[skins] rewards', e)
      showToast(t('Награды не загрузились'), 'error')
    }
  }

  // Каталог украшений нужен сразу: слева стоят слоты со счётчиками, и пустые
  // счётчики читались бы как «у нас ничего нет». Раньше он ехал по клику на
  // вкладку «Украшения», которой больше нет.
  useEffect(() => {
    void refreshWardrobe()
    void refreshRewards()
    void refreshCosmetics()
    void refreshPlus()
    void refreshRubies()
    noteCosmeticsSeen()
  }, [])

  // Первый кадр — в том, во что игрок одет, пока служба не ответила: только что надетое здесь же
  // (lib/lookHint) или образ, который запомнило лобби (lib/lookCache). Ответ службы потом сверяет.
  useEffect(() => {
    if (!hasMillidaAccount()) return
    let alive = true
    const hint = lookHint(lookOwner())
    void Promise.all([keptLookSkin(nick), keptLookOutfit<{ item: CosmeticItem }>(nick)]).then(([kept, outfit]) => {
      if (!alive) return
      if (!userPicked.current && !wardrobeIn.current) {
        const applied = hint?.texture
        const skin = applied?.skinUrl ? { url: applied.skinUrl, slim: applied.model === 'slim' } : kept ? { url: kept.skin, slim: kept.slim } : null
        if (skin) {
          setSkinSrc(skin.url)
          setVariant(skin.slim ? 'slim' : 'classic')
        }
      }
      if (wornKnown.current) return
      const fromOutfit = outfit.map(({ item }): WornCosmetic => {
        const { variant } = splitVariantCode(item.id)
        return variant ? { id: item.id, slot: item.slot, variant } : { id: item.id, slot: item.slot }
      })
      const seed = hint?.worn ?? (fromOutfit.length ? fromOutfit : null)
      if (!seed) return
      wornKnown.current = true
      setWorn(normalizeHeadwear(seed))
      if (!seed.length) setDressReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  // Сторож: служба и образ с прошлого раза молчат — через DRESS_WAIT_MS показываем фигуру как есть.
  useEffect(() => {
    if (!modelShown || dressReady) return
    const t = window.setTimeout(() => setDressReady(true), DRESS_WAIT_MS)
    return () => window.clearTimeout(t)
  }, [modelShown, dressReady])

  useEffect(
    () =>
      onRealtime('account', () => {
        if (!hasMillidaAccount()) return
        void refreshPlus()
        void refreshRubies()
        void loadCosmeticOwned()
          .then((owned) => setCosmeticOwned(owned.items || []))
          .catch(() => undefined)
        refreshGiftLabels()
      }),
    [],
  )

  // Каталог аккаунта запрашивается один раз при открытии экрана, а вход к тому
  // моменту мог ещё не подхватиться: запрос тогда не уходил вовсе, и каталог
  // показывался пустым, хотя на сервере он есть. Перезапрашиваем, как только
  // аккаунт Millida появился.
  const millidaSignedIn = accounts.some((a) => a.kind === 'millida')
  useEffect(() => {
    if (!millidaSignedIn) return
    void refreshWardrobe()
    void refreshRewards()
  }, [millidaSignedIn])

  /** Выдать плащ за задание прямо из окна условия. */
  const takeCape = async (c: CapeOption) => {
    const reward = rewards.find((r) => r.code === c.rewardCode)
    if (!reward) return
    setCapeInfo(null)
    await takeReward(reward)
  }

  const takeReward = async (r: RewardItem) => {
    setClaiming(r.code)
    try {
      await claimReward(r.code)
      await refreshRewards()
      await refreshWardrobe()
      setSection('cape')
      setChipBy((now) => ({ ...now, cape: 'all' }))
      showReward({
        items: [{ name: r.title, icon: 'cape', art: r.capeUrl ? <CapePreview url={r.capeUrl} h={180} /> : undefined }],
        tone: 'var(--m-rarity-legendary)',
        kicker: t('Новый плащ'),
        title: r.title,
        sub: t('Уже в гардеробе'),
      })
    } catch (e) {
      showToast(t('Не удалось забрать награду: {error}', { error: tx(e) }), 'error')
    } finally {
      setClaiming('')
    }
  }

  const locale = useLocale()
  // Каталог плащей: без аккаунта Millida его некому персонализировать
  // (прогресс и «открыт/закрыт» считает сервер по текущему пользователю).
  useEffect(() => {
    if (!hasMillidaAccount()) return
    let alive = true
    loadCapeCatalog()
      .then((list) => {
        if (alive && Array.isArray(list)) setCapeCatalog(list)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [locale])

  /// Плащи Mojang приходят с сервера, а не из кода лаунчера: новые плащи
  /// появляются без выпуска новой версии.
  useEffect(() => {
    let alive = true
    loadMojangCapes()
      .then((list) => {
        if (alive && Array.isArray(list.items)) setMojangCapes(list.items)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [locale])

  const gameNick = useGameNick()
  useEffect(() => {
    void refreshGameNick()
  }, [])

  // Разовый переезд локальной библиотеки в аккаунт: сервер сам схлопывает
  // повторы по содержимому PNG, поэтому дублей каталог не наберёт.
  // Только скины: плащи в каталог аккаунта больше не загружаются — они выдаются
  // каталогом Millida и лицензией Mojang.
  const syncedRef = useRef(false)
  useEffect(() => {
    if (syncedRef.current || !hasMillidaAccount()) return
    if (!mySkins.length) return
    syncedRef.current = true
    void (async () => {
      const KEY = 'm-wardrobe-synced'
      let done: string[] = []
      try {
        const raw = JSON.parse(localStorage.getItem(KEY) || '[]')
        done = Array.isArray(raw) ? raw : []
      } catch {}
      const pending = mySkins
        .map((s) => ({ kind: 'skin' as const, item: s, tag: 's:' + s.file }))
        .filter((p) => !done.includes(p.tag))
      if (!pending.length) return
      for (const p of pending) {
        try {
          await addToWardrobe({
            kind: p.kind,
            name: p.item.name,
            pngBase64: await toPngBase64(p.item.data),
            slim: p.item.slim,
          })
          done.push(p.tag)
        } catch {}
      }
      localStorage.setItem(KEY, JSON.stringify(done.slice(-200)))
      await refreshWardrobe()
    })()
  }, [mySkins])

  const autoVariant = (url: string, key: string) => {
    variantKeyRef.current = key
    const seq = ++autoSeq.current
    const saved = recallVariant(key)
    if (saved) {
      setVariant(saved)
      return
    }
    detectSlimFromUrl(url)
      .then((slim) => {
        if (seq === autoSeq.current) setVariant(slim ? 'slim' : 'classic')
      })
      .catch(() => {})
  }

  const chooseVariant = (key: string, next: string, manual: boolean) => {
    variantKeyRef.current = key
    autoSeq.current++
    setVariant(next)
    if (manual) rememberVariant(key, next)
  }

  const redetectedRef = useRef(false)
  useEffect(() => {
    if (redetectedRef.current || !mySkins.length) return
    redetectedRef.current = true
    const stored = mySkins
    void Promise.all(
      stored.map((s) =>
        s.slimManual
          ? Promise.resolve(s)
          : detectSlimFromUrl(s.data)
              .then((slim) => ({ ...s, slim }))
              .catch(() => s),
      ),
    ).then(async (next) => {
      if (next.every((s, i) => s.slim === stored[i].slim)) return
      setMySkins(next)
      for (const fresh of next) {
        const was = stored.find((x) => x.file === fresh.file)
        if (was && was.slim !== fresh.slim)
          await setTextureSlim('skins', fresh.file, fresh.slim, false).catch(() => [])
      }
      const active = next.find((s) => s.file === activeMyRef.current)
      if (active) setVariant(active.slim ? 'slim' : 'classic')
    })
  }, [mySkins])

  // Reset the preview only on account switch: reacting to `textures` reverted a just-applied skin.
  const lastAccRef = useRef<string | null>(null)
  useEffect(() => {
    const a = getAccount()
    if (!a || !a.nick) return
    if (lastAccRef.current === activeId) return
    lastAccRef.current = activeId
    capeTouched.current = false
    userPicked.current = false
    skinPick.current++
    setNick(a.nick)
    const t = textures[a.id]
    setSkinSrc(t ? t.skin : null)
    const hero = t ? null : guestLook(hasMillidaAccount())
    const saved = hero ? null : recallVariant('n:' + a.nick)
    if (hero) setVariant(hero.slim ? 'slim' : 'classic')
    else if (saved) setVariant(saved)
    else if (t) setVariant(t.slim ? 'slim' : 'classic')
    else autoVariant(skinUrl(a.nick), 'n:' + a.nick)
  }, [activeId, textures])

  /**
   * Каталог скинов - витрина millida.net, а не свой список внутри лаунчера.
   * Поиск по нику остаётся отдельным ходом: витрина показывает опубликованные
   * профили, а по нику берётся скин любого игрока Minecraft.
   */
  const loadCatalog = async (kind: ShowcaseKind) => {
    setCatFailed(false)
    try {
      setCatCards(await withRetry(() => loadShowcase(kind)))
    } catch {
      setCatCards([])
      setCatFailed(true)
    }
  }

  useEffect(() => {
    void loadCatalog(catKind)
  }, [catKind])

  const catFound = useMemo(() => {
    const needle = catQuery.trim().toLowerCase()
    if (!needle || (chipBy.skin ?? 'mine') !== 'search') return catCards
    return catCards.filter((c) => c.name.toLowerCase().includes(needle))
  }, [catCards, catQuery, chipBy.skin])

  const capeSources = useMemo<CapeOption[]>(
    () => {
      const mojangByHash = new Map(mojangCapes.map((c) => [textureHash(c.url), c]))
      const licensed: CapeOption[] = []
      const licensedHashes = new Set<string>()
      for (const a of accounts) {
        for (const c of msCapes[a.id] || []) {
          if (!c.url) continue
          licensedHashes.add(textureHash(c.url))
          licensed.push({
            id: 'ms:' + a.id + ':' + c.id,
            name: c.alias || mojangByHash.get(textureHash(c.url))?.name || t('Плащ'),
            url: c.url,
            sub: c.active ? t('Надет на {nick}', { nick: a.nick }) : t('На аккаунте {nick}', { nick: a.nick }),
            onAccount: true,
            active: c.active,
            msId: c.id,
            accId: a.id,
          })
        }
      }
      const accCapes = accounts
        .filter((a) => textures[a.id] && textures[a.id].cape && !msCapes[a.id])
        .map((a) => ({ nick: a.nick, kind: a.kind, id: a.id, url: textures[a.id].cape as string, hash: textureHash(textures[a.id].cape) }))
      const accHashes = new Set(accCapes.map((c) => c.hash).filter(Boolean))
      const stored: CapeOption[] = wardrobe
        .filter((i) => i.kind === 'cape')
        .map((i) => ({ id: 'w:' + i.id, name: i.name, url: i.url, sub: t('В каталоге Millida'), wardrobeId: i.id }))
      // Плащ на аккаунт Millida ставит сервер по идентификатору карточки
      // (catalogId), файл туда не уходит: список открытых плащей — серверный.
      const official: CapeOption[] = mojangCapes
        .filter((c) => !licensedHashes.has(textureHash(c.url)))
        .map((c) => ({
          id: c.id,
          catalogId: c.id,
          name: c.name,
          url: c.url,
          sub: t('Дизайн Mojang'),
          onAccount: accHashes.has(textureHash(c.url)),
        }))
      const acc: CapeOption[] = accCapes
        .filter((c) => !mojangByHash.has(c.hash))
        .map((c) => ({
          id: 'acc:' + c.id,
          name: c.nick,
          url: c.url,
          sub: t('На аккаунте {nick}', { nick: isMillidaKind(c.kind) ? t('Аккаунт Millida') : accKindLabel(c.kind) }),
          onAccount: true,
        }))
      const design: CapeOption[] = [
        { id: 'millida', catalogId: 'design:millida', name: 'Millida', url: MILLIDA_CAPE, sub: t('Плащ лаунчера') },
      ]
      // Повторы между каталогом Millida, гардеробом аккаунта и списком Mojang
      // схлопывает dedupeCapes: у него один набор правил на все источники.
      const catalog: CapeOption[] = capeCatalog
        .filter((c) => c.url)
        .map((c) => {
          const locked = c.unlocked === false
          const target = c.progressTarget || 0
          const cur = c.progressCurrent || 0
          return {
            id: 'cat:' + c.id,
            catalogId: c.id,
            name: c.name,
            url: c.url,
            sub: locked ? c.requirement || t('Пока закрыт') : c.rarity ? t('Каталог Millida · {rarity}', { rarity: c.rarity }) : t('Каталог Millida'),
            locked,
            requirement: c.requirement,
            rarity: c.rarity,
            progress: locked ? Math.max(0, Math.min(100, Math.round(c.progress || 0))) : undefined,
            progressLabel:
              locked && target ? cur + ' / ' + target + (c.progressUnit ? ' ' + c.progressUnit : '') : undefined,
            earned: true,
          }
        })
      // Ранее загруженные свои плащи. Новые загрузить нельзя, но старые надеть — да.
      const mine: CapeOption[] = myCapes.map((c, i) => ({
        id: 'my:' + i,
        name: c.name,
        url: c.data,
        sub: t('Загружено ранее'),
      }))
      // Плащи за задания - те же плащи: отдельным списком снизу они выглядели
      // повтором, и у них были свои кнопки вместо общего правила «нажал на
      // закрытый плащ - увидел условие».
      const earned: CapeOption[] = rewards
        .filter((r) => !r.claimed)
        .map((r) => ({
          id: 'reward:' + r.code,
          name: r.title,
          url: r.capeUrl || '',
          sub: r.task,
          locked: true,
          requirement: r.task,
          hint: r.hint,
          rewardCode: r.code,
          rewardReady: r.done,
          earned: true,
          progress: Math.max(0, Math.min(100, Math.round((r.progress / (r.goal || 1)) * 100))),
          progressLabel: rewardProgress(r),
        }))
      const open = catalog.filter((c) => !c.locked)
      const shut = catalog.filter((c) => c.locked)
      return licensed
        .concat(stored)
        .concat(open)
        .concat(acc)
        .concat(design)
        .concat(mine)
        .concat(official)
        .concat(earned)
        .concat(shut)
    },
    [accounts, textures, myCapes, msCapes, wardrobe, capeCatalog, rewards, mojangCapes, t],
  )

  // Отпечатки текстур: один и тот же плащ приезжает из каталога Millida и из
  // гардероба аккаунта по разным адресам без хеша Mojang в них, и опознать его
  // можно только по самим байтам. Картинки уже читаются для превью, так что
  // повторного скачивания здесь нет.
  const [capeContent, setCapeContent] = useState<Record<string, string>>({})
  useEffect(() => {
    const missing = Array.from(new Set(capeSources.map((c) => c.url))).filter((u) => u && !(u in capeContent))
    if (!missing.length) return
    let alive = true
    void Promise.all(
      missing.map((u) =>
        textureSource(u).then(
          (src) => [u, contentFingerprint(src)] as const,
          () => [u, ''] as const,
        ),
      ),
    ).then((pairs) => {
      if (alive) setCapeContent((prev) => ({ ...prev, ...Object.fromEntries(pairs) }))
    })
    return () => {
      alive = false
    }
  }, [capeSources, capeContent])

  const capes = useMemo<CapeOption[]>(
    () => dedupeCapes(capeSources, (u) => capeContent[u] || undefined),
    [capeSources, capeContent],
  )

  /**
   * Плащ за достижение живёт среди украшений: ради него играют, и стоять он
   * должен рядом с остальным, что надевают на себя. Плащ, просто лежащий на
   * аккаунте, - часть скина, и остаётся во вкладке скинов.
   */
  const earnedCapes = useMemo(() => capes.filter((c) => c.earned), [capes])
  const ownCapes = useMemo(() => capes.filter((c) => !c.earned), [capes])

  useEffect(() => {
    let alive = true
    Promise.all(accounts.map((a) => loadAccountTexture(a, millidaTex).then((t) => [a.id, t] as const))).then((pairs) => {
      if (alive) setTextures(Object.fromEntries(pairs))
    })
    return () => {
      alive = false
    }
  }, [accounts, millidaTex, texEpoch])

  useEffect(() => {
    if (!hasTauri()) return
    let alive = true
    void (async () => {
      const pairs: [string, MsCape[]][] = []
      for (const a of accounts) {
        if (a.kind !== 'microsoft') continue
        const ms = await ensureMsAuth(a)
        if (!ms) continue
        try {
          const p = await msProfile(a.id)
          pairs.push([a.id, p.capes || []])
        } catch {}
      }
      if (alive && pairs.length) setMsCapes(Object.fromEntries(pairs))
    })()
    return () => {
      alive = false
    }
  }, [accounts])

  useEffect(() => {
    if (capeTouched.current) return
    const a = getAccount()
    if (!a) return
    const worn = capes.find((c) => c.accId === a.id && c.active)
    if (worn) {
      setCape(worn.id)
      return
    }
    const t = textures[a.id]
    const url = t ? t.cape : null
    if (!url) return
    const h = textureHash(url)
    const print = capeContent[url]
    const same = capes.find((c) =>
      h ? textureHash(c.url) === h : c.url === url || (!!print && capeContent[c.url] === print),
    )
    if (same) setCape(same.id)
  }, [capes, textures, activeId, capeContent])

  useEffect(() => {
    const card = capeById(capes, cape)
    if (card && card.id !== cape) setCape(card.id)
  }, [capes, cape])

  const chooseCape = (id: string) => {
    capeTouched.current = true
    setCape(id)
  }

  // Capes are matched by texture hash, but Mojang only accepts the cape id from the profile.
  const capeTarget = (c: CapeOption): { accId: string; msId: string } | null => {
    if (c.accId && c.msId) return { accId: c.accId, msId: c.msId }
    const h = textureHash(c.url)
    if (!h) return null
    for (const a of accounts) {
      const hit = (msCapes[a.id] || []).find((x) => textureHash(x.url) === h)
      if (hit) return { accId: a.id, msId: hit.id }
    }
    return null
  }

  const switchLicensedCape = async (accId: string, msId: string): Promise<boolean> => {
    const acc = accounts.find((a) => a.id === accId)
    if (!acc || acc.kind !== 'microsoft' || !hasTauri()) return false
    const own = msCapes[accId] || []
    if ((own.find((c) => c.active)?.id || '') === msId) return false
    const ms = await ensureMsAuth(acc)
    if (!ms) throw new Error(t('вход в аккаунт {nick} устарел', { nick: acc.nick }))
    await msSetCape(ms.id, msId)
    setMsCapes({ ...msCapes, [accId]: own.map((c) => ({ ...c, active: c.id === msId })) })
    texCache.delete(acc.uuid || acc.nick)
    return true
  }

  const pickCapeOption = (c: CapeOption) => {
    // Закрытый плащ надеть нельзя, но по нему и нажимают за тем, чтобы узнать
    // условие: тост уносил ответ раньше, чем его успевали прочитать.
    if (c.locked) {
      setCapeInfo(c)
      return
    }
    chooseCape(c.id)
    const target = capeTarget(c)
    void Promise.allSettled([
      wearOnMillida(c),
      target ? switchLicensedCape(target.accId, target.msId) : Promise.resolve(false),
    ]).then(([millida, license]) => {
      if (millida.status === 'rejected')
        showToast(apiErrorText(millida.reason, t('Плащ не надет — попробуй ещё раз')), 'error')
      if (license.status === 'rejected') showToast(t('Плащ лицензии не переключился: {error}', { error: tx(license.reason) }), 'error')
      if (license.status === 'fulfilled' && license.value) showToast(t('Плащ «{name}» надет на лицензию', { name: c.name }))
      else if (millida.status === 'fulfilled' && millida.value) showToast(t('Плащ «{name}» надет', { name: c.name }))
      else if (millida.status === 'fulfilled' && license.status === 'fulfilled') showToast(t('Плащ: {name}', { name: c.name }))
    })
  }

  const wearOnMillida = async (c: CapeOption): Promise<boolean> => {
    if (!hasMillidaAccount()) return false
    if (c.wardrobeId) await applyWardrobeItem(c.wardrobeId)
    else if (c.catalogId) await applyCatalogCape(c.catalogId)
    else return false
    await refreshWardrobe()
    return true
  }

  /**
   * Снять плащ — везде, откуда игра его берёт. Раньше снимался только плащ Millida: у лицензии
   * активный плащ Mojang оставался на аккаунте, игра брала его из сессии, а этот экран при
   * следующем заходе надевал его обратно; копия плаща для сборок тоже оставалась (11.11.2026).
   */
  const takeOffCape = () => {
    chooseCape('none')
    const acc = getAccount()
    const license = acc && acc.kind === 'microsoft' ? switchLicensedCape(acc.id, '') : Promise.resolve(false)
    if (hasTauri()) void setLocalSkin(null, '', variant === 'slim').catch(() => {})
    const millida = hasMillidaAccount() ? uploadTexture('cape', null).then(() => refreshWardrobe()) : Promise.resolve()
    void Promise.allSettled([millida, license]).then(([m, l]) => {
      if (m.status === 'rejected') {
        trackFailure('skins', m.reason, { step: 'cape_remove' })
        showToast(apiErrorText(m.reason, t('Плащ не снялся — попробуй ещё раз')), 'error')
      } else if (l.status === 'rejected') {
        trackFailure('skins', l.reason, { step: 'cape_remove_license' })
        showToast(t('Плащ лицензии не переключился: {error}', { error: tx(l.reason) }), 'error')
      } else showToast(t('Плащ снят'))
    })
  }

  const fitViewer = () => {
    const engine = viewerRef.current
    const stage = stageRef.current
    if (!engine || !stage) return
    try {
      const w = stage.clientWidth || 300
      const h = stage.clientHeight || 430
      engine.setSize(w, h)
      // Фон-сцена за холстом повторяет его место и размер.
      const host = stage.parentElement
      host?.style.setProperty('--stage-top', stage.offsetTop + 'px')
      host?.style.setProperty('--stage-h', stage.offsetHeight + 'px')
      // Кадр — по одному телу, вещи его не двигают; ник — над самой высокой вещью.
      // Размер фигуры всегда один, при любых вещах (владелец 22:35).
      const r = engine.fitPlayerToFrame({ fillY: FULL_FILL_Y, offsetY: FULL_OFFSET_Y })
      if (r) setTagAt(nametagSpot(tagBox(r), w, h))
    } catch {}
  }

  useEffect(() => {
    if (!on || m3d) return
    let alive = true
    loadMine3d()
      .then((mod) => {
        if (!alive) return
        setM3d(mod)
        setSvReady(true)
      })
      .catch(() => {
        if (alive) setFallback(true)
      })
    return () => {
      alive = false
    }
  }, [on, m3d])

  // Номер холста: контекст WebGL отобрали — сцена собирается заново на новом
  // холсте, а не остаётся пустой или плоской 2D-заглушкой.
  const [glEpoch, setGlEpoch] = useState(0)
  const glTries = useRef(0)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!m3d || !canvas) return
    const onLost = (ev: Event) => {
      ev.preventDefault()
      // Второй потерянный контекст за сеанс — лёгкая графика в лобби и превью.
      noteContextLost()
      setModelShown(false)
      setGlEpoch((n) => n + 1)
    }
    canvas.addEventListener('webglcontextlost', onLost)
    let engine: SkinViewEngine
    try {
      // Камеру вокруг фигуры не возим: в гардеробе крутят самого персонажа, и
      // две системы вращения на один холст дают рывки друг об друга.
      noteContextCreated()
      engine = new m3d.SkinViewEngine(canvas, {
        autoResize: false,
        autoDetectModel: false,
        transparent: true,
        enableControls: false,
        premultipliedAlpha: true,
      })
    } catch {
      canvas.removeEventListener('webglcontextlost', onLost)
      // Контекст бывает занят соседней сценой: две попытки, потом заглушка.
      if (glTries.current < 2) {
        glTries.current++
        const retry = setTimeout(() => setGlEpoch((n) => n + 1), 1500)
        return () => clearTimeout(retry)
      }
      setFallback(true)
      return
    }
    glTries.current = 0
    engine.applyLightSettings(MILLIDA_LIGHT)
    engine.setContactShadowVisible(true)
    // Тот же живой герой, что в лобби и магазине: крутится за рукой, следит за курсором, отзывается на тычки (motion/pet).
    engine.setCursorFollow(false)
    const living = (pet.current = new Pet(engine, { perPixel: TURN_PER_PIXEL, home: () => stanceYaw('face', engine.viewYaw), lively: () => false }))
    engine.setPoseHook((ctx) => living.step(ctx))
    viewerRef.current = engine
    setEngineReady(glEpoch + 1)
    setFallback(false)
    fitViewer()
    engine.start()
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost)
      viewerRef.current = null
      pet.current = null
      setEngineReady(0)
      // Сцена пересоздаётся при каждом заходе: без явного отказа от контекста
      // WebGL они копятся, и WKWebView начинает терять скин на фигуре.
      releaseEngine(engine)
    }
  }, [m3d, glEpoch])

  useEffect(() => {
    const engine = viewerRef.current
    if (!engine) return
    let alive = true
    const masks = skinMasks ? skinMasks.split(' ') : []
    void textureSource((trySkin ? trySkin.url || skinUrl(trySkin.nick || 'MHF_Steve') : skinSrc) || bareSkin(nick))
      .then((src) =>
        maskedSkin(src, masks, variant === 'slim').catch((e: unknown) => {
          console.warn('[skins] skin under the outfit was not cut', e)
          return src
        }),
      )
      .then((src) => {
        if (!alive) return
        engine
          .setSkin(src)
          .then(() => {
            if (!alive) return
            fitViewer()
            requestAnimationFrame(() => requestAnimationFrame(() => setModelShown(true)))
          })
          .catch((e) => {
            // Текстура не прочиталась: фигура остаётся в прежнем скине, но не
            // пропадает, и человек видит, почему скин не сменился.
            console.warn('[skins] setSkin', e)
            if (!alive) return
            setModelShown(true)
            showToast(t('Скин не прочитался — проверь, что это PNG 64×64'), 'error')
          })
      })
    return () => {
      alive = false
    }
  }, [nick, skinSrc, trySkin, skinMasks, variant, engineReady])

  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !m3d) return
    engine.setModelType(variant === 'slim' ? m3d.SkinModelType.Slim : m3d.SkinModelType.Classic)
    fitViewer()
  }, [variant, m3d, engineReady])

  /**
   * Надетое видно прямо на фигуре. Геометрию просим только для надетого:
   * сервер отдаёт её под потолок на сутки, и тянуть весь каталог ради
   * витрины нельзя.
   */
  useEffect(() => {
    const engine = viewerRef.current
    // Движок мог остаться от прошлой версии кода при горячей перезагрузке: у
    // такого объекта новых методов нет, и вызов молча снёс бы весь экран.
    if (!engine || !engineReady || typeof engine.clearCosmetics !== 'function') return
    let alive = true
    let emoteDone: ReturnType<typeof setTimeout> | undefined
    const shows: ParticleShow[] = []
    engine.clearCosmetics()
    const partnerReady = typeof engine.setPartner === 'function'
    if (partnerReady) void engine.setPartner(null)
    const shown = dressed
      // Эмоции рисовать нечего: у них нет ни картинки, ни кубов - только клип,
      // который двигает самого игрока. Модель им всё равно нужна.
      .filter((c): c is CosmeticItem => Boolean(c && c.model && (textureOf(c) || c.slot === 'EMOTE')))
    const awaited = shown.some((item) => !modelHere(item))
    setFitLoading(shown.filter((item) => !MODEL_CACHE.has(item.model as string)).map((item) => item.id))
    void Promise.all(shown.map((item) => cosmeticModel(item.model as string).then((file) => ({ item, file })))).then(
      (loaded) => {
        if (!alive) return
        setFitLoading([])
        if (awaited) setLanded((n) => n + 1)
        // Соседей прячет только то, что пришло.
        const outfit = loaded.filter((got) => got.file || hasParticles(got.item.slot)).map((got) => got.item)
        // Примерка по наведению молчит: проходящая мышь не должна сыпать тостами.
        const lost = loaded.filter((got) => !got.file && (fitting.some((f) => f.id === got.item.id) || worn.some((w) => w.id === got.item.id))).map((got) => got.item.name)
        if (lost.length) {
          // Молчаливая пустота на фигуре читается как «примерка не работает».
          // Лучше честно сказать, что вещь не приехала, чем оставить гадать.
          showToast(t('Не удалось показать на фигуре: {items}', { items: lost.join(', ') }), 'error')
        }
        // Эмоция двигает самого игрока, а не вещь: её клип идёт вместо покоя.
        const emote = loaded.find((got) => got.item.slot === 'EMOTE' && got.file?.animations)
        const emoteClips = emote?.file ? readAnimations(emote.file.animations) : {}
        // Вступление, потом петля - как в игре и у Essential: один клип из
        // каталога обрывал эмоцию на вступлении.
        const chosen = emote?.file ? emoteClip(emoteClips, emote.item.animation) : null
        const pair = duoPair(emote?.item.id, emoteClips, chosen)
        const sequence = pair ? pair.sequence : emote?.file ? emoteSequence(emoteClips, chosen) : null
        const playing = pair ? pair.playing : sequence ? new CosmeticEmote(sequence, emote?.file?.geometry) : null
        if (playing && sequence) {
          // Эмоцию танцует лицом к игроку, даже если фигуру повернули посмотреть спину.
          pet.current?.turn()
          engine.setAnimation(playing as unknown as SkinAnimation)
          engine.setCursorFollow(false)
          setEmoting(true)
          // An endless loop reads as a stuck figure shaking its head: the tried-on emote plays
          // long enough to be seen, then the figure hands back to its rest and occasional shows.
          emoteDone = setTimeout(
            () => {
              if (!alive) return
              for (const piece of emoteProps) piece.object.parent?.remove(piece.object)
              if (partnerReady) void engine.setPartner(null)
              setEmoting(false)
            },
            emoteShowMs(sequence.intro?.length ?? 0, sequence.main.length),
          )
        } else {
          setEmoting(false)
        }
        if (pair)
          void showPartner(engine, pair, () => alive)
            .then(() => {
              if (alive) fitViewer()
            })
            .catch((e: unknown) => {
              console.warn('[skins] duo partner', e)
              if (alive) showToast(t('Второй участник эмоции не загрузился — видна только твоя половина'), 'error')
            })
        const emoteProps: { object: { parent: { remove(o: unknown): void } | null } }[] = []
        const still = fittingParticlesStill()
        for (const got of loaded) {
          if (!got.file) continue
          const skin = textureOf(got.item)
          if (!skin) continue
          const geometry = variant === 'slim' && got.file.geometrySlim ? got.file.geometrySlim : got.file.geometry
          try {
            for (const piece of buildCosmetic(
              geometry,
              skin,
              got.item.slot,
              got.file.animations,
              got.item.animation,
              got === emote && playing && sequence ? { sequence, clock: () => playing.progress } : undefined,
              pieceCover(outfit, got.item),
              glowOf(got.item),
            )) {
              engine.attachCosmetic(piece.anchor, piece.object)
              if (got === emote) emoteProps.push(piece as unknown as (typeof emoteProps)[number])
            }
          } catch {
            // Кривая модель не должна гасить весь экран: вещь просто не
            // покажется на фигуре, картинка в каталоге у неё остаётся.
          }
          if (!hasParticles(got.item.slot, got.file.animations)) continue
          const { item } = got
          void particlesOf(item.model, got.file.animations).then((raw) => {
            if (!alive) return
            const show = wearParticles(raw, geometry, skin, item.animation, { still }, (anchor, object) => engine.attachCosmetic(anchor, object))
            if (show) shows.push(show)
          })
        }
        // Кадр движок держит по телу — примерка персонажа не сдвигает; пересчёт
        // нужен только нику, чтобы встать над новой шляпой.
        fitViewer()
        // Надетое известно и уже на фигуре — её можно показать (гость вещей не носит).
        if ((wornKnown.current && catalogIn.current) || !hasMillidaAccount()) setDressReady(true)
      },
    )
    return () => {
      alive = false
      clearTimeout(emoteDone)
      setFitLoading([])
      engine.clearCosmetics()
      for (const show of shows) show.dispose()
      if (partnerReady) void engine.setPartner(null)
    }
  }, [dressed, variant, variantById, engineReady])

  useEffect(() => {
    const engine = viewerRef.current
    if (!engine) return
    const c = capeById(capes, cape)
    if (!c || capeCovered) {
      engine.clearCape()
      return
    }
    let alive = true
    void textureSource(c.url).then((src) => {
      if (alive)
        engine
          .setCape(src)
          .then(() => {
            if (alive) fitViewer()
          })
          .catch(() => {})
    })
    return () => {
      alive = false
    }
  }, [cape, capes, capeCovered, engineReady])

  /// Персонаж как питомец (владелец 17.12.2026, lib/figureMood.ts): в покое дышит,
  /// переминается и смотрит на курсор (headLook). Случайных клипов по таймеру больше нет —
  /// они уводили взгляд от игрока каждые 3–5 с. Движение — только ответ: надел вещь —
  /// показывает её (motion/pet/wear.ts), редкую — ещё и разглядывает, снял всё — мёрзнет; забыли про него на 12 с —
  /// оглядывается по сторонам, двинул мышь — снова смотрит на тебя.
  const freezeRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    const engine = viewerRef.current
    if (!engine || !m3d || emoting) return
    const rest = () => viewerRef.current?.setAnimation(m3d.createSkinAnimation('idle'))
    engine.setPresentationMode('full')
    rest()
    if (!viewerAwake) return
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastMove = performance.now()
    const onMove = () => {
      lastMove = performance.now()
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    const play = (anim: SkinAnimation, ms: number) => {
      clearTimeout(timer)
      const e = viewerRef.current
      if (!e) return
      e.setCursorFollow(false)
      e.setAnimation(anim)
      timer = setTimeout(() => {
        rest()
        watch()
      }, ms)
    }
    const watch = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (performance.now() - lastMove < BORED_MS || pet.current?.held) return watch()
        lastMove = performance.now()
        play(m3d.createSkinAnimation('look'), 7390)
      }, 3000)
    }
    freezeRef.current = () => {
      if (!pet.current?.held) play(new ColdShiver(), COLD_MS)
    }
    watch()
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', onMove)
      freezeRef.current = null
    }
  }, [m3d, engineReady, viewerAwake, emoting])

  /// Реакция на смену наряда — только после действия игрока (клик или клавиша в гардеробе
  /// за последние 4 с): загрузка надетого при входе и синхронизация с сервером молчат.
  const actedAt = useRef(0)
  const outfitIds = useMemo(
    () => [...new Set([...worn.map((w) => w.id), ...fitting.map((c) => c.id)])].filter((id) => cosmetics.find((c) => c.id === id)?.slot !== 'EMOTE'),
    [worn, fitting, cosmetics],
  )
  const outfitWas = useRef<string[]>(outfitIds)
  useEffect(() => {
    const was = outfitWas.current
    outfitWas.current = outfitIds
    const things = outfitIds.map((id) => cosmetics.find((c) => c.id === id))
    const bare = undressed(was, outfitIds)
    const fresh = things.find((c, i) => c && !was.includes(outfitIds[i]!))
    const rare = !!fresh && RARE.has(String(normRarity(variantOf(fresh)?.rarity) ?? normRarity(fresh.rarity) ?? '').toUpperCase())
    // Движения выключены или сцена стоит — freezeRef пуст, и герой только запоминает наряд.
    const quiet = !freezeRef.current || Date.now() - actedAt.current > 4000
    pet.current?.wear(outfitIds.map((id, i) => ({ id, slot: String(things[i]?.slot ?? '') })), quiet || bare, rare)
    if (bare && !quiet) freezeRef.current?.()
  }, [outfitIds, engineReady])

  useEffect(() => {
    if (!engineReady) return
    const stage = stageRef.current
    if (!stage) return
    fitViewer()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => fitViewer())
    ro.observe(stage)
    return () => ro.disconnect()
  }, [engineReady, on])

  useEffect(() => {
    if (!engineReady) return
    const setPaused = (v: boolean) => {
      const engine = viewerRef.current
      if (!engine) return
      if (v) engine.stop()
      else engine.start()
      setViewerAwake(!v)
    }
    // Игра поверх или окно в трее — 3D стоит (lib/renderGate). Окно без фокуса
    // — живёт: человек смотрит на гардероб, а курсор в другой программе
    // (владелец 06.10.2026: «персонажи должны двигаться сами»).
    const sync = () => setPaused(document.hidden || !on || !renderLive())
    document.addEventListener('visibilitychange', sync)
    const offGate = onRenderGate(sync)
    sync()
    return () => {
      document.removeEventListener('visibilitychange', sync)
      offGate()
    }
  }, [engineReady, on])

  /**
   * Фигуру крутят мышью: вещь со спины иначе не разглядеть, а половина
   * косметики именно там - крылья, ранцы, плащи. Пока тянут, взгляд за курсором
   * отключается, иначе голова дёргается вслед за движением, которым вращают.
   */
  const pet = useRef<Pet | null>(null)

  const startTurn = (e: { clientX: number; clientY: number; timeStamp: number; button?: number; currentTarget: Element; pointerId?: number }) => {
    if (!pet.current || (e.button ?? 0) !== 0) return
    pet.current.grab(e)
    if (e.pointerId !== undefined) {
      try {
        ;(e.currentTarget as Element & { setPointerCapture(id: number): void }).setPointerCapture(e.pointerId)
      } catch {}
    }
  }

  const endTurn = (e: { clientX: number; clientY: number; timeStamp: number }) => {
    if (pet.current?.held && pet.current.drop(e)) pet.current.poke()
  }

  const turnOrAim = (e: { clientX: number; clientY: number; timeStamp: number }) => void pet.current?.drag(e)

  /** Колесо приближает фигуру: мелкая вещь на поясе иначе не видна. */
  /**
   * Приближение колесом. Шаг считается от того, насколько крутнули, а не
   * фиксированные восемь процентов на любое движение: с фиксированным шагом
   * размашистый жест двигал фигуру ровно настолько же, насколько едва заметный,
   * и приближение выглядело сломанным.
   *
   * Колесо сообщает прокрутку в разных единицах: пиксели, строки, страницы.
   * Строку и страницу приводим к пикселям, иначе на трекпаде и в части браузеров
   * один и тот же жест даёт разный шаг.
   */
  // Upload, Import and Remove all live in the top bar of the screen.
  const pickSkinRef = useRef<() => void>(() => {})
  const takeOffAllRef = useRef<() => void>(() => {})
  const openImportRef = useRef<() => void>(() => {})
  useEffect(() => {
    const up = () => pickSkinRef.current()
    const off = () => takeOffAllRef.current()
    const imp = () => openImportRef.current()
    window.addEventListener(SKINS_UPLOAD_EVENT, up)
    window.addEventListener(SKINS_IMPORT_EVENT, imp)
    window.addEventListener(SKINS_TAKE_OFF_EVENT, off)
    return () => {
      window.removeEventListener(SKINS_UPLOAD_EVENT, up)
      window.removeEventListener(SKINS_IMPORT_EVENT, imp)
      window.removeEventListener(SKINS_TAKE_OFF_EVENT, off)
      useTopBar.getState().setSkinsWorn(false)
    }
  }, [])

  // Prepared skin awaiting confirmation (preview first). No arms preset: a pre-selected "classic" skipped the texture check and saved Alex skins with wide arms.
  const [staged, setStaged] = useState<StagedSkin | null>(null)
  const [stagedFrom, setStagedFrom] = useState<'mine' | 'search'>('mine')
  const skinPickerOpen = useRef(false)
  const [stagedArms, setStagedArms] = useState<SkinArms | null>(null)
  const stage = async (name: string, data: string, source: typeof stagedFrom) => {
    let slim = false
    try {
      slim = await detectSlimFromUrl(data)
    } catch {}
    setStagedFrom(source)
    setStaged({ name, data, slim })
    setStagedArms(null)
  }

  // Native dialog: HTML <input type=file> aborts WKWebView on macOS (runOpenPanel).
  const pickSkin = () => {
    if (!hasTauri()) {
      showToast(t('Загрузка скина доступна в приложении'), 'error')
      return
    }
    if (skinPickerOpen.current) return
    skinPickerOpen.current = true
    void pickTexture()
      .then(async (p) => {
        if (!p) return
        await stage(p.name, p.data, 'mine')
        pickSection('skin')
        pickSkinChip('mine')
      })
      .catch((e) => {
        trackFailure('skins', e, { step: 'skin_pick' })
        showToast(t('Не удалось загрузить: {error}', { error: tx(e) }), 'error')
      })
      .finally(() => { skinPickerOpen.current = false })
  }
  pickSkinRef.current = pickSkin

  // Загрузки своих плащей больше нет: плащ можно только получить — с лицензии
  // Mojang или в каталоге Millida. Ранее загруженные плащи остаются в списке
  // (группа «Загружено ранее»), но новых добавить нельзя.

  /// Общий приём импортированной текстуры: кладём в локальную библиотеку, в
  /// каталог аккаунта и сразу показываем в превью.
  const acceptSkin = async (name: string, data: string, model?: SkinArms) => {
    // Загрузка — тоже выбор: обновление каталога по ходу не должно вернуть на
    // фигуру прежний скин аккаунта.
    startSkinPick()
    if (hasMillidaAccount()) await warnHdSkinWithoutPlus(data)
    const first = !mySkins.length && firstSkinEver()
    let slim = model === 'slim'
    if (!model) {
      try {
        slim = await detectSlimFromUrl(data)
      } catch {}
    }
    let next = await saveTexture('skins', name.replace(/\.png$/i, ''), data, slim)
    if (model && next[0]) next = await setTextureSlim('skins', next[0].file, slim, true)
    setMySkins(next)
    setSkinSrc(data)
    setActiveMy(next[0]?.file ?? null)
    setActiveWardrobe(null)
    chooseVariant(next[0] ? 'm:' + next[0].file : 'n:' + nick, slim ? 'slim' : 'classic', !!model)
    if (hasMillidaAccount()) {
      try {
        await addToWardrobe({ kind: 'skin', name: name.replace(/\.png$/i, ''), pngBase64: await toPngBase64(data), slim })
        await refreshWardrobe()
        // Обновление каталога подсвечивает скин, надетый на аккаунте, а надет
        // там пока прежний: без этого «Применить» уходило под его именем.
        setActiveWardrobe(null)
        setActiveMy(next[0]?.file ?? null)
      } catch (e) {
        showToast(t('В каталог аккаунта не сохранилось: {error}', { error: tx(e) }), 'error')
      }
    }
    const title = name.replace(/\.png$/i, '')
    const arms = slim ? t('Тонкие руки') : t('Классические руки')
    if (first)
      showReward({
        items: [{ name: title, art: <SkinBody url={data} model={slim ? 'slim' : 'default'} height={200} fallback={<SkinThumb url={data} slim={slim} />} /> }],
        tone: 'var(--m-accent)',
        kicker: t('Первый свой скин'),
        title,
        sub: arms,
      })
    else showReward({ level: 'small', items: [{ name: title, icon: 'ws-skin' }], title: t('Скин «{name}» загружен', { name: title }), sub: arms })
  }

  const [importUrl, setImportUrl] = useState('')
  const [importing, setImporting] = useState(false)

  const importByUrl = async () => {
    const url = importUrl.trim()
    if (!url) return
    if (!hasTauri()) {
      showToast(t('Импорт по ссылке доступен в приложении'), 'error')
      return
    }
    setImporting(true)
    try {
      const data = await fetchTexture(url)
      const name = decodeURIComponent(url.split('/').pop() || t('Скин по ссылке')).slice(0, 40)
      await stage(name, data, 'search')
      setImportUrl('')
    } catch (e) {
      showToast(t('Не удалось забрать скин: {error}', { error: tx(e) }), 'error')
    } finally {
      setImporting(false)
    }
  }

  const importByNick = async () => {
    const player = importUrl.trim()
    if (!NICK_RE.test(player)) {
      showToast(t('Ник — 3–16 символов: буквы, цифры и подчёркивание'), 'error')
      return
    }
    if (!hasTauri()) {
      showToast(t('Импорт игрока доступен в приложении'), 'error')
      return
    }
    setImporting(true)
    try {
      const tex = await mcTextures(player)
      if (!tex.skin) throw new Error(t('у игрока стандартный скин'))
      const data = await fetchTexture(tex.skin)
      await stage(player, data, 'search')
      setImportUrl('')
    } catch (e) {
      showToast(t('Не удалось забрать скин игрока: {error}', { error: tx(e) }), 'error')
    } finally {
      setImporting(false)
    }
  }

  // Стояла рядом с «Применить» и срабатывала с первого промаха: сброс уносит и
  // скин на лицензии Microsoft, вернуть его лаунчер уже не может.
  const useWardrobeSkin = (item: WardrobeItem): Promise<void> => {
    setSkinSrc(item.url)
    setActiveWardrobe(item.id)
    setActiveMy(null)
    chooseVariant('w:' + item.id, recallVariant('w:' + item.id) || (item.model === 'slim' ? 'slim' : 'classic'), false)
    const token = startSkinPick()
    const stale = () => token !== skinPick.current
    return queueSkin(token, async () => {
      try {
        await applyWardrobeItem(item.id)
        appliedRef.current = item.url
        if (!stale()) showToast(t('Скин «{name}» надет', { name: item.name }))
      } catch (e) {
        if (!stale()) showToast(t('Не удалось надеть скин: {error}', { error: tx(e) }), 'error')
        return
      }
      if (stale()) return
      try {
        await syncLocalSkin(item.url, item.model === 'slim')
      } catch (e) {
        showToast(t('На этом компьютере скин не обновился — в сборках останется прежний: {error}', { error: tx(e) }), 'error')
      }
    })
  }

  /**
   * Удаление скина — один клик и «Отменить» в тосте. Карточка пропадает
   * сразу, а сам файл или запись на сервере стираются, только когда тост
   * ушёл: окно подтверждения на каждую карточку раздражало (владелец 23.09.2026).
   */
  /**
   * Удалённое не должно вернуться (обращения 13.11.2026). Удаление ждёт «Отменить» SKIN_UNDO_MS, но
   * таймер умирал вместе со страницей, когда лаунчер прятался под игру: запись на сервере оставалась
   * и снова появлялась. Отложенные удаления выполняются сразу только при выгрузке окна (window.ts, UNLOAD_EVENT);
   * уход с экрана скинов их не торопит, иначе «Отменить» в тосте молча не срабатывал (laterSkinDelete).
   * Надетый скин, который удаляют, снимается и с аккаунта: иначе он оставался в игре и в лобби.
   */
  const later = laterSkinDelete
  /** Снять с аккаунта скин, которого больше нет у игрока: на аккаунте и в копии для игры — стандартный. */
  const takeOffAccountSkin = () =>
    uploadTexture('skin', null)
      .then(() => dropLocalSkin())
      .then(() => refreshWardrobe())
      .catch((e) => showToast(apiErrorText(e, t('Скин удалён, но на аккаунте остался — надень другой')), 'error'))

  const removeWardrobeSkin = (item: WardrobeItem) => {
    const at = wardrobe.findIndex((i) => i.id === item.id)
    const worn = !!millidaTex?.skin && millidaTex.skin === item.url
    setWardrobe((cur) => cur.filter((i) => i.id !== item.id))
    if (activeWardrobe === item.id) setActiveWardrobe(null)
    const undo = later('w:' + item.id, () => {
      void removeWardrobeItem(item.id)
        .then(() => (worn ? takeOffAccountSkin() : undefined))
        .catch((e) => {
          showToast(apiErrorText(e, t('Скин не удалился')), 'error')
          void refreshWardrobe()
        })
    })
    showToast(t('Скин «{name}» удалён', { name: item.name }), undefined, undefined, {
      label: t('Отменить'),
      run: () => {
        undo()
        setWardrobe((cur) => (cur.some((i) => i.id === item.id) ? cur : [...cur.slice(0, at), item, ...cur.slice(at)]))
      },
    })
  }

  const removeMySkin = (i: number) => {
    const target = mySkins[i]
    if (!target) return
    // «Применить» заливает свой скин и на аккаунт: там он живёт отдельной карточкой и надетым скином.
    // Отметка activeMy на странице не хранится, поэтому надетый узнаётся и по хешу текстуры.
    const hash = localSkinHash(target.file)
    const onAccount = hash ? wardrobe.filter((w) => w.kind === 'skin' && wardrobeSkinHash(w.url) === hash) : []
    const worn = activeMy === target.file || (!!hash && !!millidaTex?.skin && wardrobeSkinHash(millidaTex.skin) === hash)
    setMySkins((cur) => cur.filter((s) => s.file !== target.file))
    if (worn) {
      setActiveMy(null)
      setSkinSrc('')
    }
    const undo = later('m:' + target.file, () => {
      void Promise.allSettled(onAccount.map((w) => removeWardrobeItem(w.id))).then(() => (worn ? (hasMillidaAccount() ? takeOffAccountSkin() : dropLocalSkin()) : undefined))
      void deleteTexture('skins', target.file)
        .then(setMySkins)
        .catch((e) => showToast(t('Не удалось удалить: {error}', { error: tx(e) }), 'error'))
    })
    showToast(t('Скин «{name}» удалён', { name: target.name }), undefined, undefined, {
      label: t('Отменить'),
      run: () => {
        undo()
        setMySkins((cur) => (cur.some((s) => s.file === target.file) ? cur : [...cur.slice(0, i), target, ...cur.slice(i)]))
      },
    })
  }

  const removeMyCape = (i: number) => {
    const target = myCapes[i]
    if (!target) return
    setMyCapes(myCapes.filter((_, x) => x !== i))
    if (cape === 'my:' + i) chooseCape('none')
    void deleteTexture('capes', target.file)
      .then(setMyCapes)
      .catch((e) => showToast(t('Не удалось удалить: {error}', { error: tx(e) }), 'error'))
  }

  const selectCatalog = (it: CatalogSkin) => {
    setTrySkin(null)
    const texture = it.url || skinUrl(it.nick || 'MHF_Steve')
    if (it.nick) setNick(it.nick)
    // Текстура запоминается целиком: «применить» обязано отправить именно тот
    // скин, который человек видит в превью, а не подставлять его по нику.
    setSkinSrc(texture)
    setActiveMy(null)
    setActiveWardrobe(null)
    autoVariant(texture, it.url ? 's:' + it.url : 'n:' + (it.nick || 'MHF_Steve'))
    void applyToMillida(texture)
  }

  const readyRewards = rewards.filter((r) => r.done && !r.claimed).length


  // Каталог из семисот вещей одним списком не читается: режем по разделу и
  // чипу. Поиск — по всему каталогу сразу, как в Roblox: ищут вещь, а не место.
  const cosmeticQueryNorm = cosmeticQuery.trim().toLowerCase()

  const sections = useMemo(() => cosmeticSections(cosmetics), [cosmetics, t])

  const skinChip = chipBy['skin'] ?? 'mine'

  /**
   * Лента каталога: плащи и все разделы вещей — одна прокручиваемая лента,
   * вкладки сверху — якоря (клик прокручивает, активная светится при прокрутке).
   * Образы, магазин и скины — свои экраны.
   */
  const feedKeys = useMemo(() => [...(hasMillidaAccount() ? ['cases'] : []), 'looks', 'skin', 'cape', ...sections.map((x) => x.key)], [sections])
  const inFeed = feedKeys.includes(section)
  const feedBlocks = useMemo(() => {
    const keep = (c: CosmeticItem) =>
      (own === 'all' || !(c.access !== 'FREE' && !cosmeticOwned.includes(c.id))) &&
      (!cosmeticQueryNorm || c.name.toLowerCase().includes(cosmeticQueryNorm))
    // Отмеченное звёздочкой идёт первым в любой сортировке.
    const order = (list: CosmeticItem[]) => starredFirst(sortFeed(list.filter(keep), feedSort), (item) => item.id, stars)
    const capes = { key: 'cape', name: t('Плащи'), chips: [] as { key: string; name: string }[], chip: '*', slots: ['CAPE'], list: order(cosmetics.filter((c) => c.slot === 'CAPE')) }
    const rest = sections.map((sec) => {
      const picked = chipBy['feed:' + sec.key] ?? '*'
      const filled = sec.chips.filter((ch) => cosmetics.some((c) => chipHas(ch, c) && keep(c)))
      const def = filled.find((c) => c.key === picked)
      return {
        key: sec.key,
        name: sec.name,
        chips: [{ key: '*', name: t('Все') }, ...filled.map((c) => ({ key: c.key, name: c.name }))],
        chip: def ? picked : '*',
        slots: sec.chips.flatMap((c) => c.slots),
        list: order(cosmetics.filter((c) => (def ? chipHas(def, c) : sec.chips.some((ch) => chipHas(ch, c))))),
      }
    })
    return [capes, ...rest]
  }, [cosmetics, sections, chipBy, own, cosmeticOwned, cosmeticQueryNorm, feedSort, stars, t])

  const panelRef = useRef<HTMLDivElement>(null)
  // Прокрутка к разделу по клику на вкладку; пока она едет, наблюдатель молчит.
  const feedJump = useRef('')
  const spyQuiet = useRef(0)
  const feedAlign = useRef<number | null>(null)
  const scrollFeed = (key: string) => {
    if (feedAlign.current !== null) window.clearInterval(feedAlign.current)
    spyQuiet.current = Date.now() + 2200
    // Разделы выше собирают плитки по пути и меняют высоту: прыгаем сразу и держим вкладку у верха,
    // пока высоты не устоялись, или пока человек сам не потянул ленту.
    const go = (behavior: ScrollBehavior) => document.getElementById('ch-feed-' + key)?.scrollIntoView({ behavior, block: 'start' })
    go('smooth')
    const stop = () => {
      if (feedAlign.current !== null) window.clearInterval(feedAlign.current)
      feedAlign.current = null
      spyQuiet.current = 0
      window.removeEventListener('wheel', stop)
      window.removeEventListener('pointerdown', stop)
      window.removeEventListener('keydown', stop)
    }
    window.addEventListener('wheel', stop, { passive: true })
    window.addEventListener('pointerdown', stop)
    window.addEventListener('keydown', stop)
    const from = Date.now() + 700
    const until = Date.now() + 1800
    feedAlign.current = window.setInterval(() => {
      if (Date.now() < from) return
      go('auto')
      if (Date.now() > until) {
        stop()
        spyQuiet.current = Date.now() + 200
      }
    }, 100)
  }
  useEffect(() => () => {
    if (feedAlign.current !== null) window.clearInterval(feedAlign.current)
  }, [])
  useEffect(() => {
    if (!inFeed || feedJump.current !== section) return
    feedJump.current = ''
    const raf = requestAnimationFrame(() => scrollFeed(section))
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, inFeed])
  // Активная вкладка следует за прокруткой: самый верхний из разделов под полосой вкладок.
  useEffect(() => {
    if (!inFeed || !on || typeof IntersectionObserver === 'undefined') return
    const box = panelRef.current
    const root = box && /(auto|scroll)/.test(getComputedStyle(box).overflowY) ? box : null
    const seen = new Map<string, boolean>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set((e.target as HTMLElement).dataset.key || '', e.isIntersecting)
        if (Date.now() < spyQuiet.current) return
        const top = feedKeys.find((k) => seen.get(k))
        if (top) setSection((now) => (now === top ? now : top))
      },
      { root, rootMargin: '-170px 0px -60% 0px', threshold: 0 },
    )
    const blocks = Array.from(document.querySelectorAll<HTMLElement>('#s-skins .ch-feed-sec'))
    for (const el of blocks) {
      el.dataset.key = el.id.replace('ch-feed-', '')
      io.observe(el)
    }
    return () => io.disconnect()
  }, [inFeed, on, feedBlocks, feedKeys])

  // Условие задания живёт в окне, а не на карточке: на карточке оно
  // занимало три строки и повторялось в подсказке кнопки.
  const [capeInfo, setCapeInfo] = useState<CapeOption | null>(null)

  const use3d = svReady && !fallback
  const currentCape = capeById(capes, cape)

  // Remove all: the cape and every worn or tried-on item, the same way a section's Remove does.
  takeOffAllRef.current = () => {
    if (cosmeticBusy) return
    if (currentCape) takeOffCape()
    void takeOffSlots([...new Set([...worn, ...fitting].map((c) => c.slot))])
  }
  const canTakeOff = !cosmeticBusy && (worn.length > 0 || fitting.length > 0 || !!currentCape)
  useEffect(() => {
    useTopBar.getState().setSkinsWorn(canTakeOff)
  }, [canTakeOff])

  const skinTitle = (): string => {
    const stored = activeWardrobe ? wardrobe.find((i) => i.id === activeWardrobe) : null
    if (stored) return stored.name
    const my = mySkinOf(activeMy)
    if (my) return my.name
    return t('Скин {nick}', { nick })
  }

  const refreshHead = async (texture: string) => {
    const cur = getAccount()
    if (!cur) return
    try {
      const head = await headDataUrl(texture)
      const st = useAccounts.getState()
      st.save(st.list.map((x) => (x.id === cur.id ? { ...x, avatar: head, avatarFrom: HEAD_FROM_CPU + texture } : x)))
    } catch {}
  }

  /**
   * Лицо в углу берётся из сохранённой картинки, а её рисовали один раз - при
   * «Применить скин». Скин же меняется и мимо этой кнопки: на сайте, на другой
   * машине, при сбросе. Тогда в углу оставалось прежнее лицо, а иногда и вовсе
   * чужое, и человек решал, что скин у него сбросили (жалоба 16.09.2026).
   *
   * Поэтому лицо перерисовывается всякий раз, когда скин аккаунта оказался не
   * тем, из которого оно нарисовано, - и только тогда: рисование стоит дорого.
   */
  const syncHead = (skinUrl: string | null) => {
    const cur = getAccount()
    if (!cur || !skinUrl) return
    if (cur.avatar && cur.avatarFrom === HEAD_FROM_CPU + skinUrl) return
    void refreshHead(skinUrl)
  }

  /// Cape must be switched on Mojang itself, otherwise online sessions keep the old one.
  const applyLicensedCape = async (): Promise<boolean> => {
    if (!hasTauri()) return false
    const target = currentCape ? capeTarget(currentCape) : null
    if (target) return switchLicensedCape(target.accId, target.msId)
    if (currentCape) return false
    const acc = getAccount()
    if (!acc || acc.kind !== 'microsoft') return false
    const own = msCapes[acc.id] || []
    if (!own.some((c) => c.active)) return false
    const ms = await ensureMsAuth(acc)
    if (!ms) return false
    await msSetCape(ms.id, '')
    setMsCapes({ ...msCapes, [acc.id]: own.map((c) => ({ ...c, active: false })) })
    texCache.delete(acc.uuid || acc.nick)
    return true
  }

  /**
   * Выбор скина и есть применение. Кнопки «Применить» больше нет: она стояла
   * между «я выбрал» и «готово» и ничего к выбору не добавляла - человек и так
   * нажал на тот скин, который хочет.
   */
  const pickAndApply = (texture: string, after?: () => void) => {
    setSkinSrc(texture)
    after?.()
    void applyToMillida(texture)
  }

  /**
   * Применение скина идёт очередью, и побеждает последний клик. Раньше два
   * быстрых выбора отправлялись параллельно: первый доезжал до сервера позже
   * второго, и на аккаунте оставался не тот скин, что на фигуре.
   */
  const applyToMillida = (picked?: string, arms?: string): Promise<void> => {
    const texture = picked ?? skinSrc
    if (!texture) {
      showToast(t('Сначала выбери скин — свой, из каталога или из аккаунта'), 'error')
      return Promise.resolve()
    }
    const token = startSkinPick()
    return queueSkin(token, () => applyToMillidaNow(token, texture, arms))
  }

  const applyToMillidaNow = async (token: number, texture: string, arms?: string) => {
    const stale = () => token !== skinPick.current
    // Руки — по самой текстуре (переключателя больше нет): состояние variant
    // могло ещё не догнать только что выбранный скин.
    const slimArms = arms ? arms === 'slim' : await detectSlimFromUrl(texture).catch(() => variant === 'slim')
    if (stale()) return
    const prev = appliedRef.current
    const undo =
      prev && prev !== texture
        ? {
            label: t('Вернуть'),
            run: () => {
              setSkinSrc(prev)
              setActiveMy(null)
              setActiveWardrobe(null)
              void applyToMillida(prev)
            },
          }
        : undefined
    try {
      const skin = await toPngBase64(texture).catch(() => {
        throw new Error(t('картинка скина не читается — выбери его заново'))
      })
      const capePng = currentCape
        ? await toPngBase64(currentCape.url).catch(() => {
            throw new Error(t('плащ «{name}» не скачался — выбери другой', { name: currentCape.name }))
          })
        : null
      if (stale()) return
      if (hasTauri())
        await setLocalSkin(skin, capePng ?? '', slimArms).catch((e) => {
          throw new Error(t('скин не сохранился на этом компьютере: {error}', { error: tx(e) }))
        })
      const acc = getAccount()
      const licenseAccount = !!acc && acc.kind === 'microsoft' && hasTauri()
      const goesTo = licenseAccount && hasMillidaAccount() ? skinTarget() : 'both'
      let licensed = false
      let capeLocalOnly = ''
      if (goesTo !== 'millida')
        try {
          licensed = await applyLicensedCape()
        } catch (e) {
          trackFailure('skins', e, { step: 'license_cape' })
          showToast(t('Плащ лицензии не переключился: {error}', { error: tx(e) }), 'error')
        }
      // Скин на лицензию уходит независимо от аккаунта Millida: раньше он был
      // привязан к загрузке в каталог, и без входа в Millida на аккаунте
      // менялся только плащ — скин оставался прежним.
      if (acc && licenseAccount && goesTo !== 'millida') {
        const ms = await ensureMsAuth(acc)
        if (ms) {
          try {
            await msUploadSkin(ms.id, skin, slimArms)
            texCache.delete(acc.uuid || acc.nick)
            licensed = true
          } catch (e) {
            trackFailure('skins', e, { step: 'license_skin' })
            showToast(t('На лицензию скин не уехал: {error}', { error: tx(e) }), 'error')
          }
        } else {
          const expired = t('вход по лицензии Microsoft устарел')
          trackFailure('skins', new Error(expired), { step: 'license_session' })
          showToast(t('На лицензию скин не уехал: {error}', { error: expired }), 'error')
        }
      }
      if (hasMillidaAccount() && goesTo !== 'license') {
        if (skinSource() !== 'millida') setSkinSource('millida')
        if (stale()) return
        const applied = await uploadTexture('skin', skin, slimArms, skinTitle()).catch((e) => {
          throw new Error(
            licensed
              ? t('скин не сохранился в аккаунте Millida ({error}) — на лицензии он уже применён', { error: apiErrorText(e, t('Millida не приняла скин')) })
              : t('скин не сохранился в аккаунте Millida ({error})', { error: apiErrorText(e, t('Millida не приняла скин')) }),
          )
        })
        if (!applied || !applied.skinUrl) throw new Error(t('сервер не сохранил скин'))
        // Пока ехали, выбрали другой скин: он уже стоит в очереди следом и
        // перезапишет этот. Карточки и тосты — его забота.
        if (stale()) return
        // Локальная копия только что записана этими же байтами: помечаем её,
        // чтобы обновление каталога не качало тот же скин ещё раз.
        if (hasTauri()) markLocalLook(applied.skinUrl, currentCape?.url ?? null, slimArms)
        // Плащ из каталога аккаунта надевается по id: повторная заливка того же
        // PNG заводит в каталоге вторую карточку той же текстуры.
        // Плащ на аккаунт ставится только по идентификатору: из каталога
        // аккаунта или из каталога Millida. Заливка PNG плащом больше не
        // считается — иначе плащ выдавал себе кто угодно запросом мимо лаунчера.
        if (!currentCape) {
          if (capeTouched.current) await uploadTexture('cape', null)
        } else if (currentCape.wardrobeId) await applyWardrobeItem(currentCape.wardrobeId)
        else if (currentCape.catalogId) await applyCatalogCape(currentCape.catalogId)
        else capeLocalOnly = currentCape.name
        await loadMillidaProfile().catch(() => {})
        await refreshHead(texture)
        await refreshWardrobe()
        await refreshRewards()
        if (capeLocalOnly)
          showToast(
            t('Плащ «{name}» виден только на этом компьютере: на аккаунт ставятся плащи из каталога', { name: capeLocalOnly }),
          )
        appliedRef.current = texture
        showToast(
          licensed
            ? t('Скин применён — сохранён в каталоге Millida и на лицензии')
            : t('Скин применён и сохранён в каталоге Millida'),
          undefined,
          undefined,
          undo,
        )
      } else {
        await refreshHead(texture)
        appliedRef.current = texture
        showToast(
          licensed
            ? t('Скин применён на лицензии Microsoft')
            : t('Скин применён — увидишь его в игре на модовых сборках после запуска'),
          undefined,
          undefined,
          undo,
        )
      }
      track('skin_apply', {
        cape: currentCape ? currentCape.name : 'нет',
        variant,
        account: hasMillidaAccount() ? 'millida' : 'local',
        licensed,
      })
    } catch (e) {
      if (!stale()) trackFailure('skins', e, { step: 'apply' })
      if (!stale()) showToast(apiErrorText(e, t('Не удалось применить скин')), 'error')
    }
  }

  // ---- образы ----
  // Образ — весь набор разом: скин с руками, плащ и косметика. Хранится в
  // памяти лаунчера за аккаунтом (src/state/outfits.ts), надевается теми же
  // функциями, что и отдельные вещи на этом экране.
  const [outfits, setOutfits] = useState<Outfit[]>(() => loadOutfits(activeId || ''))
  const [outfitBusy, setOutfitBusy] = useState<string | null>(null)
  useEffect(() => setOutfits(loadOutfits(activeId || '')), [activeId])
  const keepOutfits = (next: Outfit[]) => {
    setOutfits(next)
    saveOutfits(activeId || '', next)
  }

  // Скин образа — тот, что на фигуре. Карточка гардероба запоминается, только
  // если это она и есть: до первого выбора фигура показывает скин по нику, а
  // карточка аккаунта уже отмечена активной.
  const currentLook = (): Look => ({
    skin: {
      url: skinSrc || skinUrl(nick),
      slim: variant === 'slim',
      wardrobeId:
        activeWardrobe && wardrobe.some((i) => i.id === activeWardrobe && i.url === (skinSrc || skinUrl(nick)))
          ? activeWardrobe
          : undefined,
      myFile: mySkinOf(activeMy)?.file,
    },
    cape,
    cosmetics: worn.map((w) => ({ id: w.id, slot: w.slot, variant: w.variant })),
  })
  const activeOutfit = outfits.find((o) => sameLook(o, currentLook()))?.id ?? null

  const saveOutfit = () => {
    const same = outfits.find((o) => o.id === activeOutfit)
    if (same) {
      // Тот же набор — ведём переодеться: новый образ из тех же вещей не нужен.
      showToast(t('Это «{name}». Надень другое — и сохрани', { name: same.name }))
      pickSection('skin')
      return
    }
    if (outfits.length >= OUTFITS_LIMIT) {
      showToast(t('Больше {n} образов не сохранить', { n: OUTFITS_LIMIT }), 'error')
      return
    }
    const next = addOutfit(outfits, currentLook())
    keepOutfits(next)
    showReward({
      level: 'mid',
      items: [{ name: t('Образ'), art: figureArt(64) }],
      title: t('Образ сохранён'),
      sub: '«' + next[next.length - 1].name + '»',
    })
  }

  const dropOutfit = (o: Outfit) => {
    const before = outfits
    keepOutfits(removeOutfit(outfits, o.id))
    // Удаление без окна подтверждения, но с откатом: образ собирали руками.
    showToast(t('Образ «{name}» удалён', { name: o.name }), undefined, undefined, {
      label: t('Вернуть'),
      run: () => keepOutfits(before),
    })
  }

  const reloadSets = () => loadSets().then((r) => setSetList(r.sets)).catch(() => setSetList([]))
  useEffect(() => {
    if (inFeed && hasMillidaAccount()) void reloadSets()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, cosReady])
  // Примерка кончилась — «Докупить набор» тоже.
  useEffect(() => {
    if (!fitting.length) setSetOffer(null)
  }, [fitting.length])

  /**
   * Набор из ленты магазина на фигуру рядом с лентой: вещи расцветки встают на неё
   * вместо надетого в тех же местах, ничего не покупается и не надевается по-настоящему.
   * Недостающее докупается из примерки.
   */
  // Сезонный набор («Вся зима», 49 вещей) — по одной вещи на место, свои первыми; костюм закрывает верх и штаны.
  const setFigure = (set: SetView | undefined, way: SetColorwayView) =>
    wornOf(set, way, { ownedFirst: true })
      .map((x) => cosmetics.find((c) => c.id === x.code))
      .filter((c): c is CosmeticItem => !!c)

  const trySet = (set: SetView, way: SetColorwayView) => {
    const items = setFigure(set, way)
    if (!items.length) return
    setFitting((now) => replaceWorn(now, items))
    setSetOffer(way.items.some((x) => !x.owned) && way.price > 0 ? { setId: set.id, colorway: way.name, title: set.title, price: way.price } : null)
  }

  // Нажатие на вещь в ленте магазина: примерить на фигуре рядом.
  const tryRef = useRef<(code: string) => boolean>(() => false)
  tryRef.current = (code) => {
    // Скрытый гардероб не примеряет: нажатие в отдельном магазине должно открыть окно вещи.
    if (!on || !inFeed) return false
    const item = cosmetics.find((c) => c.id === code)
    if (!item) return false
    if (!fitting.some((c) => c.id === item.id)) tryOn(item)
    return true
  }
  useEffect(() => onTryRequest((code) => tryRef.current(code)), [])
  // Наведение на вещь в ленте магазина — та же временная примерка, что у плиток гардероба.
  const hoverFeedRef = useRef<(code: string | null) => void>(() => {})
  hoverFeedRef.current = (code) => {
    window.clearTimeout(hoverTimer.current)
    // Фигура стоит рядом со всей лентой магазина — наведение примеряет, пока гардероб на виду.
    if (!on) return setHoverId(null)
    if (code) hoverTimer.current = window.setTimeout(() => setHoverId(code), 120)
    else setHoverId(null)
  }
  useEffect(() => onHoverTry((code) => hoverFeedRef.current(Array.isArray(code) ? (code[0] ?? null) : code)), [])

  /** «Докупить набор»: платишь за недостающее, потом весь набор сразу на игроке. */
  const buySetOffer = async () => {
    const offer = setOffer
    if (!offer || cosmeticBusy) return
    const set = setList.find((x) => x.id === offer.setId)
    const way = set?.colorways.find((c) => c.name === offer.colorway)
    const price = way?.price ?? offer.price
    if (price <= 0) return
    const result = purchaseFlow('bundle', offer.setId + (offer.colorway ? '~' + offer.colorway : ''), price, 'rubies')
    if (rubies !== null && price > rubies) {
      result(false, 'insufficient')
      showToast(t('Не хватает {price}', { price: rubyCount(price - rubies) }), 'error')
      return openRubyTopup()
    }
    const ok = await uiConfirm(t('«{name}» за {price}. Купить и надеть?', { name: offer.title, price: rubyCount(price) }), {
      title: t('Докупить набор'),
      confirmLabel: t('Купить'),
      cancelLabel: t('Не сейчас'),
      danger: false,
    })
    if (!ok) return result(false, 'cancel')
    setCosmeticBusy('fitting')
    try {
      const res = await buySet(offer.setId, offer.colorway, price)
      result(true)
      const got = res.granted.map((g) => g.code)
      setCosmeticOwned((now) => Array.from(new Set(now.concat(got))))
      const owned = await loadCosmeticOwned().catch(() => null)
      if (owned) setCosmeticOwned(Array.from(new Set(owned.items.concat(got))))
      setRubies(res.balance)
      const all = way ? setFigure(set, way) : []
      const next = replaceWorn(worn, all.map((c) => ({ id: c.id, slot: c.slot, variant: variantOf(c)?.name })))
      try {
        await applyWorn(next)
        setWorn(next)
        setFitting([])
      } catch (e) {
        showToast(apiErrorText(e, t('Куплено, но не наделось — нажми на набор')), 'error')
      }
      setSetOffer(null)
      void reloadSets()
      showReward({
        items: res.granted.map((g) => ({ name: g.name, preview: g.preview, rarity: g.rarity })),
        kicker: offer.title,
      })
    } catch (e) {
      result(false, 'error', e)
      showToast(apiErrorText(e, t('Не удалось купить набор')), 'error')
      void reloadSets()
    } finally {
      setCosmeticBusy('')
    }
  }

  /**
   * Надеть образ. Порядок важен: сначала скин — applyToMillida заново ставит
   * на аккаунт плащ, выбранный до нажатия, и плащ образа должен лечь после
   * него. То, что уже надето, не трогаем: лишний запрос — лишний тост.
   */
  const wearOutfit = async (o: Outfit) => {
    if (outfitBusy || cosmeticBusy) return
    const now = currentLook()
    const arms = o.skin.slim ? 'slim' : 'classic'
    let skipped = 0
    setOutfitBusy(o.id)
    try {
      if (now.skin.url !== o.skin.url || now.skin.slim !== o.skin.slim) {
        const item = o.skin.wardrobeId
          ? wardrobe.find((i) => i.id === o.skin.wardrobeId && i.kind === 'skin')
          : undefined
        if (item && (item.model === 'slim') === o.skin.slim) {
          await useWardrobeSkin(item)
          chooseVariant('w:' + item.id, arms, false)
        } else {
          const my = o.skin.myFile ? mySkins.findIndex((s) => s.file === o.skin.myFile) : -1
          const url = my >= 0 ? mySkins[my].data : o.skin.url
          setSkinSrc(url)
          setActiveMy(my >= 0 ? mySkins[my].file : null)
          setActiveWardrobe(null)
          chooseVariant(my >= 0 ? 'm:' + mySkins[my].file : 's:' + url, arms, false)
          await applyToMillida(url, arms)
        }
      }

      if (o.cape !== now.cape) {
        if (o.cape === 'none') {
          chooseCape('none')
          if (hasMillidaAccount()) await uploadTexture('cape', null).then(() => refreshWardrobe())
        } else {
          const c = capes.find((x) => x.id === o.cape)
          if (!c || c.locked) skipped++
          else {
            chooseCape(c.id)
            const target = capeTarget(c)
            const [millida, license] = await Promise.allSettled([
              wearOnMillida(c),
              target ? switchLicensedCape(target.accId, target.msId) : Promise.resolve(false),
            ])
            if (millida.status === 'rejected') throw millida.reason
            if (license.status === 'rejected') showToast(t('Плащ лицензии не переключился: {error}', { error: tx(license.reason) }), 'error')
          }
        }
      }

      // Закрытое — снятое с подписки или непокупленное — пропускаем: сервер
      // отказал бы всему набору из-за одной вещи.
      const { wear: available, skipped: locked } = splitWearable(o.cosmetics, (id) => {
        const item = cosmetics.find((c) => c.id === id)
        return !!item && !cosmeticLocked(item)
      })
      const wear = normalizeHeadwear(available)
      skipped += locked.length
      const same =
        wear.length === worn.length && wear.every((w) => worn.some((x) => x.id === w.id && x.variant === w.variant))
      if (!same) {
        await applyWorn(wear)
        setWorn(wear)
        setFitting([])
      }

      if (skipped) showToast(t('«{name}» надет, закрытых вещей пропущено: {n}', { name: o.name, n: skipped }))
      else showReward({ level: 'small', items: [{ name: o.name, icon: 'looks' }], title: t('«{name}» надет', { name: o.name }) })
    } catch (e) {
      trackFailure('skins', e, { step: 'outfit' })
      showToast(apiErrorText(e, t('Образ надет не целиком')), 'error')
    } finally {
      setOutfitBusy(null)
    }
  }

  /**
   * Карточка образа: фигура под своим углом и вещи образа миниатюрами. Одна и
   * та же фигура в одной позе на всех карточках читалась как ряд копий
   * (владелец 24.09.2026: «образы выглядят однотипно»).
   */
  const OUTFIT_YAW = [-0.9, 0.7, -0.35, 1.0, -0.6, 0.35]
  const OUTFIT_TONE = [
    'var(--m-rarity-rare)',
    'var(--m-rarity-epic)',
    'var(--m-rarity-legendary)',
    'var(--m-accent)',
    'var(--m-ruby)',
    'var(--m-rarity-uncommon)',
  ]
  const outfitArt = (o: Outfit) => {
    // По месту в ряду, а не по id: соседние карточки гарантированно разного цвета.
    const at = Math.max(0, outfits.findIndex((x) => x.id === o.id))
    const yaw = OUTFIT_YAW[at % OUTFIT_YAW.length] as number
    const tone = OUTFIT_TONE[at % OUTFIT_TONE.length] as string
    const items = o.cosmetics
      .map((c) => cosmetics.find((x) => x.id === c.id))
      .filter((c): c is CosmeticItem => !!c)
    const capeUrl = o.cape !== 'none' ? capes.find((c) => c.id === o.cape)?.url : undefined
    return (
      <span className="ch-look-art" style={{ '--look-tone': tone } as CSSProperties}>
        <SkinBody
          url={o.skin.url}
          model={o.skin.slim ? 'slim' : 'default'}
          height={120}
          yaw={yaw}
          fallback={<SkinThumb url={o.skin.url} slim={o.skin.slim} />}
        />
        {items.length || capeUrl ? (
          <span className="ch-look-items">
            {capeUrl ? (
              <span className="ch-look-item">
                <CapePreview url={capeUrl} h={26} />
              </span>
            ) : null}
            {items.slice(0, capeUrl ? 3 : 4).map((it) => (
              <span key={it.id} className="ch-look-item">
                <CosmeticArt item={it} height={30} />
              </span>
            ))}
          </span>
        ) : null}
      </span>
    )
  }

  // ---- разделы, чипы, полоса «Надето» ----

  const figureArt = (h: number) => (
    <SkinBody
      url={skinSrc || bareSkin(nick)}
      model={variant === 'slim' ? 'slim' : 'default'}
      height={h}
      fallback={<SkinThumb url={skinSrc || bareSkin(nick)} size={32} slim={variant === 'slim'} />}
    />
  )
  /* Разделы — одноцветными значками, как в Essential Mod (владелец 23.09.2026,
     «возьми с Essential для кнопок разделов косметики»). Картинки вещей в
     кнопках раздела сливались в пёструю полосу. */
  const sectionList: Section[] = [
    { key: 'looks', name: t('Образы'), icon: 'ws-looks' },
    // Магазин рядом с вещами (06.10.2026, «один в один»): те же блоки, что в магазине.
    ...(hasMillidaAccount() ? [{ key: 'cases', name: t('Ящики'), icon: 'ws-cases' }, { key: 'shop', name: t('Магазин'), icon: 'ws-shop' }] : []),
    { key: 'skin', name: t('Скины'), icon: 'ws-skin' },
    { key: 'cape', name: t('Плащи'), icon: 'ws-cape', alert: readyRewards > 0 },
    ...sections.map((sec) => ({ key: sec.key, name: sec.name, icon: 'ws-' + sec.key })),
  ]

  const pickSection = (key: string) => {
    // «Ящики» и «Магазин» — это магазин (владелец 16.12.2026: «в магазине всё на одной странице, никаких
    // переключателей»): плитка ведёт в магазин к нужному ряду, а не вкладкой внутри гардероба.
    if (key === 'cases' || key === 'shop') {
      if (key === 'cases') openShopAt('shop-cases')
      else setScreen('rubies')
      return
    }
    if (feedKeys.includes(key)) {
      if (inFeed) {
        setSection(key)
        return scrollFeed(key)
      }
      feedJump.current = key
    }
    setSection(key)
    setCosmeticQuery('')
  }
  openImportRef.current = () => {
    pickSection('skin')
    pickSkinChip('search')
    window.setTimeout(() => document.getElementById('ch-skin-import')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120)
  }


  const pickSkinChip = (key: string) => {
    setChipBy((now) => ({ ...now, skin: key }))
    if (key !== 'mine' && key !== 'search') {
      const kind = key as ShowcaseKind
      if (catKind === kind && skinChip === key) void loadCatalog(kind)
      else setCatKind(kind)
    }
  }

  const ownFilter = (
    <div className="segs ch-own">
      {(
        [
          ['all', t('Все')],
          ['mine', t('Мои')],
        ] as [string, string][]
      ).map(([key, label]) => (
        <button key={key} className={'seg' + (own === key ? ' on' : '')} data-track={'wardrobe_own_' + key} onClick={() => setOwn(key)}>
          {label}
        </button>
      ))}
    </div>
  )

  const cosmeticTile = (c: CosmeticItem) => {
    const locked = cosmeticLocked(c)
    // Магазин v2: подписчику — цена со скидкой и старая зачёркнутая, остальным — полная цена (строка «С PLUS N» снята).
    const base = locked && onSale(c) ? c.priceRubies! : undefined
    const shown = base ? priceFor(c, tierPct(shopTier)) : base
    return (
      <ItemTile
        key={c.id}
        art={<WearShot code={c.id} slot={c.slot} fallback={<CosmeticArt item={c} height={128} />} />}
        name={c.name}
        rarity={(c as CosmeticItem & { rarity?: string }).rarity}
        locked={locked}
        plus={locked && c.access === 'PLUS'}
        priceRubies={shown}
        priceWas={base ? (priceCut(c)?.was ?? (shown !== base ? base : undefined)) : undefined}
        topUp={topUpOf(c)?.topUp}
        note={locked ? earnedNote(c, achSources) : giftLabels[c.id] ?? (c.baseId ? giftLabels[c.baseId] : undefined)}
        on={worn.some((w) => w.id === c.id)}
        trying={fitting.some((f) => f.id === c.id)}
        loading={fitLoading.includes(c.id) || cosmeticBusy === c.id}
        track={worn.some((w) => w.id === c.id) ? 'item_take_off' : locked ? 'item_try_on' : 'item_wear'}
        kind="item"
        itemId={c.id}
        onClick={() => cardAction(c)}
        onPreview={previewOf(c.id)}
        star={{ on: stars.includes(c.id), toggle: () => setStars(toggleStar(c.id)) }}
      />
    )
  }

  /** Плащ аккаунта: нажатие на надетый снимает его — так же, как у косметики. */
  const capeTile = (c: CapeOption) => {
    const my = c.id.startsWith('my:')
    return (
      <ItemTile
        key={c.id}
        art={<CapePreview url={c.url} h={128} />}
        name={c.name}
        note={c.locked ? (c.rewardReady ? t('Можно забрать') : c.requirement || t('Пока закрыт')) : undefined}
        rarity={c.rarity}
        locked={c.locked}
        on={c.id === cape}
        track={c.id === cape && !c.locked ? 'cape_take_off' : 'cape_pick'}
        kind="cape"
        itemId={my ? 'my' : c.id}
        onClick={() => (c.id === cape && !c.locked ? takeOffCape() : pickCapeOption(c))}
        onRemove={my ? () => removeMyCape(Number(c.id.slice(3))) : undefined}
      />
    )
  }

  const capesShown = (list: CapeOption[]) =>
    list
      .filter((c) => (own === 'mine' ? !c.locked : true))
      .filter((c) => !cosmeticQueryNorm || c.name.toLowerCase().includes(cosmeticQueryNorm))

  const searchBox = (placeholder: string, value: string, set: (v: string) => void, onEnter?: () => void) => (
    <div className="input sm ch-search">
      <Icon id="i-search" />
      <input
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnter?.()
        }}
      />
      {value ? (
        <button className="ch-search-x" aria-label={t('Очистить')} data-track="search_clear" onClick={() => set('')}>
          <Icon id="i-x" />
        </button>
      ) : null}
    </div>
  )

  const cosmeticsState = loadState(cosmetics.length, cosmeticsFailed)
  const catalogBroken =
    cosmeticsState === 'failed' ? (
      <LoadFail shape="section" retryKey="skins:cosmetics" onRetry={refreshCosmetics} />
    ) : cosmeticsState === 'empty' ? (
      <div className="load-again">
        <span>{t('Каталог пока пуст')}</span>
        <button className="btn sm secondary" onClick={() => void refreshCosmetics()}>
          <Icon id="i-restart" />
          {t('Повторить')}
        </button>
      </div>
    ) : null

  const nothing = <div className="ch-nothing">{t('Ничего не нашлось')}</div>

  const skinPanel = (
    <>
      {skinChip === 'search' && (
        <SkinImport text={importUrl} onText={setImportUrl} busy={importing}
          onFind={() => (NICK_RE.test(importUrl.trim()) ? void importByNick() : void importByUrl())} />
      )}
      {staged && skinChip === stagedFrom && (
        <SkinAdd
          staged={staged}
          arms={stagedArms}
          onArms={setStagedArms}
          busy={importing}
          onConfirm={() => {
            const s = staged
            if (!s) return
            const arms = stagedArms ?? undefined
            setStaged(null)
            setStagedArms(null)
            void acceptSkin(s.name, s.data, arms)
          }}
          onCancel={() => {
            setStaged(null)
            setStagedArms(null)
          }}
        />
      )}
      {skinChip === 'mine' ? (
        <>
          {hasMillidaAccount() ? null : (
            <div className="ch-warn">
              <Icon id="i-lock" />
              <span>{t('Скины только на этом компьютере')}</span>
              <button className="btn sm secondary" onClick={() => showLogin()}>
                <Icon id="i-login" />
                {t('Войти')}
              </button>
            </div>
          )}
          <ItemGrid>
            {mySkins.map((sk, i) => {
              const h = localSkinHash(sk.file)
              if (h && wardrobeSkinHashes.has(h)) return null
              return (
              <ItemTile
                key={'my:' + sk.file}
                art={<SkinCardThumb url={sk.data} slim={sk.slim} />}
                name={sk.name}
                note={sk.slim ? t('Тонкие руки') : t('Классические руки')}
                on={activeMy === sk.file}
                onClick={() => {
                  if (hasMillidaAccount()) void warnHdSkinWithoutPlus(sk.data)
                  chooseVariant('m:' + sk.file, sk.slim ? 'slim' : 'classic', false)
                  pickAndApply(sk.data, () => {
                    setActiveMy(sk.file)
                    setActiveWardrobe(null)
                  })
                }}
                onRemove={() => removeMySkin(i)}
              />
              )
            })}
            {wardrobe
              .filter((i) => i.kind === 'skin')
              .map((item) => (
                <ItemTile
                  key={item.id}
                  art={<SkinCardThumb url={item.url} slim={item.model === 'slim'} />}
                  name={item.name}
                  note={item.model === 'slim' ? t('Тонкие руки') : t('Классические руки')}
                  on={
                    activeWardrobe === item.id ||
                    (!!activeMyHash && activeMyHash === wardrobeSkinHash(item.url))
                  }
                  onClick={() => {
                    if (item.source !== 'order') void warnHdSkinWithoutPlus(item.url)
                    void useWardrobeSkin(item)
                  }}
                  onRemove={() => removeWardrobeSkin(item)}
                />
              ))}
            {accounts.map((a) => (
              <ItemTile
                key={a.id}
                art={
                  <SkinCardThumb
                    url={textures[a.id] ? textures[a.id].skin : skinUrl(a.nick)}
                    slim={textures[a.id] ? textures[a.id].slim : undefined}
                  />
                }
                name={a.nick}
                note={t('Скин аккаунта')}
                mark={a.id === activeId ? <Icon id="i-user" /> : undefined}
                onClick={() => {
                  const t = textures[a.id]
                  setNick(a.nick)
                  setSkinSrc(t ? t.skin : null)
                  setActiveMy(null)
                  setActiveWardrobe(null)
                  const savedVariant = recallVariant('n:' + a.nick)
                  if (savedVariant) chooseVariant('n:' + a.nick, savedVariant, false)
                  else if (t) chooseVariant('n:' + a.nick, t.slim ? 'slim' : 'classic', false)
                  else autoVariant(skinUrl(a.nick), 'n:' + a.nick)
                  void applyToMillida(t ? t.skin : skinUrl(a.nick))
                  if (t && t.cape) {
                    const wornCape = capes.find((c) => textureHash(c.url) === textureHash(t.cape))
                    chooseCape(wornCape ? wornCape.id : 'acc:' + a.id)
                  }
                }}
              />
            ))}
            <ItemTile
              action
              art={
                <span className="ch-plus-art brush">
                  <Icon id="i-edit" />
                </span>
              }
              name={t('Нарисовать скин')}
              status="millida.net"
              track="skin_draw"
              onClick={() => {
                track('store_open', { where: 'skins_editor' })
                // Готовый скин возвращается сам: редактор открывает millida://skins?draft=…
                openExt(siteUrl('/skins/editor'))
              }}
            />
            <ItemTile
              action
              art={
                <span className="ch-plus-art brush">
                  <Icon id="i-brush" />
                </span>
              }
              name={t('Заказать свой скин')}
              status="millida.net"
              track="skin_order"
              onClick={() => {
                track('store_open', { where: 'skins_order' })
                openExt(MILLIDA_SKINS_URL)
              }}
            />
          </ItemGrid>
          {wardrobeFailed && hasMillidaAccount() ? <LoadFail shape="inline" retryKey="skins:wardrobe" onRetry={refreshWardrobe} /> : null}
        </>
      ) : catFailed ? (
        <LoadFail shape="section" retryKey={'skins:catalog:' + catKind} onRetry={() => loadCatalog(catKind)} />
      ) : catFound.length ? (
        <ItemGrid>
          {catFound.map((c) => {
            const url = c.textureId ? showcaseSkinUrl(c.textureId) : ''
            return (
              <ItemTile
                key={c.name}
                art={<CatalogThumb nick={c.name} url={url} />}
                name={c.name}
                onClick={() => setTrySkin({ key: c.name, nick: c.name, label: c.name, url })}
              />
            )
          })}
        </ItemGrid>
      ) : (
        <div className="ch-nothing">{skinChip === 'search' && catQuery.trim() ? t('Ничего не нашли') : t('Каталог пока пуст')}</div>
      )}
    </>
  )

  return (
    <section
      className={'screen' + (on ? ' on' : '')}
      id="s-skins"
      onPointerDownCapture={() => (actedAt.current = Date.now())}
      onKeyDownCapture={() => (actedAt.current = Date.now())}
    >
      <PageHeader title={t('Гардероб')}>
        <button className="btn md secondary" data-track="skin_take_off_all" disabled={!canTakeOff} onClick={() => window.dispatchEvent(new Event(SKINS_TAKE_OFF_EVENT))}>
          <Icon id="i-x" /> {t('Снять всё')}
        </button>
      </PageHeader>
      <div className={'ch-grid' + (section === 'shop' ? ' is-shop' : '')}>
        <div className="ch-center">
          {/* Фон сцены — та же цветная сцена, что в лобби (правка 22:35): за
              сценой, а не внутри, чтобы не мешать 3D-холсту. */}
          <div className="ch-stage-bg" aria-hidden="true">
            <PixelField on={on} />
          </div>
          <div
            className="ch-stage"
            id="skinStage"
            ref={stageRef}
            onPointerDown={startTurn}
            onPointerUp={endTurn}
            onPointerCancel={endTurn}
            onPointerMove={turnOrAim}
            onPointerLeave={endTurn}
            // Колесо над фигурой листает ленту, а не крутит или приближает персонажа.
            onWheel={(e) => panelRef.current?.scrollBy({ top: e.deltaY * (e.deltaMode === 1 ? 16 : 1) })}
            onDoubleClick={() => {
              pet.current?.turn()
              viewerRef.current?.setZoom(1)
            }}
          >
            <div className="skin-aura" aria-hidden="true"></div>
            {fitting.length || trySkin ? (
              <span className="ch-trying" onPointerDown={(e) => e.stopPropagation()}>
                <b>{trySkin ? trySkin.label : t('Примерка')}</b>
                {trySkin ? (
                  <button className="btn sm primary wear-on" data-track="try_skin_wear" onClick={() => selectCatalog(trySkin)}>
                    {t('Надеть')}
                  </button>
                ) : null}
                <button className="btn sm ghost" data-track="fitting_reset_stage" onClick={() => (setFitting([]), setTrySkin(null))}>
                  <Icon id="i-x" />
                  {t('Сбросить')}
                </button>
              </span>
            ) : null}
            <canvas
              key={glEpoch}
              id="skinCanvas"
              ref={canvasRef}
              style={{
                imageRendering: 'auto',
                display: use3d ? undefined : 'none',
                opacity: modelShown && dressReady ? 1 : 0,
                transition: 'opacity var(--m-t-base)',
              }}
            ></canvas>
            {use3d && !(modelShown && dressReady) ? <span className="skin-loader" aria-label={t('Загружаем модель')}></span> : null}
            {fitLoading.length ? (
              <span className="stage-note" aria-live="polite">
                <span className="stage-spin" aria-hidden="true"></span>
                {t('Надеваем…')}
              </span>
            ) : null}
            {!use3d && fallback ? (
              <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
                <SkinThumb url={skinSrc || bareSkin(nick)} size={288} slim={variant === 'slim'} />
              </div>
            ) : !use3d ? (
              <span className="skin-loader" aria-label={t('Загружаем модель')}></span>
            ) : null}
          </div>

          <FittingBar
            pieces={fitting.map((item) => {
              const locked = cosmeticLocked(item)
              return {
                id: item.id,
                name: item.name,
                art: <CosmeticArt item={item} height={54} />,
                price: locked && onSale(item) ? wholePriceOf(item) ?? item.priceRubies : undefined,
                topUp: topUpOf(item)?.topUp,
                note: locked ? earnedNote(item, achSources) : undefined,
                plus: locked && item.access === 'PLUS',
                loading: fitLoading.includes(item.id),
                tones: item.variants,
                tone: variantOf(item)?.name,
              }
            })}
            total={fittingTotal}
            rubies={rubies}
            busy={cosmeticBusy === 'fitting'}
            canWear={fitting.some((c) => !cosmeticLocked(c))}
            needLogin={!hasMillidaAccount()}
            onPick={(id) => {
              const item = fitting.find((c) => c.id === id)
              if (!item) return
              if (item.slot === 'CAPE') {
                pickSection('cape')
                return
              }
              const sec = sections.find((x) => x.chips.some((c) => c.slots.includes(item.slot)))
              const chip = sec?.chips.find((c) => c.slots.includes(item.slot))
              if (!sec || !chip) return
              setChipBy((now) => ({ ...now, [sec.key]: chip.key }))
              pickSection(sec.key)
            }}
            onRemove={(id) => setFitting((now) => now.filter((c) => c.id !== id))}
            onTone={(id, tone) => setVariantById((now) => ({ ...now, [id]: tone }))}
            onClear={() => setFitting([])}
            onBuy={() => (!hasMillidaAccount() ? showLogin() : void buyFitting())}
            onTopUp={() => openRubyTopup()}
            onTopUpPiece={(id) => void topUpPiece(id)}
            onWear={() => void wearFitting()}
            offer={
              setOffer
                ? {
                    price: setList.find((x) => x.id === setOffer.setId)?.colorways.find((c) => c.name === setOffer.colorway)?.price ?? setOffer.price,
                    onBuy: () => (!hasMillidaAccount() ? showLogin() : void buySetOffer()),
                  }
                : undefined
            }
            onPlus={
              !plus?.active && fitting.some((c) => c.access === 'PLUS' && cosmeticLocked(c))
                ? () => showPlus('PLUS')
                : undefined
            }
          />

        </div>

        <div className="ch-panel">
          {section === 'shop' ? null : <ModOffNote profile={playTarget} on={!!on} />}
          <div className="ch-sticky">
            <SectionBar sections={sectionList} active={section} onPick={pickSection} />
            {inFeed ? (
              <div className="ch-feed-tools">
                {searchBox(t('Поиск'), cosmeticQuery, setCosmeticQuery)}
                {/* На «Скинах» свой ряд «Мои / Популярные / Новые / Случайные / Поиск» — второго ряда сортировки нет (владелец 16.12.2026). */}
                {section === 'skin' ? null : (
                <div className="segs ch-sort" role="tablist" aria-label={t('Сортировка')}>
                  {FEED_SORTS.map((k) => (
                    <button
                      key={k}
                      role="tab"
                      aria-selected={feedSort === k}
                      className={'seg' + (feedSort === k ? ' on' : '')}
                      data-track={'wardrobe_sort_' + k}
                      onClick={() => (setFeedSort(k), saveFeedSort(k))}
                    >
                      {k === 'popular' ? t('Популярные') : k === 'new' ? t('Новое') : k === 'cheap' ? t('Дешевле') : t('Дороже')}
                    </button>
                  ))}
                </div>
                )}
                {section === 'skin' ? null : ownFilter}
              </div>
            ) : null}
          </div>
          {/* Лента листается под разделами, а не под ними: фон один — волна, без чёрной полосы (владелец 16.12.2026). */}
          <div className="ch-scroll" ref={panelRef}>

          {gameNick.conflict ? (
            <div className="ch-warn">
              <Icon id="i-alert" />
              <span>
                {t('В игре ты')} <b>{gameNick.name}</b> {t('— ник занят')}
              </span>
              <button className="btn sm secondary" onClick={() => openExt(SUPPORT_URL)}>
                {t('Поддержка')}
              </button>
            </div>
          ) : null}


          {section === 'shop' ? (
            <div className="ch-shop">
              <ShopFeed s={shop} chip onTrySet={trySet} />
            </div>
          ) : (
            <div className="ch-feed">
              {hasMillidaAccount() ? (
                <section id="ch-feed-cases" className="ch-feed-sec">
                  <CasesSection packs={shop.day?.packs ?? []} cases={shop.cases} drops={shop.drops} refreshAt={shop.casesAt || undefined} ofDayPct={shop.ofDayPct} balance={shop.balance} busy={!!shop.opening} sub={!!shop.tier} onOpen={shop.doOpenCase} />
                </section>
              ) : null}
              <FeedSection id="ch-feed-looks" title={t('Образы')} height={300}>
                {() => (
                  <>
                    <SetLooks sets={setList} busy={setBusy} onWear={(st, w) => trySet(st, w)} />
                    {setList.some((x) => x.colorways.some((c) => c.have > 0)) ? <h3 className="ch-bar-title ch-sub">{t('Мои')}</h3> : null}
                    <Outfits
                      list={outfits}
                      activeId={activeOutfit}
                      busyId={outfitBusy}
                      art={outfitArt}
                      currentArt={figureArt(112)}
                      onSave={saveOutfit}
                      onWear={(o) => void wearOutfit(o)}
                      onRename={(id, name) => keepOutfits(renameOutfit(outfits, id, name))}
                      onRemove={dropOutfit}
                    />
                  </>
                )}
              </FeedSection>
              <FeedSection
                id="ch-feed-skin"
                title={t('Скины')}
                chips={SKIN_CHIPS().map((c) => ({ key: c.key, name: c.name }))}
                chip={skinChip}
                onChip={pickSkinChip}
                // «Загрузить» и «Снять» — обычные кнопки в ряду (владелец 16.12.2026, 99.0.4): без серой плиты загрузки.
                tools={
                  <>
                    <button className="btn sm primary" data-sound="open" data-track="skin_upload_pick" onClick={pickSkin}>
                      <Icon id="i-upload" />
                      {t('Загрузить')}
                    </button>
                    {millidaTex?.skin || activeMy || activeWardrobe ? (
                      <button className="btn sm secondary" data-track="skin_take_off" onClick={() => {
                          setActiveMy(null)
                          setActiveWardrobe(null)
                          void (hasMillidaAccount() ? takeOffAccountSkin() : dropLocalSkin())
                        }}>
                        <Icon id="i-x" /> {t('Снять')}
                      </button>
                    ) : null}
                  </>
                }
                height={300}
              >
                {() => (
                  <>
                    {skinChip === 'search' && (
                      <div className="ch-bar">{searchBox(t('Имя скина'), catQuery, setCatQuery)}</div>
                    )}
                    {skinPanel}
                  </>
                )}
              </FeedSection>

              {catalogBroken || (
              <>
                {feedBlocks.map((b) => {
                  const capeTiles = b.key === 'cape' ? [...capesShown(ownCapes), ...capesShown(earnedCapes)] : []
                  if (!b.list.length && !capeTiles.length) return null
                  const key = 'feed:' + b.key + ':' + b.chip
                  const count = shownIn(key)
                  const off = sectionTakeOff(b.key, b.slots, worn, b.key === 'cape' && !!currentCape)
                  return (
                    <FeedSection
                      key={b.key}
                      id={'ch-feed-' + b.key}
                      title={b.name}
                      chips={b.chips}
                      chip={b.chip}
                      onChip={(c) => setChipBy((now) => ({ ...now, ['feed:' + b.key]: c }))}
                      height={Math.min(24, b.list.length + capeTiles.length) * 52 + 40}
                      tools={
                        off ? (
                          <button
                            className="btn sm secondary"
                            disabled={!!cosmeticBusy}
                            data-track="take_off_section"
                            onClick={() => {
                              if (off.accountCape) takeOffCape()
                              void takeOffSlots(off.slots)
                            }}
                          >
                            <Icon id="i-x" /> {t('Снять')}
                          </button>
                        ) : null
                      }
                    >
                      {() => (
                        <>
                          <ItemGrid>
                            {capeTiles.map(capeTile)}
                            {b.list.slice(0, count).map(cosmeticTile)}
                          </ItemGrid>
                          {b.list.length > count ? <LoadMore key={key + ':' + count} onMore={() => showMoreIn(key)} /> : null}
                        </>
                      )}
                    </FeedSection>
                  )
                })}
                {feedBlocks.every((b) => !b.list.length && b.key !== 'cape') && !capesShown(ownCapes).length ? nothing : null}
              </>
              )}
            </div>
          )}
          </div>
        </div>
      </div>

      <ShopOverlays s={shop} />

      {capeInfo ? (
        <Overlay center size={420} backdrop onClose={() => setCapeInfo(null)}>
          <div>
            <h3>{capeInfo.name}</h3>
            <div className="cape-info-art">
              <CapePreview url={capeInfo.url} h={120} />
            </div>
            <div className="sub">{capeInfo.requirement || t('Плащ каталога Millida')}</div>
            {capeInfo.progress !== undefined ? (
              <>
                <span className="cape-prog" style={{ marginTop: '14px' }}>
                  <span className="cape-prog-bar" style={{ width: capeInfo.progress + '%' }}></span>
                </span>
                <div className="cape-prog-txt">{capeInfo.progressLabel || capeInfo.progress + ' %'}</div>
              </>
            ) : null}
            {capeInfo.hint ? (
              <div className="sub" style={{ marginTop: '10px' }}>
                {capeInfo.hint}
              </div>
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '18px' }}>
              <button className="btn md secondary" onClick={() => setCapeInfo(null)}>
                {t('Закрыть')}
              </button>
              {capeInfo.rewardCode && capeInfo.rewardReady ? (
                <button
                  className="btn md primary"
                  disabled={claiming === capeInfo.rewardCode}
                  onClick={() => void takeCape(capeInfo)}
                >
                  {claiming === capeInfo.rewardCode ? t('Выдаём…') : t('Забрать')}
                </button>
              ) : null}
            </div>
          </div>
        </Overlay>
      ) : null}
    </section>
  )
}
