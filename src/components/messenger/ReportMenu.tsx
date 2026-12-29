import { create } from 'zustand'
import { api } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import { MenuAt, type MenuItem } from './QuietMenu'

/** На что жалуются и где стояло меню; null — закрыто. */
export const useReport = create<{ at: { id: string; x: number; y: number } | null }>(() => ({ at: null }))

/** «Пожаловаться»: причина одним нажатием. */
export function ReportMenu() {
  const t = useT()
  const at = useReport((s) => s.at)
  if (!at) return null
  const send = (reason: string) => () =>
    void api('/friends/chats/messages/' + encodeURIComponent(at.id) + '/report', { method: 'POST', body: JSON.stringify({ reason }) })
      .then(() => showToast(t('Жалоба отправлена')))
      .catch((e) => showToast(apiErrorText(e, t('Не удалось отправить')), 'error'))
  const items: MenuItem[] = [
    { icon: 'i-ban', label: t('Оскорбления'), track: 'report_abuse', run: send('abuse') },
    { icon: 'i-volume', label: t('Спам'), track: 'report_spam', run: send('spam') },
    { icon: 'i-alert', label: t('Обман'), track: 'report_scam', run: send('scam') },
    { icon: 'i-eye', label: t('Для взрослых'), track: 'report_adult', run: send('adult') },
    { icon: 'i-dots', label: t('Другое'), track: 'report_other', run: send('other') },
  ]
  return <MenuAt x={at.x} y={at.y} items={items} close={() => useReport.setState({ at: null })} />
}
