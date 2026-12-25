import { Suspense, lazy, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { playLeftText, usePlayChests, usePlayChestsLive } from '../../state/playChests'
import { REST, glide } from '../../motion/play'
import { motionLevel } from '../../motion/level'
import { useT } from '../../i18n'
import '../../stage/lobby-dock.css'
import '../../stage/lobby-around.css'

/**
 * Полка «Сегодня играем» внизу лобби (владелец 24.12.2026): плита выбранной сборки с последними, «Играть» и сундук за
 * игру. Над ней — «Найти друзей» и «Каталог» (DockTop). Один вырез угла на всём, рамка слоями —
 * сплошная и по ступенькам.
 */

/** Край, светлая кромка, тело с подошвой. Срез у слоёв одинаковый: с меньшим линия на ступеньке сходит в ноль. */
export const Plate = () => (
  <span className="dk-pl" aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
)

/** Стрелка «Играть» с макета: ступени по две точки. */
export const PlayArrow = () => (
  <svg className="dk-arr" viewBox="0 0 12 14" fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
    <path d="M0 0h2v1h2v1h2v1h2v1h2v1h2v4h-2v1h-2v1h-2v1h-2v1h-2v1h-2z" />
  </svg>
)

/** Список «Во что играем»: код едет, пока мышь идёт к плите. */
const pickerCode = () => import('./ModePicker')
export const ModePicker = lazy(() => pickerCode().then((m) => ({ default: m.ModePicker })))

/** Плита сборки: нажал — список, на что её сменить; маленькие внутри меняют её на месте, шестерёнка ведёт на страницу сборки. */
export function DockBuild({ label, title, art, meta, note, strip, onOpen, onSettings, track }: { label: string; title: string; art: ReactNode; meta: ReactNode; note?: ReactNode; strip: ReactNode; onOpen: (at: DOMRect) => void; onSettings?: () => void; track: Record<string, string | undefined> }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const was = useRef(title)
  useLayoutEffect(() => {
    if (was.current === title) return
    was.current = title
    if (motionLevel() !== 'full') return
    for (const el of box.current?.querySelectorAll<HTMLElement>('.dk-art > *, .dk-name') ?? []) void glide(el, REST, { from: { y: 26, o: 0 }, ms: 260, curve: 'spring' })
  }, [title])
  return (
    <div className={'dk-build' + (onSettings ? ' has-set' : '')} ref={box} onPointerEnter={() => void pickerCode().catch(() => {})}>
      <Plate />
      {/* Кнопка — вся плита, ряд сборок лежит поверх: кнопка в кнопке не бывает. */}
      <button className="dk-hit lnow-t" aria-label={t('Сменить сборку') + ': ' + title} aria-haspopup="dialog" data-sound="open" data-section="today" data-src="today" {...track} onClick={() => box.current && onOpen(box.current.getBoundingClientRect())} />
      <span className="dk-art" aria-hidden="true">
        {art}
      </span>
      <span className="dk-tx">
        <small>{label}</small>
        <b className={'dk-name' + (title.length > 22 ? ' xs' : title.length > 14 ? ' sm' : '')}>{title}</b>
        {note ?? <span className="dk-meta">{meta}</span>}
        <span className="dk-row">
          {strip}
          <span className="dk-swap" aria-hidden="true">
            <b>{t('Сменить')}</b>
            <Icon id="i-chev-u" />
          </span>
        </span>
      </span>
      {onSettings ? (
        <button className="dk-set" aria-label={t('Настроить сборку')} title={t('Настроить сборку')} data-sound="open" data-track="build_settings" data-section="today" onClick={onSettings}>
          <Icon id="i-settings" />
        </button>
      ) : null}
    </div>
  )
}

/** Окно «что может выпасть» (components/shop/PlayChestWindow): код и состав едут, пока мышь идёт к кнопке. */
const windowCode = () => import('../shop/PlayChestWindow')
const PlayChestWindow = lazy(windowCode)
const warm = () => void windowCode().then((m) => m.warmPlayChest(), () => {})

/** Сундук за час игры. Копится — полоса по настоящему времени, наиграл — жёлтая кнопка; забирают в окне, где видно, что внутри. */
const CHEST_S = 3600

export function DockChest({ on }: { on: boolean }) {
  const t = useT()
  const view = usePlayChests((s) => s.view)
  const at = usePlayChests((s) => s.at)
  const [look, setLook] = useState(false)
  usePlayChestsLive(on)
  if (!view) return null
  const left = view.nextInS === null ? null : Math.max(0, view.nextInS - Math.floor((Date.now() - at) / 1000))
  return (
    <>
      <button
        className={'dk-chest' + (view.ready ? ' rd' : '')}
        id="playChest"
        data-sound="open"
        data-track="lobby_play_chest"
        aria-haspopup="dialog"
        onPointerEnter={warm}
        onFocus={warm}
        onClick={() => setLook(true)}
      >
        <Plate />
        {!view.ready && left !== null ? (
          <span className="dk-fill" aria-hidden="true">
            <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, 1 - left / CHEST_S))})` }} />
          </span>
        ) : null}
        <Icon id="i-chest" />
        <b>{view.ready ? t('Забрать сундук') + (view.ready > 1 ? ' ×' + view.ready : '') : left !== null ? t('Сундук · ещё {time}', { time: playLeftText(left) }) : t('Сундуки — завтра')}</b>
      </button>
      {look ? (
        <Suspense fallback={null}>
          <PlayChestWindow onClose={() => setLook(false)} />
        </Suspense>
      ) : null}
    </>
  )
}
