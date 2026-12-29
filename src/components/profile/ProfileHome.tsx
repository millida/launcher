import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { TierMark } from '../TierMark'
import { LegendMark } from '../friends/LegendMark'
import { serverScene } from '../servers/serverScene'
import { catAnchor, CAT_OF } from '../shop/wardrobeLayout'
import { Section } from '../v8/Section'
import { pickFriendsTab } from '../friends/friendsView'
import { Collection } from './Collection'
import { ProfileHero, useProfileLook, type Look } from './ProfileHero'
import { TrophyShelf } from './TrophyShelf'
import type { Got } from './useCollection'
import { formatDate, formatNumber, t, useT } from '../../i18n'
import { api } from '../../lib/api'
import { plural } from '../../lib/format'
import { plinthOf } from '../../motion/plinth/useHeroNumber'
import { friendServer, seenAgo, shownServerName, statusText } from '../../lib/friendStatus'
import { openShopAt } from '../../lib/openShopAt'
import { rarestOf, shareOf, trophiesOf, type Thing } from '../../lib/collection'
import { quickJoin } from '../../lib/joinServer'
import { canonAddr } from '../../lib/serverAddr'
import type { SnapshotServer } from '../../lib/snapshot'
import type { ProfileCard, ProfileTier } from '../../lib/profile'
import { serverName, type FlexServer, type ProfileFlex } from '../../lib/profileFlex'
import { useFriends } from '../../state/friends'
import { rememberServerName } from '../../state/playStats'
import { closeProfile, openPlayerProfile } from '../../state/profileView'
import { toRatingCard } from '../../state/ratingCard'
import { loadLiveRating, useServers, type RatingServer } from '../../state/servers'
import { openServerDetail } from '../../state/serverDetail'
import { buyLook, lookSlotOf, useShopLook } from '../../state/shopLook'
import { useShopPick } from '../../state/shopPick'
import { setScreen, showToast } from '../../state/ui'
import { loadCosmeticCatalog } from '../../lib/gameProfile'
import { quoteWardrobeWhy } from '../../lib/rubies'
import { hoverTry, tryCode } from '../../lib/shopTry'
import { chestOf, openChest } from '../shop/chestOnly'
import '../../screens/friends-stage.css'
import '../../screens/servers-stage.css'
import './profile-home.css'

const SERVERS = 3
const PALS = 6
const DAYS = 14
const DAY_MS = 86_400_000

export interface ProfileFriend { id: string; nick: string; online: boolean; /** Где он сейчас или когда был. */ doing: string }

const CopyWindow = lazy(() => import('../copy/CopyWindow'))
const ShareProfile = lazy(() => import('./ShareProfile').then((m) => ({ default: m.ShareProfile })))

/** Карточка человека: сам, ник, где он сейчас, уровень и что с ним можно сделать. */
function Person({ nick, flex, look, own, number, tier, trying, status, acts }: { nick: string; number: number | null; flex: ProfileFlex; look: Look; own: boolean; /** Вещь под мышью: герой её примеряет. */ trying: string | null; tier: ProfileTier | null; status: ReactNode; acts: ReactNode }) {
  const t = useT()
  const { level, need, progress } = flex.level
  const left = t('{n} XP до {level}-го', { n: formatNumber(need), level: level + 1 })
  return (
    // Колесо над героем листает ряды: сам он на месте.
    <aside className={'pfh-who' + (flex.bare ? ' is-bare' : '')} onWheel={(e) => e.currentTarget.nextElementSibling?.scrollBy({ top: e.deltaY })}>
      <span className="pfh-pane" aria-hidden="true" />
      <ProfileHero nick={nick} look={look} own={own} number={number} trying={trying} />
      <div className="pfh-id">
        <h1 className={nick.length > 12 ? 'is-long' : undefined} title={nick}>
          <bdi>{nick}</bdi>
          {tier ? <TierMark tier={tier} size={28} /> : null}
          <LegendMark nick={nick} size={32} />
        </h1>
        <p className="pfh-status">{status}</p>
        {flex.bare ? null : <div className="pfh-level" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label={t('Уровень {n}', { n: level })} title={left}>
          <b>{level}</b>
          <span>
            <u style={{ width: Math.max(2, progress * 100) + '%' }} />
            <small>{left}</small>
          </span>
          <b className="is-next">{level + 1}</b>
        </div>}
        <div className="pfh-acts">{acts}</div>
      </div>
    </aside>
  )
}

