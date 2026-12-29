import type { FoundInstance } from '../ipc/commands'
import { openFirstStart, useFirstStart } from '../state/firstStart'
import { useUi } from '../state/ui'

const FOUND: FoundInstance[] = [
  { name: 'Выживание с друзьями', version: '1.21.1', loader: 'fabric', path: '/tl', source: 'TLauncher' },
  { name: 'All the Mods 9', version: '1.20.1', loader: 'forge', path: '/cf/atm9', source: 'CurseForge' },
  { name: 'Pixelmon', version: '1.16.5', loader: 'forge', path: '/cf/pix', source: 'CurseForge' },
  { name: 'Fabulously Optimized', version: '26.3', loader: 'fabric', path: '/mr/fo', source: 'Modrinth App' },
  { name: 'Техно', version: '1.12.2', loader: 'forge', path: '/prism/t', source: 'Prism Launcher' },
  { name: 'Хардкор', version: '1.21.4', loader: 'vanilla', path: '/tl/2', source: 'TL Legacy' },
  { name: 'Create', version: '1.20.1', loader: 'fabric', path: '/prism/c', source: 'Prism Launcher' },
  { name: 'Скайблок', version: '1.19.2', loader: 'forge', path: '/mc', source: 'MultiMC' },
  { name: 'Мини-игры', version: '1.8.9', loader: 'vanilla', path: '/x/1', source: 'TLauncher' },
  { name: 'RLCraft', version: '1.12.2', loader: 'forge', path: '/x/2', source: 'CurseForge' },
  { name: 'Better MC', version: '1.20.1', loader: 'forge', path: '/x/3', source: 'CurseForge' },
  { name: 'Свой мир', version: '1.21.11', loader: 'vanilla', path: '/x/4', source: 'TLauncher' },
]

/** Показ первого запуска в браузере: ядра нет, поэтому находка и перенос ненастоящие. */
export function showFirstStart(phase: string, found: number): void {
  for (const k of Object.keys(localStorage)) if (/^m-(onb-done|first-|last-|lobby-mode)/.test(k)) localStorage.removeItem(k)
  const open = () => {
    void openFirstStart()
    const list = phase === 'move' ? FOUND.slice(0, found) : []
    useFirstStart.setState({ found: list, marks: {}, moved: [], phase: list.length ? 'move' : 'play' })
  }
  const go = () => (useUi.getState().logged ? open() : void setTimeout(go, 100))
  go()
}

export const demoBring = (it: FoundInstance) => new Promise<{ name: string; left: string[] }>((ok) => setTimeout(() => ok({ name: it.name, left: [] }), 900))
