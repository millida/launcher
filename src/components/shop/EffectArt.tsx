import { useEffect, useRef, useState, type ReactNode } from 'react'
import { outfitShot, type OutfitShot } from '../../lib/outfitShotLazy'
import { whenNear } from '../../lib/near'
import type { ItemRef } from '../../lib/rubies'
import { ShotImg } from './LoopShot'
import { usePlayerSkin } from './ShopStage'
import { ItemArt } from './parts'

/** Кадр квадратный на всех местах: снимок, снятый для одной карточки, готов и для окна сундука. */
const EFFECT_ASPECT = 1

/** Снимки эффектов на стандартном герое (scripts/effect-art.mjs): стоят с первого кадра, пока нет снимка на своём, и там, где 3D нет. */
const STILLS = import.meta.glob<string>('../../data/effect-art/*.webp', { eager: true, query: '?url', import: 'default' })
const DIR = '../../data/effect-art/'
/** Снимок этой расцветки, иначе вещи, иначе первой её расцветки: у эффекта с цветами общего снимка нет. */
export function stillOf(code: string): string | undefined {
  const base = DIR + code.split('~')[0]
  return STILLS[DIR + code.replace('~', '__') + '.webp'] ?? STILLS[base + '.webp'] ?? STILLS[Object.keys(STILLS).find((k) => k.startsWith(base + '__')) ?? '']
}

/** Столько ждём снимок на своём герое. */
const OWN_WAIT_MS = 4000

/**
 * Эффект на витрине — на самом игроке. Сам по себе он россыпь точек: картинка каталога у «Бабочек» и «Падающих цветов» —
 * развёртка частиц без героя (владелец 23.12.2026). Снимок тот же, что у наборов (lib/outfitSnapshot).
 */
export default function EffectArt({ item, rest }: { item: ItemRef; /** Что стоит, пока снимка нет, и там, где 3D нет вовсе. */ rest?: ReactNode }) {
  const skin = usePlayerSkin()
  const ref = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const [shot, setShot] = useState<OutfitShot | null | undefined>(undefined)
  const [late, setLate] = useState(false)
  const code = item.variant && !item.code.includes('~') ? item.code + '~' + item.variant : item.code
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return setNear(true)
    return whenNear(el, '500px 0px', () => setNear(true))
  }, [])
  useEffect(() => {
    if (!skin || !near) return
    let alive = true
    const show = (r: OutfitShot | null) => alive && setShot(r)
    void outfitShot(skin.url, skin.slim, [code], 'full', EFFECT_ASPECT, ref.current, show).then(show)
    return () => {
      alive = false
    }
  }, [skin?.url, skin?.slim, near, code])
  // Картинка каталога снята на чужом герое: в одном ряду стояли свой скин и Стив и менялись на глазах. Ждём свой снимок, чужой — если его нет долго.
  useEffect(() => {
    if (!rest || !near || shot) return
    const id = window.setTimeout(() => setLate(true), OWN_WAIT_MS)
    return () => window.clearTimeout(id)
  }, [!rest, near, !shot])
  const still = rest ? undefined : stillOf(code)
  const live = shot?.dressed ? shot : null
  if (rest && !live) return shot === undefined && !late ? <span ref={ref} className="ica" data-rv="wait" /> : <span ref={ref} className="ica-rest">{rest}</span>
  if (!still && shot !== undefined && !live) return <ItemArt item={item} />
  return (
    <span ref={ref} className="ica ica-fx" data-rv={live || still ? 'done' : 'wait'}>
      {live ? <ShotImg shot={live} /> : still ? <img src={still} alt="" decoding="async" draggable={false} /> : null}
    </span>
  )
}
