import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Announcement } from '../../lib/announce'
import { openExt } from '../../lib/api'
import { openShopAt } from '../../lib/openShopAt'
import { trackImpression } from '../../lib/uiTrack'
import { closeAnnounce } from '../../state/announce'
import { setScreen, useUi } from '../../state/ui'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import './announce.css'

type Screen = Parameters<typeof setScreen>[0]
/** Куда ведёт кнопка: раздел магазина (`shop-cases`), экран (`servers`) или страница Millida. */
function goTo(go: string) {
  if (!go) return
  if (go.startsWith('https://')) return void openExt(go)
  if (go === 'shop') return void setScreen('rubies')
  if (go.startsWith('shop-')) return void openShopAt(go)
  if (go === 'settings') return void useUi.getState().openSettings('game')
  setScreen(go as Screen)
}

/** Картинка, строка, кнопка и крестик. Закрыл — больше не покажем. */
export function AnnounceWindow({ a }: { a: Announcement }) {
  const t = useT()
  const [bad, setBad] = useState(false)
  const main = useRef<HTMLButtonElement>(null)
  const close = (go = '') => {
    closeAnnounce()
    goTo(go)
  }
  useEffect(() => {
    trackImpression('announce', [a.id])
    main.current?.focus({ preventScroll: true })
  }, [a.id])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  return createPortal(
    <div className="ann" role="dialog" aria-modal="true" aria-labelledby="ann-t" data-section="announce" data-id={a.id}>
      <div className={'ann-box' + (a.art && !bad ? '' : ' no-art')}>
        {a.art && !bad ? <img className="ann-art" src={a.art} alt="" draggable={false} onError={() => setBad(true)} /> : null}
        <div className="ann-say">
          <h2 id="ann-t">{a.title}</h2>
          {a.text ? <p>{a.text}</p> : null}
          <button ref={main} type="button" className="btn lg primary" data-track="announce_go" data-id={a.id} onClick={() => close(a.go)}>
            {a.button || t('Понятно')}
          </button>
        </div>
        <button type="button" className="ann-x" aria-label={t('Закрыть')} data-track="announce_close" data-id={a.id} onClick={() => close()}>
          <Icon id="i-x" />
        </button>
        <span className="mk-px-ring" aria-hidden="true" />
      </div>
    </div>,
    document.body,
  )
}
