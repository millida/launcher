import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { DailyPass } from '../../lib/rubies'

// Стили в тесте не нужны: рендер — разметка, а не вид.
Bun.plugin({ name: 'css-stub', setup: (b) => void b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })) })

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

const { SeasonPass } = await import('./SeasonPass')

const render = (own: boolean, pass?: DailyPass | null) =>
  renderToStaticMarkup(
    <SeasonPass
      cols={[]}
      own={own}
      left={0}
      busy={false}
      focus={null}
      endsAt={null}
      streak={0}
      price={0}
      pass={pass}
      onBuyPass={() => {}}
      onClaim={() => {}}
      onClaimAll={() => {}}
      onPlus={() => {}}
    />,
  )

const pass = (over: Partial<DailyPass> = {}): DailyPass => ({ owned: false, price: 1990, arm: 'a', includedInPlus: true, ...over })

describe('пропуск сезона в окне календаря', () => {
  test('нет PLUS и пропуска: кнопка «Открыть» с ценой из службы', () => {
    const html = render(false, pass())
    expect(html).toContain('season_pass_buy')
    expect(html).toContain('1')
    expect(html).toContain('990')
    expect(render(false, pass({ price: 2490 }))).toContain('490')
  })
  test('есть PLUS: подпись «Входит в PLUS», кнопки пропуска нет', () => {
    const html = render(true, pass())
    expect(html).toContain('bp-incl')
    expect(html).not.toContain('season_pass_buy')
  })
  test('пропуск куплен или службы с пропуском нет: кнопки нет', () => {
    expect(render(false, pass({ owned: true }))).not.toContain('season_pass_buy')
    expect(render(false, null)).not.toContain('season_pass_buy')
    expect(render(false)).not.toContain('bp-incl')
    expect(render(true, pass({ owned: true, via: 'pass' }))).not.toContain('bp-incl')
  })
})
