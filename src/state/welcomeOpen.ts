import { hasMillidaAccount } from '../lib/api'
import { openAccountAdd } from './accountAdd'
import { useShopTab } from './shopTab'
import { setScreen } from './ui'

/** Подарок ведёт в магазин: плашка стоит там первой. Без аккаунта поверх магазина — вход, после него игрок уже у плашки. */
export function openWelcomeGift(): void {
  useShopTab.getState().setTab('shop')
  setScreen('rubies')
  if (!hasMillidaAccount()) openAccountAdd('millida')
}
