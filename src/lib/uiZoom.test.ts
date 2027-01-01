import { describe, expect, test } from 'bun:test'
import { TEXT_SCALES } from './a11y'
import { stableWebkitZoom, ZOOM_SCALES, contentSteps, fittedZoom, lobbyZoom, usefulScales } from './uiZoom'

describe('interface size zooms the webview only as far as the layout still fits the window', () => {
  const cases: Array<[Parameters<typeof fittedZoom>[0], number, number, number, string]> = [
    [100, 1200, 760, 1, '100% never zooms'],
    [130, 1920, 1040, 1.3, 'a maximised window takes the full choice'],
    [150, 1920, 1040, 1.5, 'a maximised window takes 150% as well'],
    [150, 1200, 760, 1.18, 'the default window stops where the lobby would be cut at the bottom'],
    [130, 980, 640, 1, 'the minimum window has no room to zoom at all'],
    [115, 1600, 900, 1.15, 'a roomy window takes a small step as is'],
    [150, 0, 0, 1, 'an unknown window size leaves the interface at 100%'],
  ]
  for (const [scale, w, h, want, why] of cases) test(why, () => expect(fittedZoom(scale, w, h), why).toBe(want))
})

test('при изменении размеров WebKitGTK применяет только устойчивые ступени масштаба', () => {
  for (let h = 640; h <= 960; h++) {
    const z = stableWebkitZoom(150, 1600, h)
    expect(z).toBe(h >= 960 ? 1.5 : h >= 832 ? 1.3 : h >= 736 ? 1.15 : 1)
  }
  expect(stableWebkitZoom(100, 1600, 900)).toBe(1)
  expect(stableWebkitZoom(115, 1600, 960)).toBe(1.15)
})

const WINDOWS = [[980, 640], [1200, 760], [1280, 680], [1366, 728], [1440, 852], [1536, 816], [1920, 1040], [2560, 1400], [3840, 2100], [1800, 700]] as const

describe('any size in any window', () => {
  for (const [w, h] of WINDOWS)
    test(`${w}x${h}`, () => {
      let panels = 0
      let left = 0
      for (const scale of TEXT_SCALES) {
        const z = fittedZoom(scale, w, h)
        expect(w / z, 'the layout got narrower than the window minimum').toBeGreaterThanOrEqual(980)
        expect(h / z, 'one pixel under 640 hides the lobby recommendations').toBeGreaterThanOrEqual(640)
        const step = w >= 2400 ? 1.6 : w >= 1800 ? 1.3 : 1
        const own = z === 1 ? { panels: step, left: step === 1.6 ? 1.25 : step === 1.3 ? 1.02 : h <= 700 ? 0.68 : 0.78 } : lobbyZoom(w, h, z)
        expect(own.panels * z, `${scale}% made the lobby panels smaller`).toBeGreaterThanOrEqual(panels - 0.02)
        expect(own.left * z, `${scale}% made the lobby column smaller`).toBeGreaterThanOrEqual(left - 0.02)
        panels = own.panels * z
        left = own.left * z
      }
    })
})

describe('a size that changes nothing is not offered', () => {
  const cases: Array<[number, number, number[], string]> = [
    [1920, 1040, [100, 115, 130, 150], 'a maximised window takes them all'],
    [1200, 760, [100, 115, 130], '150% equals 130% here'],
    [1366, 728, [100, 115], 'the first size that only partly fits still enlarges'],
    [980, 640, [100], 'the smallest window has no room'],
  ]
  for (const [w, h, want, why] of cases) test(why, () => expect(usefulScales(w, h) as number[]).toEqual(want))
})

describe('steps of the screen width', () => {
  test('without a side panel they equal the window width', () => {
    expect(contentSteps(1100 - 46).split(' ')).toContain('1100')
    expect(contentSteps(1101 - 46).split(' ')).not.toContain('1100')
  })
  test('the side panel counts', () => expect(contentSteps(757).split(' ')).toContain('900'))
  test('a wide screen is below nothing', () => expect(contentSteps(1600)).toBe(''))
})

test('the sizes are the ones settings offer', () => expect(ZOOM_SCALES).toEqual(TEXT_SCALES))
