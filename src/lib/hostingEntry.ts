// Чистые части замера «вход в хостинг → сервер»: ничего не читают из хранилища.
import type { Arm, AbExp } from './abArm'

export const ENTRY_TTL_MS = 30 * 60_000

export interface HostEntry {
  src: string
  at: number
}

export function hostCreatePayload(
  entry: HostEntry | null,
  now: number,
  arms: Record<AbExp, Arm>,
): Record<string, string | number> {
  const fresh = !!entry && now - entry.at >= 0 && now - entry.at <= ENTRY_TTL_MS
  return {
    src: fresh ? entry!.src : '',
    // data телеметрии плоская: ab.* вместо вложенного объекта
    ab_host_banner: arms.host_banner,
    ab_host_friends_tile: arms.host_friends_tile,
    sec: fresh ? Math.round((now - entry!.at) / 1000) : 0,
  }
}

/** Плитка «Играть с друзьями»: что показать и куда вести. */
export function friendsTileMode(arm: Arm, servers: number | null): 'host' | 'default' {
  return arm === 'b' && servers === 0 ? 'host' : 'default'
}
