import { Icon } from '../components/Icon'
import { SkinBody } from '../components/SkinBody'
import { skinUrl } from '../components/friends/StageFriend'
import { versionScene } from '../lib/sceneArt'
import { StagePage } from '../stage/StagePage'
import { accKindLabel } from '../lib/format'
import { getMillidaAccount, hasLicenseSession, msTokenExpired, useAccounts } from '../state/accounts'
import { players } from '../state/playAs'
import type { Account } from '../state/accounts'
import { hasMillidaSession } from '../lib/secure'
import { refreshMsAccounts, startMsLogin } from '../state/msLogin'
import { closeModal, openModal, showToast, useUi } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import { openOwnProfile } from '../state/profileView'
import { signOut } from '../lib/session'
import { useT } from '../i18n'
import { PxIcon } from '../components/PxIcon'
import { markPlayed, movePin, orderAccounts, togglePin, useAccountOrder } from '../state/accountOrder'
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointer, type ReactNode } from 'react'
import { useRail } from '../components/daily/useRail'
import './account-stage.css'

/** До пяти — крупные фигуры в центре; больше — ряд листается. С девяти появляется поиск. */
const WIDE = 5
const SEARCH_FROM = 9

/** Ряд листается колесом, перетаскиванием и стрелками по краям; ставится вместе с окном, иначе ленте не за что взяться. */
function Rail({ focus, children }: { focus: string; children: ReactNode }) {
  const t = useT()
  const { ref, edge, page } = useRail(focus, 3 * 170)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const turn = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', turn, { passive: false })
    return () => el.removeEventListener('wheel', turn)
  }, [])
  return (
    <div className="am-rail">
      {edge.l ? (
        <button type="button" className="am-arrow is-l" data-sound="nav" aria-label={t('Назад')} onClick={() => page(-1)}>
          <Icon id="i-chev-l" />
        </button>
      ) : null}
      <div className="am-row" ref={ref}>
        {children}
      </div>
      {edge.r ? (
        <button type="button" className="am-arrow is-r" data-sound="nav" aria-label={t('Далее')} onClick={() => page(1)}>
          <Icon id="i-chev-r" />
        </button>
      ) : null}
    </div>
  )
}

/**
 * «Кто играет?»: игроки во весь рост в ряд, нажал — играешь за него. Добавить — последней плиткой, убрать — под плиткой.
 * Играют офлайн-ником или лицензией; аккаунта Millida в ряду нет, выход из него — кнопкой внизу (владелец 26.12.2026).
 * Открывается из меню аккаунта в шапке.
 */
