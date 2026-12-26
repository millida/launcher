import { useEffect } from 'react'
import { Ruby } from '../Ruby'
import { intlTag, useT } from '../../i18n'
import { useUi } from '../../state/ui'
import { Overlay } from '../v8/Overlay'
import { closeRubyTopup, setRubyBalance, useRubyBalance, useRubyTopup } from '../../state/rubyTopup'
import { BuySheetHost } from './BuySheet'
import { Packs } from './Packs'
import { useShop } from './ShopKit'
import '../../styles/pixel/ruby-topup.css'

/**
 * Пополнение рубинов поверх любого экрана: те же пакеты и та же оплата, что в магазине
 * (useShop.doPack → окно покупки). Закрывается крестиком, Esc и кликом мимо — экран под ним остаётся как был.
 */
export default function RubyTopup() {
  const t = useT()
  const open = useRubyTopup((s) => s.open)
  const screen = useUi((s) => s.screen)
  const s = useShop(open)
  const bal = useRubyBalance((x) => x.rubies)

  useEffect(() => {
    if (s.day) setRubyBalance(s.day.balance)
  }, [s.day?.balance])

  // Окно покупки у магазина и гардероба уже есть (ShopOverlays); здесь свой нужен только на остальных экранах.
  const ownSheet = screen !== 'rubies' && screen !== 'skins' && screen !== 'plus'
  return (
    <>
      {open ? (
        <Overlay center backdrop size={1240} z={880} label={t('Пополнить рубины')} onClose={closeRubyTopup} holdEsc={() => !!document.querySelector('.bs-bg')}>
          <div className="rt">
            <b className="rt-title">
              <Ruby size={36} />
              {bal === null ? '—' : bal.toLocaleString(intlTag())}
            </b>
            <Packs plusTile={s.plusTile && { ...s.plusTile, onOpen: () => { closeRubyTopup(); s.doPlus() } }} packs={s.day?.packs ?? null} busy={s.busy} onBuy={(p, art) => void s.doPack(p, art)} />
          </div>
        </Overlay>
      ) : null}
      {ownSheet ? <BuySheetHost /> : null}
    </>
  )
}
