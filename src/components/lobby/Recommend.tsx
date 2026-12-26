import { Suspense, lazy, useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react'
import { useAfterGame } from '../../state/afterGame'
import { openHosting } from '../../state/hostingEntry'
import { Icon } from '../Icon'
import { anarchyOnlineShown } from '../playhub/AnarchyTile'
import { ANARCHY_HERO, LAVA_STRIP, OBSIDIAN_TILE } from '../playhub/anarchyArt'
import { ANARCHY, anarchyMode } from '../../lib/ownServer'
import { loadAnarchyOnline, useAnarchy } from '../../lib/anarchy'
import { usePromo } from '../../state/promo'
import { playMode } from '../../lib/lobbyPlay'
import { useLobby } from '../../state/lobbyMode'
import { useProfiles } from '../../state/profiles'
import { fmtN } from '../../lib/format'
import { trackImpression } from '../../lib/uiTrack'
import { setScreen } from '../../state/ui'
import { loadCatalogPacks } from '../playhub/data'
import { PRISON_SLUG } from '../playhub/featured'
import { PxIcon } from '../PxIcon'
import { hasMillidaAccount, openExt } from '../../lib/api'
import { loadDiscordReward, loadTelegramReward, type ItemRef } from '../../lib/rubies'
import { ARCANIA_SLUG, DISCORD_INVITE, PROMO_ROTATE_MS, TELEGRAM_CHAT, leadOpens, promoAt, promoRotates, promoSeed, telegramChat, promoSlides, promoStart } from './promo'
import { PRISON_BANNER, PRISON_CO, type PrisonFace } from '../playhub/PrisonTile'
import { daysText, friendsText, loadInvites } from '../../lib/referrals'
import { pickFriendsTab } from '../friends/friendsView'
import { t, useLocale, useMarket, useMarketOffers, useT, type Market } from '../../i18n'
import '../../styles/pixel/playhub.css'
import { arcaniaLead, isArcania2, useArcania2Live } from '../../lib/arcaniaRelease'
import { ArcaniaCover, ArcaniaFx, ArcaniaName } from '../arcania/ArcaniaCard'
import { liveInterval } from '../../lib/liveInterval'
import { ABONENT_SLUG } from '../abonent/content'
import { collectionMembers, loadCollections } from '../shop/collectionData'
import { Countdown } from '../shop/parts'
import { loadCosmeticCatalog } from '../../lib/gameProfile'
import { openShopAt } from '../../lib/openShopAt'
import { WELCOME_ART, WELCOME_CODE, useGiftPhase } from '../../state/welcomeGift'
import { openWelcomeGift } from '../../state/welcomeOpen'
import { useFitText } from '../../lib/useFitText'
import { ItemPic } from '../ItemPic'

const ChatTaskSheet = lazy(() => import('./ChatTaskSheet'))

type PackFace = PrisonFace

/**
 * Баннер справа в лобби — карусель раз в минуту (владелец 11.10.2026): чаты
 * игроков в Discord и Telegram, наша анархия, Аркания и PrisonRPG.
 * Наведение держит слайд. API по-прежнему может снять баннер без
 * релиза (promo.lobby).
 */
export function Recommend({ on }: { on: boolean }) {
  const t = useT()
  const shown = usePromo((s) => s.promo.lobby === ANARCHY.mode)
  const arc2 = useArcania2Live()
  const locale = useLocale()
  const [packs, setPacks] = useState<{ prison: PackFace | null; arcania: PackFace | null; arcaniaSlug: string; abonent: PackFace | null } | undefined>(undefined)
  const [step, setStep] = useState(0)
  // Направление последней смены: слайд въезжает с той стороны, куда листали.
  const [dir, setDir] = useState<1 | -1>(1)
  // Ручное листание перезапускает таймер: только что выбранный слайд не уезжает через секунду.
  const [touch, setTouch] = useState(0)
  const hovered = useRef(false)
  const swipe = useRef<{ x: number; moved: boolean } | null>(null)
  const [task, setTask] = useState<'discord' | 'telegram' | null>(null)
  const rewards = useChatRewards(on && shown, task === null)
  const invite = useInviteOffer(on && shown)
  const afterGameOpen = useAfterGame((s) => s.open)
  const coll = useCollectionPromo(on && shown)
  const ruContent = useMarketOffers('ru-content')
  const phase = useGiftPhase()
  const gift = phase === 'claim' || phase === 'login'
  const giftPending = useGiftPending(phase === 'wait')
  // Нимб забрали или он только что нашёлся: карусель начинает сначала, а не прыгает на соседний слайд.
  const [hadGift, setHadGift] = useState(gift)
  if (hadGift !== gift) {
    setHadGift(gift)
    setStep(0)
  }
  // Вернулся в лобби, а нимб ещё ждёт: снова он, даже если в прошлый раз листали руками.
  const [wasOn, setWasOn] = useState(on)
  if (wasOn !== on) {
    setWasOn(on)
    if (on && gift) setStep(0)
  }
  const slides = packs && !giftPending ? promoSlides({ arcania: !!packs.arcania, invite: true, gift, collection: !!coll, tgReward: rewards.telegram > 0 && ruContent, host: afterGameOpen }): null
  const seed = promoSeed()
  const start = slides ? (leadOpens(slides) ? 0 : promoStart(slides.length, seed.day, seed.salt)) : 0
  const slide = slides ? promoAt(slides, start, step) : null
  const rotates = !!slides && promoRotates(slides)

  useEffect(() => {
    if (!on || !shown || !rotates) return
    return liveInterval(() => {
      if (hovered.current) return
      setDir(1)
      setStep((s) => s + 1)
    }, PROMO_ROTATE_MS)
  }, [on, shown, rotates, touch])

  useEffect(() => {
    if (!shown) return
    let alive = true
    // Каталог молчит (нет сети, служба лежит): карусель идёт со слайдами, которым он не нужен, а не пустым местом.
    const late = window.setTimeout(() => setPacks((p) => p ?? { prison: null, arcania: null, arcaniaSlug: ARCANIA_SLUG, abonent: null }), PACKS_WAIT_MS)
    const face = (p: { title: string; cover: string | null; online?: number | null } | undefined): PackFace | null =>
      p ? { title: p.title, coverUrl: p.cover, online: typeof p.online === 'number' ? p.online : null } : null
    void loadCatalogPacks().then((list) => {
      const arc = list.find((x) => x.slug === arcaniaLead(arc2))
      if (alive) setPacks({ prison: face(list.find((x) => x.slug === PRISON_SLUG)), arcania: face(arc), arcaniaSlug: arc?.slug ?? ARCANIA_SLUG, abonent: face(list.find((x) => x.slug === ABONENT_SLUG)) })
    }).catch(() => {
      if (alive) setPacks({ prison: null, arcania: null, arcaniaSlug: ARCANIA_SLUG, abonent: null })
    })
    return () => {
      alive = false
      window.clearTimeout(late)
    }
  }, [shown, arc2, locale])

  useEffect(() => {
    if (!on || !shown || !slide) return
    const id = slide === 'gift' ? 'gift:' + WELCOME_CODE : slide === 'collection' ? 'collection:' + (coll?.id ?? '') : slide === 'anarchy' ? 'own_server:' + ANARCHY.mode : slide === 'abonent' ? 'pack:' + ABONENT_SLUG : slide === 'prisonrpg' || slide === 'arcania' ? 'pack:' + (slide === 'arcania' ? (packs?.arcaniaSlug ?? ARCANIA_SLUG) : PRISON_SLUG) : 'promo:' + slide
    trackImpression('recommend', [id], 'play')
  }, [on, shown, slide])

  if (!shown || !slide || !slides) return null
  const go = (delta: 1 | -1) => {
    setDir(delta)
    setStep((s) => s + delta)
    setTouch((t) => t + 1)
  }
  const jump = (i: number) => {
    const cur = slides.indexOf(slide)
    if (i === cur) return
    setDir(i > cur ? 1 : -1)
    setStep((s) => s + (i - cur))
    setTouch((t) => t + 1)
  }
  const hover: Hover = {}
  let body: ReactNode
  if (slide === 'gift') body = <GiftPromo />
  else if (slide === 'collection' && coll) body = <CollectionPromo coll={coll} />
  else if (slide === 'prisonrpg' && packs?.prison) body = <PrisonRecommend pack={packs.prison} hover={hover} dots={null} />
  else if (slide === 'arcania' && packs?.arcania) body = <PackPromo slug={packs.arcaniaSlug} pack={packs.arcania} hover={hover} dots={null} />
  else if (slide === 'abonent' && packs?.abonent) body = <PackPromo slug={ABONENT_SLUG} pack={{ ...packs.abonent, title: t('Абонент') + ' ' + t('вышел') }} hover={hover} dots={null} />
  else if (slide === 'discord' || slide === 'telegram') body = <ChatPromo kind={slide} reward={rewards[slide]} item={rewards.items[slide]} joined={rewards.joined[slide]} onTask={setTask} />
  else if (slide === 'invite') body = <InvitePromo offer={invite} />
  else if (slide === 'host') body = <HostPromo />
  else if (slide === 'anarchy') body = <AnarchyPromo on={on} hover={hover} dots={null} />

  return (
    <>
    {task ? (
      <Suspense fallback={null}>
        <ChatTaskSheet kind={task} onClose={() => setTask(null)} />
      </Suspense>
    ) : null}
    <div
      className="lrec-wrap"
      onPointerEnter={() => {
        hovered.current = true
      }}
      onPointerLeave={() => {
        hovered.current = false
        swipe.current = null
      }}
      onPointerDown={(e) => {
        swipe.current = { x: e.clientX, moved: false }
      }}
      onPointerUp={(e) => {
        const sw = swipe.current
        if (!sw) return
        const dx = e.clientX - sw.x
        if (Math.abs(dx) > 40) {
          sw.moved = true
          go(dx < 0 ? 1 : -1)
        }
      }}
      onClickCapture={(e) => {
        // Свайп не должен заодно нажимать на слайд под пальцем.
        if (swipe.current?.moved) {
          e.stopPropagation()
          e.preventDefault()
          swipe.current = null
        }
      }}
      onWheel={(e) => {
        if (Math.abs(e.deltaX) > 30 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) go(e.deltaX > 0 ? 1 : -1)
      }}
    >
      <div key={slide + ':' + step} className={'lrec-slide ' + (dir > 0 ? 'from-r' : 'from-l')}>
        {body}
      </div>
      <button className="lrec-arrow l" aria-label={t('Предыдущий')} data-track="recommend_prev" onClick={() => go(-1)}>
        <Icon id="i-chev-r" />
      </button>
      <button className="lrec-arrow r" aria-label={t('Следующий')} data-track="recommend_next" onClick={() => go(1)}>
        <Icon id="i-chev-r" />
      </button>
      <span className="lrec-dots">
        {slides.map((sl, i) => (
          <button key={sl} className={sl === slide ? 'on' : undefined} aria-label={t('Слайд {n}', { n: i + 1 })} data-notip onClick={() => jump(i)} />
        ))}
      </span>
    </div>
    </>
  )
}

/** Сколько карусель ждёт ответа о подарке: дольше пустого места в лобби не держим. */
const GIFT_WAIT_MS = 1500
/** То же про каталог сборок: ради одной Аркании баннер не ждёт дольше. */
const PACKS_WAIT_MS = 1500

/** Истина, пока о подарке не ответили, но не дольше GIFT_WAIT_MS: иначе первым мелькал чужой слайд. */
function useGiftPending(waiting: boolean): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const id = window.setTimeout(() => setLate(true), GIFT_WAIT_MS)
    return () => window.clearTimeout(id)
  }, [waiting])
  return waiting && !late
}

