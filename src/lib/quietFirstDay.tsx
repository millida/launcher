import { useEffect, useState, type ComponentType } from 'react'
import { FIRST_DAY_EVENT, firstDay } from './firstDay'

const CHECK_MS = 10 * 60_000

/** Окно, которое открывается само: в первый день человека его нет, со второго — как обычно, без перезапуска. */
export function quietFirstDay<P extends object>(Window: ComponentType<P>): ComponentType<P> {
  return function Quiet(props: P) {
    const quiet = useFirstDay()
    return quiet ? null : <Window {...props} />
  }
}

export function useFirstDay(): boolean {
  const [quiet, setQuiet] = useState(() => firstDay())
  useEffect(() => {
    const look = () => setQuiet(firstDay())
    look()
    window.addEventListener(FIRST_DAY_EVENT, look)
    const id = window.setInterval(look, CHECK_MS)
    return () => {
      window.removeEventListener(FIRST_DAY_EVENT, look)
      window.clearInterval(id)
    }
  }, [])
  return quiet
}
