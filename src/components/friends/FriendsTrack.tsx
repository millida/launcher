import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { formatNumber, useT } from '../../i18n'
import { friendsText, type InviteFriend, type InviteOverview, type InviteTier } from '../../lib/referrals'
import { useCopyInvite } from './InviteBoard'
import { tierArts } from './InviteTrack'
import { LEGEND, LegendBadge } from './LegendBadge'
import './friends-track.css'

const TierLook = lazy(() => import('./TierLook'))

export const SEEN_KEY = 'm-invite-seen'
/** Сколько друзей уже встало на места при прошлом показе: новые встают на глазах. */
function seenBefore(): number {
  try {
    return Math.max(0, Number(localStorage.getItem(SEEN_KEY)) || 0)
  } catch {
    return 0
  }
}

/** Засчитанные друзья по очереди, за ними те, кто ещё играет свой час. */
export const inOrder = (data: Pick<InviteOverview, 'friends'>): InviteFriend[] => [
  ...data.friends.filter((f) => f.status === 'qualified').sort((a, b) => Date.parse(a.qualifiedAt || '') - Date.parse(b.qualifiedAt || '')),
  ...data.friends.filter((f) => f.status === 'pending'),
]

/** Картинка знамени — 20×34 точки, `k` — во сколько раз крупнее; полуторный шаг ровный на экранах с двойной плотностью. */
const Flag = ({ banner, k }: { banner: string; k: number }) => <img className="ft-flag" src={'/invite/pic-' + banner + '.png'} alt="" width={20 * k} height={34 * k} draggable={false} />

/** Вещи ступени кучкой: знамя сзади, перед ним сундук и дни подписки; без знамени и сундука — первая награда. */
function Loot({ tier, k, chest, plus }: { tier: InviteTier; k: number; chest: number; plus: number }) {
  const t = useT()
  const big = tierArts(tier, chest, t, true)
  const box = big.find((a) => a.key === 'chest')
  const days = tierArts(tier, plus, t, true).find((a) => a.key === 'plus' || a.key === 'diamond')
  return (
    <span className="ft-loot">
      {tier.banner ? <Flag banner={tier.banner} k={k} /> : null}
      {box ? <span className="ft-box">{box.node}</span> : null}
      {days ? <span className="ft-days">{days.node}</span> : null}
      {box || days ? null : big[0]?.node}
    </span>
  )
}

/**
 * Дорожка друзей: место на каждого до последней ступени, занятые места — их лица, над местами с наградой — сама награда,
 * последняя крупная (владелец 26.12.2026: «шкала снизу, сколько у тебя друзей с 50»). Считаются только приглашённые,
 * которых засчитала служба; кто ещё играет свой час — тусклый. Награды и число мест — из ответа службы.
 * `plain` — под лестницей наград: только места и число, сами награды там уже стоят крупно.
 */
export function FriendsTrack({ data, nick, plain = false }: { data: InviteOverview | null | undefined; nick: string; plain?: boolean }) {
  const t = useT()
  const copy = useCopyInvite()
  const [look, setLook] = useState<InviteTier | null>(null)
  const [from] = useState(seenBefore)
  const came = useMemo(() => (data ? inOrder(data) : []), [data])
  const done = data?.qualified ?? 0
  useEffect(() => {
    if (!data) return
    try {
      localStorage.setItem(SEEN_KEY, String(data.qualified))
    } catch {
      /* приватное окно — в следующий раз встанут заново */
    }
  }, [data])
  if (data === undefined) return <div className={'ft ft-wait skel' + (plain ? ' plain' : '')} aria-hidden="true" />
  const last = data?.tiers[data.tiers.length - 1]
  if (!data || !last) return null
  const tiers = new Map(data.tiers.map((x) => [x.friends, x]))
  const legend = last.perks.some((p) => p.id === LEGEND)
  // Кроме значка за последнюю ступень ничего нет — он и есть главная картинка, второй рядом не нужен.
  const alone = legend && !last.banner && !last.chest && !last.plusDays && !last.diamondDays
  return (
    <section className={'ft' + (plain ? ' plain' : '')} data-section="friends_track" aria-label={t('{size} из {capacity}', { size: done, capacity: last.friends })}>
      <div className="ft-way" data-private>
        {Array.from({ length: plain ? last.friends : last.friends - 1 }, (_, i) => {
          const tier = tiers.get(i + 1)
          const counted = i < done
          const f = came[i]
          const fresh = counted && i >= from
          const cls = 'ft-seat' + (counted ? ' in' : f ? ' wait' : i === came.length ? ' next' : '') + (fresh ? ' new' : '') + (tier ? ' prize' : '')
          return (
            <span key={i} className={cls} style={fresh ? ({ '--late': Math.min(i - from, 14) } as CSSProperties) : undefined} title={f?.nickname || undefined}>
              {tier && !plain ? (
                <button className={'ft-prize' + (tier.reached ? ' got' : '')} data-track="track_prize" data-kind={String(tier.friends)} aria-label={friendsText(tier.friends)} onClick={() => setLook(tier)}>
                  <Loot tier={tier} k={2} chest={46} plus={40} />
                </button>
              ) : null}
              {counted || f ? (
                <Head nick={f?.nickname || undefined} size={32} />
              ) : tier === last && legend ? (
                <LegendBadge size={32} />
              ) : tier ? (
                <b>{tier.friends}</b>
              ) : i === came.length ? (
                <button className="ft-plus" data-track="track_seat" aria-label={t('Позвать')} onClick={() => void copy(data.link)}>
                  <Icon id="i-plus" flat />
                </button>
              ) : null}
            </span>
          )
        })}
      </div>
      {plain ? null : (
        <button className={'ft-last' + (last.reached ? ' got' : '')} data-track="track_prize" data-kind={String(last.friends)} aria-label={friendsText(last.friends)} onClick={() => setLook(last)}>
          <i className="ft-rays" aria-hidden="true" />
          <Loot tier={last} k={3} chest={88} plus={44} />
          {legend && !alone ? <LegendBadge size={64} /> : null}
          <b>{last.friends}</b>
        </button>
      )}
      <div className="ft-sum">
        <strong>
          {formatNumber(done)} <i>/ {formatNumber(last.friends)}</i>
        </strong>
        {plain ? null : (
          <button className="btn lg fh-go" data-track="track_call" onClick={() => void copy(data.link)}>
            <Icon id="i-plus" flat /> {t('Позвать')}
          </button>
        )}
      </div>
      {look ? (
        <Suspense fallback={null}>
          <TierLook tier={look} came={came} nick={nick} onCall={() => void copy(data.link)} onClose={() => setLook(null)} />
        </Suspense>
      ) : null}
    </section>
  )
}
