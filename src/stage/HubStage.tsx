import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Icon } from '../components/Icon'
import { focusedTile, onFocusTile, refocus } from '../motion/focus'
import { motionLevel } from '../motion/level'
import { REST, after, glide } from '../motion/play'
import { useScene } from './scenes'
import { putStage, useStage, type StageItem } from './store'
import type { ScreenId } from '../state/ui'
import './hub-stage.css'

/** Рамка постояла на плитке — плитка выходит на сцену. Мышь идёт вверх, к кнопке сцены: соседей по пути не выбираем. */
const DWELL_MS = 110
const PASS_MS = 340

function follow(screen: ScreenId): () => void {
  let stop: (() => void) | null = null
  let y = 0
  let up = false
  const track = (e: PointerEvent) => {
    if (Math.abs(e.clientY - y) < 3) return
    up = e.clientY < y
    y = e.clientY
  }
  const key = () => (up = false)
  document.addEventListener('pointermove', track, { capture: true, passive: true })
  document.addEventListener('keydown', key, true)
  const off = onFocusTile((el) => {
    stop?.()
    if (!el?.closest('#s-' + screen)) return
    const own = el.dataset.stage
    const tile = own ? null : readTile(el)
    // Плитка-действие («Создать», «Импорт», «Ещё сервер») — не сборка: на сцене остаётся то, что было.
    if (!own && !tile) return
    stop = after(up ? PASS_MS : DWELL_MS, () => putStage(own ?? null, tile))
  })
  return () => {
    stop?.()
    off()
    document.removeEventListener('pointermove', track, true)
    document.removeEventListener('keydown', key, true)
  }
}

/** Плитка без своей записи: название, строка и обложка — те, что на ней нарисованы. Обложки нет — показывать нечего. */
function readTile(el: HTMLElement): StageItem | null {
  const img = Array.from(el.querySelectorAll('img')).find((x) => x.naturalWidth >= 560 && x.naturalWidth > x.naturalHeight * 1.3)
  if (!img || el.matches('.v8-add, .v8-imp, .v8-srv, .v8-cta')) return null
  const text = (s: string) => el.querySelector<HTMLElement>(s)?.textContent?.trim() ?? ''
  const title = text('.ph-card-body b')
  // Баннер: названия плитки у него нет, и на сцене вместо сборки оставалась пустота.
  if (!title) return null
  return {
    title,
    meta: text('.ph-card-meta') || undefined,
    scene: { src: img.currentSrc || img.src, at: '50% 30%' },
    enter: () => el.click(),
  }
}

/**
 * Новое встаёт справа и проявляется; ближний план — предмет — едет дальше. Движение — только на смену вещи: CSS-анимация
 * повторялась на каждом возврате к экрану, а WebKit порой оставлял текст невидимым.
 */
export function useStageSwap(id: string) {
  const box = useRef<HTMLDivElement>(null)
  const was = useRef(id)
  useLayoutEffect(() => {
    if (was.current === id) return
    was.current = id
    if (motionLevel() === 'off') return
    const x = motionLevel() === 'full' ? 14 : 0
    for (const el of Array.from(box.current?.children ?? []) as HTMLElement[]) void glide(el, REST, { from: { o: 0, x: el.classList.contains('hst-obj') ? x * 2 : x }, ms: 200 })
  }, [id])
  return box
}

/**
 * Сцена экрана с плитками («Сборки», серверы, хостинг): то, на чём стоит рамка, — крупно и во весь экран. Плитка выбирает, сцена показывает и запускает.
 * `home` — что на сцене, пока ничего не выбрали: сборка, в которую играли последней.
 */
export function HubStage({
  screen = 'playhub',
  on,
  home,
  empty,
  pick,
}: {
  screen?: ScreenId
  on: boolean
  home?: string | null
  /** Экран сам знает вещь под рамкой (каталог: сотни карточек, записи каждой в хранилище — лишняя работа). null — ещё грузится. */
  pick?: { id: string; item: StageItem } | null
  /** Показывать ещё нечего (сборок нет) — с чего начать. */
  empty?: StageItem
}) {
  const cur = useStage((s) => s.cur)
  const tile = useStage((s) => s.tile)
  const items = useStage((s) => s.items)
  const item: StageItem | null = pick !== undefined ? (pick?.item ?? null) : tile ?? (cur ? items[cur] : undefined) ?? (home ? items[home] : empty) ?? null
  const id = pick !== undefined ? (pick?.id ?? '') : tile ? 't:' + tile.title : cur && items[cur] ? cur : (home ?? '')
  useEffect(() => () => putStage(null), [])
  useEffect(() => (on ? follow(screen) : undefined), [on, screen])
  // Рамка с первого кадра стоит на том, что на сцене. Экран входит сбоку — ставим её, когда он встал.
  const ready = pick !== undefined ? !!pick : !!(cur ?? (home && items[home]))
  useEffect(() => {
    if (!on || !ready) return
    return after(280, () => {
      const el = document.querySelector<HTMLElement>(`#s-${screen} [data-stage="${CSS.escape(pick?.id ?? useStage.getState().cur ?? home ?? '')}"]`)
      if (el && !focusedTile()) refocus(el)
    })
  }, [on, ready])
  // Плитка без своей картинки (создать, импорт) сцену не гасит: остаётся прежняя.
  const last = useMemo(() => ({ scene: undefined as StageItem['scene'] | undefined }), [])
  if (item?.scene) last.scene = item.scene
  useScene(screen, last.scene)
  const box = useStageSwap(id)
  return (
    <header className="hst" data-stage-host data-section={screen + '_stage'}>
      {item ? (
        <div className={'hst-in' + (item.enter ? ' can' : '')} key={id} ref={box} onClick={item.enter}>
          {item.object ? <span className="hst-obj">{item.object}</span> : null}
          <h1 className="hst-t">{item.title}</h1>
          {item.meta ? <span className="hst-m">{item.meta}</span> : null}
          {item.text ? <p className="hst-d">{item.text}</p> : null}
          {item.play ? (
            <span className="hst-go">
              <button className="btn lg primary hst-play" data-sound="open" data-track={item.play.track} onClick={item.play.run}>
                <Icon id={item.play.icon ?? 'i-play'} flat /> {item.play.label}
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
    </header>
  )
}
