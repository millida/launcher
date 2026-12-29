import { expect, test } from 'bun:test'
import { pickJob, shotQueue, wantShot } from './shotQueue'

test('every first frame goes before any loop, then the most visible, then the first asked', () => {
  const cases: [{ at: number; rank: number; tier?: number }[], number, string][] = [
    [[{ at: 0, rank: 2 }, { at: 1, rank: 0 }], 1, 'the visible tile goes first'],
    [[{ at: 0, rank: 0 }, { at: 1, rank: 0 }], 0, 'equally visible: the one that asked first'],
    [[{ at: 0, rank: 0, tier: 1 }, { at: 1, rank: 2, tier: 0 }], 1, 'a far first frame beats a visible loop'],
    [[{ at: 0, rank: 1, tier: 1 }, { at: 1, rank: 0, tier: 1 }], 1, 'among loops the visible one goes first'],
    [[{ at: 3, rank: 0 }, { at: 1, rank: 0, tier: 0 }], 1, 'no tier counts as a first frame'],
  ]
  for (const [list, want, why] of cases) expect(pickJob(list), why).toBe(want)
})

const tile = (isConnected = true) => ({ isConnected, getBoundingClientRect: () => ({ width: 1, height: 1, top: 0, bottom: 1, left: 0, right: 1 }) }) as unknown as Element
const settled = () => new Promise<void>((ok) => setTimeout(ok, 1))

test('карточка ушла со страницы — её снимка нет, и ничего её не держит', async () => {
  const enqueue = shotQueue(settled)
  const made: string[] = []
  const shoot = (name: string) => async () => (made.push(name), name)
  const here = tile(), gone = tile() as unknown as { isConnected: boolean }
  wantShot('a', here)
  wantShot('b', gone as unknown as Element)
  wantShot('c', here)
  const all = [enqueue('a', shoot('a')), enqueue('b', shoot('b')), enqueue('c', shoot('c')), enqueue('без карточки', shoot('d'))]
  gone.isConnected = false
  expect(await Promise.all(all)).toEqual(['a', null, 'c', 'd'])
  expect(made).toEqual(['a', 'c', 'd'])
})

test('снимок ждут двое: уход первой карточки его не отменяет', async () => {
  const enqueue = shotQueue(settled)
  const first = tile() as unknown as { isConnected: boolean }
  wantShot('two', first as unknown as Element)
  const shot = enqueue('two', async () => 'готов')
  wantShot('two', tile())
  first.isConnected = false
  expect(await shot).toBe('готов')
})

test('просили не для карточки — делается в любом случае', async () => {
  const enqueue = shotQueue(settled)
  wantShot('pack', null)
  wantShot('pack', tile(false))
  expect(await enqueue('pack', async () => 1)).toBe(1)
})
