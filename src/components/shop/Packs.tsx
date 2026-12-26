import { useState } from 'react'
import { Ruby } from '../Ruby'
import type { MonthOffer, Rules, SecondOffer, ShopPack } from '../../lib/rubies'
import { offerPct, packCols, packArtAt, SECOND_ART, sortPacks, STARTER_ART } from './packMath'
import { rubyPackPrice, rubyPackWas, useMoney } from '../../lib/useMoney'
import { usePlusOffer } from '../../lib/plusOffer'
import { useOfferTotals } from '../daily/passTotals'
import type { Tier } from '../plus/PlusV4'
import { aroundPacks, usualKopecks } from '../../lib/plusWorth'
import { Timer } from './parts'
import { ItemShot } from './Today'
import { hoverTryProps, requestTry, tryCode } from '../../lib/shopTry'
import { openItemPreview } from './itemPreview'
import { RubyPackCard } from './RubyPackCard'
import '../../styles/pixel/plus-bundle.css'
import '../../styles/pixel/ruby-packs.css'
import { intlTag, useT } from '../../i18n'

/** Значок «+N%» в углу карточки; 0 — значка нет. */
export function PctBadge({ pct, best }: { pct: number; best?: boolean }) {
  const t = useT()
  if (best) return <span className="pk-best">{t('Выгоднее всего')}{pct > 0 ? <> <bdi dir="ltr">+{pct}%</bdi></> : null}</span>
  if (pct <= 0) return null
  return <span className="pk-pct" dir="ltr">+{pct}%</span>
}

export interface PlusTile {
  tier: Tier | null
  onOpen: () => void
  onPick: (tier: Tier) => void
  onGift: (tier: Tier) => void
}

/** No price or shared term selector on the top-up screen. */
export function PlusBundle({ tile }: { tile: PlusTile }) {
  const t = useT()
  return <button type="button" className="btn md secondary" data-track="plus_tile" onClick={tile.onOpen}>
    {t('Подписка')} · PLUS / DIAMOND
  </button>
}

/**
 * Предложение месяца (служба 7e81279a7): разовый пакет до конца месяца —
 * горка рубинов, «3 200», «Один раз» (купить можно однажды, владелец 07.10.2026), отсчёт и цена с зачёркнутой обычной.
 * Стоит прямо перед «Скидками дня»; null — блока нет.
 */
export function MonthOfferBlock({ offer, packs, busy, onBuy, onEnd }: { offer: MonthOffer; packs: ShopPack[]; busy: boolean; onBuy: () => void; onEnd?: () => void }) {
  const t = useT()
  useMoney()
  const pct = offerPct(offer.rubies, offer.kopecks, packs, offer.badgePct)
  const item = offer.item
  const art = (
    <button className="mo-art" aria-label={t('{n} рубинов', { n: offer.rubies })} data-track="buy_month_art" disabled={busy} onClick={onBuy}>
      <img src="/packs/vault.png" alt="" width={124} height={124} decoding="async" draggable={false} />
    </button>
  )
  return (
    <section className="mo" data-section="month_offer" data-kind="ruby_pack" data-id={offer.code}>
      {item ? (
        <span className="mo-arts">
          {art}
          <button className="sv-card-pick mo-item" aria-label={item.name} disabled={busy} data-track="try_month_item" data-kind="item" data-id={item.code} {...hoverTryProps(tryCode(item))} onClick={() => (requestTry(item.code) ? undefined : openItemPreview(item, { kind: 'month_item' }))}>
            <ItemShot item={item} />
          </button>
        </span>
      ) : (
        art
      )}
      <div className="mo-mid">
        <span className="mo-tags">
          <b className="mo-once">{t('Один раз')}</b>
          {pct > 0 ? <span className="pk-pct is-inline" dir="ltr">+{pct}%</span> : null}
          <Timer to={offer.endsAt} onEnd={onEnd} />
        </span>
        <b className="mo-n">
          {offer.rubies.toLocaleString(intlTag())}
          <Ruby size={40} />
        </b>
        <small className="mo-title">{offer.item ? t('{title} + {item}', { title: offer.title, item: offer.item.name }) : offer.title}</small>
      </div>
      <button className="btn lg primary mo-btn" disabled={busy} data-track="buy_month" onClick={onBuy}>
        {rubyPackPrice(offer.code, offer.kopecks)}
      </button>
    </section>
  )
}

/**
 * Сетка без сироты: плитка PLUS шире (2–3 колонки), колонок 4–6 так, чтобы
 * ряды были полными. 9 пакетов: PLUS в 3 колонки, 6 колонок — 2 ровных ряда.
 */
export function packGrid(packs: number, plus: boolean): { cols: number; span: number } {
  if (!plus) {
    for (const cols of [5, 6, 4, 3]) if (packs % cols === 0) return { cols, span: 1 }
    return { cols: 5, span: 1 }
  }
  for (const span of [2, 3])
    for (const cols of [6, 5, 4]) if ((packs + span) % cols === 0) return { cols, span }
  return { cols: 5, span: 2 }
}

/** Картинка пакета: мешок/сундук рубинов, без картинки — крупный рубин. */
export function PackArt({ src, size = 'md' }: { src: string; size?: 'md' | 'lg' }) {
  const [gone, setGone] = useState(false)
  return (
    <span className={'pk-art is-' + size}>
      {!gone ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setGone(true)} /> : <Ruby size={size === 'lg' ? 96 : 64} />}
    </span>
  )
}

