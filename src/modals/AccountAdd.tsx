import { Overlay } from '../components/v8/Overlay'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { PxIcon } from '../components/PxIcon'
import { closeModal, showToast, useUi } from '../state/ui'
import { getMillidaAccount, isOfflineNick, pinnedOfflineNick, useAccounts } from '../state/accounts'
import { useGameNick } from '../state/gameNick'
import { hasMillidaAccount, openExt } from '../lib/api'
import { useAccountAdd, type AccountAddKind } from '../state/accountAdd'
import { cancelWebLogin, copyUserCode, copyVerifyLink, startWebLogin, useLogin } from '../state/login'
import { cancelMsLogin, copyMsCode, copyMsVerifyLink, openMsFixPage, openMsVerifyPage, startMsLogin, useMsLogin } from '../state/msLogin'
import { enterApp } from '../lib/session'
import { tx, useMarket, useT, type Vars } from '../i18n'
import { SecurityInfo } from './SecurityInfo'
import { AccountChoice, BUY_URL, LicenceBuyLink } from '../components/AccountChoice'
import { StagePage } from '../stage/StagePage'
import { versionScene } from '../lib/sceneArt'
import './account-stage.css'

type Kind = AccountAddKind

interface KindMeta {
  id: Kind
  icon: ReactNode
  title: string
  sub: string
}

const MC_ICON = <PxIcon name="mc-grass" size={24} />

function kindMeta(kind: Kind, t: (key: string, vars?: Vars) => string): KindMeta {
  if (kind === 'microsoft') return { id: kind, icon: MC_ICON, title: t('Лицензия Minecraft'), sub: t('Вход через Microsoft') }
  if (kind === 'offline') return { id: kind, icon: <Icon id="i-mo-user" />, title: t('Офлайн-аккаунт'), sub: t('нет Realms и нет лицензионных серверов') }
  return { id: kind, icon: <Icon id="i-mo-key" />, title: t('Аккаунт Millida'), sub: t('Друзья, ник и баланс') }
}

/** Выход из шага входа: оборвать начатый вход, чтобы код не висел. */
export function cancelKindLogin(kind: Kind) {
  if (kind === 'millida') cancelWebLogin()
  if (kind === 'microsoft') cancelMsLogin()
}

