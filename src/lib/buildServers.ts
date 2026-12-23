import { addServer, removeServer } from '../ipc/commands'
import { t, tx } from '../i18n'
import { showToast } from '../state/ui'

export function addBuildServer(profile: string, name: string, ip: string): Promise<boolean> {
  return addServer(profile, name, ip).then(
    () => true,
    (e) => {
      showToast(t('Не удалось добавить: {error}', { error: tx(e) }), 'error')
      return false
    },
  )
}

export function removeBuildServer(profile: string, ip: string): Promise<boolean> {
  return removeServer(profile, ip).then(
    () => true,
    (e) => {
      showToast(t('Не удалось удалить: {error}', { error: tx(e) }), 'error')
      return false
    },
  )
}
