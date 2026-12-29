import icons from './icons.json'

/**
 * Объёмные пиксельные значки — тот же рисунок, что на сайте (millida-web
 * `scripts/px-icons`, рисует окно 06). Одна буква = одна клетка. `icons.json` —
 * `{ имя: [ширина, клетки подряд, буквы палитры, их цвета подряд] }`: файл едет в
 * стартовом коде. Новый набор сайта — `bun scripts/pack-px-icons.mjs <набор>`.
 */
type Art = [w: number, cells: string, keys: string, colors: string]

export interface Vol {
  w: number
  h: number
  paths: { fill: string; d: string }[]
}

function compile([w, cells, keys, colors]: Art): Vol {
  const by = new Map<string, string[]>()
  const h = cells.length / w
  for (let y = 0; y < h; y++) {
    const row = cells.slice(y * w, y * w + w)
    let x = 0
    while (x < w) {
      const k = keys.indexOf(row[x]!)
      const fill = k < 0 ? '' : '#' + colors.slice(k * 6, k * 6 + 6)
      if (!fill) {
        x++
        continue
      }
      let e = x
      while (e < w && row[e] === row[x]) e++
      const list = by.get(fill) ?? []
      list.push(`M${x} ${y}h${e - x}v1h${x - e}z`)
      by.set(fill, list)
      x = e
    }
  }
  return { w, h, paths: [...by].map(([fill, d]) => ({ fill, d: d.join('') })) }
}

const ART = icons as unknown as Record<string, Art>

/**
 * Значки-предметы лаунчера, у которых есть объёмный рисунок. Значки-действия
 * (стрелки, крестик, галочка, «Играть» в кнопке) остаются плоскими: в 12–16 px
 * объём не читается.
 */
export const VOL_OF: Record<string, string> = {
  'i-hosting': 'hosting',
  'i-blocks': 'catalog',
  'i-server': 'servers',
  'i-shirt': 'skins',
  'i-gem': 'rubies',
  'i-trophy': 'award',
  'i-users': 'friends',
  'i-settings': 'settings',
  'i-msg': 'chats',
  'i-bell': 'bell',
  'i-crown': 'plus',
  'i-user': 'profile',
  'i-headset': 'support',
  'i-search': 'search',
  'i-play': 'game',
  'i-download': 'download',
  'i-login': 'login',
  'i-chest': 'catalog',
  'i-box2': 'box2',
  'i-inbox': 'inbox',
  'i-gift': 'gift',
  'i-flame': 'flame',
  'i-clock': 'clock',
  'i-star': 'star',
  'i-heart': 'heart',
  'i-sparkle': 'sparkle',
  'i-map': 'map',
  'i-lock': 'lock',
  'i-key': 'key',
  'i-shield': 'shield',
  'i-mic': 'mic',
  'i-mic-off': 'mic-off',
  'i-volume': 'volume',
  'i-mute': 'mute',
  'i-music': 'music',
  'i-music-off': 'music-off',
  'i-cape': 'cape',
  'i-wings': 'wings',
  'i-hat': 'hat',
  'i-backpack': 'backpack',
  'i-glasses': 'glasses',
  'i-pants': 'pants',
  'i-shoes': 'shoes',
  'i-paw': 'paw',
  'i-wrench': 'wrench',
  'i-folder': 'folder',
  'i-terminal': 'terminal',
  'i-alert': 'alert',
  'i-link': 'link',
  'i-cross': 'cross',
  'i-ext': 'ext',
  // Разделы гардероба
  'i-ws-looks': 'layers',
  'i-ws-cases': 'catalog',
  'i-ws-shop': 'shop',
  'i-ws-skin': 'skins',
  'i-ws-cape': 'cape',
  'i-ws-head': 'hat',
  'i-ws-body': 'pants',
  'i-ws-back': 'backpack',
  'i-ws-pet': 'paw',
  'i-ws-emote': 'like',
}

const cache = new Map<string, Vol>()

export function volFor(id: string): Vol | null {
  const name = VOL_OF[id]
  const art = name ? ART[name] : undefined
  if (!name || !art) return null
  let v = cache.get(name)
  if (!v) {
    v = compile(art)
    cache.set(name, v)
  }
  return v
}

/**
 * Целый масштаб клетки в коробке `bw×bh`, не меньше 1, и отступ до центра.
 * Коробке хватает 65 % следующего шага: значок 13×13 в 22 px встаёт клеткой 2
 * (26 px, по 2 px за край), а не сжимается до 13 px.
 */
export const GROW = 0.35

export function fit(v: Pick<Vol, 'w' | 'h'>, bw: number, bh: number) {
  const cell = Math.max(1, Math.floor(Math.min(bw / v.w, bh / v.h) + GROW))
  return { cell, ox: Math.floor((bw - v.w * cell) / 2), oy: Math.floor((bh - v.h * cell) / 2) }
}
