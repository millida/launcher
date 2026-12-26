import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { gpuLite } from '../../lib/gpuLite'
import { liteOn } from '../../lib/liteMode'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { effectsEnabled, soundVolume } from '../../lib/sound'
import type { ItemRef } from '../../lib/rubies'
import type { Chest } from '../chest/reel/chest'
import type { ReelAt } from '../chest/reel/reels'
import { Icon } from '../Icon'
import { WearIcon } from './WearIcon'
import { Ruby } from '../Ruby'
import { intlTag, useT } from '../../i18n'
import { Shard } from './parts'
import { RARITY_NAME_SHORT, RARITY_TONE } from './rarity'
import { ShopStage, StageGhost } from './ShopStage'
import '../../styles/pixel/case-stage.css'

/** Лёгкая запись: окну уже этого полная ни к чему. */
const FULL_PX = 1300
/** На пьедестале вещь видна сразу: имя выходит следом за фигурой. */
const STAND_MS = 700
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Приз сундука, который открыли в игре: сам сундук уже позади, здесь только развязка. Есть ролик этого сундука — взрыв и герой
 * в вещи посреди его сцены (chest/reel, `bare`); нет ролика, сети или видеокарты — тот же герой на пьедестале с лучами, как в
 * магазине. Кнопки под героем, имя справа — места в обоих видах одни.
 */
export default function GamePrize({ reel, item, coins, title, onShown, onWear, onBack, onClose }: {
  reel: ReelAt | null
  item: ItemRef
  /** Рубины и осколки, выпавшие вместе с вещью. */
  coins: { kind: 'rubies' | 'shards'; amount: number }[]
  title: string
  onShown: () => void
  onWear: () => void
  onBack?: () => void
  onClose: () => void
}) {
  const t = useT()
  const [film, setFilm] = useState(() => !!reel && !calm() && !gpuLite())
  const [named, setNamed] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const chest = useRef<Chest | null>(null)
  const told = useRef(onShown)
  told.current = onShown

  useEffect(() => {
    if (!film || !reel || !host.current) return
    const box = host.current
    let live = true
    void Promise.all([import('../chest/reel/chest'), import('../chest/filmActor')]).then(
      ([player, { filmHero }]) => {
        if (!live) return
        const star = filmHero(item)
        chest.current = player.openChest(box, {
          ...reel,
          bare: true,
          small: liteOn() || window.innerWidth * Math.min(2, window.devicePixelRatio || 1) < FULL_PX,
          hero: () => star,
          picture: item.preview ?? undefined,
          audio: effectsEnabled() ? undefined : null,
          volume: soundVolume() / 100,
          onNamed: () => live && (setNamed(true), void star.then((s) => s.shown())),
          onError: (e) => console.warn('[chest] film', e),
          instead: () => live && setFilm(false),
        })
      },
      () => live && setFilm(false),
    )
    return () => {
      live = false
      chest.current?.dispose()
      chest.current = null
    }
  }, [film])
  useEffect(() => {
    if (film) return
    const id = window.setTimeout(() => setNamed(true), calm() ? 0 : STAND_MS)
    return () => window.clearTimeout(id)
  }, [film])
  useEffect(() => {
    if (named) told.current()
  }, [named])

  const skip = () => !named && chest.current?.skip()
  useEffect(() => {
    // Escape и Enter забираем себе (capture): иначе тем же нажатием закроется экран под сценой.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.stopPropagation(), onClose()
      else if ((e.key === 'Enter' || e.key === ' ') && !named) e.preventDefault(), e.stopPropagation(), skip()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const pal = RARITY_PALETTE[item.rarity]
  return createPortal(
    <div className={'cst gp ' + (film ? 'is-film' : 'is-stand')} role="dialog" aria-modal="true" aria-label={title} onPointerDown={skip}>
      {film ? <div ref={host} className="gp-film" /> : <ShopStage on items={[item]} loader still={<StageGhost />} tone={RARITY_TONE[item.rarity]} className="gp-stand" />}
      <button className="cst-x" aria-label={t('Закрыть')} onClick={onClose}>
        <Icon id="i-x" />
      </button>
      {named ? (
        <div className="cst-say gp-say">
          <span className="cst-rar" data-rar={item.rarity} style={{ background: pal.solid, color: pal.ink } as CSSProperties}>
            {RARITY_NAME_SHORT[item.rarity]}
          </span>
          <b className="cst-name">{item.name}</b>
          <span className="cst-own">
            <Icon id="i-check" />
            {t('Твоё')}
          </span>
          {coins.length ? (
            <span className="cst-poured">
              {coins.map((c) => (
                <span key={c.kind} className="cst-coins">
                  {c.kind === 'rubies' ? <Ruby size={30} /> : <Shard size={30} />}
                  <b>+{c.amount.toLocaleString(intlTag())}</b>
                </span>
              ))}
            </span>
          ) : null}
          <div className="cst-acts">
            <button className="btn lg primary" autoFocus data-track="case_wear" onClick={onWear}>
              <WearIcon />
              {t('Надеть')}
            </button>
            {onBack ? (
              <button className="btn lg secondary" data-track="game_chest_back" onClick={onBack}>
                <Icon id="i-play" flat />
                {t('Вернуться в игру')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
