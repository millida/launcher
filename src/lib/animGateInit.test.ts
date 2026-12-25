import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SWITCH, offIn } from './animGateInit'

const cases: [string, unknown, boolean | null][] = [
  ['nothing is listed', { version: 1, servers: [] }, false],
  ['another fix is off', { servers: [], launcherOff: ['own-mod-return'] }, false],
  ['this one is off', { servers: [], launcherOff: ['own-mod-return', SWITCH] }, true],
  ['the list is broken', { servers: [], launcherOff: SWITCH }, false],
  ['an error page is not an answer', { message: 'Too many requests' }, null],
  ['no answer', null, null],
]
for (const [why, doc, want] of cases) test(why, () => expect(offIn(doc)).toBe(want))

test('the core reads the same list', () => {
  const core = readFileSync(join(import.meta.dir, '..', '..', 'src-tauri', 'src', 'engine', 'game', 'switches.rs'), 'utf8')
  expect(core).toContain('"/mod/server-events"')
  expect(core).toContain('"launcherOff"')
})
