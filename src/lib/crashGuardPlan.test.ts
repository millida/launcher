import { beforeEach, describe, expect, test } from 'bun:test'
import type { CrashAction } from '../ipc/events'
import {
  clearGuard,
  guardHistory,
  gbLabel,
  guardMove,
  healedBy,
  depTitle,
  healedText,
  movedOnly,
  swapNames,
  keepMods,
  keptMods,
  MAX_OFF,
  planSteps,
  ramOffer,
  ramText,
  RAM_WINDOW_MS,
  RECRASH_MS,
  recordAttempt,
  REPEAT_MS,
  START_WINDOW_MS,
  stepsCode,
  sweepList,
  switchedOnText,
  takeRecrash,
  type CrashFacts,
  type GuardAttempt,
  trialResult,
  goodMove,
  keepBroken,
  keptBroken,
} from './crashGuardPlan'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

beforeEach(() => store.clear())

const NOW = 2_000_000_000
const plan = (steps: [string, string][]): CrashAction => ({ kind: 'fix-plan', label: 'Починить сборку', arg: JSON.stringify(steps), steps: steps.map((s) => s[0]) })
const facts = (kind: string, actions: CrashAction[], more: Partial<CrashFacts['info']> = {}, rest: Partial<CrashFacts> = {}): CrashFacts => ({
  info: { profile: 'Моя сборка', kind, actions, ...more },
  startedAt: NOW - 20_000,
  now: NOW,
  history: [],
  kept: [],
  ...rest,
})
const auto = (kind: string, ago: number): GuardAttempt => ({ at: NOW - ago, action: 'auto_after_crash', kind, steps: '' })

test('нехватка зависимости, версия мода, загрузчика: план без отключений чиним сами', () => {
  const steps: [string, string][] = [
    ['install-dep', 'cloth-config|>=11.0.99'],
    ['set-mod-version', 'sodium.jar|0.8.14'],
    ['update-loader', 'fabricloader|>=0.17'],
  ]
  expect(guardMove(facts('missing_deps', [plan(steps)]))).toEqual({ do: 'plan', steps, off: [] })
  for (const kind of ['old_loader', 'wrong_mc', 'wrong_loader', 'missing_renderer'])
    expect(guardMove(facts(kind, [plan([['update-loader', 'fabricloader|>=0.17']])])).do).toBe('plan')
})

test('выключение мода в плане — только когда мод назвал сам загрузчик, и с «Вернуть»', () => {
  const p = plan([
    ['install-dep', 'cloth-config|*'],
    ['disable-mod', 'voxy.jar'],
  ])
  expect(guardMove(facts('missing_deps', [p], { loaderNamed: true }))).toEqual({
    do: 'plan',
    steps: [
      ['install-dep', 'cloth-config|*'],
      ['disable-mod', 'voxy.jar'],
    ],
    off: ['voxy.jar'],
  })
  expect(guardMove(facts('missing_deps', [p]))).toEqual({ do: 'window', why: 'nofix' })
})

test('конфликт с названными модами: нужная версия, иначе выключение названных', () => {
  const version = plan([['set-mod-version', 'sodium-fabric-0.5.3.jar|*']])
  expect(guardMove(facts('mixin', [version], { loaderNamed: true, culprits: ['sodium-fabric-0.5.3.jar'] }))).toEqual({
    do: 'plan',
    steps: [['set-mod-version', 'sodium-fabric-0.5.3.jar|*']],
    off: [],
  })
  const off = plan([['disable-mod', 'optifabric-1.13.0.jar']])
  expect(guardMove(facts('conflict', [off], { loaderNamed: true }))).toMatchObject({ do: 'plan', off: ['optifabric-1.13.0.jar'] })
  expect(guardMove(facts('conflict', [], { loaderNamed: true, culprits: ['iris-1.7.0.jar', 'iris-1.7.0.jar', 'sodium.jar'] }))).toEqual({
    do: 'disable',
    off: ['iris-1.7.0.jar', 'sodium.jar'],
  })
})

test('догадка по стеку и неизвестная причина — только окно, сборку не трогаем', () => {
  const p = plan([['set-mod-version', 'somemod.jar|*']])
  for (const kind of ['conflict', 'mixin', 'api_mismatch', 'mod_loading'])
    expect(guardMove(facts(kind, [p], { culprits: ['somemod.jar'] }))).toEqual({ do: 'window', why: 'nofix' })
  for (const kind of ['unknown', 'oom', 'own_mod', 'gpu', '']) expect(guardMove(facts(kind, [p], { loaderNamed: true }))).toEqual({ do: 'window', why: 'unknown' })
  expect(guardMove(facts('missing_deps', []))).toEqual({ do: 'window', why: 'nofix' })
  expect(guardMove({ ...facts('missing_deps', [p]), info: { profile: '', kind: 'missing_deps', actions: [p] } })).toEqual({ do: 'window', why: 'unknown' })
})

