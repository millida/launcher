import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { PlusMark } from '../premium/PlusMark'
import { RewardArt } from '../daily/rewards'
import { apiErrorText } from '../../lib/apiError'
import { openExt } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { INVITEE_PLUS_DAYS } from '../../lib/inviteGifts'
import { applyInviteCode, daysText, friendStatusText, loadInvites, normalizeInviteCode, takeInviteCode, type InviteBoth, type InviteFriend, type InviteOverview, type InviteTier } from '../../lib/referrals'
import { firstDay } from '../../lib/firstDay'
import { trackFailure } from '../../lib/telemetry'
import { useGameNick } from '../../state/gameNick'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import { EmptyState } from '../v8/EmptyState'
import { Skeleton } from '../v8/Skeleton'
import { InviteFlag } from './InviteFlag'
import { InviteFlagHero } from './InviteFlagHero'
import { chestArt, tierArts } from './InviteTrack'
import { LEGEND } from './LegendBadge'
import '../../styles/pixel/daily.css'
import '../../styles/pixel/invite.css'
import './invite-board.css'

const SeasonGift = lazy(() => import('./SeasonGift'))

/** Приглашения игрока. `data === undefined` — грузится, null — служба молчит. */
export function useInviteData(on: boolean) {
  const [data, setData] = useState<InviteOverview | null | undefined>(undefined)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!on) return
    let alive = true
    loadInvites()
      .then((d) => alive && setData(d))
      .catch((e) => {
        if (!alive) return
        trackFailure('invite', e, { step: 'load' })
        setData((d) => d || null)
      })
    return () => {
      alive = false
    }
  }, [on, tick])
  return { data, setData, retry: () => (setData(undefined), setTick((n) => n + 1)) }
}

/** Скопировать ссылку: одна на кнопку, поле и карточку в списке. */
export function useCopyInvite() {
  const t = useT()
  return async (link: string) => {
    const ok = !!link && (await copyText(link))
    showToast(ok ? t('Ссылка скопирована — отправь другу') : t('Не удалось скопировать'), ok ? 'ok' : 'error')
  }
}

/** Рост вещей по ступеням. */
const ART = [58, 64, 70, 66, 108, 152]
/** То же под знаменем: главное там — оно само. */
const FLAG_ART = [54, 48, 48, 62, 62, 72]

const count = (n: number, t: ReturnType<typeof useT>) => (n % 10 === 1 && n % 100 !== 11 ? t('друг') : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? t('друга') : t('друзей'))

/** Место друга на дорожке: лицо пришедшего, лицо и часы того, кто ещё играет, или пустое. */
function Seat({ f, need }: { f?: InviteFriend; need: number }) {
  const t = useT()
  if (!f) return <span className="ib-seat" />
  const done = f.status === 'qualified'
  const part = Math.min(1, f.playSeconds / Math.max(1, need))
  return (
    <span className={'ib-seat ' + (done ? 'ok' : 'wait')} data-private aria-label={(f.nickname || t('Игрок')) + (done ? '' : ', ' + Math.round(part * 100) + '%')}>
      <Head nick={f.nickname || undefined} size={48} />
      {done ? null : <i style={{ width: Math.round(part * 100) + '%' }} />}
    </span>
  )
}

/** «Обоим»: что приходит и тебе, и другу. */
function Both({ list, need }: { list: InviteBoth[]; need: number }) {
  const t = useT()
  const text = (b: InviteBoth) => (b.when === 'joined' ? t('Друг зашёл') : b.when === 'hour' ? (need === 3600 ? t('Сыграл час') : t('Сыграл {n} ч', { n: Math.round(need / 360) / 10 })) : t('Вместе {n} ч', { n: b.hours ?? 0 }))
  return (
    <div className="ib-two">
      <small>{t('Обоим')}</small>
      {list.map((b) => (
        <span key={b.when}>
          <b>{text(b)}</b>
          {b.plusDays ? (
            <span className="ivp-plus" style={{ '--ra-size': '44px' } as CSSProperties} aria-label={daysText(b.plusDays) + ' PLUS'}>
              <b>{b.plusDays}</b>
              <PlusMark height={12} />
            </span>
          ) : null}
          {b.chest ? chestArt(b.chest, 48) : null}
        </span>
      ))}
    </div>
  )
}

