import { Icon } from '../Icon'
import { useAfterGame } from '../../state/afterGame'
import { openHosting } from '../../state/hostingEntry'
import { useT } from '../../i18n'
import '../../styles/pixel/host-entry.css'

/** После одиночной игры: одна строка и одна кнопка. */
export function AfterGameCard() {
  const t = useT()
  const open = useAfterGame((s) => s.open)
  if (!open) return null
  const close = () => useAfterGame.setState({ open: false })
  return (
    <aside className="card ag-host" aria-label={t('Позови друга в этот мир')}>
      <img className="ag-host-art" src="/lobby/duo@2x.webp" alt="" draggable={false} />
      <b className="ag-host-title">{t('Позови друга в этот мир')}</b>
      <button
        className="btn md primary"
        data-sound="open"
        data-track="after_game_host"
        onClick={() => {
          close()
          openHosting('after_game_host')
        }}
      >
        {t('Свой сервер')}
      </button>
      <button className="btn sm ghost ag-host-x" data-sound="close" data-track="after_game_host_close" aria-label={t('Закрыть')} onClick={close}>
        <Icon id="i-x" />
      </button>
    </aside>
  )
}
