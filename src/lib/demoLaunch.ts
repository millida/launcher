/**
 * ТОЛЬКО DEV, браузерный предпросмотр: замороженные состояния запуска для
 * проверки глазами без Tauri. Подключается из preview.ts под import.meta.env.DEV.
 *
 *   ?preview=user&launch=installing           — «Играть» с ходом подготовки и крестиком
 *   ?preview=user&launch=opening              — игра запущена, окна ещё нет: сколько осталось; `late` — дольше обычного
 *   ?preview=user&launch=running              — выбранная сборка в игре, «Остановить»
 *   ?preview=user&launch=installing&screen=playhub — тот же ход тостом вне лобби
 *   ?preview=user&launch=scene                — весь запуск: ход 0→100 за 5 с, игра открыта, через 4 с закрыта; `cancel` — отмена на 55 %
 *   window.__launchDemo('scene' | 'cancel')   — то же ещё раз, без перезагрузки
 */
import { useUi } from '../state/ui'
import type { ScreenId } from '../state/ui'
import { useGame } from '../state/game'
import { useLobby } from '../state/lobbyMode'
import { useProfiles } from '../state/profiles'

const SCREENS: ScreenId[] = ['play', 'playhub', 'builds', 'skins', 'rubies', 'friends', 'settings', 'hosting', 'premium']

function play(name: string, cancel: boolean) {
  const from = performance.now()
  const ui = useUi.getState()
  const tick = () => {
    const pct = Math.min(100, Math.round((performance.now() - from) / 50))
    if (cancel && pct >= 55) return ui.setPrelaunch({ open: false })
    ui.setPrelaunch({ open: true, sub: name, stage: pct < 40 ? 1 : 2, pct, msg: null, mode: 'launch', waiting: pct >= 100 ? name : undefined })
    if (pct < 100) return void setTimeout(tick, 60)
    setTimeout(() => {
      useGame.getState().setList([name])
      ui.setPrelaunch({ open: false, waiting: undefined })
      setTimeout(() => useGame.getState().setList([]), 4000)
    }, 1500)
  }
  tick()
}

function whenProfiles(run: (name: string) => void) {
  const first = useProfiles.getState().profiles[0]
  if (first) return run(first.name)
  const stop = useProfiles.subscribe((s) => {
    if (!s.profiles[0]) return
    stop()
    run(s.profiles[0].name)
  })
  void useProfiles.getState().refresh()
}

export function installLaunchDemo(kind: string | null, screen: string | null) {
  whenProfiles((name) => {
    useLobby.getState().pick({ kind: 'build', name })
    if (kind === 'installing')
      useUi.getState().setPrelaunch({ open: true, sub: name, stage: 2, pct: 82, msg: null, mode: 'launch' })
    if (kind === 'opening' || kind === 'late')
      useUi.getState().setPrelaunch({ open: true, sub: name, stage: 3, pct: 100, msg: null, mode: 'launch', waiting: name, waitingSince: Date.now() - (kind === 'late' ? 50_000 : 12_000), waitingMs: 40_000 })
    ;(window as unknown as { __launchDemo?: (kind: string) => void }).__launchDemo = (k) => play(name, k === 'cancel')
    if (kind === 'scene' || kind === 'cancel') setTimeout(() => play(name, kind === 'cancel'), 3000)
    if (kind === 'running') useGame.getState().setList([name])
    const target = SCREENS.find((s) => s === screen)
    if (target) useUi.getState().setScreen(target)
  })
}
