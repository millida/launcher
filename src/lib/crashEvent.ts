// Builds the game_crash event for statistics: crash class, reason and the first 15 stack frames (up to 2000 characters each), suspicious mods, game version. The nickname and the modpack name are masked.
import { ramCheck, type Profile, type RamCheck } from '../ipc/commands'
import type { CrashInfo } from '../ipc/events'
import { maskValues } from './errorReport'
import { buildTag } from './telemetryPrivacy'

const LONG_MAX = 300
/// Причина и стек: строка исключения мода с миксином в 300 символов не влезала (20.12.2026).
const CAUSE_MAX = 2000
const CODE_MAX = 120
const SUSPECTS = 12

/// Загрузчик сборки так же, как его пишет game_launch.
export function loaderOf(p: Pick<Profile, 'loader' | 'fabric'> | null | undefined): string {
  if (!p) return ''
  return p.loader || (p.fabric ? 'fabric' : 'vanilla')
}

/// Данные события game_crash: code — старая причина (дашборды), kind/cause —
/// класс и строка исключения из ядра, suspects — подозреваемые моды, mc и
/// загрузчик — из сборки (раньше их приходилось угадывать по запускам).
/// Имя сборки и ник вырезаются из свободного текста.
export function gameCrashData(
  info: CrashInfo | null | undefined,
  profile: Pick<Profile, 'version' | 'loader' | 'fabric'> | null | undefined,
  settings:
    | { catalogPackSlug?: string | null; catalogPackVersion?: string | null; modpackSlug?: string | null }
    | null
    | undefined,
  masks: Array<[string | null | undefined, string]> = [],
): Record<string, string> {
  const hide = (t: string) => maskValues(t, masks)
  const data: Record<string, string> = { code: hide(String(info?.reason ?? 'crash')).slice(0, CODE_MAX) }
  const kind = (info?.kind || '').trim()
  if (kind) data.kind = kind.slice(0, 40)
  const cause = hide((info?.cause || '').trim())
  if (cause) data.cause = cause.slice(0, CAUSE_MAX)
  const suspects = (info?.culprits || [])
    .map((c) => hide(String(c).trim()))
    .filter(Boolean)
    .slice(0, SUSPECTS)
    .join(', ')
  if (suspects) data.suspects = suspects.slice(0, LONG_MAX)
  const modJar = (info?.modJar || '').trim()
  if (modJar) data.modJar = modJar.slice(0, 80)
  const exit = (info?.exit || '').trim()
  if (exit) data.exit = exit.slice(0, 16)
  const fixes = (info?.fixes || '').trim()
  if (fixes) data.fixes = fixes.slice(0, 60)
  if (typeof info?.ranS === 'number' && info.ranS >= 0) data.ranS = String(Math.round(info.ranS))
  if (info?.row) data.row = String(info.row)
  if (info?.driverAgain) data.again = '1'
  const detail = (info?.detail || '').trim()
  if (detail) data.detail = detail.slice(0, LONG_MAX)
  const frame = hide((info?.nativeFrame || '').trim())
  if (frame) data.hs = frame.slice(0, LONG_MAX)
  if (profile?.version) data.mc = profile.version
  const loader = loaderOf(profile)
  if (loader) data.loader = loader
  const pack = (settings?.catalogPackSlug || '').trim()
  if (pack) data.pack = pack
  const packVersion = (settings?.catalogPackVersion || '').trim()
  if (pack && packVersion) data.packVersion = packVersion.slice(0, 64)
  if (settings?.modpackSlug) data.modpack = settings.modpackSlug
  const build = buildTag(info?.profile, pack || null)
  if (build) data.build = build
  const stack = hide((info?.stack || '').trim())
  if (stack) data.stack = stack.slice(0, CAUSE_MAX)
  return data
}

/// Только числа: сколько модов в сборке и сколько памяти ей выделено (МБ). Нужны, чтобы по вылетам
/// «нехватка памяти» видеть, на каких сборках и с какой кучей они случаются. Нет данных — пусто.
export function heapFields(rc: Pick<RamCheck, 'mods' | 'heapMb'> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (rc && Number.isFinite(rc.mods) && rc.mods >= 0) out.mods = String(Math.round(rc.mods))
  if (rc && Number.isFinite(rc.heapMb) && rc.heapMb > 0) out.heapMb = String(Math.round(rc.heapMb))
  return out
}

export const heapFacts = (profile: string): Promise<Record<string, string>> =>
  ramCheck(profile, 0).then(heapFields).catch(() => ({}))
