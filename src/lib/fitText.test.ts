import { afterEach, expect, test } from 'bun:test'
import { fitText } from './fitText'

const CSS_SIZE = 26
const realStyle = globalThis.getComputedStyle

afterEach(() => {
  globalThis.getComputedStyle = realStyle
})

const box = (textWidthAt1px: number, width: number) => {
  const style = { fontSize: '' }
  const size = () => (style.fontSize ? parseFloat(style.fontSize) : CSS_SIZE)
  globalThis.getComputedStyle = (() => ({ fontSize: CSS_SIZE + 'px' })) as unknown as typeof getComputedStyle
  return {
    style,
    clientWidth: width,
    clientHeight: 60,
    get scrollWidth() {
      return Math.round(textWidthAt1px * size())
    },
    scrollHeight: 60,
  } as unknown as HTMLElement
}

test('text that already fits keeps the size from the stylesheet', () => {
  const el = box(8, 272)
  expect(fitText(el)).toBe(CSS_SIZE)
  expect(el.style.fontSize, 'a fitting title must keep the designer size, not an inline override').toBe('')
})

test('a long translation shrinks until it fits its box', () => {
  const el = box(16, 190)
  const size = fitText(el)
  expect(size).toBeLessThan(CSS_SIZE)
  expect(16 * size).toBeLessThanOrEqual(191)
})

test('the size never drops below the floor', () => {
  const el = box(100, 190)
  expect(fitText(el, 10), 'unreadably small text is worse than a clipped one').toBe(10)
})

test('a shorter text after a long one starts again from the stylesheet size', () => {
  const short = box(8, 272)
  short.style.fontSize = '11px'
  expect(fitText(short)).toBe(CSS_SIZE)
})
