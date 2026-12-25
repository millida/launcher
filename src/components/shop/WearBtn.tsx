import { useEffect, useState } from 'react'
import { loadCosmeticCatalog, loadWornCosmetics, wornBefore, type WornCosmetic } from '../../lib/gameProfile'
import { playerUuid } from '../../lib/playerUuid'
import { intlTag, useT } from '../../i18n'
import { TierMark } from '../TierMark'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'

/**
 * «Надеть» — главное действие: плотная зелёная кнопка. «Снять» — тихое: тёмная, со значком крестика.
 * Разница видна без чтения (владелец 23.12.2026). `fixed` — снять нельзя, только заменить другим.
 */
export function WearBtn({ worn, fixed, size = 'md', className = '', busy, track, onClick }: {
  worn: boolean; fixed?: boolean; size?: 'sm' | 'md' | 'lg'; className?: string; busy?: boolean; track: string; onClick: () => void
}) {
  const t = useT()
  const still = worn && fixed
  return (
    <button type="button" className={'btn ' + size + (worn ? ' secondary' : ' primary wear-on') + (className && ' ' + className)} disabled={busy || still} data-track={track}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}>
      {worn ? still ? <PxIcon name="check" size={12} /> : <Icon id="i-x" /> : null}
      {still ? t('Надето') : worn ? t('Снять') : t('Надеть')}
    </button>
  )
}

/** Метка на карточке: «Надето» — зелёная с галкой, «Куплено» — спокойная. */
export function OwnBadge({ worn }: { worn: boolean }) {
  const t = useT()
  return (
    <b className={'si-badge ' + (worn ? 'worn' : 'own')}>
      <PxIcon name="check" size={10} />
      {worn ? t('Надето') : t('Куплено')}
    </b>
  )
}

/** Вещь подписки: чья она и до какого числа твоя. */
export function SubBadge({ tier, until }: { tier: 'PLUS' | 'DIAMOND'; until: string }) {
  const t = useT()
  return (
    <b className={'si-badge sub' + (tier === 'DIAMOND' ? ' is-diamond' : '')}>
      <TierMark tier={tier} size={14} />
      {t('до {date}', { date: new Date(until).toLocaleDateString(intlTag(), { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' }) })}
    </b>
  )
}

const codesOf = (list: readonly WornCosmetic[]): ReadonlySet<string> => new Set(list.flatMap((x) => { const base = x.id.split('~')[0]!; return x.variant ? [x.id, base, base + '~' + x.variant] : [x.id, base] }))
/** Надетое ещё не узнали: это не то же самое, что «ничего не надето». */
export const WORN_UNKNOWN: ReadonlySet<string> = new Set()

/** Что надето сейчас: коды вещей и их базовые коды. */
export function useWorn(): ReadonlySet<string> {
  const [worn, setWorn] = useState<ReadonlySet<string>>(() => {
    const was = wornBefore()
    return was ? codesOf(was) : WORN_UNKNOWN
  })
  useEffect(() => {
    let alive = true
    const read = () =>
      // Цвет надетой вещи известен только с каталогом: без него в списке остался бы один базовый код.
      void Promise.all([playerUuid(), loadCosmeticCatalog().catch(() => null)])
        .then(([u]) => (u ? loadWornCosmetics(u) : []))
        .then((w) => alive && setWorn(codesOf(w)))
        .catch(() => alive && setWorn((was) => (was === WORN_UNKNOWN ? new Set<string>() : was)))
    read()
    window.addEventListener('m-worn-changed', read)
    return () => {
      alive = false
      window.removeEventListener('m-worn-changed', read)
    }
  }, [])
  return worn
}
