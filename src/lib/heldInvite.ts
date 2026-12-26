import { hasTauri } from '../ipc/tauri'
import { pluralForm, t } from '../i18n'
import { uiConfirm } from '../state/confirm'
import { rememberServerName } from '../state/playStats'
import { api } from './api'
import { quickJoin } from './joinServer'
import { readPref, writePref } from './prefs'
import { track } from './telemetry'

/** Система этого компьютера теми же словами, какими её называет страница приглашения. */
export const systemOf = (platform: string): 'windows' | 'macos' | 'linux' => (/win/i.test(platform) ? 'windows' : /mac/i.test(platform) ? 'macos' : 'linux')

interface JoinInfo {
  name?: string
  address?: string
  version?: string
  status?: string
  playersOnline?: number
  owner?: { nickname?: string | null } | null
}

export function inviteWords(info: JoinInfo): { title: string; text: string } {
  const server = info.name || info.address || ''
  const nick = info.owner?.nickname || ''
  const n = info.status === 'RUNNING' ? info.playersOnline || 0 : 0
  const people = n ? pluralForm(n, t('{n} играет', { n }), t('{n} играют', { n }), t('{n} играют', { n })) : ''
  return { title: nick ? t('{nick} зовёт к себе', { nick }) : t('Тебя зовут на сервер'), text: '«' + server + '»' + (people ? ' · ' + people : '') }
}

/** Код выдаётся один раз, а первый запуск часто обрывает обновление: держим его у себя, пока человек не ответит. */
const KEEP = 'm-held-invite'

let asked = false

/**
 * Друг прислал ссылку, лаунчера не было — человек его поставил. Приглашение ждёт на сервере, и первый запуск забирает его:
 * второй раз ссылку нажимать не надо. Спрашиваем один раз и только новичка; сами не заходим — зовём по имени и ждём нажатия.
 */
export async function askHeldInvite(): Promise<void> {
  if (asked || !hasTauri()) return
  asked = true
  const code = readPref(KEEP, '') || (await api<{ code?: string | null }>('/hosting/invite-held?os=' + systemOf(navigator.platform)).catch(() => null))?.code || ''
  if (!code) return
  writePref(KEEP, code)
  const info = await api<JoinInfo>('/hosting/join/' + encodeURIComponent(code)).catch(() => null)
  if (!info?.address) return
  const { title, text } = inviteWords(info)
  track('hosting_action', { action: 'invite_after_install', step: 'shown' })
  const go = await uiConfirm(text, { title, confirmLabel: t('Играть'), cancelLabel: t('Позже'), danger: false })
  writePref(KEEP, '')
  if (!go) return
  track('hosting_action', { action: 'invite_after_install', step: 'play' })
  const name = info.name || info.address
  rememberServerName(info.address, name)
  await quickJoin(info.address, name, false, info.version ? [info.version] : []).catch(() => {})
}