export function KindPanel({ kind, onBack, onDone, onSafety, onSwitch, backless = false, bare = false }: { kind: Kind; onBack: () => void; onDone: () => void; onSafety: () => void; onSwitch?: (kind: 'offline') => void; backless?: boolean; /** Название и строка уже в шапке страницы. */ bare?: boolean }) {
  const t = useT()
  const market = useMarket()
  const login = useLogin()
  const ms = useMsLogin()
  const profileNick = useGameNick((s) => s.name)
  const pinned = pinnedOfflineNick(hasMillidaAccount(), profileNick)
  const [typed, setTyped] = useState<string | null>(null)
  const nick = typed ?? pinned
  const carriesMillida = !!pinned && nick.trim() === pinned
  const done = login.done + ms.done
  const startDone = useRef(done)
  const doneRef = useRef(false)
  const doneCb = useRef(onDone)
  doneCb.current = onDone

  useEffect(() => {
    if (doneRef.current || done === startDone.current) return
    doneRef.current = true
    doneCb.current()
  }, [done])

  const createOffline = () => {
    const v = nick.trim()
    if (!isOfflineNick(v)) {
      showToast(t('Ник: латиница, цифры и _, от 3 до 16 символов'), 'error')
      return
    }
    useAccounts.getState().add({ nick: v, kind: 'offline' })
    if (!useUi.getState().logged) enterApp()
    onDone()
    showToast(t('Аккаунт создан: {nick}', { nick: v }))
  }

  const meta = kindMeta(kind, t)
  const millida = kind === 'millida'
  const busy = millida ? login.webBusy : ms.busy
  const code = millida ? login.userCode : ms.userCode
  // The core's own words reach this line as they are, in Russian.
  const hint = millida ? login.hintText : tx(ms.hint)

  return (
    <>
      {backless ? null : (
        <button
          className="btn sm ghost"
          style={{ alignSelf: 'flex-start', marginBottom: '12px' }}
          onClick={() => {
            if (millida) cancelWebLogin()
            if (kind === 'microsoft') cancelMsLogin()
            onBack()
          }}
        >
          <Icon id="i-chev-l" />
          {t('Назад')}
        </button>
      )}
      {bare ? null : (
        <div className="acc-opt" style={{ cursor: 'default' }}>
          <span className="acc-opt-ic">{meta.icon}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: 'block', fontSize: '13.5px', fontWeight: 650 }}>{meta.title}</b>
            <span style={{ fontSize: '12px', color: 'var(--m-fg-subtle)' }}>{meta.sub}</span>
          </span>
        </div>
      )}

      {kind === 'offline' ? (
        <div style={{ marginTop: '16px' }}>
          <div className="input" style={{ width: '100%' }}>
            <input
              placeholder={t('Ник в игре (латиница, 3–16)')}
              maxLength={16}
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={nick}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') createOffline()
              }}
            />
          </div>
          {carriesMillida ? <p className="faint-note">{t('Ник аккаунта Millida: пускает на серверы с входом Millida')}</p> : null}
          <button className="btn md primary" style={{ width: '100%', marginTop: '12px' }} onClick={createOffline}>
            {t('Создать')}
          </button>
        </div>
      ) : (
        <div style={{ marginTop: '16px' }}>
          {busy && code ? (
            <>
              <button
                className="acc-code"
                aria-label={t('Скопировать код')}
                onClick={() => void (millida ? copyUserCode() : copyMsCode())}
              >
                <span>{code}</span>
                <Icon id="i-copy" />
              </button>
              <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                <button
                  className="btn sm secondary"
                  style={{ flex: 1 }}
                  onClick={() => (millida ? void startWebLogin(true) : openMsVerifyPage())}
                >
                  {t('Открыть страницу')}
                </button>
                <button className="btn sm ghost" onClick={() => (millida ? copyVerifyLink() : copyMsVerifyLink())}>
                  {t('Копировать ссылку')}
                </button>
                <button className="btn sm ghost" onClick={() => (millida ? cancelWebLogin() : cancelMsLogin())}>
                  {t('Отмена')}
                </button>
              </div>
            </>
          ) : (
            <button
              className="btn md primary"
              style={{ width: '100%' }}
              disabled={busy}
              onClick={() => void (millida ? startWebLogin() : startMsLogin())}
            >
              {millida ? <Icon id="i-mo-key" /> : <Icon id="i-mo-shield" />}
              {busy ? t('Ждём подтверждения…') : millida ? t('Войти через Millida') : t('Войти через Microsoft')}
            </button>
          )}
          {kind === 'microsoft' ? (
            <div className="faint-note" style={{ marginTop: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Icon id="i-shield" />
              <span>{t('Полностью безопасно. Убедись сам:')}</span>
              <a
                href="https://millida.net/launcher/bezopasnost"
                onClick={(e) => {
                  e.preventDefault()
                  onSafety()
                }}
              >
                {t('Как это работает?')}
              </a>
            </div>
          ) : null}
          {!millida && ms.err && !code ? (
            <div className="acc-err" role="alert">
              <b>{ms.err.title}</b>
              <span>{ms.err.line}</span>
              <div className="acc-err-acts">
                {ms.err.retry ? (
                  <button className="btn sm primary" onClick={() => void startMsLogin()}>
                    {t('Повторить')}
                  </button>
                ) : null}
                {ms.fixUrl ? (
                  <button className="btn sm primary" onClick={openMsFixPage}>
                    {ms.fixLabel}
                  </button>
                ) : null}
                {ms.err.offline ? (
                  <button className="btn sm primary" data-track="login_err_offline" onClick={() => {
                      cancelMsLogin()
                      // Вошедшему в Millida ник не нужен: он играет своим аккаунтом, одним нажатием.
                      const own = getMillidaAccount()
                      if (!own) return onSwitch?.('offline')
                      useAccounts.getState().setActive(own.id)
                      showToast(t('Активный аккаунт: {nick}', { nick: own.nick }))
                      onDone()
                    }}>
                    {t('Играть без лицензии')}
                  </button>
                ) : null}
                {ms.err.id === 'no-licence' ? (
                  <button className="btn sm secondary" data-track="login_err_buy" onClick={() => openExt(BUY_URL[market])}>
                    {t('Купить Minecraft')}
                  </button>
                ) : null}
              </div>
            </div>
          ) : hint ? (
            <p className="faint-note" style={{ marginTop: '12px', lineHeight: 1.5 }}>
              {hint}
            </p>
          ) : null}
        </div>
      )}
    </>
  )
}

