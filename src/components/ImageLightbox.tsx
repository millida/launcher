import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { ContextMenu, type ContextItem } from './ContextMenu'
import { backdropClose } from '../lib/dismiss'
import { copyPicture, savePictureAs, type PictureRef } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { copyText } from '../lib/clipboard'
import { showToast } from '../state/ui'
import { openFolderAction } from '../lib/savedFile'
import { t, useT } from '../i18n'
import { glide } from '../motion/play'
import { useLightbox } from './lightboxStore'
import './lightbox.css'

const MIN_SCALE = 1
const MAX_SCALE = 6
const STEP = 1.35

const clamp = (v: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, v))

export async function copyPictureTo(ref: PictureRef) {
  if (!hasTauri()) {
    if (ref.data) return copyDrawn(ref.data)
    const ok = ref.url ? await copyText(ref.url) : false
    showToast(ok ? t('Ссылка на картинку скопирована') : t('Не удалось скопировать'), ok ? 'ok' : 'error')
    return
  }
  try {
    await copyPicture(ref)
    showToast(t('Картинка скопирована'), 'ok')
  } catch (e) {
    showToast('' + e, 'error')
  }
}

/** Без приложения (просмотр в браузере) картинку в буфер кладёт сам браузер. */
async function copyDrawn(data: string) {
  try {
    const blob = await (await fetch('data:image/png;base64,' + data)).blob()
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    showToast(t('Картинка скопирована'), 'ok')
  } catch {
    showToast(t('Не удалось скопировать'), 'error')
  }
}

export async function savePictureTo(ref: PictureRef) {
  if (!hasTauri() && ref.data) {
    const a = document.createElement('a')
    a.href = 'data:image/png;base64,' + ref.data
    a.download = ref.name || 'image.png'
    a.click()
    return
  }
  try {
    const out = await savePictureAs(ref)
    if (out) showToast(t('Сохранено: {path}', { path: out }), 'ok', undefined, openFolderAction(out))
  } catch (e) {
    showToast('' + e, 'error')
  }
}

/// The same three actions wherever a picture is shown: the viewer's toolbar and
/// its right-click menu must not drift apart.
export function pictureMenuItems(ref: PictureRef): ContextItem[] {
  const items: ContextItem[] = [
    { id: 'copy', label: t('Копировать картинку'), icon: 'i-copy', onPick: () => void copyPictureTo(ref) },
  ]
  if (hasTauri()) {
    items.push({
      id: 'save',
      label: t('Сохранить как…'),
      icon: 'i-download',
      onPick: () => void savePictureTo(ref),
    })
  }
  if (ref.url) {
    items.push({
      id: 'link',
      label: t('Копировать ссылку'),
      icon: 'i-link',
      onPick: () => {
        void copyText(ref.url || '').then((ok) =>
          showToast(ok ? t('Ссылка скопирована') : t('Не удалось скопировать'), ok ? 'ok' : 'error'),
        )
      },
    })
  }
  return items
}