/** Число рубинов крупно. */
export const PackCount = ({ n }: { n: number }) => (
  <b className="pk-count">
    <Ruby size={22} />
    {n.toLocaleString(intlTag())}
  </b>
)

/**
 * «Второй шаг» (разовый оффер первых 72 ч): карточка-пакет первой в ряду —
 * «Только сейчас», таймер, итог рубинов крупно, значок выгоды, цена без
 * зачёркнутой. Покупается тем же путём, что пакет.
 */
export function SecondCard({ offer, packs, busy, onBuy, onEnd }: { offer: SecondOffer; packs: ShopPack[]; busy: boolean; onBuy: () => void; onEnd?: () => void }) {
  const t = useT()
  const pct = offerPct(offer.rubies, offer.kopecks, packs, offer.badgePct)
  return (
    <RubyPackCard
      code={offer.code}
      art={SECOND_ART}
      rubies={offer.rubies}
      label={t('{n} рубинов', { n: offer.rubies })}
      price={rubyPackPrice(offer.code, offer.kopecks)}
      ribbon={pct > 0 ? '+' + pct + '%' : t('Только сейчас')}
      ribbonKind="hit"
      grow={0.5}
      busy={busy}
      track="buy_second"
      onBuy={onBuy}
      extra={<Timer to={offer.endsAt} onEnd={onEnd} />}
    />
  )
}

export function Packs<P extends ShopPack>({
  packs,
  busy,
  onBuy,
  plusTile,
  second,
  onSecond,
  onOfferEnd,
  plus,
}: {
  packs: P[] | null
  busy: string
  onBuy: (pack: P, art: string) => void
  /** Плитка подписки первой. Гостю её нет. */
  plusTile?: PlusTile
  /** Разовый «Второй шаг» первой карточкой ряда. */
  second?: SecondOffer | null
  onSecond?: () => void
  onOfferEnd?: () => void
  /** Правила службы: у пакетов рядом по размеру с PLUS стоит, что за те же деньги даёт подписка. null — подписка уже есть. */
  plus?: Rules | null
}) {
  const t = useT()
  useMoney()
  const inMonth = useOfferTotals(plus?.season)?.plus.rubies ?? 0
  const offer = usePlusOffer('PLUS')
  const inPlus = inMonth.toLocaleString(intlTag())
  const plusText = !plus || !inMonth ? null
    : offer.year ? t('С PLUS — до {n} за {price}/мес', { n: inPlus, price: offer.year.month })
    : offer.month ? t('С PLUS — до {n} за {price}', { n: inPlus, price: offer.month }) : null
  const starter = packs?.find((p) => p.oneTime) ?? null
  const { list, best: bestFallback } = sortPacks((packs ?? []).filter((p) => !p.oneTime))
  const anyBest = list.some((p) => p.best)
  const beside = new Set(aroundPacks(inMonth, list).map((p) => p.code))
  const starterWas = starter ? usualKopecks(starter.rubies, list) : 0
  const showSecond = !!second && !!onSecond
  const count = (packs === null ? 5 : list.length + (starter ? 1 : 0)) + (showSecond ? 1 : 0)
  return (
    <div className="pk-wrap" id="shopPacks" data-section="ruby_packs">
      {packs !== null && plusTile ? <PlusBundle tile={plusTile} /> : null}
    <div className="pk-grid rp-grid" style={{ ['--pk-cols' as string]: packCols(count) }}>
      {showSecond ? <SecondCard offer={second!} packs={list} busy={busy === second!.code} onBuy={onSecond!} onEnd={onOfferEnd} /> : null}
      {/* Стартовый набор — такая же карточка, с лентой акции и зачёркнутой ценой. */}
      {starter ? (
        <RubyPackCard
          code={starter.code}
          art={STARTER_ART}
          rubies={starter.rubies}
          label={t('{n} рубинов', { n: starter.rubies })}
          price={rubyPackPrice(starter.code, starter.kopecks)}
          was={starterWas > starter.kopecks ? rubyPackWas(starter.code, starter.kopecks, starterWas) : undefined}
          ribbon={t('Акция · один раз')}
          ribbonKind="hit"
          grow={0.35}
          busy={busy === starter.code}
          track="buy_starter"
          onBuy={() => onBuy(starter, STARTER_ART)}
        />
      ) : null}
      {packs === null
        ? [0, 1, 2, 3, 4].map((n) => <span key={n} className="skel pk-skel" />)
        : list.map((pack, i) => {
            const art = packArtAt(i, list.length)
            const isBest = pack.best || (!anyBest && pack.code === bestFallback)
            // «Берут чаще всего» (решает служба) важнее «выгодно»: на пакете одна ленточка.
            const popular = !!pack.popular
            const pct = offerPct(pack.rubies, pack.kopecks, list, pack.badgePct)
            const near = plusText && beside.has(pack.code)
            const ribbon = popular ? t('Хит') : pct > 0 ? '+' + pct + '%' : undefined
            return (
              <RubyPackCard
                key={pack.code}
                code={pack.code}
                art={art}
                rubies={pack.rubies}
                label={t('{n} рубинов', { n: pack.rubies })}
                price={rubyPackPrice(pack.code, pack.kopecks)}
                ribbon={ribbon}
                ribbonKind={popular ? 'hit' : isBest ? 'best' : 'pct'}
                grow={list.length > 1 ? i / (list.length - 1) : 0}
                best={isBest}
                busy={busy === pack.code}
                track="buy_pack"
                extra={near ? <span className="rp-plus">{plusText}</span> : undefined}
                onBuy={() => onBuy(pack, art)}
              />
            )
          })}
    </div>
    </div>
  )
}
