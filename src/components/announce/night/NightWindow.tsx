import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Announcement } from '../../../lib/announce'
import { showLogin } from '../../../lib/session'
import { trackImpression } from '../../../lib/uiTrack'
import { getAccount, getMillidaAccount } from '../../../state/accounts'
import { closeAnnounce } from '../../../state/announce'
import { useHasMillida } from '../../../state/auth'
import { awaitNight, useNightChest } from '../../../state/night'
import { showToast, useUi } from '../../../state/ui'
import { useT } from '../../../i18n'
import { openChestFlow } from '../../daily/ChestOpen'
import { ChestLive } from '../../daily/ChestLive'
import { holdShelfChests } from '../../daily/chestShelf'
import { Icon } from '../../Icon'
import { NightScene } from './scene'
import './night.css'

/** Кадр салюта: на крупной точке 30 в секунду не отличить от 60. */
const FRAME_MS = 33
const calm = () => document.documentElement.classList.contains('m-lite') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function useSalute() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const scene = new NightScene(el)
    const still = calm()
    let raf = 0
    let was = 0
    const ro = new ResizeObserver(() => {
      scene.resize(el.clientWidth, el.clientHeight)
      if (still) scene.still()
    })
    ro.observe(el)
    scene.resize(el.clientWidth, el.clientHeight)
    if (still) scene.still()
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (now - was < FRAME_MS) return
      scene.frame(Math.min(0.1, was ? (now - was) / 1000 : 0))
      was = now
    }
    if (!still) raf = requestAnimationFrame(tick)
    return () => (cancelAnimationFrame(raf), ro.disconnect())
  }, [])
  return ref
}

/** Сундук стоит на снегу и не залезает на кнопку в низком окне. */
const chestSize = () => Math.round(Math.max(150, Math.min(320, window.innerHeight * 0.36)))
function useChestSize(): number {
  const [size, set] = useState(chestSize)
  useEffect(() => {
    const on = () => set(chestSize())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

/** Новогодняя ночь на весь экран: салют, имя игрока, сундук, «Забрать» и крестик. Закрыл — сундук ждёт в «Моих вещах». */
export function NightWindow({ a }: { a: Announcement }) {
  const t = useT()
  const sky = useSalute()
  const size = useChestSize()
  const signed = useHasMillida()
  const chest = useNightChest()
  const [asked, setAsked] = useState(false)
  const main = useRef<HTMLButtonElement>(null)
  const nick = (getMillidaAccount() ?? getAccount())?.nick
  const later = () => {
    closeAnnounce()
    // В лобби встаёт плашка с сундуком, в магазине он виден сам.
    if (signed && !['play', 'rubies'].includes(useUi.getState().screen)) showToast(t('Сундук ждёт в магазине'))
  }
  // Сундуки витрины под окном замирают: иначе своему не хватает места среди живых.
  useEffect(() => holdShelfChests(), [])
  useEffect(() => {
    trackImpression('announce', [a.id])
    main.current?.focus({ preventScroll: true })
  }, [a.id])
  // Нажал раньше, чем служба положила сундук: ждём здесь же, открывается сам.
  useEffect(() => (asked && !chest ? awaitNight(later) : undefined), [asked, !chest])
  useEffect(() => {
    if (!asked || !chest) return
    closeAnnounce()
    openChestFlow([chest])
  }, [asked, chest])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      later()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  return createPortal(
    <div className="ann nyn" role="dialog" aria-modal="true" aria-labelledby="nyn-t" data-section="announce" data-id={a.id}>
      <canvas ref={sky} className="nyn-sky" aria-hidden="true" />
      <h1 id="nyn-t">{signed && nick ? t('С Новым годом, {nick}!', { nick }) : t('С Новым годом!')}</h1>
      <div className="nyn-give">
        <span className="nyn-chest" aria-hidden="true">
          <ChestLive ready size={size} theme="newyear" inScene />
        </span>
        <button ref={main} type="button" className="btn lg primary" disabled={asked} data-track="announce_go" data-id={a.id} onClick={() => (signed ? setAsked(true) : showLogin())}>
          {asked ? t('Сундук в пути') : signed ? t('Забрать') : t('Войти и забрать')}
        </button>
      </div>
      <button type="button" className="ann-x" aria-label={t('Закрыть')} data-track="announce_close" data-id={a.id} onClick={later}>
        <Icon id="i-x" />
      </button>
    </div>,
    document.body,
  )
}
