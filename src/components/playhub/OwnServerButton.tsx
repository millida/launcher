import { useState } from 'react'
import { createPortal } from 'react-dom'
import { HostPlanPicker } from '../HostPlanPicker'
import { Icon } from '../Icon'
import { Tile } from '../v8/Tile'
import { hasMillidaAccount } from '../../lib/api'
import { showLogin } from '../../lib/session'
import { setScreen } from '../../state/ui'
import { useT } from '../../i18n'
import { useMyServers } from './HubTiles'

/**
 * «Создать свой сервер» в Библиотеке: окно тарифа по центру, фокус в названии, Enter — оплатить, Esc — закрыть.
 * Оплата — прежняя оплата хостинга (HostPlanPicker), ничего своего здесь нет.
 */
export function OwnServerButton() {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="btn sm primary own-server"
        data-track="server_create_own"
        data-sound="open"
        onClick={() => (hasMillidaAccount() ? setOpen(true) : showLogin())}
      >
        <Icon id="i-server" />
        {t('Создать свой сервер')}
      </button>
      {open ? createPortal(<HostPlanPicker mode="create" onClose={() => setOpen(false)} onDone={() => {}} onOpenServer={() => setScreen('hosting')} />, document.body) : null}
    </>
  )
}

/** Та же «Создать свой сервер» плиткой в ряду «Мои сборки» (кит v8): ряд стал TileShelf, кнопке в шапке места нет. */
export function OwnServerTile() {
  const t = useT()
  const [open, setOpen] = useState(false)
  // Сервер уже есть — вход ведёт к нему («Мой сервер» рядом), второй «Создать» не нужен.
  const mine = useMyServers()
  if (mine && mine.length) return null
  return (
    <>
      <Tile
        className="v8-cta"
        title={t('Создать сервер')}
        sub={t('Играй с друзьями')}
        action={t('Создать')}
        art={
          <span className="v8-cta-art">
            <Icon id="i-server" />
          </span>
        }
        track="server_create_own" onClick={() => (hasMillidaAccount() ? setOpen(true) : showLogin())} />
      {open ? createPortal(<HostPlanPicker mode="create" onClose={() => setOpen(false)} onDone={() => {}} onOpenServer={() => setScreen('hosting')} />, document.body) : null}
    </>
  )
}