test('мод Millida не выключается никогда: у него свой карантин', () => {
  const own = 'millida-mod-fabric-1.20.1-0.2.18.jar'
  expect(guardMove(facts('conflict', [], { loaderNamed: true, culprits: [own] }))).toEqual({ do: 'window', why: 'nofix' })
  expect(guardMove(facts('conflict', [], { loaderNamed: true, culprits: [own, 'iris.jar'] }))).toEqual({ do: 'disable', off: ['iris.jar'] })
  expect(guardMove(facts('conflict', [plan([['disable-mod', 'test-millida-mod-fabric-0.2.54-release.jar']])], { loaderNamed: true }))).toEqual({ do: 'window', why: 'nofix' })
  const mixed = plan([
    ['disable-mod', own],
    ['install-dep', 'fabric-api|*'],
  ])
  expect(guardMove(facts('missing_deps', [mixed], { loaderNamed: true }))).toEqual({ do: 'plan', steps: [['install-dep', 'fabric-api|*']], off: [] })
})

test('повтор той же причины после автопочинки — окно; другая причина — ещё одна попытка, но не по кругу', () => {
  const p = plan([['install-dep', 'cloth-config|*']])
  expect(guardMove(facts('missing_deps', [p], {}, { history: [auto('missing_deps', 60_000)] }))).toEqual({ do: 'window', why: 'repeat' })
  expect(guardMove(facts('missing_deps', [p], {}, { history: [auto('missing_deps', REPEAT_MS + 1)] })).do).toBe('plan')
  expect(guardMove(facts('wrong_mc', [p], {}, { history: [auto('missing_deps', 60_000)] })).do).toBe('plan')
  expect(guardMove(facts('wrong_mc', [p], {}, { history: [auto('missing_deps', 120_000), auto('old_loader', 60_000)] }))).toEqual({ do: 'window', why: 'repeat' })
  const before: GuardAttempt = { at: NOW - 60_000, action: 'auto_prelaunch', kind: 'missing_dep', steps: '' }
  expect(guardMove(facts('missing_deps', [p], {}, { history: [before] })).do).toBe('plan')
})

test('цикл невозможен: вылет → починка → тот же вылет → окно', () => {
  const p = plan([['set-mod-version', 'sodium.jar|*']])
  const first = guardMove(facts('mixin', [p], { loaderNamed: true }))
  expect(first.do).toBe('plan')
  recordAttempt('Моя сборка', { action: 'auto_after_crash', kind: 'mixin', steps: 'version:sodium' }, NOW)
  const second = guardMove(facts('mixin', [p], { loaderNamed: true }, { now: NOW + 40_000, startedAt: NOW + 20_000, history: guardHistory('Моя сборка', NOW + 40_000) }))
  expect(second).toEqual({ do: 'window', why: 'repeat' })
})

test('вылет посреди игры — не отказ загрузчика на старте', () => {
  const p = plan([['install-dep', 'cloth-config|*']])
  expect(guardMove(facts('missing_deps', [p], {}, { startedAt: NOW - START_WINDOW_MS - 1 }))).toEqual({ do: 'window', why: 'late' })
  expect(guardMove(facts('missing_deps', [p], {}, { startedAt: 0 }))).toEqual({ do: 'window', why: 'late' })
})

test('вернул мод сам — снова не выключаем; слишком много модов разом — окно', () => {
  expect(guardMove(facts('conflict', [], { loaderNamed: true, culprits: ['iris.jar'] }, { kept: ['iris.jar'] }))).toEqual({ do: 'window', why: 'nofix' })
  expect(guardMove(facts('conflict', [plan([['disable-mod', 'iris.jar']])], { loaderNamed: true }, { kept: ['iris.jar'] }))).toEqual({ do: 'window', why: 'nofix' })
  const many = Array.from({ length: MAX_OFF + 1 }, (_, i) => `mod${i}.jar`)
  expect(guardMove(facts('conflict', [], { loaderNamed: true, culprits: many }))).toEqual({ do: 'window', why: 'nofix' })
  keepMods('Моя сборка', ['iris.jar'])
  keepMods('Моя сборка', ['iris.jar', 'sodium.jar'])
  expect(keptMods('Моя сборка')).toEqual(['iris.jar', 'sodium.jar'])
})

