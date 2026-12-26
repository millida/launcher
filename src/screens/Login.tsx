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
import { PixelField } from '../components/lobby/PixelField'
import { useOfflineEntry, type OfflinePick } from '../lib/offlineEntry'
import { showToast, useUi } from '../state/ui'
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
    <div className="login-form lg2-card">
      <LangPicker className="lg2-lang" />
      <BrandLogo />
      <h1>{t('Игровой аккаунт')}</h1>
      <p className="sub">{t('Как будешь играть?')}</p>
      {kind ? (
        <KindPanel kind={kind} onBack={() => setKind(null)} onDone={() => undefined} onSafety={() => openExt(SAFETY_URL)} onSwitch={setKind} />
      ) : (
        <>
          <button className="btn lg primary lg2-main" data-track="first_run_licence" onClick={() => setKind('microsoft')}>
            <PxIcon name="mc-grass" size={24} />
            {t('Лицензия')}
          </button>
          <button className="btn md secondary lg2-guest lg2-offline" data-track="first_run_offline" onClick={() => setKind('offline')}>
            <b>{t('Офлайн')}</b>
            <span>{t('нет Realms и нет лицензионных серверов')}</span>
          </button>
          <LicenceBuyLink className="lg2-buy" track="first_run" />
        </>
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
    <div className="lg2-down">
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
              aria-label={t('Ник в игре (латиница, 3–16)')}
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
        <button className="btn md secondary" data-track="offline_entry_open" onClick={() => setOpen(true)}>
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
  const why = useLoginWhy((s) => s.why)
  // The row of the account stays when its sign-in is gone: the player is called back by nick, not offered a new account.
  const gone = useAccounts((s) => s.list.find((a) => isMillidaKind(a.kind)))
  const back = !why && (!!gone || millidaEver())

  return (
    <div id="scr-login" className={'lg2' + (on ? ' on' : '')}>
      {/* Сцена лобби фоном (правка владельца 23.09.2026: экраны входа были
          в старом UI со старыми персонажами). */}
      <PixelField on={on} />
      <div className="login-wrap lg2-wrap">
        {step ? (
          <GameAccountStep />
        ) : (
        <div className="login-form lg2-card">
          <LangPicker className="lg2-lang" />
          <BrandLogo />
          <h1>{back ? t('Войди, твои вещи на месте') : t('Вход в Millida')}</h1>
          {/* Одна строка вместо абзаца: остальное показывает сам поток входа —
              код, «Открыть страницу», «Копировать ссылку» (аудит 22.09.2026). */}
          {back ? (
            gone ? (
              <p className="sub lg-who">
                <Head nick={gone.nick} kind={gone.kind} src={gone.avatar} size={32} />
                {gone.nick}
              </p>
            ) : null
          ) : (
            <p className="sub">{why === 'hosting' ? t('Свой сервер') : why === 'party' ? t('Играть с людьми — после входа') : t('Нет аккаунта — создастся при входе')}</p>
          )}

          <button
            className="btn lg primary lg2-main"
            id="webLogin"
            disabled={login.webBusy}
            onClick={() => void startWebLogin()}
          >
            <Icon id={why && !login.webBusy ? 'i-send' : 'i-shield'} />
            {why && !login.webBusy ? t('Войти через Telegram') : back && !login.webBusy ? t('Войти') : login.webLabel}
          </button>
          {why && !login.webBusy ? (
            // Пришёл из лаунчера за сервером, а не выкинут сессией: можно вернуться, ничего не теряя.
            <button
              className="btn md secondary"
              data-track="login_hosting_back"
              onClick={() => {
                useLoginWhy.setState({ why: null })
                useUi.getState().setLogged(true)
              }}
            >
              {t('Назад')}
            </button>
          ) : null}
          {login.webBusy ? (
            <div className="login-code-box">
              <button
                className="login-code"
                aria-label={t('Скопировать код')}
                aria-busy={!login.userCode}
                data-notip
                disabled={!login.userCode}
                onClick={() => void copyUserCode()}
              >
                {login.userCode ? (
                  <>
                    <span>{login.userCode}</span>
                    <Icon id="i-copy" />
                  </>
                ) : (
                  <i className="login-code-wait" aria-hidden="true" />
                )}
              </button>
              <div className="login-code-actions">
                {login.userCode ? (
                  <>
                    <button className="btn sm secondary" onClick={() => void startWebLogin(true)}>
                      {t('Открыть страницу')}
                    </button>
                    <button className="btn sm ghost" onClick={copyVerifyLink}>
                      {t('Копировать ссылку')}
                    </button>
                  </>
                ) : null}
                <button className="btn sm ghost" onClick={cancelWebLogin}>
                  {t('Отмена')}
                </button>
              </div>
              {/* Браузер открывается не всегда: адрес для ручного ввода кода обязан быть виден. */}
              {login.userCode ? <div className="login-reg">{t('Не открылось — {url}', { url: 'millida.net/auth/launcher' })}</div> : null}
            </div>
          ) : (
            <div className="login-reg" id="tgHint" style={{ display: login.hintShown ? 'block' : 'none' }}>
              {login.hintText}
            </div>
          )}

          <OfflineEntryBlock />

          <div className="trust">
            <Icon id="i-shield" />
            <span>{t('Пароль — только на сайте Millida')}</span>
          </div>
        </div>
        )}
        <div className="login-art lg2-art">
          {/* Персонаж с копьём заменён большим Милли (владелец 06.12, третий круг). */}
          <LoginMilli />
          <span className="lg2-shadow" aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}
