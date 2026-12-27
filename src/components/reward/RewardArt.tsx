import { useState } from 'react'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { usePxArt } from '../pxArtLoad'
import { Ruby } from '../Ruby'
import { artFit } from '../../lib/artFit'
import { useVariantPreview } from '../../lib/variantArt'
import { intlTag } from '../../i18n'
import type { RewardEntry } from './rewardBus'

/** Картинка награды: превью вещи, рубины, свой рисунок или пиксельный значок. */
export function RewardArt({ it, size }: { it: RewardEntry; size: number }) {
  const [broken, setBroken] = useState(false)
  const [zoom, setZoom] = useState('')
  const [cors, setCors] = useState(true)
  const pxArt = usePxArt()
  const pic = useVariantPreview(it.preview)
  if (it.art) return <span className="rw-art-own">{it.art}</span>
  if (it.rubies != null)
    return (
      <span className="rw-art-ruby">
        <Ruby size={Math.round(size * 0.62)} />
        <b style={{ fontSize: Math.max(12, Math.round(size * 0.2)) }}>+{it.rubies.toLocaleString(intlTag())}</b>
      </span>
    )
  if (it.preview && !broken)
    return !pic ? null : (
      <img
        key={cors ? 'c' : 'n'}
        className="rw-art-img"
        src={pic}
        alt=""
        draggable={false}
        width={size}
        height={size}
        crossOrigin={cors && !pic.startsWith('data:') ? 'anonymous' : undefined}
        style={zoom ? { transform: zoom } : undefined}
        onLoad={(e) => cors && setZoom(artFit(e.currentTarget))}
        onError={() => (cors ? setCors(false) : setBroken(true))}
      />
    )
  const name = (it.icon || 'gift').replace(/^i-/, '')
  // Кратно 6/12 px: клетка значка ложится ровно в пиксели.
  const px = size <= 40 ? 24 : size <= 72 ? 48 : Math.round((size * 0.56) / 12) * 12
  return pxArt?.hasPx(name) ? (
    <PxIcon name={name} size={px} className="rw-art-ic" />
  ) : (
    <Icon id={'i-' + name} className="rw-art-ic" style={{ width: px, height: px }} />
  )
}