/** Первая вещь новичка — «Ангельский нимб»: забирают его в магазине, слайд открывает магазин на плашке подарка. */
function GiftPromo() {
  const t = useT()
  const nameFit = useFitText<HTMLElement>(t('Нимб'), 16)
  return (
    <button
      className="lobby-rec lobby-an lobby-chat is-reward is-gift"
      data-sound="open"
      data-track="recommend"
      data-section="recommend"
      data-src="recommend"
      data-kind="promo"
      data-id={'gift:' + WELCOME_CODE}
      data-pos={0}
      aria-label={t('Нимб') + ': ' + t('Бесплатно')}
      onClick={openWelcomeGift}
    >
      <img className="lch-pile lgi-art" src={WELCOME_ART} alt="" draggable={false} />
      <span className="lan-title lch-reward">
        <em ref={nameFit}>{t('Нимб')}</em>
        <small>{t('Бесплатно')}</small>
      </span>
      <span className="lan-foot">
        <span className="lan-go">
          <Icon id="i-gift" /> {t('Забрать')}
        </span>
      </span>
    </button>
  )
}

/** Награды за Telegram и Discord из магазина: есть незабранная — слайд зовёт её забрать. */
type ChatRewards = {
  telegram: number
  discord: number
  /** Вещь-награда каждого задания: картинка слайда. */
  items: { telegram: ItemRef | null; discord: ItemRef | null }
  joined: { telegram: boolean; discord: boolean }
}

