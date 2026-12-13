/// A section the next visit to the shop opens on (millida://shop/shards): the link names it, the shop scrolls to «shop-<name>» once.
let pending = ''

export const wantShopSection = (name: string): void => {
  pending = name.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24)
}

export const takeShopSection = (): string => {
  const was = pending
  pending = ''
  return was
}
