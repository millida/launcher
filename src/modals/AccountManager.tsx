import { ModalX } from '../components/ModalX'
import { useEffect } from 'react'
import { Icon } from '../components/Icon'
import { Head } from '../components/Head'
import { accKindLabel } from '../lib/format'
import { getMillidaAccount, hasLicenseSession, isMillidaKind, msTokenExpired, useAccounts } from '../state/accounts'
import type { Account } from '../state/accounts'
import { refreshMsAccounts, startMsLogin } from '../state/msLogin'
import { closeModal, openModal, showToast, useUi } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import { signOut } from '../lib/session'
import { backdropClose } from '../lib/dismiss'
import { useT } from '../i18n'
import '../styles/pixel/versions.css'

/**
 * Менеджер аккаунтов (как в Lunar): список Microsoft и офлайн-ников, переключить,
 * добавить, убрать. Открывается из меню аккаунта в шапке.
 */
export function AccountManagerModal() {
  const t = useT()
  const modal = useUi((s) => s.modals.amModal)
  const { list, active, setActive, remove } = useAccounts()

  useEffect(() => {
    if (!modal.open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal('amModal')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [modal.open])

  if (!modal.open) return null
  const close = () => closeModal('amModal')
  const lost = (a: Account) => a.kind === 'microsoft' && (!hasLicenseSession(a) || msTokenExpired(a))

  const choose = (a: Account) => {
    setActive(a.id)
    if (!lost(a)) {
      showToast(t('Активный аккаунт: {nick}', { nick: a.nick }))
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
    // Выход из аккаунта Millida — на экран входа; игровой аккаунт убирается тихо.
    if (isMillidaKind(a.kind) && !getMillidaAccount()) {
      close()
      signOut()
    }
  }

  return (
    <div className={'modal-bg' + (modal.open ? ' open' : '') + (modal.vis ? ' vis' : '')} id="amModal" {...backdropClose(close)}>
      <div className="modal mw-sm vz-am">
        <ModalX onClick={close} />
        <h3>{t('Аккаунты')}</h3>
        <div className="vz-am-list">
          {list.length ? (
            list.map((a) => (
              <div key={a.id} className={'vz-am-row' + (a.id === active ? ' on' : '')}>
                <button type="button" className="vz-am-pick" onClick={() => choose(a)} aria-pressed={a.id === active}>
                  <Head nick={a.nick} kind={a.kind} src={a.avatar} size={40} style={{ flex: 'none', objectFit: 'cover' }} />
                  <span className="vz-am-name">
                    <b>{a.nick}</b>
                    <span>{lost(a) ? t('Войти заново') : accKindLabel(a.kind)}</span>
                  </span>
                  {a.id === active ? <Icon id="i-check" style={{ color: 'var(--m-accent)', flex: 'none' }} /> : null}
                </button>
                <button type="button" className="btn sm ghost vz-am-del" aria-label={t('Выйти из аккаунта')} onClick={() => void drop(a)}>
                  <Icon id="i-trash" />
                </button>
              </div>
            ))
          ) : (
            <div className="vz-am-empty">{t('Пока нет аккаунтов')}</div>
          )}
        </div>
        <div className="vz-am-acts">
          <button type="button" className="btn md ghost" onClick={close}>
            {t('Закрыть')}
          </button>
          <button
            type="button"
            className="btn md primary"
            data-sound="open"
            onClick={() => {
              close()
              openModal('accModal')
            }}
          >
            <Icon id="i-plus" />
            {t('Добавить')}
          </button>
        </div>
      </div>
    </div>
  )
}
