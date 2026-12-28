import { useEffect, useRef, useState } from 'react'
import { liveInterval } from '../../lib/liveInterval'
import { motionLevel } from '../../motion/level'
import { useT } from '../../i18n'

const TURN_MS = 2000

/**
 * Ярлык на верхней кромке «Магазина», пока бонус дня не забран (владелец 26.12.2026: «чтобы оно моргало»): «Бонус готов!» →
 * «Забери награду» → имя сегодняшнего приза. На каждой смене одна вспышка, знак прыгает, плитка коротко качается.
 * Меньше движения — меняется только текст.
 */
export function BonusCall({ prize }: { prize: string }) {
  const t = useT()
  const box = useRef<HTMLSpanElement>(null)
  const [n, setN] = useState(0)
  useEffect(() => liveInterval(() => setN((x) => x + 1), TURN_MS), [])
  useEffect(() => {
    if (!n || motionLevel() === 'off') return
    const tile = box.current?.closest('.ht')
    const a = tile?.animate({ rotate: ['0deg', '-1.6deg', '1.4deg', '-.7deg', '0deg'] }, { duration: 380, easing: 'linear' })
    return () => a?.cancel()
  }, [n])
  const words = [t('Бонус готов!'), t('Забери награду'), prize]
  const word = words[n % words.length]!
  return (
    <span className="ht-call" ref={box} aria-hidden="true">
      <b key={'b' + n}>!</b>
      <span key={'w' + n} data-long={word.length > 18 ? '2' : word.length > 12 ? '1' : undefined}>{word}</span>
      <i key={'i' + n} />
      <span className="mk-px-ring" />
    </span>
  )
}
