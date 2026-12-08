import { useState } from 'react'
import { Icon } from './Icon'
import { intlTag, useT } from '../i18n'
import { api, openExt } from '../lib/api'
import { formatMoney } from '../lib/money'
import { usePolling } from '../lib/usePolling'
import { useHasMillida } from '../state/auth'
import { pickRenewDue, renewDismissKey, type RenewDueItem } from './renewDue'

/**
 * Сервер на хостинге вот-вот встанет: продление не прошло или срок кончается
 * без автопродления. Письмо и TG видит не каждый, а лаунчер человек открывает,
 * чтобы зайти на этот самый сервер, — 1 339 срывов продления в месяц
 * возвращались в 2 % случаев. Одна строка и кнопка, как у обновления.
 */
export function RenewBanner() {
  const t = useT()
  const logged = useHasMillida()
  const [items, setItems] = useState<RenewDueItem[]>([])
  const [, bump] = useState(0)

  usePolling(
    () => {
      api<{ items: RenewDueItem[] }>('/hosting/renew-due')
        .then((r) => setItems(Array.isArray(r?.items) ? r.items : []))
        .catch(() => {})
    },
    30 * 60_000,
    { enabled: logged },
  )

  const item = pickRenewDue(items, (key) => localStorage.getItem(key) === '1', new Date())
  if (!logged || !item) return null

  const when = new Date(item.stopAt).toLocaleString(intlTag(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  const label =
    item.stage === 'grace'
      ? t('«{name}»: тариф не продлён, сервер встанет {date}', { name: item.name, date: when })
      : t('«{name}»: тариф кончается, сервер встанет {date}', { name: item.name, date: when })
  const close = () => {
    localStorage.setItem(renewDismissKey(item, new Date()), '1')
    bump((n) => n + 1)
  }

  return (
    <div className="upd-banner" role="status">
      <Icon id="i-clock" />
      <span className="upd-banner-txt">{label}</span>
      <button className="btn sm primary" onClick={() => openExt(item.url)}>
        <Icon id="i-wallet" />
        {item.missingRubles > 0 ? t('Пополнить {sum}', { sum: formatMoney(item.missingRubles * 100, 'RUB') }) : t('Продлить')}
      </button>
      <button className="btn sm ghost" onClick={close} aria-label={t('Закрыть')}>
        <Icon id="i-x" />
      </button>
    </div>
  )
}
