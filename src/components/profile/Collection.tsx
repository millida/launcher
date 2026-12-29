import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { ItemPic } from '../ItemPic'
import { Ruby } from '../Ruby'
import { CardBtn, ShopItemCard } from '../shop/ShopItemCard'
import { CAT_OF, ITEM_CATEGORIES, type Cat } from '../shop/wardrobeLayout'
import { Section } from '../v8/Section'
import { formatNumber, useT } from '../../i18n'
import { CopyNo, WearBar } from '../copy/CopyMark'
import { wearText } from '../../lib/copy'
import { FIRST, FIRST_GOLD, shareOf, topOf, worthOf, type Rarities, type Thing } from '../../lib/collection'

const BIG = 4
/** Столько мелких клеток за раз: дальше — когда до них долистали. */
const STEP = 36
/** Меньше этого вещей искать среди них нечего. */
const FILTER_FROM = 9
/** В мелкой клетке — картинкой: десятки живых танцев и искр разом страница не потянет. */
const MOVING = new Set(['EMOTE', 'EFFECT'])

type Pick = Cat | 'all' | 'new' | 'same'

/** «0,001 % игроков», в мелкой клетке — одно число. Служба не сказала — ничего. */
function useShare(players: number) {
  const t = useT()
  return (owners: number, long: boolean): string => {
    const p = shareOf(owners, players)
    return p ? (long ? t('{p} игроков', { p }) : p) : ''
  }
}

/** У вещи с износом номер вечный и показан всегда, у остальных — только первая сотня. */
function No({ n, copy }: { n: number; copy: boolean }) {
  if (n && copy) return <CopyNo n={n} />
  if (!n || n > FIRST) return null
  return <span className={'pfc-no' + (n <= FIRST_GOLD ? ' is-gold' : '')}>№ {formatNumber(n)}</span>
}

/**
 * Все вещи игрока: первый ряд крупно — закреплённые и самые редкие, ниже остальные мелкими клетками. Навёл — вещь
 * примеряет герой слева. На чужой странице видно, чего у тебя ещё нет.
 */
