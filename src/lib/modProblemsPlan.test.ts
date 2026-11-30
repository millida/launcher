import { describe, expect, test } from 'bun:test'
import type { ModProblem } from '../ipc/events'
import { MAX_PROBLEM_WINDOWS, planFor, windowsFor } from './modProblemsPlan'

const wrong: ModProblem = { kind: 'wrong_game', file: 'sodium-fabric-0.5.3.jar', title: 'Sodium', need: '1.20.1 || 1.20.2' }
const missing: ModProblem = { kind: 'missing_dep', file: 'lithium-0.12.jar', title: '', need: 'cloth-config' }

describe('planFor: мод под другую версию игры', () => {
  const plan = planFor(wrong, '1.21.1')
  test('главная кнопка — заменить мод версией под игру сборки', () => {
    expect(plan.primary).toEqual({ kind: 'fix', step: 'set-mod-version', arg: 'sodium-fabric-0.5.3.jar|*' })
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

describe('windowsFor', () => {
  test('показываем не больше окон, чем потолок, остаток считаем', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...wrong, file: `m${i}.jar` }))
    const w = windowsFor(many)
    expect(w.shown).toHaveLength(MAX_PROBLEM_WINDOWS)
    expect(w.rest).toBe(7 - MAX_PROBLEM_WINDOWS)
  })
})
