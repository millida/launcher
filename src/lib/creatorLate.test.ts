import { beforeEach, expect, test } from 'bun:test'

const store = new Map<string, string>()
;(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const { lateBonus } = await import('./creator')

let sent: string[] = []
const chest = { chestId: 'c1', tier: 'RARE' as const }
const service = (bonus: typeof chest | null) => (async (code: string) => (sent.push(code), { code, name: 'Автор', since: '', bonus })) as never

beforeEach(() => {
  store.clear()
  sent = []
})

test('сундук пришёл — второй раз код не уходит никогда', async () => {
  expect(await lateBonus('KOD', 'a', '2026-12-26', service(chest))).toEqual(chest)
  expect(await lateBonus('KOD', 'a', '2026-12-26', service(chest))).toBeNull()
  expect(await lateBonus('KOD', 'a', '2026-12-29', service(chest))).toBeNull()
  expect(sent).toEqual(['KOD'])
})

test('сундука нет — раз в день, не больше трёх раз', async () => {
  for (const day of ['26', '26', '27', '28', '29', '30']) await lateBonus('KOD', 'a', day, service(null))
  expect(sent.length).toBe(3)
})

test('у другого аккаунта своя отметка', async () => {
  await lateBonus('KOD', 'a', '26', service(chest))
  expect(await lateBonus('KOD', 'b', '26', service(chest))).toEqual(chest)
})

test('связь оборвалась — попытка не засчитана', async () => {
  const broken = (async () => { throw new Error('network') }) as never
  await expect(lateBonus('KOD', 'a', '26', broken)).rejects.toThrow('network')
  expect(await lateBonus('KOD', 'a', '26', service(chest))).toEqual(chest)
})
