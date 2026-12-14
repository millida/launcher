import { describe, expect, it } from 'bun:test'
import { hasLegacySpawnProperties } from './hostingSpawnProps'

describe('spawn-animals and spawn-npcs exist only before Java 1.21.2', () => {
  const cases: Array<{ version: string | null; core: string | null; want: boolean; why: string }> = [
    { version: '26.3', core: 'paper', want: false, why: 'Paper 26.3: animals kept spawning with the toggle off' },
    { version: '26.1.2', core: 'vanilla', want: false, why: 'calendar versions are newer than 1.21.2' },
    { version: 'latest', core: 'paper', want: false, why: 'latest resolves to a 26.x build' },
    { version: '1.21.2', core: 'paper', want: false, why: '24w33a removed both properties, released in 1.21.2' },
    { version: '1.21.11', core: 'fabric', want: false, why: 'newer patch of 1.21' },
    { version: '1.21.1', core: 'fabric', want: true, why: 'last release that reads the properties' },
    { version: '1.20.1', core: 'forge', want: true, why: 'old versions keep the properties' },
    { version: '1.12.2', core: 'forge', want: true, why: 'old versions keep the properties' },
    { version: '24w33a', core: 'vanilla', want: false, why: 'the snapshot that removed them' },
    { version: '24w21a', core: 'vanilla', want: true, why: 'earlier snapshot still has them' },
    { version: '1.21.4-R0.1-SNAPSHOT', core: 'paper', want: false, why: 'build suffix does not hide the version' },
    { version: null, core: 'paper', want: true, why: 'unknown version is treated as old, like trade-api does' },
    { version: '1.26.60', core: 'bedrock', want: true, why: 'Bedrock 1.26 is not Java 26' },
  ]
  it.each(cases)('$core $version', ({ version, core, want, why }) => {
    expect(hasLegacySpawnProperties(version, core), why).toBe(want)
  })
})
