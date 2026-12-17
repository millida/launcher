/** Сводка пинга комнат для телеметрии: медиана и доля плохой связи, без адресов игрока. Регион — часовой пояс системы. */
export interface RoomPingStats {
  what: 'rooms_ping'
  n: number
  median: number
  p75: number
  bad: number
  tz: string
  top: string
}

const pct = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))]

export function roomPingStats(samples: { address: string; ms: number }[], tz: string, topAddresses: string[]): RoomPingStats | null {
  const ms = samples.map((s) => s.ms).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b)
  if (ms.length < 3) return null
  const byAddr = new Map(samples.map((s) => [s.address, s.ms]))
  const top = topAddresses
    .slice(0, 3)
    .map((a) => (byAddr.has(a) ? a.replace(/[^a-z0-9.:-]/gi, '').slice(0, 48) + '=' + Math.round(byAddr.get(a) as number) : ''))
    .filter(Boolean)
    .join(',')
  return { what: 'rooms_ping', n: ms.length, median: pct(ms, 0.5), p75: pct(ms, 0.75), bad: ms.filter((x) => x >= 180).length, tz: tz.slice(0, 40), top }
}