export function Collection({ things, rare, mine, own, empty, onTry, onWant, onOpen, onCopy, onPin }: { /** Окно экземпляра: у вещи есть номер и износ. */ onCopy: (t: Thing) => void; things: Thing[]; rare: Rarities; /** Мои коды: с кем сравниваем. null — страница своя или я без аккаунта. */ mine: ReadonlySet<string> | null; own: boolean; empty: ReactNode; onTry: (code: string | null) => void; onWant: (t: Thing) => void; onOpen: () => void; onPin?: (t: Thing) => void }) {
  const t = useT()
  const [pick, setPick] = useState<Pick>('all')
  const [shown, setShown] = useState(STEP)
  const share = useShare(rare.players)
  const top = topOf(things.length, rare)
  const worth = worthOf(things)
  const fresh = (x: Thing) => !!mine && !mine.has(x.ref.code)
  const news = mine ? things.filter(fresh).length : 0
  const same = things.length - news
  const cats = useMemo(() => {
    const n = new Map<Cat, number>()
    for (const x of things) if (CAT_OF[x.ref.slot]) n.set(CAT_OF[x.ref.slot]!, (n.get(CAT_OF[x.ref.slot]!) ?? 0) + 1)
    return ITEM_CATEGORIES.filter((c) => n.has(c.id)).map((c) => ({ ...c, n: n.get(c.id)! }))
  }, [things])
  const list = things.filter((x) => (pick === 'all' ? true : pick === 'new' ? fresh(x) : pick === 'same' ? !fresh(x) : CAT_OF[x.ref.slot] === pick))
  const big = list.slice(0, BIG)
  const rest = list.slice(BIG, BIG + shown)
  const more = list.length > BIG + shown
  const end = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!more || !end.current) return
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setShown((n) => n + STEP), { rootMargin: '400px' })
    o.observe(end.current)
    return () => o.disconnect()
  }, [more, shown])
  const choose = (p: Pick) => {
    setPick((was) => (was === p ? 'all' : p))
    setShown(STEP)
  }
  if (!things.length) return own ? <Section title={t('Коллекция')}>{empty}</Section> : null

  const tryOn = (x: Thing) => ({ onEnter: () => onTry(x.ref.code), onLeave: () => onTry(null) })
  const can = (x: Thing) => fresh(x) && !x.gone && x.price > 0
  const pin = (x: Thing) =>
    onPin ? (
      <button type="button" className={'pfc-pin' + (x.pinned ? ' is-on' : '')} aria-pressed={x.pinned} aria-label={x.pinned ? t('Открепить') : t('Закрепить')} title={x.pinned ? t('Открепить') : t('Закрепить')} data-track="profile_pin" data-id={x.ref.code} onClick={() => onPin(x)}>
        <Icon id="i-star" flat />
      </button>
    ) : null
  const chip = (p: Pick, label: string, n: number) => (
    <button key={p} type="button" className={'pfc-chip' + (pick === p ? ' is-on' : '')} aria-pressed={pick === p} data-track="profile_filter" data-id={p} onClick={() => choose(p)}>
      {label} <b>{formatNumber(n)}</b>
    </button>
  )
  return (
    <Section
      className="pfc"
      title={
        <>
          {t('Коллекция')} <em className="fps-count">{formatNumber(things.length)}</em>
          {top ? <span className="pfc-top">{t('топ {p} игроков', { p: top })}</span> : null}
        </>
      }
      action={
        worth ? (
          <span className="pfc-worth" title={t('Цена всех вещей в магазине')}>
            <Ruby size={24} />
            <b>{formatNumber(worth)}</b>
          </span>
        ) : undefined
      }
    >
      {things.length >= FILTER_FROM ? (
        <div className="pfc-chips">
          {mine && news ? chip('new', t('Нет у тебя'), news) : null}
          {mine && same && news ? chip('same', t('Общие'), same) : null}
          {cats.length > 1 ? cats.map((c) => chip(c.id, t(c.label), c.n)) : null}
        </div>
      ) : null}
      <div className="pfh-things" role="list">
        {big.map((x, i) => (
          <ShopItemCard
            key={x.ref.code}
            item={x.ref}
            name={x.ref.name}
            rarity={x.ref.rarity}
            index={i}
            kind="item"
            dataId={x.ref.code}
            className={'pfc-big' + (x.pinned ? ' is-pinned' : '')}
            price={
              x.wear !== null ? (
                <span className="pfc-wear">
                  <WearBar wear={x.wear} />
                  <span>
                    {wearText(x.wear)} <b>{share(x.owners, false)}</b>
                  </span>
                </span>
              ) : (
                share(x.owners, true) || undefined
              )
            }
            act={
              can(x) ? (
                <CardBtn track="profile_want" id={x.ref.code} onClick={() => onWant(x)}>
                  {t('Хочу')}
                </CardBtn>
              ) : undefined
            }
            extra={
              <>
                <span className="pfc-marks">
                  <No n={x.no} copy={x.wear !== null} />
                  {x.gone ? <span className="pfc-gone">{t('Больше не продаётся')}</span> : null}
                  {can(x) && share(x.owners, false) ? <span className="pfc-share">{share(x.owners, false)}</span> : null}
                </span>
                {pin(x)}
              </>
            }
            onPick={() => (x.wear !== null ? onCopy(x) : own ? onOpen() : onWant(x))}
            {...tryOn(x)}
          />
        ))}
      </div>
      {rest.length ? (
        <div className="pfc-grid" role="list">
          {rest.map((x) => {
            const s = share(x.owners, false)
            return (
              <div key={x.ref.code} role="listitem" className={'pfc-cell' + (can(x) ? ' can-want' : '')} title={[x.ref.name, share(x.owners, true), x.no && x.no <= FIRST ? '№ ' + formatNumber(x.no) : '', x.gone ? t('Больше не продаётся') : ''].filter(Boolean).join(' · ')}>
                <ShopItemCard compact item={x.ref} art={MOVING.has(x.ref.slot) ? <ItemPic className="pfc-pic" src={x.ref.preview} loading="lazy" decoding="async" /> : undefined} name={x.ref.name} rarity={x.ref.rarity} dataId={x.ref.code} hint={can(x) ? t('Хочу') : undefined} onPick={() => (x.wear !== null ? onCopy(x) : own ? onOpen() : onWant(x))} extra={<><span className="pfc-marks"><No n={x.no} copy={x.wear !== null} /></span>{pin(x)}</>} {...tryOn(x)} />
                {x.wear !== null ? <WearBar wear={x.wear} /> : null}
                <span className="pfc-sub">{x.gone ? t('Не продаётся') : s}</span>
              </div>
            )
          })}
        </div>
      ) : null}
      {more ? <span ref={end} className="pfc-end" aria-hidden="true" /> : null}
    </Section>
  )
}
