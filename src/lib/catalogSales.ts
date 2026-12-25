/** Покупки за 30 дней служба отдаёт отдельно (`/rubies/popularity`), в самом каталоге их нет: без них «Популярные» и полка самых покупаемых пусты. */
export function withSales<C extends { items: { id: string; sold30d?: number }[] }>(r: C, raw: unknown): C {
  const counts = (raw as { counts?: Record<string, unknown> } | null)?.counts
  if (!counts || typeof counts !== 'object' || !Array.isArray(r?.items)) return r
  return { ...r, items: r.items.map((i) => (typeof counts[i.id] === 'number' && i.sold30d === undefined ? { ...i, sold30d: counts[i.id] as number } : i)) }
}
