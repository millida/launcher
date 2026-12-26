import { hasTauri } from '../ipc/tauri'
import { forgetAutoAdded } from './autoadd'
import { writeAutoAdd } from './autoaddPref'
import { track } from './telemetry'

/** «Добавлять серверы в список игры» in the settings. Turned on, the servers come back with the next launch. */
export function setServerAutoAdd(on: boolean): void {
  writeAutoAdd(on)
  track('perf', { what: 'server_autoadd', on })
  if (!on && hasTauri()) void forgetAutoAdded().catch((e) => console.warn('[autoadd] forget', e))
}
