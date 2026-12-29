import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (file: string) => readFileSync(join(import.meta.dir, '..', file), 'utf8')

/** Открываются только по нажатию человека или нужны самому интерфейсу. Всё остальное, что встаёт само, обязано молчать в первый день. */
const BY_HAND = ['MilliDock', 'PixelTip', 'Tour', 'CommandPalette']
/** Молчит сам: новогодняя ночь идёт и в первый день (владелец 26.12.2026: сундук всем, кто зашёл). */
const OWN_RULE = ['AnnounceHost']

test('первый день — без окон: каждое окно, что открывается само, идёт через quietFirstDay', () => {
  const hosts = read('components/hosts.tsx')
  const late = [...hosts.matchAll(/export const (\w+) = (quietFirstDay\()?lateMount\(/g)]
  expect(late.length).toBeGreaterThan(5)
  const loud = late.filter((m) => !m[2] && ![...BY_HAND, ...OWN_RULE].includes(m[1]!)).map((m) => m[1])
  expect(loud, 'новое окно открывается само и не молчит в первый день: оберни его в quietFirstDay').toEqual([])
  expect(read('components/announce/AnnounceHost.tsx')).toMatch(/!calm \|\| \(cur\?\.kind === 'newyear' && \(!firstVisit\(\) \|\| hasPlayedOnce\(\)\)\)/)
  for (const name of ['WishWatch', 'LagCard', 'VoteHost']) expect(hosts, name).toMatch(new RegExp('export const ' + name + ' = quietFirstDay\\('))
})

test('на первом лобби справа ничего не висит', () => {
  const play = read('screens/Play.tsx')
  for (const tag of ['<Recommend', '<ModOffNote', '<SkinCta']) expect(play, tag).toMatch(new RegExp('calm \\? null : ' + tag))
})

test('в первом запуске нет вопросов: автозапуск, опрос, музыка, графика, гайд, посох', () => {
  const screen = read('components/firststart/FirstStart.tsx') + read('state/firstStart.ts') + read('state/onboarding.ts')
  expect(screen).not.toMatch(/uiChoice|uiConfirm|SeasonGift|Survey|startTour|setMusic|PcStep/)
})
