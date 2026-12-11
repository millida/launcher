import { ShotImg } from './LoopShot'
import { LOOK_EVENT } from '../../lib/gameProfile'
import { useLookTick } from '../../lib/useLookTick'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Suspense, lazy, type ReactNode } from 'react'
import { lobby3dAllowed, useIdle3d } from '../../lib/lazy3d'
import { loadWardrobe } from '../../lib/gameProfile'
import { nickLookSkin, wornSlim } from '../../lib/lobbySkin'
import { outfitShot, shotAspect, type OutfitShot } from '../../lib/outfitShotLazy'
import { getAccount } from '../../state/accounts'
import { useHasMillida } from '../../state/auth'
import type { ItemRef } from '../../lib/rubies'
import { PxThumb } from './Sets'
import { toneStyle } from './parts'
import { rarityRank } from './rarity'
import { useT } from '../../i18n'

/**
 * Набор «на тебе» (магазин v3, 06.10.2026).
 *
 * ShopStage — живая 3D-сцена лобби (LobbyCharacter в режиме `shop`): вещи
 * набора поверх скина самого игрока, крутится мышью. SetShot — снимок той же
 * фигуры для карточек: один невидимый движок рендерит набор в PNG
 * (lib/outfitSnapshot). Не вышло 3D (модели не пришли, нет WebGL) — вместо
 * голого персонажа плоские превью вещей.
 */

// 3D-сцена (three.js) — отдельные чанки: витрина открывается с плоскими превью вещей,
// а живая фигура приходит после простоя; на слабом ПК — не приходит вообще.
const LobbyCharacter = lazy(() => import('../lobby/LobbyCharacter').then((m) => ({ default: m.LobbyCharacter })))

/** Скин игрока: из гардероба, иначе по нику. Смена скина или аккаунта (LOOK_EVENT) читает его заново:
 *  раньше первый ответ держался до перезапуска лаунчера. */
let skinAsked: Promise<{ url: string; slim: boolean } | null> | null = null
/** The last answer, so a tile mounted later starts with it: without it every tile of the feed redrew once more. */
let skinKnown: { signed: boolean; skin: { url: string; slim: boolean } } | null = null
if (typeof window !== 'undefined')
  window.addEventListener(LOOK_EVENT, () => {
    skinAsked = null
    skinKnown = null
  })
export function usePlayerSkin(): { url: string; slim: boolean } | null {
  const signed = useHasMillida()
  const lookTick = useLookTick()
  const [skin, setSkin] = useState<{ url: string; slim: boolean } | null>(() => {
    const known = skinKnown
    return known && known.signed === signed ? known.skin : null
  })
  useEffect(() => {
    let alive = true
    if (!skinAsked)
      skinAsked = loadWardrobe()
        .then(async (w) => (w.active.skinUrl ? { url: w.active.skinUrl, slim: await wornSlim(w.active.skinUrl, w.active.model === 'slim') } : null))
        .catch(() => {
          // A failed read is not remembered: the next screen asks again instead of the nick skin for good.
          skinAsked = null
          return null
        })
    const asked = skinAsked
    void asked.then(async (r) => {
      if (!alive) return
      let next: { url: string; slim: boolean }
      if (r) next = r
      else {
        const look = await nickLookSkin((getAccount() || { nick: '' }).nick || 'MHF_Steve')
        next = { url: look.skin, slim: look.slim }
      }
      if (!alive) return
      // A failed read or a look changed meanwhile clears skinAsked: such an answer is not remembered.
      if (skinAsked === asked) skinKnown = { signed, skin: next }
      setSkin((was) => (was && was.url === next.url && was.slim === next.slim ? was : next))
    })
    return () => {
      alive = false
    }
  }, [signed, lookTick])
  return skin
}

/** Главные вещи набора для запасной картинки: самые редкие, до четырёх. */
const lead = (items: ItemRef[], n: number) => [...items].sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity)).slice(0, n)

/** Запасная картинка: плоские превью вещей ровной сеткой. */
export function ItemsFallback({ items }: { items: ItemRef[] }) {
  const shown = lead(items, 4)
  return (
    <span className={'sv-fb n' + shown.length} aria-hidden="true">
      {shown.map((it) => (
        <span key={it.code} className="sv-fb-i" style={toneStyle(it)}>
          <PxThumb item={it} />
        </span>
      ))}
    </span>
  )
}

/** Где у фигуры ноги (доля высоты кадра): кадр живой сцены и снимка — в lobbyShopFrame / outfitSnapshot. */
export const STAGE_FEET = 0.86
const LOADER_GIVE_UP_MS = 8000
export const SHOT_FEET = 0.82

