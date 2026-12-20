import { expect, test } from 'bun:test'
import type { ModDependents } from '../ipc/commands'
import { crashTones, culpritCode, culpritMove, isUnknownKind, libraryText, repeatedCulprit, suspectsOf, verdictText, type CulpritFacts } from './crashCulprit'
import { REPEAT_MS } from './crashGuardPlan'

const NOW = 10_000_000
const mod = (name: string, title = '', scanned = true) => ({ name, enabled: true, title, scanned })
const dep = (name: string, by: string[]): ModDependents => ({ name, title: name, by: by.map((n) => ({ name: n, title: n })) })

function facts(over: Partial<CulpritFacts> & { culprits?: string[] } = {}): CulpritFacts {
  const { culprits, ...rest } = over
  return {
    info: { kind: 'unknown', culprits: culprits ?? ['iris-1.7.jar'], actions: [] },
    mods: [mod('iris-1.7.jar', 'Iris Shaders'), mod('fabric-api-0.9.jar', 'Fabric API')],
    dependents: [],
    history: [],
    kept: [],
    now: NOW,
    ...rest,
  }
}

test('unknown kind is the empty one too', () => {
  expect(isUnknownKind('unknown')).toBe(true)
  expect(isUnknownKind('')).toBe(true)
  expect(isUnknownKind(undefined)).toBe(true)
  expect(isUnknownKind('mixin')).toBe(false)
})

test('a leaf mod is switched off by its metadata name', () => {
  const m = culpritMove(facts())
  expect(m).toEqual({ do: 'disable', role: 'leaf', file: 'iris-1.7.jar', title: 'Iris Shaders' })
})

test('the title falls back to the file name without version', () => {
  const m = culpritMove(facts({ mods: [mod('iris-1.7.jar', '')] }))
  expect(m).toMatchObject({ do: 'disable', title: 'iris' })
})

test('a library others depend on is not switched off: window with the count', () => {
  const m = culpritMove(facts({ culprits: ['fabric-api-0.9.jar'], dependents: [dep('fabric-api-0.9.jar', ['a.jar', 'b.jar', 'c.jar'])] }))
  expect(m).toEqual({ do: 'window', role: 'library', verdict: { role: 'library', title: 'Fabric API', dependents: 3 } })
})

test('a library with a safe update gets the update', () => {
  const actions = [{ kind: 'set-mod-version', label: '', arg: 'fabric-api-0.9.jar|*' }]
  const m = culpritMove(facts({ culprits: ['fabric-api-0.9.jar'], dependents: [dep('fabric-api-0.9.jar', ['a.jar'])], info: { kind: 'unknown', culprits: ['fabric-api-0.9.jar'], actions } }))
  expect(m).toEqual({ do: 'update', role: 'library', file: 'fabric-api-0.9.jar', title: 'Fabric API', arg: 'fabric-api-0.9.jar|*', dependents: 1 })
})

test('an update step for another file is not ours', () => {
  const actions = [{ kind: 'set-mod-version', label: '', arg: 'other.jar|*' }]
  const m = culpritMove(facts({ culprits: ['fabric-api-0.9.jar'], dependents: [dep('fabric-api-0.9.jar', ['a.jar'])], info: { kind: 'unknown', culprits: ['fabric-api-0.9.jar'], actions } }))
  expect(m.do).toBe('window')
})

test('when dependents cannot be learned the mod counts as a library', () => {
  expect(culpritMove(facts({ dependents: null }))).toEqual({ do: 'window', role: 'library', verdict: { role: 'library', title: 'Iris Shaders', dependents: null } })
})

test('a mod whose manifest was never read counts as a library', () => {
  const m = culpritMove(facts({ mods: [mod('iris-1.7.jar', 'Iris', false)] }))
  expect(m).toMatchObject({ do: 'window', role: 'library' })
})

test('no suspects or several suspects: the honest window', () => {
  expect(culpritMove(facts({ culprits: [] }))).toEqual({ do: 'window', role: 'none', verdict: { role: 'none' } })
  expect(culpritMove(facts({ culprits: ['a.jar', 'b.jar'] }))).toEqual({ do: 'window', role: 'many', verdict: { role: 'many' } })
  expect(suspectsOf({ culprits: ['a.jar', 'a.jar'] })).toEqual(['a.jar'])
  expect(culpritMove(facts({ culprits: ['a.jar', 'a.jar'], mods: [mod('a.jar', 'A')] }))).toMatchObject({ do: 'disable' })
})

