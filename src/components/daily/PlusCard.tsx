import { useEffect } from 'react'
import { useDaily } from '../../state/daily'
import { showPlus } from '../../state/plusFlow'
import type { TrackCol } from './track'

/** Legacy callers can still ask for a card. It now opens the same comparison. */
export function PlusCard(_: { cols: TrackCol[] }) {
  const open = useDaily((s) => s.plusCard)
  useEffect(() => {
    if (!open || !useDaily.getState().plusCard) return
    useDaily.getState().setPlusCard(false)
    if (useDaily.getState().modal) useDaily.getState().setModal(false)
    showPlus('PLUS')
  }, [open])
  return null
}
