import { MillidaLogo } from '../MillidaLogo'
import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { copyText } from '../../lib/clipboard'
import { loadInvites, type InviteOverview } from '../../lib/referrals'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import { INVITEE_PLUS_DAYS } from '../../lib/inviteGifts'
import { tierArts } from './InviteTrack'
import '../../styles/pixel/invite.css'

/** Приглашения игрока: обещание, сколько друзей уже пришло, что за это дальше, и сама ссылка. */
export function useInvites(on: boolean) {
  const t = useT()
  const [data, setData] = useState<InviteOverview | null>(null)
  useEffect(() => {
    if (!on) return
    let alive = true
    void loadInvites()
      .then((d) => alive && setData(d))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [on])
  const call = async () => {
    const link = data?.link || (await loadInvites().then((d) => (setData(d), d.link)).catch(() => ''))
    const ok = !!link && (await copyText(link))
    showToast(ok ? t('Ссылка скопирована — отправь другу') : t('Не удалось скопировать'), ok ? 'ok' : 'error')
  }
  const done = data ? data.friends.filter((f) => f.status === 'qualified') : []
  const waiting = data ? data.friends.filter((f) => f.status !== 'qualified' && f.status !== 'rejected') : []
  const goal = Math.max(3, data?.next?.friends ?? 0, done.length + (waiting.length ? 1 : 0))
  const slots = [...done.map((f) => ({ nick: f.nickname, ok: true })), ...waiting.map((f) => ({ nick: f.nickname, ok: false }))].slice(0, goal)
  // Тебе за друга — perFriendPlusDays дней PLUS, другу — INVITEE_PLUS_DAYS: числа разные — в обещании без числа.
  const promise = data?.perFriendPlusDays === INVITEE_PLUS_DAYS ? t('Тебе и другу — по {n} дня PLUS', { n: INVITEE_PLUS_DAYS }) : t('Тебе и другу — PLUS в подарок')
  return { call, done: done.length, goal, slots, promise, tiers: data?.tiers ?? [] }
}
export type Invites = ReturnType<typeof useInvites>

/** Полоса наверху «Друзей»: обещание, головы пришедших и «Позвать друга». Лесенка наград — внизу страницы. */
export function InviteStrip({ inv }: { inv: Invites }) {
  const t = useT()
  return (
    <section className="ivb" id="fp-invite" data-section="friends_invite" onClick={(e) => !(e.target as HTMLElement).closest('button') && void inv.call()}>
      <MillidaLogo tone="plus" size={28} />
      <b>{inv.promise}</b>
      <span className="ivb-slots" aria-label={t('{n} из {m}', { n: inv.done, m: inv.goal })}>
        {inv.slots.slice(0, 5).map((s, i) => (
          <span key={i} className={s.ok ? 'ok' : 'wait'}>
            <Head nick={s.nick || undefined} size={24} />
          </span>
        ))}
        <em>{t('{n} из {m}', { n: inv.done, m: inv.goal })}</em>
      </span>
      <button className="btn md secondary" data-track="invite_call_friend" onClick={() => void inv.call()}>
        <Icon id="i-send" />
        {t('Позвать друга')}
      </button>
    </section>
  )
}

/** Лесенка: за сколько друзей какая награда, где ты сейчас. */
export function InviteLadder({ inv }: { inv: Invites }) {
  const t = useT()
  if (!inv.tiers.length) return null
  const nextIdx = inv.tiers.findIndex((x) => !x.reached)
  return (
    <div className="ivl">
      {inv.tiers.map((tier, i) => {
        const art = tierArts(tier, 56, t)[0]
        const state = tier.reached ? 'got' : i === nextIdx ? 'next' : 'later'
        const left = Math.max(0, tier.friends - inv.done)
        return (
          <div className={'ivl-step ' + state} key={tier.friends}>
            <span className="ivl-art">{art?.node}</span>
            <span className="ivl-t">
              <b>{art?.label}</b>
              <small>
                {state === 'got' ? (
                  <>
                    <Icon id="i-check" flat /> {t('Есть')}
                  </>
                ) : state === 'next' ? (
                  t('ещё {n}', { n: left }) + ' ' + (left === 1 ? t('друг') : left < 5 ? t('друга') : t('друзей'))
                ) : (
                  t('{n} друзей', { n: tier.friends })
                )}
              </small>
            </span>
          </div>
        )
      })}
    </div>
  )
}
