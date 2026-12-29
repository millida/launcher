// Statistics: which catalogue mods a build starts with. Project and version numbers only; a mod put in by
// hand is a count. The list goes out when it changes, the launch, exit and crash events carry its fingerprint.
import { modsSet, type ModsSet } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { MODS_SET_KEY as KEY, telemetryEnabled, track } from './telemetry'
import { shortHash } from './telemetryPrivacy'
import { noted } from './noted'

/** Сборок с запомненным набором: старые вытесняются. */
const BUILDS = 60
/** Приём обрезает строку на 4000 знаках, а обрезать список молча нельзя: длинный уходит частями. */
export const PART_CHARS = 3600

type Sent = Record<string, string>

function sent(): Sent {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Sent) : {}
  } catch {
    return {}
  }
}

const keyOf = (profile: string) => 'b' + shortHash(profile)

function remember(profile: string, set: string) {
  const key = keyOf(profile)
  const kept = Object.entries(sent()).filter(([k]) => k !== key).slice(-(BUILDS - 1))
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...kept, [key, set]])))
  } catch (e) {
    noted('mods-set')(e)
  }
}

export function itemParts(items: readonly string[], limit = PART_CHARS): string[] {
  const out: string[] = []
  let part = ''
  for (const item of items) {
    if (part && part.length + 1 + item.length > limit) {
      out.push(part)
      part = ''
    }
    part = part ? part + ' ' + item : item
  }
  if (part || !out.length) out.push(part)
  return out
}

/** Отпечаток набора, с которым сборку запускали последний раз. */
export const launchedSet = (profile: string | null | undefined): string => (profile && telemetryEnabled() ? (sent()[keyOf(profile)] ?? '') : '')

/** Перед `game_launch`: изменившийся набор уходит списком, отпечаток возвращается в событие запуска. */
export async function reportModsSet(profile: string, about: { mc?: string; loader?: string; loaderVersion?: string }): Promise<string> {
  if (!hasTauri() || !telemetryEnabled()) return ''
  let now: ModsSet
  try {
    now = await modsSet(profile)
  } catch (e) {
    noted('mods-set')(e)
    return ''
  }
  if (launchedSet(profile) === now.set) return now.set
  const parts = itemParts(now.items)
  parts.forEach((items, i) =>
    track('mods_set', {
      set: now.set,
      ...(about.mc ? { mc: about.mc } : {}),
      ...(about.loader ? { loader: about.loader } : {}),
      ...(about.loaderVersion ? { loaderVersion: about.loaderVersion } : {}),
      items,
      count: now.items.length,
      unknown: now.unknown,
      ...(now.shader ? { shader: now.shader } : {}),
      part: i + 1,
      parts: parts.length,
    }),
  )
  remember(profile, now.set)
  return now.set
}
