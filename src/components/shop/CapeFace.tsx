import { useEffect, useRef } from 'react'

/** Плащ без 3D: задняя панель текстуры (10×16 пикселей со сдвигом 1,1), растянутая без сглаживания. */
export function CapeFace({ url }: { url: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let live = true
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.onload = () => {
      const c = ref.current
      const g = c?.getContext('2d')
      if (!live || !c || !g) return
      const k = im.naturalWidth / 64
      g.clearRect(0, 0, c.width, c.height)
      g.imageSmoothingEnabled = false
      g.drawImage(im, 1 * k, 1 * k, 10 * k, 16 * k, 0, 0, c.width, c.height)
    }
    im.src = url
    return () => {
      live = false
    }
  }, [url])
  return <canvas ref={ref} className="sic-cape" width={100} height={160} aria-hidden="true" />
}