test('план, который не прочесть, не выполняется', () => {
  expect(planSteps([{ kind: 'install-dep', label: 'x', arg: 'a|*' }])).toBeNull()
  expect(planSteps([{ kind: 'fix-plan', label: 'x', arg: 'не json' }])).toBeNull()
  expect(planSteps([{ kind: 'fix-plan', label: 'x', arg: '[]' }])).toBeNull()
  expect(planSteps([{ kind: 'fix-plan', label: 'x', arg: '[[1,2]]' }])).toBeNull()
  expect(guardMove(facts('missing_deps', [{ kind: 'fix-plan', label: 'x', arg: '[["rm","/"]]' }]))).toEqual({ do: 'window', why: 'nofix' })
})

test('recrash — один раз на починку и только в первые 10 минут', () => {
  recordAttempt('A', { action: 'auto_after_crash', kind: 'mixin', steps: 'version:sodium' }, NOW)
  expect(takeRecrash('A', NOW + 60_000)).toMatchObject({ kind: 'mixin', steps: 'version:sodium' })
  expect(takeRecrash('A', NOW + 90_000)).toBeNull()
  recordAttempt('B', { action: 'auto_startup', kind: 'missing_dep', steps: 'install-dep:Fabric API' }, NOW)
  expect(takeRecrash('B', NOW + RECRASH_MS + 1)).toBeNull()
  recordAttempt('C', { action: 'auto_prelaunch', kind: 'missing_dep', steps: '' }, NOW)
  clearGuard('C')
  expect(takeRecrash('C', NOW + 1000)).toBeNull()
  expect(guardHistory('C', NOW)).toEqual([])
})

test('уведомление и телеметрия говорят коротко, что сделано', () => {
  const steps: [string, string][] = [
    ['install-dep', 'sodium|*'],
    ['disable-mod', 'iris-1.7.0+mc1.20.1.jar'],
    ['set-mod-version', 'lithium-fabric-0.11.2.jar|*'],
  ]
  expect(stepsCode(steps)).toBe('install-dep:sodium,disable:iris,version:lithium-fabric')
  expect(healedText(healedBy(steps))).toBe('Починили сборку: докачали Sodium; обновили lithium-fabric; выключили iris')
  expect(healedText({ installed: ['a', 'b', 'c', 'd', 'e'], moved: [], off: [] })).toBe('Починили сборку: докачали a, b, c и ещё 2')
  expect(healedText({ installed: [], moved: [], off: [] })).toBe('')
})

test('включённый обратно мод: говорим, какой и кому он нужен', () => {
  expect(switchedOnText([{ title: 'Sodium', by: ['Sodium Extra', "Reese's Sodium Options"] }])).toBe("Включили Sodium — без него не запустятся: Sodium Extra, Reese's Sodium Options")
  // Цепочка: Sodium нужен включённому тут же Iris — его второй раз не называем.
  expect(switchedOnText([{ title: 'Iris', by: ['Oculus Addon'] }, { title: 'Sodium', by: ['Iris'] }])).toBe('Включили Iris, Sodium — без него не запустятся: Oculus Addon')
  expect(switchedOnText([{ title: 'Sodium', by: [] }])).toBe('Включили Sodium')
})

test('обход после старта берёт только сборки с модами', () => {
  expect(
    sweepList([
      { name: 'Ванилла', loader: 'vanilla' },
      { name: 'Фабрик', loader: 'fabric' },
      { name: 'Старый фабрик', fabric: true },
      { name: 'Форж', loader: 'NeoForge' },
      { name: '', loader: 'forge' },
    ]),
  ).toEqual(['Фабрик', 'Старый фабрик', 'Форж'])
})

test('зависимость в уведомлении — названием, а не id', () => {
  expect(depTitle('fabric-api')).toBe('Fabric API')
  expect(depTitle('mezz_config')).toBe('JEI')
  expect(depTitle('some_cool-lib')).toBe('Some Cool Lib')
})

const ram = (mb: string): CrashAction => ({ kind: 'set-ram', label: 'Выделить 6 ГБ памяти', arg: mb })

test('нехватка памяти: кнопку set-ram нажимаем сами', () => {
  expect(guardMove(facts('oom', [ram('6144')]))).toEqual({ do: 'ram', mb: 6144 })
  expect(guardMove(facts('oom', [ram('6144')], {}, { startedAt: NOW - 20 * 60_000 }))).toEqual({ do: 'ram', mb: 6144 })
  expect(guardMove(facts('oom', [ram('6144')], {}, { startedAt: NOW - RAM_WINDOW_MS - 1 }))).toEqual({ do: 'window', why: 'late' })
})

