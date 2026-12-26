import { beforeEach, expect, mock, test } from 'bun:test'

const prefs = new Map<string, string>()
mock.module('../lib/prefs', () => ({
  readPref: (k: string, fallback: string) => (prefs.has(k) ? prefs.get(k)! : fallback),
  writePref: (k: string, v: string) => void prefs.set(k, v),
  hydratePrefs: async () => {},
}))

const {
  GUEST_CLOSED,
  completeStep,
  dropFirstSteps,
  firstStepsPlayed,
  goStep,
  hideFirstSteps,
  markStep,
  marksOf,
  nextStep,
  offerFirstSteps,
  openFirstSteps,
  parseSaved,
  pauseFirstSteps,
  resumeStep,
  settleFirstSteps,
  skipStep,
  stepsAhead,
  useFirstSteps,
} = await import('./firstSteps')

const fresh = { bare: true, gift: 'ready', friends: 0, played: false } as const
const now = () => useFirstSteps.getState()
/** Лаунчер закрыли и открыли: в памяти пусто, на диске — что записали. */
const restart = () => useFirstSteps.setState({ phase: 'off', step: 'skin', marks: {}, settled: false, gain: null })

beforeEach(() => {
  prefs.clear()
  restart()
})

test('a newcomer walks skin, halo, friend, game, and the path ends with the first launch', () => {
  openFirstSteps()
  settleFirstSteps(fresh)
  const seen = [now().step]
  for (const id of ['skin', 'halo', 'friend'] as const) {
    completeStep(id)
    seen.push(now().step)
  }
  expect(seen).toEqual(['skin', 'halo', 'friend', 'play'])
  firstStepsPlayed()
  expect(now().phase, 'everything is done: nothing stays in the lobby').toBe('off')
  expect(prefs.get('m-onb-done'), 'the first run is over').toBe('1')
})

test('a finished path is not offered again, though the service still calls the player a newcomer', () => {
  openFirstSteps()
  settleFirstSteps(fresh)
  for (const id of ['skin', 'halo', 'friend'] as const) completeStep(id)
  firstStepsPlayed()
  offerFirstSteps(fresh)
  expect(now().phase).toBe('off')
  expect(stepsAhead(), 'the figure goes back to its usual place').toBe(false)
})

test('skipping never blocks the game, and what was skipped waits in the lobby', () => {
  openFirstSteps()
  settleFirstSteps(fresh)
  skipStep()
  skipStep()
  skipStep()
  expect(now().step).toBe('play')
  firstStepsPlayed()
  expect(now()).toMatchObject({ phase: 'paused', step: 'skin', marks: { skin: 'skip', halo: 'skip', friend: 'skip', play: 'done' } })
})

test('a step put off comes back after the ones that are left', () => {
  expect(nextStep({ skin: 'skip' }, 'skin')).toBe('halo')
  expect(nextStep({ friend: 'done' }, 'friend'), 'jumped ahead by a hotbar cell: the game comes first, then the untouched').toBe('play')
  expect(nextStep({ skin: 'skip', halo: 'done', friend: 'done' }, 'friend')).toBe('play')
  expect(nextStep({ skin: 'skip', halo: 'done', friend: 'done', play: 'done' }, 'play'), 'a skipped step is not forced twice').toBeNull()
  expect(resumeStep({ skin: 'skip', halo: 'done' })).toBe('skin')
})

test('leaving midway keeps the place: the next start shows the hotbar, a click goes on', () => {
  openFirstSteps()
  settleFirstSteps(fresh)
  completeStep('skin')
  pauseFirstSteps()
  restart()
  openFirstSteps()
  settleFirstSteps({ ...fresh, bare: false })
  expect(now()).toMatchObject({ phase: 'paused', step: 'halo', marks: { skin: 'done' } })
  goStep('halo')
  expect(now().phase).toBe('on')
})

test('closing the launcher midway reopens the same step', () => {
  openFirstSteps()
  settleFirstSteps(fresh)
  skipStep()
  restart()
  openFirstSteps()
  settleFirstSteps(fresh)
  expect(now()).toMatchObject({ phase: 'on', step: 'halo', marks: { skin: 'skip' } })
})

test('what the service already knows is not asked again', () => {
  openFirstSteps()
  settleFirstSteps({ bare: false, gift: 'gone', friends: 2, played: false })
  expect(now().step).toBe('play')
  expect(marksOf({}, { bare: null, gift: 'failed', friends: 0, played: false }), 'a silent service proves nothing').toEqual({})
  expect(marksOf({ halo: 'done' }, fresh), 'a done step never opens again').toEqual({ halo: 'done' })
})

test('a guest without an account gets one step: the game', () => {
  openFirstSteps()
  settleFirstSteps(fresh, GUEST_CLOSED)
  expect(now().step).toBe('play')
  skipStep(GUEST_CLOSED)
  expect(now().phase, 'putting the game off is leaving to the lobby').toBe('paused')
})

test('an account that went through the old wizard is offered the steps in the lobby, never full screen', () => {
  offerFirstSteps({ bare: false, gift: 'ready', friends: 0, played: true })
  expect(now()).toMatchObject({ phase: 'paused', step: 'halo' })
  hideFirstSteps()
  restart()
  offerFirstSteps(fresh)
  expect(now().phase, 'hidden by the person: gone for good').toBe('off')
})

test('a friend link marked as sent is not undone by an empty friend list', () => {
  openFirstSteps()
  settleFirstSteps(fresh)
  markStep('friend', 'done')
  settleFirstSteps(fresh)
  expect(now().marks.friend).toBe('done')
})

const saved: Array<{ raw: string; want: unknown; why: string }> = [
  { raw: '', want: null, why: 'nothing saved' },
  { raw: 'over', want: null, why: 'a finished path is not a place to return to' },
  { raw: '{', want: null, why: 'a broken file starts over instead of crashing the lobby' },
  { raw: '{"phase":"on","step":"server"}', want: null, why: 'an unknown step' },
  { raw: '{"phase":"on","step":"halo","marks":{"skin":"done","halo":"what"}}', want: { phase: 'on', step: 'halo', marks: { skin: 'done' } }, why: 'an unknown mark is dropped' },
]
for (const c of saved) test('saved place: ' + c.why, () => expect(parseSaved(c.raw) as unknown).toEqual(c.want))

test('брошенный путь: место под хотбар держится на старте, но не дольше ответа службы', () => {
  openFirstSteps()
  restart()
  expect([stepsAhead(1000), stepsAhead(20_000)]).toEqual([true, false])
  dropFirstSteps()
  expect(stepsAhead(1000)).toBe(false)
  openFirstSteps()
  dropFirstSteps()
  expect(now().phase, 'идущий путь ответ службы не обрывает').toBe('on')
  expect(stepsAhead(20_000)).toBe(true)
})