/** `idle` гаснет, пока открыто окно задания: закрыли — награда могла уже выдаться, спрашиваем снова. */
function useChatRewards(on: boolean, idle: boolean): ChatRewards {
  const [r, setR] = useState<ChatRewards>({ telegram: 0, discord: 0, items: { telegram: null, discord: null }, joined: { telegram: false, discord: false } })
  useEffect(() => {
    if (!on || !idle || !hasMillidaAccount()) return
    let alive = true
    type Reward = { available?: boolean; claimed?: boolean; item?: ItemRef | null } | null
    // 1 - награда ждёт (рубинов за неё больше нет), 0 - нечего звать забирать.
    const take = (v: Reward) => (v && v.available && !v.claimed ? 1 : 0)
    const itemOf = (s: PromiseSettledResult<Reward>) => (s.status === 'fulfilled' ? s.value?.item ?? null : null)
    const claimed = (s: PromiseSettledResult<Reward>) => s.status === 'fulfilled' && !!s.value?.claimed
    void Promise.allSettled([loadTelegramReward(), loadDiscordReward()]).then(([t, d]) => {
      if (!alive) return
      setR({
        telegram: t.status === 'fulfilled' ? take(t.value) : 0,
        discord: d.status === 'fulfilled' ? take(d.value) : 0,
        items: { telegram: itemOf(t), discord: itemOf(d) },
        joined: { telegram: claimed(t), discord: claimed(d) },
      })
    })
    return () => {
      alive = false
    }
  }, [on, idle])
  return r
}

