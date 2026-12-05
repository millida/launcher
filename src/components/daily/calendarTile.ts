import type { DailyStatus } from '../../lib/rubies'
import { t } from '../../i18n'
import { ladderOf } from './streak'

/**
 * Подпись плитки «Магазин» в декабре. С огоньком — сам огонёк («Календарь · Огонёк 5»): число клеток
 * сезона у календаря v3 ничего не значит, а у тестовых часов давало «31/31» на третий день декабря.
 * Старый ответ без `ladder` — открытые клетки сезона, как раньше.
 */
export function calendarTileText(status: Pick<DailyStatus, 'ladder' | 'season'>): string {
  const ladder = ladderOf(status)
  if (ladder) return t('Календарь') + ' · ' + t('Огонёк {n}', { n: ladder.fire })
  const cells = status.season?.cells ?? 31
  return t('Календарь') + ' · ' + Math.min(status.season?.day ?? 1, cells) + '/' + cells
}