/**
 * Без заданного способа — страница на сцене: два способа плитками, с плитки проваливаются во вход. Когда вход попросило
 * другое место (покупка, сборка) — окно поверх него: человек остаётся там, где был.
 */
export function AccountAddModal() {
  const t = useT()
  const modal = useUi((s) => s.modals.accModal)
  const preset = useAccountAdd((s) => s.kind)
  const [kind, setKind] = useState<Kind | null>(null)
  const [safety, setSafety] = useState(false)

  useEffect(() => {
    if (modal.open) {
      setKind(preset)
      return
    }
    setKind(null)
    setSafety(false)
    useAccountAdd.setState({ kind: null })
  }, [modal.open, preset])

  if (!modal.open) return null
  const close = () => closeModal('accModal')
  const goBack = () => {
    if (safety) return setSafety(false)
    if (kind) cancelKindLogin(kind)
    if (preset) close()
    else setKind(null)
  }

  if (!preset) {
    const meta = kind ? kindMeta(kind, t) : null
    return (
      <>
        <StagePage scene={versionScene('26.1.2')} title={t('Добавить аккаунт')} section="account_add" onClose={close}>
          <div className="am-row is-way">
            <button type="button" className="am-acc" data-tile data-autofocus="" data-sound="open" data-track="account_add_licence" onClick={() => setKind('microsoft')}>
              <span className="am-fig">
                <PxIcon name="mc-grass" size={120} />
              </span>
              <b>{t('Лицензия')}</b>
              <small>{t('Вход через Microsoft')}</small>
            </button>
            <button type="button" className="am-acc" data-tile data-sound="open" data-track="account_add_offline" onClick={() => setKind('offline')}>
              <span className="am-fig">
                <PxIcon name="user" size={104} />
              </span>
              <b>{t('Офлайн')}</b>
              <small>{t('нет Realms и нет лицензионных серверов')}</small>
            </button>
          </div>
          <LicenceBuyLink className="am-buy" track="account_add" />
        </StagePage>
        {kind && meta ? (
          <StagePage key={kind} scene={versionScene(kind === 'offline' ? '1.20.1' : '1.21.5')} icon={<PxIcon name={kind === 'offline' ? 'user' : 'mc-grass'} />} title={meta.title} line={meta.sub} section="account_add" onClose={goBack}>
            <div className="am-panel" data-scene-tint="">
              <KindPanel kind={kind} onBack={goBack} backless bare onDone={close} onSafety={() => setSafety(true)} onSwitch={setKind} />
            </div>
          </StagePage>
        ) : null}
        {safety ? (
          <StagePage scene={versionScene('1.21.5')} title={t('Как это работает')} section="account_add" onClose={goBack}>
            <div className="am-panel is-wide" data-scene-tint="">
              <SecurityInfo />
            </div>
          </StagePage>
        ) : null}
      </>
    )
  }

  return (
    <Overlay center size={safety ? 600 : 480} id="accModal" title={safety ? t('Как это работает') : t('Добавить аккаунт')} onClose={close}>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {safety ? (
            <SecurityInfo />
          ) : kind ? (
            <KindPanel
              kind={kind}
              onBack={goBack}
              backless
              onDone={close}
              onSafety={() => setSafety(true)}
              onSwitch={setKind}
            />
          ) : (
            <AccountChoice track="account_add" onPick={setKind} />
          )}
        </div>

        {safety || kind ? (
          <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: '22px' }}>
            <button className="btn md secondary" onClick={goBack}>
              <Icon id="i-chev-l" /> {t('Назад')}
            </button>
          </div>
        ) : null}
      </div>
    </Overlay>
  )
}