const SPARKS: [number, number, number][] = [
  [12, 18, 6], [22, 52, 4], [80, 14, 6], [88, 44, 4], [70, 30, 4], [30, 30, 4], [8, 70, 4], [93, 72, 6], [60, 8, 4],
]

/**
 * Задник сцены как у лобби: цвет темы набора, лучи и свет за фигурой, пол и
 * пиксельный подиум под ногами, редкие пиксели-искры. Свет — только в сцене
 * (docs/DESIGN-JUICE.md), UI вокруг остаётся плотным.
 */
export function SceneBack({ feet }: { feet: number }) {
  return (
    <span className="sv-scene" style={{ ['--feet' as string]: feet * 100 + '%' }} aria-hidden="true">
      <i className="sv-rays" />
      <i className="sv-glow" />
      {SPARKS.map(([x, y, s], i) => (
        <i key={i} className="sv-spark" style={{ left: x + '%', top: y + '%', width: s, height: s }} />
      ))}
    </span>
  )
}

/** Живая сцена набора. Засыпает, пока её не видно. */
export function ShopStage({
  on,
  items,
  className = '',
  placeholder,
  loader,
  still,
}: {
  on: boolean
  items: ItemRef[]
  className?: string
  placeholder?: ReactNode
  /** Окно вещи: пока модель грузится — значок загрузки в углу поверх `still`. */
  loader?: boolean
  /** Картинка вещи под значком загрузки (её превью из каталога, не снимок фигуры). */
  still?: ReactNode
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [vis, setVis] = useState(true)
  const [dressed, setDressed] = useState<{ key: string; n: number } | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => setVis(es.some((e) => e.isIntersecting)), { rootMargin: '160px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const key = items.map((it) => it.code).join(',')
  const dress = useMemo(() => items.map((it) => ({ code: it.code })), [key])
  const allowed = lobby3dAllowed()
  const want3d = useIdle3d(on && vis)
  const failed = !!items.length && dressed?.key === key && dressed.n === 0
  // Плоские превью стоят, пока фигура не одета: до загрузки three.js, при сбое 3D и на слабом ПК насовсем.
  const ready = dressed?.key === key && dressed.n > 0
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    setSettled(false)
    if (!ready) return
    const timer = window.setTimeout(() => setSettled(true), 280)
    return () => window.clearTimeout(timer)
  }, [ready, key])
  const flat = !!items.length && (failed || !allowed || !settled)
  // Without a WebGL context the figure never dresses: after a while the flat preview comes back instead of an endless spinner.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!loader) return
    const timer = window.setTimeout(() => setSlow(true), LOADER_GIVE_UP_MS)
    return () => window.clearTimeout(timer)
  }, [loader, key])
  const loading = !!loader && flat && allowed && !failed && !slow
  return (
    <div ref={ref} className={'sv-stage ' + className + (failed || !allowed ? ' is-flat' : '') + (loading ? ' is-loading' : '')}>
      <SceneBack feet={STAGE_FEET} />
      {want3d ? (
        <Suspense fallback={null}>
          <LobbyCharacter on={on && vis} shop dress={dress} onDressed={(n) => setDressed({ key, n })} />
        </Suspense>
      ) : null}
      {loading ? (
        <>
          {still}
          <span className="spin sv-stage-load" role="status" aria-label={t('Загрузка')} />
        </>
      ) : flat ? (
        (placeholder ?? <ItemsFallback items={items} />)
      ) : null}
    </div>
  )
}

/** Снимок «ты в наборе» для карточки: скелетон, пока движок до неё не дошёл. */
export function SetShot({ items }: { items: ItemRef[] }) {
  const skin = usePlayerSkin()
  const ref = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const [shot, setShot] = useState<OutfitShot | null | undefined>(undefined)
  const codes = items.map((it) => it.code)
  const key = codes.join(',')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return setNear(true)
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '60px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!skin || !near) return
    let alive = true
    setShot(undefined)
    const box = ref.current?.getBoundingClientRect()
    // A moving item first arrives as one frame, its loop follows.
    const show = (r: OutfitShot | null) => alive && setShot(r)
    void outfitShot(skin.url, skin.slim, codes, 'full', shotAspect(box?.width ?? 0, box?.height ?? 0), ref.current, show).then(show)
    return () => {
      alive = false
    }
  }, [skin?.url, skin?.slim, near, key])
  const flat = shot === null || (shot && shot.dressed === 0)
  return (
    <span ref={ref} className="sv-shot" aria-hidden="true">
      <SceneBack feet={SHOT_FEET} />
      {/* Пока 3D-снимок рендерится — плоские превью вещей, а не пустая плитка. */}
      {shot === undefined || flat ? <ItemsFallback items={items} /> : <ShotImg shot={shot!} />}
    </span>
  )
}
