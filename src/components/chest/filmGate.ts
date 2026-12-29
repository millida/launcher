import { create } from 'zustand'
import { gpuLite } from '../../lib/gpuLite'
import { reelOf, type ReelAt } from './reel/reels'

const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
/** Ролик этого сундука, если он снят и этот ПК его покажет; пустое имя — служба ролики выключила (daily/ChestOpen, filmsOff). Отдельно от плеера: спрашивает о нём и магазин, а плеер едет потом. */
export const filmOf = (chest: string): ReelAt | null => (!chest || calm() || gpuLite() ? null : reelOf(chest))

/**
 * The window the chest stood in does not go until the film has its first picture: the chest trembles there meanwhile, and nobody looks at
 * an empty screen (HQ, 25.12.2026). `coming` — an opening is on its way, `shown` — its scene is on the screen.
 */
export const useFilmStage = create<{ coming: boolean; shown: boolean }>(() => ({ coming: false, shown: false }))
