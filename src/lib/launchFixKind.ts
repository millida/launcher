import type { LoaderId } from './loaderSupport'

/// What a failed launch can be mended by, read from the core's error text. The core speaks Russian
/// and the texts are fixed in engine/game (pipeline/mod.rs, install.rs, java.rs).
export type LaunchFix =
  | { kind: 'dep'; pairs: { dep: string; by: string }[] }
  | { kind: 'loader'; loader: LoaderId }
  | { kind: 'disk' }

const DEP = /«([^«»]+)» нужен моду «([^«»]+)»/g
const LOADER_NO_VERSION: [RegExp, LoaderId][] = [
  [/Legacy Fabric не поддерживает/, 'legacyfabric'],
  [/Quilt не поддерживает/, 'quilt'],
  [/Fabric не поддерживает/, 'fabric'],
  [/NeoForge для этой версии не найден/, 'neoforge'],
]
const DISK_FULL = /os error (112|28)\b|no space left|недостаточно места/i

export function classifyLaunchError(msg: string): LaunchFix | null {
  if (/после удаления мода/.test(msg)) {
    const pairs = [...msg.matchAll(DEP)].map((m) => ({ dep: m[1]!, by: m[2]! }))
    if (pairs.length) return { kind: 'dep', pairs }
  }
  for (const [re, loader] of LOADER_NO_VERSION) if (re.test(msg)) return { kind: 'loader', loader }
  if (DISK_FULL.test(msg)) return { kind: 'disk' }
  return null
}

/// Free space the launch wants before it downloads anything: client, libraries, assets, Java.
export const LAUNCH_NEED_BYTES = 2 * 1024 ** 3

const GB = 1024 ** 3
export const gbText = (bytes: number): string => {
  const g = bytes / GB
  return (g >= 10 ? Math.round(g) : Math.round(g * 10) / 10).toString()
}

/// null — enough room (or the system did not say); otherwise the numbers for the dialog.
export function diskShortage(free: number | null | undefined, need = LAUNCH_NEED_BYTES): { need: string; free: string } | null {
  if (typeof free !== 'number' || free >= need) return null
  return { need: gbText(need), free: gbText(free) }
}
