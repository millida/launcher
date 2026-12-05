import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { DailyCellState, DailyLadder, DailyStatus, LadderStep, Reward } from '../../lib/rubies'

// Стили в тесте не нужны: рендер — разметка, а не вид.
Bun.plugin({ name: 'css-stub', setup: (b) => void b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })) })

// Окружение вебвью, которое модули состояния читают при импорте.
const stored = new Map<string, string>()
const noop = () => {}
const scope = globalThis as unknown as Record<string, unknown>
scope.localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
  clear: () => stored.clear(),
  key: () => null,
  length: 0,
}
scope.sessionStorage = scope.localStorage
scope.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop })

const { PassBody } = await import('./DailyPassModal')
const { useDaily } = await import('../../state/daily')
const { calendarTileText } = await import('./calendarTile')

const item = (code: string, name: string): Reward => ({ kind: 'ITEM', rarity: 'RELIC', item: { code, name, preview: null }, value: 11_200, estimated: true })

const step = (at: number, state: DailyCellState): LadderStep => ({
  at,
  free: [item('F' + at, 'Бесплатно ' + at)],
  plus: [item('P' + at, 'Плюс ' + at)],
  freeState: state,
  plusState: state === 'claimed' ? 'claimed' : 'locked',
})

const AT = [1, 2, 3, 5, 7, 10, 12, 14, 17, 21]

/** Ответ службы так, как его видит chief01: тестовые часы на 31-м, огонёк 31, вехи до 17-й забраны. */
function shifted(theme?: string): DailyStatus {
  const steps = AT.map((at) => step(at, at <= 17 ? 'claimed' : 'ready'))
  const ladder: DailyLadder = {
    fire: 31,
    litToday: true,
    best: 31,
    reach: 31,
    final: 21,
    daysLeft: 1,
    steps,
    burn: null,
    restore: null,
    restoreUsed: false,
    restorePrice: 199,
    diamond: false,
  }
  return {
    claimedToday: false,
    streak: 31,
    cycleDay: 3,
    todayRubies: 0,
    todayChest: null,
    graceLeft: 0,
    cycle: [],
    // Служба дублирует вехи в 31 клетку для старых лаунчеров: между вехами пусто — это и есть «—».
    track: Array.from({ length: 31 }, (_, i) => {
      const s = steps.find((x) => x.at === i + 1)
      return s ? { day: i + 1, free: s.free, plus: s.plus, freeState: s.freeState, plusState: s.plusState } : { day: i + 1, free: [], plus: [], freeState: 'claimed', plusState: 'claimed' }
    }),
    season: { id: 'ny', day: 31, cells: 31, endsAt: '2026-12-31T21:00:00.000Z', nextUnlockAt: '2026-12-31T21:00:00.000Z', ...(theme ? { theme } : {}) },
    ladder,
  } as DailyStatus
}

const render = (status: DailyStatus, mini: boolean) => {
  // Рендер на сервере читает начальное состояние хранилища (zustand, getServerSnapshot) — подменяем его.
  Object.assign(useDaily.getInitialState(), { status, busy: null, load: async () => {} })
  return renderToStaticMarkup(mini ? <PassBody active inline mini /> : <PassBody active onClose={() => {}} />)
}

describe('календарь с огоньком — везде, где служба прислала ladder', () => {
  for (const theme of ['newyear', undefined])
    for (const [place, mini] of [['блок магазина', true], ['окно календаря', false]] as const)
      test(place + (theme ? '' : ', ответ без темы сезона'), () => {
        const html = render(shifted(theme), mini)
        expect(html, place + ': рисуется экран огонька (StreakPass)').toContain('class="bp newyear sp')
        expect(html, place + ': огонёк 31 в шапке, а не «31/31» старой сетки').toContain('sp-fire-n">31<')
        expect(html, 'старая сетка из 31 клетки с «—» между вехами не рисуется').not.toContain('/31')
        expect(html, 'вехи «Сегодня» нет: огонёк 31 больше последней вехи').not.toContain('Сегодня')
      })

  test('нет ladder — прежний пасс сезона', () => {
    const plain = shifted('newyear')
    delete plain.ladder
    expect(render(plain, true)).not.toContain(' sp')
  })

  test('плитка магазина в лобби: огонёк, а не «31/31»', () => {
    expect(calendarTileText(shifted())).toBe('Календарь · Огонёк 31')
    const plain = shifted('newyear')
    delete plain.ladder
    expect(calendarTileText(plain)).toBe('Календарь · 31/31')
  })
})
