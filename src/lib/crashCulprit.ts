/**
 * Виновный мод после вылета с неизвестной причиной: чистая логика, без окон и сети
 * (шаги и уведомления — crashCulpritRun.ts).
 *
 * Телеметрия 2.21.0 с 10.12.2026: kind=unknown — 14 509 вылетов (32,4%), у 5 717 ядро назвало
 * подозреваемых, у 5 592 из них ровно один jar. Среди одиночных много библиотек (fabric-api, better_lib,
 * geckolib, supermartijn642corelib): выключить такую — получить «не хватает зависимости» уже у других модов.
 * Поэтому листья (от мода не зависит ни один включённый мод) выключаем сразу, библиотеки не трогаем:
 * обновляем, если есть безопасное обновление, иначе окно с честным словом.
 */
import type { ModDependents, ModFile } from '../ipc/commands'
import type { CrashInfo } from '../ipc/events'
import { pluralForm, t } from '../i18n'
import { modTitle } from './crashWhy'
import { isOwnMod, REPEAT_MS, type GuardAttempt } from './crashGuardPlan'

/** leaf — на моде ничего не держится; library — от него зависят другие; none — подозреваемых нет; many — их несколько. */
export type SuspectRole = 'leaf' | 'library' | 'none' | 'many'

/** Что сказать в окне вылета. dependents: null — узнать не вышло. */
export interface CulpritVerdict {
  role: SuspectRole
  title?: string
  dependents?: number | null
}

export type CulpritMove =
  | { do: 'disable'; role: 'leaf'; file: string; title: string }
  | { do: 'update'; role: 'library'; file: string; title: string; arg: string; dependents: number | null }
  /** verdict: что показать в окне; null — обычное окно вылета без слов о виновнике. */
  | { do: 'window'; role: SuspectRole; verdict: CulpritVerdict | null }

export interface CulpritFacts {
  info: Pick<CrashInfo, 'kind' | 'culprits' | 'actions'>
  /** Моды сборки (list_content). */
  mods: readonly Pick<ModFile, 'name' | 'enabled' | 'title' | 'scanned'>[]
  /** От чего зависят другие (mod_dependents); null — не узнали. */
  dependents: readonly ModDependents[] | null
  history: readonly GuardAttempt[]
  /** Моды, которые игрок вернул кнопкой «Вернуть». */
  kept: readonly string[]
  now: number
}

/** Вылет без названной причины: ядро пишет «unknown», старые события — пусто. */
export const isUnknownKind = (kind: string | null | undefined) => !kind || kind === 'unknown'

const SUFFIX_DISABLE = 'disable-suspect:'
const SUFFIX_UPDATE = 'update-suspect:'

/** Шаги для телеметрии crash_guard: disable-suspect:<jar> или update-suspect:<jar>. */
export const culpritCode = (kind: 'disable' | 'update', file: string) => ((kind === 'disable' ? SUFFIX_DISABLE : SUFFIX_UPDATE) + file).slice(0, 200)

/** Подозреваемые из вылета: уникальные, по порядку ядра. */
export function suspectsOf(info: Pick<CrashInfo, 'culprits'>): string[] {
  return [...new Set((info.culprits ?? []).filter(Boolean))]
}

/** Сборку уже чинили по подозреваемому и она упала снова: молча второй раз не трогаем. */
export function repeatedCulprit(history: readonly GuardAttempt[], now: number): boolean {
  return history.some((a) => a.action === 'auto_after_crash' && now - a.at < REPEAT_MS && (a.steps.startsWith(SUFFIX_DISABLE) || a.steps.startsWith(SUFFIX_UPDATE)))
}

export function culpritMove(f: CulpritFacts): CulpritMove {
  const list = suspectsOf(f.info)
  const none = (): CulpritMove => ({ do: 'window', role: 'none', verdict: { role: 'none' } })
  if (!list.length) return none()
  if (list.length > 1) return { do: 'window', role: 'many', verdict: { role: 'many' } }
  const file = list[0]
  if (isOwnMod(file)) return none()
  const mod = f.mods.find((m) => m.name === file && m.enabled !== false)
  if (!mod) return none()
  const title = mod.title || modTitle(file)
  // Манифест мода не прочитан или список зависимостей не получили — считаем библиотекой.
  const by = f.dependents && mod.scanned ? (f.dependents.find((d) => d.name === file)?.by.length ?? 0) : null
  const role: 'leaf' | 'library' = by === 0 ? 'leaf' : 'library'
  const repeat = repeatedCulprit(f.history, f.now)
  if (role === 'leaf') {
    if (repeat || f.kept.includes(file)) return { do: 'window', role, verdict: null }
    return { do: 'disable', role, file, title }
  }
  const update = (f.info.actions ?? []).find((a) => a.kind === 'set-mod-version' && !!a.arg && a.arg.split('|')[0] === file)
  if (update?.arg && !repeat) return { do: 'update', role, file, title, arg: update.arg, dependents: by }
  return { do: 'window', role, verdict: { role, title, dependents: by } }
}

/** «Скорее всего виноват X, от него зависят N модов». */
export function libraryText(title: string, n: number | null): string {
  if (n === null || n <= 0) return t('Скорее всего виноват {title}, от него могут зависеть другие моды', { title })
  return pluralForm(
    n,
    t('Скорее всего виноват {title}, от него зависит {n} мод', { title, n }),
    t('Скорее всего виноват {title}, от него зависят {n} мода', { title, n }),
    t('Скорее всего виноват {title}, от него зависят {n} модов', { title, n }),
  )
}

/** Слова для окна вылета; library — текст про мод, none и many — «Причину не нашли». */
export function verdictText(v: CulpritVerdict): string {
  if (v.role === 'library' && v.title) return libraryText(v.title, v.dependents ?? null)
  if (v.role === 'leaf' && v.title) return t('Скорее всего виноват {title}', { title: v.title })
  return t('Причину не нашли')
}

/** Уведомление после тихого выключения. */
export const disabledText = (title: string) => t('Выключили {title} — из-за него вылет', { title })

export type ButtonTone = 'primary' | 'secondary' | 'ghost'

/**
 * Тон главных кнопок окна вылета. Про виновника (library — «Найти виновника», none/many — «Отправить отчёт»)
 * главная кнопка одна, остальные тихие. Без вывода — как раньше: главная «Починить сборку»,
 * а при точном исправлении ядра она вторая.
 */
export function crashTones(verdict: Pick<CulpritVerdict, 'role'> | null, hasMainFix: boolean): { repair: ButtonTone; milli: ButtonTone; bisect: ButtonTone; support: ButtonTone } {
  if (!verdict) return { repair: hasMainFix ? 'secondary' : 'primary', milli: 'primary', bisect: 'secondary', support: 'secondary' }
  const lib = verdict.role === 'library' || verdict.role === 'leaf'
  return { repair: 'ghost', milli: 'ghost', bisect: lib ? 'primary' : 'ghost', support: lib ? 'ghost' : 'primary' }
}
