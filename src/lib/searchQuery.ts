/**
 * Текст поискового запроса для события `catalog_search` (радар трендов, 16.12.2026; как millida-web src/lib/catalog-search-q.ts):
 * trim, нижний регистр, до 64 знаков; что похоже на почту или телефон — вырезаем. Пусто — поля q в событии нет.
 */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g
const PHONE = /(?:\+?\d[\s().-]*){10,}/g

export function normalizeSearchQuery(raw: string | null | undefined): string {
  if (!raw) return ''
  return raw.replace(EMAIL, ' ').replace(PHONE, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 64).trim()
}

/** `{ q }` для track, если после очистки что-то осталось. */
export const searchQ = (raw: string | null | undefined): { q?: string } => {
  const q = normalizeSearchQuery(raw)
  return q ? { q } : {}
}
