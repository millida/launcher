/** Число с подписью; пока карточка грузится — заглушка, чего нет — того нет в строке. */
export function Stat({ v, label, wait }: { v: string | null; label: string; wait?: boolean }) {
  if (!v && !wait) return null
  return (
    <div className="v8-stat">
      {v ? <b>{v}</b> : <b className="skel" />}
      <span>{label}</span>
    </div>
  )
}
