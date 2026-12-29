// Окно «моды, с которыми игра не запустится». Ядро остановило запуск до старта игры и прислало
// список: по каждому моду — найти зависимость / обновить под игру / выключить. Грузится по событию
// ядра, не на старте.
import { applyCrashFix } from '../ipc/commands'
import type { ModProblemsNotice } from '../ipc/events'
import { hasTauri } from '../ipc/tauri'
import { t } from '../i18n'
import { uiChoice } from '../state/confirm'
import { useMods } from '../state/mods'
import { openProject } from '../state/project'
import { openHubBuild, openHubSearch } from '../components/playhub/hubTab'
import { showToast } from '../state/ui'
import { realLaunch } from './launch'
import { findProject, searchText } from './modLookup'
import { planFor, windowsFor, type ProblemStep } from './modProblemsPlan'

async function run(profile: string, step: ProblemStep): Promise<boolean> {
  if (step.kind === 'search') {
    useMods.getState().scopeTo(profile)
    openHubSearch('mod', step.text)
    return false
  }
  if (step.kind === 'find') {
    // Ушли в каталог: запуск человек повторит сам, когда поставит. id из файла мода — не адрес его
    // страницы: раньше окно открывало пустую страницу, и «Добавить» на ней отвечало ошибкой 404.
    const slug = await findProject(step.slug)
    useMods.getState().scopeTo(profile)
    if (slug) {
      openHubBuild('mod')
      void openProject(slug, 'mod')
    } else openHubSearch('mod', searchText(step.slug))
    return false
  }
  try {
    await applyCrashFix(profile, step.step, step.arg)
    return true
  } catch (e) {
    showToast(String((e as Error)?.message ?? e).replace(/^Error:\s*/, ''), 'error')
    return false
  }
}

export async function explainModProblems(n: ModProblemsNotice): Promise<void> {
  if (!hasTauri() || !n.problems.length) return
  const { shown, rest } = windowsFor(n.problems)
  let fixed = 0
  for (const problem of shown) {
    const plan = planFor(problem, n.game_version)
    const answer = await uiChoice(plan.message, {
      title: plan.title,
      confirmLabel: plan.primaryLabel,
      altLabel: plan.offLabel,
      cancelLabel: t('Пропустить'),
      danger: false,
    })
    if (answer === 'dismiss') return
    if (answer === 'no') continue
    const step = answer === 'yes' ? plan.primary : plan.off
    if (step.kind !== 'fix') {
      await run(n.profile, step)
      return
    }
    if (await run(n.profile, step)) fixed++
  }
  if (!fixed) {
    showToast(t('Запуск отменён. Жми «Играть» ещё раз, чтобы запустить как есть'))
    return
  }
  if (rest > 0) {
    showToast(t('Готово. Остались моды без починки: {n}', { n: rest }), 'ok')
    return
  }
  showToast(t('Готово — запускаем'), 'ok')
  realLaunch(n.profile)
}
