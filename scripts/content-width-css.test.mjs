import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { twinSelector, twinsOf } from './content-width-css.mjs'

describe('a window width rule gets a twin for the screen width', () => {
  test('the twin stands right after its rule and keeps its weight', () => {
    expect(twinsOf('@media (max-width: 1100px) { .srv-banner { width: 200px } }\n.x{}')).toMatch(
      /@media[^}]+}\s*}\s*:where\(:root\[data-cw~="1100"\] \.content\) \.srv-banner \{ width: 200px }\s*\.x/,
    )
  })

  const cases = [
    ['.a .b', ':where(:root[data-cw~="900"] .content) .a .b', 'plain selectors are limited to the screen area'],
    [':root:root .a', ':root:root:where([data-cw~="900"]) .a', 'a root selector keeps its place in the cascade'],
    ['#pjModal .pjx', null, 'a dialog covers the window, not the screen area'],
    ['.lobby-side', null, 'the lobby has its own scaling'],
  ]
  for (const [from, want, why] of cases) test(why, () => expect(twinSelector(from, 900)).toBe(want))

  const untouched = ['@media (min-width: 1800px) { .a { zoom: 1.3 } }', '@media (max-height: 640px) { .a { b: c } }', '@media (hover: hover) and (max-width: 900px) { .a { b: c } }']
  for (const css of untouched) test(css, () => expect(twinsOf(css)).toBe(css))

  test('odd thresholds round to the steps uiZoom writes', () => expect(twinsOf('@media (max-width: 1279px) { .a { b: c } }')).toContain('data-cw~="1280"'))
})

test('rounding step is the same in the launcher code', () => {
  const code = readFileSync(join(import.meta.dir, '..', 'src', 'lib', 'uiZoom.ts'), 'utf8')
  expect(code).toContain('const CW_STEP = 20')
})
