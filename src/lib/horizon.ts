import { horizonJavaOnce } from '../ipc/commands'
import { track } from './telemetry'
import { showToast } from '../state/ui'
import { apiErrorText } from './apiError'
import { t, tx } from '../i18n'

export const HORIZON_VERSION = '26.3'

export const horizonFits = (version: string, loader: string) => version === HORIZON_VERSION && loader === 'vanilla'

export { horizonReason } from './horizonError'

/** Horizon did not start: no question, the same build starts at once on Java; the core stops defaulting to Horizon after two such failures. */
export async function javaFallback(profile: string, reason: string, relaunch: () => void) {
  track('perf', { what: 'horizon_fallback', reason: tx(reason).slice(0, 120) })
  try {
    await horizonJavaOnce(profile)
  } catch (e) {
    showToast(apiErrorText(e, t('Не удалось сохранить настройку')), 'error')
    return
  }
  showToast(t('Horizon не запустился — играем на Java'), 'ok')
  relaunch()
}
