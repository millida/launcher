import { hasTauri } from '../ipc/tauri'
import { addServer, pinServerDat } from '../ipc/commands'
import { t } from '../i18n'
import type { HostServer } from '../screens/Hosting'
import { uiConfirm } from '../state/confirm'
import { anyGameRunning, isGameRunning } from '../state/game'
import { rememberServerName } from '../state/playStats'
import { showToast } from '../state/ui'
import { hostPinReplaces } from './hostPin'
import { buildForHostedServer } from './joinServer'
import { joinStarted, joinWithAuth, showLaunchError } from './launch'
import { serverVersions } from './mcVersion'
import { track } from './telemetry'

/** Сборка под свой сервер: его версия, ядро и моды. null — человек закрыл выбор. */
export function buildForMine(s: HostServer): Promise<string | null> {
  const wanted = serverVersions(s.version ? [s.version] : [])
  return buildForHostedServer({ ip: s.address || '', name: s.name || t('Мой сервер'), licensed: false, versions: wanted }, wanted, s.core || '')
}

/** Войти на свой РАБОТАЮЩИЙ сервер. `build` — сборка, собранная заранее, пока сервер просыпался. */
export async function joinMine(s: HostServer, build?: string | null): Promise<void> {
  const addr = s.address || ''
  if (!addr) return showToast(t('Сервер ещё запускается'))
  if (!hasTauri()) return showToast(t('Вход на сервер — в приложении'))
  const name = s.name || t('Мой сервер')
  const prof = build ?? (await buildForMine(s))
  if (!prof) return
  track('server_join', { rated: false, source: 'my_server' })
  addServer(prof, name, addr).catch(() => {})
  rememberServerName(addr, name)
  const enter = (confirmed: boolean) =>
    joinWithAuth(prof, null, addr, name, confirmed ? { confirmed: true } : undefined)
      .then((res) => {
        if (joinStarted(res)) showToast(t('Заходим на твой сервер…'))
      })
      .catch((e) => showLaunchError(e))
  if (!anyGameRunning()) return enter(false)
  // Вторая копия ради входа на сервер почти всегда не нужна: игра уже запущена, и сервер достаточно закрепить в её списке.
  void pinServerDat(prof, name, addr, false, hostPinReplaces(addr)).catch(() => {})
  const again = await uiConfirm(
    isGameRunning(prof)
      ? t('Игра уже запущена — «{server}» закреплён первым в списке серверов, зайди прямо из неё. Запустить вторую копию игры?', { server: name })
      : t('Уже запущена другая сборка. «{server}» закреплён в списке серверов сборки «{build}». Запустить её второй копией?', { server: name, build: prof }),
    { title: t('Игра уже запущена'), confirmLabel: t('Запустить вторую копию'), cancelLabel: t('Не запускать'), danger: false },
  )
  if (again) await enter(true)
}
