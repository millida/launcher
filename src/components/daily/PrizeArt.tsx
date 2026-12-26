import type { Reward } from '../../lib/rubies'
import { intlTag } from '../../i18n'
import { chestShot } from './ChestArt'
import { itemArt, RewardArt } from './rewards'

/** Приз картинкой, без рамки. Сундук — снимком: живой холст ради маленькой картинки не поднимаем. */
export function PrizeArt({ reward, size }: { reward: Reward; size: number }) {
  const src = reward.kind === 'CHEST' ? chestShot(reward.tier) : reward.kind === 'ITEM' || reward.kind === 'FRAGMENTS' ? itemArt(reward.item) : null
  return src ? <img src={src} alt="" width={size} height={size} draggable={false} style={{ objectFit: 'contain' }} /> : <RewardArt reward={reward} size={size} inScene />
}

/** «+50», «×8» у того, что считают; у вещи и сундука числа нет. */
export const prizeCount = (r: Reward): string => ('amount' in r && r.amount ? (r.kind === 'FRAGMENTS' ? '×' : '+') + r.amount.toLocaleString(intlTag()) : '')
