import { expect, mock, test } from 'bun:test'

mock.module('../../lib/gpuLite', () => ({ gpuLite: () => false }))
;(globalThis as { window?: unknown }).window ??= globalThis
const { filmOf } = await import('./filmGate')

test('an empty name plays no film: the service turned films off, and an unknown chest would get the entry one', () => {
  expect(filmOf('newyear')?.id).toContain('newyear')
  expect(filmOf('no-such-chest')).not.toBeNull()
  expect(filmOf('')).toBeNull()
})
