import { beforeEach, expect, mock, test } from 'bun:test'

// One file covers both stores: mock.module registrations are global to the test
// run, so splitting them would leave two suites fighting over the same paths.
const prefs = new Map<string, string>()
const screens: string[] = []
let hydrated = 0
let diskDone = ''

mock.module('../lib/prefs', () => ({
  readPref: (k: string, fallback: string) => (prefs.has(k) ? prefs.get(k)! : fallback),
  writePref: (k: string, v: string) => void prefs.set(k, v),
  hydratePrefs: async () => {
    hydrated += 1
    // The disk copy wins on boot: a wiped web storage must not re-run the wizard.
    if (diskDone) prefs.set('m-onb-done', diskDone)
  },
}))
let played = false
mock.module('../components/daily/playedOnce', () => ({ hasPlayedOnce: () => played }))
mock.module('./ui', () => ({ setScreen: (s: string) => void screens.push(s) }))

const opened: string[] = []
mock.module('./firstStart', () => ({ openFirstStart: async () => void opened.push('open'), passFirstStart: () => void prefs.set('m-onb-done', '1') }))
mock.module('../lib/heldInvite', () => ({ askHeldInvite: async () => {} }))

const { markMillidaEver, maybeStartOnboarding, millidaEver } = await import('./onboarding')
const { TOUR_STEPS, startTour, stopTour, tourDone, tourNext, tourPrev, useTour } = await import('./tour')

beforeEach(() => {
  prefs.clear()
  screens.length = 0
  diskDone = ''
  hydrated = 0
  played = false
  opened.length = 0
  useTour.setState({ active: false, index: 0 })
})

test('the first run opens once; a finished one never does again', async () => {
  await maybeStartOnboarding()
  expect(opened).toEqual(['open'])
  diskDone = '1'
  await maybeStartOnboarding()
  expect(opened, 'the first start came back to a person who had passed it').toEqual(['open'])
})

test('a person who has already played is not a newcomer, even without the mark of the old wizard', async () => {
  played = true
  await maybeStartOnboarding()
  expect(opened).toEqual([])
  expect(prefs.get('m-onb-done')).toBe('1')
})

/// Web storage is cleared by every "reset the launcher" advice on the internet;
/// the durable file is what the decision must be based on.
test('the first run decision waits for the durable prefs file', async () => {
  diskDone = '1'
  await maybeStartOnboarding()
  expect(hydrated).toBe(1)
  expect(opened).toEqual([])
})

test('the Millida-login flag is off until a login marks it, and then it sticks', () => {
  expect(millidaEver()).toBe(false)
  markMillidaEver()
  expect(millidaEver()).toBe(true)
  expect(prefs.get('m-mil-ever')).toBe('1')
})

test('every guide step stays on the lobby, since all sections now live there', () => {
  startTour()
  for (let i = 0; i < TOUR_STEPS.length - 1; i++) tourNext()
  expect([...new Set(screens)], 'the rebuilt guide points at lobby elements only, so it must never leave the lobby').toEqual(['play'])
})

/// The last "Далее" is the only way most users end the tour, so it must also
/// record completion — otherwise the guide reopens on the next launch.
test('walking to the end closes the tour and marks it done', () => {
  startTour()
  for (let i = 0; i < TOUR_STEPS.length; i++) tourNext()
  expect(useTour.getState().active).toBe(false)
  expect(tourDone()).toBe(true)
})

test('skipping marks the tour done', () => {
  startTour()
  stopTour()
  expect(useTour.getState().active).toBe(false)
  expect(tourDone()).toBe(true)
})

test('back stops at the first step instead of falling off the list', () => {
  startTour()
  tourPrev()
  tourPrev()
  expect(useTour.getState().index).toBe(0)
  expect(useTour.getState().active).toBe(true)
})

test('every step points at a selector and carries text', () => {
  TOUR_STEPS.forEach((s, i) => {
    expect(
      s.sel.length,
      'step ' + i + ' has no target selector: an empty one dims the screen with no highlight',
    ).toBeGreaterThan(0)
    expect(s.title.length && s.text.length, 'step ' + i + ' is missing title or text').toBeTruthy()
  })
})
