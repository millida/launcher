/** Размер обычного скина: другой размер игра без PLUS не покажет. */
export const SKIN_SIDE = 64

export interface SkinPixelsData {
  px: Uint8ClampedArray
  w: number
  h: number
}

/** Куда развёртка 64×64 ничего не рисует; на 64×32 есть только верхние. */
const EMPTY: [number, number, number, number][] = [
  [0, 0, 8, 8],
  [24, 0, 16, 8],
  [56, 0, 8, 8],
  [0, 16, 4, 4],
  [12, 16, 8, 4],
  [36, 16, 8, 4],
  [52, 16, 4, 4],
  [56, 16, 8, 16],
]

const NEAR = 24

/** Развёртка скина, а не фото и не снимок экрана: пустые места листа прозрачны или залиты одним цветом. */
export function isSkinSheet({ px, w, h }: SkinPixelsData): boolean {
  const k = w / SKIN_SIDE
  let all = 0
  let clear = 0
  const solid: [number, number, number][] = []
  for (const [x, y, dw, dh] of EMPTY)
    for (let j = 0; j < dh; j++)
      for (let i = 0; i < dw; i++) {
        const at = (Math.min(h - 1, Math.floor((y + j + 0.5) * k)) * w + Math.min(w - 1, Math.floor((x + i + 0.5) * k))) * 4
        all++
        if (px[at + 3] < 128) clear++
        else solid.push([px[at], px[at + 1], px[at + 2]])
      }
  if (clear >= all / 2) return true
  const mid = [0, 1, 2].map((c) => solid.map((p) => p[c]).sort((a, b) => a - b)[solid.length >> 1])
  const flat = solid.filter((p) => Math.abs(p[0] - mid[0]) + Math.abs(p[1] - mid[1]) + Math.abs(p[2] - mid[2]) <= NEAR).length
  return clear + flat >= all * 0.9
}

/** Подходит ли картинка по форме: квадрат или 2:1, не меньше обычного скина. */
export const skinShape = (w: number, h: number): boolean => w >= SKIN_SIDE && (w === h || w === h * 2)

/** Уменьшить до 64×64 (или 64×32): каждый пиксель — средний цвет своего квадрата, край без полупрозрачности. */
export function shrinkSkin({ px, w, h }: SkinPixelsData): SkinPixelsData {
  const side = SKIN_SIDE
  const k = w / side
  const outH = Math.round(h / k)
  const out = new Uint8ClampedArray(side * outH * 4)
  for (let y = 0; y < outH; y++)
    for (let x = 0; x < side; x++) {
      const x0 = Math.floor(x * k)
      const y0 = Math.floor(y * k)
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * k))
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * k))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let j = y0; j < y1; j++)
        for (let i = x0; i < x1; i++) {
          const at = (j * w + i) * 4
          const al = px[at + 3]
          r += px[at] * al
          g += px[at + 1] * al
          b += px[at + 2] * al
          a += al
        }
      if (a < 128 * (x1 - x0) * (y1 - y0)) continue
      out.set([Math.round(r / a), Math.round(g / a), Math.round(b / a), 255], (y * side + x) * 4)
    }
  return { px: out, w: side, h: outH }
}