/** Последние две недели столбиками: пустой день — низкая полоска, чтобы ритм читался. */
function Fortnight({ days }: { days: NonNullable<ProfileFlex['days']> }) {
  const t = useT()
  const hours = days.hours.slice(-DAYS)
  const first = Date.parse(days.from) + (days.hours.length - hours.length) * DAY_MS
  const top = Math.max(...hours, 1)
  return (
    <span className="pfh-days" role="img" aria-label={t('Две недели: {n} ч', { n: formatNumber(Math.round(hours.reduce((a, b) => a + b, 0))) })}>
      {hours.map((h, i) => (
        <i key={i} className={h > 0 ? undefined : 'is-off'} style={{ height: h > 0 ? Math.max(14, (h / top) * 100) + '%' : undefined }} title={formatDate(first + i * DAY_MS, { day: 'numeric', month: 'long' }) + ' · ' + t('{h} ч', { h: formatNumber(h, { maximumFractionDigits: 1 }) })} />
      ))}
    </span>
  )
}

/** Часы — главное число, рядом две недели игры; серия дней огоньком. Нулей здесь нет: у новичка ниже стоит, с чего начать. */
function Numbers({ flex }: { flex: ProfileFlex }) {
  const t = useT()
  const hours = Math.floor(flex.hours)
  const days = flex.streak?.cur ?? 0
  const best = flex.streak?.best ?? 0
  if (!hours && !days) return null
  return (
    <div className="pfh-nums">
      {hours ? (
        <div className="pfh-num is-hours">
          <span>
            <b>{formatNumber(hours)}</b>
            <small>{plural(hours, t('час в игре'), t('часа в игре'), t('часов в игре'))}</small>
          </span>
          {flex.days?.hours.slice(-DAYS).some((h) => h > 0) ? <Fortnight days={flex.days} /> : null}
        </div>
      ) : null}
      {days ? (
        <div className="pfh-num is-streak">
          <Icon id="i-flame" />
          <span>
            <b>{formatNumber(days)}</b>
            <small>{plural(days, t('день подряд'), t('дня подряд'), t('дней подряд'))}</small>
          </span>
          {best > days ? <em>{t('рекорд — {n}', { n: formatNumber(best) })}</em> : null}
        </div>
      ) : null}
    </div>
  )
}

/** Вместо нуля — что сделать, чтобы здесь что-то появилось. */
function Start({ icon, text, button, track, run }: { icon: string; text: string; button: string; track: string; run: () => void }) {
  return (
    <div className="pfh-start">
      <Icon id={icon} />
      <b>{text}</b>
      <button type="button" className="btn md primary" data-track={track} onClick={run}>
        {button}
      </button>
    </div>
  )
}

const goShop = (id: string) => {
  closeProfile()
  openShopAt(id)
}
const go = (screen: Parameters<typeof setScreen>[0]) => () => {
  closeProfile()
  setScreen(screen)
}

async function openServer(s: FlexServer) {
  const sv = await api<RatingServer>('/rating/servers/' + encodeURIComponent(s.slug)).catch(() => null)
  if (!sv) return
  closeProfile()
  openServerDetail(toRatingCard(sv, 0))
}

/** Карточка сервера из рейтинга, если лаунчер её знает. */
const cardOf = (s: FlexServer, known: readonly SnapshotServer[]) => known.find((v) => (!!s.slug && v.slug === s.slug) || canonAddr(v.ip) === canonAddr(s.ip))

/**
 * Арт режима сервера: рекламный баннер есть не у всех, а арт — у каждого, тот же, что на экране «Серверы». Три сервера одного
 * режима получили бы одну картинку, поэтому занятую сменяет арт по адресу.
 */
function artsOf(list: readonly FlexServer[], known: readonly SnapshotServer[]): string[] {
  const used = new Set<string>()
  return list.map((s) => {
    const bare = { cat: '', tags: [], slug: s.slug, name: s.name, ip: s.ip }
    const tries = [cardOf(s, known) ?? bare, bare, ...[1, 2, 3].map((n) => ({ ...bare, slug: s.slug + n }))]
    const art = tries.map((x) => serverScene(x).src).find((src) => !used.has(src)) ?? ''
    used.add(art)
    return art
  })
}

