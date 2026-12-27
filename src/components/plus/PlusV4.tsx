import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { MillidaLogo } from '../MillidaLogo'
import { TierMark } from '../TierMark'
import { ShopItemCard } from '../shop/ShopItemCard'
import { TIER_ACCENT } from './tierItems'
export { TIER_ACCENT } from './tierItems'
import type { ItemRef } from '../../lib/rubies'
import { Ruby } from '../Ruby'
import { ChestArt } from '../daily/ChestArt'
import { Shard } from '../shop/parts'
import { FxCanvas } from '../shop/fx/FxCanvas'
import { loadEffects, type EffectCard } from '../shop/effectsData'
import { chestCount } from '../daily/plusPass'
import { useSeasonTotals } from '../daily/passTotals'
import { PLUS_PASS } from '../daily/chestDrops'
import { DIAMOND_ITEM_PCT, PLUS_ITEM_PCT } from '../../lib/rubies'
import { getAccount, isMillidaKind, useAccounts } from '../../state/accounts'
import { useGameNick } from '../../state/gameNick'
import { formatNumber, t } from '../../i18n'
import { BADGE_MONTHS, BADGE_PAL, badgeSvg } from './badgeArt'
import '../../styles/pixel/plus-v4.css'

export type Tier = 'PLUS' | 'DIAMOND'

/** Шапка плашки: официальный логотип и белый знак тарифа на плотном акценте. */
export function TierHead({ tier, extra }: { tier: Tier; extra?: string }) {
  return (
    <div className="pv-head">
      <span className="pv-tag">
        <MillidaLogo tone={tier === 'DIAMOND' ? 'diamond' : 'plus'} size={34} />
        <b>{tier}</b>
      </span>
      {extra ? <span className="pv-up">{extra}</span> : null}
    </div>
  )
}

/** The pack and its try-on use the same item, including its catalog colorway. */
export function TierShowcase({ item }: { item: ItemRef }) {
  return (
    <div className="pv-show is-small">
      <div className="pv-cols"><div className="pv-item">
        <ShopItemCard item={item} name={item.name} rarity={item.rarity} static />
      </div></div>
    </div>
  )
}

/* Remix Icon fill, 24px. */
const SHIELD = 'M3.783 2.826L12 1l8.217 1.826a1 1 0 01.783.976v9.987a6 6 0 01-2.672 4.992L12 23l-6.328-4.219A6 6 0 013 13.79V3.802a1 1 0 01.783-.976zM12 13.5l2.939 1.545-.561-3.272 2.377-2.318-3.286-.478L12 6l-1.469 2.977-3.286.478 2.377 2.318-.561 3.272L12 13.5z'