/** Ступень: чем больше друзей, тем она выше, шире и ярче; на последних двух — сияние. */
function Step({ tier, from, i, done, came, need, next }: { tier: InviteTier; from: number; i: number; done: number; came: InviteFriend[]; need: number; next: boolean }) {
  const t = useT()
  // Со знаменем под ним стоит главное: сундук, подписка и «Легенда». Остальные значки ступени приходят как раньше.
  const arts = tier.banner ? tierArts({ ...tier, perks: tier.perks.filter((p) => p.id === LEGEND) }, FLAG_ART[i] ?? 84, t) : tierArts(tier, ART[i] ?? 120, t)
  const left = Math.max(0, tier.friends - done)
  const seats = tier.friends - from
  return (
    <li className={'ib-step s' + i + (tier.reached ? ' got' : next ? ' next' : '')}>
      {i > 3 ? <i className="ib-rays" aria-hidden="true" /> : null}
      {tier.banner ? <InviteFlag tier={tier} came={came} /> : null}
      <span className="ib-arts">
        {arts.map((a) => (
          <span key={a.key} className="ib-art">
            {a.node}
            <small>{a.label}</small>
          </span>
        ))}
      </span>
      {seats <= 5 && !tier.banner ? (
        <span className="ib-seats">
          {Array.from({ length: seats }, (_, k) => (
            <Seat key={k} f={came[from + k]} need={need} />
          ))}
        </span>
      ) : null}
      <b className="ib-n">
        <strong>{tier.friends}</strong> {count(tier.friends, t)}
        {tier.reached ? <Icon id="i-check" flat /> : null}
      </b>
      {next ? <em className="ib-left">{t('ещё {n}', { n: left })}</em> : null}
    </li>
  )
}

