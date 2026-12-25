import { expect, test } from 'bun:test'
import { autoSearch, autoStep, canSearchAlone, minutesLeft, type AutoFacts } from './bisectAuto'

const base: AutoFacts = { auto: autoSearch(40), phase: null, verified: false, launched: false, running: false, crashed: false, ranS: 0 }

test('ищем без игрока, только если сборка падает сама на старте', () => {
  expect(canSearchAlone(40)).toBe(true)
  expect(canSearchAlone(900)).toBe(false)
  expect(canSearchAlone(undefined)).toBe(false)
  expect(autoSearch(40).survive).toBe(70)
  expect(autoSearch(8).survive).toBe(60)
})

test('сначала вся сборка: упала сама — делим, прожила — зовём игрока', () => {
  expect(autoStep(base)).toBe('launch')
  expect(autoStep({ ...base, launched: true })).toBe('wait')
  expect(autoStep({ ...base, launched: true, running: true, ranS: 50 })).toBe('wait')
  expect(autoStep({ ...base, launched: true, crashed: true })).toBe('split')
  expect(autoStep({ ...base, launched: true, running: true, ranS: 70 })).toBe('hand-over')
})

/** Поиск целиком: 20 модов, виноват один; игра с ним падает, без него живёт. */
test('виновник находится без единого вопроса', () => {
  const mods = Array.from({ length: 20 }, (_, i) => 'mod' + i)
  for (const culprit of mods) {
    const auto = autoSearch(40)
    let suspects: string[] = []
    let on = [...mods]
    let off: string[] = []
    let phase: AutoFacts['phase'] = null
    let verified = false
    let f: AutoFacts = { ...base, auto }
    let launches = 0
    const plan = () => {
      if (suspects.length === 1) phase = 'found'
      else {
        off = suspects.slice(0, Math.ceil(suspects.length / 2))
        phase = 'test'
      }
    }
    let done = ''
    for (let i = 0; i < 80 && !done; i++) {
      const step = autoStep({ ...f, auto, phase, verified })
      if (step === 'launch') {
        launches++
        const crash = (auto.stage === 'check' ? on : on.filter((m) => !off.includes(m))).includes(culprit)
        f = { ...f, launched: true, running: !crash, crashed: crash, ranS: crash ? 0 : auto.survive }
      } else if (step === 'split') {
        auto.stage = 'search'
        suspects = [...mods]
        plan()
        f = { ...base }
      } else if (step === 'crashed' || step === 'started') {
        if (step === 'crashed') {
          on = on.filter((m) => !off.includes(m))
          suspects = suspects.filter((m) => !off.includes(m))
        } else suspects = suspects.filter((m) => off.includes(m))
        verified = step === 'started' && suspects.length === 1
        plan()
        f = { ...base }
      } else if (step === 'verify') {
        off = [...suspects]
        phase = 'test'
        f = { ...base }
      } else if (step === 'finish') done = suspects[0]
      else throw new Error('stuck on ' + step)
    }
    expect(done).toBe(culprit)
    expect(launches).toBeLessThanOrEqual(7)
  }
})

test('упёрлись — показываем, что вышло', () => {
  const auto = { ...autoSearch(40), stage: 'search' as const }
  expect(autoStep({ ...base, auto, phase: 'stuck' })).toBe('show')
  expect(autoStep({ ...base, auto, phase: 'notMods' })).toBe('show')
})

test('минуты до конца — с запасом', () => {
  expect(minutesLeft(5, 70)).toBe(10)
  expect(minutesLeft(0, 60)).toBe(2)
})
