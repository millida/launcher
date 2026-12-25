import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { Ruby } from '../Ruby'
import { intlTag, useT } from '../../i18n'
import { useEffect, useState } from 'react'
import { LOOK_EVENT, loadWardrobe } from '../../lib/gameProfile'
import { CapeFace } from './CapeFace'
import { ItemCardArt } from './ItemCardArt'
import { rarityProps } from './rarity'
import { CLOTHES_SLOTS, LOOK_SLOTS, buyLook, lookTotal, toBuy, useShopLook, type LookSlot } from '../../state/shopLook'
import { useShopSale } from '../../state/shopSale'
import '../../styles/pixel/try-tabs.css'

const ICON: Record<LookSlot, string> = { body: 'shirt', top: 'shirt', pants: 'shirt', shoes: 'shirt', arms: 'shirt', cape: 'cape', wings: 'wings', back: 'backpack', hat: 'hat', pet: 'paw', aura: 'flame' }

/** Плащ аккаунта: он всегда на фигуре, поэтому и его ячейка не пустая. Снять его нельзя, только заменить другим. */
function useAccountCape(): string {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let alive = true
    const read = () => void loadWardrobe().then((w) => alive && setUrl(w.active.capeUrl || '')).catch(() => {})
    read()
    window.addEventListener(LOOK_EVENT, read)
    return () => {
      alive = false
      window.removeEventListener(LOOK_EVENT, read)
    }
  }, [])
  return url
}

/**
 * Вкладки по слотам под фигурой: что сейчас примерено в слоте. Нажатие снимает примерку слота.
 * Одна кнопка «Купить за N»: N — сумма всех примеренных ещё не купленных вещей (одна вещь — её цена).
 */
export default function TryTabs() {
  const t = useT()
  const tried = useShopLook((s) => s.tried)
  const drop = useShopLook((s) => s.drop)
  const cape = useAccountCape()
  const label: Record<LookSlot, string> = { body: t('Костюм'), top: t('Верх'), pants: t('Низ'), shoes: t('Обувь'), arms: t('Руки'), cape: t('Плащ'), wings: t('Крылья'), back: t('За спиной'), hat: t('Шапки'), pet: t('Питомец'), aura: t('Аура') }
  // Один ряд: примеренная одежда занимает место пустых слотов — полоска не растёт, фигура над ней не двигается.
  const clothes = CLOTHES_SLOTS.filter((k) => tried[k])
  const held = (k: LookSlot) => !!tried[k] || (k === 'cape' && !!cape)
  const empty = LOOK_SLOTS.filter((k) => !held(k))
  const room = Math.max(0, empty.length - clothes.length)
  const slots = [...LOOK_SLOTS.filter((k) => held(k) || empty.indexOf(k) < room), ...clothes]
  const bill = toBuy(tried)
  const sale = useShopSale()
  const { total, was } = lookTotal(bill, !!sale)
  return (
    <div className="tt">
      <div className="tt-tabs" role="tablist" aria-label={t('Образ')}>
        {slots.map((k) => {
          const x = tried[k]
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={held(k)}
              disabled={!x}
              className={'tt-tab' + (held(k) ? ' on' : '')}
              title={x ? t('Снять') + ': ' + x.item.name : held(k) ? label[k] + ' · ' + t('Надето') : label[k]}
              aria-label={x ? t('Снять') + ': ' + x.item.name : label[k]}
              data-track={'shop_try_drop_' + k}
              onClick={() => drop(k)}
              {...(x ? rarityProps(x.item.rarity) : null)}
            >
              <span className="tt-art">{x ? <ItemCardArt item={x.item} /> : held(k) ? <CapeFace url={cape} /> : <PxIcon name={ICON[k]} size={22} />}</span>
              {x ? (
                <span className="tt-x" aria-hidden="true">
                  <Icon id="i-x" flat />
                </span>
              ) : null}
              <i className="mk-px-ring tt-ring" aria-hidden="true" />
            </button>
          )
        })}
      </div>
      {bill.length >= 1 ? (
        <button className="btn md danger tt-take" data-track="shop_try_take" onClick={() => buyLook(bill)}>
          {t('Купить за')} <Ruby size={16} /> {total.toLocaleString(intlTag())}
          {was > total ? <s>{was.toLocaleString(intlTag())}</s> : null}
        </button>
      ) : null}
    </div>
  )
}
