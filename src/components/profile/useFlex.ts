import { useEffect, useState } from 'react'
import { t } from '../../i18n'
import { copyText } from '../../lib/clipboard'
import { fetchFlex, type ProfileFlex } from '../../lib/profileFlex'
import { showToast } from '../../state/ui'

/** Дольше этого страница новых чисел не ждёт: встаёт со старыми и уже не перестраивается под рукой. */
const WAIT_MS = 4000

/** Чем профиль хвастается. `undefined` — ещё грузится, `null` — службы нет или профиль закрыт: страница со старыми числами. */
export function useFlex(ref: string | null): ProfileFlex | null | undefined {
  const [got, setGot] = useState<{ ref: string; flex: ProfileFlex | null } | null>(null)
  useEffect(() => {
    if (!ref) return
    let alive = true
    const done = (flex: ProfileFlex | null) => {
      if (alive) setGot({ ref, flex })
      alive = false
    }
    const late = setTimeout(() => done(null), WAIT_MS)
    fetchFlex(ref).then(done, () => done(null))
    return () => {
      alive = false
      clearTimeout(late)
    }
  }, [ref])
  if (!ref) return null
  return got?.ref === ref ? got.flex : undefined
}

/** Ссылка на страницу игрока на сайте: там карточка «Поделиться» картинкой и роликом. */
export const copyProfileLink = (nick: string) =>
  void copyText('https://millida.net/u/' + encodeURIComponent(nick.toLowerCase())).then((ok) => ok && showToast(t('Ссылка скопирована')))
