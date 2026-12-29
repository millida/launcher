import { catName } from '../state/servers'
import { serverTint } from '../components/catalog/itemView'
import type { SnapshotServer } from './snapshot'

/** Цвет подложки и волны по режиму сервера; режим не узнали — оттенок от имени, как раньше. */
const TINT: Record<string, string> = {
  SURVIVAL: '#2f7a3f', VANILLA: '#4a7a3a', ANARCHY: '#8a2f2f', PVP: '#9a3f2a', MINIGAMES: '#7a3fa0', SKYBLOCK: '#2f6aa8',
  MMORPG: '#a0702f', ROLEPLAY: '#a0702f', CREATIVE: '#2f8a8a', MODDED: '#5a4aa0', TECHNIC: '#4a6a80', ECONOMY: '#8a7a2f',
  FACTIONS: '#7a2f5a', HARDCORE: '#6a1f2f', ONEBLOCK: '#2f8a5a', ADVENTURE: '#7a5a2f',
}

export function modeTint(sv: Pick<SnapshotServer, 'cat' | 'slug' | 'name' | 'ip'>): string {
  const code = Object.entries(catName()).find(([, v]) => v === sv.cat)?.[0]
  return (code && TINT[code]) || serverTint(sv.slug || sv.name || sv.ip)
}

/** Тёмные цвета MOTD (чёрный, тёмно-синий) на тёмной волне не читаются: такой кусок рисуем белым. */
export function readableColor(hex: string | undefined): string | undefined {
  if (!hex) return undefined
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum < 0.32 ? undefined : hex
}
