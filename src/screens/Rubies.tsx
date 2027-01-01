import { useEffect, useLayoutEffect, useRef } from 'react'
import { ShopFigure } from '../components/shop/ShopFigure'
import { useShopTab } from '../state/shopTab'
import { ItemsCatalog } from '../components/shop/ItemsCatalog'
import { AlmostDoneSection, useAlmostDone } from '../components/shop/AlmostDoneSection'
import { SaleBanner } from '../components/shop/SaleBanner'
import { CollectionsSection } from '../components/shop/Collections'
import { TopShelves } from '../components/shop/TopShelves'
import { shelvesOn } from '../components/shop/shelfPicks'
import { WelcomeGiftPlate } from '../components/shop/WelcomeGiftPlate'
import { WardrobeBar } from '../components/shop/WardrobeBar'
import { placeIn } from '../components/shop/placeIn'
import { usePieces } from '../components/shop/usePieces'
import { dropJump } from '../components/shop/shopJump'
import { MyChests } from '../components/shop/OwnChestCards'
import { BonusStrip } from '../components/shop/BonusStrip'
import { DailyPassModal } from '../components/daily/DailyPassModal'
import { useDaily } from '../state/daily'
import { ShardShelf } from '../components/shop/ShardShelf'
import { ShopSkins } from '../components/shop/ShopSkins'
import { ShopGridCtx, ShopShelfCtx } from '../components/shop/Today'
import { ShopFeed, ShopOverlays, useShop, type ShopPart } from '../components/shop/ShopKit'
import { LoadFail } from '../components/loadfail/LoadFail'
import { Icon } from '../components/Icon'
import { showLogin } from '../lib/session'
import { useT } from '../i18n'
import '../styles/pixel/shop-juice.css'
import '../styles/pixel/sets.css'
import '../styles/pixel/shop2.css'
import '../styles/19-v8-shop.css'

/**
 * Порядок ленты (владелец 26.12.2026: «зашёл — сразу видишь, что купить»): сундуки → PLUS → батл-пас → «Почти собрано» →
 * рубины → лавка PLUS → чаще всего берут → предложения дня → наборы → вещи по разделам. На сайте порядок тот же. Каждое предложение стоит один раз.
 */

/**
 * Магазин v3 (ТЗ 06.10.2026, «картинка вместо слов»): одна лента — герой
 * (набор дня и ящик дня на игроке), скидки дня, задания, наборы, ящики,
 * «за осколки», рубины и баннеры авторов. Блоки общие с экраном персонажа
 * (components/shop/ShopKit). Любая покупка идёт через одно окно подтверждения.
 */
