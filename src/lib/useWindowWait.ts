import { useEffect, useState } from 'react'
import { windowWait } from './windowEta'
import type { WindowWait } from './windowEta'

/** The countdown to the game's window, moved twice a second while it is on screen. */
export function useWindowWait(since: number, expected: number): WindowWait {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [since, expected])
  return windowWait(since, expected, now)
}
