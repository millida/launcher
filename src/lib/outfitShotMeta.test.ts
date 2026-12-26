import { expect, test } from 'bun:test'
import { loopHeight } from './outfitShotMeta'

test('лента снимается под свою плитку, а не одна на всех', () => {
  const tile = (h: number) => ({ clientHeight: h }) as Element
  const cases: [number, number, number, string][] = [
    [48, 1, 96, 'ряд PLUS: было 480, 22 МБ на ленту'],
    [103, 1, 128, 'плитка скидки'],
    [189, 1, 192, 'карточка магазина'],
    [197, 1, 192, 'три сотых растяжения не видны, а ступень вдвое дешевле'],
    [189, 2, 384, 'Retina: точек вдвое больше'],
    [700, 1, 480, 'крупная сцена: выше прежнего потолка не снимаем'],
    [0, 1, 480, 'плитка ещё не измерена'],
  ]
  for (const [h, ratio, want, why] of cases) expect([why, loopHeight(tile(h), ratio)]).toEqual([why, want])
  expect(loopHeight(null, 1)).toBe(480)
})
