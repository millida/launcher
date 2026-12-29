// Что предложить игроку про мод, с которым загрузчик откажется стартовать. Чистая логика: окно и
// сеть живут в modProblems.ts. Починка — те же шаги ядра, что на экране вылета (apply_crash_fix).
import type { ModProblem } from '../ipc/events'
import { t } from '../i18n'

/** Больше окон подряд не показываем: сборка с десятком таких модов сломана иначе, и это решает человек. */
export const MAX_PROBLEM_WINDOWS = 4

export type ProblemStep =
  | { kind: 'find'; slug: string }
  | { kind: 'search'; text: string }
  | { kind: 'fix'; step: 'set-mod-version' | 'disable-mod'; arg: string }

export interface ProblemPlan {
  title: string
  message: string
  /** «yes» окна. */
  primaryLabel: string
  primary: ProblemStep
  /** «alt» окна: выключить мод; у пары, которая не уживается, — второй из двух. */
  offLabel: string
  off: ProblemStep
}

/** Имя мода без версии и расширения: sodium-fabric-0.5.3.jar → sodium-fabric. */
const bare = (file: string) => file.replace(/\.jar(\.disabled)?$/i, '').replace(/[-_+ ]v?\d.*$/, '') || file

/** Maven-диапазон мода в читаемый вид: «[1.20,1.20.2]» → «1.20–1.20.2», «[1.20,)» → «≥1.20». */
function mavenText(spec: string): string {
  const parts: string[] = []
  const re = /([[(])([^\])]*)([\])])/g
  for (let m = re.exec(spec); m; m = re.exec(spec)) {
    const [, open, inner, close] = m
    const items = inner.split(',').map((x) => x.trim())
    const lo = items[0]
    const hi = items.length > 1 ? items[items.length - 1] : ''
    if (items.length === 1) parts.push(lo)
    else if (lo && hi && open === '[' && close === ']') parts.push(`${lo}–${hi}`)
    else parts.push([lo && `${open === '[' ? '≥' : '>'}${lo}`, hi && `${close === ']' ? '≤' : '<'}${hi}`].filter(Boolean).join(' ') || '*')
  }
  return parts.join(', ')
}

/** Диапазон версий игры из манифеста мода для человека: maven-скобки читаются, остальное как есть. */
export function readableRange(need: string): string {
  return need
    .split('||')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((a) => (/^[[(]/.test(a) && /[\])]$/.test(a) ? mavenText(a) : a))
    .join(', ')
}

/** Требование к версии мода («>=0.9.4 <0.10», «=1.2») для человека: «≥0.9.4 <0.10», «1.2». */
export function readablePredicate(range: string): string {
  return range
    .split(/\s+/)
    .map((c) => c.replace(/^>=/, '≥').replace(/^<=/, '≤').replace(/^=+/, ''))
    .join(' ')
}

const verNum = (v: string) => v.split('.').map((x) => parseInt(x, 10) || 0)
function cmpVer(a: string, b: string): number {
  const [x, y] = [verNum(a), verNum(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** Диапазон, который Maven (а с ним Forge) не принимает: больше двух границ в скобках или нижняя выше верхней.
 *  Forge с таким описанием мод не грузит, поэтому это ошибка автора мода, а не диапазон для показа. */
export function brokenRange(need: string): boolean {
  const re = /[[(]([^\])]*)[\])]/g
  for (let m = re.exec(need); m; m = re.exec(need)) {
    const items = m[1].split(',').map((x) => x.trim())
    if (items.length > 2) return true
    if (items.length === 2 && items[0] && items[1] && cmpVer(items[0], items[1]) > 0) return true
  }
  return false
}

export function planFor(p: ModProblem, game: string): ProblemPlan {
  const name = p.title && p.title !== p.file ? p.title : bare(p.file)
  const off: ProblemStep = { kind: 'fix', step: 'disable-mod', arg: p.file }
  const offLabel = t('Выключить {mod}', { mod: name })
  if (p.kind === 'missing_dep') {
    return {
      title: t('Моду {mod} нужен {dep}', { mod: name, dep: p.need }),
      message: t('Сами не нашли. Игра с ним не запустится.'),
      primaryLabel: t('Найти {dep}', { dep: p.need }),
      primary: { kind: 'find', slug: p.need },
      offLabel,
      off,
    }
  }
  if (p.kind === 'clash') {
    const other = p.dep || bare(p.need)
    return {
      title: t('{mod} и {other} вместе не запускаются', { mod: name, other }),
      message: t('Стоит {have}, нужна {range}. Сами не подобрали.', { have: p.have ?? '', range: readablePredicate(p.range ?? '') }),
      primaryLabel: offLabel,
      primary: off,
      offLabel: t('Выключить {mod}', { mod: other }),
      off: { kind: 'fix', step: 'disable-mod', arg: p.need },
    }
  }
  if (p.kind === 'wrong_dep') {
    const dep = p.dep || p.need
    return {
      // Просит не другой мод, а загрузчик или сама игра: называть некого, кроме самого мода.
      title: name === dep ? t('{mod} — не для {game}', { mod: name, game }) : t('Моду {mod} нужна другая версия {dep}', { mod: name, dep }),
      message: t('Стоит {have}, нужна {range}. Сами не подобрали.', { have: p.have ?? '', range: readablePredicate(p.range ?? '') }),
      primaryLabel: t('Найти {dep}', { dep }),
      primary: { kind: 'find', slug: p.need },
      offLabel,
      off,
    }
  }
  return {
    title: t('{mod} — не для {game}', { mod: name, game }),
    message: brokenRange(p.need)
      ? t('У мода ошибка в описании версий — Forge его не загрузит. Выключи мод или дождись исправления от автора')
      : t('Мод собран под {range}. Игра с ним не запустится.', { range: readableRange(p.need) }),
    // Сам лаунчер замену уже искал: «Обновить» повторило бы ту же неудачу. Поиск по сборке покажет мод под эту игру или похожие.
    primaryLabel: p.tried ? t('Найти {dep}', { dep: name }) : t('Обновить'),
    primary: p.tried ? { kind: 'search', text: name } : { kind: 'fix', step: 'set-mod-version', arg: `${p.file}|*` },
    offLabel,
    off,
  }
}

/** Что показываем и сколько осталось за окном. */
export function windowsFor(problems: ModProblem[]): { shown: ModProblem[]; rest: number } {
  const shown = problems.slice(0, MAX_PROBLEM_WINDOWS)
  return { shown, rest: problems.length - shown.length }
}