function ServerLine({ s, art, known }: { s: FlexServer; art: string; known?: SnapshotServer }) {
  const t = useT()
  const h = Math.max(1, Math.floor(s.hours))
  const name = serverName(s.name)
  const join = () => {
    rememberServerName(s.ip, name)
    void quickJoin(s.ip, name).catch(() => {})
  }
  // Сервера нет в рейтинге — страницы у него тоже нет, нажатие сразу заводит в игру.
  const slug = s.slug || known?.slug
  const open = () => (slug ? void openServer({ ...s, slug }) : join())
  const icon = s.icon || known?.logo
  return (
    <div className="pfh-srv-r" role="button" tabIndex={0} aria-label={name} data-track="profile_server" onClick={open} onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && open()}>
      <span className="pfh-srv-art" style={{ backgroundImage: `url(${art})` }} aria-hidden="true" />
      <span className="pfh-srv-ic">{icon ? <img src={icon} alt="" width={44} height={44} decoding="async" /> : <Icon id="i-server" />}</span>
      <span className="pfh-srv-t">
        <b>{name}</b>
        <small>{formatNumber(h) + ' ' + plural(h, t('час'), t('часа'), t('часов'))}</small>
      </span>
      {s.rank && s.of ? (
        <span className={'pfh-place' + (s.rank <= 3 ? ' is-top' : '')}>
          <b>{t('{n}-й', { n: formatNumber(s.rank) })}</b>
          <small>{t('из {n}', { n: formatNumber(s.of) })}</small>
        </span>
      ) : null}
      <button type="button" className="btn md primary pfh-go" data-track="profile_server_join" onClick={(e) => { e.stopPropagation(); join() }}>
        <Icon id="i-play" flat /> {t('Зайти')}
      </button>
    </div>
  )
}

function Servers({ flex, own }: { flex: ProfileFlex; own: boolean }) {
  const t = useT()
  const known = useServers((x) => x.list)
  const list = useMemo(() => flex.servers.slice(0, SERVERS), [flex])
  const arts = useMemo(() => artsOf(list, known), [list, known])
  // Из счётчика лаунчера сервер приходит без иконки: она есть в рейтинге.
  const blank = !known.length && list.some((s) => !s.icon)
  useEffect(() => {
    if (blank && useServers.getState().status === 'idle') void loadLiveRating()
  }, [blank])
  if (!list.length && !own) return null
  return (
    <Section title={t('Любимые серверы')}>
      {list.length ? (
        <div className="pfh-srv">{list.map((s, i) => <ServerLine key={s.slug || s.ip} s={s} art={arts[i]!} known={cardOf(s, known)} />)}</div>
      ) : (
        <Start icon="i-server" text={t('Зайди на сервер')} button={t('Серверы')} track="profile_start_server" run={go('servers')} />
      )}
    </Section>
  )
}

/** Вещь не продаётся: говорим почему и остаёмся в профиле — в магазине о ней ни слова. */
async function notForSale(code: string) {
  const why = (await quoteWardrobeWhy([code]).catch(() => null))?.why.get(code)
  showToast(why === 'owned' ? t('Уже есть у тебя') : why === 'calendar' ? t('Только в календаре') : t('Снята с продажи'))
}

