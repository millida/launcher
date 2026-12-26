import { startTransition, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/v8/PageHeader'
import { useT } from '../i18n'
import type { Scene } from '../lib/sceneArt'
import { after, isGliding } from '../motion/play'
import { usePageHead } from '../motion/usePageHead'
import { usePageScene } from './scenes'
import { useStage } from './store'
import './page-stage.css'

const CAN_FOCUS = 'button:not(:disabled), a[href], input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'

/** Место для страниц, которые открывает сам экран: сразу за ним и под всеми окнами приложения. */
function besideScreens(): HTMLElement {
  let box = document.getElementById('stage-pages')
  if (!box) {
    box = document.createElement('div')
    box.id = 'stage-pages'
    document.querySelector('#win > .app')?.after(box)
  }
  return box
}

/**
 * Страница, в которую проваливаются с плитки: сцена плитки остаётся, название и предмет переезжают наверх, содержимое
 * поднимается снизу (полёт — src/motion/page.ts). Стрелка назад, Esc и возврат фокуса на плитку — здесь.
 * Ставится рядом с окнами приложения (components/hosts.tsx), а не внутрь экрана: экран под страницей гаснет целиком.
 * Состояние страницы живёт в самом экране — `portal`: разметка всё равно уйдёт за его пределы.
 * Главное действие — в `acts` кнопкой `.sp-play`, одна на страницу. Другая вещь в той же странице — другой `key`.
 */
export function StagePage({
  scene,
  icon,
  title,
  line,
  acts,
  tabs,
  onClose,
  label,
  section,
  corner,
  portal,
  follow,
  bare,
  children,
}: {
  scene: Scene | null
  icon?: ReactNode
  title: string
  line?: ReactNode
  acts?: ReactNode
  /** Разделы страницы (Tabs кита): стоят на месте, прокручивается содержимое под ними. */
  tabs?: ReactNode
  onClose: () => void
  label?: string
  section?: string
  /** Правый верхний угол, вровень со стрелкой: кошелёк, «Добавить на сервер». */
  corner?: ReactNode
  portal?: boolean
  /** Внутри плитки со своими записями сцены (useStageItem): рамка на плитке — её арт во всё окно. */
  follow?: boolean
  /** Шапку рисует само содержимое: от общей остаётся только стрелка назад поверх него. */
  bare?: boolean
  children: ReactNode
}) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const [look, setLook] = useState<Scene | null>(null)
  const { top, depth } = usePageScene(look ?? scene)
  const dwell = useRef<(() => void) | null>(null)
  useEffect(() => () => dwell.current?.(), [])
  const eye = (e: { target: EventTarget }) => {
    const key = (e.target as Element).closest<HTMLElement>('[data-stage]')?.dataset.stage
    const next = key ? useStage.getState().items[key]?.scene : null
    if (!next) return
    dwell.current?.()
    dwell.current = after(110, () => setLook(next))
  }
  const head = usePageHead<HTMLDivElement>()

  // Шапка встаёт в кадре нажатия, содержимое React дорисовывает следом кусками.
  const [full, setFull] = useState(false)
  useEffect(() => startTransition(() => setFull(true)), [])

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    root.current?.focus({ preventScroll: true })
    // На главную кнопку — когда страница встала: Enter, которым открыли плитку, иначе тут же нажал бы и «Играть».
    // Содержимое ещё поднимается (слабый ПК начал позже) — ждём: рамка меряет место один раз и осталась бы ниже плитки.
    const settle = () => {
      const body = root.current?.querySelector('.inst-body')
      if (body && isGliding(body)) return void (stop = after(60, settle))
      const main = root.current?.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)')
      if (document.activeElement === root.current) main?.focus({ preventScroll: true })
    }
    let stop = after(320, settle)
    return () => {
      stop()
      prev?.focus?.({ preventScroll: true })
    }
  }, [])

  // Экран под страницей погашен, но остаётся в документе: Tab ходит по кругу внутри страницы.
  const ring = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !root.current) return
    const all = Array.from(root.current.querySelectorAll<HTMLElement>(CAN_FOCUS)).filter((x) => x.getClientRects().length)
    const edge = e.shiftKey ? all[0] : all[all.length - 1]
    if (!all.length || (document.activeElement !== edge && document.activeElement !== root.current)) return
    if (document.activeElement === root.current && !e.shiftKey) return
    e.preventDefault()
    ;(e.shiftKey ? all[all.length - 1] : all[0])!.focus()
  }

  // Esc ловим на спуске: иначе раньше сработает общий, а он без открытого окна уводит в лобби. Открытые поверх окно,
  // картинка и меню внутри страницы закрываются первыми и сами.
  const shut = useRef(onClose)
  shut.current = onClose
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = root.current
      if (e.key !== 'Escape' || !el || document.querySelector('.v8-ov')) return
      // Картинку закроет её просмотрщик; общему Esc это нажатие не отдаём.
      if (document.querySelector('.lightbox')) return e.preventDefault()
      const pages = document.querySelectorAll('.modal-bg.vis')
      if (pages[pages.length - 1] !== el || el.querySelector('[aria-haspopup][aria-expanded="true"]')) return
      e.preventDefault()
      const at = document.activeElement
      // Пустое поле не держит: Esc из него сразу шаг назад.
      if ((at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) && at.type !== 'checkbox' && at.type !== 'radio' && at.value) return at.blur()
      shut.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  const page = (
    <div className={'modal-bg instance-page stage-page open' + (top ? ' vis' : '') + (bare ? ' is-bare' : '')} style={{ zIndex: 380 + depth }} role="dialog" aria-label={label ?? title} ref={root} tabIndex={-1} data-section={section} onKeyDown={ring} onPointerOver={follow ? eye : undefined} onFocus={follow ? eye : undefined}>
      <div className="instance-shell">
        <div className="inst-head" ref={head}>
          <button className="tb-back" data-sound="close" data-track="page_close" aria-label={t('Назад')} onClick={onClose}>
            <Icon id="i-chev-l" />
          </button>
          {corner ? <div className="sp-corner">{corner}</div> : null}
          {bare ? <span className="sp-name">{label ?? title}</span> : (
            <PageHeader back={icon ? <div className="inst-icon">{icon}</div> : null} title={title} line={line}>
              {acts}
            </PageHeader>
          )}
        </div>
        <div className="inst-body">
          {tabs}
          <div className="inst-content">{full ? children : null}</div>
        </div>
      </div>
    </div>
  )
  return portal ? createPortal(page, besideScreens()) : page
}
