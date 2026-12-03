// Что предложить игроку про мод, с которым загрузчик откажется стартовать. Чистая логика: окно и
// сеть живут в modProblems.ts. Починка — те же шаги ядра, что на экране вылета (apply_crash_fix).
import type { ModProblem } from '../ipc/events'
import { t } from '../i18n'

/** Больше окон подряд не показываем: сборка с десятком таких модов сломана иначе, и это решает человек. */
export const MAX_PROBLEM_WINDOWS = 4

export type ProblemStep =
  | { kind: 'find'; slug: string }
  | { kind: 'fix'; step: 'set-mod-version' | 'disable-mod'; arg: string }

export interface ProblemPlan {
  title: string
  message: string
  /** «yes» окна. */
  primaryLabel: string
  primary: ProblemStep
  /** «alt» окна: всегда выключить мод. */
  offLabel: string
  off: ProblemStep
}

/** Имя мода без версии и расширения: sodium-fabric-0.5.3.jar → sodium-fabric. */
const bare = (file: string) => file.replace(/\.jar(\.disabled)?$/i, '').replace(/[-_+ ]v?\d.*$/, '') || file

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
  return {
    title: t('{mod} — не для {game}', { mod: name, game }),
    message: t('Мод собран под {range}. Игра с ним не запустится.', { range: p.need.replace(/\s*\|\|\s*/g, ', ') }),
    primaryLabel: t('Обновить'),
    primary: { kind: 'fix', step: 'set-mod-version', arg: `${p.file}|*` },
    offLabel,
    off,
  }
}

/** Что показываем и сколько осталось за окном. */
export function windowsFor(problems: ModProblem[]): { shown: ModProblem[]; rest: number } {
  const shown = problems.slice(0, MAX_PROBLEM_WINDOWS)
  return { shown, rest: problems.length - shown.length }
}
