import { describe, expect, mock, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'

const toggled: Array<[string, string, boolean]> = []
let failOn: string | null = null

const commands = await import('../ipc/commands')
mock.module('../ipc/commands', () => ({
  ...commands,
  listContent: async () => [],
  toggleContent: async (_profile: string, _kind: string, file: string, on: boolean) => {
    if (file === failOn) throw new Error('Файл занят другой программой — закрой игру и повтори: ' + file)
    toggled.push([_profile, file, on])
  },
}))

const { VoiceChatSwitch, isSwitchKey, switchVoiceChat } = await import('./VoiceChatRow')

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('voice chat switch while the game runs', () => {
  const cases: Array<[string, { busy: boolean; running: boolean }, { disabled: boolean; reason: boolean }]> = [
    ['the game is closed: an ordinary switch', { busy: false, running: false }, { disabled: false, reason: false }],
    ['the game runs: the switch looks off-limits and says why', { busy: false, running: true }, { disabled: true, reason: true }],
    ['mods are being switched: dimmed without a reason, it is only a moment', { busy: true, running: false }, { disabled: true, reason: false }],
  ]
  for (const [why, props, want] of cases) {
    test(why, () => {
      const html = renderToStaticMarkup(<VoiceChatSwitch on={true} {...props} onToggle={() => {}} />)
      expect(html.includes('class="tgl on busy"'), 'a switch that ignores clicks must look disabled, like VulkanMod next to it').toBe(want.disabled)
      expect(html.includes('aria-disabled="true"'), 'a screen reader must hear that the switch is unavailable during the game').toBe(props.running)
      expect(html.includes('Закрой игру, чтобы переключить'), 'the player must see why the switch does not react').toBe(want.reason)
      expect(html, 'a switch without a tab stop cannot be reached from the keyboard').toContain('tabindex="0"')
    })
  }
})

describe('keys that flip the switch', () => {
  const keys: Array<[string, boolean, string]> = [
    [' ', true, 'Space flips a switch, as for a native checkbox'],
    ['Enter', true, 'Enter flips it too, as on the other launcher switches'],
    ['Tab', false, 'Tab moves focus on and must not flip it'],
    ['a', false, 'typing a letter changes nothing'],
  ]
  for (const [key, flips, why] of keys) {
    test(JSON.stringify(key), () => {
      expect(isSwitchKey(key), why).toBe(flips)
    })
  }
})

describe('the mods list hears about the switch', () => {
  const flips: Array<[string, string | null, boolean]> = [
    ['every voice mod switched: the build page reloads its mods list', null, true],
    ['a mod file is locked: nothing reloads and the error goes to the player', 'voice-b.jar', false],
  ]
  for (const [why, locked, reloads] of flips) {
    test(why, async () => {
      toggled.length = 0
      failOn = locked
      let reloaded = 0
      const run = switchVoiceChat('Pack', ['voice-a.jar', 'voice-b.jar'], false, () => reloaded++)
      if (locked) await expect(run).rejects.toThrow(locked)
      else await run
      expect(reloaded, 'the list of mods kept showing the old state after the switch').toBe(reloads ? 1 : 0)
    })
  }

  test('the build page passes its mods reload to the switch', () => {
    expect(source('../modals/InstancePage.tsx')).toContain('<VoiceChatRow profile={profile} revision={contentRev} running={thisRunning} onUpdated={() => loadMods()} />')
  })
})
