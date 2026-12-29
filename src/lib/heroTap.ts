import { useShopTab } from '../state/shopTab'
import { setScreen } from '../state/ui'

const TAP_PX = 4
const TAP_MS = 250

/** Щелчок, а не кручение: рука почти не сдвинулась и сразу отпустила. */
export const isTap = (from: { x: number; y: number; at: number }, to: { x: number; y: number; at: number }): boolean =>
  Math.hypot(to.x - from.x, to.y - from.y) < TAP_PX && to.at - from.at < TAP_MS

/** Щелчок по герою лобби ведёт в магазин (владелец 26.12.2026). */
export function heroToShop(): void {
  useShopTab.getState().setTab('shop')
  setScreen('rubies')
}
