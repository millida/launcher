import { Suspense, lazy, useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties, type ComponentType } from 'react'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import { rng } from '../../lib/recsMix'
import type { MilliProps } from '../milli/Milli'
import { useAutoRetry, type RetryRun } from './useAutoRetry'
import '../../styles/pixel/loadfail.css'

export type LoadFailShape = 'page' | 'section' | 'inline'

export interface LoadFailProps {
  onRetry: RetryRun
  shape?: LoadFailShape
  retryKey?: string
  track?: string
  manual?: boolean
  className?: string
}

const MILLI_PX: Record<LoadFailShape, number> = { page: 120, section: 84, inline: 44 }

const NoMilli = (_props: MilliProps) => null

const Milli = lazy<ComponentType<MilliProps>>(() =>
  import('../milli/Milli')
    .then((m) => ({ default: (props: MilliProps) => <m.Milli {...props} /> }))
    .catch((e: unknown) => {
      console.warn('[loadfail] Milli chunk was not loaded', e)
      return { default: NoMilli }
    }),
)

const BLOCK = 16
const GROUND_ROWS = 5
const GROUND_BLOCKS = 3

function groundCells(): { x: number; y: number; c: string }[] {
  const rand = rng(16)
  const cells: { x: number; y: number; c: string }[] = []
  for (let y = 0; y < GROUND_ROWS; y++)
    for (let x = 0; x < BLOCK; x++) {
      const grass = y < 3 || (y === 3 && rand() < 0.45)
      const r = rand()
      const c = grass ? (y === 0 ? '#7fd96a' : r < 0.25 ? '#4aa83c' : '#5ec64d') : r < 0.18 ? '#6e4528' : r < 0.3 ? '#9c6b3c' : '#8a5a35'
      cells.push({ x, y, c })
    }
  return cells
}

function Ground() {
  const cells = useMemo(groundCells, [])
  return (
    <svg className="lf-ground" viewBox={'0 0 ' + BLOCK * GROUND_BLOCKS + ' ' + GROUND_ROWS} shapeRendering="crispEdges" aria-hidden="true">
      {Array.from({ length: GROUND_BLOCKS }, (_, b) =>
        cells.map((c) => <rect key={b + ':' + c.x + ':' + c.y} x={b * BLOCK + c.x} y={c.y} width={1} height={1} fill={c.c} />),
      )}
    </svg>
  )
}

const watchNet = (f: () => void) => {
  window.addEventListener('online', f)
  window.addEventListener('offline', f)
  return () => {
    window.removeEventListener('online', f)
    window.removeEventListener('offline', f)
  }
}
/** false — система точно знает, что сети нет; true ничего не обещает: сеть есть, а сервер мог не ответить. */
const useOnline = () => useSyncExternalStore(watchNet, () => navigator.onLine)

export function LoadFail({ onRetry, shape = 'page', retryKey, track, manual = true, className = '' }: LoadFailProps) {
  const t = useT()
  const r = useAutoRetry(onRetry, retryKey)
  const size = MILLI_PX[shape]
  const online = useOnline()
  // Связь вернулась — пробуем сразу, а не по остатку отсчёта.
  const { retry } = r
  const was = useRef(online)
  useEffect(() => {
    if (online && !was.current) retry()
    was.current = online
  }, [online, retry])
  const title = online ? t('Ой, не загрузилось. Ещё раз?') : t('Нет интернета')
  return (
    <div className={'lf lf-' + shape + (className ? ' ' + className : '')} role="status">
      <div className="lf-stage" aria-hidden="true" style={{ '--lf-milli': size + 'px' } as CSSProperties}>
        <Suspense fallback={<span className="lf-milli-wait" />}>
          <Milli size={size} mode={r.busy ? 'search' : 'sad'} className="lf-milli" />
        </Suspense>
        {shape === 'inline' ? null : <Ground />}
      </div>
      <div className="lf-text">
        {shape === 'page' ? <h3 className="lf-title">{title}</h3> : <b className="lf-title">{title}</b>}
        <span className="lf-when" aria-live="off">
          {r.busy ? t('Пробуем ещё раз…') : !online ? t('Загрузится само, когда связь вернётся') : t('Попробуем ещё раз через {n} с', { n: r.left })}
        </span>
      </div>
      {manual ? (
        <button
          type="button"
          className={'btn ' + (shape === 'page' ? 'md primary' : 'sm secondary') + ' lf-retry' + (r.busy ? ' is-busy' : '')}
          data-track={track}
          disabled={r.busy}
          onClick={r.retry}
        >
          <Icon id="i-restart" />
          {t('Повторить')}
        </button>
      ) : null}
    </div>
  )
}
