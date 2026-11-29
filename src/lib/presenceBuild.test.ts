import { describe, expect, test } from 'bun:test'
import { presenceBuildLabel } from './presenceBuild'
import type { ProfileSettings } from '../ipc/commands'

const cases: { why: string; build: string; settings: ProfileSettings | null; title: string | null; want: string }[] = [
  {
    why: 'a twin build keeps its install-time version in the name; Discord must show the installed one',
    build: 'Arcania 2.0 2.3.2',
    settings: { catalogPackSlug: 'arcania-2', catalogPackVersion: '2.3.15' } as ProfileSettings,
    title: 'Arcania 2.0',
    want: 'Arcania 2.0 2.3.15',
  },
  {
    why: 'a player build has no catalogue identity, so its own name stays',
    build: 'My Fabric',
    settings: {} as ProfileSettings,
    title: null,
    want: 'My Fabric',
  },
  {
    why: 'catalogue unreachable: falling back to the build name beats showing nothing',
    build: 'Arcania 2.0',
    settings: { catalogPackSlug: 'arcania-2', catalogPackVersion: '2.3.15' } as ProfileSettings,
    title: null,
    want: 'Arcania 2.0',
  },
  {
    why: 'settings could not be read: the name is all there is',
    build: 'Arcania 2.0',
    settings: null,
    title: 'Arcania 2.0',
    want: 'Arcania 2.0',
  },
]

describe('presenceBuildLabel', () => {
  for (const c of cases)
    test(c.why, () => {
      expect(presenceBuildLabel(c.build, c.settings, c.title)).toBe(c.want)
    })
})
