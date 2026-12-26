import { closeMilli, useMilli } from '../../state/milli'
import { milliLook } from '../../lib/milli'
import { showPlus } from '../../state/plusFlow'

/** Все входы Милли используют общее сравнение, а не отдельный выбор цены и срока. */
export function openPlusSheet(src: string) {
  const diamond = src === 'head_diamond' || milliLook(useMilli.getState().status) === 'plus'
  closeMilli()
  showPlus(diamond ? 'DIAMOND' : 'PLUS')
}