/** «Хочу»: магазин открыт на её разделе, вещь уже на фигуре, под ней имя, цена и «Купить». Только из сундука — окно сундука. */
const inShop = (x: Thing) =>
  void loadCosmeticCatalog()
    .then((c) => c.items?.find((i) => i.id === x.ref.code))
    .catch(() => undefined)
    .then((sold) => {
      const chest = sold ? chestOf(sold) : null
      if (chest !== null) {
        closeProfile()
        return openChest(chest)
      }
      if (!x.price) return void notForSale(x.ref.code)
      const cat = CAT_OF[x.ref.slot]
      const at = cat ? catAnchor(cat) : 'shop-items'
      goShop(at)
      const slot = lookSlotOf(x.ref.slot, x.ref.name)
      const tried = slot && { slot, item: x.ref, price: x.price, owned: false }
      const price = x.price
      let tries = 0
      // Лента магазина, вставая, сбрасывает примерку: ставим вещь, когда её раздел уже на месте.
      const put = () => {
        if (!document.getElementById(at)) return void (++tries < 40 && window.setTimeout(put, 150))
        const pick = useShopPick.getState()
        pick.release?.()
        hoverTry(tryCode(x.ref))
        if (tried) useShopLook.getState().put(tried)
        pick.set({ id: x.ref.code, name: x.ref.name, rarity: x.ref.rarity, price, owned: false, worn: false, busy: false, onBuy: tried ? () => buyLook([tried]) : undefined })
      }
      window.setTimeout(put, 300)
    })

/** Та же плитка, что на экране «Друзья»: голова, ник, где он. Кто в сети — первым; зайти к нему можно с его страницы. */
function Friends({ friends, own }: { friends: ProfileFriend[]; own: boolean }) {
  const t = useT()
  if (!friends.length && !own) return null
  return (
    <Section title={<>{t('Друзья')} {friends.length ? <em className="fps-count">{formatNumber(friends.length)}</em> : null}</>} onAll={own && friends.length > PALS ? go('friends') : undefined} track="profile_friends">
      {friends.length ? (
        <div className="fps-grid">
          {friends.slice(0, PALS).map((f) => {
            const open = () => openPlayerProfile(f.id, f.nick)
            return (
              <div key={f.id} className={'fps-tile pfh-pal' + (f.online ? '' : ' off')} role="button" tabIndex={0} aria-label={f.nick + (f.doing ? ', ' + f.doing : '')} data-private data-track="profile_friend" onClick={open} onKeyDown={(e) => e.key === 'Enter' && open()}>
                <span className="fps-ava">
                  <Head nick={f.nick} size={48} />
                </span>
                <span className="fps-txt">
                  <b>
                    <bdi>{f.nick}</bdi>
                  </b>
                  <span className={'svp-live' + (f.online ? '' : ' off')}>
                    {f.online ? <i /> : null}
                    <span>{f.doing}</span>
                  </span>
                </span>
              </div>
            )
          })}
          {own ? (
            <button className="fps-tile pfh-call" data-track="profile_call_friend" onClick={() => (pickFriendsTab('invite'), go('friends')())}>
              <span className="fps-ava">
                <Icon id="i-plus" flat />
              </span>
              <span className="fps-txt">
                <b>{t('Позвать друга')}</b>
              </span>
            </button>
          ) : null}
        </div>
      ) : (
        <Start icon="i-users" text={t('Позови друга')} button={t('Позвать')} track="profile_start_friend" run={go('friends')} />
      )}
    </Section>
  )
}

/** Мышь ушла с вещи и тут же пришла на соседнюю — героя между ними не переодеваем. */
const TRY_MS = 90
const BACK_MS = 260
function useTry() {
  const [code, setCode] = useState<string | null>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const set = useCallback((next: string | null) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCode(next), next ? TRY_MS : BACK_MS)
  }, [])
  return [code, set] as const
}

