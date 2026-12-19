import { t } from '../i18n'
import { showToast } from '../state/ui'
import { copyText } from './clipboard'

const failedPath = (e: unknown): string => {
  if (e && typeof e === 'object' && 'path' in e && typeof e.path === 'string') return e.path
  return ''
}

export function explainFolderFailure(e: unknown): void {
  console.error('[folder]', e)
  const path = failedPath(e)
  if (!path) {
    showToast(t('Не удалось открыть папку'), 'error')
    return
  }
  showToast(`${t('Не удалось открыть папку')}: ${path}`, 'error', undefined, {
    label: t('Скопировать'),
    run: () => void copyText(path).then((ok) => showToast(ok ? t('Скопировано') : t('Не удалось скопировать'), ok ? 'ok' : 'error')),
  })
}
