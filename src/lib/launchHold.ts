import { hasTauri } from '../ipc/tauri'
import { showFromTray } from '../ipc/commands'
import { registerUnloadHold } from './unloadHold'

// «Играть» нажата, а ядро ещё не получило запуск: страница обновляет сборку, ставит пресет
// графики, входит в аккаунт. Крестик в этот момент уничтожал окно вместе с подготовкой —
// игра не стартовала, а ошибку запуска (вход, сеть) никто не видел. Пока подготовка идёт,
// окно только прячется (страница не засыпает), а выгружается, когда запуск ушёл в ядро.
let busy = false
/// Работа перед самим запуском: сборка под версию, моды FPS, проверка места. Запуска ещё нет, но окно нужно так же.
let preparing = 0
const subs = new Set<() => void>()
const held = (): boolean => busy || preparing > 0

function change(apply: () => void): void {
  const before = held()
  apply()
  if (before !== held()) subs.forEach((cb) => cb())
}

export const launchBusy = (): boolean => busy

export function setLaunchBusy(next: boolean): void {
  change(() => {
    busy = next
  })
}

/// Держит окно, пока идёт `work`, и ещё мгновение после: следующий шаг («сборка готова» → запуск) берёт
/// своё удержание уже потом, и в просвете между ними спрятанное окно успевало выгрузиться.
export async function holdForLaunch<T>(work: () => Promise<T>): Promise<T> {
  change(() => preparing++)
  try {
    return await work()
  } finally {
    setTimeout(() => change(() => preparing--), HANDOVER_MS)
  }
}
const HANDOVER_MS = 50

registerUnloadHold(
  () => (held() ? 'launch' : null),
  (cb) => {
    subs.add(cb)
    return () => {
      subs.delete(cb)
    }
  },
)

/// Запуск не удался, пока окно спрятано в трей: тост в спрятанном окне никто не увидит, и оно выгрузится
/// следом. Поэтому окно показывается — игрок узнаёт, почему игра не открылась.
export function surfaceLaunchFailure(): void {
  if (!hasTauri() || typeof document === 'undefined' || document.visibilityState !== 'hidden') return
  void showFromTray().catch((e) => console.warn('[launch] the window was not shown after a failed launch', e))
}
