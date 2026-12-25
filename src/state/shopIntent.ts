/// The shop section named by a link: millida://shop/shards (rest `shards`) or millida:///shop/shards (rest `shop/shards`). '' opens the shop as it is.
export const shopSectionOf = (rest: string): string => {
  const parts = rest.split('/').filter(Boolean)
  return ((parts[0] === 'shop' ? parts[1] : parts[0]) || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24)
}
