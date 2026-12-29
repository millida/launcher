import { intlTag, useT } from '../../i18n'
import { Ruby } from '../Ruby'
import { Overlay } from '../v8/Overlay'
import { FragBar } from './rarityUi'
import { ShopItemCard } from './ShopItemCard'
import { riseDay, type Rise, type RiseCard } from './risingTopUps'
import '../../styles/pixel/topup-rise.css'



/** Докупка подорожает: одно окно на все начатые вещи — сколько осталось, цена сейчас и цена потом. */
export default function TopUpRise({ rise, busy, onBuy, onClose }: { rise: Rise; busy: string; onBuy: (x: RiseCard) => void; onClose: () => void }) {
  const t = useT()
  const title = t('Докупи до {date}', { date: riseDay(rise.at) })
  return (
    <Overlay center size={640} title={title} label={title} onClose={onClose}>
      <div className="al-list one tr-list" role="list">
        {rise.items.map((x) => {
          const { item, have, need } = x.card
          return (
            <ShopItemCard
              key={item.code}
              item={item}
              name={item.name}
              rarity={item.rarity}
              kind="item"
              row
              static
              dataId={item.code}
              className="al-item"
              price={<FragBar have={have} need={need} rarity={item.rarity} />}
              act={
                <>
                  <span className="tr-next">
                    {t('потом')}
                    <b>
                      <Ruby size={14} />
                      {x.next.toLocaleString(intlTag())}
                    </b>
                  </span>
                  <button type="button" className="btn sm primary" disabled={busy === item.code} data-track="rise_topup" data-kind="item" data-id={item.code} onClick={() => onBuy(x)}>
                    {t('Докупить')}
                    <Ruby size={14} />
                    {x.now.toLocaleString(intlTag())}
                  </button>
                </>
              }
            />
          )
        })}
      </div>
    </Overlay>
  )
}
