import { CanvasTexture, LinearFilter, NoColorSpace } from 'three'

/** Табличка в единицах фигуры и её картинка: красный — сам номер, зелёный — его размытый свет, синий — резьба вокруг. */
export const PLATE = { w: 14, h: 3.5 }
const PX = 96
const W = PLATE.w * PX
const H = PLATE.h * PX

type Pen = CanvasRenderingContext2D

/** Лавровая ветвь из двух пар крупных листьев: мельче на пьедестале не читается. */
function laurel(c: Pen, x: number, side: number): void {
  for (let i = 0; i < 2; i++)
    for (const up of [-1, 1]) {
      c.save()
      c.translate(x + side * (0.3 + i * 0.46) * PX, H / 2 + up * 0.36 * PX)
      c.rotate(side * up * 0.62)
      c.beginPath()
      c.ellipse(0, 0, 0.38 * PX, 0.17 * PX, 0, 0, Math.PI * 2)
      c.fill()
      c.restore()
    }
}

/** Номер шрифтом Millida, целиком в `wide` единиц. `cap` — высота цифр. */
export function plate(n: number, font: string, cap: number, wide: number, carved: boolean): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  const digits = String(n)
  const set = (size: number) => (c.font = `800 ${size}px ${font}`)
  // В шрифте Millida нет «№»: собираем из его же букв, «o» — поднятая, с чертой.
  const SMALL = 0.56
  set(200)
  // Высота цифр у шрифтов разная: меряем, а не верим кеглю.
  const tall = c.measureText('0').actualBoundingBoxAscent || 144
  const big = { n: c.measureText('N').width, d: c.measureText(digits).width, o: c.measureText('o').width * SMALL, gap: 200 * 0.3, sit: 200 * 0.03 }
  const long = big.n + big.sit + big.o + big.gap + big.d
  const k = Math.min((cap * PX) / tall, (wide * PX) / long)
  const size = 200 * k
  const w = long * k
  const y = H / 2 + (tall * k) / 2
  const number = () => {
    let x = (W - w) / 2
    c.textAlign = 'left'
    set(size)
    c.fillText('N', x, y)
    x += (big.n + big.sit) * k
    set(size * SMALL)
    const low = y - tall * k * 0.36
    c.fillText('o', x, low)
    c.fillRect(x, y - tall * k * 0.13, big.o * k, tall * k * 0.13)
    x += (big.o + big.gap) * k
    set(size)
    c.fillText(digits, x, y)
  }
  const layer = (draw: () => void, blur = 0) => {
    c.globalCompositeOperation = 'source-over'
    c.filter = 'none'
    c.fillStyle = '#000'
    c.fillRect(0, 0, W, H)
    c.fillStyle = '#fff'
    c.filter = blur ? `blur(${blur}px)` : 'none'
    draw()
    return c.getImageData(0, 0, W, H).data
  }
  const ink = layer(number)
  const glow = layer(() => {
    number()
    number()
  }, PX * 0.42)
  const art = layer(() => {
    if (!carved) return
    laurel(c, W / 2 - w / 2 - 0.12 * PX, -1)
    laurel(c, W / 2 + w / 2 + 0.12 * PX, 1)
  })
  const out = c.createImageData(W, H)
  for (let i = 0; i < out.data.length; i += 4) out.data.set([ink[i]!, glow[i]!, art[i]!, 255], i)
  c.filter = 'none'
  c.putImageData(out, 0, 0)
  const map = new CanvasTexture(canvas)
  map.colorSpace = NoColorSpace
  map.minFilter = map.magFilter = LinearFilter
  map.generateMipmaps = false
  return map
}
