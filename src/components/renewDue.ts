export interface RenewDueItem {
  serverId: string
  name: string
  stage: 'grace' | 'soon'
  stopAt: string
  autoRenew: boolean
  missingRubles: number
  url: string
}

/** «Закрыть» прячет напоминание о сервере до конца дня: завтра сервер ближе к остановке. */
export function renewDismissKey(item: Pick<RenewDueItem, 'serverId'>, now: Date): string {
  return `millida.renewDue.${item.serverId}.${localDay(now)}`
}

const localDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Самое срочное непрочитанное: сначала грейс, потом то, что встанет раньше. */
export function pickRenewDue(items: RenewDueItem[], dismissed: (key: string) => boolean, now: Date): RenewDueItem | null {
  const live = items.filter((x) => Date.parse(x.stopAt) > now.getTime() && !dismissed(renewDismissKey(x, now)))
  live.sort((a, b) => (a.stage === b.stage ? Date.parse(a.stopAt) - Date.parse(b.stopAt) : a.stage === 'grace' ? -1 : 1))
  return live[0] ?? null
}
