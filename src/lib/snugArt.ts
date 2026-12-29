import { useCallback, useState, type CSSProperties, type SyntheticEvent } from 'react'

const SIDE = 64
const SEEN = 24
/** Крупнее не тянем: пиксели картинки начинают расползаться. */
const MOST = 2.6

/** Рамка рисунка внутри прозрачных полей, в долях картинки. */
export function inkBox(alpha: Uint8ClampedArray, side: number): { x: number; y: number; w: number; h: number } | null {
  let l = side
  let t = side
  let r = -1
  let b = -1
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++)
      if (alpha[(y * side + x) * 4 + 3]! > SEEN) {
        if (x < l) l = x
        if (x > r) r = x
        if (y < t) t = y
        if (y > b) b = y
      }
  return r < 0 ? null : { x: l / side, y: t / side, w: (r - l + 1) / side, h: (b - t + 1) / side }
}

/**
 * У превью вещей поля разной ширины: крылья занимали треть картинки, катана — почти всю. Здесь рисунок
 * растягивается до рамки и встаёт на её низ — вещь стоит на постаменте, а не висит над ним.
 */
export function useSnug(most = MOST): [CSSProperties | undefined, (e: SyntheticEvent<HTMLImageElement>) => void] {
  const [style, setStyle] = useState<CSSProperties>()
  const fit = useCallback((e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    const box = { w: img.clientWidth, h: img.clientHeight }
    if (!box.w || !box.h || !img.naturalWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIDE
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    let ink: ReturnType<typeof inkBox> = null
    try {
      ctx.drawImage(img, 0, 0, SIDE, SIDE)
      ink = inkBox(ctx.getImageData(0, 0, SIDE, SIDE).data, SIDE)
    } catch {
      return
    }
    if (!ink) return
    // Картинка вписана в рамку целиком (object-fit: contain) и прижата к низу.
    const k = Math.min(box.w / img.naturalWidth, box.h / img.naturalHeight)
    const w = img.naturalWidth * k
    const h = img.naturalHeight * k
    const scale = Math.min(most, box.w / (ink.w * w), box.h / (ink.h * h))
    const cx = (box.w - w) / 2 + (ink.x + ink.w / 2) * w
    const foot = box.h - h + (ink.y + ink.h) * h
    setStyle({ transformOrigin: '0 0', transform: `translate(${box.w / 2 - cx * scale}px, ${box.h - foot * scale}px) scale(${scale})` })
  }, [most])
  return [style, fit]
}
