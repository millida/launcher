import { describe, expect, test } from 'bun:test'
import type { ModFile } from '../ipc/commands'
import { isVoiceMod, voiceState } from './voiceMods'

const mod = (name: string, enabled = true, title?: string) => ({ name, enabled, title, size: 1, scanned: true }) as ModFile

describe('isVoiceMod', () => {
  const cases: [string, string | undefined, boolean][] = [
    ['voicechat-fabric-1.20.1-2.5.26.jar', undefined, true],
    ['PlasmoVoice-fabric-2.0.8.jar', undefined, true],
    ['plasmovoice-forge-1.20.1.jar', undefined, true],
    ['abc.jar', 'Simple Voice Chat', true],
    ['sodium-fabric-0.5.3.jar', 'Sodium', false],
    ['voicemail-1.0.jar', undefined, false],
  ]
  for (const [name, title, want] of cases) test(name, () => expect(isVoiceMod({ name, title })).toBe(want))
})

describe('voiceState', () => {
  test('нет модов голоса — нет переключателя', () => expect(voiceState([mod('sodium.jar')])).toBeNull())
  test('включён, пока включён хоть один файл', () => {
    const s = voiceState([mod('voicechat-1.jar', false), mod('plasmovoice-2.jar', true), mod('sodium.jar')])
    expect(s).toEqual({ files: ['voicechat-1.jar', 'plasmovoice-2.jar'], on: true })
  })
  test('все выключены — выключен', () => expect(voiceState([mod('voicechat-1.jar', false)])?.on).toBe(false))
})
