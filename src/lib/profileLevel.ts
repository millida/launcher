/* Копия millida-web src/lib/profile-xp.ts: уровень в лаунчере и на сайте обязан совпадать. Правки — сначала там. */
export type XpSourceId = 'hours' | 'achievements' | 'items' | 'friends'

export const XP_RULES: readonly { id: XpSourceId; per: number; cap: number | null }[] = [
  { id: 'hours', per: 10, cap: null },
  { id: 'achievements', per: 40, cap: null },
  { id: 'items', per: 20, cap: null },
  { id: 'friends', per: 5, cap: 200 },
]

export type XpInput = Partial<Record<XpSourceId, number | null | undefined>>
export type XpSource = { id: XpSourceId; count: number; xp: number; per: number; capped: boolean }
export type XpLevel = { level: number; xp: number; from: number; to: number; into: number; need: number; progress: number; sources: XpSource[] }

export const levelCost = (level: number): number => 100 * (Math.floor(Math.max(0, level) / 10) + 1)

export function xpForLevel(level: number): number {
  const l = Math.max(0, Math.floor(level))
  const d = Math.floor(l / 10)
  return 1000 * ((d * (d + 1)) / 2) + (l % 10) * 100 * (d + 1)
}

const whole = (v: number | null | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

export function profileXp(input: XpInput): XpLevel {
  const sources = XP_RULES.map((r) => {
    const count = whole(input[r.id])
    const counted = r.cap == null ? count : Math.min(count, r.cap)
    return { id: r.id, count, xp: counted * r.per, per: r.per, capped: r.cap != null && count >= r.cap }
  })
  const xp = sources.reduce((s, x) => s + x.xp, 0)
  let level = 0
  while (xpForLevel(level + 1) <= xp) level += 1
  const from = xpForLevel(level)
  const to = xpForLevel(level + 1)
  const into = xp - from
  return { level, xp, from, to, into, need: to - xp, progress: into / (to - from), sources }
}
