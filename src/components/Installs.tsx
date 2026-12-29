import { useEffect, useLayoutEffect, useRef } from 'react'
import { Icon } from './Icon'
import { PauseInstall } from './PauseInstall'
import { runningMsg, stopInstall, useInstalls } from '../state/installs'
import { useUi } from '../state/ui'
import { tx, useT } from '../i18n'
import { initDownloadSpeed, speedText, useDownloadSpeed } from '../lib/downloadSpeed'
import { etaText } from '../lib/eta'
import { fileNotCame } from '../lib/downloadFail'

export function Installs({ inLobby = false }: { inLobby?: boolean }) {
  const t = useT()
  const tasks = useInstalls((s) => s.tasks)
  const lobbyShown = useUi((s) => s.screen === 'play')
  const list = Object.values(tasks)
  const speed = useDownloadSpeed((s) => speedText(s.bps, s.at))
  useEffect(() => initDownloadSpeed(), [])
  const shown = list.length > 0 && lobbyShown === inLobby
  const dock = useRef<HTMLDivElement>(null)
  // В лобби сообщение (#toast) выходит в том же углу: низ карточек известен ему, и оно встаёт под ними (pixel/lobby.css).
  useLayoutEffect(() => {
    const el = dock.current
    if (!shown || !inLobby || !el) return
    const root = document.documentElement
    const ro = new ResizeObserver(() => root.style.setProperty('--inst-low', Math.round(el.getBoundingClientRect().bottom + 10) + 'px'))
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--inst-low')
    }
  }, [shown, inLobby])
  if (!shown) return null
  return (
    <div className={inLobby ? 'inst-dock in-lobby' : 'inst-dock'} ref={dock}>
      {list.map((task) => (
        <div key={task.key} className={'inst-card ' + task.state}>
          <Icon id={task.state === 'error' ? 'i-alert' : task.state === 'done' ? 'i-check' : 'i-download'} />
          <div className="inst-body">
            <div className="inst-name">{task.title || t('Установка')}</div>
            <div className="inst-msg">
              {task.state === 'error' ? (fileNotCame(task.msg) ? t('Загрузка оборвалась') : tx(task.msg)) : task.state === 'done' ? t('Готово') : runningMsg(task, tx(task.msg) || t('Готовим…'))}
              {task.state === 'run' && !task.paused && speed ? <span className="inst-speed"> · {speed}</span> : null}
              {task.state === 'run' && !task.paused && task.eta ? <span className="inst-eta"> · {etaText(task.eta)}</span> : null}
            </div>
            {task.state === 'run' ? (
              <div className="inst-bar">
                <i style={{ width: Math.max(3, Math.min(100, task.pct)) + '%' }} />
              </div>
            ) : null}
          </div>
          <PauseInstall task={task} className="inst-stop" />
          {task.state === 'run' ? (
            <button className="inst-stop" aria-label={t('Отменить установку')} onClick={() => stopInstall(task.key)}>
              <Icon id="i-x" />
            </button>
          ) : null}
        </div>
      ))}
    </div>
  )
}
