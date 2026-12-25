/**
 * Запасной скин героя: последний удачный скин игрока с этого компьютера, а без него — стандартный из сборки.
 * Служба скинов не ответила — фигура стоит в нём, пока не придёт настоящий: без картинки движок не рисует
 * ни тело, ни надетые вещи, и лобби было пустым (24.12.2026).
 */
const KEY = 'm-spare-skin'
const STOCK = { url: '/skins/steve.png', slim: false }

export interface SpareSkin {
  url: string
  slim: boolean
}

export function spareSkin(nick: string): SpareSkin {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null') as { nick?: string; url?: string; slim?: boolean } | null
    if (kept?.nick === nick && kept.url?.startsWith('data:image/png')) return { url: kept.url, slim: !!kept.slim }
  } catch {}
  return STOCK
}

export function keepSpareSkin(nick: string, picture: HTMLImageElement, slim: boolean): void {
  try {
    const c = document.createElement('canvas')
    c.width = picture.naturalWidth
    c.height = picture.naturalHeight
    // HD-скин в память браузера не кладём: запасному хватает обычного размера.
    if (!c.width || c.width > 128) return
    c.getContext('2d')?.drawImage(picture, 0, 0)
    localStorage.setItem(KEY, JSON.stringify({ nick, slim, url: c.toDataURL('image/png') }))
  } catch {}
}
