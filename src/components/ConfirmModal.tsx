import { Suspense, lazy } from 'react'
import { useConfirm } from '../state/confirm'

// Окно подтверждения тянет CSS кита: грузим его при первом вопросе, а не в стартовом наборе.
const Dialog = lazy(() => import('./ConfirmDialog'))

export function ConfirmModal() {
  const open = useConfirm((s) => s.open)
  if (!open) return null
  return (
    <Suspense fallback={null}>
      <Dialog />
    </Suspense>
  )
}
