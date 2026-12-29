import { describe, expect, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PLAY_TAKEN, PLAY_W, emsOf, playPx, twoLineEms } from './playFit'

const DIR = join(import.meta.dir, '../i18n/locales')
const CSS = readFileSync(join(import.meta.dir, '../styles/pixel/lobby.css'), 'utf8')
const PLAY = readFileSync(join(import.meta.dir, '../screens/Play.tsx'), 'utf8')
/** Все надписи кнопки, кроме хода установки: у него своя строка этапа. */
const STATES = ['Играть', 'Остановить', 'Останавливаем…', 'Готов', 'Ждём лидера']
/** Мельче не прочесть. */
const MIN_PX = 12

describe('the Play button of the lobby', () => {
  test('every state fits the button in every language, in a wide and in a narrow window, and stays readable', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.json'))
    expect(files.length).toBeGreaterThan(15)
    const small: string[] = []
    for (const f of [null, ...files]) {
      const table = f ? (JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Record<string, string>) : {}
      for (const state of STATES) {
        const text = table[state] ?? state
        for (const [width, base] of [[PLAY_W.wide, 34], [PLAY_W.narrow, 28]] as const) {
          const ems = state === 'Ждём лидера' ? twoLineEms(text) : emsOf(text)
          const px = playPx(ems, width, base)
          expect(px * ems, text).toBeLessThanOrEqual(width - PLAY_TAKEN + 0.01)
          if (px < MIN_PX) small.push((f ?? 'ru') + ' ' + text + ' ' + px.toFixed(1))
        }
      }
    }
    expect(small).toEqual([])
  })
  test('the button counts its own words and the styles use the same widths', () => {
    expect(PLAY.includes("'--play-ems'"), 'the label must hand its width to the styles').toBe(true)
    for (const w of Object.values(PLAY_W)) expect(CSS.includes('--play-w: ' + w + 'px'), 'the button is ' + w + ' px wide').toBe(true)
    expect(CSS.includes('(var(--play-w) - ' + PLAY_TAKEN + 'px) / var(--play-ems'), 'the font follows the width of the words').toBe(true)
  })
})
