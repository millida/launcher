import { create } from 'zustand'
import { scanImports, type FoundInstance } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { DEMO_USER } from '../lib/demo'
import { useProfiles } from './profiles'

/** Показ в браузере: ядра нет, «нашли» две сборки. */
const DEMO_FOUND: FoundInstance[] = [
  { name: 'Industrial', version: '1.12.2', loader: 'forge', path: '/demo/1', source: 'TLauncher' },
  { name: 'Моя старая сборка', version: '1.21.1', loader: 'fabric', path: '/demo/2', source: 'Prism', movable: true },
]

const demoFound = (): FoundInstance[] => {
  const n = Number(new URLSearchParams(location.search).get('found')) || DEMO_FOUND.length
  const names = ['Create Живые механизмы', 'RLCraft', 'Pixelmon', 'SkyFactory 4', 'All the Mods 10', 'Better MC', 'Cobblemon', 'Prominence II', 'Vault Hunters', 'GregTech', 'Тёмная зима', 'Кубы и магия']
  const versions = ['1.20.1', '1.12.2', '1.16.5', '1.12.2', '1.21.1', '1.20.1', '1.21.1', '1.20.1', '1.18.2', '1.7.10', '1.19.2', '1.21.1']
  const from = ['CurseForge', 'Modrinth App', 'Prism', 'TLauncher']
  return [...DEMO_FOUND, ...names.map((name, i) => ({ name, version: versions[i]!, loader: i % 3 ? 'forge' : 'fabric', path: '/demo/more' + i, source: from[i % 4]!, movable: i % 4 === 1 || i % 4 === 2 }))].slice(0, n)
}

/**
 * Сборки других лаунчеров — одним списком для плитки «Импорт» и её окна (владелец 26.12.2026: «написано, что две сборки
 * можно перенести, а оно мне не предлагает»). Раньше каждый искал сам, и число на плитке расходилось со списком.
 */
export const useFoundBuilds = create<{ list: FoundInstance[] | null; failed: boolean }>(() => ({ list: null, failed: false }))

let last = 0
export async function scanFound(): Promise<void> {
  const mine = ++last
  try {
    const list = hasTauri() ? await scanImports() : import.meta.env.DEV && DEMO_USER ? demoFound() : []
    if (mine === last) useFoundBuilds.setState({ list, failed: false })
  } catch (e) {
    console.error('[found-builds]', e)
    if (mine === last) useFoundBuilds.setState((s) => ({ list: s.list ?? [], failed: true }))
  }
}

/** Сборки из папки, которую показал человек: к найденным, без повторов. */
export function addFound(more: FoundInstance[]) {
  useFoundBuilds.setState((s) => ({ list: [...(s.list ?? []), ...more.filter((x) => !(s.list ?? []).some((c) => c.path === x.path && c.name === x.name))], failed: false }))
}

export const freshFound = (list: FoundInstance[] | null, have: readonly { name: string }[]): FoundInstance[] => {
  const names = new Set(have.map((p) => p.name))
  return (list ?? []).filter((x) => !names.has(x.name))
}

/** То, чего в Millida ещё нет: это число стоит на плитке, эти же строки — в окне. */
export function useFreshFound(): FoundInstance[] {
  const list = useFoundBuilds((s) => s.list)
  const have = useProfiles((s) => s.profiles)
  return freshFound(list, have)
}
