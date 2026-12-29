import { useEffect, useState } from 'react'
import type { ChestTier, PendingChest, Rarity } from '../../lib/rubies'
import { useT } from '../../i18n'
import { CHEST_NAME } from '../daily/rewards'
import { contentsCase } from '../daily/nightChest'
import { filmKeyOf, nightChestOf } from '../daily/ChestOpen'
import { CASE_THEME } from './caseTheme'
import { ChestWindow } from './ChestWindow'
import { caseContents, contentsNow, playContents, playContentsNow } from './caseContents'
import { chestLookOf } from './Cases'
import { ownTierColor } from './OwnChestCards'

const RARITY: Record<ChestTier, Rarity> = { COMMON: 'COMMON', RARE: 'RARE', EPIC: 'EPIC', LEGEND: 'LEGENDARY' }

/** Свой сундук (пропуск, задание, подарок, «Мои сундуки») в том же окне «что внутри»: одна кнопка, за ней сразу ролик. */
export default function OwnChestWindow({ chest, count, onOpen, onClose }: { chest: PendingChest; count: number; onOpen: () => void; onClose: () => void }) {
  const t = useT()
  const { tier, theme, caseId } = chest
  const winter = theme === 'newyear'
  const inside = contentsCase(chest)
  const [data, setData] = useState(() => (inside ? contentsNow(inside) : playContentsNow(theme, tier)))
  const [failed, setFailed] = useState(false)
  const load = () => {
    setFailed(false)
    const play = () => playContents(theme, tier)
    // «Новогодний» уйдёт из магазина раньше, чем откроют последний ночной сундук.
    ;(caseId ? caseContents(caseId) : inside ? caseContents(inside).catch(play) : play()).then(setData, () => setFailed(true))
  }
  const film = caseId ?? filmKeyOf(chest)
  // Смотрят, что внутри, — ролик уже едет.
  const warm = () => void import('../chest/ChestFilm').then((m) => m.warmFilm(film)).catch(() => {})
  useEffect(() => {
    load()
    warm()
  }, [chest.id])
  const name = chest.title || (winter ? t('Новогодний сундучок') : t('{tier} сундук', { tier: CHEST_NAME[tier] }))
  return (
    <ChestWindow
      label={name}
      name={name}
      tone={winter ? CASE_THEME.newyear! : ownTierColor(tier)}
      rarity={RARITY[tier]}
      chest={caseId ? chestLookOf(caseId) : nightChestOf([chest]) ? chestLookOf('newyear') : { tier, tint: winter ? '#e9eeff' : undefined }}
      items={data?.items ?? null}
      coins={data?.coins ?? []}
      failed={failed}
      onRetry={load}
      retryKey={'own-chest:' + film}
      onClose={onClose}
      onWarm={warm}
      foot={
        <button className="btn lg primary sv-pbtn" autoFocus data-track="own_chest_start" onClick={onOpen}>
          {t('Открыть')}
          {count > 1 ? ' ×' + count : ''}
        </button>
      }
    />
  )
}
