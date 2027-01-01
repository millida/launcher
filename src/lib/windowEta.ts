// The stretch between «the process started» and «the game showed its window» is 10–80 s of silence. Players took it for
// «nothing happens»: on 31.12.2026, 1 259 of the 1 422 people whose game ended without a window in 3.5 hours had pressed
// «Остановить» themselves, and 7 of 10 pressed «Играть» again within three minutes. So the wait has a length on screen.
// The length is this build's own last wait: a modded pack and a clean version differ tenfold.
const KEY = 'm-window-ms'
const KEEP = 40
/** The median of a first start (31.12.2026: Fabric 26 s, vanilla 15 s, Forge 12 s), a little over it: early is better than late. */
export const FIRST_WINDOW_MS = 30_000
const SHORTEST_MS = 3_000
const LONGEST_MS = 240_000
/** The bar stops here until the window is really up. */
const NEARLY = 92

const clamp = (ms: number) => Math.max(SHORTEST_MS, Math.min(LONGEST_MS, Math.round(ms)))

function readAll(): Array<[string, number]> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v.filter((x): x is [string, number] => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1])) : []
  } catch {
    return []
  }
}

export function expectedWindowMs(profile: string): number {
  const known = readAll().find(([name]) => name === profile)
  return known ? clamp(known[1]) : FIRST_WINDOW_MS
}

/** The newest wait counts for half: one start on a busy disk must not stretch the next ten. */
export function rememberWindowMs(profile: string, ms: number): void {
  if (!profile || !Number.isFinite(ms) || ms <= 0) return
  const all = readAll()
  const was = all.find(([name]) => name === profile)
  const next = clamp(was ? (was[1] + ms) / 2 : ms)
  try {
    localStorage.setItem(KEY, JSON.stringify([[profile, next], ...all.filter(([name]) => name !== profile)].slice(0, KEEP)))
  } catch {
    // A full storage costs only the estimate.
  }
}

export interface WindowWait {
  pct: number
  /** Seconds left, whole fives above fifteen so the number does not flicker; null once the usual time is over. */
  left: number | null
}

export function windowWait(since: number, expected: number, now: number): WindowWait {
  const gone = Math.max(0, now - since)
  if (gone < expected) {
    const s = Math.ceil((expected - gone) / 1000)
    return { pct: Math.round((gone / expected) * NEARLY), left: s > 15 ? Math.ceil(s / 5) * 5 : s }
  }
  return { pct: NEARLY + Math.round((100 - NEARLY - 1) * (1 - Math.exp(-(gone - expected) / expected))), left: null }
}
