import { describe, expect, test } from 'bun:test'
import { fitsWhole, pixelVerdict, sizeVerdict, usable } from './bannerQuality'

function grid(w: number, h: number, f: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), (y * w + x) * 4)
  return d
}
const noise = (x: number, y: number): [number, number, number, number] => {
  const v = ((x * 37 + y * 91) % 7) * 36
  return [v, v, v, 255]
}

describe('sizeVerdict', () => {
  test('нормальный 2:1', () => expect(sizeVerdict(800, 400)).toBe('ok'))
  test('полоса 468x60 негодна', () => expect(sizeVerdict(468, 60)).toBe('strip'))
  test('широкий 4:1 — целиком поверх волны', () => {
    expect(sizeVerdict(1600, 400)).toBe('wide')
    expect(fitsWhole('wide')).toBe(true)
    expect(usable('wide')).toBe(true)
    expect(usable('strip')).toBe(false)
  })
  test('квадрат режется по высоте', () => expect(sizeVerdict(512, 512)).toBe('narrow'))
  test('мелкий', () => expect(sizeVerdict(200, 100)).toBe('small'))
  test('нулевой размер', () => expect(sizeVerdict(0, 0)).toBe('small'))
})

describe('pixelVerdict', () => {
  test('живая картинка проходит', () => expect(pixelVerdict(grid(64, 32, noise), 64, 32)).toBe('ok'))
  test('белая полоса сверху', () => expect(pixelVerdict(grid(64, 32, (x, y) => (y < 5 ? [255, 255, 255, 255] : noise(x, y))), 64, 32)).toBe('edge'))
  test('прозрачная кайма слева', () => expect(pixelVerdict(grid(64, 32, (x, y) => (x < 8 ? [0, 0, 0, 0] : noise(x, y))), 64, 32)).toBe('edge'))
  test('однотонная чёрная полоса снизу', () => expect(pixelVerdict(grid(64, 32, (x, y) => (y > 27 ? [10, 10, 10, 255] : noise(x, y))), 64, 32)).toBe('edge'))
  test('голое небо целиком', () => expect(pixelVerdict(grid(64, 32, (x, y) => [120 + (y % 2), 200 + (x % 3), 240, 255]), 64, 32)).toBe('flat'))
})
