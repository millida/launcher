import type { ChestTier, NextSeason, Rarity, Reward } from '../../lib/rubies'
import { demoRowTotals } from './demoNewYear'

/** ТОЛЬКО DEV: январский набор 28 клеток (НОМЕРА, 26.12.2026) для показа владельцу. s — осколки, r — рубины, c — сундук, i — вещь. */
const FREE = 'iMILLIDA_PENGUIN_BEANIE:UNCOMMON,s15,cCOMMON,s15,s15,s15,cRARE,s15,cCOMMON,s20,cCOMMON,s20,s20,iNY26_SNOW_ANGEL_EMOTE:RARE,s20,cCOMMON,cRARE,s20,s20,s20,cEPIC,s25,cCOMMON,s25,cRARE,s25,cEPIC,iNY26_SNOW_TRAIL:EPIC'
const PLUS = 'r325,s100,cRARE,r325,s120,cEPIC,cRARE,r350,s150,cRARE,r375,s150,cEPIC,iMILLIDA_GLACIAL_CROWN:EPIC,r375,cRARE,cEPIC,r400,s175,cEPIC,cRARE,r425,s200,cEPIC,r425,cEPIC,cLEGEND,iMILLIDA_GLACIAL_WINGS:LEGENDARY'
const NAMES: Record<string, string> = { MILLIDA_PENGUIN_BEANIE: 'Шапка-пингвин', MILLIDA_GLACIAL_CROWN: 'Ледниковая корона', MILLIDA_GLACIAL_WINGS: 'Ледниковые крылья' }

type Cat = { id: string; name?: string; slot?: string; preview?: string | null }[]

const cell = (code: string, cat: Cat): Reward[] =>
  code.split('+').map((x): Reward => {
    const v = x.slice(1)
    if (x[0] === 's') return { kind: 'SHARDS', amount: Number(v) }
    if (x[0] === 'r') return { kind: 'RUBIES', amount: Number(v) }
    if (x[0] === 'c') return { kind: 'CHEST', tier: v as ChestTier }
    const [id, rarity] = v.split(':') as [string, Rarity]
    const own = cat.find((c) => c.id === id || c.id.startsWith(id + '~'))
    return { kind: 'ITEM', rarity, item: { code: id, name: own?.name ?? NAMES[id] ?? id, rarity, slot: own?.slot, preview: own?.preview ?? null } }
  })

export const januaryCells = (cat: Cat = []): { free: Reward[]; plus: Reward[] }[] => {
  const plus = PLUS.split(',')
  return FREE.split(',').map((f, i) => ({ free: cell(f, cat), plus: cell(plus[i]!, cat) }))
}

export function januaryNext(cat: Cat = []): NextSeason {
  const track = januaryCells(cat)
  const start = Date.parse('2026-12-31T21:00:00.000Z')
  return {
    startsAt: new Date(Math.max(start, Date.now() + 3_600_000)).toISOString(),
    cells: track.length,
    free: demoRowTotals(track.flatMap((c) => c.free)),
    plus: demoRowTotals(track.flatMap((c) => c.plus)),
    track,
  }
}
