import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CORE_CRASH_FIXES, coreCrashFixes } from './crashFixKinds'

const crashfix = readFileSync(join(import.meta.dir, '../../src-tauri/src/engine/game/crashfix.rs'), 'utf8')

test('the list matches what apply_crash_fix in the core executes', () => {
  const body = crashfix.slice(crashfix.indexOf('async fn apply_step('))
  const arms = body.slice(0, body.indexOf('Это действие лаунчер не выполняет'))
  const kinds = [...arms.matchAll(/^\s{8}"([a-z-]+)" =>/gm)].map((m) => m[1])
  expect(kinds.length, 'the arms of apply_step were not found: the pin below would check nothing').toBeGreaterThan(5)
  expect([...CORE_CRASH_FIXES].sort(), 'a kind the core does not run fails in the Milli card as "the launcher does not do this"').toEqual(['fix-plan', ...kinds].sort())
})

test('actions only the crash window performs never reach the Milli card', () => {
  const cases: Array<[kind: string, kept: boolean, why: string]> = [
    ['open-url', false, 'the window opens the link itself; the core refuses it'],
    ['repair', false, 'the general repair is runRepair, not a crash fix'],
    ['share-log', false, 'sharing the log is the window own button'],
    ['open-folder', false, 'opening the folder is the window own button'],
    ['disable-mod', true, 'the core switches the mod off'],
    ['fix-plan', true, 'the core runs the whole plan'],
  ]
  for (const [kind, kept, why] of cases) expect(coreCrashFixes([{ kind, label: kind }]).length === 1, why).toBe(kept)
})
