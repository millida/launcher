import { create } from 'zustand'

/** Кого закрепили (по порядку) и когда за кого играли: окно «Кто играет?» ставит их первыми (владелец 26.12.2026). */
const KEY = 'm-acc-order'
interface Order {
  pins: string[]
  used: Record<string, number>
}

function read(): Order {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Order> | null
    return { pins: Array.isArray(v?.pins) ? v.pins.filter((x) => typeof x === 'string') : [], used: v?.used && typeof v.used === 'object' ? v.used : {} }
  } catch {
    return { pins: [], used: {} }
  }
}

export const useAccountOrder = create<Order>(read)

function save(next: Partial<Order>) {
  useAccountOrder.setState(next)
  try {
    localStorage.setItem(KEY, JSON.stringify({ pins: useAccountOrder.getState().pins, used: useAccountOrder.getState().used }))
  } catch (e) {
    console.warn('[accounts] the order was not saved', e)
  }
}

export const markPlayed = (id: string, now = Date.now()) => save({ used: { ...useAccountOrder.getState().used, [id]: now } })

export function togglePin(id: string) {
  const { pins } = useAccountOrder.getState()
  save({ pins: pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id] })
}

/** Перетащили на место `at` в ряду: встаёт среди закреплённых, дальше них — последним из закреплённых. */
export const dropPin = (pins: string[], id: string, at: number): string[] => {
  const rest = pins.filter((x) => x !== id)
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}
export const movePin = (id: string, at: number) => save({ pins: dropPin(useAccountOrder.getState().pins, id, at) })

/** Закреплённые, затем последние игравшие, затем как добавляли. */
export function orderAccounts<T extends { id: string }>(list: readonly T[], { pins, used }: Order): T[] {
  const pinned = pins.map((id) => list.find((a) => a.id === id)).filter((a): a is T => !!a)
  const rest = list.filter((a) => !pins.includes(a.id))
  return [...pinned, ...rest.map((a, i) => ({ a, i })).sort((x, y) => (used[y.a.id] ?? 0) - (used[x.a.id] ?? 0) || x.i - y.i).map((x) => x.a)]
}
