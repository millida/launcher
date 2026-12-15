import { stopGame } from '../ipc/commands'
import { useGame } from '../state/game'
import { showToast } from '../state/ui'
import { realLaunch } from './launch'
import { t } from '../i18n'

const EXIT_WAIT_MS = 8000

/** Ждём, пока упавшая копия уйдёт из списка запущенных: иначе запуск спросит про «вторую копию». */
export function waitGameGone(profile: string): Promise<boolean> {
  return new Promise((resolve) => {
    const until = Date.now() + EXIT_WAIT_MS
    const tick = () => {
      if (!useGame.getState().list.includes(profile)) return resolve(true)
      if (Date.now() > until) return resolve(false)
      window.setTimeout(tick, 250)
    }
    tick()
  })
}

/** После починки: дождаться, пока прежняя копия закроется, и запустить сборку снова. */
export async function relaunchAfterFix(profile: string): Promise<void> {
  if (useGame.getState().list.includes(profile)) await stopGame(profile).catch(() => {})
  if (!(await waitGameGone(profile))) {
    showToast(t('Сборку починили. Запусти игру'), 'ok')
    return
  }
  showToast(t('Сборку починили — запускаем снова'), 'ok')
  realLaunch(profile)
}
