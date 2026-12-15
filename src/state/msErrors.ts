// What the player sees when the Microsoft sign-in is refused: what happened in a few words and one way out.
// The core's Russian text (engine/accounts/microsoft.rs) is the input; it is matched by its opening.
import { t } from '../i18n'

export type MsErrorId = 'no-licence' | 'no-java-profile' | 'no-xbox-profile' | 'child' | 'age' | 'region' | 'timeout'

export interface MsError {
  id: MsErrorId
  /** Up to six words. */
  title: string
  /** One line: what to do. */
  line: string
  /** The page that fixes it, if there is one. */
  fix: { url: string; label: string } | null
  /** The licence is missing: offer to play without it and to buy the game. */
  offline: boolean
  /** The failure is on the way, not on the account: the same button starts over. */
  retry: boolean
}

const PROFILE_URL = 'https://www.minecraft.net/msaprofile/mygames/editprofile'

/** Opening of the core's text -> what to show. null: an unknown text, shown as it is. */
export function msErrorFor(text: string): MsError | null {
  if (text.startsWith('На этом аккаунте Microsoft нет Minecraft') || /нет лицензии Minecraft/i.test(text)) {
    return { id: 'no-licence', title: t('На аккаунте нет Minecraft'), line: t('Купи игру или играй без лицензии.'), fix: null, offline: true, retry: false }
  }
  if (text.startsWith('На аккаунте нет профиля Java')) {
    return { id: 'no-java-profile', title: t('Нет профиля Java'), line: t('Создай ник на minecraft.net и войди снова.'), fix: { url: PROFILE_URL, label: t('Создать профиль') }, offline: false, retry: false }
  }
  if (text.startsWith('У этого аккаунта Microsoft нет профиля Xbox')) {
    return { id: 'no-xbox-profile', title: t('Нет профиля Xbox'), line: t('Создай его на xbox.com и войди снова.'), fix: { url: 'https://account.xbox.com/', label: t('Создать на xbox.com') }, offline: false, retry: false }
  }
  if (text.startsWith('Детский аккаунт Microsoft')) {
    return { id: 'child', title: t('Детский аккаунт'), line: t('Взрослый должен разрешить онлайн-игру в семье.'), fix: { url: 'https://account.microsoft.com/family', label: t('Открыть семью') }, offline: false, retry: false }
  }
  if (text.startsWith('Аккаунту нужна проверка возраста')) {
    return { id: 'age', title: t('Нужна проверка возраста'), line: t('Пройди её на xbox.com и войди снова.'), fix: { url: 'https://www.xbox.com/', label: t('Открыть Xbox') }, offline: false, retry: false }
  }
  if (text.startsWith('Xbox недоступен в стране')) {
    return { id: 'region', title: t('Xbox недоступен в стране'), line: t('Для этого аккаунта вход не работает. Играй без лицензии.'), fix: null, offline: true, retry: false }
  }
  if (/нет связи|Время вышло|не ответила|временно ограничил|сейчас недоступны|timed? ?out/i.test(text)) {
    return { id: 'timeout', title: t('Microsoft не ответила'), line: t('Проверь интернет и попробуй ещё раз.'), fix: null, offline: false, retry: true }
  }
  return null
}
