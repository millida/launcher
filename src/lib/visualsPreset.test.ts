import { beforeEach, describe, expect, mock, test } from 'bun:test'
import type { VisualsPreset } from './visualsPreset'

const written: Array<[string, string]> = []
let failWrite = false
mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({
  writeVisualsPreset: async (profile: string, preset: string) => {
    if (failWrite) throw new Error('disk')
    written.push([profile, preset])
  },
}))
const picked: unknown[] = []
mock.module('../state/lobbyMode', () => ({ useLobby: { getState: () => ({ pick: (m: unknown) => picked.push(m) }) } }))

const v = await import('./visualsPreset')

beforeEach(() => {
  written.length = 0
  picked.length = 0
  failWrite = false
  v.useVisuals.setState({ choices: {}, picker: null, target: null })
})

describe('which set fits which game version', () => {
  const cases: Array<[VisualsPreset, string | null, boolean, string]> = [
    ['pvp189', '1.8.9', true, 'the 1.8.9 set is made for 1.8.9'],
    ['pvp189', '1.21.11', false, 'old combat visuals do not fit the new combat'],
    ['pvp189', '1.8', false, 'only 1.8.9 itself, as agreed with the mod team'],
    ['crystals', '1.19', true, 'crystal PvP starts at 1.19'],
    ['crystals', '1.21.11', true, 'a later 1.x fits'],
    ['crystals', '26.2', true, 'the yearly numbers are newer than every 1.x'],
    ['crystals', 'latest', true, 'the latest version is newer than 1.19'],
    ['crystals', '1.18.2', false, 'below 1.19 the totem and crystal visuals do not fit'],
    ['crystals', '1.8.9', false, 'a 1.8.9 build is offered 1.21.11 instead'],
    ['anarchy', '1.8.9', true, 'anarchy visuals fit any version'],
    ['anarchy', '26.3', true, 'anarchy visuals fit any version'],
    ['pvp189', null, true, 'an unknown version is not argued with'],
    ['crystals', 'snapshot-x', true, 'a version we cannot read is not argued with'],
  ]
  for (const [p, mc, want, why] of cases)
    test(p + ' on ' + mc, () => {
      expect(v.presetFits(p, mc), why).toBe(want)
    })

  test('the switch offer names the launcher version entry', () => {
    expect(v.switchVersionFor('pvp189', '1.21.11')).toBe('1.8.9')
    expect(v.switchVersionFor('crystals', '1.16.5')).toBe('1.21.11')
    expect(v.switchVersionFor('crystals', '1.21.11'), 'a set that fits offers nothing').toBeNull()
    expect(v.switchVersionFor('anarchy', '1.8.9')).toBeNull()
  })
})

describe('the lobby card knows the build the choice belongs to', () => {
  const profiles = [{ name: 'Моя сборка', version: '1.20.1' }]
  test('own build: its name and version', () => {
    expect(v.visualsTarget({ kind: 'build', name: 'Моя сборка' }, profiles)).toEqual({ profile: 'Моя сборка', mc: '1.20.1' })
  })
  test('a version entry: the build the lobby creates for it', () => {
    expect(v.visualsTarget({ kind: 'version', version: '1.21.11' }, profiles)).toEqual({ profile: 'Minecraft 1.21.11', mc: '1.21.11' })
  })
  test('a server or a premium pack picks its build at launch, so there is no target', () => {
    expect(v.visualsTarget({ kind: 'server', slug: 's', name: 's', ip: 'a', logo: null, banner: null, versions: [], licensed: false }, profiles)).toBeNull()
    expect(v.visualsTarget({ kind: 'premium', id: 'a', slug: 'a', title: 'A', cover: null, meta: '' }, profiles)).toBeNull()
    expect(v.visualsTarget(null, profiles)).toBeNull()
  })
})

