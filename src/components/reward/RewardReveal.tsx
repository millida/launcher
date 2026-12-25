import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { playSound } from '../../lib/sound'
import { useT } from '../../i18n'
import { rarityWord, rewardTone, useReward, type RewardEntry, type RewardShown } from './rewardBus'
import '../../styles/pixel/reward.css'
import { Burst, Confetti, Rays } from './RewardFx'
import { RewardArt } from './RewardArt'
import { RewardStage } from './RewardStage'

export { Burst, Confetti, Rays }
export { showReward } from './rewardBus'
export type { RewardCall, RewardEntry, RewardLevel } from './rewardBus'

/*
 * Большой миг — RewardStage: та же 3D-комната, что у открытия сундука, награда падает в неё сверху.
 * Здесь остаются средний и малый: карточка и плашка сверху, уходят сами.
 */

const MID_MS = 3200
const SMALL_MS = 2600

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Плашка со ступенчатой рамкой: рамка цвета редкости → плита с той же ступенькой. */
function Plate({ tone, children, className = '' }: { tone?: string; children: ReactNode; className?: string }) {
  return (
    <span className={'rw-frame ' + className} style={tone ? ({ '--rw-it': tone } as CSSProperties) : undefined}>
      <span className="rw-plate">
        <i className="rw-edge-t" />
        <i className="rw-edge-b" />
        {children}
      </span>
    </span>
  )
}

/* ─────────────────────────── Средний ─────────────────────────── */

function MidCard({ r, onClose }: { r: RewardShown; onClose: () => void }) {
  const t = useT()
  const [leaving, setLeaving] = useState(false)
  const reduced = useMemo(reducedMotion, [])
  const one: RewardEntry = r.items[0] || { name: r.title || '', icon: 'check' }
  const tone = rewardTone(r)
  const done = () => {
    setLeaving(true)
    window.setTimeout(onClose, reduced ? 0 : 160)
  }
  useEffect(() => {
    playSound('success')
    const id = window.setTimeout(done, MID_MS)
    return () => window.clearTimeout(id)
  }, [])
  const title = r.title ?? one.name
  const sub = r.sub ?? rarityWord(one)
  return createPortal(
    <div
      className={'rw-mid' + (leaving ? ' out' : '')}
      style={{ '--rw-tone': tone } as CSSProperties}
      role="status"
      onClick={done}
    >
      <Plate className="rw-mid-frame">
        <span className="rw-card-flash" />
        <span className="rw-mid-art">
          <Rays className="sm" />
          <RewardArt it={one} size={60} />
        </span>
        <span className="rw-mid-text">
          {r.kicker ? <span className="rw-kicker">{r.kicker}</span> : null}
          <b>{title}</b>
          {sub ? <small>{sub}</small> : null}
        </span>
        {r.onWear ? (
          <button
            className="btn sm primary"
            onClick={(e) => {
              e.stopPropagation()
              r.onWear?.()
              done()
            }}
          >
            {r.wearLabel || t('Открыть')}
          </button>
        ) : null}
      </Plate>
      {!reduced ? <Burst n={18} spread={110} seed={3} /> : null}
    </div>,
    document.body,
  )
}

/* ─────────────────────────── Малый ─────────────────────────── */

function SmallToast({ r, onClose }: { r: RewardShown; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const reduced = useMemo(reducedMotion, [])
  const one: RewardEntry = r.items[0] || { name: r.title || '', icon: 'check' }
  const done = () => {
    setLeaving(true)
    window.setTimeout(onClose, reduced ? 0 : 160)
  }
  useEffect(() => {
    playSound('success')
    const id = window.setTimeout(done, SMALL_MS)
    return () => window.clearTimeout(id)
  }, [])
  return createPortal(
    <div
      className={'rw-small' + (leaving ? ' out' : '')}
      style={{ '--rw-tone': rewardTone(r) } as CSSProperties}
      role="status"
      onClick={done}
    >
      <Plate className="rw-small-frame">
        <span className="rw-small-art">
          <RewardArt it={one} size={30} />
        </span>
        <span className="rw-small-text">
          <b>{r.title ?? one.name}</b>
          {r.sub ? <small>{r.sub}</small> : null}
        </span>
      </Plate>
      {!reduced ? <Burst n={12} spread={60} seed={5} /> : null}
    </div>,
    document.body,
  )
}

/** Единственная точка отрисовки наград — стоит в App рядом с тостом. */
export function RewardHost() {
  const big = useReward((s) => s.big[0])
  const mid = useReward((s) => s.mid)
  const small = useReward((s) => s.small)
  const close = useReward((s) => s.close)

  useEffect(() => {
    if (import.meta.env.DEV) void import('./demoReward').then((m) => m.installRewardDemo())
  }, [])

  return (
    <>
      {big ? <RewardStage key={big.id} r={big} onClose={() => close(big.id)} /> : null}
      {mid ? <MidCard key={mid.id} r={mid} onClose={() => close(mid.id)} /> : null}
      {small ? <SmallToast key={small.id} r={small} onClose={() => close(small.id)} /> : null}
    </>
  )
}
