import { Icon } from '../components/Icon'
import { SkinBody } from '../components/SkinBody'
import { skinUrl } from '../components/friends/StageFriend'
import { versionScene } from '../lib/sceneArt'
import { StagePage } from '../stage/StagePage'
import { accKindLabel } from '../lib/format'
import { getMillidaAccount, hasLicenseSession, isMillidaKind, msTokenExpired, needsMillidaExit, useAccounts } from '../state/accounts'
import type { Account } from '../state/accounts'
import { hasMillidaSession } from '../lib/secure'
import { refreshMsAccounts, startMsLogin } from '../state/msLogin'
import { closeModal, openModal, showToast, useUi } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import { openOwnProfile } from '../state/profileView'
import { signOut } from '../lib/session'
import { useT } from '../i18n'
import './account-stage.css'

/**
 * «Кто играет?»: игроки во весь рост в ряд, нажал — играешь за него. Добавить — последней плиткой, выйти — под плиткой.
 * Открывается из меню аккаунта в шапке.
 */
export function AccountManagerModal() {
  const t = useT()
  const modal = useUi((s) => s.modals.amModal)
  const { list, active, setActive, remove } = useAccounts()

  if (!modal.open) return null
  const close = () => closeModal('amModal')
  const lost = (a: Account) => a.kind === 'microsoft' && (!hasLicenseSession(a) || msTokenExpired(a))

  const choose = (a: Account) => {
    setActive(a.id)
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
    // Выход из аккаунта Millida — на экран входа; игровой аккаунт убирается тихо.
    if (isMillidaKind(a.kind) && !getMillidaAccount()) {
      close()
      signOut()
    }
  }

  // Сессия Millida жива, а строки аккаунта в списке нет: без этой кнопки из неё было не выйти.
  const stray = needsMillidaExit(list, hasMillidaSession())
  const leave = async () => {
    if (!(await uiConfirm(t('Выйти из аккаунта «{nick}»?', { nick: 'Millida' }), { confirmLabel: t('Выйти') }))) return
    if (!needsMillidaExit(useAccounts.getState().list, hasMillidaSession())) return
    close()
    signOut()
  }

  return (
    <StagePage
      scene={versionScene('26.1.2')}
      title={t('Кто играет?')}
      label={t('Аккаунты')}
      onClose={close}
      section="accounts"
      acts={
        <>
          {stray ? (
            <button type="button" className="btn lg secondary" onClick={() => void leave()}>
              <Icon id="i-logout" flat /> {t('Выйти из аккаунта {name}', { name: 'Millida' })}
            </button>
          ) : null}
          {getMillidaAccount() ? (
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
      <div className="am-row">
        {list.map((a) => (
          <div key={a.id} className={'am-cell' + (a.id === active ? ' on' : '')}>
            <button type="button" className="am-acc" data-tile data-sound="nav" data-track="account_pick" data-autofocus={a.id === active ? '' : undefined} aria-pressed={a.id === active} onClick={() => choose(a)}>
              <span className="am-fig">
                <SkinBody url={skinUrl(a.nick)} height={230} yaw={-0.35} />
              </span>
              <b>{a.nick}</b>
              <small className={lost(a) ? 'bad' : undefined}>{lost(a) ? t('Войти заново') : accKindLabel(a.kind)}</small>
              {a.id === active ? (
                <span className="am-on" aria-hidden="true">
                  <Icon id="i-check" />
                </span>
              ) : null}
            </button>
            <button type="button" className="btn sm ghost" aria-label={t('Выйти из аккаунта') + ' ' + a.nick} onClick={() => void drop(a)}>
              <Icon id="i-logout" /> {t('Выйти')}
            </button>
          </div>
        ))}
        <div className="am-cell">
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
