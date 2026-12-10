import type { DailyStatus } from '../../lib/rubies'
import { t } from '../../i18n'
import { ladderOf } from './streak'

/**
 * Подпись плитки «Магазин» в декабре. С огоньком — сам огонёк («Календарь · Огонёк 5»): число клеток
 * сезона у календаря v3 ничего не значит, а у тестовых часов давало «31/31» на третий день декабря.
 * Старый ответ без `ladder` — открытые клетки сезона, как раньше.
 */
export function calendarTileText(status: Pick<DailyStatus, 'ladder' | 'season'>, timer?: string): string {
  const ladder = ladderOf(status)
  // С таймером «Календарь · Огонёк 5 · 4:24:47» не помещалось в плитку 196 px (Максим Руденко,
  // 07.12.2026): огонёк и таймер и так говорят о календаре, слово уходит.
  if (ladder && timer) return t('Огонёк {n}', { n: ladder.fire }) + ' · ' + timer
  if (ladder) return t('Календарь') + ' · ' + t('Огонёк {n}', { n: ladder.fire })
  if (timer) return calendarTileText(status) + ' · ' + timer
  const cells = status.season?.cells ?? 31
  return t('Календарь') + ' · ' + Math.min(status.season?.day ?? 1, cells) + '/' + cells
}
