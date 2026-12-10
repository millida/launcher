import { useEffect, useState } from 'react'
import { takeShopSection } from '../state/shopIntent'
import { ShopSnowman } from '../components/shop/ShopSnowman'
import { Icon } from '../components/Icon'
import { intlTag, useT } from '../i18n'
import { Ruby } from '../components/Ruby'
import { TopbarPortal } from '../components/TopbarPortal'
import { showLogin } from '../lib/session'
import { PlusChip } from '../components/shop/PlusBanner'
import { ShopFeed, ShopOverlays, useShop } from '../components/shop/ShopKit'
import { ShardsPage } from '../components/shop/Shards'
import { LoadFail } from '../components/loadfail/LoadFail'
import '../styles/pixel/shop-juice.css'
import '../styles/pixel/sets.css'
import '../styles/pixel/shop2.css'

/**
 * Магазин v3 (ТЗ 06.10.2026, «картинка вместо слов»): одна лента — герой
 * (набор дня и ящик дня на игроке), скидки дня, задания, наборы, ящики,
 * «за осколки», рубины и баннеры авторов. Блоки общие с экраном персонажа
 * (components/shop/ShopKit). Любая покупка идёт через одно окно подтверждения.
 */
export function Rubies({ on }: { on: boolean }) {
  const t = useT()
  const s = useShop(on)
  // «За осколки» — последняя вкладка (владелец 09.12.2026): не блок ленты, без промо.
  const [tab, setTab] = useState<'shop' | 'shards'>('shop')
  // millida://shop/<section>: the shop opens scrolled to it (once); millida://shop/shards opens the last tab.
  useEffect(() => {
    if (!on) return
    const section = takeShopSection()
    if (!section) return
    if (section === 'shards') {
      setTab('shards')
      return
    }
    const id = window.setTimeout(() => s.scrollTo('shop-' + section), 700)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
  const { signedIn, day, tier, balance, error, bump } = s
  const { toPacks, doManage, doPlus, reloadShop } = s
  // Срок подписки чипом в шапке вместо полосы над магазином (владелец 06.10.2026).
  const until = s.plus?.paidUntil
    ? new Date(s.plus.paidUntil).toLocaleDateString(intlTag(), { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' })
    : ''
  const hasShards = !!s.workshop?.workshop.items.length
  const feed = <ShopFeed s={s} />

  return (
    <section className={'screen' + (on ? ' on' : '')} id="s-rubies">
      {signedIn ? <ShopSnowman /> : null}
      {/* Шапка: баланс, «+» к рубинам, корона (золотая — подписка есть). */}
      {signedIn ? (
        <TopbarPortal>
          <div className="tb-actions sh-wallet2">
            <span className={'sh-bal' + (bump ? ' bump' : '')} data-cur="rubies" data-tip={t('Рубины')}>
              <Ruby size={20} />
              <b>{day ? balance.toLocaleString(intlTag()) : '—'}</b>
            </span>
            <button className="btn sm primary sh-add" aria-label={t('Пополнить')} data-track="top_up" onClick={toPacks}>
              <Icon id="i-plus" />
            </button>
            <PlusChip tier={tier} until={until} onClick={tier ? doManage : () => doPlus('PLUS')} />
          </div>
        </TopbarPortal>
      ) : null}

      {signedIn && hasShards ? (
        <nav className="sh-tabbar" aria-label={t('Разделы магазина')}>
          <button type="button" className={'btn sm ' + (tab === 'shop' ? 'primary' : 'secondary')} aria-current={tab === 'shop' ? 'page' : undefined} data-track="shop_tab" onClick={() => setTab('shop')}>
            {t('Магазин')}
          </button>
          <button type="button" className={'btn sm ' + (tab === 'shards' ? 'primary' : 'secondary')} aria-current={tab === 'shards' ? 'page' : undefined} data-track="shards_tab" onClick={() => setTab('shards')}>
            {t('За осколки')}
          </button>
        </nav>
      ) : null}

      {!signedIn ? (
        // Магазин без входа — одна кнопка «Войти» (владелец 06.12.2026: вход остаётся).
        <div className="card sh-block sh-guest">
          <Ruby size={72} />
          <button className="btn lg primary" id="rubiesLoginCta" data-track="login" onClick={() => showLogin()}>
            <Icon id="i-login" />
            {t('Войти')}
          </button>
        </div>
      ) : error && !day ? (
        <LoadFail shape="page" retryKey="shop" track="retry" onRetry={reloadShop} />
      ) : tab === 'shards' && hasShards ? (
        <ShardsPage s={s} />
      ) : (
        feed
      )}

      <ShopOverlays s={s} />
    </section>
  )
}
