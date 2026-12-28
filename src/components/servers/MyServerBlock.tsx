import { useState } from 'react'
import { createPortal } from 'react-dom'
import { HostPlanPicker } from '../HostPlanPicker'
import { Icon } from '../Icon'
import { useMyServers } from '../playhub/HubTiles'
import { hasMillidaAccount } from '../../lib/api'
import { showLogin } from '../../lib/session'
import { quickJoin } from '../../lib/joinServer'
import { fmtN } from '../../lib/format'
import { setScreen } from '../../state/ui'
import { useT } from '../../i18n'

/** «Твой сервер»: свой сервер на хостинге Millida с входом и управлением; нет сервера — компактное «Создать». */
export function MyServerBlock() {
  const t = useT()
  const mine = useMyServers()
  const [open, setOpen] = useState(false)
  const account = hasMillidaAccount()
  if (account && mine === null) return null
  const list = (mine || []).slice(0, 2)
  const picker = open ? createPortal(<HostPlanPicker mode="create" onClose={() => setOpen(false)} onDone={() => {}} onOpenServer={() => setScreen('hosting')} />, document.body) : null
  if (!list.length)
    return (
      <section className="card svx-mine" data-section="servers" data-src="servers_mine_create">
        <span className="svx-promo-ic">
          <Icon id="i-server" />
        </span>
        <div className="svx-promo-t">
          <h2>{t('Твой сервер')}</h2>
        </div>
        <button className="btn md primary" data-sound="open" data-track="server_create_own" onClick={() => (account ? setOpen(true) : showLogin())}>
          <Icon id="i-plus" />
          {t('Создать свой сервер')}
        </button>
        {picker}
      </section>
    )
  return (
    <>
      {list.map((s) => {
        const run = s.status === 'RUNNING'
        const name = s.name || t('Мой сервер')
        return (
          <section key={s.id} className="card svx-mine" data-section="servers" data-src="servers_mine_own">
            <span className="svx-promo-ic">
              <Icon id="i-server" />
            </span>
            <div className="svx-promo-t">
              <h2>{name}</h2>
              <span className={'svx-mine-st' + (run ? ' on' : '')}>
                <i />
                {run ? t('{n} онлайн', { n: fmtN(s.playersOnline ?? 0) }) : t('Выключен')}
                {s.version ? ' · ' + s.version : ''}
              </span>
            </div>
            <button className="btn md secondary" data-sound="nav" data-track="server_own_manage" onClick={() => setScreen('hosting')}>
              <Icon id="i-settings" />
              {t('Управление')}
            </button>
            {s.address ? (
              <button className="btn md primary" data-sound="open" data-track="server_own_play" onClick={() => void quickJoin(s.address!, name, false, s.version ? [s.version] : undefined).catch(() => {})}>
                <Icon id="i-play" />
                {t('Играть')}
              </button>
            ) : null}
          </section>
        )
      })}
    </>
  )
}
