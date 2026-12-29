import { useEffect, useState, type CSSProperties } from 'react'
import { WEAR, copyIn, myCopies, numbered, wearName, wearStep, wearText, type Copy } from '../../lib/copy'
import { rankOf } from '../../motion/plinth/rank'
import { formatNumber, useT } from '../../i18n'
import './copy.css'

/** «№ 777»: красивый номер и первая десятка — на золоте. */
export function CopyNo({ n, big }: { n: number; big?: boolean }) {
  return <span className={'cpy-no is-' + rankOf(n) + (big ? ' is-big' : '')}>№ {formatNumber(n)}</span>
}

/** Полоса износа: четыре ступени своей ширины, горит та, где стоит отметка. */
export function WearBar({ wear }: { wear: number }) {
  const on = wearStep(wear).key
  return (
    <span className="cpy-bar" aria-hidden="true" style={{ ['--at' as string]: wear / 100 + '%' } as CSSProperties}>
      {WEAR.map((s) => (
        <i key={s.key} className={s.key === on ? 'on' : ''} style={{ flexGrow: s.to - s.from, background: s.tone }} />
      ))}
    </span>
  )
}

/** Номер и износ новой вещи под её именем в развязке сундука и в окне вещи. */
export function CopyLines({ copy }: { copy: Copy }) {
  const t = useT()
  const step = wearStep(copy.wear)
  return (
    <span className="cpy">
      <span className="cpy-n">
        <CopyNo n={copy.number} big />
        {copy.minted > 1 ? <small>{t('из {n}', { n: formatNumber(copy.minted) })}</small> : null}
      </span>
      <span className="cpy-w">
        <b style={{ color: step.tone }}>{wearName(step.key)}</b>
        <small>{wearText(copy.wear)}</small>
      </span>
      <WearBar wear={copy.wear} />
    </span>
  )
}

/** Дольше номер новой вещи не ждём: приз стоит без него. */
const WAIT_MS = 1000
/** Номер только что выпавшей вещи: служба выдаёт его сама, вопрос ушёл ещё под ролик (ChestFilm). */
export function NewCopy({ code, rarity, small }: { code: string; rarity: string; small?: boolean }) {
  const [copy, setCopy] = useState<Copy | null>(null)
  useEffect(() => {
    if (!numbered(rarity)) return
    let on = true
    const late = window.setTimeout(() => (on = false), WAIT_MS)
    void myCopies().then((all) => on && setCopy(copyIn(all, code)))
    return () => ((on = false), window.clearTimeout(late))
  }, [code, rarity])
  return copy ? small ? <CopyNo n={copy.number} /> : <CopyLines copy={copy} /> : null
}
