import { listenWindowVisibility } from '../ipc/events'
import { hasTauri, tauri } from '../ipc/tauri'
import { useGame } from '../state/game'
import { introOver } from './boot'
import { playThrough, rescueFrames, startGate, tellFocus, tellGate } from './renderGate'

/** Соединяет выключатель окна (renderGate) с самим окном и игрой. */
export function initRenderGate() {
  if (typeof window === 'undefined') return
  // Ручка для scripts/perf: показ переключает экраны без поиска кнопок. В релиз не входит.
  if (import.meta.env.DEV) void import('../state/ui').then((m) => Object.assign(window, { __ui: m.useUi }))
  const playing = () => useGame.getState().list.length > 0
  void introOver().then(playThrough())
  startGate({
    hidden: document.hidden,
    // В обычном браузере (показ) фокуса у страницы может не быть: там окно живёт и без него.
    focused: document.hasFocus() || !hasTauri(),
    // Показ черновика тоже: его окно без Tauri стояло позади других и тратило 45–65 % процессора (24.12.2026).
    blurQuiet: true,
    game: playing(),
  })
  document.addEventListener('visibilitychange', () => {
    tellGate({ hidden: document.hidden })
    rescueFrames()
  })
  window.addEventListener('focus', () => {
    tellFocus(true)
    rescueFrames()
  })
  window.addEventListener('blur', () => tellFocus(false))
  useGame.subscribe(() => tellGate({ game: playing() }))
  void listenWindowVisibility((visible) => {
    tellGate({ shown: visible })
    if (!visible) tellFocus(false)
  })
  // Фокус самого окна: DOM-события WebView2 приходят не всегда, когда
  // фокус уходит в игру из соседнего процесса.
  const w = tauri()?.window?.getCurrentWindow() as unknown as
    | { onFocusChanged?: (h: (e: { payload: boolean }) => void) => Promise<() => void> }
    | undefined
  if (w?.onFocusChanged) void w.onFocusChanged((e) => tellFocus(!!e.payload)).catch(() => {})
}
