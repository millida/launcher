import { Suspense, lazy } from 'react'

// The mod catalogue is opened rarely: its code is a chunk of its own, not part of the startup bundle.
const Mods = lazy(() => import('./HorizonMods').then((m) => ({ default: m.HorizonMods })))
const Pane = lazy(() => import('./HorizonMods').then((m) => ({ default: m.HorizonModsPane })))

export const HorizonModsLate = ({ profile }: { profile: string }) => (
  <Suspense fallback={null}>
    <Mods profile={profile} />
  </Suspense>
)
export const HorizonModsPaneLate = ({ q = '' }: { q?: string }) => (
  <Suspense fallback={null}>
    <Pane q={q} />
  </Suspense>
)