export function ImageLightbox() {
  const t = useT()
  const src = useLightbox((s) => s.src)
  const pic = useLightbox((s) => s.ref)
  const close = useLightbox((s) => s.close)
  const turn = useLightbox((s) => s.turn)
  const at = useLightbox((s) => s.at)
  const set = useLightbox((s) => s.set)
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null)

  useEffect(() => {
    setScale(1)
    setPan({ x: 0, y: 0 })
    setMenu(null)
    // Соседние кадры — заранее: листать без пустого экрана.
    for (const i of [at + 1, at - 1]) if (set[i]) new Image().src = set[i].src
  }, [src, at, set])

  // Кадр встаёт на место: из галереи — вырастая, при листании — с той стороны, куда идём.
  const last = useRef(-1)
  useLayoutEffect(() => {
    const el = stage.current
    if (!src || !el) return void (last.current = -1)
    const side = last.current < 0 ? 0 : Math.sign(at - last.current)
    last.current = at
    void glide(el, {}, { from: side ? { x: 48 * side, o: 0 } : { sx: 0.96, sy: 0.96, o: 0 }, ms: 180 })
  }, [src, at])

  const shown = !!src
  useEffect(() => {
    if (!shown) return
    const prev = document.activeElement as HTMLElement | null
    root.current?.focus({ preventScroll: true })
    return () => prev?.focus?.({ preventScroll: true })
  }, [shown])

  useEffect(() => {
    if (!src) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        e.stopPropagation()
        turn(e.key === 'ArrowLeft' ? -1 : 1)
      }
      if (e.key === '+' || e.key === '=') setScale((s) => clamp(s * STEP))
      if (e.key === '-') setScale((s) => clamp(s / STEP))
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'с')) void copyPictureTo(pic)
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'ы')) {
        e.preventDefault()
        void savePictureTo(pic)
      }
    }
    // На спуске: стрелки под просмотром не должны двигать рамку по экрану.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [src, pic, close, turn])

  if (!src) return null

  // Zooming out to the fit size must also drop the pan, otherwise the picture
  // stays parked off-screen with no way to bring it back.
  const zoomTo = (next: number) => {
    const v = clamp(next)
    setScale(v)
    if (v === MIN_SCALE) setPan({ x: 0, y: 0 })
  }

  return (
    <div className="lightbox" ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('На весь экран')} data-section="lightbox" {...backdropClose(close)} onWheel={(e) => zoomTo(scale * (e.deltaY < 0 ? STEP : 1 / STEP))}>
      <button className="lbx-back" aria-label={t('Закрыть (Esc)')} data-sound="close" data-track="close" onClick={close}>
        <Icon id="i-chev-l" />
      </button>
      <div className="lbx-stage" ref={stage}>
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          className={'lbx-img' + (scale > MIN_SCALE ? ' zoomed' : '')}
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}
          onDoubleClick={() => zoomTo(scale > MIN_SCALE ? MIN_SCALE : 2.5)}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setMenu({ x: e.clientX, y: e.clientY })
          }}
          onPointerDown={(e) => {
            if (scale <= MIN_SCALE) return
            drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            setPan({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) })
          }}
          onPointerUp={(e) => {
            drag.current = null
            e.currentTarget.releasePointerCapture(e.pointerId)
          }}
        />
      </div>
      {set.length > 1 ? (
        <>
          <button className="lbx-turn is-prev" aria-label={t('Назад')} data-track="lightbox_prev" disabled={at === 0} onClick={() => turn(-1)}>
            <Icon id="i-chev-l" />
          </button>
          <button className="lbx-turn is-next" aria-label={t('Дальше')} data-track="lightbox_next" disabled={at === set.length - 1} onClick={() => turn(1)}>
            <Icon id="i-chev-r" />
          </button>
        </>
      ) : null}
      <div className="lbx-bar" onClick={(e) => e.stopPropagation()}>
        {set.length > 1 ? (
          <span className="lbx-n">
            {at + 1} / {set.length}
          </span>
        ) : null}
        <button className="lbx-btn" aria-label={t('Отдалить')} disabled={scale <= MIN_SCALE} onClick={() => zoomTo(scale / STEP)}>
          <Icon id="i-minus" />
        </button>
        <span className="lbx-zoom">{Math.round(scale * 100) + '%'}</span>
        <button className="lbx-btn" aria-label={t('Приблизить')} disabled={scale >= MAX_SCALE} onClick={() => zoomTo(scale * STEP)}>
          <Icon id="i-plus" />
        </button>
        <i className="lbx-gap" />
        <button className="lbx-btn" aria-label={t('Копировать картинку (Ctrl+C)')} onClick={() => void copyPictureTo(pic)}>
          <Icon id="i-copy" />
        </button>
        {hasTauri() ? (
          <button className="lbx-btn" aria-label={t('Сохранить как… (Ctrl+S)')} onClick={() => void savePictureTo(pic)}>
            <Icon id="i-download" />
          </button>
        ) : null}
      </div>
      {menu ? <ContextMenu x={menu.x} y={menu.y} items={pictureMenuItems(pic)} onClose={() => setMenu(null)} /> : null}
    </div>
  )
}
