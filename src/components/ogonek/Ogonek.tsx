import { memo, useEffect, useState, type CSSProperties } from 'react'
import { liveInterval } from '../../lib/liveInterval'
import { uiClicksEnabled, soundVolume } from '../../lib/sound'
import { reducedMotion } from '../milli/motion/reduced'
import { PxIcon } from '../PxIcon'
import '../../styles/pixel/ogonek.css'
import { FRAME_MS, ogonekCell, ogonekFrames, type OgonekState } from './ogonekArt'
import { surfaceClick } from '../../lib/a11yActions'

export interface OgonekProps {
  state?: OgonekState
  /** Высота коробки в px. Клетка целая по росту свободного Огонька (42 клетки): 42 px → 1, 84 → 2, 126 → 3. Меньше 42 — плоский огонёк-значок. */
  size?: number
  /** Клетка напрямую (1, 2, 3…) — вместо `size`, когда нужен точный масштаб. */
  cell?: number
  className?: string
  style?: CSSProperties
  /** Реплика облачком: до 6 слов, на «ты», печатается по букве. */
  say?: string | null
  /** Облачко справа (по умолчанию) или сверху. */
  sayAt?: 'right' | 'top'
  /** Заходит слева шагом, потом встаёт в `state` (первый вход). */
  enter?: boolean
  onClick?: () => void
}

const ENTER_MS = 1200

/**
 * Огонёк: кадры позы по кругу.
 * «Уменьшить движение» — первый кадр без смены.
 */
export const Ogonek = memo(function Ogonek({ state = 'stand', size = 68, className = '', style, say, sayAt = 'right', enter = false, onClick, cell: cellProp }: OgonekProps) {
  const cell = cellProp ?? ogonekCell(size)
  const still = reducedMotion()
  const [walking, setWalking] = useState(enter && !still)
  useEffect(() => {
    if (!walking) return
    const id = window.setTimeout(() => setWalking(false), ENTER_MS)
    return () => clearTimeout(id)
  }, [walking])
  const pose: OgonekState = walking ? 'walk' : state
  // The frame counter belongs to the pose it counted in: after a pose change the first render must not show the old
  // counter on the new frames (one wrong frame between two poses read as a blink).
  const [tick, setTick] = useState<{ pose: OgonekState; n: number }>({ pose, n: 0 })
  const i = tick.pose === pose ? tick.n : 0
  const frames = ogonekFrames(pose)

  useEffect(() => {
    setTick({ pose, n: 0 })
    if (still || cell < 1 || ogonekFrames(pose).length < 2) return
    return liveInterval(() => setTick((c) => ({ pose, n: c.pose === pose ? c.n + 1 : 1 })), FRAME_MS[pose])
  }, [pose, still, cell])

  const fr = frames[i % frames.length]!
  const body =
    cell < 1 ? (
      <PxIcon name="flame" size={size} className="ogk-mini" />
    ) : (
      <svg
        className="ogk-art"
        width={fr.w * cell}
        height={fr.h * cell}
        style={{ width: fr.w * cell, height: fr.h * cell }}
        viewBox={`0 0 ${fr.w} ${fr.h}`}
        shapeRendering="crispEdges"
        aria-hidden
      >
        <g stroke="none">
          {fr.paths.map((p) => (
            <path key={p.fill} fill={p.fill} d={p.d} />
          ))}
        </g>
      </svg>
    )

  const clickProps = onClick ? surfaceClick(onClick) : {}
  return (
    <span className={'ogk ogk-say-' + sayAt + (walking ? ' ogk-enter' : '') + (className ? ' ' + className : '')} style={style} data-state={pose} {...clickProps}>
      {body}
      {say && cell >= 1 && !walking ? <OgonekSay text={say} /> : null}
    </span>
  )
})

/** Сколько букв реплики уже напечатано: по одной за 38 мс, тихий щелчок через букву. */
export function useTyped(text: string): number {
  const still = reducedMotion()
  const [n, setN] = useState(still ? text.length : 0)
  useEffect(() => {
    if (still) {
      setN(text.length)
      return
    }
    setN(0)
    let k = 0
    const stop = liveInterval(() => {
      k++
      setN(k)
      if (k % 2 === 1 && text[k - 1] !== ' ') tick()
      if (k >= text.length) stop()
    }, 38)
    return stop
  }, [text, still])
  return n
}

/** Облачко реплики: печать по букве, тихий щелчок (только при включённых звуках интерфейса). */
export function OgonekSay({ text, className = '' }: { text: string; className?: string }) {
  const n = useTyped(text)
  return (
    <span className={'ogk-say' + (className ? ' ' + className : '')}>
      <Tail />
      <span className="ogk-bubble" role="status" aria-label={text}>
        <span aria-hidden>
          {text.slice(0, n)}
          <span className="ogk-bubble-rest">{text.slice(n)}</span>
        </span>
      </span>
    </span>
  )
}

/** Хвостик облачка: пиксельный уголок к персонажу, рамка той же толщины, что у облачка. */
const TAIL = ['...ooo', '..owww', '.owwww', 'owwwww', '.owwww', '..owww', '...ooo']
function Tail() {
  return (
    <svg className="ogk-tail" viewBox="0 0 6 7" shapeRendering="crispEdges" aria-hidden>
      {TAIL.flatMap((row, y) =>
        [...row].map((c, x) => (c === '.' ? null : <rect key={x + '-' + y} x={x} y={y} width={1} height={1} fill={c === 'o' ? '#1a1a1f' : '#fff'} />)),
      )}
    </svg>
  )
}

let ctx: AudioContext | null = null
/** Щелчок печати: 6 мс шума через высокий фильтр, в 10 раз тише кликов интерфейса. */
function tick() {
  if (!uiClicksEnabled()) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state !== 'running') return
    const len = Math.floor(ctx.sampleRate * 0.006)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let j = 0; j < len; j++) d[j] = (Math.random() * 2 - 1) * (1 - j / len)
    const src = ctx.createBufferSource()
    src.buffer = buf
    const f = ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = 2400
    const g = ctx.createGain()
    g.gain.value = (0.06 * soundVolume()) / 100
    src.connect(f).connect(g).connect(ctx.destination)
    src.start()
  } catch {
    /* без звука */
  }
}
