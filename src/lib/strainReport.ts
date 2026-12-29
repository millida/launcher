import { useUi } from '../state/ui'
import { webviewGpu } from './deviceTier'
import { track } from './telemetry'

/** Окно разгрузилось (`on`), сколько кадров стало после (`after`), вернуло всё назад (`off`). Кто не вернул — без `off`. `start` — запустилось уже разгруженным. */
export function reportStrain(step: 'on' | 'after' | 'off' | 'start', fps: number, ms: number): void {
  track('perf', { what: 'strain', step, screen: useUi.getState().screen, gpu: webviewGpu(), fps: Math.round(fps) }, { durationMs: Math.round(ms) })
}
