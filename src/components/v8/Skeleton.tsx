import '../../styles/17-v8-kit.css'

/** Заглушка на месте плиток («tile»), строк («row») или одной строки («line»). Текста «Загрузка» нет. */
export function Skeleton({ kind = 'tile', n = 6 }: { kind?: 'tile' | 'row' | 'line'; n?: number }) {
  if (kind === 'line') return <span className="v8-skel-line skel" aria-hidden="true" />
  return (
    <>
      {Array.from({ length: n }, (_, i) =>
        kind === 'row' ? (
          <div className="v8-row v8-skel-row" key={i} aria-hidden="true">
            <span className="v8-row-ic skel" />
            <span className="v8-row-body">
              <span className="v8-skel-line skel" style={{ width: 120 + (i % 4) * 24 }} />
              <span className="v8-skel-line sm skel" style={{ width: 80 + (i % 3) * 18 }} />
            </span>
          </div>
        ) : (
          <span className="ph-card skel-card" key={i} aria-hidden="true">
            <span className="ph-card-art skel" />
            <span className="ph-card-body">
              <span className="v8-skel-line skel" />
            </span>
          </span>
        ),
      )}
    </>
  )
}
