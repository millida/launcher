export type Reachability = 'up' | 'down' | 'offline'

export function readVerdict(answer: unknown): Reachability {
  const verdict = answer && typeof answer === 'object' ? (answer as { verdict?: unknown }).verdict : undefined
  return verdict === 'down' || verdict === 'offline' ? verdict : 'up'
}

export async function askReachability(ask: () => Promise<unknown>): Promise<Reachability> {
  try {
    return readVerdict(await ask())
  } catch {
    return 'up'
  }
}

export const offlineEntryAllowed = (verdict: Reachability | null): boolean => verdict === 'down' || verdict === 'offline'

export const VERDICT_FRESH_MS = 30_000

export const verdictFresh = (at: number, now: number): boolean => at > 0 && now - at >= 0 && now - at <= VERDICT_FRESH_MS

export interface ReturnInput {
  verdict: Reachability
  millidaSession: boolean
  gameRunning: boolean
  launching: boolean
  installing: boolean
}

export type ReturnStep = 'done' | 'probe' | 'wait' | 'login'

export function returnStep(o: ReturnInput): ReturnStep {
  if (o.millidaSession) return 'done'
  if (o.verdict !== 'up') return 'probe'
  if (o.gameRunning || o.launching || o.installing) return 'wait'
  return 'login'
}

export const RETURN_PROBE_BASE_MS = 30_000
export const RETURN_PROBE_CAP_MS = 5 * 60_000
