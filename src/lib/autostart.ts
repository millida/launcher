import { autostartSet, autostartState } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { writePref } from './prefs'

/** Ответ человека или итог первого включения: '1' — включён, '0' — выключен или система отказала. */
const ASKED_KEY = 'm-autostart'

const settled = (): boolean => {
  try {
    return localStorage.getItem(ASKED_KEY) !== null
  } catch {
    return true
  }
}

const remember = (on: boolean) => {
  try {
    localStorage.setItem(ASKED_KEY, on ? '1' : '0')
  } catch {
    /* без хранилища выбор живёт до перезапуска */
  }
}

/**
 * Новичку запуск вместе с системой включаем сразу, без вопроса (владелец 26.12.2026). Кто раньше ответил «Не нужно»
 * или выключил сам, у того не трогаем. Система отказала — молчим и больше не пробуем.
 */
export async function autostartForNewcomer(): Promise<void> {
  if (!hasTauri() || settled()) return
  remember(false)
  const on = await autostartSet(true)
  remember(on)
  // При первом старте вместе с системой ядро скажет об этом один раз, с кнопкой «Выключить».
  if (on) writePref('m-autostart-note', 'due')
}

export async function autostartOn(): Promise<boolean> {
  if (!hasTauri()) return false
  return autostartState().catch(() => false)
}

export async function setAutostart(on: boolean): Promise<boolean> {
  const got = await autostartSet(on)
  remember(got)
  return got
}
