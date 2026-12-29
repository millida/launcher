import { describe, expect, test } from 'bun:test'
import { COMPANY_MAX, planCompany, type CompanyView } from './companyPlan'

const sizes = [[960, 330], [1140, 460], [1240, 470], [1880, 700]] as const

describe('места компании', () => {
  for (const view of ['row', 'doors'] as CompanyView[])
    for (const [w, h] of sizes)
      test(`${view} ${w}×${h}: у каждого своё место, никто не выше сцены и не за краем`, () => {
        for (let count = 0; count <= COMPANY_MAX; count++)
          for (let sel = -1; sel < count; sel++) {
            const seats = planCompany(view, w, h, count, sel)
            expect(new Set(seats.map((s) => s.key)).size).toBe(5)
            expect(seats.filter((s) => typeof s.who === 'number').length).toBe(count)
            expect(seats.filter((s) => s.who === 'free').length).toBe(COMPANY_MAX - count)
            expect(seats.filter((s) => s.on).length).toBe(sel < 0 ? 0 : 1)
            const seen = seats.filter((s) => !s.hidden && !s.back).sort((a, b) => a.x - b.x)
            for (const s of seen) {
              expect(s.x).toBeGreaterThan(0)
              expect(s.x).toBeLessThan(w)
              expect(s.tall).toBeLessThan(s.feet)
            }
            // Плечо фигуры — четверть роста: соседи не стоят друг в друге.
            for (let i = 1; i < seen.length; i++) expect(seen[i]!.x - seen[i - 1]!.x).toBeGreaterThan(seen[i]!.tall * 0.28)
          }
      })
})

test('в короне и с питомцем на голове человек мельче: имя встаёт над вещью и не уходит за край', () => {
  for (const [w, h] of sizes)
    for (const s of planCompany('row', w, h, 4, -1, () => 1.7)) if (s.who !== 'free') expect(s.feet - s.tall * 1.7).toBeGreaterThanOrEqual(53)
})

test('друзей больше четырёх — на сцене четверо', () => {
  expect(planCompany('row', 1140, 460, 9, -1).filter((s) => typeof s.who === 'number').length).toBe(4)
})
