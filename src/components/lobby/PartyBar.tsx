import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { acceptPartyInvite, declinePartyInvite, usePartyStore } from '../../state/party'
import { useHasMillida } from '../../state/auth'
import { useT } from '../../i18n'
import { liveInterval } from '../../lib/liveInterval'

export const PTT_KEY_CODE = 'KeyV'

/** An incoming party invite, shown as a toast over the lobby until it is answered. */
export function PartyBar({ on }: { on: boolean }) {
  const t = useT()
  const millida = useHasMillida()
  const invites = usePartyStore((s) => s.invites)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  const waiting = on && invites.length > 0
  useEffect(() => (waiting ? liveInterval(() => setNow(Date.now()), 1000) : undefined), [waiting])
  // Приглашение живёт 10 минут: истёкшее не показываем, «Войти» по нему всё равно не сработает.
  const invite = invites.find((i) => i.expiresAt > now)
  if (!on || !millida || !invite) return null

  const answer = async (accept: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      if (accept) await acceptPartyInvite(invite.id)
      else await declinePartyInvite(invite.id)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="party-invite" role="status">
      <Head nick={invite.from.nickname} src={invite.from.avatarUrl} size={32} />
      <span className="party-invite-text">
        <b>{invite.from.nickname || t('Друг')}</b>
        <span>{t('зовёт в компанию')}</span>
      </span>
      <button className="party-invite-go" disabled={busy} onClick={() => void answer(true)}>
        <Icon id="i-check" />
        {t('Войти')}
      </button>
      <button className="party-invite-no" disabled={busy} aria-label={t('Отклонить')} onClick={() => void answer(false)}>
        <Icon id="i-x" />
      </button>
    </div>
  )
}