export function Rubies({ on }: { on: boolean }) {
  const t = useT()
  const s = useShop(on)
  // Адрес с якорем (#shop-cases) прокручивает к разделу, как открыли бы его из меню (QA-1 п.13).
  useEffect(() => {
    if (!on) return
    const h = location.hash.replace(/^#/, '')
    if (!/^shop-[a-z-]+$/.test(h)) return
    // A deep link is a one-shot intent, not the destination of every subsequent
    // visit from the lobby (notably the pass tile after opening #shop-cases).
    history.replaceState(history.state, '', location.pathname + location.search)
    void import('../lib/openShopAt').then((m) => m.openShopAt(h))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
  const { signedIn, day, error } = s
  const { reloadShop } = s
  const tab = useShopTab((x) => x.tab)
  const skins = tab === 'skins'
  // Полное окно пропуска открывает только нажатие на его карточку; ушёл из магазина — окна нет.
  useEffect(() => {
    if (!on) useDaily.getState().setModal(false)
  }, [on])
  const bonus = useDaily((x) => x.modal) && on
  const coll = useShopTab((x) => x.coll)
  useEffect(() => {
    if (!on) useShopTab.setState({ coll: '' })
  }, [on])
  // Смена кнопки «Гардероба» — новая лента: наверх, фильтры и примерка прошлой ленты сброшены (QA-2 N7).
  useEffect(() => {
    useShopTab.getState().setQ('')
    if (useShopTab.getState().tab === 'skins') {
      void import('../state/shopLook').then((m) => m.useShopLook.setState({ tried: {} }))
      void import('../state/shopPick').then((m) => m.useShopPick.getState().set(null))
    }
  }, [tab])
  useLayoutEffect(() => {
    dropJump()
    if (on) useShopTab.getState().setAt('')
    if (on) document.querySelector('.app > .content')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [tab, on])
  // Лента под верхней полосой срезается ровной линией над колонкой ленты (19-v8-shop.css, .shop-float).
  const mainRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = mainRef.current
    const app = el?.closest<HTMLElement>('.app') ?? null
    const content = app?.querySelector<HTMLElement>(':scope > .content')
    if (!el || !app || !content || !on) return
    app.classList.add('shop-float')
    // Переменная не наследуется (@property в 19-v8-shop.css): её смена не пересчитывает весь экран.
    const ro = new ResizeObserver(() => {
      const main = placeIn(el, app)
      content.style.setProperty('--shop-cut-x', Math.round(main.x + main.w + 10) + 'px')
    })
    ro.observe(el)
    ro.observe(app)
    return () => {
      ro.disconnect()
      app.classList.remove('shop-float')
      content.style.removeProperty('--shop-cut-x')
    }
  }, [on])
  // Подарок новичку стоит первым и не ждёт витрину: она может грузиться или не ответить.
  const gift = tab === 'shop' ? <WelcomeGiftPlate on={on} /> : null
  const almost = useAlmostDone(s.workshop?.fragments)
  // The first piece is what fits the screen: the sale, the bonus and the chests. The order of the feed does not change, the rest comes under them.
  // Until the shop has answered there is nothing but that piece.
  const pieces = usePieces(tab === 'shop' && day ? 8 : 1, tab)
  const part = (k: ShopPart) => (
    <div key={k} className="v8-shop-panel">
      <ShopFeed s={s} part={k} />
    </div>
  )
  const feed = (
    <ShopShelfCtx.Provider value="full">
      <ShopGridCtx.Provider value>
        {tab === 'shop' ? (
          <>
            {/* Any of them may be missing: the distance belongs to the list (.shop-plates), not to a plate. */}
            <div className="shop-plates">
              {gift}
              <SaleBanner on={on} />
              {coll ? <CollectionsSection acts={s.todayActs} day={day} only={coll} /> : null}
              <BonusStrip on={on} s={s} />
            </div>
            {part('cases')}
            <ShardShelf s={s} />
            {pieces > 1 ? part('plus') : null}
            {pieces > 2 ? part('pass') : null}
            {pieces > 2 ? <AlmostDoneSection s={s} list={almost} /> : null}
            {pieces > 3 ? part('packs') : null}
            {pieces > 4 ? part('lavka') : null}
            {pieces > 5 ? <TopShelves day={day} acts={s.todayActs} skip={almost} onEnd={() => void reloadShop()} /> : null}
            {pieces > 6 ? part('sets') : null}
          </>
        ) : null}
        {skins ? (
          <div className="v8-shop-panel">
            <ShopSkins />
          </div>
        ) : null}
        {tab === 'mine' ? (
          <div className="v8-shop-panel">
            <MyChests />
          </div>
        ) : null}
        {skins || (tab === 'shop' && pieces < 8) ? null : (
          <div className="v8-shop-panel">
            <ItemsCatalog acts={s.todayActs} day={day} bySales={shelvesOn(day?.experiments)} />
          </div>
        )}
        {tab === 'shop' && pieces > 7 ? part('authors') : null}
      </ShopGridCtx.Provider>
    </ShopShelfCtx.Provider>
  )

  return (
    <section
      className={'screen v8-shop' + (on ? ' on' : '')}
      id="s-rubies"
    >
      <div className="v8-shop-body">
        <div className="v8-shop-main" ref={mainRef}>
          {!signedIn && !skins ? (
            // Гость: вход, коллекции и вся лента вещей — каталог открыт всем, купить предложит войти.
            <>
              {tab === 'mine' ? (
                <section className="sv-sec sv-guest" data-section="guest">
                  <h2>{t('Мои вещи')}</h2>
                  <button className="btn md primary" data-track="shop_guest_login" onClick={() => showLogin()}>
                    <Icon id="i-login" />
                    {t('Войти')}
                  </button>
                </section>
              ) : (
                <>
                  <WardrobeBar guest />
                  <div className="shc-feed">
                    <div className="shop-plates">
                      {gift}
                      <SaleBanner on={on} />
                    </div>
                    <ShopFeed s={s} />
                    <ShopGridCtx.Provider value>
                      <div className="v8-shop-panel">
                        <ItemsCatalog acts={s.todayActs} day={day} bySales={shelvesOn(day?.experiments)} />
                      </div>
                    </ShopGridCtx.Provider>
                  </div>
                </>
              )}
            </>
          ) : error && !day && !skins ? (
            <>
              <div className="shop-plates">{gift}</div>
              <LoadFail shape="page" retryKey="shop" track="retry" onRetry={reloadShop} />
            </>
          ) : (
            <>
              <WardrobeBar />
              <div className="shc-feed">{feed}</div>
            </>
          )}
        </div>
        <ShopFigure on={on} />
      </div>

      {bonus ? <DailyPassModal open onClose={() => useDaily.getState().setModal(false)} /> : null}
      <ShopOverlays s={s} />
    </section>
  )
}
