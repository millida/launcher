import { useEffect, useState } from 'react'
import { BrandLogo } from '../components/BrandLogo'
import { LoginMilli } from '../components/ogonek/LoginMilli'
import { Icon } from '../components/Icon'
import { PxIcon } from '../components/PxIcon'
import { LicenceBuyLink, type GameAccountKind } from '../components/AccountChoice'
import { KindPanel } from '../modals/AccountAdd'
import { LangPicker } from '../components/LangPicker'
import { useT } from '../i18n'
import { cancelWebLogin, copyUserCode, copyVerifyLink, startWebLogin, useLogin } from '../state/login'
import { finishFirstRun, useFirstRun } from '../state/firstRun'
import { isGameAccountKind, isMillidaKind, useAccounts } from '../state/accounts'
import { millidaEver } from '../state/onboarding'
import { Head } from '../components/Head'
import { refreshGameNick } from '../state/gameNick'
import { openExt } from '../lib/api'
import { useOfflineEntry, type OfflinePick } from '../lib/offlineEntry'
import { showToast, useUi } from '../state/ui'
import '../styles/17-v8-kit.css'
import '../styles/pixel/login.css'
import { useLoginWhy } from '../state/loginWhy'

const SAFETY_URL = 'https://millida.net/launcher/bezopasnost'

function GameAccountStep() {
  const t = useT()
  const [kind, setKind] = useState<GameAccountKind | null>(null)
  const added = useAccounts((s) => s.list.some((a) => isGameAccountKind(a.kind)))

  useEffect(() => {
    void refreshGameNick()
  }, [])

  useEffect(() => {
    if (added) finishFirstRun()
  }, [added])

  return (
    <div className="login-form lg3-form">
      <BrandLogo />
      <h1>{t('Игровой аккаунт')}</h1>
      <p className="sub">{t('Как будешь играть?')}</p>
      {kind ? (
        <KindPanel kind={kind} onBack={() => setKind(null)} onDone={() => undefined} onSafety={() => openExt(SAFETY_URL)} onSwitch={setKind} />
      ) : (
        <div className="lg3-acts">
          <button className="btn lg primary lg3-main" data-track="first_run_licence" onClick={() => setKind('microsoft')}>
            <PxIcon name="mc-grass" size={24} />
            {t('Лицензия')}
          </button>
          <button className="btn lg secondary lg3-offline" data-track="first_run_offline" onClick={() => setKind('offline')}>
            <b>{t('Офлайн')}</b>
            <span>{t('нет Realms и нет лицензионных серверов')}</span>
          </button>
          <LicenceBuyLink className="lg3-buy" track="first_run" />
        </div>
      )}
    </div>
  )
}

function OfflineEntryBlock() {
  const t = useT()
  const entry = useOfflineEntry()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!entry.allowed) return null
  const nick = typed ?? entry.lastNick

  const play = async (pick: OfflinePick) => {
    if (busy) return
    setBusy(true)
    const refused = await entry.enter(pick)
    setBusy(false)
    if (refused) showToast(refused, 'error')
  }

  return (
    <div className={'lg3-down' + (open ? ' open' : '')}>
      {open ? (
        <>
          {entry.licences.map((a) => (
            <button key={a.id} className="btn md secondary" disabled={busy} data-track="offline_entry_licence" onClick={() => void play({ accountId: a.id })}>
              <PxIcon name="mc-grass" size={18} />
              {a.nick}
            </button>
          ))}
          <div className="input">
            <input
              placeholder={t('Ник в игре (латиница, 3–16)')}
              maxLength={16}
              autoFocus={!entry.licences.length}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={nick}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void play({ nick })
              }}
            />
          </div>
          <button className="btn md primary" disabled={busy} data-track="offline_entry_nick" onClick={() => void play({ nick })}>
            {busy ? t('Проверяем…') : t('Играть')}
          </button>
        </>
      ) : (
        <button className="btn lg secondary" data-track="offline_entry_open" onClick={() => setOpen(true)}>
          {t('Играть без входа')}
        </button>
      )}
    </div>
  )
}

