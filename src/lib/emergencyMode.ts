// The core opened this window without the GPU because the normal start did not load (webview_health.rs). The player
// is told once per start, and the interface stops asking for WebGL, which is software-only in that mode.
import { runWithoutGpu } from './gpuLite'
import { showToast } from '../state/ui'
import { t } from '../i18n'

// After the first screen has painted: a toast raised during mount is lost behind the boot splash.
const TOAST_DELAY_MS = 2500

export function enterEmergencyMode(): void {
  runWithoutGpu()
  setTimeout(() => {
    showToast(t('Аварийный режим: окно лаунчера открылось без видеоускорения, обычный запуск не загрузился. Анимации могут идти медленнее. После обновления лаунчер снова попробует обычный режим'), 'error', false)
  }, TOAST_DELAY_MS)
}
