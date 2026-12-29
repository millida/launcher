import { useState } from 'react'
import { Overlay } from '../v8/Overlay'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import { friendsText, type InviteFriend, type InviteTier } from '../../lib/referrals'
import { InviteFlagHero } from './InviteFlagHero'
import { reelOf } from '../chest/reel/reels'
import { tierArts } from './InviteTrack'
import { LEGEND, LegendBadge } from './LegendBadge'

/** Сундуки, у которых есть своё место: кадр из их ролика вместо маленькой картинки. */
const SCENES = ['DARK', 'MYTHIC']

/** Награда ступени крупно: знамя с лицами друзей — на своём герое, «Легенда» — у своего ника, рядом всё остальное. */
export default function TierLook({ tier, came, nick, onCall, onClose }: { tier: InviteTier; came: readonly InviteFriend[]; nick: string; onCall: () => void; onClose: () => void }) {
  const t = useT()
  const legend = tier.perks.some((p) => p.id === LEGEND)
  const scene = tier.chest && SCENES.includes(tier.chest) ? reelOf(tier.chest.toLowerCase()) : null
  const [torn, setTorn] = useState(false)
  const staged = !!scene && !torn
  const arts = tierArts({ ...tier, perks: tier.banner ? tier.perks.filter((p) => p.id === LEGEND) : tier.perks }, staged ? 80 : 96, t).filter((a) => !(staged && a.key === 'chest'))
  return (
    <Overlay center size={staged ? 820 : tier.banner ? 720 : 480} title={friendsText(tier.friends)} onClose={onClose} backdrop>
      <div className={'ft-look' + (tier.banner ? ' worn' : '')}>
        {tier.banner ? (
          <span className="ft-hero">
            {nick ? (
              <b data-private>
                <span>{nick}</span>
                {legend ? <LegendBadge size={32} /> : null}
              </b>
            ) : null}
            <InviteFlagHero nick={nick} material={tier.banner} friends={came.slice(0, tier.friends).map((f) => ({ nickname: f.nickname, counted: f.status === 'qualified' }))} fallback={<span className="ft-hero-wait skel" />} />
          </span>
        ) : null}
        <div className="ft-things">
          {staged ? (
            <span className="ft-scene">
              <img src={scene.base + scene.id + '-1.jpg'} alt="" draggable={false} onError={() => setTorn(true)} />
              <b>{tier.chestName}</b>
            </span>
          ) : null}
          {arts.map((a) => (
            <span key={a.key} className="ft-thing">
              {a.node}
              <small>{a.label}</small>
            </span>
          ))}
        </div>
      </div>
      <button className="btn lg fh-go ft-call" data-autofocus data-track="track_look_call" onClick={onCall}>
        <Icon id="i-plus" flat /> {t('Позвать')}
      </button>
    </Overlay>
  )
}
