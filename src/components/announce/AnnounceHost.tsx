import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { nightListed, startAnnounce, useAnnounce } from '../../state/announce'
import { useDaily } from '../../state/daily'
import { useGame } from '../../state/game'
import { useUi } from '../../state/ui'
import { useFirstDay } from '../../lib/quietFirstDay'
import { firstVisit } from '../../state/firstStart'
import { hasPlayedOnce } from '../daily/playedOnce'
import { AnnounceWindow } from './AnnounceWindow'

/** Салют, сундук и отсчёт едут, только когда служба назвала ночь: в обычный день они не нужны. */
const Night = lazy(() => import('./night/Night'))

/** Поверх чужого окна не встаём: человек занят. Проверяем раз в полсекунды, пока есть что показать. */
const BUSY = '#boot, .modal-bg.vis, .modal-bg.open, .v8-ov, .cst, .rw, [role="dialog"][aria-modal="true"]:not(.ann)'
const CHECK_MS = 500

/** Окно-объявление при входе. Ждёт, пока человек вошёл, не играет и не смотрит другое окно. */
export default function AnnounceHost() {
  const cur = useAnnounce((s) => s.cur)
  const logged = useUi((s) => s.logged)
  const starting = useUi((s) => s.prelaunch.open)
  const playing = useGame((s) => s.list.length > 0)
  const [free, setFree] = useState(false)
  useEffect(() => startAnnounce(), [])
  const may = !!cur && logged && !starting && !playing
  useEffect(() => {
    if (!may) return setFree(false)
    const check = () => !document.querySelector(BUSY) && !document.hidden && (window.clearInterval(id), setFree(true))
    const id = window.setInterval(check, CHECK_MS)
    return () => window.clearInterval(id)
  }, [may, cur?.id])
  const rev = useAnnounce((s) => s.rev)
  // Объявление служба снимает в первый же день, а сундук лежит, пока не откроют: плашка держится и на нём.
  const kept = useDaily((s) => [...(s.status?.chests ?? []), ...s.pending].some((c) => c.source === 'NYNIGHT'))
  const night = useMemo(nightListed, [rev, cur]) || kept
  // Первый день без окон; новогодняя ночь — исключение, но не раньше первой игры или второго захода (владелец 26.12.2026).
  const calm = useFirstDay()
  const passes = !calm || (cur?.kind === 'newyear' && (!firstVisit() || hasPlayedOnce()))
  const open = cur && may && free && passes ? cur : null
  return (
    <>
      {open && open.kind !== 'newyear' ? <AnnounceWindow key={open.id} a={open} /> : null}
      {night && logged && !playing ? (
        <Suspense fallback={null}>
          <Night open={open?.kind === 'newyear' ? open : null} shut={cur?.kind === 'newyear'} />
        </Suspense>
      ) : null}
    </>
  )
}