test('our own mod and a mod that is not in the build are never switched off', () => {
  expect(culpritMove(facts({ culprits: ['millida-mod-fabric-1.20.1-0.2.18.jar'], mods: [mod('millida-mod-fabric-1.20.1-0.2.18.jar')] })).role).toBe('none')
  expect(culpritMove(facts({ culprits: ['gone.jar'] })).role).toBe('none')
  expect(culpritMove(facts({ mods: [{ ...mod('iris-1.7.jar', 'Iris'), enabled: false }] })).role).toBe('none')
})

test('a crash after our own switch-off goes to the window, not round again', () => {
  const history = [{ at: NOW - 60_000, action: 'auto_after_crash' as const, kind: 'unknown', steps: culpritCode('disable', 'x.jar') }]
  expect(culpritMove(facts({ history }))).toEqual({ do: 'window', role: 'leaf', verdict: null })
  const upd = [{ kind: 'set-mod-version', label: '', arg: 'fabric-api-0.9.jar|*' }]
  const lib = facts({ culprits: ['fabric-api-0.9.jar'], dependents: [dep('fabric-api-0.9.jar', ['a.jar'])], info: { kind: 'unknown', culprits: ['fabric-api-0.9.jar'], actions: upd }, history })
  expect(culpritMove(lib)).toMatchObject({ do: 'window', role: 'library' })
})

test('an old attempt or an attempt of another kind does not block', () => {
  const old = [{ at: NOW - REPEAT_MS - 1, action: 'auto_after_crash' as const, kind: 'unknown', steps: culpritCode('disable', 'x.jar') }]
  expect(repeatedCulprit(old, NOW)).toBe(false)
  const other = [{ at: NOW - 1000, action: 'auto_after_crash' as const, kind: 'missing_deps', steps: 'install-dep:sodium' }]
  expect(repeatedCulprit(other, NOW)).toBe(false)
})

test('a mod the player brought back is not switched off again', () => {
  expect(culpritMove(facts({ kept: ['iris-1.7.jar'] }))).toEqual({ do: 'window', role: 'leaf', verdict: null })
})

test('telemetry steps name the jar', () => {
  expect(culpritCode('disable', 'iris-1.7.jar')).toBe('disable-suspect:iris-1.7.jar')
  expect(culpritCode('update', 'iris-1.7.jar')).toBe('update-suspect:iris-1.7.jar')
})

test('texts: the library names the mod and the count, none says plainly', () => {
  expect(libraryText('Fabric API', 3)).toContain('Fabric API')
  expect(libraryText('Fabric API', 3)).toContain('3')
  expect(libraryText('Fabric API', null)).toContain('Fabric API')
  expect(verdictText({ role: 'none' })).toBe('Причину не нашли')
  expect(verdictText({ role: 'many' })).toBe('Причину не нашли')
})

test('a leaf the launcher failed to switch off is still named in the window', () => {
  const text = verdictText({ role: 'leaf', title: 'Iris', dependents: 0 })
  expect(text, 'the suspect is known, so "no cause found" would hide it from the player').toContain('Iris')
  expect(text).not.toBe('Причину не нашли')
  expect(crashTones({ role: 'leaf' }, false).bisect, 'a named suspect leads to the culprit search, not to support').toBe('primary')
})

test('the window has one main button: the culprit search, the report, or the repair as before', () => {
  expect(crashTones({ role: 'library' }, false)).toEqual({ repair: 'ghost', milli: 'ghost', bisect: 'primary', support: 'ghost' })
  expect(crashTones({ role: 'none' }, false)).toEqual({ repair: 'ghost', milli: 'ghost', bisect: 'ghost', support: 'primary' })
  expect(crashTones({ role: 'many' }, false).support).toBe('primary')
  expect(crashTones(null, false)).toEqual({ repair: 'primary', milli: 'primary', bisect: 'secondary', support: 'secondary' })
  expect(crashTones(null, true).repair).toBe('secondary')
})
