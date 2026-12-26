import { useT } from '../../i18n'
import { useShopTab, type ShopTab } from '../../state/shopTab'
import { WardrobeIcon } from './WardrobeBar'
import '../../styles/pixel/wardrobe-tabs.css'

/** Главный переключатель «Гардероба» в верхней полосе лаунчера: всегда виден, слева за стрелкой «назад» (владелец 23.12.2026). */
export default function WardrobeTabs() {
  const t = useT()
  const tab = useShopTab((s) => s.tab)
  const setTab = useShopTab((s) => s.setTab)
  const names: Record<ShopTab, string> = { shop: t('Магазин'), mine: t('Мои вещи'), skins: t('Скины') }
  return (
    <div className="wt" role="tablist" aria-label={t('Гардероб')}>
      {(['shop', 'mine', 'skins'] as ShopTab[]).map((k) => (
        <button key={k} role="tab" aria-selected={tab === k} className={'wt-b' + (tab === k ? ' on' : '')} data-track={'wardrobe_tab_' + k} data-nosound onClick={() => setTab(k)}>
          <WardrobeIcon name={`${k}Tab`} />
          {names[k]}
          <span className="mk-px-ring" aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
