import { useEffect, useState } from 'react'
import { playLeftText, usePlayChests, usePlayChestsLive } from '../../state/playChests'
import { useT } from '../../i18n'
import { CASE_THEME } from './caseTheme'
import { ChestWindow } from './ChestWindow'
import { playContents, playContentsNow } from './caseContents'

/** Час игры — сундук (служба, PLAY_CHEST_EVERY_S). */
const EVERY_S = 3600

/** Указатель на строке лобби или на карточке: состав едет заранее. */
export const warmPlayChest = () => void playContents(usePlayChests.getState().view?.theme).catch(() => {})

/** Сундук за игру в том же окне, что и ящики: готов — «Забрать», рано — полоса до следующего часа игры. */
export function PlayChestWindow({ onClose }: { onClose: () => void }) {
  const t = useT()
  const view = usePlayChests((s) => s.view)
  const at = usePlayChests((s) => s.at)
  const busy = usePlayChests((s) => s.busy)
  usePlayChestsLive(true)
  const theme = view?.theme
  const [data, setData] = useState(() => playContentsNow(theme))
  const [failed, setFailed] = useState(false)
  const load = () => {
    setFailed(false)
    playContents(theme).then(setData, () => setFailed(true))
  }
  useEffect(load, [theme])
  // Смотрят, что внутри, — ролик открытия уже едет.
  const ready = !!view?.ready
  useEffect(() => {
    if (ready) void import('../chest/ChestFilm').then((m) => m.warmFilm(theme === 'newyear' ? 'newyear' : 'COMMON')).catch(() => {})
  }, [ready, theme])
  if (!view) return null
  const winter = theme === 'newyear'
  const left = view.nextInS === null ? null : Math.max(0, view.nextInS - Math.floor((Date.now() - at) / 1000))
  const name = winter ? t('Новогодний сундучок') : t('Сундук за игру')
  const claim = () => {
    onClose()
    void usePlayChests.getState().claim()
  }
  return (
    <ChestWindow
      label={name}
      name={name}
      tone={winter ? CASE_THEME.newyear! : CASE_THEME.play!}
      rarity="COMMON"
      chest={{ tier: 'COMMON', tint: winter ? '#e9eeff' : undefined }}
      items={data?.items ?? null}
      coins={data?.coins ?? []}
      heading={t('Фрагменты вещей')}
      failed={failed}
      onRetry={load}
      retryKey={'play-chest:' + (theme ?? '')}
      onClose={onClose}
      foot={
        view.ready ? (
          <button className="btn lg primary sv-pbtn" disabled={busy} data-track="play_chest_claim" onClick={claim}>
            {t('Забрать')}
            {view.ready > 1 ? ' ×' + view.ready : ''}
          </button>
        ) : left === null ? (
          <b className="cw-left">{t('Сундуки — завтра')}</b>
        ) : (
          <div className="cw-wait">
            <b className="cw-left">
              {t('Наиграй ещё {time}', { time: playLeftText(left) })}
            </b>
            <span className="cw-bar" role="progressbar" aria-valuemin={0} aria-valuemax={EVERY_S} aria-valuenow={EVERY_S - left}>
              <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, 1 - left / EVERY_S))})` }} />
            </span>
          </div>
        )
      }
    />
  )
}

export default PlayChestWindow