export function AccountManagerModal() {
  const t = useT()
  const modal = useUi((s) => s.modals.amModal)
  const { list: all, active, setActive, remove } = useAccounts()
  const list = useMemo(() => players(all), [all])
  const order = useAccountOrder()
  const [query, setQuery] = useState('')
  const many = list.length > WIDE
  const canReorder = list.length > 1
  // Последние игравшие меняются от самого выбора, поэтому порядок берём при открытии: ряд не прыгает под рукой.
  const used = useMemo(() => useAccountOrder.getState().used, [modal.open])
  const row = many || order.pins.length ? orderAccounts(list, { pins: order.pins, used }) : list
  const want = query.trim().toLowerCase()
  const shown = many && want ? row.filter((a) => a.nick.toLowerCase().includes(want)) : row

  const close = () => closeModal('amModal')
  const lost = (a: Account) => a.kind === 'microsoft' && (!hasLicenseSession(a) || msTokenExpired(a))

  const choose = (a: Account) => {
    setActive(a.id)
    markPlayed(a.id)
    if (!lost(a)) {
      showToast(t('Активный аккаунт: {nick}', { nick: a.nick }))
      close()
      return
    }
    showToast(t('Проверяем лицензию Microsoft…'))
    void refreshMsAccounts(true).then(() => {
      const now = useAccounts.getState().list.find((x) => x.id === a.id)
      if (now && !lost(now)) {
        showToast(t('Активный аккаунт: {nick}', { nick: a.nick }))
        return
      }
      showToast(t('Вход по лицензии слетел — подтверди аккаунт Microsoft заново'), 'error')
      void startMsLogin()
    })
  }

  const drop = async (a: Account) => {
    if (!(await uiConfirm(t('Выйти из аккаунта «{nick}»?', { nick: a.nick }), { confirmLabel: t('Выйти') }))) return
    remove(a.id)
  }

  const millida = getMillidaAccount()
  const signedIn = !!millida || hasMillidaSession()
  const leave = async () => {
    if (!(await uiConfirm(t('Выйти из аккаунта «{nick}»?', { nick: 'Millida' }), { confirmLabel: t('Выйти') }))) return
    close()
    signOut()
  }

  // Цифры 1–9 выбирают игрока, стрелки ведёт общий выбор плиток (motion/focus).
  const pick = useRef<(n: number) => void>(() => {})
  pick.current = (n) => {
    const a = shown[n - 1]
    if (a) choose(a)
  }
  useEffect(() => {
    if (!modal.open) return setQuery('')
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return
      if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) return
      if (document.querySelector('.modal-overlay.vis, .overlay.vis')) return
      pick.current(Number(e.key))
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [modal.open])

  // Переставляют за звёздочку закрепления: сам ряд под рукой листается. Просто нажал — закрепил или открепил.
  const drag = useRef<{ id: string; x: number; y: number; cell: HTMLElement; on: boolean } | null>(null)
  const grab = (e: RPointer<HTMLButtonElement>, id: string) => {
    e.stopPropagation()
    const cell = e.currentTarget.closest<HTMLElement>('.am-cell')
    if (e.button !== 0 || !cell) return
    drag.current = { id, x: e.clientX, y: e.clientY, cell, on: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const pull = (e: RPointer<HTMLButtonElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = many ? 0 : e.clientY - d.y
    if (!d.on && Math.hypot(dx, dy) < 8) return
    d.on = true
    d.cell.classList.add('is-drag')
    d.cell.style.translate = `${dx}px ${dy}px`
  }
  const release = (e: RPointer<HTMLButtonElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    d.cell.classList.remove('is-drag')
    d.cell.style.translate = ''
    if (e.type === 'pointercancel') return
    if (!d.on) return togglePin(d.id)
    const cells = [...(d.cell.parentElement?.querySelectorAll<HTMLElement>('.am-cell[data-id]') ?? [])].filter((c) => c !== d.cell)
    movePin(
      d.id,
      cells.filter((c) => {
        const r = c.getBoundingClientRect()
        const leftOfPointer = r.left + r.width / 2 < e.clientX
        return many ? leftOfPointer : r.bottom <= e.clientY || (r.top <= e.clientY && leftOfPointer)
      }).length,
    )
  }

  if (!modal.open) return null
  const cells = shown.map((a, i) => (
          <div
            key={a.id}
            data-id={a.id}
            className={'am-cell' + (a.id === active ? ' on' : '')}
          >
            <button type="button" className="am-acc" data-tile data-sound="nav" data-track="account_pick" data-autofocus={a.id === active ? '' : undefined} aria-pressed={a.id === active} onClick={() => choose(a)}>
              <span className="am-fig">
                <SkinBody url={skinUrl(a.nick)} height={many ? 190 : 230} yaw={-0.35} />
              </span>
              <b>{a.nick}</b>
              <small className={lost(a) ? 'bad' : undefined}>{lost(a) ? t('Войти заново') : accKindLabel(a.kind)}</small>
              {a.id === active ? (
                <span className="am-on" aria-hidden="true">
                  <Icon id="i-check" />
                </span>
              ) : null}
              {many && i < 9 ? <span className="am-key" aria-hidden="true">{i + 1}</span> : null}
            </button>
            {canReorder ? (
              <button type="button" className={'am-pin' + (order.pins.includes(a.id) ? ' on' : '')} data-track="account_pin" aria-pressed={order.pins.includes(a.id)} aria-label={(order.pins.includes(a.id) ? t('Открепить') : t('Закрепить')) + ' ' + a.nick} title={order.pins.includes(a.id) ? t('Открепить') : t('Закрепить')} onPointerDown={(e) => grab(e, a.id)} onPointerMove={pull} onPointerUp={release} onPointerCancel={release} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && togglePin(a.id)}>
                <PxIcon name="star" size={24} />
              </button>
            ) : null}
            <button type="button" className="btn sm ghost" aria-label={t('Выйти из аккаунта') + ' ' + a.nick} onClick={() => void drop(a)}>
              <Icon id="i-logout" /> {t('Выйти')}
            </button>
          </div>
        ))

  return (
    <StagePage
      scene={versionScene('26.1.2')}
      title={t('Кто играет?')}
      label={t('Аккаунты')}
      onClose={close}
      section="accounts"
      acts={
        <>
          {signedIn ? (
            <button type="button" className="btn lg secondary" onClick={() => void leave()}>
              <Icon id="i-logout" flat /> {t('Выйти из аккаунта {name}', { name: 'Millida' })}
            </button>
          ) : null}
          {millida ? (
            <button
              type="button"
              className="btn lg secondary"
              data-track="account_profile"
              onClick={() => {
                close()
                openOwnProfile()
              }}
            >
              <Icon id="i-user" flat /> {t('Профиль')}
            </button>
          ) : null}
        </>
      }
    >
      {list.length >= SEARCH_FROM ? (
        <div className="input am-find">
          <Icon id="i-search" />
          <input value={query} spellCheck={false} placeholder={t('Поиск по нику')} aria-label={t('Поиск по нику')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && shown[0] && choose(shown[0])} />
        </div>
      ) : null}
      <div className={many ? 'am-many' : 'am-few'}>
        {many ? <Rail focus={shown.length + want}>{cells}</Rail> : <div className="am-row">{cells}</div>}
        <div className="am-cell am-new">
          <button
            type="button"
            className="am-acc am-add"
            data-tile
            data-sound="open"
            data-track="account_add_open"
            onClick={() => openModal('accModal')}
          >
            <span className="am-fig">
              <Icon id="i-plus" />
            </span>
            <b>{t('Добавить')}</b>
          </button>
        </div>
      </div>
    </StagePage>
  )
}
