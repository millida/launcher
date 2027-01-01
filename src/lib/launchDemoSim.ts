/**
 * ТОЛЬКО DEV, превью без Tauri: «Играть» проходит те же этапы, что события ядра (java, files, mod, content),
 * по таймеру. Крестик на экране загрузки (cancelPrelaunch закрывает prelaunch) останавливает симуляцию.
 */
import { useGame } from '../state/game'
import { useUi } from '../state/ui'

const STEPS: Array<{ raw: string; ms: number; count?: number }> = [
  { raw: 'java', ms: 1300 },
  { raw: 'files', ms: 1700 },
  { raw: 'mod', ms: 3200, count: 52 },
  { raw: 'content', ms: 1500 },
]

export async function simulateLaunch() {
  const ui = useUi.getState
  const alive = () => ui().prelaunch.open
  for (let i = 0; i < STEPS.length; i++) {
    const s = STEPS[i]!
    const ticks = 12
    for (let k = 1; k <= ticks; k++) {
      if (!alive()) return
      const f = k / ticks
      ui().setPrelaunch({
        stage: i,
        raw: s.raw,
        pct: Math.round(((i + f) / STEPS.length) * 100),
        msg: s.count ? 'Моды ' + Math.round(s.count * f) + '/' + s.count : null,
      })
      await new Promise((r) => setTimeout(r, s.ms / ticks))
    }
  }
  // Процесс поднят, ядро ждёт окно игры; потом «игра» живёт несколько секунд и закрывается.
  const name = ui().prelaunch.sub || 'demo'
  ui().setPrelaunch({ waiting: name, pct: 100, waitingSince: Date.now(), waitingMs: 6000 })
  await new Promise((r) => setTimeout(r, 7000))
  if (!alive()) return
  useGame.getState().addRunning(name)
  setTimeout(() => useGame.getState().removeRunning(name), 5200)
}