/** Первый эффект убийства, входящий в PLUS (из каталога эффектов); без него — первый любой. */
function useKillFx(): EffectCard | null {
  const [fx, setFx] = useState<EffectCard | null>(null)
  useEffect(() => {
    let alive = true
    loadEffects()
      .then((list) => {
        const items = list.find((x) => x.kind === 'kill_effect')?.items ?? []
        if (alive) setFx(items.find((i) => i.plus) ?? items[0] ?? null)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return fx
}

function useShownNick(): { nick: string; own: boolean } {
  useAccounts()
  const acc = getAccount()
  const gameName = useGameNick((s) => s.name)
  const nick = acc && isMillidaKind(acc.kind) && gameName ? gameName : acc ? acc.nick : ''
  const own = /^[A-Za-z0-9_]{1,16}$/.test(nick)
  return { nick: own ? nick : 'PixelKate', own }
}

const API = 'https://api.millida.net/v2'

function Bonus({ cap, children, tone, k, only }: { cap: string; children: ReactNode; tone?: string; k: string; only?: string[] }) {
  const [n, setN] = useState(0)
  if (only && !only.includes(k)) return null
  return (
    <div className="pv-bn" data-bn={k} style={tone ? ({ ['--pv-tone' as string]: tone } as CSSProperties) : undefined} onPointerEnter={(e) => e.pointerType === 'mouse' && setN((v) => v + 1)}>
      <div className="pv-bn-art" key={n}>
        {children}
      </div>
      <b>{cap}</b>
      <span className="mk-px-ring" style={{ ['--px-n' as string]: '5px', ['--px-fw' as string]: '2px', ['--px-f' as string]: '#3a3d46' } as CSSProperties} />
    </div>
  )
}

const PARTS = [[-34, -26], [30, -30], [-40, 4], [38, 8], [-18, 32], [20, 34]]

/**
 * Всё, что даёт тариф, картинками: значок стажа, рамка аватара, цветной ник, вход в комнату, эффект убийства,
 * рубины пропуска, сундуки, скидка, осколки. Числа — из службы (PLUS_PASS, useSeasonTotals, *_ITEM_PCT).
 */
export function TierBonuses({ tier, only }: { tier: Tier; only?: string[] }) {
  const a = TIER_ACCENT[tier].a
  const { plus: pass } = useSeasonTotals()
  const kill = useKillFx()
  const { nick } = useShownNick()
  const pct = tier === 'DIAMOND' ? DIAMOND_ITEM_PCT : PLUS_ITEM_PCT
  const badge = useMemo(() => badgeSvg(tier, 0), [tier])
  const epic = pass.chests.LEGEND ? 'LEGEND' : 'EPIC'
  return (
    <div className={'pv-bns' + (only ? ' is-mini' : '')} style={{ ['--pv-a' as string]: a } as CSSProperties}>
      <Bonus k="badge" only={only} cap={t('Растёт с подпиской')}>
        <span className="pv-bds">
          {[0, 2, 3].map((i) => (
            <span key={i} className={'pv-bdw' + (i === 0 ? ' is-cur' : '')}>
              <span className="pv-bd" dangerouslySetInnerHTML={{ __html: badgeSvg(tier, i) }} />
              <small>{BADGE_MONTHS[i]}</small>
            </span>
          ))}
        </span>
        <span className="pv-tabrow" aria-hidden="true">
          <span className="pv-tabrow-b" dangerouslySetInnerHTML={{ __html: badge }} />
          <b>{nick}</b>
        </span>
      </Bonus>
      <Bonus k="frame" only={only} cap={t('Рамка аватара')}>
        <span className="pv-frame">
          <img src={API + '/heads/avatar/' + encodeURIComponent(nick) + '?size=64'} alt="" draggable={false} />
          <span className="mk-px-ring" style={{ ['--px-n' as string]: '5px', ['--px-fw' as string]: '4px', ['--px-f' as string]: a } as CSSProperties} />
        </span>
      </Bonus>
      <Bonus k="nick" only={only} cap={t('Цветной ник')}>
        <span className="pv-nick">
          <MillidaLogo tone={tier === 'DIAMOND' ? 'diamond' : 'plus'} size={18} />
          <b>{[...nick].map((ch, i) => <span key={i} style={{ animationDelay: i * 0.12 + 's' }}>{ch}</span>)}</b>
        </span>
      </Bonus>
      <Bonus k="entry" only={only} cap={t('Вход в комнату')}>
        <span className="pv-ent">
          <i className="pv-ent-flash" />
          {PARTS.map(([x, y], i) => (
            <i key={i} className="pv-ent-p" style={{ ['--dx' as string]: x + 'px', ['--dy' as string]: y + 'px' } as CSSProperties} />
          ))}
          <img className="pv-ent-fig" src={API + '/heads/avatar/' + encodeURIComponent(nick) + '?size=48'} alt="" draggable={false} />
          <b className="pv-ent-nick">{nick}</b>
        </span>
      </Bonus>
      <Bonus k="kill" only={only} cap={t('Эффект убийства')}>
        {kill ? (
          <span className="pv-fx" data-fx-hover>
            <FxCanvas kind="kill_effect" style={kill.style} />
          </span>
        ) : (
          <svg className="pv-ico" viewBox="0 0 24 24" fill={a} aria-hidden="true">
            <path d={SHIELD} />
          </svg>
        )}
      </Bonus>
      <Bonus k="pass" only={only} cap={t('Весь боевой пропуск')}>
        <span className="pv-num">
          <Ruby size={30} />
          <b>{formatNumber(pass.rubies)}</b>
        </span>
      </Bonus>
      <Bonus k="chests" only={only} cap={t('{n} сундуков', { n: chestCount(pass) })}>
        <ChestArt ready={false} tier={epic} size={64} />
      </Bonus>
      <Bonus k="sale" only={only} cap={t('Скидка в магазине')}>
        <span className="pv-num">
          <b className="pv-pct">−{pct}%</b>
        </span>
      </Bonus>
      <Bonus k="shards" only={only} cap={t('Осколки')}>
        <span className="pv-num">
          <Shard size={34} />
          <b>×{formatNumber(PLUS_PASS.shardBoost)}</b>
        </span>
      </Bonus>
    </div>
  )
}

/** Лента значков стажа: 1/3/6/12/24 месяца; `earned` — сколько уже получено (индекс последнего + 1). */
export function BadgeRibbon({ tier, earned }: { tier: Tier; earned: number }) {
  const svgs = useMemo(
    () => BADGE_MONTHS.map((_, i) => badgeSvg(tier, i, i < earned ? undefined : i === earned ? '#3a3f4b' : '#2e323c')),
    [tier, earned],
  )
  return (
    <div className="pv-badges" style={{ ['--pv-a' as string]: BADGE_PAL[tier].a } as CSSProperties}>
      <h3>{t('Твой значок')}</h3>
      <div className="pv-rib">
        {BADGE_MONTHS.map((m, i) => (
          <div key={m} className="pv-bc">
            <span className={'pv-bd' + (i === earned - 1 ? ' is-cur' : '') + (i >= earned ? ' is-lock' : '')} dangerouslySetInnerHTML={{ __html: svgs[i]! }} />
            <small style={{ color: i < earned ? '#fff' : '#7b808c' }}>{t('{n} мес', { n: m })}</small>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Главная кнопка тарифа: плотный цвет, белый знак, тёмный текст, подошва и блик шагами; цена прямо на кнопке. */
export function PlusMainBtn({ tier, price, label, disabled, track, onClick }: { tier: Tier; price?: string | null; label?: string; disabled?: boolean; track?: string; onClick: () => void }) {
  return (
    <button className={'pv-main is-' + tier.toLowerCase()} disabled={disabled} data-track={track} onClick={onClick}>
      <TierMark tier={tier} size={30} white />
      <b>{label ?? (price ? tier + ' · ' + price : tier)}</b>
      <i className="pv-main-glint" aria-hidden="true" />
    </button>
  )
}

const RXP = {
  theme: 'M12 2a10 10 0 100 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4c3 0 5.1-2.4 5.1-5.4C22.5 5.6 17.8 2 12 2zM6.5 12a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm3-4a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm5 0a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm3 4a1.5 1.5 0 110-3 1.5 1.5 0 010 3z',
  sale: 'M3 3h8l10 10-8 8L3 11V3zm4.5 3.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z',
  shard: 'M12 1l7 8-7 14L5 9l7-8z',
  badge: 'M12 2l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 16.7 6.1 20l1.3-6.5L2.5 8.9l6.6-.8L12 2z',
}

/**
 * 4 выгоды значками, подпись 1–2 слова. Каждая подтверждена кодом:
 * рубины и осколки — PLUS_PASS (daily/chestDrops.ts), скидка — PLUS_ITEM_PCT / DIAMOND_ITEM_PCT (lib/rubies.ts),
 * темы лаунчера — lib/premiumTheme.ts («PLUS» и «Diamond»), знак у ника — premium/StatusCompare.tsx.
 */
export function TierPerks({ tier, count = 2, common = false }: { tier: Tier; count?: number; common?: boolean }) {
  const a = TIER_ACCENT[tier].a
  const pct = tier === 'DIAMOND' ? DIAMOND_ITEM_PCT : PLUS_ITEM_PCT
  const list = [
    { d: RXP.sale, n: t('Скидка −{n}%', { n: pct }) },
    { d: RXP.shard, n: t('Осколки ×{n}', { n: formatNumber(PLUS_PASS.shardBoost) }) },
    { d: RXP.theme, n: t('Тема лаунчера') },
    { d: RXP.badge, n: t('Знак у ника') },
  ].slice(common ? 1 : 0, count)
  return (
    <div className="pv-perks" style={{ ['--pv-a' as string]: a } as CSSProperties}>
      {list.map((p) => (
        <span key={p.n} className="pv-perk">
          <svg viewBox="0 0 24 24" fill={a} aria-hidden="true">
            <path d={p.d} />
          </svg>
          <b>{p.n}</b>
        </span>
      ))}
    </div>
  )
}
