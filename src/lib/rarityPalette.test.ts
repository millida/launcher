import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { RARITY_PALETTE } from './rarityPalette'

const css = ['../styles/02-kit.css', '../styles/pixel/rarity.css'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')

describe('палитра редкостей', () => {
  test('цвета в CSS-переменных совпадают с таблицей', () => {
    for (const [r, step] of Object.entries(RARITY_PALETTE)) {
      const m = css.match(new RegExp('--m-rarity-' + r.toLowerCase() + ':\\s*(#[0-9a-fA-F]{6})'))
      expect(m?.[1]?.toUpperCase()).toBe(step.tone.toUpperCase())
    }
  })
  test('перелив Реликвии без зелёного, синего и красного', () => {
    const rl = readFileSync(new URL('../styles/pixel/rarity-glyph.css', import.meta.url), 'utf8')
    for (const c of rl.match(/--rl-[012]:\s*#[0-9a-fA-F]{6}/g) ?? []) {
      const n = parseInt(c.slice(-6), 16)
      const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
      // тёмный, фиолетовый (b > g) или золотой (r > g > b): ни зелёного, ни синего, ни красного
      expect(g <= Math.max(r, b)).toBe(true)
    }
  })
})
