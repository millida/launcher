import { describe, expect, it } from 'bun:test'
import { answerOr, lookAfterFailedRead, lookAfterRead, lookStages, type ReadLook, type Wait } from './lobbyLook'

function clock() {
  const timers: { ms: number; fire: () => void }[] = []
  const wait: Wait = (ms) => new Promise((ok) => timers.push({ ms, fire: ok }))
  const pass = async (ms: number) => {
    for (const t of timers.filter((x) => x.ms <= ms)) t.fire()
    await new Promise((ok) => setTimeout(ok, 0))
  }
  return { wait, pass }
}

function later<T>() {
  let give!: (v: T) => void
  const promise = new Promise<T>((ok) => (give = ok))
  return { promise, give }
}

const settledValue = async <T>(p: Promise<T>) => {
  let out: { v: T } | null = null
  void p.then((v) => (out = { v }))
  await new Promise((ok) => setTimeout(ok, 0))
  return out as { v: T } | null
}

/**
 * How long the home figure waits for the wardrobe.
 *
 * case                                  verdict                                  pinned by
 * wardrobe answers in time              the wardrobe skin, no stand-in asked     a fast answer must not flash the nick skin
 * wardrobe hangs past the limit         the nick skin at the limit               a stalled answer left the scene empty
 * wardrobe hangs, then answers          `full` brings the wardrobe skin          the stand-in must be replaced
 * nothing before the limit              no look yet                              the stand-in waits its turn
 * outfit in time, wardrobe hangs        nick skin wearing the outfit             the worn items must not wait on the skin
 */
describe('the home figure does not wait on a hung wardrobe', () => {
  it('a wardrobe answer in time wins and the stand-in is never asked', async () => {
    const c = clock()
    let asked = 0
    const got = answerOr(Promise.resolve('wardrobe'), 3500, () => (asked++, 'nick'), c.wait)
    await c.pass(3500)
    expect(await got, 'a wardrobe that answered in time must be worn').toBe('wardrobe')
    expect(asked, 'the nick skin must not be fetched once the wardrobe answered').toBe(0)
  })

  it('a hung wardrobe gives way to the nick skin at the limit, not before', async () => {
    const c = clock()
    const skin = later<{ skin: string }>()
    const outfit = later<{ items: string[] }>()
    const stages = lookStages(
      { skin: skin.promise, nickSkin: async () => ({ skin: 'nick' }), outfit: outfit.promise, noOutfit: { items: [] } },
      { skinMs: 3500, outfitMs: 2500 },
      c.wait,
    )
    await c.pass(2500)
    expect(await settledValue(stages.first), 'before the wardrobe limit the figure still waits for the real skin').toBeNull()
    await c.pass(3500)
    expect(await settledValue(stages.first), 'past the limit a hung wardrobe must not keep the scene empty').toEqual({
      v: { skin: 'nick', items: [] },
    })
    skin.give({ skin: 'wardrobe' })
    outfit.give({ items: ['hat'] })
    expect(await stages.full, 'the wardrobe skin must replace the stand-in when it arrives').toEqual({ skin: 'wardrobe', items: ['hat'] })
  })

  it('an outfit that came in time is worn over the stand-in skin', async () => {
    const c = clock()
    const skin = later<{ skin: string }>()
    const stages = lookStages(
      { skin: skin.promise, nickSkin: async () => ({ skin: 'nick' }), outfit: Promise.resolve({ items: ['hat'] }), noOutfit: { items: [] } },
      { skinMs: 3500, outfitMs: 2500 },
      c.wait,
    )
    await c.pass(3500)
    expect(await stages.first, 'the worn items must not wait on a hung wardrobe').toEqual({ skin: 'nick', items: ['hat'] })
  })

  it('a quick wardrobe and outfit go straight to the full look', async () => {
    const c = clock()
    const stages = lookStages(
      { skin: Promise.resolve({ skin: 'wardrobe' }), nickSkin: async () => ({ skin: 'nick' }), outfit: Promise.resolve({ items: ['hat'] }), noOutfit: { items: [] } },
      { skinMs: 3500, outfitMs: 2500 },
      c.wait,
    )
    expect(await stages.first, 'a fast answer must not flash the nick skin').toEqual({ skin: 'wardrobe', items: ['hat'] })
  })
})

type Shown = ReadLook & { items: string[] }

const KEPT: Shown = { skin: 'data:image/png;base64,kept', slim: true, cape: 'data:image/png;base64,cape', items: ['HAT'], provisional: true }
const REAL: Shown = { skin: 'https://skins.test/own.png', slim: false, cape: null, items: ['WINGS'] }
const OFFLINE: Shown = { skin: 'https://skins.test/Player', slim: false, cape: null, items: [], skinFailed: true }
const SKIN_ONLY: Shown = { skin: 'https://skins.test/new.png', slim: false, cape: null, items: [] }

const FAILED_READS: { why: string; cur: Shown | null; read: Shown; last: Shown | null; look: Shown; same: boolean }[] = [
  {
    why: 'offline start: the kept picture stays on the figure, the unreachable nick stand-in left the lobby without a model',
    cur: KEPT,
    read: OFFLINE,
    last: null,
    look: KEPT,
    same: true,
  },
  {
    why: 'the wardrobe answered and the outfit did not: the fresh skin goes on, the kept outfit stays',
    cur: KEPT,
    read: SKIN_ONLY,
    last: null,
    look: { ...KEPT, skin: SKIN_ONLY.skin, slim: false, cape: null },
    same: false,
  },
  {
    why: 'a look read this session is never replaced by a failed read',
    cur: REAL,
    read: OFFLINE,
    last: null,
    look: REAL,
    same: true,
  },
  {
    why: 'nothing shown yet: the last look of this session',
    cur: null,
    read: OFFLINE,
    last: REAL,
    look: REAL,
    same: false,
  },
  {
    why: 'nothing known at all: the read itself, provisional so it is read again',
    cur: null,
    read: OFFLINE,
    last: null,
    look: { ...OFFLINE, provisional: true },
    same: false,
  },
]

describe('a failed read never takes away the figure the lobby can show', () => {
  for (const row of FAILED_READS) {
    it(row.why, () => {
      const look = lookAfterFailedRead(row.cur, row.read, row.last)
      expect(look, row.why).toEqual(row.look)
      if (row.same) expect(look, row.why + ' (the same object, so the scene is not redressed)').toBe(row.cur!)
    })
  }
})

describe('the look after a successful read', () => {
  type Dressed = ReadLook & { items: string }
  const key = (l: Dressed) => [l.skin, l.slim, l.cape, l.items].join('|')
  const bare: Dressed = { skin: 's', slim: false, cape: null, items: '' }
  const halo: Dressed = { ...bare, items: 'ANGEL_HALO' }
  it('a new item reaches the lobby even when the shop figure has already read it', () => {
    expect(lookAfterRead(bare, halo, key), 'the lobby stood without the item until a restart').toBe(halo)
  })
  it('the same look keeps the object, so the scene is not redressed', () => {
    const cur = { ...halo }
    expect(lookAfterRead(cur, halo, key)).toBe(cur)
  })
  it('a kept first frame gives way to the real look', () => {
    expect(lookAfterRead({ ...halo, provisional: true }, halo, key)).toBe(halo)
    expect(lookAfterRead(null, halo, key)).toBe(halo)
  })
})
