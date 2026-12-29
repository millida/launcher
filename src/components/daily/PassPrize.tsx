import { useEffect, useState } from 'react'
import { useSnug } from '../../lib/snugArt'
import { useVariantPreview } from '../../lib/variantArt'
import { itemArt, RewardArt } from './rewards'
import type { TrackReward } from './track'

const made = new Map<string, Promise<string | null>>()
const shot = (code: string) => {
  if (!made.has(code))
    made.set(
      code,
      import('../../lib/itemArt')
        .then((m) => m.renderPackArt(code, 'front'))
        .catch(() => null)
        .then((url) => (url ? url : (made.delete(code), null))),
    )
  return made.get(code)!
}

/** Главная награда сезона (последняя клетка): вещь снята крупно и лицом. Пока снимка нет — обычная картинка. */
export function PassPrize({ reward, size }: { reward: TrackReward & { kind: 'ITEM' }; size: number }) {
  const it = reward.item
  const code = it ? (it.variant ? it.code + '~' + it.variant : it.code) : ''
  const [url, setUrl] = useState<string | null>(null)
  const [snug, fit] = useSnug(5)
  useEffect(() => {
    let alive = true
    if (code) void shot(code).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [code])
  const flat = useVariantPreview(itemArt(it))
  if (!url && !flat) return <RewardArt reward={reward} size={size} cell />
  return (
    <span className="bp-prize">
      {url ? <img src={url} alt="" draggable={false} /> : <img className="px" src={flat!} crossOrigin="anonymous" alt="" draggable={false} style={snug} onLoad={fit} />}
    </span>
  )
}
