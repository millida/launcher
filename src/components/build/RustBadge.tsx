import { useEffect, useState } from 'react'
import { horizonState } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { horizonFits } from '../../lib/horizon'
import '../../styles/pixel/rust-badge.css'

export const HORIZON_CHANGED = 'm-horizon-changed'

/** «Rust» on a build that Play starts through Horizon. Asks the core only for vanilla 26.3. */
export function useRustBuild(profile: string, version: string, loader: string): boolean {
  const [on, setOn] = useState(false)
  const fits = horizonFits(version, loader) && hasTauri()
  useEffect(() => {
    if (!fits) return setOn(false)
    let alive = true
    const ask = () =>
      horizonState(profile)
        .then((s) => alive && setOn(s.available && s.enabled))
        .catch(() => alive && setOn(false))
    void ask()
    window.addEventListener(HORIZON_CHANGED, ask)
    return () => {
      alive = false
      window.removeEventListener(HORIZON_CHANGED, ask)
    }
  }, [fits, profile])
  return fits && on
}

export function RustBadge({ profile, version, loader }: { profile: string; version: string; loader: string }) {
  return useRustBuild(profile, version, loader) ? <span className="rust-badge">Rust</span> : null
}
