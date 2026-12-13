import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { reducedMotion } from '../milli/motion/reduced'
import { Ogonek, useTyped } from './Ogonek'
import { ogonekFrames, FRAME_MS, type OgonekState } from './ogonekArt'

/**
 * Милли говорит (владелец 06.12, второй круг: «некрасиво он общается, подумай, как сделать круче»).
 * Один вид на все пустые состояния: Милли крупно, под ним белое облачко с хвостиком вверх,
 * тёмный текст 18 px, кнопки действия — внутри облачка. Появляется прыжком, потом встаёт
 * в свою позу; тык — радуется.
 */
export function MilliSays({
  state = 'stand',
  cell = 5,
  text,
  children,
  caption,
  className = '',
}: {
  state?: OgonekState
  /** Клетка персонажа: 5 по умолчанию (155×210 px), 3 — в тесных местах. */
  cell?: number
  /** Реплика: зовёт к делу (МИЛЛИ-ГОЛОС). Нет реплики — нет облачка: Милли стоит молча. */
  text?: string
  /** Кнопки действия: встают внутрь облачка под текстом. */
  children?: ReactNode
  /** Подпись мелким текстом под молчащим Милли (облачка нет — нажать нечего). */
  caption?: string
  className?: string
}) {
  const pose = useEntrance(state)
  const [poke, setPoke] = useState(0)
  useEffect(() => {
    if (!poke) return
    const id = window.setTimeout(() => setPoke(0), 1300)
    return () => clearTimeout(id)
  }, [poke])
  return (
    <div className={'ms ms-c' + cell + (className ? ' ' + className : '')}>
      <Ogonek state={poke ? 'joy' : pose} cell={cell} className="ms-art" onClick={() => setPoke((n) => n + 1)} />
      {text ? <MilliBubble text={text}>{children}</MilliBubble> : null}
      {caption ? <p className="ms-caption">{caption}</p> : null}
    </div>
  )
}

/** Облачко Милли: хвостик вверх, печать по букве, кнопки под текстом. */
export function MilliBubble({ text, children, className = '' }: { text: string; children?: ReactNode; className?: string }) {
  const typed = useTyped(text)
  return (
    <div className={'ms-say' + (className ? ' ' + className : '')}>
      <TailUp />
      <div className="ms-bubble">
        <p className="ms-text" role="status" aria-label={text}>
          <span aria-hidden>
            {text.slice(0, typed)}
            <span className="ogk-bubble-rest">{text.slice(typed)}</span>
          </span>
        </p>
        {children ? <div className="ms-acts">{children}</div> : null}
      </div>
    </div>
  )
}

/** Сначала прыжок (один круг кадров), потом своя поза. «Уменьшить движение» — сразу поза. */
function useEntrance(state: OgonekState): OgonekState {
  const [intro, setIntro] = useState(() => !reducedMotion())
  useEffect(() => {
    if (!intro) return
    const id = window.setTimeout(() => setIntro(false), ogonekFrames('jump').length * FRAME_MS.jump)
    return () => clearTimeout(id)
  }, [intro])
  return intro ? 'jump' : state
}

/** Хвостик вверх 7×6 клеток: нижний ряд ложится на рамку облачка, линия не рвётся. */
const TAIL_UP = ['...o...', '..owo..', '.owwwo.', '.owwwo.', 'owwwwwo', 'owwwwwo']
/** Размер хвостика инлайном: правила вида `.msgs-empty svg { width }` его не сплющат. */
const TAIL_SIZE = { width: 21, height: 18 }
function TailUp() {
  return (
    <svg className="ms-tail" viewBox="0 0 7 6" style={TAIL_SIZE} shapeRendering="crispEdges" aria-hidden>
      {TAIL_UP.flatMap((row, y) =>
        [...row].map((c, x) => (c === '.' ? null : <rect key={x + '-' + y} x={x} y={y} width={1} height={1} fill={c === 'o' ? '#1a1a1f' : '#fff'} />)),
      )}
    </svg>
  )
}

const SPARKS = [
  { x: -46, y: -40, c: '#ffd43b' },
  { x: 40, y: -52, c: '#ff8a3d' },
  { x: 58, y: -8, c: '#ffd43b' },
  { x: -60, y: 4, c: '#7be36b' },
  { x: 10, y: -66, c: '#fff' },
  { x: -24, y: -62, c: '#ff8a3d' },
]

/**
 * Большая награда (владелец 06.12: «чтобы было охуенно», третий круг: «зацепился за край, как человек»).
 * Милли цепляется за верхнюю кромку карточки: сначала ладошки, потом пламя и глаза, подтягивается
 * на локтях и дальше по кругу висит (моргает) и радуется с искрами. Кадры «висит на краю» (окно 06,
 * hang.json): низ кадра — кромка, поэтому спрайт стоит низом ровно на верхнем крае карточки.
 */
type RewardPhase = 'peek' | 'pull' | 'hang' | 'joy' | 'hang2' | 'hide' | 'gone'
const REWARD_NEXT: Record<RewardPhase, RewardPhase> = { peek: 'pull', pull: 'hang', hang: 'joy', joy: 'hang2', hang2: 'hide', hide: 'gone', gone: 'peek' }
/** Как в показе, одобренном владельцем 06.12: выглядывает, подтягивается, висит ×3, радуется ×4, висит ×2, прячется, пауза — и снова. */
const REWARD_MS: Record<RewardPhase, number> = { peek: 4 * 260, pull: 3 * 220, hang: 9 * 300, joy: 8 * 200, hang2: 6 * 300, hide: 4 * 200, gone: 1400 }
const REWARD_POSE: Record<Exclude<RewardPhase, 'gone'>, OgonekState> = {
  peek: 'edgePeek',
  pull: 'edgePull',
  hang: 'edgeHang',
  joy: 'edgeJoy',
  hang2: 'edgeHang',
  hide: 'edgeHide',
}

export function RewardMilli({ className = '' }: { className?: string }) {
  const still = reducedMotion()
  const [phase, setPhase] = useState<RewardPhase>(still ? 'hang' : 'peek')
  const [burst, setBurst] = useState(0)
  useEffect(() => {
    if (still) return
    const id = window.setTimeout(() => {
      const n = REWARD_NEXT[phase]
      if (n === 'joy') setBurst((b) => b + 1)
      setPhase(n)
    }, REWARD_MS[phase])
    return () => clearTimeout(id)
  }, [phase, still])
  return (
    <span className={'rw-ogk is-' + phase + (className ? ' ' + className : '')} aria-hidden>
      {phase === 'gone' ? null : <Ogonek key={phase} state={REWARD_POSE[phase]} cell={4} />}
      {burst ? (
        <span className="rw-sparks" key={burst}>
          {SPARKS.map((s, i) => (
            <i key={i} style={{ '--x': s.x + 'px', '--y': s.y + 'px', '--c': s.c, '--d': (i % 3) * 0.12 + 's' } as CSSProperties} />
          ))}
        </span>
      ) : null}
    </span>
  )
}
