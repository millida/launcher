/** Метка скидки: «−20%». Одна на карточку. */
export function OffBadge({ pct }: { pct: number }) {
  if (!pct) return null
  return <span className="sv-off">−{pct}%</span>
}
