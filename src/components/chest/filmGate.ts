import { gpuLite } from '../../lib/gpuLite'
import { reelOf, type ReelAt } from './reel/reels'

const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
/** Ролик этого сундука, если он снят и этот ПК его покажет. Отдельно от плеера: спрашивает о нём и магазин, а плеер едет потом. */
export const filmOf = (chest: string): ReelAt | null => (calm() || gpuLite() ? null : reelOf(chest))
