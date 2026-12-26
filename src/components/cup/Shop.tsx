import { lazy, Suspense, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { MANNEQUIN_URL } from '../../state/bareSkin'
import { intlTag, useLocale, useT } from '../../i18n'
import { ChestLive } from '../daily/ChestLive'
import { ItemCardArt } from '../shop/ItemCardArt'
import type { ItemRef } from '../../lib/rubies'
import { Shard } from '../shop/parts'
import { RARITY_SHORT, RARITY_TONE, normRarity } from '../shop/rarity'
import { Coin } from './art'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import '../../styles/pixel/daily.css'
import { rerollCup } from './session'
import { chestTier, FINAL_SLOT } from './types'
import type { Panel, Product, PurchaseError } from './types'
import './shop.css'

const ShopStage = lazy(async () => {
  const [{ ShopStage }] = await Promise.all([import('../shop/ShopStage'), import('../../styles/pixel/shop2.css')])
  return { default: ShopStage }
})

const BASICS = ['shards', 'common', 'rare', 'epic'] as const
function shopRef({ code, cosmetic }: Product, name: string): ItemRef | undefined {
  if (!cosmetic) return
  return { code, name, slot: cosmetic.slot, rarity: normRarity(cosmetic.rarity) ?? 'COMMON', preview: cosmetic.preview }
}

function ProductArt({ item, refItem, size = 80 }: { item: Product; refItem?: ItemRef; size?: number }) {
  const tier = chestTier(item.code)
  return (
    <div className="cup-shop-art" aria-hidden="true">
      {refItem ? <ItemCardArt item={refItem} /> : item.code === 'shards' ? <Shard size={size} /> : tier ? <ChestLive ready tier={tier} size={size} /> : null}
    </div>
  )
}

function Rarity({ value }: { value?: string }) {
  const rarity = normRarity(value)
  return rarity ? <span className="cup-shop-rarity" style={{ '--cup-rar': RARITY_TONE[rarity] } as CSSProperties}>{RARITY_SHORT[rarity]}</span> : null
}

function Coins({ value }: { value: number }) {
  return <span className="cup-shop-coins"><Coin />{value}</span>
}

type View = { kind: 'fit' | 'confirm' | 'done'; item: Product }
type ShopProps = Panel & { buy: (item: Product) => Promise<PurchaseError | 'opening' | null>; wardrobe: () => void }

export function Shop({ data, buy, wardrobe }: ShopProps) {
  const t = useT()
  const locale = useLocale()
  const id = useId()
  const [view, setView] = useState<View | null>(null)
  const [slim, setSlim] = useState(false)
  // Примерка — на манекене выбранной фигуры (Steve/Alex), без плаща игрока: мантия не главный плащ.
  const mannequin = useMemo(() => ({ url: MANNEQUIN_URL, slim }), [slim])
  const [error, setError] = useState<PurchaseError | null>(null)
  const [busy, setBusy] = useState(false)
  const [drawing, setDrawing] = useState(false)
  const [drawError, setDrawError] = useState<PurchaseError | null>(null)
  const pending = useRef(false)
  const pane = useRef<HTMLElement>(null)
  const shelf = useRef<HTMLElement>(null)
  const origin = useRef<{ code: string; kind: 'fit' | 'confirm' } | null>(null)
  const kind = view?.kind

  useLayoutEffect(() => {
    if (kind) pane.current?.focus()
    else if (origin.current) {
      const { code, kind } = origin.current
      origin.current = null
      const buttons = shelf.current?.querySelectorAll<HTMLButtonElement>('button[data-product]')
      const button = buttons && Array.from(buttons).find((b) => b.dataset.product === code && b.dataset.action === kind && !b.disabled)
      const card = shelf.current?.querySelectorAll<HTMLElement>('[data-card]')
      const fallback = card && Array.from(card).find((el) => el.dataset.card === code)
      ;(button ?? fallback ?? shelf.current)?.focus()
    }
  }, [kind])

  const labels = {
    shards: t('cup|Осколки'),
    common: t('cup|Обычный сундук'),
    rare: t('cup|Редкий сундук'),
    epic: t('cup|Эпический сундук'),
  }
  const name = (item: Product) => {
    const names = item.cosmetic?.names
    return names
      ? names[locale] ?? names.en ?? Object.values(names)[0] ?? t('cup|Косметика')
      : labels[item.code as keyof typeof labels]
  }
  const messages: Record<PurchaseError, string> = {
    funds: t('cup|Не хватает монет'),
    limit: t('cup|Лимит исчерпан'),
    closed: t('cup|Лавка закрыта'),
    wallet: t('cup|Награда не помещается в кошелёк'),
    network: t('cup|Не удалось подтвердить покупку'),
    changed: t('cup|Предложение изменилось. Проверь витрину.'),
  }
  const closed = data.closed || data.now >= data.shopEnd
  const blocked = (item: Product) => closed ? 'closed' : item.left <= 0 ? 'limit' : null
  const current = view && data.shop.find((item) => item.code === view.item.code)
  const changed = view && (!current || current.price !== view.item.price || current.quantity !== view.item.quantity)
  const unavailable = closed ? 'closed' : changed ? 'changed' : current && blocked(current)
  const missing = view ? Math.max(0, view.item.price - data.coins) : 0
  const canBuy = !unavailable && !missing && (!error || error === 'network')
  const buyText = t('cup|Купить')
  const fitText = t('cup|Примерить')
  const balanceText = t('cup|Твой баланс')
  const backText = t('cup|К витрине')

  function open(item: Product, kind: 'fit' | 'confirm') {
    if (pending.current) return
    if (!origin.current) origin.current = { code: item.code, kind }
    setError(null)
    setView({ kind, item })
  }

  async function purchase() {
    if (pending.current || !canBuy || view?.kind !== 'confirm' || !current) return
    pending.current = true
    pane.current?.focus({ preventScroll: true })
    setBusy(true)
    setError(null)
    try {
      const result = await buy(current)
      if (result === 'opening') setView(null)
      else if (result) setError(result)
      else setView({ kind: 'done', item: view.item })
    } catch {
      setError('network')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  if (view) {
    const { item } = view
    const cosmetic = item.cosmetic
    const refItem = shopRef(item, name(item))
    const fitting = kind === 'fit' && refItem
    const done = kind === 'done'
    const failure = error ?? unavailable
    const art = <ProductArt item={item} refItem={refItem} size={140} />
    return (
      <section ref={pane} tabIndex={-1} aria-labelledby={id} aria-describedby={`${id}-mode`} className="cup-shop cup-card cup-shop-detail" onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        if (!pending.current) setView(null)
      }}>
        <div className="cup-shop-display">
          {fitting ? (
            <Suspense fallback={art}>
              <ShopStage on skin={mannequin} cape={null} loader className="cup-shop-stage" still={art} placeholder={art}
                items={[refItem]} />
            </Suspense>
          ) : art}
        </div>
        <div className="cup-shop-summary">
          <span id={`${id}-mode`} className="cup-shop-kicker">{done ? t('cup|Покупка успешна') : fitting ? fitText : t('cup|Подтверди покупку')}</span>
          <h2 id={id}>{name(item)} <small>×{item.quantity}</small></h2>
          {done && <b>{t('cup|Получено в Кубке')}: {data.inventory[item.code]}</b>}
          {kind === 'confirm' && (
            <dl className="cup-shop-totals">
              <div><dt>{t('cup|Стоимость')}</dt><dd><Coins value={item.price} /></dd></div>
              <div><dt>{balanceText}</dt><dd><Coins value={data.coins} /></dd></div>
              <div><dt>{missing ? t('cup|Не хватает') : t('cup|После покупки')}</dt><dd><Coins value={missing || data.coins - item.price} /></dd></div>
            </dl>
          )}
          {fitting && (
            <div className="cup-shop-models" role="group" aria-label={t('cup|Модель персонажа')}>
              <button type="button" className={`btn sm ${slim ? 'secondary' : 'primary'}`} aria-pressed={!slim} onClick={() => setSlim(false)}>Steve</button>
              <button type="button" className={`btn sm ${slim ? 'primary' : 'secondary'}`} aria-pressed={slim} onClick={() => setSlim(true)}>Alex</button>
            </div>
          )}
          {!done && !busy && (failure || (kind === 'confirm' && missing > 0)) && (
            <p className="cup-shop-warning" role="status">{messages[failure || 'funds']}</p>
          )}
          <div className="cup-shop-actions">
            <button type="button" className="btn sm secondary" disabled={busy} onClick={() => setView(null)}>
              {kind === 'confirm' ? t('cup|Отмена') : backText}
            </button>
            {done && cosmetic && <button type="button" className="btn sm primary" onClick={wardrobe}>{t('cup|В гардероб')}</button>}
            {fitting && <button type="button" className="btn sm primary" disabled={!!unavailable} onClick={() => current && open(current, 'confirm')}>{buyText} <Coins value={item.price} /></button>}
          {kind === 'confirm' && (
              <button type="button" className="btn sm primary" disabled={busy || !canBuy} onClick={() => void purchase()}>
                {busy ? t('cup|Покупаем…') : error === 'network' ? t('cup|Повторить') : buyText}
              </button>
            )}
          </div>
        </div>
      </section>
    )
  }

  const basic = BASICS.flatMap((code) => data.shop.filter((item) => item.code === code && !item.rotation))
  const rotation = data.shop.filter((item) => item.rotation && item.cosmetic)
  const grid = (items: Product[], title: string, timer?: boolean) => (
    <section className="cup-shop-section">
      <h3>{title}{timer && <span className="cup-shop-branch">{t('cup|Ветка {count}/{total}', { count: items.filter((p) => p.locked).length, total: items.length })}
        <button type="button" className="btn sm secondary cup-shop-reroll" data-action="reroll" disabled={closed || drawing || data.coins < data.rerollPrice || !items.some((p) => !p.locked)} onClick={async () => {
          setDrawing(true); setDrawError(null)
          const failed = await rerollCup()
          setDrawing(false); setDrawError(failed)
        }}><PxIcon name="restart" size={12} />{t('cup|Обновить список')} {data.rerollPrice === 0 ? t('cup|бесплатно') : <Coins value={data.rerollPrice} />}</button></span>}</h3>
      {timer && <p className="cup-shop-hint" role={drawError ? 'alert' : undefined}>{drawError ? messages[drawError] : t('cup|Список меняется только по кнопке. Купленная позиция закрепляется до конца Кубка, финальная — обновляется вместе со списком.')}</p>}
      <div className="cup-shop-grid">
        {items.map((item) => {
          const reason = blocked(item)
          return (
            <article key={item.code} className={'cup-card cup-shop-item' + (item.locked ? ' is-locked' : '')} data-card={item.code} data-slot={item.slot} tabIndex={-1} aria-label={name(item)}>
              <div className="cup-shop-artwrap"><ProductArt item={item} refItem={shopRef(item, name(item))} />{item.slot === FINAL_SLOT && <span className="cup-shop-final"><PxIcon name="trophy" size={11} />{t('cup|Финал')}</span>}{(item.locked || (item.slot === FINAL_SLOT && item.left <= 0)) && <span className="cup-shop-stamp"><PxIcon name="check" size={12} />{t('cup|Куплено')}</span>}</div>
              <h4>{name(item)} {item.quantity > 1 && <small>×{item.quantity}</small>}</h4>
              <div className="cup-shop-tags">
                <Rarity value={item.cosmetic?.rarity} />
                {item.cosmetic?.rubies ? <span className="cup-shop-worth"><Ruby size={12} />{item.cosmetic.rubies.toLocaleString(intlTag())}</span> : null}
              </div>
              <div className="cup-shop-meta">
                <Coins value={item.price} />
                {item.slot === FINAL_SLOT && item.left <= 0 ? <span className="cup-shop-pinned is-final"><PxIcon name="restart" size={10} />{t('cup|Сменится при обновлении')}</span>
                  : item.locked ? <span className="cup-shop-pinned"><PxIcon name="lock" size={10} />{t('cup|Закреплено до конца Кубка')}</span>
                  : <span>{item.left <= 0 ? item.cosmetic ? t('cup|В гардеробе') : messages.limit : t('cup|Осталось')} {item.left}/{item.limit}</span>}
              </div>
              <div className="cup-shop-actions">
                {item.cosmetic && <button type="button" className="btn sm secondary" data-product={item.code} data-action="fit" onClick={() => open(item, 'fit')}>{fitText}</button>}
                {/* A bought branch item carries the stamp instead of a buy button. */}
                {!(item.rotation && item.left <= 0) && <button type="button" className="btn sm primary" disabled={!!reason} data-product={item.code} data-action="confirm" onClick={() => open(item, 'confirm')}>{buyText}</button>}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )

  return (
    <section ref={shelf} tabIndex={-1} aria-labelledby={id} className="cup-shop">
      <header className="cup-shop-heading">
        <h2 id={id}>{t('cup|Лавка чародея')}</h2>
        <div className="cup-shop-balance"><span>{balanceText}</span> <Coins value={data.coins} /></div>
      </header>
      {closed && <p className="cup-shop-warning" role="status">{messages.closed}</p>}
      {basic.length > 0 && grid(basic, t('cup|Осколки и сундуки'))}
      {rotation.length > 0
        ? grid(rotation, t('cup|Ветка лавки'), true)
        : !closed && <p className="cup-shop-warning">{t('cup|Ветка пока пуста')}</p>}
    </section>
  )
}
