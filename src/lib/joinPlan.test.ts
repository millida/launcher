import { expect, test } from 'bun:test'
import { joinPlan, loaderBuild, type JoinPlan } from './joinPlan'

const BUILDS = [
  { name: 'HiTech', version: '26.2' },
  { name: 'Ваниль', version: '1.21.4' },
  { name: 'Старьё', version: '1.16.5' },
]

// builds x selected x server versions -> verdict. Каждый случай закреплён потому,
// что молчаливый запуск текущей сборки — это «Outdated client» на сервере друга
// без единой подсказки, что делать.
const CASES: [typeof BUILDS, string, string[], JoinPlan, string][] = [
  [
    BUILDS,
    'HiTech',
    [],
    { kind: 'unknown', build: 'HiTech', version: '26.2' },
    'сервер не сказал версию — спрашиваем, а не запускаем выбранное молча',
  ],
  [
    BUILDS,
    'Ваниль',
    ['1.21'],
    { kind: 'launch', build: 'Ваниль' },
    'выбранная сборка подходит — вопросов нет',
  ],
  [
    BUILDS,
    'HiTech',
    ['1.21'],
    { kind: 'switch', build: 'Ваниль', version: '1.21.4' },
    'подходящая сборка есть — переключаемся сами',
  ],
  [
    BUILDS,
    'HiTech',
    ['1.7.10'],
    { kind: 'mismatch', build: 'HiTech', version: '26.2' },
    'под версию сервера сборки нет — предлагаем создать',
  ],
  [
    [],
    '',
    ['1.20.1'],
    { kind: 'create', version: '1.20.1' },
    'сборок нет вовсе — сразу создание под версию сервера',
  ],
  [
    [],
    '',
    [],
    { kind: 'create', version: '' },
    'ни сборок, ни версии — создание без предзаполнения',
  ],
  [
    BUILDS,
    'Удалённая',
    ['1.21'],
    { kind: 'switch', build: 'Ваниль', version: '1.21.4' },
    'выбранной сборки уже нет — решение считается от первой',
  ],
]

test('решение о сборке для входа на сервер', () => {
  for (const [builds, selected, wanted, want, why] of CASES) {
    expect(joinPlan(builds, selected, wanted), why).toEqual(want)
  }
})

const MODDED = [
  { name: 'Clean', version: '1.21.1', loader: 'fabric' },
  { name: 'ATM10', version: '1.21.1', loader: 'neoforge' },
  { name: 'ATM10 copy', version: '1.21.1', loader: 'neoforge' },
  { name: 'Next', version: '1.21.4', loader: 'neoforge' },
  { name: 'Old', version: '1.20.1', loader: 'forge' },
]

const LOADER_CASES: [string, string[], string, string | null, string][] = [
  ['Clean', ['1.21.1'], 'neoforge', 'ATM10', 'a NeoForge server refuses a clean build: «You are trying to connect to a server that is running NeoForge, but you are not»'],
  ['ATM10 copy', ['1.21.1'], 'NeoForge', 'ATM10 copy', 'the selected build stays when it fits'],
  ['Next', ['1.21.1'], 'neoforge', 'ATM10', 'a modded server takes its exact version only'],
  ['Clean', ['1.20.1'], 'forge', 'Old', 'Forge is matched the same way'],
  ['Clean', ['1.21.1'], 'forge', null, 'NeoForge is not Forge'],
  ['ATM10', ['1.21.1'], 'paper', null, 'a plugin server is joined with a clean build'],
  ['ATM10', [], 'neoforge', null, 'an unknown version is asked about, not guessed'],
]

for (const [selected, wanted, core, want, why] of LOADER_CASES)
  test(`a ${core} ${wanted.join() || '?'} server from «${selected}»: ${why}`, () => {
    expect(loaderBuild(MODDED, selected, wanted, core)).toBe(want)
  })
