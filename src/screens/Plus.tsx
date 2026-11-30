import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import '../styles/pixel/plus.css'
import { Icon } from '../components/Icon'
import { intlTag, t, useT } from '../i18n'
import { plural } from '../lib/format'
import { Ruby } from '../components/Ruby'
import { Shard } from '../components/shop/parts'
import { ChestLive } from '../components/daily/ChestLive'
import { Milli } from '../components/milli/Milli'
import { daysWord } from '../components/daily/track'
import { useSeasonTotals } from '../components/daily/passTotals'
import { chestCount } from '../components/daily/plusPass'
import { api, hasMillidaAccount } from '../lib/api'
import { loadPlusEconomy, loadRules, type PlusEconomy, type Rules } from '../lib/rubies'
import { plusPrice, rubyPackPrice, useMoney, worthPrice } from '../lib/useMoney'
import { loadCosmeticCatalog } from '../lib/gameProfile'
import { getAccount, isMillidaKind, useAccounts } from '../state/accounts'
import { useGameNick } from '../state/gameNick'
import { useDaily } from '../state/daily'
import { useUi } from '../state/ui'
import { onRealtime } from '../lib/realtime'
import { liveInterval } from '../lib/liveInterval'
import { showLogin } from '../lib/session'
import { openProductGift } from '../components/shop/giftPick'
import { GiftPickerHost } from '../components/shop/giftPickerHost'
import { BadgeGlyph } from '../components/premium/StatusCompare'
import { useFestive } from '../lib/festiveStore'

/**
 * Экран Millida PLUS в лаунчере. Пересобран 30.09.2026 вместе с
 * millida.net/plus: то же содержание и тот же порядок глав, что у лендинга,
 * а лендинг повторяет /launcher (приказ владельца «возьми лендинг лаунчера
 * целиком»):
 *   первый экран (золотой воин с копьём, чипы) → рубины → Милли → сундуки и
 *   целые вещи → значок PLUS в игре → как это работает → без PLUS / с PLUS →
 *   оформить или за друзей → вопросы.
 * Сетка «вторая строка наград» снята («никому не интересно») — сразу итог.
 *
 * Всё обещанное выдаёт служба: строка PLUS — track.ts (копия SEASON_TRACK),
 * осколки ×1,5 и потолок 150 — economy.catalog.ts, шанс целой вещи и пакеты
 * рубинов — живые из /rubies/rules, лимиты Милли и что она кладёт в сборку —
 * живые из /catalog/milli/limits, значок — launcher-cosmetics.service.ts и
 * картинка мода badge_plus.png, дни за друзей — friend-referral.rules.ts.
 * Оплата — тот же путь, что у кнопки в магазине (state/daily.ts, startPlus).
 */

const SHARD_BOOST = '1,5'
const SHARD_LIMIT = 100
const SHARD_LIMIT_PLUS = 150
const LOOT = ['FIRE_WINGS_REMASTER', 'AXOLOTL', 'CHERRY_BLOSSOM_PARTICLES', 'NITRO_GEM']
const SHOP_SLOTS = ['WINGS', 'PET', 'EFFECT', 'BACK', 'HAT']
const REFERRAL = [
  { friends: 1, days: 3 },
  { friends: 5, days: 14 },
  { friends: 10, days: 30 },
]
const REFERRAL_NOTE = () => REFERRAL.map((r) => t('{friends} — {days} дн.', { friends: r.friends, days: r.days })).join(' · ')
const EXTRA_LABEL = (): Record<string, string> => ({
  shaders: t('Шейдеры'),
  resourcepacks: t('Ресурспаки'),
  maps: t('Карты'),
  seeds: t('Сиды'),
  skins: t('Скины'),
  server: t('На сервер'),
})
/* Режим «думает дольше и проверяет» делает соседняя ветка: карточка встанет
   сама, когда служба отдаст его в plusModes. */
const DEEP_MODES = ['deep', 'thorough', 'think', 'thinking', 'enhanced', 'pro']
const PROMPTS = () => [t('Хоррор с зомби на 1.20.1'), t('Техно и заводы'), t('Уютная ферма с едой'), t('Магия и данжи')]
const OTHERS = ['Kirill_2011', 'dasha_mc', 'Nagibator', 'xX_Pro_Xx', 'SanyaCraft']
const API = 'https://api.millida.net/v2'

