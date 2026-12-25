import { Overlay } from '../v8/Overlay'
import { useState } from 'react'
import type { UpdateInfo } from '../../ipc/commands'
import { renderMarkdown } from '../../lib/markdown'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import '../../styles/pixel/build-extras.css'

export function UpdateAllModal({
  updates,
  titleOf,
  snapshotNote = false,
  onConfirm,
  onClose,
}: {
  updates: UpdateInfo[]
  titleOf: (file: string) => string
  snapshotNote?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState<string | null>(updates.length === 1 ? updates[0]!.file_name : null)

  return (
    <Overlay center size={560} z={970} backdrop onClose={onClose}>
        <h3>{t('Что изменится · {n}', { n: updates.length })}</h3>
        <div className="bx-upd-list">
          {updates.map((u) => {
            const shown = open === u.file_name
            const notes = (u.changelog || '').trim()
            return (
              <div className={'bx-upd-row' + (shown ? ' open' : '')} key={u.file_name}>
                <button type="button" className="bx-upd-head" aria-expanded={shown} disabled={!notes} onClick={() => setOpen(shown ? null : u.file_name)}>
                  <b>{u.title || titleOf(u.file_name)}</b>
                  <span className="bx-upd-ver">
                    {u.old_version_number || '—'} <Icon id="i-arrow-r" /> {u.new_version_number}
                  </span>
                  {notes ? <Icon id="i-chev-d" /> : null}
                </button>
                {shown && notes ? <div className="bx-upd-notes md-body">{renderMarkdown(notes)}</div> : null}
              </div>
            )
          })}
        </div>
        {snapshotNote ? <p className="faint-note bx-upd-snap">{t('Перед обновлением сохраним снимок — откатить можно во вкладке «Снимки»')}</p> : null}
        <div className="bx-upd-acts">
          <button className="btn md secondary" onClick={onClose}>
            {t('Отмена')}
          </button>
          <button className="btn md primary" autoFocus onClick={onConfirm}>
            <Icon id="i-arrow-up" /> {t('Обновить всё')}
          </button>
        </div>
    </Overlay>
  )
}
