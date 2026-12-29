import { useEffect, useState, type CSSProperties } from 'react'
import { announceNow, nightAhead, useAnnounce } from '../../state/announce'
import { useNightChest } from '../../state/night'
import type { ItemRef } from '../../lib/rubies'
import { useT } from '../../i18n'
import { ChestLive } from '../daily/ChestLive'
import { openChestFlow } from '../daily/ChestOpen'
import { clockText } from '../announce/night/clock'
import { playContents } from './caseContents'
import { leftLabel } from './parts'
import { ShelfItems } from './ShelfItems'
import { rarestItems } from './wardrobeLayout'
import '../../styles/pixel/case-card.css'

const DAY_MS = 86_400_000
const VARS = { ['--rt' as string]: '#ffc531', ['--ri' as string]: '#1d1402', ['--ct' as string]: '#3a55d8' } as CSSProperties

/** Есть ли в ряду сундук новогодней ночи: лежит неоткрытый или служба уже назвала час. */
export function useNightCard(): boolean {
  const chest = useNightChest()
  useAnnounce((s) => s.rev)
  const night = nightAhead()
  return !!chest || (!!night && night.from > announceNow())
}

/**
 * Сундук новогодней ночи — обычная карточка ряда, «Бесплатно» и «Открыть», тот же путь, что у любого сундука (владелец
 * 26.12.2026: «именно в магазине, как открытие просто бесплатного сундука»). До ночи на месте кнопки отсчёт.
 */
export function NightCard({ busy }: { busy: boolean }) {
  const t = useT()
  const chest = useNightChest()
  const [, tick] = useState(0)
  const [list, setList] = useState<ItemRef[]>([])
  const night = nightAhead()
  const left = chest || !night ? 0 : night.from - announceNow()
  useEffect(() => {
    if (!left) return
    const id = window.setInterval(() => !document.hidden && tick((n) => n + 1), left < DAY_MS ? 1000 : 60_000)
    return () => window.clearInterval(id)
  }, [left > 0, left < DAY_MS])
  useEffect(() => {
    let live = true
    playContents('newyear')
      .then((d) => live && setList(rarestItems(d.items.map((w) => w.item), 12)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  if (!chest && left <= 0) return null
  return (
    <div className="rp rp-case is-free" data-kind="night_chest" style={VARS} onClick={(e) => chest && !busy && !(e.target as HTMLElement).closest('button') && openChestFlow([chest], true)}>
      <span className="mk-px-ring" />
      <div className="rcs-top">
        <span className="rcs-badge">{t('Бесплатно')}</span>
      </div>
      <span className="rp-art">
        <span className="rcs" style={VARS}>
          <span className="rcs-glow" aria-hidden="true">
            {[0, 1, 2, 3].map((k) => (
              <i key={k} style={{ ['--k' as string]: k } as CSSProperties} />
            ))}
          </span>
          <ShelfItems list={list} />
          <span className="rcs-chest">
            <ChestLive ready tier="COMMON" theme="newyear" size={160} />
          </span>
        </span>
      </span>
      <b className="rp-name">{t('Новогодняя ночь')}</b>
      {chest ? (
        <button className="rp-buy" disabled={busy} data-track="night_chest_open" onClick={() => openChestFlow([chest], true)}>
          <span className="rb-l">{t('Открыть')}</span>
          <span className="rb-s">{t('Бесплатно')}</span>
        </button>
      ) : (
        <span className="rp-buy is-wait" aria-disabled="true">
          <span className="rb-l">{t('Через {time}', { time: left < DAY_MS ? clockText(left) : leftLabel(left) })}</span>
        </span>
      )}
      <span className="rcs-sub" />
    </div>
  )
}