/** Страница игрока: слева он сам, справа числа, трофеи, вся коллекция, серверы и друзья. */
export function ProfileHome({ card, nick, flex, got, own, tier = null, status, acts, friends, pins = [], onPin }: { card: ProfileCard; nick: string; flex: ProfileFlex; /** Его вещи: undefined — ещё едут, null — узнать не вышло. */ got: Got | null | undefined; own: boolean; tier?: ProfileTier | null; status: ReactNode; /** Кнопки под ником; на своей странице им дают «Показать друзьям». */ acts: (share: () => void) => ReactNode; friends: ProfileFriend[]; /** Что закреплено сейчас. */ pins?: readonly string[]; /** Своя страница: закрепить вещь первой или снять. */ onPin?: (codes: string[]) => void }) {
  const t = useT()
  const look = useProfileLook(card, nick, flex, own)
  const [trying, tryOn] = useTry()
  const [share, setShare] = useState(false)
  const [copy, setCopy] = useState<Thing | null>(null)
  const best = got ? rarestOf(got.things) : undefined
  const number = useMemo(() => plinthOf((got?.things ?? []).filter((x) => look.codes?.includes(x.ref.code)).map((x) => x.no)), [got, look.codes])
  const trophies = useMemo(() => trophiesOf(got?.things ?? [], flex), [got, flex])
  const pin = (x: Thing) => {
    const others = pins.filter((c) => c !== x.base && c !== x.ref.code)
    onPin?.(x.pinned ? others : [x.base, ...others])
  }
  return (
    <div className="pfh">
      <Person nick={nick} flex={flex} look={look} own={own} number={number} tier={tier} trying={trying} status={status} acts={acts(() => setShare(true))} />
      <div className="pfh-main">
        <Numbers flex={flex} />
        <TrophyShelf list={trophies} onItem={tryOn} />
        {got ? (
          <Collection
            things={got.things}
            rare={got.rare}
            mine={got.mine}
            own={own}
            empty={<Start icon="i-shirt" text={t('Надень первую вещь')} button={t('Магазин')} track="profile_start_item" run={() => goShop('shop-items')} />}
            onTry={tryOn}
            onWant={inShop}
            onOpen={() => goShop('shop-items-mine')}
            onCopy={setCopy}
            onPin={onPin ? pin : undefined}
          />
        ) : got === undefined ? (
          <div className="pfh-things" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="pfc-wait sk" />)}</div>
        ) : null}
        <Servers flex={flex} own={own} />
        <Friends friends={friends} own={own} />
      </div>
      {copy ? (
        <Suspense fallback={null}>
          <CopyWindow x={copy} players={got?.rare.players ?? 0} own={own} onShare={() => (setCopy(null), setShare(true))} onClose={() => setCopy(null)} />
        </Suspense>
      ) : null}
      {share ? (
        <Suspense fallback={null}>
          <ShareProfile nick={nick} flex={flex} look={look} tier={tier} things={(got?.things ?? []).slice(0, 4).map((x) => x.ref)} total={got?.things.length ?? 0} best={best ? { ref: best.ref, share: shareOf(best.owners, got!.rare.players) } : null} onClose={() => setShare(false)} />
        </Suspense>
      ) : null}
    </div>
  )
}

/** Страница, пока числа грузятся: те же места, ничего не прыгает. */
export function HomeWait() {
  return (
    <div className="pfh" aria-busy="true">
      <div className="pfh-who sk pfh-who-wait" />
      <div className="pfh-main">
        <div className="pfh-nums">
          {[0, 1, 2].map((i) => <div key={i} className="pfh-num sk" />)}
        </div>
        <div className="pfh-srv">
          {[0, 1, 2].map((i) => <div key={i} className="pfh-row-wait sk" />)}
        </div>
      </div>
    </div>
  )
}

/** Друзья игрока: свои — из общего списка (nick = null), чужие — те, что он показывает; '' — пока не спрашивать. */
export function usePals(nick: string | null): ProfileFriend[] {
  const t = useT()
  const mine = useFriends((s) => s.friends)
  const [theirs, setTheirs] = useState<ProfileFriend[]>([])
  useEffect(() => {
    setTheirs([])
    if (!nick) return
    let alive = true
    void api<{ items?: { id: string; nickname: string | null; online: boolean; playingOn?: string | null }[] }>('/users/public/' + encodeURIComponent(nick) + '/friends?limit=12')
      .then((r) => alive && setTheirs((r.items ?? []).flatMap((f) => (f.nickname ? [{ id: f.id, nick: f.nickname, online: f.online, doing: f.playingOn ? t('Играет · {where}', { where: f.playingOn }) : f.online ? t('В сети') : '' }] : []))), () => {})
    return () => {
      alive = false
    }
  }, [nick])
  return useMemo(
    () => (nick === null ? mine.flatMap((f) => (f.nickname ? [{ id: f.userId, nick: f.nickname, online: !!f.online, doing: f.online ? f.room?.name || (f.playing ? shownServerName(f.serverName, friendServer(f)) || f.build || statusText(f) : statusText(f)) : seenAgo(f.lastSeen) || statusText(f) }] : [])) : theirs).slice().sort((a, b) => Number(b.online) - Number(a.online)),
    [nick, mine, theirs],
  )
}