test('нехватка памяти: без кнопки, с чужим видом вылета или с негодным объёмом — окно', () => {
  expect(guardMove(facts('oom', [])).do).toBe('window')
  expect(guardMove(facts('oom', [ram('0')])).do).toBe('window')
  expect(guardMove(facts('oom', [ram('abc')])).do).toBe('window')
  expect(guardMove(facts('crash', [ram('6144')]))).toEqual({ do: 'window', why: 'unknown' })
  expect(ramOffer('oom', [ram('99999')])).toBe(0)
})

test('повторная нехватка памяти после автоповышения — окно, не второй круг', () => {
  expect(guardMove(facts('oom', [ram('8192')], {}, { history: [auto('oom', 60_000)] }))).toEqual({ do: 'window', why: 'repeat' })
  expect(guardMove(facts('oom', [ram('8192')], {}, { history: [auto('oom', REPEAT_MS + 1)] })).do).toBe('ram')
})

test('уведомление о памяти: гигабайты как в ядре', () => {
  expect(gbLabel(6144)).toBe(6)
  expect(gbLabel(5120)).toBe(5)
  expect(ramText(6144)).toBe('Не хватило памяти — дали 6 ГБ')
  expect(stepsCode([['set-ram', '6144']])).toBe('set-ram:6144')
})

test('проверка без мода Millida: в телеметрии видно, помогла ли она', () => {
  expect(trialResult('guilty')).toBe('ok')
  expect(trialResult('innocent')).toBe('recrash')
  expect(trialResult('overturned')).toBe('recrash')
  expect(trialResult('unclear')).toBe('fail')
})

test('второй вылет подряд на старте — возвращаем моды, с которыми работало', () => {
  const back = { kind: 'restore-good', label: '', steps: ['− new.jar'] }
  const info = { profile: 'b', kind: 'unknown', actions: [back], row: 2, ranS: 40 }
  expect(goodMove(info, [], false)).toBe(true)
  expect(goodMove({ ...info, kind: 'mixin' }, [], false)).toBe(true)
  // первый вылет — окно с кнопкой; без кнопки возвращать нечего
  expect(goodMove({ ...info, row: 1 }, [], false)).toBe(false)
  expect(goodMove({ ...info, actions: [] }, [], false)).toBe(false)
  // долго играл — сборка запускается; моды ни при чём; игрок отменил возврат; уже возвращали
  expect(goodMove({ ...info, ranS: 900 }, [], false)).toBe(false)
  for (const kind of ['oom', 'amd_driver', 'gpu_memory', 'java_version']) expect(goodMove({ ...info, kind }, [], false)).toBe(false)
  expect(goodMove(info, [], true)).toBe(false)
  expect(goodMove(info, [{ action: 'auto_after_crash', kind: 'unknown', steps: 'restore-good', at: 1 }], false)).toBe(false)
})

test('отмена возврата помнится до удачной игры', () => {
  keepBroken('b')
  expect(keptBroken('b')).toBe(true)
  clearGuard('b')
  expect(keptBroken('b')).toBe(false)
})

describe('сменили версию мода сами', () => {
  const swap = (title: string, from: string, to: string) => ({ title, from, to })
  const cases: [ReturnType<typeof swap>, string][] = [
    [swap('Iris', '1.8.14-beta.1+1.21.1-neoforge', '1.8.12+1.21.1-neoforge'), 'Iris 1.8.14-beta.1 → 1.8.12'],
    [swap('Armor HUD', '8.1.1.3', '8.1.0.0'), 'Armor HUD 8.1.1.3 → 8.1.0.0'],
    [swap('More Culling', '1.0.6+forge', '1.0.6+neoforge'), 'More Culling 1.0.6+forge → 1.0.6+neoforge'],
    [swap('Мод из папки', '', '1.2'), 'Мод из папки'],
  ]
  for (const [s, want] of cases) test(want, () => expect(swapNames([s])).toEqual([want]))
  test('уведомление называет, что на что', () => {
    expect(healedText({ installed: ['Sodium'], moved: [], swapped: swapNames([cases[1]![0]]), off: [] })).toBe('Починили сборку: докачали Sodium; сменили версию Armor HUD 8.1.1.3 → 8.1.0.0')
  })
  test('мод не называем дважды: каталог и файл пишут имя по-разному', () => {
    expect(movedOnly({ moved: ['Iris'], swaps: [{ title: 'Iris Shaders' }] })).toEqual([])
    expect(movedOnly({ moved: ['Iris', 'Sodium'], swaps: [{ title: 'Iris' }] })).toEqual(['Sodium'])
  })
})
