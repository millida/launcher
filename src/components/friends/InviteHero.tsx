import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { PlusMark } from '../premium/PlusMark'
import { openExt } from '../../lib/api'
import { giftColumns, inviteeGifts } from '../../lib/inviteGifts'
import { friendsText, tierRewardText } from '../../lib/referrals'
import type { InviteOverview } from '../../lib/referrals'
import { useT } from '../../i18n'

/// The first card of «Пригласить»: what each side gets, how far the ladder is, and the ways to send the link.
/// Every number is the server's (per-friend PLUS days, the ladder, the friend's gifts); nothing is invented here.
export function InviteHero({ data, onCopy }: { data: InviteOverview; onCopy: (text: string, what: string) => void }) {
  const t = useT()
  const nextTier = data.tiers.find((x) => !x.reached) ?? null
  const goal = nextTier ? nextTier.friends : data.tiers.length ? data.tiers[data.tiers.length - 1].friends : 0
  const q = data.qualified
  const share = encodeURIComponent(data.link)
  const gifts = inviteeGifts()
  return (
    <div className="card inv-card inv-hero">
      <div className="inv-title">
        <Icon id="i-users" />
        {t('Пригласи друга — получи PLUS')}
      </div>

      <div className="inv-bonuses">
        <div className="inv-bonus me">
          <span className="inv-bonus-cap">{t('Тебе')}</span>
          <span className="inv-bonus-big">
            <b>{'+' + data.perFriendPlusDays}</b>
            <PlusMark height={18} />
          </span>
          <small>{t('+{days} дн. PLUS за каждого друга', { days: data.perFriendPlusDays })}</small>
        </div>
        <div className="inv-bonus friend">
          <span className="inv-bonus-cap">{t('Другу')}</span>
          <span className="inv-bonus-gifts" style={giftColumns(gifts)}>
            {gifts.map((g) => (
              <span key={g.id} className="inv-bonus-gift">
                <Icon id={g.icon} />
                <b>{g.title}</b>
              </span>
            ))}
          </span>
        </div>
      </div>

      {goal ? (
        <div className="inv-goal">
          <span className="inv-goal-row">
            <b className="inv-goal-n">
              {q}
              <i>{' / ' + goal}</i>
            </b>
            <PxIcon name="users" size={14} />
            <span className="inv-goal-reward">{nextTier ? tierRewardText(nextTier) : friendsText(q)}</span>
          </span>
          <span className="inv-goal-bar" aria-hidden="true">
            <i style={{ width: Math.min(100, Math.round((q / goal) * 100)) + '%' }} />
          </span>
        </div>
      ) : null}

      <div className="inv-code-row">
        <span className="inv-code" data-private>
          {data.code}
        </span>
        <button className="btn sm primary" data-track="invite_copy_link" onClick={() => onCopy(data.link, t('Ссылка'))}>
          <Icon id="i-link" />
          {t('Копировать ссылку')}
        </button>
        <button className="btn sm secondary" data-track="invite_copy_code" onClick={() => onCopy(data.code, t('Код'))}>
          <Icon id="i-copy" />
          {t('Код')}
        </button>
        <button className="btn sm secondary" data-track="invite_share_tg" onClick={() => openExt('https://t.me/share/url?url=' + share)}>
          <Icon id="i-send" />
          Telegram
        </button>
        <button
          className="btn sm secondary"
          data-track="invite_share_discord"
          onClick={() => {
            onCopy(data.link, t('Ссылка'))
            openExt('https://discord.com/channels/@me')
          }}
        >
          <Icon id="i-msg" />
          Discord
        </button>
        <button className="btn sm secondary" data-track="invite_share_vk" onClick={() => openExt('https://vk.com/share.php?url=' + share)}>
          <Icon id="i-send" />
          VK
        </button>
      </div>
    </div>
  )
}
