// The core opened this window without the GPU because the normal start did not load (webview_health.rs). The player
// is told once per start, and the interface stops asking for WebGL, which is software-only in that mode. The core tries
// the GPU again by itself after a pause; the button does it now.
import { retryGpu } from '../ipc/commands'
import { t } from '../i18n'
import { showToast } from '../state/ui'
import { runWithoutGpu } from './gpuLite'

// After the first screen has painted: a toast raised during mount is lost behind the boot splash.
const TOAST_DELAY_MS = 2500

export function enterEmergencyMode(): void {
  runWithoutGpu()
  setTimeout(() => {
    showToast(t('Аварийный режим: с видеокартой окно не открылось. Позже лаунчер попробует снова'), 'error', false, { label: t('Включить'), run: turnGpuOn })
  }, TOAST_DELAY_MS)
}

export function turnGpuOn(): void {
  retryGpu().catch((e) => {
    console.error('[emergency] the video card was not turned on', e)
    showToast(String(e), 'error', false)
  })
}