export function Login({ on }: { on: boolean }) {
  const t = useT()
  const login = useLogin()
  const step = useFirstRun((s) => s.open)
  const { why, back } = useLoginWhy()
  const busy = login.webBusy
  // Вход открыли из работающего лаунчера — можно передумать, ничего не теряя.
  const leave = () => {
    if (busy) cancelWebLogin()
    useLoginWhy.setState({ why: null, back: false })
    useUi.getState().setLogged(true)
  }
  useEffect(() => {
    if (!on || !back) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) leave()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  })
  // The row of the account stays when its sign-in is gone: the player is called back by nick, not offered a new account.
  const gone = useAccounts((s) => s.list.find((a) => isMillidaKind(a.kind)))
  const known = !why && (!!gone || millidaEver())

  return (
    <div id="scr-login" className={'lg3' + (on ? ' on' : '')}>
      {/* Своя картинка, а не сцена приложения: вход показывают до того, как запустится остальной лаунчер. */}
      <img className="lg3-bg" src="/scenes/trails.webp" alt="" draggable={false} />
      <i className="lg3-shade" aria-hidden="true" />
      <LangPicker className="lg3-lang" />
      {/* Большой Милли (владелец 06.12, третий круг). */}
      <div className="lg3-art">
        <LoginMilli />
      </div>
      {step ? (
        <GameAccountStep />
      ) : (
        <div className="login-form lg3-form">
          <BrandLogo />
          <h1>{login.webBusy ? t('Код для входа') : known ? t('Войди, твои вещи на месте') : t('Вход в Millida')}</h1>
          {login.webBusy ? null : known ? (
            gone ? (
              <p className="sub lg-who">
                <Head nick={gone.nick} kind={gone.kind} src={gone.avatar} size={32} />
                {gone.nick}
              </p>
            ) : null
          ) : (
            <p className="sub">{why === 'hosting' ? t('Свой сервер') : why === 'party' ? t('Играть с людьми — после входа') : t('Нет аккаунта — создастся при входе')}</p>
          )}
          {login.webBusy ? (
            <>
              <button className="lg3-code" aria-label={t('Скопировать код')} aria-busy={!login.userCode} data-notip disabled={!login.userCode} onClick={() => void copyUserCode()}>
                {(login.userCode || '········').split('').map((c, i) => (c === '-' ? <i key={i} /> : <b key={i}>{login.userCode ? c : ''}</b>))}
              </button>
              {/* Браузер открывается не всегда: адрес для ручного ввода кода обязан быть виден. */}
              <p className="sub">millida.net/auth/launcher</p>
              <div className="lg3-acts">
                {login.userCode ? (
                  <button className="btn lg primary lg3-main" data-autofocus onClick={() => void startWebLogin(true)}>
                    <Icon id="i-ext" flat />
                    {t('Открыть страницу')}
                  </button>
                ) : null}
                {login.userCode ? (
                  <button className="btn lg secondary" onClick={copyVerifyLink}>
                    {t('Копировать ссылку')}
                  </button>
                ) : null}
                <button className="btn lg secondary" onClick={cancelWebLogin}>
                  {t('Отмена')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="lg3-acts">
                <button className="btn lg primary lg3-main" id="webLogin" data-autofocus onClick={() => void startWebLogin()}>
                  <Icon id={why ? 'i-send' : 'i-login'} flat />
                  {why ? t('Войти через Telegram') : known ? t('Войти') : login.webLabel}
                </button>
                {back ? (
                  <button className="btn lg secondary" data-track="login_back" onClick={leave}>
                    {t('Назад')}
                  </button>
                ) : (
                  <OfflineEntryBlock />
                )}
              </div>
              {login.hintShown ? (
                <p className="lg3-hint" id="tgHint">
                  {login.hintText}
                </p>
              ) : null}
            </>
          )}
          <p className="lg3-trust">
            <Icon id="i-shield" />
            {t('Пароль — только на сайте Millida')}
          </p>
        </div>
      )}
    </div>
  )
}
