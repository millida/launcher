import { Head } from '../Head'
import { showReward } from '../reward/RewardReveal'
import { t } from '../../i18n'

/** Новый друг — средний миг награды с его головой. */
export function newFriend(nick: string, avatar?: string | null) {
  showReward({
    level: 'mid',
    items: [{ name: nick, art: <Head nick={nick} src={avatar || undefined} size={56} /> }],
    kicker: t('Новый друг'),
    title: nick || t('Новый друг'),
    sub: t('Теперь в друзьях'),
  })
}
