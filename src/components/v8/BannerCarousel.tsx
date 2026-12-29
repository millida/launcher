import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import '../../styles/22-banner-carousel.css'

export interface BannerCarouselSlide {
  id: string
  title: ReactNode
  /** Одна короткая строка-объяснение под заголовком: что это (владелец 16.12 02:31). */
  line?: ReactNode
  /** Подпись единственной кнопки (1–2 слова). */
  cta: string
  onClick?: () => void
  /** Вместо onClick — обычная ссылка. */
  href?: string
  /** Картинка на всю площадь слайда. */
  image?: string
  /** Если картинка не одна (наложенные слои, готовая обложка) — свой узел вместо image. */
  art?: ReactNode
  /** object-position картинки: куда смотрит кадр, чтобы лицо героя не уходило под полосу. */
  focus?: string
  /** С какой стороны полоса с текстом (по умолчанию слева); метки и точки уходят в противоположные углы. */
  side?: 'left' | 'right'
  /** Маленькая метка в углу («Хостинг», «Новое»). */
  tag?: string
  /** Цвет подложки; без него — из картинки (как у плиток серверов). */
  tone?: string
  /** Для аналитики: data-kind. */
  kind?: string
}

export interface BannerCarouselProps {
  slides: BannerCarouselSlide[]
  /** Сколько клеток сетки занимает (по умолчанию 2). */
  span?: 1 | 2
  /** Период автолистания, мс (по умолчанию 6000; 0 — без автолистания). */
  autoMs?: number
  /** Откуда клик: data-src и data-section="<track>_banner". */
  track?: string
  className?: string
}

const DUR = 520
const BG = 0.35 // фон едет медленнее слайда
const FG = 0.15 // текст — быстрее
const ease = (x: number) => 1 - Math.pow(1 - x, 3)
const mod = (a: number, n: number) => ((a % n) + n) % n
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('m-lite')

/**
 * Баннер-карусель: плавный сдвиг с параллаксом (фон медленнее текста), прерываемый: новое нажатие стартует от текущего положения.
 * Автолистание, полоска прогресса под точками, пауза под курсором, свайп мышью/пальцем/трекпадом, стрелки при наведении.
 * Положение — одно дробное число pos; слайды считаются от него (кольцом), двигаются только transform.
 */
