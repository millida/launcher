import { ItemArt, toneStyle } from '../shop/parts'
import type { InviteOverview } from '../../lib/referrals'
import { intlTag, useT } from '../../i18n'
import '../../styles/pixel/invite-season.css'

/** Вещь месяца за друга: «Позови друга — получи Посох Деда Мороза». Свой чанк. */
export default function SeasonGift({ gift }: { gift: NonNullable<InviteOverview['season']> }) {
  const t = useT()
  const end = new Date(gift.endsAt).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })
  return (
    <div className="card inv-card inv-season" style={toneStyle(gift.item)}>
      <ItemArt item={gift.item} size="lg" />
      <span className="inv-season-txt">
        <b>{t('Позови друга — получи «{name}»', { name: gift.item.name })}</b>
        <small>
          {gift.state === 'granted'
            ? t('Вещь уже твоя')
            : gift.state === 'waiting'
              ? t('Друг засчитан, вещь придёт через 72 часа')
              : t('Друг должен наиграть час. Приглашения до {date}', { date: end })}
        </small>
      </span>
    </div>
  )
}
