import { PxIcon } from '../PxIcon'
import { useDaily } from '../../state/daily'
import { useT } from '../../i18n'

import { openPlusSheet } from './MilliPlusSheet'

export function MilliPlusButton({ label, track, src }: { label?: string; track: string; src: string }) {
  const t = useT()
  const busy = useDaily((s) => s.busy === 'plus')
  return (
    <button
      type="button"
      className="btn sm primary ml-plus"
      data-track={track}
      data-src={src}
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={() => openPlusSheet(src)}
    >
      <PxIcon name="crown" size={12} />
      {label ?? t('Больше с PLUS')}
    </button>
  )
}