export function BannerCarousel({ slides, span = 2, autoMs = 6000, track = 'banner', className }: BannerCarouselProps) {
  const t = useT()
  const n0 = slides.length
  // из двух слайдов кольцо не собрать — показываем каждый дважды
  const items = n0 === 2 ? [...slides, ...slides] : slides
  const n = items.length
  const root = useRef<HTMLDivElement>(null)
  const els = useRef<Array<HTMLElement | null>>([])
  const pos = useRef(0)
  const tgt = useRef(0)
  const raf = useRef(0)
  const [cur, setCur] = useState(0)
  const [hold, setHold] = useState(false)
  // квадратные обложки: узкая картинка встаёт по центру на размытую копию себя, без растягивания
  const [fit, setFit] = useState<Record<string, boolean>>({})
  const [tint, setTint] = useState<Record<string, { tone: string; btn: string; ink: string }>>({})
  const drag = useRef<{ x: number; p0: number; id: number; on: boolean } | null>(null)
  const moved = useRef(false)
  const wheelAt = useRef(0)

  const render = useCallback(() => {
    const p = pos.current
    const flat = still()
    els.current.forEach((el, k) => {
      if (!el) return
      let d = mod(k - p, n)
      if (d > n / 2) d -= n
      el.style.transform = `translate3d(${(d * 100).toFixed(2)}%,0,0)`
      el.style.visibility = Math.abs(d) >= 1 ? 'hidden' : 'visible'
      const bg = el.firstElementChild as HTMLElement | null
      const fg = el.lastElementChild as HTMLElement | null
      if (bg) bg.style.transform = flat ? '' : `translate3d(${(-d * BG * 100).toFixed(2)}%,0,0)`
      if (fg) fg.style.transform = flat ? '' : `translate3d(${(d * FG * 100).toFixed(2)}%,0,0)`
    })
  }, [n])

  const animateTo = useCallback(
    (target: number) => {
      tgt.current = target
      setCur(mod(Math.round(target), n))
      cancelAnimationFrame(raf.current)
      if (still()) {
        pos.current = target
        render()
        return
      }
      const from = pos.current // с текущего места, а не с начала
      const t0 = performance.now()
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / DUR)
        pos.current = from + (target - from) * ease(k)
        render()
        if (k < 1) raf.current = requestAnimationFrame(step)
      }
      raf.current = requestAnimationFrame(step)
    },
    [n, render],
  )
  const go = (d: number) => animateTo(Math.round(tgt.current) + d)

  useEffect(() => {
    render()
    return () => cancelAnimationFrame(raf.current)
  }, [render])

  // цвет подложки из картинки слайда: тем же разбором, что у плиток серверов (модуль грузится лениво)
  const sig = slides.map((s) => s.id + (s.image || '')).join('|')
  useEffect(() => {
    let dead = false
    const id = window.setTimeout(() => {
      slides.forEach((s, k) => {
        if (s.tone) return
        const im = els.current[k]?.querySelector('img')
        const src = s.image || im?.currentSrc || im?.src
        if (!src) return
        void import('../../lib/tileGlow').then((m) => m.tintOf(src)).then((c) => c && !dead && setTint((v) => ({ ...v, [s.id]: c })))
      })
    }, 400)
    return () => {
      dead = true
      clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])

  if (!n) return null
  const auto = n > 1 && autoMs > 0 && !still()
  return (
    <div
      ref={root}
      className={'bc' + (className ? ' ' + className : '')}
      data-span={span}
      data-hold={hold ? '' : undefined}
      role="group"
      aria-roledescription="carousel"
      data-section={track + '_banner'}
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocus={(e) => (e.target as HTMLElement).matches(':focus-visible') && setHold(true)}
      onBlur={() => setHold(false)}
      onPointerDown={(e) => {
        if (n < 2 || (e.target as HTMLElement).closest('.bc-arrow, .bc-dots')) return
        cancelAnimationFrame(raf.current)
        drag.current = { x: e.clientX, p0: pos.current, id: e.pointerId, on: false }
        moved.current = false
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.x
        if (!d.on && Math.abs(dx) > 8) {
          d.on = true
          moved.current = true
          root.current?.setPointerCapture?.(d.id)
          root.current?.setAttribute('data-drag', '')
        }
        if (d.on) {
          pos.current = d.p0 - dx / (root.current?.clientWidth || 1)
          render()
        }
      }}
      onPointerUp={(e) => {
        const d = drag.current
        drag.current = null
        root.current?.removeAttribute('data-drag')
        if (!d) return
        const dx = e.clientX - d.x
        if (!d.on) return
        const w = root.current?.clientWidth || 1
        animateTo(Math.round(d.p0) + (Math.abs(dx) > Math.min(60, w * 0.12) ? (dx < 0 ? 1 : -1) : 0))
      }}
      onPointerCancel={() => {
        const d = drag.current
        drag.current = null
        root.current?.removeAttribute('data-drag')
        if (d?.on) animateTo(Math.round(d.p0))
      }}
      onWheel={(e) => {
        if (Math.abs(e.deltaX) < 24 || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return
        const now = performance.now()
        if (now - wheelAt.current < 450) return
        wheelAt.current = now
        go(e.deltaX > 0 ? 1 : -1)
      }}
    >
      {items.map((s, k) => {
        const c = tint[s.id]
        const Tag = s.href ? 'a' : 'button'
        const open = (e: React.MouseEvent) => {
          if (moved.current) {
            e.stopPropagation()
            e.preventDefault()
            moved.current = false
          }
        }
        return (
          <Tag
            key={s.id + (k >= n0 ? '-b' : '')}
            ref={(el: HTMLElement | null) => {
              els.current[k] = el
            }}
            {...(s.href ? { href: s.href, target: '_blank', rel: 'noreferrer' } : { type: 'button' as const })}
            className="bc-slide"
            data-side={s.side || 'left'}
            data-on={k === cur ? '' : undefined}
            tabIndex={k === cur ? 0 : -1}
            aria-hidden={k === cur ? undefined : true}
            data-sound="nav"
            data-kind={s.kind}
            data-id={s.id}
            data-pos={k % Math.max(1, n0)}
            data-src={track}
            style={{ '--bc-tone': s.tone || c?.tone, '--bc-btn': c?.btn, '--bc-ink': c?.ink, '--bc-focus': s.focus || '50% 30%' } as React.CSSProperties}
            onClickCapture={open}
            onClick={s.onClick}
          >
            <span className="bc-bg">
              <span className="bc-art" data-fit={fit[s.id] ? '' : undefined}>
                {!s.art && s.image && fit[s.id] ? <img className="bc-back" src={s.image} alt="" draggable={false} decoding="async" /> : null}
                {s.art ??
                  (s.image ? (
                    <img
                      src={s.image}
                      alt=""
                      draggable={false}
                      decoding="async"
                      onLoad={(e) => {
                        const im = e.currentTarget
                        if (im.naturalWidth / Math.max(1, im.naturalHeight) < 1.5) setFit((v) => (v[s.id] ? v : { ...v, [s.id]: true }))
                      }}
                    />
                  ) : null)}
              </span>
              {s.tag ? <span className="bc-tag">{s.tag}</span> : null}
            </span>
            <span className="bc-fg">
              <span className="bc-bar">
                <span className="bc-txt">
                  <b>{s.title}</b>
                  {s.line ? <span className="bc-line">{s.line}</span> : null}
                </span>
                <span className="bc-cta">{s.cta}</span>
              </span>
            </span>
          </Tag>
        )
      })}
      {n0 > 1 ? (
        <>
          <button type="button" className="bc-arrow prev" aria-label={t('Назад')} data-sound="nav" onClick={() => go(-1)}>
            <Icon id="i-chev-l" />
          </button>
          <button type="button" className="bc-arrow next" aria-label={t('Далее')} data-sound="nav" onClick={() => go(1)}>
            <Icon id="i-chev-r" />
          </button>
          <span className="bc-dots">
            <span className="bc-dots-row">
              {slides.map((s, k) => (
                <button
                  key={s.id}
                  type="button"
                  className={k === cur % n0 ? 'on' : ''}
                  aria-label={String(k + 1)}
                  aria-current={k === cur % n0 ? 'true' : undefined}
                  onClick={() => animateTo(Math.round(tgt.current) + mod(k - cur, n0))}
                />
              ))}
            </span>
            {auto ? <i key={cur + ':' + n} className="bc-prog" style={{ animationDuration: autoMs + 'ms' }} onAnimationEnd={() => go(1)} /> : null}
          </span>
        </>
      ) : null}
      <span className="mk-px-ring" aria-hidden="true" />
    </div>
  )
}
