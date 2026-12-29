import { useT } from '../../i18n'
import { useBareSkin } from '../../state/bareSkin'
import { openSkinPick } from '../../state/skinPick'
import '../../styles/pixel/newbie.css'

/** Пока своего скина нет, рядом с белым человечком стоит эта кнопка (владелец 29.12.2026). */
export function SkinCta({ at }: { at: 'lobby' | 'shop' }) {
  const t = useT()
  const bare = useBareSkin((s) => s.bare)
  if (!bare) return null
  return (
    <button className={'btn md primary wear-on skin-cta at-' + at} data-sound="open" data-track="skin_cta" data-src={at} aria-haspopup="dialog" onClick={openSkinPick}>
      {t('Поставить скин')}
    </button>
  )
}
