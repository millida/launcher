import { describe, expect, it } from 'bun:test'
import { heapEventDue, idleEventDue } from './heapPressure'

// Вход (заполнение кучи, время с прошлого отчёта, был ли уже тревожный) → вердикт.
// Отчёты о памяти нужны, чтобы отличить утечку в интерфейсе от машины, у которой
// память кончилась сама: без них падение рендерера выглядит одинаково в обоих случаях.
describe('когда лаунчер шлёт замер памяти', () => {
  it('куча у потолка отчитывается сразу — это состояние, в котором рендерер умирает', () => {
    expect(heapEventDue(85, 0, false)).toBe('high')
  })

  it('тревожный отчёт уходит один раз за сессию: иначе висящая под потолком куча зальёт телеметрию', () => {
    expect(heapEventDue(85, 0, true)).toBe(null)
  })

  it('спокойная куча молчит до планового часа — замер раз в минуту не должен ничего слать', () => {
    expect(heapEventDue(20, 60_000, false)).toBe(null)
  })

  it('через час уходит плановый замер: по нему видно, растёт ли сессия', () => {
    expect(heapEventDue(20, 3_600_000, false)).toBe('routine')
  })

  it('после тревожного отчёта плановые продолжают идти — рост нужно видеть и дальше', () => {
    expect(heapEventDue(85, 3_600_000, true)).toBe('routine')
  })
})

// Утечка 12.2026: окно, к которому никто не прикасался, за 19 минут выросло с 38 МБ до 3 ГБ.
describe('замер памяти, пока лаунчер стоит без дела', () => {
  const min = 60_000
  const base = { usedMb: 60, idleMs: 0, msSinceIdleReport: 0, grownSent: false, tester: true }
  const cases: [Partial<typeof base>, 'grown' | 'idle' | null, string][] = [
    [{ idleMs: 9 * min, msSinceIdleReport: 9 * min }, null, 'десяти минут ещё не прошло'],
    [{ idleMs: 10 * min, msSinceIdleReport: 10 * min }, 'idle', 'у тестера — каждые десять минут простоя'],
    [{ idleMs: 14 * min, msSinceIdleReport: 4 * min }, null, 'но не каждую минуту'],
    [{ idleMs: 2 * min, msSinceIdleReport: 30 * min }, null, 'человек за лаунчером — молчим'],
    [{ idleMs: 60 * min, msSinceIdleReport: 60 * min, tester: false }, null, 'обычный игрок со здоровым окном не шлёт ничего'],
    [{ usedMb: 300, tester: false }, 'grown', 'выросшее окно говорит о себе у всех, сразу'],
    [{ usedMb: 900, tester: false, grownSent: true }, null, 'и только один раз'],
    [{ usedMb: 900, idleMs: 20 * min, msSinceIdleReport: 10 * min, grownSent: true }, 'idle', 'у тестера кривая идёт дальше'],
  ]
  for (const [patch, want, why] of cases) it(why, () => expect(idleEventDue({ ...base, ...patch })).toBe(want))
})
