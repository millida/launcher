import { useEffect, useState } from 'react'
import { useAnnounce, startAnnounce } from '../../state/announce'
import { useGame } from '../../state/game'
import { useUi } from '../../state/ui'
import { AnnounceWindow } from './AnnounceWindow'

/** Поверх чужого окна не встаём: человек занят. Проверяем раз в полсекунды, пока есть что показать. */
const BUSY = '#boot, .welcome, .modal-bg.vis, .modal-bg.open, .v8-ov, .cst, .rw, [role="dialog"][aria-modal="true"]:not(.ann)'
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
  return cur && may && free ? <AnnounceWindow key={cur.id} a={cur} /> : null
}
