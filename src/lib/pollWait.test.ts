import { expect, test } from 'bun:test'
import { pollWait } from './pollWait'

test('спрятанное окно спрашивает реже или не спрашивает, но никогда не крутится вхолостую', () => {
  const cases: [number | null, boolean, number, number | null, string][] = [
    [5000, false, 0, 5000, 'окно на виду — по расписанию'],
    [5000, true, 20_000, 20_000, 'спрятано — реже'],
    [5000, true, 0, null, '24.12.2026: ноль уходил в setTimeout, и спрятанное окно просыпалось впустую'],
    [null, false, 20_000, null, 'всё приходит по сокету'],
    [null, true, 20_000, null, 'и в спрятанном тоже'],
  ]
  for (const [pace, hidden, hiddenMs, want, why] of cases) expect([why, pollWait(pace, hidden, hiddenMs)]).toEqual([why, want])
})
