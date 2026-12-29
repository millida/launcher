import { describe, expect, test } from 'bun:test'
import type { ModProblem } from '../ipc/events'
import { MAX_PROBLEM_WINDOWS, brokenRange, planFor, readablePredicate, readableRange, windowsFor } from './modProblemsPlan'

const wrong: ModProblem = { kind: 'wrong_game', file: 'sodium-fabric-0.5.3.jar', title: 'Sodium', need: '1.20.1 || 1.20.2' }
const missing: ModProblem = { kind: 'missing_dep', file: 'lithium-0.12.jar', title: '', need: 'cloth-config' }

describe('planFor: мод под другую версию игры', () => {
  const plan = planFor(wrong, '1.21.1')
  test('главная кнопка — заменить мод версией под игру сборки', () => {
    expect(plan.primary).toEqual({ kind: 'fix', step: 'set-mod-version', arg: 'sodium-fabric-0.5.3.jar|*' })
  })
  test('замену уже искали — ведём в поиск, а не повторяем', () => {
    const again = planFor({ ...wrong, tried: true }, '1.21.1')
    expect(again.primary).toEqual({ kind: 'search', text: 'Sodium' })
    expect(again.primaryLabel).toContain('Sodium')
  })
  test('вторая — выключить именно этот файл', () => {
    expect(plan.off).toEqual({ kind: 'fix', step: 'disable-mod', arg: 'sodium-fabric-0.5.3.jar' })
  })
  test('заголовок называет мод и игру, версии автора читаются', () => {
    expect(plan.title).toContain('Sodium')
    expect(plan.title).toContain('1.21.1')
    expect(plan.message).toContain('1.20.1, 1.20.2')
  })
})

describe('planFor: нет обязательной зависимости', () => {
  const plan = planFor(missing, '1.21.1')
  test('главная кнопка ведёт в каталог за этим модом', () => {
    expect(plan.primary).toEqual({ kind: 'find', slug: 'cloth-config' })
    expect(plan.primaryLabel).toContain('cloth-config')
  })
  test('без названия в манифесте мод зовётся по файлу без версии', () => {
    expect(plan.title).toContain('lithium')
    expect(plan.title).not.toContain('0.12')
  })
  test('выключить — файл мода, который просит зависимость', () => {
    expect(plan.off).toEqual({ kind: 'fix', step: 'disable-mod', arg: 'lithium-0.12.jar' })
  })
})

describe('planFor: зависимость стоит, но не той версии', () => {
  const plan = planFor({ kind: 'wrong_dep', file: 'veil-4.6.1.jar', title: 'Veil', need: 'sodium', dep: 'Sodium', have: '0.8.13', range: '>=0.8.14-beta.3' }, '1.21.1')
  test('окно не говорит, что мода нет: называет обе версии', () => {
    expect(plan.title).toBe('Моду Veil нужна другая версия Sodium')
    expect(plan.message).toContain('Стоит 0.8.13, нужна ≥0.8.14-beta.3')
  })
  test('кнопки: страница мода или выключить того, кто просит', () => {
    expect(plan.primary).toEqual({ kind: 'find', slug: 'sodium' })
    expect(plan.off).toEqual({ kind: 'fix', step: 'disable-mod', arg: 'veil-4.6.1.jar' })
  })
  test('просит загрузчик или игра, а не другой мод: окно говорит о самом моде и выключает его', () => {
    const own = planFor({ kind: 'wrong_dep', file: 'armorhud.jar', title: 'Armor HUD', need: 'mc-armor-hud', dep: 'Armor HUD', have: '8.1.1.3', range: '<8.1.1' }, '1.21.11')
    expect(own.title).toBe('Armor HUD — не для 1.21.11')
    expect(own.message).toContain('Стоит 8.1.1.3, нужна <8.1.1')
    expect(own.off).toEqual({ kind: 'fix', step: 'disable-mod', arg: 'armorhud.jar' })
  })
  const cases: [string, string][] = [
    ['>=0.9.4 <0.10', '≥0.9.4 <0.10'],
    ['=1.2.0', '1.2.0'],
    ['>2 <=3', '>2 ≤3'],
    ['*', '*'],
  ]
  for (const [range, want] of cases) test(range, () => expect(readablePredicate(range)).toBe(want))
})

describe('windowsFor', () => {
  test('показываем не больше окон, чем потолок, остаток считаем', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...wrong, file: `m${i}.jar` }))
    const w = windowsFor(many)
    expect(w.shown).toHaveLength(MAX_PROBLEM_WINDOWS)
    expect(w.rest).toBe(7 - MAX_PROBLEM_WINDOWS)
  })
})

describe('readableRange: диапазон версий игры для человека', () => {
  const cases: [string, string][] = [
    ['[1.20,1.20.2]', '1.20–1.20.2'],
    ['[1.20.1, 1.20.2]', '1.20.1–1.20.2'],
    ['[1.20,1.20.2)', '≥1.20 <1.20.2'],
    ['[1.20,)', '≥1.20'],
    ['(,1.21]', '≤1.21'],
    ['[1.20.1]', '1.20.1'],
    ['[1.19,1.20),[1.20.1,1.21)', '≥1.19 <1.20, ≥1.20.1 <1.21'],
    ['1.20.1 || 1.20.2', '1.20.1, 1.20.2'],
    ['>=1.20 <1.21', '>=1.20 <1.21'],
    ['1.20.x', '1.20.x'],
  ]
  for (const [need, want] of cases) test(need, () => expect(readableRange(need)).toBe(want))
  test('опечатка автора [1.20,1, 1.20.2): Forge мод не загрузит — понятный текст, кнопки на месте', () => {
    const plan = planFor({ ...wrong, need: '[1.20,1, 1.20.2)' }, '1.20.1')
    expect(brokenRange('[1.20,1, 1.20.2)')).toBe(true)
    expect(plan.message).toContain('ошибка в описании версий')
    expect(plan.message).not.toContain('[1.20')
    expect(plan.off).toEqual({ kind: 'fix', step: 'disable-mod', arg: 'sodium-fabric-0.5.3.jar' })
    expect(plan.offLabel).toContain('Sodium')
  })
  test('нижняя граница выше верхней — сломан, обычные диапазоны — нет', () => {
    expect(brokenRange('[1.21,1.20]')).toBe(true)
    for (const ok of ['[1.20,1.20.2)', '[1.20,)', '(,1.21]', '[1.20.1]', '[1.19,1.20),[1.20.1,1.21)', '1.20.1 || 1.20.2', '>=1.20 <1.21']) expect(brokenRange(ok)).toBe(false)
  })
})

describe('planFor: известная пара, которая падает', () => {
  const plan = planFor({ kind: 'clash', file: 'iris.jar', title: 'Iris', need: 'sodium.jar', dep: 'Sodium', have: '1.8.14-beta.1', range: '<1.8.13' }, '1.21.1')
  test('названы оба и версия, которая подошла бы', () => {
    expect(plan.title).toBe('Iris и Sodium вместе не запускаются')
    expect(plan.message).toBe('Стоит 1.8.14-beta.1, нужна <1.8.13. Сами не подобрали.')
  })
  test('первой предлагаем выключить тот, что не той версии: Iris без Sodium не идёт', () => {
    expect([plan.primaryLabel, plan.primary]).toEqual(['Выключить Iris', { kind: 'fix', step: 'disable-mod', arg: 'iris.jar' }])
    expect([plan.offLabel, plan.off]).toEqual(['Выключить Sodium', { kind: 'fix', step: 'disable-mod', arg: 'sodium.jar' }])
  })
})