/// The slide quotes the referral ladder the server answers with.
type InviteStep = { friends: number; days: number }
type InviteOffer = { steps: InviteStep[] }
function useInviteOffer(on: boolean): InviteOffer | null {
  const [offer, setOffer] = useState<InviteOffer | null>(null)
  useEffect(() => {
    if (!on || !hasMillidaAccount()) return
    let alive = true
    void loadInvites()
      .then((r) => {
        // Одна лестница из правил службы (1 друг — 3 дня · 5 друзей — 14 дней), без «за каждого» (штаб 06.12.2026).
        const paid = [...(r.tiers || [])].filter((x) => x.plusDays > 0).sort((a, b) => a.friends - b.friends)
        const first = paid[0]
        const big = paid.find((x) => first && x.friends > first.friends)
        const steps = [first, big].filter((x): x is NonNullable<typeof x> => !!x).map((x) => ({ friends: x.friends, days: x.plusDays }))
        if (alive && steps.length) setOffer({ steps })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [on])
  return offer
}

type CollectionFace = { id: string; title: string; to: string; art: string; fallback: string }

const INVITE_HERO = '/lobby/invite-hero@2x.webp'
const SHOP_ART = 'https://millida.net/launcher-app/shop/art-solo/'
const shopArt = (code: string) => SHOP_ART + encodeURIComponent(code.split('~')[0]!) + '.webp'

/**
 * Вещь на слайде: рендер магазина (960 px, вид спереди-сверху). Картинка каталога — 160 px и снята снизу,
 * на слайде у кепки видно дно (владелец 23.12.2026), поэтому она только запасная.
 */
function SlideItem({ art, fallback, className }: { art: string; fallback: string; className: string }) {
  const [flat, setFlat] = useState(false)
  return flat ? <ItemPic className={className + ' is-flat'} src={fallback} /> : <img key={art} className={className} src={art} alt="" draggable={false} onError={() => setFlat(true)} />
}

const RARITY_RANK = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'RELIC']
const MIN_COLLECTION_ITEMS = 3

/** The timed cosmetics collection of the shop: the slide lives only while its clock runs. */
function useCollectionPromo(on: boolean): CollectionFace | null {
  // Название приходит от службы уже на языке игрока: сменил язык — спрашиваем заново.
  const locale = useLocale()
  const [face, setFace] = useState<CollectionFace | null>(null)
  useEffect(() => {
    if (!on) return
    let alive = true
    void Promise.all([loadCollections(), loadCosmeticCatalog()])
      .then(([list, cat]) => {
        if (!alive) return
        const pick = list.flatMap((c) => {
          if (!c.to) return []
          const members = collectionMembers(c, cat.items).filter((i) => i.preview)
          if (members.length < MIN_COLLECTION_ITEMS) return []
          const top = [...members].sort((a, b) => RARITY_RANK.indexOf(b.rarity ?? '') - RARITY_RANK.indexOf(a.rarity ?? ''))[0]
          return top?.preview ? [{ id: c.id, title: c.title, to: c.to, art: shopArt(top.baseId ?? top.id), fallback: top.preview }] : []
        })[0]
        setFace(pick ?? null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [on, locale])
  return face
}

function CollectionPromo({ coll }: { coll: CollectionFace }) {
  const t = useT()
  const titleFit = useFitText<HTMLSpanElement>(coll.title, 16)
  return (
    <button
      className="lobby-rec lobby-an lobby-chat is-coll"
      data-sound="open"
      data-track="recommend"
      data-section="recommend"
      data-src="recommend"
      data-kind="promo"
      data-id={'collection:' + coll.id}
      data-pos={0}
      aria-label={t('Коллекция') + ' ' + coll.title}
      onClick={() => openShopAt('shop-coll-' + coll.id)}
    >
      <SlideItem className="lch-pile lco-art" art={coll.art} fallback={coll.fallback} />
      {/* Таймер — в строке «Коллекция», не под названием: название в две строки наезжало на него (баг портала 01.12). */}
      <span className="lco-top">
        <span className="lan-co">{t('Коллекция')}</span>
        <span className="lco-clock">
          <Icon id="i-clock" />
          <span className="lco-clock-lab">{t('Уйдёт через')}</span>
          <b><Countdown to={coll.to} /></b>
        </span>
      </span>
      <span className="lan-title lco-title" ref={titleFit}>{coll.title}</span>
      <span className="lan-foot">
        <span className="lan-go">
          <Icon id="i-play" /> {t('Смотреть')}
        </span>
      </span>
    </button>
  )
}

type Hover = Pick<ComponentProps<'button'>, 'onPointerEnter' | 'onPointerLeave'>

/** The lobby banner of our anarchy in one palette: obsidian, lava and white. Pressing it starts the game right away. */
function AnarchyPromo({ on, hover, dots }: { on: boolean; hover: Hover; dots: ReactNode }) {
  const t = useT()
  const [online, setOnline] = useState<number | null>(null)
  const an = useAnarchy()

  useEffect(() => {
    if (!on) return
    let alive = true
    void loadAnarchyOnline().then((n) => alive && setOnline(n))
    return () => {
      alive = false
    }
  }, [on, an.addr])

  const play = () => {
    const m = anarchyMode()
    useLobby.getState().pick(m)
    void playMode(m, useProfiles.getState().profiles)
  }

  return (
    <button
      className="lobby-rec lobby-an"
      data-sound="open"
      data-track="recommend"
      data-section="recommend"
      data-src="recommend"
      data-kind="own_server"
      data-id={ANARCHY.mode}
      data-pos={0}
      aria-label={t('Играть: {name}', { name: an.fullName })}
      style={{ '--px-img': 'url("' + OBSIDIAN_TILE + '")' } as CSSProperties}
      onClick={play}
      {...hover}
    >
      <img className="lan-hero" src={ANARCHY_HERO} alt="" draggable={false} />
      <span className="an-lava" aria-hidden="true" style={{ '--lava': 'url("' + LAVA_STRIP + '")' } as CSSProperties}>
        <i />
      </span>
      <span className="lan-co">MCRU.ME × Millida</span>
      <span className="lan-title">
        {t('Полная')}
        <br />
        <em>{t('анархия')}</em>
      </span>
      <span className="lan-foot">
        <span className="lan-go">
          <Icon id="i-play" /> {t('Играть')}
        </span>
        {anarchyOnlineShown(online) ? (
          <span className="lan-on">
            <span className="ph-dot" aria-hidden="true"></span>
            {t('{n} играют', { n: fmtN(online) })}
          </span>
        ) : null}
      </span>
      {dots}
    </button>
  )
}

// Discord и Telegram: есть награда — «Вещь за подписку» с картинкой и кнопка в задание магазина
// (владелец 11.10.2026: «мотивация — подпишись, получи»; с 18.12.2026 награда - вещь, не рубины); забрана — просто вход.
const CHAT = {
  discord: { url: DISCORD_INVITE, icon: 'discord' },
  telegram: { url: TELEGRAM_CHAT, icon: 'telegram' },
} as const

// Abroad the Discord slide is the plain invitation the owner asked for: «Join our Discord».
const chatCopy = (kind: 'discord' | 'telegram', market: Market) =>
  kind === 'discord'
    ? market === 'RU'
      ? { what: t('за Discord'), title: t('Войсы и пати'), where: t('в Discord'), go: t('Зайти') }
      : { what: t('за Discord'), title: t('Вступай в наш'), where: 'Discord', go: t('Вступить') }
    : { what: t('за Telegram'), title: t('Новости первыми'), where: t('в Telegram'), go: t('Подписаться') }

function ChatPromo({ kind, reward, item, joined, onTask }: { kind: 'discord' | 'telegram'; reward: number; item: ItemRef | null; joined: boolean; onTask: (kind: 'discord' | 'telegram') => void }) {
  const t = useT()
  const c = CHAT[kind]
  const market = useMarket()
  const ruContent = useMarketOffers('ru-content')
  // Задание на подписку уже выполнено: «Подписаться» звало подписаться второй раз (Максим Руденко, 07.12.2026).
  const copy = joined ? { ...chatCopy(kind, market), go: kind === 'telegram' ? t('Открыть канал') : t('Открыть сервер') } : chatCopy(kind, market)
  const url = kind === 'telegram' ? telegramChat(ruContent) : c.url
  const paid = reward > 0 && (kind !== 'telegram' || ruContent)
  const titleFit = useFitText<HTMLSpanElement>(paid ? '' : copy.title + copy.where)
  const goFit = useFitText<HTMLSpanElement>(paid ? '' : copy.go)
  return (
    <button
      className={'lobby-rec lobby-an lobby-chat is-' + kind + (paid ? ' is-reward' : '')}
      data-sound="open"
      data-track="recommend"
      data-section="recommend"
      data-src="recommend"
      data-kind="chat"
      data-id={kind + (paid ? '_reward' : '')}
      data-pos={0}
      aria-label={paid ? t('Вещь') + ' ' + copy.what : copy.title + ' ' + copy.where}
      onClick={() => (paid ? onTask(kind) : openExt(url))}
    >
      {paid && item?.preview ? <SlideItem className="lch-pile lch-item" art={shopArt(item.code)} fallback={item.preview} /> : null}
      {paid ? null : (
        <span className="lch-logo" aria-hidden="true">
          <PxIcon name={c.icon} />
        </span>
      )}
      {paid ? (
        <span className="lan-title lch-reward">
          <em>{t('Вещь')}</em>
          <small>
            <PxIcon name={c.icon} />
            {copy.what}
          </small>
        </span>
      ) : (
        <span className="lan-title" ref={titleFit}>
          {copy.title}
          <br />
          <em>{copy.where}</em>
        </span>
      )}
      <span className="lan-foot">
        <span className="lan-go" ref={paid ? undefined : goFit}>
          <Icon id={paid ? 'i-gift' : 'i-play'} /> {paid ? t('Забрать') : copy.go}
        </span>
      </span>
    </button>
  )
}

/** После игры: «Позови друга в этот мир» — слайд карусели, как «+300 рубинов за Discord»: заголовок, строка, кнопка, герои справа. */
function HostPromo() {
  const t = useT()
  const go = () => {
    useAfterGame.setState({ open: false })
    openHosting('after_game_host')
  }
  return (
    <button
      className="lobby-rec lobby-an lobby-chat is-invite is-host"
      data-sound="open"
      data-track="after_game_host"
      aria-label={t('Позови друга в этот мир')}
      onClick={go}
    >
      <img className="lan-hero inv-hero" src="/lobby/duo@2x.webp" alt="" draggable={false} />
      <span className="lan-title">
        {t('Позови друга в этот мир')}
      </span>
      <span className="lan-foot">
        <span className="lan-go">
          <Icon id="i-server" /> {t('Свой сервер')}
        </span>
      </span>
    </button>
  )
}

/** «Позови друзей — получи PLUS» (владелец 06.12.2026): всегда в карусели, ведёт в реферальную программу. */
function InvitePromo({ offer }: { offer: InviteOffer | null }) {
  const t = useT()
  const open = () => {
    setScreen('friends')
    pickFriendsTab('invite')
  }
  const stepsFit = useFitText<HTMLSpanElement>(offer ? offer.steps.map((x) => friendsText(x.friends) + daysText(x.days)).join() : '', 8)
  const titleFit = useFitText<HTMLSpanElement>(t('Позови друзей') + t('получи PLUS'))
  return (
    <button
      className="lobby-rec lobby-an lobby-chat is-invite"
      data-sound="open"
      data-track="recommend"
      data-section="recommend"
      data-src="recommend"
      data-kind="promo"
      data-id="invite"
      data-pos={0}
      aria-label={t('Позови друзей — получи PLUS')}
      onClick={open}
    >
      <img className="lan-hero inv-hero" src={INVITE_HERO} alt="" draggable={false} />
      <span className="lan-co inv-steps" ref={stepsFit}>
        {offer
          ? offer.steps.map((x, i) => (
              <span key={x.friends}>
                {i ? ' · ' : ''}
                {friendsText(x.friends)} — <b>{daysText(x.days)}</b>
              </span>
            ))
          : 'Millida PLUS'}
      </span>
      <span className="lan-title" ref={titleFit}>
        {t('Позови друзей')}
        <br />
        <em>{t('получи PLUS')}</em>
      </span>
      <span className="lan-foot">
        <span className="lan-go">
          <Icon id="i-users" /> {t('Позвать')}
        </span>
      </span>
    </button>
  )
}

/** Сборка из каталога (Аркания) во весь баннер: открывает её страницу в «Во что играем». */
function PackPromo({ slug, pack, hover, dots }: { slug: string; pack: PackFace; hover: Hover; dots: ReactNode }) {
  const t = useT()
  const arc = isArcania2(slug, useArcania2Live())
  const open = () => {
    useLobby.setState({ hubTarget: { pack: slug } })
    setScreen('playhub')
  }
  return (
    <button
      className={'lobby-rec lobby-an lobby-pr lobby-pack' + (arc ? ' arc2-skin lobby-arc' : '')}
      data-sound="open"
      data-track="recommend"
      data-section="recommend"
      data-src="recommend"
      data-kind="pack"
      data-id={slug}
      data-pos={0}
      aria-label={t('Открыть: {name}', { name: pack.title })}
      onClick={open}
      {...hover}
    >
      {arc ? (
        <ArcaniaCover className="lpr-art" />
      ) : pack.coverUrl ? (
        <img className="lpr-art" src={pack.coverUrl} alt="" draggable={false} />
      ) : null}
      <span className="pr-co">{arc ? <ArcaniaName /> : pack.title}</span>
      <span className="lan-foot">
        <span className="lan-go">
          <Icon id="i-arrow-r" /> {t('Открыть')}
        </span>
      </span>
      {dots}
      {arc ? <ArcaniaFx /> : null}
    </button>
  )
}

/**
 * PrisonRPG in the anarchy's lobby spot on its turn: the same CTA over the
 * partner's full banner. It is a native game, so pressing it opens its
 * pack page in «Во что играем» instead of joining a server.
 */
function PrisonRecommend({ pack, hover, dots }: { pack: PrisonFace; hover: Hover; dots: ReactNode }) {
  const t = useT()
  const open = () => {
    useLobby.setState({ hubTarget: { pack: PRISON_SLUG } })
    setScreen('playhub')
  }
  return (
    <button
      className="lobby-rec lobby-an lobby-pr"
      data-sound="open"
      data-track="recommend"
      data-section="recommend"
      data-src="recommend"
      data-kind="pack"
      data-id={PRISON_SLUG}
      data-pos={0}
      aria-label={t('Открыть: {name}', { name: pack.title })}
      onClick={open}
      {...hover}
    >
      <img className="lpr-art" src={pack.coverUrl || PRISON_BANNER} alt="" draggable={false} />
      <span className="pr-co">{PRISON_CO}</span>
      <span className="lan-foot">
        <span className="lan-go">
          <Icon id="i-play" /> {t('Играть')}
        </span>
        {anarchyOnlineShown(pack.online) ? (
          <span className="lan-on">
            <span className="ph-dot" aria-hidden="true"></span>
            {t('{n} играют', { n: fmtN(pack.online) })}
          </span>
        ) : null}
      </span>
      {dots}
    </button>
  )
}
