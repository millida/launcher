import { describe, expect, test } from 'bun:test'
import { hoverTry, onHoverTry, onTryRequest, pinTry, requestTry, restTry } from './shopTry'

describe('requestTry', () => {
  test('без слушателей — окно покупки открывается', () => {
    expect(requestTry('WINGS')).toBe(false)
  })
  test('скрытый гардероб (слушатель вернул false) не глотает нажатие', () => {
    const off = onTryRequest(() => false)
    expect(requestTry('WINGS')).toBe(false)
    off()
  })
  test('гардероб на виду примерил — окно покупки не нужно', () => {
    const off = onTryRequest((c) => c === 'WINGS')
    expect(requestTry('WINGS')).toBe(true)
    expect(requestTry('OTHER')).toBe(false)
    off()
  })
})

describe('restTry', () => {
  test('вещь покоя стоит без мыши, уступает наведению и набору и возвращается после них', () => {
    const seen: unknown[] = []
    const off = onHoverTry((c) => seen.push(c))
    restTry('ANGEL_HALO')
    hoverTry('WINGS')
    hoverTry(null)
    pinTry(['A', 'B'])
    hoverTry(null)
    pinTry(null)
    restTry(null)
    off()
    expect(seen).toEqual(['ANGEL_HALO', 'WINGS', 'ANGEL_HALO', ['A', 'B'], ['A', 'B'], 'ANGEL_HALO', null])
  })
  test('фигура, вставшая на экран позже, сразу получает вещь покоя', () => {
    restTry('ANGEL_HALO')
    const seen: unknown[] = []
    const off = onHoverTry((c) => seen.push(c))
    expect(seen).toEqual(['ANGEL_HALO'])
    restTry(null)
    off()
  })
  test('снятая под мышью вещь покоя не сбрасывает наведённую', () => {
    restTry('ANGEL_HALO')
    hoverTry('WINGS')
    const seen: unknown[] = []
    const off = onHoverTry((c) => seen.push(c))
    restTry(null)
    expect(seen).toEqual([])
    hoverTry(null)
    expect(seen).toEqual([null])
    off()
  })
})

test('explicit clicks replay the same hovered emote without replaying on hover', () => {
  const events: boolean[] = []
  const off = onHoverTry((code, _, replay) => {
    if (code === 'GESTURE') events.push(!!replay)
  })
  try {
    hoverTry('GESTURE')
    hoverTry('GESTURE', undefined, true)
    hoverTry('GESTURE', undefined, true)
    expect(events).toEqual([false, true, true])
  } finally {
    off()
    hoverTry(null)
  }
})
