import { useEffect, useState, type CSSProperties } from 'react'
import { ChestLive } from '../daily/ChestLive'
import { playLeftText, usePlayChests, usePlayChestsLive } from '../../state/playChests'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { CASE_THEME } from './caseTheme'
import { useT } from '../../i18n'
import type { ItemRef } from '../../lib/rubies'
import { playContents } from './caseContents'
import { rarestItems } from './wardrobeLayout'
import { PlayChestWindow, warmPlayChest } from './PlayChestWindow'
import { ShelfItems } from './ShelfItems'
import '../../styles/pixel/ruby-packs.css'
import '../../styles/pixel/case-card.css'

/**
 * Сундук за игру — обычная карточка в общем ряду ящиков (владелец 19.12.2026): вместо цены — «Наиграй ещё N мин» с полоской,
 * когда готов — яркая «Открыть». Нажатие, как у ящиков, сначала показывает, что внутри (PlayChestWindow), забирает кнопка в окне.
 */
export function PlayChestCard() {
  const t = useT()
  const view = usePlayChests((s) => s.view)
  const at = usePlayChests((s) => s.at)
  const [look, setLook] = useState(false)
  const [list, setList] = useState<ItemRef[]>([])
  usePlayChestsLive(true)
  const theme = view?.theme
  const here = !!view
  useEffect(() => {
    if (!here) return
    let live = true
    playContents(theme)
      .then((d) => live && setList(rarestItems(d.items.map((w) => w.item), 12)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [here, theme])
  if (!view) return null
  const left = view.nextInS === null ? null : Math.max(0, view.nextInS - Math.floor((Date.now() - at) / 1000))
  const winter = view.theme === 'newyear'
  const name = winter ? t('Новогодний сундучок') : t('Сундук за игру')
  const pal = RARITY_PALETTE.COMMON
  const vars = { ['--rt' as string]: pal.tone, ['--ri' as string]: pal.ink, ['--ct' as string]: CASE_THEME.play } as CSSProperties
  return (
    <>
    <div
      id="shop-playchests"
      className={'rp rp-case is-free' + (view.ready ? ' is-best' : '')}
      data-kind="play_chest"
      style={vars}
      onPointerEnter={warmPlayChest}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) setLook(true)
      }}
    >
      <span className="mk-px-ring" />
      <div className="rcs-top">
        <span className="rcs-badge">{t('Бесплатно')}</span>
      </div>
      <button className="rp-art" aria-label={name} data-track="play_chest_contents" onClick={() => setLook(true)}>
        <span className="rcs" style={vars}>
          <span className="rcs-glow" aria-hidden="true">
            {[0, 1, 2, 3].map((k) => (
              <i key={k} style={{ ['--k' as string]: k } as CSSProperties} />
            ))}
          </span>
          <ShelfItems list={list} />
          <span className="rcs-chest">
            <ChestLive ready tier="COMMON" tint={winter ? '#e9eeff' : undefined} size={160} />
          </span>
        </span>
      </button>
      <b className="rp-name">{name}</b>
      {view.ready ? (
        <button className="rp-buy" data-track="play_chest_look" onClick={() => setLook(true)}>
          <span className="rb-l">{t('Открыть')}</span>
          <span className="rb-s">{t('Бесплатно')}</span>
        </button>
      ) : (
        <>
          <span className="rcs-prog" role="progressbar" aria-valuemin={0} aria-valuemax={view.limit} aria-valuenow={view.claimed + view.ready}>
            {Array.from({ length: view.limit }, (_, i) => (
              <i key={i} className={i < view.claimed + view.ready ? 'on' : ''} />
            ))}
          </span>
          <span className="rp-buy is-wait" aria-disabled="true">
            <span className="rb-l">{left !== null ? t('Наиграй ещё') : t('Сундуки — завтра')}</span>
            {left !== null ? <span className="rb-s">{playLeftText(left)}</span> : null}
          </span>
        </>
      )}
      <span className="rcs-sub" />
    </div>
    {look ? <PlayChestWindow onClose={() => setLook(false)} /> : null}
    </>
  )
}