describe('stored choices', () => {
  test('only known sets survive a stored table', () => {
    const raw = JSON.stringify({ a: { preset: 'pvp189', pending: true }, b: { preset: 'nope' }, c: 'x', d: { preset: 'anarchy' } })
    expect(v.readChoices(raw)).toEqual({ a: { preset: 'pvp189', pending: true }, d: { preset: 'anarchy', pending: false } })
    expect(v.readChoices('{broken')).toEqual({})
    expect(v.readChoices(null)).toEqual({})
  })
})

describe('the mod gets one file per choice', () => {
  const target = { profile: 'Minecraft 1.21.11', mc: '1.21.11' }

  test('a choice is written on the next launch and not again after the mod removed the file', async () => {
    v.pickVisuals(target, 'crystals')
    expect(v.useVisuals.getState().picker, 'a fitting set closes the window').toBeNull()
    await v.handVisualsPreset(target.profile)
    await v.handVisualsPreset(target.profile)
    expect(written).toEqual([['Minecraft 1.21.11', 'crystals']])
    expect(v.chosenPreset(v.useVisuals.getState(), target.profile), 'the card keeps showing the set').toBe('crystals')
  })

  test('choosing again writes again', async () => {
    v.pickVisuals(target, 'crystals')
    await v.handVisualsPreset(target.profile)
    v.pickVisuals(target, 'anarchy')
    await v.handVisualsPreset(target.profile)
    expect(written).toEqual([
      ['Minecraft 1.21.11', 'crystals'],
      ['Minecraft 1.21.11', 'anarchy'],
    ])
  })

  test('another build launching does not take the choice', async () => {
    v.pickVisuals(target, 'anarchy')
    await v.handVisualsPreset('Другая сборка')
    expect(written).toEqual([])
  })

  test('a server join that ends in the server own build still delivers the choice once', async () => {
    v.pickVisuals(target, 'anarchy')
    v.carryVisualsFrom(target.profile)
    await v.handVisualsPreset('MCRU с модами сервера')
    v.carryVisualsFrom(null)
    await v.handVisualsPreset('MCRU с модами сервера')
    await v.handVisualsPreset(target.profile)
    expect(written).toEqual([['MCRU с модами сервера', 'anarchy']])
  })

  test('a failed write keeps the choice for the next launch', async () => {
    v.pickVisuals(target, 'anarchy')
    failWrite = true
    await v.handVisualsPreset(target.profile)
    failWrite = false
    await v.handVisualsPreset(target.profile)
    expect(written).toEqual([['Minecraft 1.21.11', 'anarchy']])
  })

  test('reset forgets the choice and writes nothing', async () => {
    v.pickVisuals(target, 'anarchy')
    v.resetVisualsPreset(target.profile)
    await v.handVisualsPreset(target.profile)
    expect(written).toEqual([])
    expect(v.chosenPreset(v.useVisuals.getState(), target.profile)).toBeNull()
  })
})

describe('a set that does not fit the version is offered, never forced', () => {
  const target = { profile: 'Minecraft 1.21.11', mc: '1.21.11' }

  test('picking it opens the offer and changes nothing yet', () => {
    v.pickVisuals(target, 'pvp189')
    expect(v.useVisuals.getState().picker).toEqual({ target, offer: 'pvp189' })
    expect(v.useVisuals.getState().choices).toEqual({})
    expect(picked).toEqual([])
  })

  test('«Switch to 1.8.9» moves the lobby to 1.8.9 and keeps the set there', () => {
    v.switchForVisuals(target, 'pvp189')
    expect(picked).toEqual([{ kind: 'version', version: '1.8.9' }])
    expect(v.chosenPreset(v.useVisuals.getState(), 'Minecraft 1.8.9')).toBe('pvp189')
    expect(v.chosenPreset(v.useVisuals.getState(), target.profile), 'the old build is left as it was').toBeNull()
    expect(v.useVisuals.getState().picker).toBeNull()
  })

  test('«Keep» leaves the version and still keeps the set', () => {
    v.keepVisuals(target, 'pvp189')
    expect(picked).toEqual([])
    expect(v.chosenPreset(v.useVisuals.getState(), target.profile)).toBe('pvp189')
  })
})
