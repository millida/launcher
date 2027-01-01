import { useWindowWait } from '../lib/useWindowWait'
import { useT } from '../i18n'

interface Wait {
  since: number
  expected: number
}

/** What the lobby's big button says between the start of the game and its window. */
export function OpeningButton({ since, expected }: Wait) {
  const t = useT()
  const { pct, left } = useWindowWait(since, expected)
  return (
    <button className="btn lg primary loading opening" id="playBtn" aria-disabled="true" aria-label={t('Игра открывается')}>
      <span className="fill" style={{ transform: `scaleX(${pct / 100})` }}></span>
      <span className="lbl">
        <span id="playLbl">
          <span className="play-stage">
            <span>{t('Игра открывается')}</span>
          </span>
          <span className="play-pct">
            <span className="spin" aria-hidden="true"></span>
            {left === null ? t('Ещё немного') : t('~{n} с', { n: left })}
          </span>
        </span>
      </span>
    </button>
  )
}

/** The same wait inside the launch notice of the other screens. */
export function OpeningNotice({ since, expected }: Wait) {
  const t = useT()
  const { pct, left } = useWindowWait(since, expected)
  return (
    <span className="launch-toast-body">
      <span className="launch-toast-row">
        <span className="launch-toast-name">{t('Игра открывается')}</span>
        {left === null ? null : <b className="launch-toast-pct">{t('~{n} с', { n: left })}</b>}
      </span>
      <span className="launch-toast-bar">
        <i style={{ width: pct + '%' }} />
      </span>
    </span>
  )
}