const n = (v: number) => v.toLocaleString(intlTag())

interface MilliLimits {
  free: { day: number; month: number }
  plus: { day: number; month: number }
  plusExtras?: string[]
  plusModes?: string[]
}
interface Stats {
  downloads: number
  online?: number
}
interface ShopItem {
  id: string
  name: string
  preview: string
  price: number
}

/** Значок PLUS у ника. С 01.12 по 20.01 — золотая снежинка, как в моде (ТЗ нового года, раздел 3). */
function Badge({ size = 16 }: { size?: number }) {
  const snow = useFestive((s) => s.season !== null)
  if (snow)
    return (
      <span className="lp-mc-badge" role="img" aria-label="PLUS">
        <BadgeGlyph plus size={size} />
      </span>
    )
  return <img className="lp-mc-badge" src="/plus/badge-plus.png" alt="PLUS" width={size} height={size} draggable={false} />
}

function Em({ text }: { text: string }) {
  const m = /^(.*)\[(.+)\](.*)$/.exec(text)
  if (!m) return <>{text}</>
  return (
    <>
      {m[1]}
      <em>{m[2]}</em>
      {m[3]}
    </>
  )
}

function Block({ title, sub, children, foot, dark }: { title: ReactNode; sub?: ReactNode; children: ReactNode; foot?: ReactNode; dark?: boolean }) {
  return (
    <div className={'card lp-block' + (dark ? ' is-dark' : '')}>
      <div className="lp-head">
        <h2>{title}</h2>
        {sub ? <span>{sub}</span> : null}
      </div>
      {children}
      {foot ? <div className="lp-foot">{foot}</div> : null}
    </div>
  )
}

