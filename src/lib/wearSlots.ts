// A helmet and a hat occupy the same position, but the service needs the original slot.
export const wearSlot = (slot: string) => slot === 'HEAD' ? 'HAT' : slot

// В старом образе могут быть обе вещи. Как в примерочной, оставляем последнюю.
export function normalizeHeadwear<T extends { slot: string }>(items: readonly T[]): T[] {
  let last = -1
  items.forEach((item, index) => {
    if (wearSlot(item.slot) === 'HAT') last = index
  })
  return items.filter((item, index) => index === last || wearSlot(item.slot) !== 'HAT')
}
