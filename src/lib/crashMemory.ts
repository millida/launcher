import type { CrashAction, CrashInfo } from '../ipc/events'

// Старт лаунчера помнит вылеты и починки, а сама починка (repair.ts) грузится, когда её нажали.

// ─── Последний вылет сборки ────────────────────────────────────────────────
// Окно вылета закрыли, лаунчер перезапустили — а причина осталась. Кнопка
// «Починить» на странице сборки раньше только сверяла хеши и говорила «всё на
// месте», хотя ядро уже знало план (зависимость, версия мода, конфликт).
// Помним план последнего вылета, пока сборка не проиграла спокойно.

const LAST_CRASH_KEY = 'm-last-crash'
const LAST_CRASH_TTL = 3 * 86_400_000

export interface SavedCrash {
  at: number
  reason: string
  kind?: string
  culprits?: string[]
  actions: CrashAction[]
}

function readCrashes(): Record<string, SavedCrash> {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_CRASH_KEY) || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

function writeCrashes(all: Record<string, SavedCrash>, now: number) {
  try {
    const fresh = Object.entries(all)
      .filter(([, c]) => now - c.at < LAST_CRASH_TTL)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 20)
    localStorage.setItem(LAST_CRASH_KEY, JSON.stringify(Object.fromEntries(fresh)))
  } catch {}
}

export function rememberCrash(info: CrashInfo, now = Date.now()) {
  if (!info?.profile) return
  const all = readCrashes()
  all[info.profile] = {
    at: now,
    reason: (info.reason || '').slice(0, 300),
    ...(info.kind ? { kind: info.kind } : {}),
    ...(info.culprits?.length ? { culprits: info.culprits.slice(0, 8) } : {}),
    actions: (info.actions ?? []).filter((a) => a && typeof a.kind === 'string').slice(0, 8),
  }
  writeCrashes(all, now)
}

export function lastCrash(profile: string, now = Date.now()): SavedCrash | null {
  const c = readCrashes()[profile]
  return c && now - c.at < LAST_CRASH_TTL ? c : null
}

/** Сборка отыграла спокойно после вылета — его план больше не нужен. */
export function forgetCrash(profile: string, before = Infinity, now = Date.now()) {
  const all = readCrashes()
  if (!all[profile] || all[profile].at >= before) return
  delete all[profile]
  writeCrashes(all, now)
}

// ─── Помогла ли починка ────────────────────────────────────────────────────
// В телеметрии видно нажатия «Починить», но не итог: 3 применения на человека
// в сутки (10.10.2026) — значит, часть правок не лечит. Метка «чинили» уходит
// полем `fix` в следующий game_exit/game_crash этой сборки.

const FIX_MARK_KEY = 'm-fix-mark'
const FIX_MARK_TTL = 86_400_000

export function markFixApplied(profile: string, kind: string, now = Date.now()) {
  if (!profile || !kind) return
  try {
    const all = JSON.parse(localStorage.getItem(FIX_MARK_KEY) || '{}') || {}
    all[profile] = { kind: kind.slice(0, 24), at: now }
    localStorage.setItem(FIX_MARK_KEY, JSON.stringify(all))
  } catch {}
}

/**
 * Метка последней починки сборки. `take` стирает её: вылет после починки или
 * спокойные 3+ минуты игры — итог. Короткий выход без вылета итогом не считается
 * (событие выхода может прийти раньше события вылета).
 */
export function fixMark(profile: string, take: boolean, now = Date.now()): string | undefined {
  try {
    const all = JSON.parse(localStorage.getItem(FIX_MARK_KEY) || '{}') || {}
    const m = all[profile]
    if (!m) return undefined
    if (take) {
      delete all[profile]
      localStorage.setItem(FIX_MARK_KEY, JSON.stringify(all))
    }
    return now - m.at < FIX_MARK_TTL && typeof m.kind === 'string' ? m.kind : undefined
  } catch {
    return undefined
  }
}
