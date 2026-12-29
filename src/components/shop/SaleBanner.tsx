import { useLayoutEffect, useRef, useState } from 'react'
import '../../styles/pixel/sale-banner.css'
import { useShopSale } from '../../state/shopSale'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import { openShopAt } from '../../lib/openShopAt'
import { Countdown } from './parts'
import { catAnchor, ITEM_CATEGORIES } from './wardrobeLayout'

const CLOSED_KEY = 'm-sale-closed'
const closedFor = () => {
  try {
    return localStorage.getItem(CLOSED_KEY)
  } catch {
    return null
  }
}
/** Вид на выбор владельцу (26.12.2026): 1 — деревня во всю ширину, 2 — красный плакат. Переключатель есть только в показе. */
const askedLook = () => (new URLSearchParams(location.search).get('salelook') === '2' ? 2 : 1)

/** Столько после открытия магазина лента ещё собирается: баннер, успевший сюда, её не сдвигает. */
const GRACE_MS = 400

/**
 * Распродажа магазина, как реклама: кадр из игры, отсчёт до конца и крестик. Закрыл — до конца этой распродажи не вернётся.
 * О распродаже узнали уже при открытой ленте — баннер встаёт со следующего открытия магазина, чтобы ничего не прыгало.
 */
export function SaleBanner({ on }: { on: boolean }) {
  const t = useT()
  const sale = useShopSale()
  const openedAt = useRef(0)
  const [show, setShow] = useState(false)
  useLayoutEffect(() => {
    if (on) openedAt.current = performance.now()
    setShow(!!sale)
  }, [on])
  useLayoutEffect(() => {
    if (sale && performance.now() - openedAt.current < GRACE_MS) setShow(true)
  }, [sale])
  const [closed, setClosed] = useState(closedFor)
  const [look, setLook] = useState(() => (import.meta.env.DEV ? askedLook() : 1))
  if (!sale || !show || closed === sale.endsAt) return null
  const close = () => {
    try {
      localStorage.setItem(CLOSED_KEY, sale.endsAt)
    } catch {
      // без хранилища баннер закрыт до перезапуска
    }
    setClosed(sale.endsAt)
  }
  return (
    <section className={'slb is-' + look} data-section="sale" aria-label={t('Распродажа')}>
      <span className="slb-art" aria-hidden="true" />
      <div className="slb-say">
        <h2>
          {t('Распродажа')} <em>−{sale.pct}%</em>
        </h2>
        <div className="slb-row">
          <Countdown to={sale.endsAt} tiles />
          <button type="button" className="slb-go" data-track="sale_view" onClick={() => openShopAt(document.getElementById('shop-cases') ? 'shop-cases' : catAnchor(ITEM_CATEGORIES[0].id))}>
            {t('Смотреть')}
          </button>
        </div>
      </div>
      <button type="button" className="slb-x" aria-label={t('Закрыть')} data-track="sale_close" onClick={close}>
        <Icon id="i-x" />
      </button>
      <span className="mk-px-ring" aria-hidden="true" />
      {import.meta.env.DEV ? (
        <span className="slb-pick">
          {[1, 2].map((n) => (
            <button key={n} type="button" className={look === n ? 'on' : undefined} onClick={() => setLook(n)}>
              {n}
            </button>
          ))}
        </span>
      ) : null}
    </section>
  )
}