function CodeField({ onApplied }: { onApplied: (d: InviteOverview) => void }) {
  const t = useT()
  const [code, setCode] = useState(takeInviteCode)
  const [busy, setBusy] = useState(false)
  const submit = () => {
    const value = normalizeInviteCode(code)
    if (!value || busy) return
    setBusy(true)
    applyInviteCode(value)
      .then((d) => (onApplied(d), showToast(t('Код друга принят'), 'ok', 'achievement')))
      .catch((e) => {
        trackFailure('invite', e, { step: 'apply' })
        showToast(apiErrorText(e, t('Не удалось ввести код')), 'error')
      })
      .finally(() => setBusy(false))
  }
  return (
    <div className="ib-code">
      <label className="input">
        <Icon id="i-key" />
        <input placeholder={t('Код друга')} value={code} maxLength={16} spellCheck={false} autoComplete="off" onChange={(e) => setCode(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </label>
      <button className="btn md secondary" data-track="invite_apply" disabled={busy || !normalizeInviteCode(code)} onClick={submit}>
        {t('Ввести')}
      </button>
    </div>
  )
}

/**
 * «Позвать друга»: слева ссылка и что получат оба, справа дорожка — места под друзей, а над ними приз. Лица пришедших
 * садятся на места, поэтому видно и кто пришёл, и сколько до следующего приза. Все награды и числа — из ответа службы.
 */
export function InviteBoard({ data, setData, retry }: { data: InviteOverview | null | undefined; setData: (d: InviteOverview) => void; retry: () => void }) {
  const t = useT()
  const copy = useCopyInvite()
  const nick = useGameNick((s) => s.accountNick)
  if (data === undefined) return <Skeleton kind="tile" n={6} />
  if (!data)
    return (
      <EmptyState icon="i-alert" title={t('Не удалось загрузить приглашения')}>
        <button className="btn md primary" data-track="invite_retry" onClick={retry}>
          <Icon id="i-restart" />
          {t('Повторить')}
        </button>
      </EmptyState>
    )
  const came = [...data.friends.filter((f) => f.status === 'qualified'), ...data.friends.filter((f) => f.status === 'pending')]
  const next = data.tiers.findIndex((x) => !x.reached)
  // Знамя достигнутой ступени — на спине у самого игрока; ступеней ещё нет — деревянное.
  const flag = data.tiers.some((x) => x.banner) ? data.tiers.filter((x) => x.reached && x.banner).pop()?.banner || 'wood' : null
  const duo = <img className="ib-duo" src="/lobby/duo@2x.webp" alt="" draggable={false} />
  const share = encodeURIComponent(data.link)
  const need = data.rules.playSeconds
  // Посоха в первый день нет (владелец 26.12.2026).
  const season = !firstDay() && data.season && (data.season.state !== 'none' || Date.parse(data.season.endsAt) > Date.now()) ? data.season : null
  return (
    <div className={'ib' + (data.tiers.some((x) => x.banner) ? ' flags' : '')} data-section="friends_invite">
      <section className="ib-call">
        {flag ? (
          <span className="ib-hero">
            <InviteFlagHero nick={nick} material={flag} friends={came.map((f) => ({ nickname: f.nickname, counted: f.status === 'qualified' }))} fallback={duo} />
          </span>
        ) : (
          duo
        )}
        {data.both?.length ? <Both list={data.both} need={need} /> : (
        <div className="ib-both">
          <span>
            <small>{t('Тебе')}</small>
            <b>
              +{data.perFriendPlusDays} <PlusMark height={20} />
            </b>
            <i>{t('{days} за друга', { days: daysText(data.perFriendPlusDays) })}</i>
          </span>
          <span>
            <small>{t('Другу')}</small>
            <b>
              +{INVITEE_PLUS_DAYS} <PlusMark height={20} />
              <RewardArt reward={{ kind: 'CHEST', tier: 'COMMON' }} size={44} />
            </b>
            <i>{t('{days} и сундук', { days: daysText(INVITEE_PLUS_DAYS) })}</i>
          </span>
        </div>
        )}
        <button className="ib-link" data-private data-track="invite_link_field" onClick={() => void copy(data.link)}>
          {data.link.replace(/^https:\/\//, '')}
        </button>
        <button className="btn lg fh-go ib-copy" data-track="invite_copy_link" onClick={() => void copy(data.link)}>
          <Icon id="i-copy" />
          {t('Скопировать')}
        </button>
        <div className="ib-share">
          <button className="tg" data-track="invite_share_tg" onClick={() => openExt('https://t.me/share/url?url=' + share)}>
            Telegram
          </button>
          <button className="vk" data-track="invite_share_vk" onClick={() => openExt('https://vk.com/share.php?url=' + share)}>
            VK
          </button>
          <button
            className="ds"
            data-track="invite_share_discord"
            onClick={() => {
              void copy(data.link)
              openExt('https://discord.com/channels/@me')
            }}
          >
            Discord
          </button>
        </div>
        {data.canApply ? <CodeField onApplied={setData} /> : null}
        {data.friends.length ? (
          <ul className="ib-came" data-private>
            {came.map((f, i) => (
              <li key={(f.nickname || '') + i} className={f.status}>
                <Head nick={f.nickname || undefined} size={40} />
                <span>
                  <b>{f.nickname || t('Игрок')}</b>
                  <small>{friendStatusText(f, need)}</small>
                </span>
                {f.status === 'qualified' ? <Icon id="i-check" flat /> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <section className="ib-way">
        <header>
          <b>
            {t('Пришли: {n}', { n: data.qualified })}
          </b>
          {data.earned.plusDays ? (
            <span>
              +{daysText(data.earned.plusDays)} <PlusMark height={16} />
            </span>
          ) : null}
        </header>
        {season ? (
          <Suspense fallback={null}>
            <SeasonGift gift={season} />
          </Suspense>
        ) : null}
        <ol>
          {data.tiers.map((x, i) => (
            <Step key={x.friends} i={i} tier={x} from={data.tiers[i - 1]?.friends ?? 0} done={data.qualified} came={came} need={need} next={i === next} />
          ))}
        </ol>
      </section>
    </div>
  )
}
