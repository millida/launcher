import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { LicenceBuyLink } from '../AccountChoice'
import { BedrockServers } from './BedrockServers'
import { BEDROCK_INSTALL_JOB, bedrockInstall, bedrockJoin, bedrockLaunch, bedrockState, type BedrockState } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { readPref, writePref } from '../../lib/prefs'
import { useBedrockAccess } from '../../lib/useBedrockAccess'
import { openAccountAdd } from '../../state/accountAdd'
import { runInstall, useInstalls } from '../../state/installs'
import { showToast } from '../../state/ui'
import { tx, useT } from '../../i18n'
import '../../styles/pixel/game.css'

const TITLE = 'Minecraft Bedrock'
const HINT_PREF = 'm-bedrock-hint'

const fail = (e: unknown) => showToast(tx(e), 'error')

export function BedrockPanel({ on }: { on: boolean }) {
  const t = useT()
  const [attempt, setAttempt] = useState(0)
  const access = useBedrockAccess(attempt)
  const [game, setGame] = useState<BedrockState | null>(null)
  const [probe, setProbe] = useState(0)
  const [hint] = useState(() => readPref(HINT_PREF, '') !== '1')
  const task = useInstalls((s) => s.tasks[BEDROCK_INSTALL_JOB])

  useEffect(() => {
    if (!on || !hasTauri()) return
    let alive = true
    bedrockState()
      .then((s) => alive && setGame(s))
      .catch(() => alive && setGame({ installed: false, supported: true }))
    return () => {
      alive = false
    }
  }, [on, probe])

  const awaitingStore = on && access === 'owned' && !!game && !game.installed
  useEffect(() => {
    if (!awaitingStore) return
    const again = () => setProbe((n) => n + 1)
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [awaitingStore])

  const play = (run: () => Promise<void>) => {
    writePref(HINT_PREF, '1')
    run().catch(fail)
  }

  const install = () =>
    runInstall({
      key: BEDROCK_INSTALL_JOB,
      title: TITLE,
      run: bedrockInstall,
      keepOpen: (r) => r === 'store',
      onDone: (r) => {
        setProbe((n) => n + 1)
        if (r === 'installed') play(bedrockLaunch)
      },
    })

  const ready = access === 'owned' && !!game && game.installed
  const lock = (text: string) => (
    <span className="gm-state">
      <PxIcon name="lock" size={18} />
      {text}
    </span>
  )

  let actions: ReactNode
  if (access === 'not_owned')
    actions = (
      <>
        {lock(t('На этом аккаунте Microsoft нет Minecraft'))}
        <LicenceBuyLink className="btn lg primary gm-play" track="bedrock" />
      </>
    )
  else if (access === 'no_microsoft')
    actions = (
      <>
        {lock(t('Войди аккаунтом Microsoft, на котором куплен Minecraft'))}
        <button className="btn lg primary gm-play" data-sound="open" data-track="bedrock_login" onClick={() => openAccountAdd('microsoft')}>
          {t('Войти')}
        </button>
        <LicenceBuyLink className="btn lg secondary" track="bedrock" />
      </>
    )
  else if (access === 'unavailable')
    actions = (
      <>
        <span className="gm-state">{t('Не получилось проверить лицензию — попробуй ещё раз')}</span>
        <button className="btn lg primary gm-play" data-sound="nav" data-track="bedrock_licence_retry" onClick={() => setAttempt((n) => n + 1)}>
          {t('Повторить')}
        </button>
      </>
    )
  else if (task && task.state === 'run')
    actions = (
      <div className="gm-progress">
        <div className="gm-bar">
          <span className={task.pct <= 5 ? 'gm-bar-wait' : undefined} style={{ width: Math.max(8, Math.round(task.pct)) + '%' }} />
        </div>
        <span className="gm-tag">{task.msg ? tx(task.msg) : task.label}</span>
      </div>
    )
  else if (access === 'owned' && game && !game.installed)
    actions = (
      <button className="btn lg primary gm-play" data-sound="play" data-track="bedrock_install" onClick={install}>
        <Icon id="i-download" /> {t('Установить')}
      </button>
    )
  else
    actions = (
      <button className="btn lg primary gm-play" data-sound="play" data-track="bedrock_play" disabled={!ready} onClick={() => play(bedrockLaunch)}>
        <Icon id="i-play" /> {t('Играть')}
      </button>
    )

  return (
    <>
      <div className="gm-top">
        <div className="gm-hero">
          <img src="/games/bedrock/hero.jpg" alt="" />
        </div>
        <img className="gm-poster" src="/games/bedrock/poster.jpg" alt={TITLE} width={180} height={270} />
        <div className="card gm-panel">
          <div className="gm-main">
            <h1>{TITLE}</h1>
            <span className="gm-tag">{t('Та же игра, что на телефоне и консоли')}</span>
            <div className="gm-actions">{actions}</div>
            {ready && hint ? (
              <span className="gm-note">
                <PxIcon name="info" size={18} />
                {t('Bedrock войдёт аккаунтом Xbox этого компьютера. Войди один раз в самой игре — дальше вход автоматический.')}
              </span>
            ) : null}
          </div>
        </div>
      </div>
      {ready ? <BedrockServers on={on} onJoin={(host, port) => play(() => bedrockJoin(host, port))} /> : null}
    </>
  )
}
