import { Suspense, lazy } from 'react'
import { useUpdate } from '../state/update'

const Card = lazy(() => import('./BootUpdateCard'))

export function BootUpdate() {
  const phase = useUpdate((s) => s.bootPhase)
  if (phase === 'idle' || phase === 'checking') return null
  return (
    <Suspense fallback={null}>
      <Card />
    </Suspense>
  )
}
