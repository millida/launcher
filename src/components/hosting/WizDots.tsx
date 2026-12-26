/** Прогресс мастера: кружки шагов; пройденные залиты (с onStep — кнопки «назад»), текущий — акцентом. */
export function WizDots({ titles, step, label, onStep }: { titles: string[]; step: number; label: string; onStep?: (n: number) => void }) {
  return (
    <ol className="v8-wiz-steps" aria-label={label}>
      {titles.map((title, i) => {
        const n = i + 1
        return (
          <li key={n} className={n === step ? 'now' : n < step ? 'done' : ''} aria-current={n === step ? 'step' : undefined}>
            {onStep && n < step ? (
              <button type="button" className="v8-wiz-dot" aria-label={title} data-sound="nav" data-track="host_wiz_step" onClick={() => onStep(n)}>
                {n}
              </button>
            ) : (
              <span className="v8-wiz-dot" aria-label={title}>
                {n}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