export function Plus({ on }: { on: boolean }) {
  const t = useT()
  useMoney()
  const [plus, setPlus] = useState<PlusEconomy | null>(null)
  const [rules, setRules] = useState<Rules | null>(null)
  const [milli, setMilli] = useState<MilliLimits | null>(null)
  const [loot, setLoot] = useState<{ id: string; name: string; preview: string }[]>([])
  const [shop, setShop] = useState<ShopItem[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [prompt, setPrompt] = useState(0)
  const [hold, setHold] = useState(false)
  const season = useSeasonTotals(rules?.season)
  const snow = useFestive((s) => s.season !== null)
  const days = { days: daysWord(season.days), n: season.days }
  const freeChests = chestCount(season.free)
  const plusChests = chestCount(season.plus)
  const maxRubies = useRef(season.plus.rubies)
  maxRubies.current = season.plus.rubies
  const busy = useDaily((s) => s.busy)
  const pay = useDaily((s) => s.pay)
  const stripeOffered = useDaily((s) => !!s.plus?.checkoutOptions?.includes('stripe'))
  useAccounts()
  const acc = getAccount()
  const gameName = useGameNick((s) => s.name)
  const nick = acc && isMillidaKind(acc.kind) && gameName ? gameName : acc ? acc.nick : ''
  const mine = /^[A-Za-z0-9_]{1,16}$/.test(nick) ? nick : ''
  const shown = mine || 'PixelKate'

  useEffect(() => {
    if (!on) return
    let alive = true
    loadRules()
      .then((r) => alive && setRules(r))
      .catch(() => undefined)
    api<MilliLimits>('/catalog/milli/limits')
      .then((m) => alive && m?.plus?.day && setMilli(m))
      .catch(() => undefined)
    api<Stats>('/launcher/stats')
      .then((s) => alive && typeof s?.downloads === 'number' && setStats(s))
      .catch(() => undefined)
    loadCosmeticCatalog()
      .then((c) => {
        if (!alive) return
        const by = new Map<string, (typeof c.items)[number]>()
        const slots = new Map<string, ShopItem[]>()
        for (const i of c.items) {
          const base = (i as { baseId?: string }).baseId || i.id
          if (i.channel !== 'SHOP' || i.staffOnly || !i.preview) continue
          if (!by.has(base)) by.set(base, i)
          const price = i.priceRubies
          if (typeof price === 'number' && price > 350 && price <= maxRubies.current && SHOP_SLOTS.includes(i.slot) && !i.name.startsWith('(')) {
            const list = slots.get(i.slot) || []
            if (!list.some((x) => x.id === base)) list.push({ id: base, name: i.name, preview: i.preview, price })
            slots.set(i.slot, list)
          }
        }
        setLoot(LOOT.map((id) => by.get(id)).filter((i): i is NonNullable<typeof i> => !!i).map((i) => ({ id: i.id, name: i.name, preview: i.preview! })))
        const mixed: ShopItem[] = []
        for (let k = 0; mixed.length < 16; k += 1) {
          const round = SHOP_SLOTS.map((s) => slots.get(s)?.[k]).filter((x): x is ShopItem => !!x)
          if (!round.length) break
          mixed.push(...round)
        }
        setShop(mixed.slice(0, 16))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [on])

  useEffect(() => {
    if (!on || !hasMillidaAccount()) return
    const load = () => void loadPlusEconomy().then(setPlus).catch(() => setPlus(null))
    load()
    return onRealtime('account', load)
  }, [on])

  useEffect(() => {
    if (!on || hold || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    return liveInterval(() => setPrompt((v) => (v + 1) % PROMPTS().length), 2800)
  }, [on, hold])

  const price = plus?.priceKopecks || (rules?.packs as { plus?: { priceKopecks?: number } } | undefined)?.plus?.priceKopecks || 0
  const small = useMemo(() => [...(rules?.packs.items || [])].sort((a, b) => a.kopecks - b.kopecks)[0], [rules])
  const smallPrice = small ? rubyPackPrice(small.code, small.kopecks) : null
  const rate = rules?.packs.rubiesPerRuble || 0
  const whole = useMemo(() => {
    const pct = (rules?.chests.items || []).map((c) => c.wholePayerPct || 0).filter((v) => v > 0)
    if (!pct.length) return ''
    const lo = Math.min(...pct)
    const hi = Math.max(...pct)
    return lo === hi ? lo + ' %' : lo + '–' + hi + ' %'
  }, [rules])
  const extras = (milli?.plusExtras || []).filter((k) => EXTRA_LABEL()[k])
  const packExtras = extras.filter((k) => k !== 'server')
  const deep = (milli?.plusModes || []).some((m) => DEEP_MODES.includes(m.toLowerCase()))
  const active = !!plus?.active
  const until = plus?.paidUntil
    ? new Date(plus.paidUntil).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })
    : ''
  const buy = (tier: 'PLUS' | 'DIAMOND' = 'PLUS') => void useDaily.getState().startPlus(tier)
  const gift = (tier: 'PLUS' | 'DIAMOND') => {
    if (!hasMillidaAccount()) return showLogin()
    openProductGift(tier === 'DIAMOND' ? t('PLUS Diamond на месяц') : t('PLUS на месяц'), { kind: 'PLUS', product: tier })
  }
  const waiting = !!pay && Date.now() - pay.at < 15 * 60_000

  const cta = active ? (
    <span className="lp-active">
      <Icon id="i-check" />
      {plus?.canceled ? t('PLUS до {date} · без продления', { date: until }) : t('PLUS активен до {date}', { date: until })}
    </span>
  ) : (
    <button className="btn lg primary lp-cta" disabled={busy === 'plus'} data-track={waiting ? 'plus_open_payment' : 'plus_subscribe'} onClick={() => buy('PLUS')}>
      <Icon id="i-crown" />
      {waiting ? t('Открыть оплату') : t('Оформить PLUS')}
    </button>
  )

  const chips: { art: ReactNode; title: string; sub: string }[] = [
    { art: <Ruby size={34} />, title: t('{n} рубинов', { n: n(season.plus.rubies) }), sub: t('За {days} входа', days) },
    { art: <ChestLive ready={false} tier="LEGEND" size={34} />, title: plural(plusChests, t('{n} сундук', { n: plusChests }), t('{n} сундука', { n: plusChests }), t('{n} сундуков', { n: plusChests })), sub: t('Легендарный — в конце') },
    ...(milli ? [{ art: <Milli size={34} />, title: t('Милли: {n} в день', { n: milli.plus.day }), sub: t('Вместо {n}', { n: milli.free.day }) }] : []),
    { art: <Shard size={30} />, title: t('Осколки ×{n}', { n: SHARD_BOOST }), sub: t('{limit} в день вместо {base}', { limit: SHARD_LIMIT_PLUS, base: SHARD_LIMIT }) },
    ...(whole && loot[0] ? [{ art: <img src={loot[0].preview} alt="" draggable={false} />, title: t('Целая вещь'), sub: t('{chance} из сундука', { chance: whole }) }] : []),
    { art: snow ? <BadgeGlyph plus size={34} /> : <img src="/plus/badge-plus.png" alt="" draggable={false} className="px" />, title: t('Значок PLUS'), sub: t('В табе и над головой') },
  ].slice(0, 6)

  const cmp: [string, string, string, boolean][] = [
    [t('Рубины за {days}', days), n(season.free.rubies), n(season.free.rubies + season.plus.rubies), true],
    [t('Сундуки за {days}', days), String(freeChests), String(freeChests + plusChests), true],
    ...(whole ? [[t('Целая вещь из сундука'), t('Нет'), whole, false] as [string, string, string, boolean]] : []),
    [t('Осколки в день'), String(SHARD_LIMIT), SHARD_LIMIT_PLUS + ', ×' + SHARD_BOOST, true],
    ...(milli ? [[t('Милли в день'), String(milli.free.day), String(milli.plus.day), true] as [string, string, string, boolean]] : []),
    ...(packExtras.length ? [[t('Шейдеры и карты от Милли'), t('Нет'), t('Да'), false] as [string, string, string, boolean]] : []),
    ...(extras.includes('server') ? [[t('Сборка на сервер'), t('Нет'), t('Да'), false] as [string, string, string, boolean]] : []),
    [t('Значок PLUS'), t('Нет'), t('Да'), false],
  ]

  return (
    <section className={'screen lp' + (on ? ' on' : '')} id="s-plus">
      {/* Первый экран */}
      <div className="lp-hero">
        <span className="lp-hero-grid" aria-hidden="true" />
        <div className="lp-hero-head">
          <span className="lp-eyebrow">{t('Подписка Millida')}</span>
          <h1>
            Millida <em>PLUS</em>
          </h1>
          {price && plusPrice('PLUS') ? <p>{t('{price} / 28 дней · отмена в любой день', { price: plusPrice('PLUS') ?? '' })}</p> : <span className="skel lp-price-skel" aria-hidden="true" />}
          <div className="lp-hero-cta">{cta}</div>
          {waiting && !active ? <small className="lp-note">{t('Ждём оплату в браузере')}</small> : null}
        </div>
        <div className="lp-stage">
          <div className="lp-chips is-left">
            {chips.slice(0, 3).map((c) => (
              <span key={c.title} className="lp-chip">
                <span className="lp-chip-art">{c.art}</span>
                <span>
                  <b>{c.title}</b>
                  <i>{c.sub}</i>
                </span>
              </span>
            ))}
          </div>
          <div className="lp-rig">
            <span className="lp-rig-light" aria-hidden="true" />
            <img src="/plus/hero-gold.webp" alt={t('Игрок в золотой броне с копьём')} draggable={false} />
          </div>
          <div className="lp-chips is-right">
            {chips.slice(3).map((c) => (
              <span key={c.title} className="lp-chip">
                <span className="lp-chip-art">{c.art}</span>
                <span>
                  <b>{c.title}</b>
                  <i>{c.sub}</i>
                </span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Рубины */}
      <Block
        title={
          <Em text={t('[{n}] рубинов в месяц', { n: n(season.plus.rubies) })} />
        }
        sub={small && smallPrice ? t('«{title}» за {price} — {n}', { title: small.title, price: smallPrice, n: n(small.rubies) }) : undefined}
      >
        <div className="lp-ruby-row">
          <div>
            <Ruby size={34} />
            <b className="is-gold">{n(season.plus.rubies)}</b>
            <small>{t('за {days} входа', days)}</small>
          </div>
          {rate && worthPrice(Math.round(season.plus.rubies / rate) * 100) ? (
            <div>
              <b>{worthPrice(Math.round(season.plus.rubies / rate) * 100)}</b>
              <small>{t('по цене магазина')}</small>
            </div>
          ) : null}
          <div>
            <b>+{n(season.free.rubies)}</b>
            <small>{t('бесплатная строка остаётся')}</small>
          </div>
        </div>
        {shop.length ? (
          <div className="lp-shop">
            {shop.map((s) => (
              <div key={s.id} className="lp-shop-item">
                <img src={s.preview} alt="" draggable={false} loading="lazy" />
                <span className="lp-shop-name">{s.name}</span>
                <span className="lp-shop-price">
                  <Ruby size={14} />
                  {n(s.price)}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </Block>

      {/* Милли */}
      {milli ? (
        <Block
          title={
            <Em text={t('Милли собирает [больше]')} />
          }
          sub={t('ИИ-сборщик в каталоге и на сайте')}
        >
          <div className="lp-ai-wrap">
            <div className="lp-aib">
              <div className="lp-aib-head">
                <Milli size={64} mode="talk" />
                <div>
                  <b>{t('Милли с PLUS')}</b>
                  <i>{t('Опиши, во что хочешь играть')}</i>
                </div>
              </div>
              <div className="lp-aib-field" aria-live="polite">
                <span>{PROMPTS()[prompt]}</span>
                <span className="lp-aib-go">{t('Собрать')}</span>
              </div>
              <div className="lp-aib-chips">
                {PROMPTS().map((p, i) => (
                  <button
                    key={p}
                    className={'lp-aib-chip' + (i === prompt ? ' on' : '')}
                    aria-pressed={i === prompt}
                    onClick={() => {
                      setHold(true)
                      setPrompt(i)
                    }}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div className="lp-aiex">
              <div className="lp-aiex-card is-on">
                <b>
                  {plural(milli.plus.day, t('{n} запрос в день', { n: milli.plus.day }), t('{n} запроса в день', { n: milli.plus.day }), t('{n} запросов в день', { n: milli.plus.day }))}
                </b>
                <div className="lp-bars">
                  <span style={{ '--w': Math.max(4, (milli.free.day / milli.plus.day) * 100) + '%' } as CSSProperties}>
                    <i>{t('Без PLUS')}</i>
                    <em>{milli.free.day}</em>
                  </span>
                  <span className="is-plus" style={{ '--w': '100%' } as CSSProperties}>
                    <i>PLUS</i>
                    <em>{milli.plus.day}</em>
                  </span>
                </div>
                <small>
                  <strong>{t('{n} в месяц', { n: n(milli.plus.month) })}</strong> · {t('без PLUS — {n}', { n: milli.free.month })}
                </small>
              </div>
              {packExtras.length ? (
                <div className="lp-aiex-card">
                  <b>{t('В сборке не только моды')}</b>
                  <div className="lp-kinds">
                    {packExtras.map((k) => (
                      <span key={k}>{EXTRA_LABEL()[k]}</span>
                    ))}
                  </div>
                </div>
              ) : null}
              {extras.includes('server') ? (
                <div className="lp-aiex-card">
                  <b>{t('Сборка на сервер')}</b>
                  <small>
                    <strong>{t('Одной кнопкой')}</strong> · {t('на Millida Hosting')}
                  </small>
                </div>
              ) : null}
              {deep ? (
                <div className="lp-aiex-card">
                  <b>{t('Думает дольше')}</b>
                  <small>
                    <strong>{t('Проверяет сборку')}</strong> · {t('перед тем как отдать')}
                  </small>
                </div>
              ) : null}
            </div>
          </div>
        </Block>
      ) : null}

      {/* Сундуки */}
      <Block
        title={
          <Em text={t('Сундуки и [целые вещи]')} />
        }
        foot={cta}
      >
        <div className="lp-cards">
          <div className="lp-cardx">
            <div className="lp-cardx-art">
              <ChestLive ready={false} tier="RARE" size={64} />
              <ChestLive ready={false} tier="LEGEND" size={100} />
              <ChestLive ready={false} tier="EPIC" size={64} />
            </div>
            <b>
              {plural(plusChests, t('{n} сундук', { n: plusChests }), t('{n} сундука', { n: plusChests }), t('{n} сундуков', { n: plusChests }))}
            </b>
            <small>
              {t('{rare} редких · {epic} эпических · {legend} легендарный', { rare: season.plus.chests.RARE ?? 0, epic: season.plus.chests.EPIC ?? 0, legend: season.plus.chests.LEGEND ?? 0 })}
            </small>
          </div>
          {whole ? (
            <div className="lp-cardx">
              <div className="lp-cardx-art lp-loot">
                {loot.map((l) => (
                  <img key={l.id} src={l.preview} alt={l.name} draggable={false} />
                ))}
              </div>
              <b>{t('Целая вещь {chance}', { chance: whole })}</b>
              <small>{t('Без PLUS — только фрагменты')}</small>
            </div>
          ) : null}
          <div className="lp-cardx">
            <div className="lp-cardx-art">
              <Shard size={72} />
              <strong className="lp-x">×{SHARD_BOOST}</strong>
            </div>
            <b>{t('Осколки ×{n}', { n: SHARD_BOOST })}</b>
            <small>
              {t('{limit} в день вместо {base}', { limit: SHARD_LIMIT_PLUS, base: SHARD_LIMIT })}
            </small>
          </div>
        </div>
      </Block>

      {/* Значок в игре */}
      <Block
        title={
          <Em text={t('Значок PLUS [в игре]')} />
        }
        sub={t('так тебя видят на сервере')}
      >
        <div className="lp-mc">
          <img className="lp-mc-bg" src="/plus/scene.webp" alt="" draggable={false} />
          <span className="lp-mc-shade" aria-hidden="true" />
          <div className="lp-mc-tab">
            {[OTHERS[0]!, shown, ...OTHERS.slice(1)].map((p) => (
              <div key={p} className={'lp-mc-row' + (p === shown ? ' is-you' : '')}>
                <img className="lp-mc-head" src={API + '/heads/avatar/' + encodeURIComponent(p) + '?size=32'} alt="" draggable={false} />
                <span className="lp-mc-name">
                  {p === shown ? <Badge /> : null}
                  {p}
                </span>
                <span className="lp-mc-ping" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            ))}
          </div>
          {['dasha_mc', 'Nagibator'].map((p, i) => (
            <div key={p} className={'lp-mc-fig is-other ' + (i === 0 ? 'is-left' : 'is-right')} aria-hidden="true">
              {i === 0 ? <span className="lp-mc-note">{t('Все остальные')}</span> : null}
              <span className="lp-mc-plate">{p}</span>
              <img className="lp-mc-body" src={API + '/heads/body3d/' + encodeURIComponent(p) + '.webp?size=256'} alt="" draggable={false} />
            </div>
          ))}
          <div className="lp-mc-fig is-you">
            <span className="lp-mc-light" aria-hidden="true" />
            <span className="lp-mc-note is-gold">{mine ? t('Это ты') : t('Так выглядит твой ник')}</span>
            <span className="lp-mc-plate">
              <Badge size={20} />
              {shown}
            </span>
            <img key={shown} className="lp-mc-body" src={API + '/heads/body3d/' + encodeURIComponent(shown) + '.webp?size=384'} alt={t('Скин игрока {nick}', { nick: shown })} draggable={false} />
          </div>
        </div>
        <div className="lp-where">
          <span>
            <Badge size={16} />{t('В табе')}
          </span>
          <span>{t('Над головой')}</span>
          <span>{t('В профиле на millida.net')}</span>
          {stats ? <span>{t('Видят {n} скачавших лаунчер', { n: n(stats.downloads) })}</span> : null}
        </div>
      </Block>

      {/* Как это работает */}
      <Block
        title={
          <Em text={t('Как это [работает]')} />
        }
      >
        <div className="lp-path">
          {[
            [t('Оформи PLUS'), price && plusPrice('PLUS') ? t('{price} / 28 дней', { price: plusPrice('PLUS') ?? '' }) : t('Раз в 28 дней')],
            [t('Заходи в лаунчер'), t('Клетка наград за день')],
            [t('Забирай'), t('Рубины, сундуки, осколки')],
          ].map(([title, s], i, all) => (
            <Fragment key={title}>
              <div className="lp-path-card">
                <span>{i + 1}</span>
                <b>{title}</b>
                <small>{s}</small>
              </div>
              {i < all.length - 1 ? <Icon id="i-chev-r" /> : null}
            </Fragment>
          ))}
        </div>
        <div className="lp-foot-note">{t('Отмена в профиле — оплаченные дни остаются')}</div>
      </Block>

      {/* Сравнение */}
      <Block
        title={
          <Em text={t('Без PLUS и [с PLUS]')} />
        }
        sub={t('бесплатная строка остаётся у всех')}
      >
        <div className="lp-cmp" role="table">
          <div className="lp-cmp-row is-head" role="row">
            <span role="columnheader" />
            <span role="columnheader">{t('Бесплатно')}</span>
            <span role="columnheader">
              <em className="lp-cmp-plus">
                <Icon id="i-crown" />
                PLUS
              </em>
            </span>
          </div>
          {cmp.map(([label, free, pls, partial]) => (
            <div key={label} className="lp-cmp-row" role="row">
              <span role="rowheader">{label}</span>
              <span role="cell" className={partial ? 'is-part' : 'is-no'}>
                {free}
              </span>
              <span role="cell" className="is-yes">
                {pls}
              </span>
            </div>
          ))}
        </div>
      </Block>

      {/* Оформить */}
      <Block
        title={
          <Em text={t('Оформить [PLUS]')} />
        }
        sub={t('или получить за друзей')}
      >
        <div className="lp-buy">
          {(['PLUS', 'DIAMOND'] as const).map((tier) => (
            <div key={tier} className={'lp-buy-card' + (tier === 'PLUS' ? ' is-main' : ' is-diamond')}>
              <div>
                <b>{tier === 'PLUS' ? 'PLUS' : 'PLUS Diamond'}</b>
                <strong className="lp-buy-price">{t('{price} / 28 дней', { price: plusPrice(tier) ?? '' })}</strong>
                {tier === 'DIAMOND' ? <small>{t('Награды за все оплаченные дни — сразу')}</small> : <small>{t('Награды каждый день')}</small>}
              </div>
              {active ? (
                cta
              ) : (
                <button
                  className={'btn lg lp-cta' + (tier === 'PLUS' ? ' primary' : '')}
                  disabled={busy === 'plus'}
                  data-track={'plus_subscribe_' + tier.toLowerCase()}
                  onClick={() => buy(tier)}
                >
                  <Icon id="i-crown" />
                  {waiting ? t('Открыть оплату') : t('Оформить')}
                </button>
              )}
              {!active && stripeOffered ? (
                <button
                  className="btn sm ghost"
                  disabled={busy === 'plus'}
                  data-track={'plus_subscribe_stripe_' + tier.toLowerCase()}
                  onClick={() => void useDaily.getState().startPlus(tier, 'stripe')}
                >
                  {t('Зарубежной картой')}
                </button>
              ) : null}
              <button className="btn lg" data-track={'plus_gift_' + tier.toLowerCase()} onClick={() => gift(tier)}>
                <Icon id="i-gift" />
                {t('Подарить')}
              </button>
            </div>
          ))}
          <div className="lp-buy-card">
            <div>
              <b>{t('За друзей')}</b>
              <small>{REFERRAL_NOTE()}</small>
            </div>
            <button className="btn lg" data-track="plus_invite" onClick={() => useUi.getState().setScreen('friends')}>
              <Icon id="i-users" />
              {t('Пригласить')}
            </button>
          </div>
        </div>
      </Block>

      {/* Вопросы */}
      <Block
        title={
          <Em text={t('Частые [вопросы]')} />
        }
      >
        <div className="lp-faq">
          {[
            [t('Сколько стоит?'), t('{price} за 28 дней. Автопродление выключается на millida.net в профиле, оплаченные дни остаются.', { price: plusPrice('PLUS') ?? '' })],
            [t('Как приходят рубины и сундуки?'), t('Каждый день входа открывает клетку наград в бонусе за вход: за {days} это {rubies} рубинов и {chests} сундуков сверх бесплатных. Сундуки ждут в «Моих сундуках».', { rubies: n(season.plus.rubies), chests: plusChests, ...days })],
            [t('Что, если пропустить день?'), t('Клетка открывается за день входа, пропуск клетку не добавляет. Забранное остаётся.')],
            ...(milli
              ? [[t('Что даёт PLUS в Милли?'), t('{day} запросов в день и {month} в месяц вместо {freeDay} и {freeMonth}. Милли кладёт в сборку шейдеры, ресурспаки и карты и ставит её на сервер одной кнопкой.', { day: milli.plus.day, month: n(milli.plus.month), freeDay: milli.free.day, freeMonth: milli.free.month })]]
              : []),
            [t('Можно получить бесплатно?'), t('Да, за друзей: первый приглашённый — 3 дня PLUS, пять друзей — ещё 14 дней, десять — 30. Друг засчитывается после двух часов игры.')],
            [t('Что остаётся после отмены?'), t('Рубины, сундуки, фрагменты и вещи, которые ты забрал. Гаснут клетки PLUS, осколки ×1,5, лимиты Милли и значок.')],
          ].map(([q, a]) => (
            <details key={q} name="lp-faq" className="lp-faq-item">
              <summary>
                {q}
                <Icon id="i-chev-d" />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </Block>
      {on ? <GiftPickerHost /> : null}
    </section>
  )
}
