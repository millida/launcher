/**
 * Готовые профили «Millida <версия>» (экран «Версии», 07.12.2026).
 *
 * Человек выбирает карточку и подверсию — загрузчик, наш мод, моды на FPS и
 * ViaFabricPlus ставятся сами. Точные версии файлов — в `docs/VERSION-PRESETS.md`:
 *  - наш мод — вариант из cdn.millida.net/mod/variants.json (`mod`);
 *  - моды на FPS — таблица `src-tauri/src/engine/game/perf-profiles.json`, её ставит `setFpsBoost`;
 *  - ViaFabricPlus — релиз Modrinth `via` (только Fabric и только с 1.19.3).
 * В списке подверсий стоят только проверенные наборы (`verified`): мод прошёл ворота запуска
 * в CI мода (`boot` в build.yml) или набрал живую аудиторию (docs/module-coverage.md).
 */
export type PresetLoader = 'fabric' | 'forge'

export interface PresetSub {
  /** Версия игры. */
  mc: string
  loader: PresetLoader
  /** Вариант нашего мода в variants.json. */
  mod: string
  /** Версия ViaFabricPlus на Modrinth: пусто, если для этой версии её нет. */
  via?: string
  verified: boolean
}

export interface PresetCard {
  /** «1.21», «26» — подпись «Millida {id}» и ключ памяти выбора. */
  id: string
  /** Обложка из public/version-covers; нет файла — пиксельная плита. */
  cover?: string
  /** Цвет плиты и подложки обложки. */
  color: string
  subs: PresetSub[]
}

export const PRESET_CARDS: PresetCard[] = [
  {
    id: '26', cover: '/version-covers/26.jpg', color: '#e0457b',
    subs: [
      { mc: '26.3', loader: 'fabric', mod: 'fabric-26.3', via: 'SEqOLZ4C', verified: true },
      { mc: '26.2', loader: 'fabric', mod: 'fabric-26.2', via: 'wvLPUTIv', verified: true },
      { mc: '26.1.2', loader: 'fabric', mod: 'fabric-26.1', via: 'G5gLDVZ9', verified: true },
    ],
  },
  {
    id: '1.21', cover: '/version-covers/121.jpg', color: '#d9822b',
    subs: [
      { mc: '1.21.11', loader: 'fabric', mod: 'fabric-1.21.11', via: 'RM6hveoK', verified: true },
      { mc: '1.21.8', loader: 'fabric', mod: 'fabric-1.21.8', via: 'A9NeiMwQ', verified: false },
      { mc: '1.21.4', loader: 'fabric', mod: 'fabric-1.21.4', via: '8sPJsNcy', verified: true },
      { mc: '1.21.1', loader: 'fabric', mod: 'fabric-1.21.1', via: 'CW9eLvKd', verified: true },
    ],
  },
  {
    id: '1.8', cover: '/version-covers/18.jpg', color: '#2f7fd6',
    subs: [{ mc: '1.8.9', loader: 'forge', mod: 'forge-1.8.9', verified: true }],
  },
  {
    id: '1.20', cover: '/version-covers/120.jpg', color: '#e08a3c',
    subs: [
      { mc: '1.20.1', loader: 'fabric', mod: 'fabric-1.20.1', via: 'PdXzP7Px', verified: true },
      { mc: '1.20.4', loader: 'fabric', mod: 'fabric-1.20.4', via: 'r0CEt6Zp', verified: false },
    ],
  },
  {
    id: '1.19', cover: '/version-covers/119.jpg', color: '#3a9ad9',
    subs: [{ mc: '1.19.2', loader: 'fabric', mod: 'fabric-1.19.2', verified: false }],
  },
  {
    id: '1.7', cover: '/version-covers/17.jpg', color: '#c9772e',
    subs: [{ mc: '1.7.10', loader: 'forge', mod: 'forge-1.7.10', verified: true }],
  },
  {
    id: '1.18', cover: '/version-covers/118.jpg', color: '#4f9f4a',
    subs: [{ mc: '1.18.2', loader: 'fabric', mod: 'fabric-1.18.2', verified: false }],
  },
  {
    id: '1.16', cover: '/version-covers/116.jpg', color: '#b8382d',
    subs: [{ mc: '1.16.5', loader: 'fabric', mod: 'fabric-1.16.5', verified: true }],
  },
  {
    id: '1.17', cover: '/version-covers/117.jpg', color: '#7a54c9',
    subs: [{ mc: '1.17.1', loader: 'fabric', mod: 'fabric-1.17.1', verified: false }],
  },
  {
    id: '1.12', cover: '/version-covers/112.jpg', color: '#2fb49a',
    subs: [{ mc: '1.12.2', loader: 'forge', mod: 'forge-1.12.2', verified: true }],
  },
]

/** Подверсии с проверенным набором, свежая первой. */
export function verifiedSubs(card: PresetCard): PresetSub[] {
  const key = (v: string) => v.split('.').map((n) => parseInt(n, 10) || 0)
  const cmp = (a: string, b: string) => {
    const x = key(a)
    const y = key(b)
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0)
    return 0
  }
  return card.subs.filter((s) => s.verified).sort((a, b) => cmp(a.mc, b.mc))
}

/** Карточка без проверенного набора: на ней «Скоро», запуска нет. */
export const isSoon = (card: PresetCard): boolean => verifiedSubs(card).length === 0

export const presetProfileName = (sub: PresetSub): string => 'Millida ' + sub.mc

const PICK_KEY = 'm-ver-pick'

/** Выбранная подверсия карточки: запомненная, если она всё ещё в списке, иначе самая свежая проверенная. */
export function pickedSub(card: PresetCard, picks: Record<string, string>): PresetSub | null {
  const list = verifiedSubs(card)
  return list.find((s) => s.mc === picks[card.id]) || list[0] || null
}

export function readPicks(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) || '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

export function writePicks(p: Record<string, string>) {
  try {
    localStorage.setItem(PICK_KEY, JSON.stringify(p))
  } catch {}
}

export type VersionSort = 'popular' | 'new' | 'old'

export function sortCards(cards: PresetCard[], sort: VersionSort): PresetCard[] {
  const num = (c: PresetCard) => parseFloat(c.id.replace(/^(\d+)\.?(\d*).*/, (_, a, b) => a + '.' + (b || '0').padStart(2, '0')))
  const out = [...cards]
  if (sort === 'new') return out.sort((a, b) => num(b) - num(a))
  if (sort === 'old') return out.sort((a, b) => num(a) - num(b))
  return out // «Популярные» — порядок списка, как у Lunar
}
