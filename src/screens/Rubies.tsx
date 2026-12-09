import { ShopSnowman } from '../components/shop/ShopSnowman'
import { Icon } from '../components/Icon'
import { intlTag, useT } from '../i18n'
import { Ruby } from '../components/Ruby'
import { TopbarPortal } from '../components/TopbarPortal'
import { showLogin } from '../lib/session'
import { PlusChip } from '../components/shop/PlusBanner'
import { Shard } from '../components/shop/parts'
import { ShopFeed, ShopOverlays, useShop } from '../components/shop/ShopKit'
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
  const { signedIn, day, tier, balance, error, bump } = s
  const { toPacks, doManage, doPlus, reloadShop } = s
  // Срок подписки чипом в шапке вместо полосы над магазином (владелец 06.10.2026).
  const until = s.plus?.paidUntil
    ? new Date(s.plus.paidUntil).toLocaleDateString(intlTag(), { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' })
    : ''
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
            {/* Осколки — рядом с рубинами, а не только в блоке «За осколки» (владелец 11.10.2026). */}
            <button
              type="button"
              className="sh-bal"
              data-cur="shards"
              data-tip={t('Осколки меняются на фрагменты вещей')}
              aria-label={t('Осколки')}
              data-track="shards_chip"
              onClick={() => s.scrollTo('shop-shards')}
            >
              <Shard size={20} />
              <b>{day ? (s.workshop?.shards ?? day.shards ?? 0).toLocaleString(intlTag()) : '—'}</b>
            </button>
            <button className="btn sm primary sh-add" aria-label={t('Пополнить')} data-track="top_up" onClick={toPacks}>
              <Icon id="i-plus" />
            </button>
            <PlusChip tier={tier} until={until} onClick={tier ? doManage : () => doPlus('PLUS')} />
          </div>
        </TopbarPortal>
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
      ) : (
        feed
      )}

      <ShopOverlays s={s} />
    </section>
  )
}
