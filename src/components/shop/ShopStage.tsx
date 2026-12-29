import { ShotImg } from './LoopShot'
import { LOOK_EVENT } from '../../lib/gameProfile'
import { useLookTick } from '../../lib/useLookTick'
import { stampSkin } from '../../lib/skinStamp'
import { whenNear } from '../../lib/near'
import { NO_GL, PORTRAIT_FEET, SHOP_FEET, SHOP_FILL } from '../../lib/shopFrame'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Suspense, lazy, type ReactNode } from 'react'
import { heroEnd, heroStep } from '../../lib/heroTiming'
import { lobby3dAllowed, useIdle3d } from '../../lib/lazy3d'
import { loadWardrobe } from '../../lib/gameProfile'
import { wornSlim } from '../../lib/lobbySkin'
import { ownLook } from '../../lib/ownLook'
import { outfitShot, shotAspect, type OutfitShot } from '../../lib/outfitShotLazy'
import { SHOT_FEET, type ShotFocus } from '../../lib/outfitShotMeta'
import { getAccount } from '../../state/accounts'
import { useHasMillida } from '../../state/auth'
import type { ItemRef } from '../../lib/rubies'
import type { SkinTry } from '../../lib/shopTry'
import { FlatFigure } from '../character/FlatFigure'
import { ItemCardArt } from './ItemCardArt'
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
        .then(async (w) => (w.active.skinUrl ? { url: await stampSkin(w.active.skinUrl), slim: await wornSlim(w.active.skinUrl, w.active.model === 'slim') } : null))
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
        const look = await ownLook((getAccount() || { nick: '' }).nick || 'MHF_Steve', signed)
        next = { url: await stampSkin(look.skin), slim: look.slim }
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
          <ItemCardArt item={it} />
        </span>
      ))}
    </span>
  )
}

/** Где у фигуры ноги (доля высоты кадра): живая сцена — lib/shopFrame, снимок — outfitSnapshot. */
export const STAGE_FEET = SHOP_FEET
const LOADER_GIVE_UP_MS = 8000

/** Пока живая фигура не пришла, на пьедестале тот же игрок плоской картинкой, как в лобби; силуэт — только пока неизвестен скин. */
export function StageGhost({ skin }: { skin?: SkinTry }) {
  const own = usePlayerSkin()
  const look = skin ?? own
  const [drawn, setDrawn] = useState(false)
  return (
    <>
      {drawn ? null : <span className="skel sv-ghost" aria-hidden="true" />}
      {look ? (
        <span className="sv-flat" style={{ bottom: (1 - STAGE_FEET) * 100 + '%' }}>
          <FlatFigure url={look.url} slim={look.slim} onReady={() => setDrawn(true)} />
        </span>
      ) : null}
    </>
  )
}
export { SHOT_FEET }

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
  skin,
  emoteReplay,
  lead = items.length === 1 ? items[0]!.code : '',
  behind,
  tone,
  fill = SHOP_FILL,
  whole,
  timed,
}: {
  on: boolean
  items: ItemRef[]
  className?: string
  placeholder?: ReactNode
  /** Окно вещи: пока модель грузится — значок загрузки в углу поверх `still`. */
  loader?: boolean
  /** Картинка вещи под значком загрузки (её превью из каталога, не снимок фигуры). Нет — на пьедестале ждёт сам игрок. */
  still?: ReactNode
  /** Примерка скина: этот скин вместо надетого. */
  skin?: SkinTry
  /** Растёт с каждым нажатием на жест: доигранный показывается снова. */
  emoteReplay?: number
  /** Код вещи, на которую смотрят: от неё зависит поза фигуры (lib/facing). */
  lead?: string
  /** Показать со спины: вещь за спиной видна сама, а не краем из-за плеча. */
  behind?: boolean
  /** Цвет задника: редкость вещи. */
  tone?: string
  /** Главный герой магазина: по нему меряем, за сколько он стал объёмным (lib/heroTiming). */
  timed?: boolean
  /** Рост фигуры, доля высоты сцены. */
  fill?: number
  /** Вещь видна целиком: высокая или широкая — фигура мельче `fill`, но ничего не уходит за край. */
  whole?: boolean
}) {
  const t = useT()
  const feet = whole ? PORTRAIT_FEET : STAGE_FEET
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
  const own = usePlayerSkin()
  const key = items.map((it) => it.code).join(',')
  const dress = useMemo(() => items.map((it) => ({ code: it.code })), [key])
  const allowed = lobby3dAllowed()
  const want3d = useIdle3d(on && vis, !!loader)
  // Видеокарта 3D не дала: на пьедестале стоит плоская фигура в своём скине, вещь — картинкой рядом.
  const noGl = dressed?.n === NO_GL
  const worn = skin ?? own
  const failed = !!items.length && dressed?.key === key && dressed.n === 0
  // Окно примерки (loader): вещь без модели не прячет игрока за плоской картинкой, а встаёт рядом превью.
  const bare = failed && !!loader && lobby3dAllowed()
  // Плоские превью стоят, пока фигура не одета: до загрузки three.js, при сбое 3D и на слабом ПК насовсем.
  const ready = dressed?.key === key && dressed.n > 0
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    setSettled(false)
    if (!ready) return
    const timer = window.setTimeout(() => setSettled(true), 280)
    return () => window.clearTimeout(timer)
  }, [ready, key])
  // Окно примерки: раз фигура уже показана, смена образа идёт за кадром без плоских значков вместо неё.
  const shownOnce = useRef(false)
  if (ready) shownOnce.current = true
  const [seen, setSeen] = useState(false)
  const hero = still === undefined
  // Герой магазина: чего он ждал, пока стоял плоским (lib/heroTiming).
  useEffect(() => {
    if (!timed) return
    if (want3d) heroStep('idle')
    if (ready) heroStep('dressed')
    if (noGl) heroEnd('nogl')
    else if (seen) heroEnd('shown')
  }, [on, timed, want3d, ready, noGl, seen])
  const hold = !!loader && (shownOnce.current || (hero && seen)) && allowed && !failed
  const flat = !!items.length && !hold && !bare && (failed || !allowed || !settled)
  // Without a WebGL context the figure never dresses: after a while the flat preview comes back instead of an endless spinner.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!loader) return
    const timer = window.setTimeout(() => setSlow(true), LOADER_GIVE_UP_MS)
    return () => window.clearTimeout(timer)
  }, [loader, key])
  // Вещь бывает готова раньше скина: до первого показа фигуры на пьедестале стоит `still`, а не пустота.
  const loading = !!loader && allowed && !noGl && !slow && (!seen || (flat && !failed))
  return (
    <div ref={ref} className={'sv-stage ' + className + ((failed && !bare) || !allowed ? ' is-flat' : '') + (loading ? ' is-loading' : '')} style={{ ['--fig-fill' as string]: fill * 100 + 1 + '%', ...(tone ? { ['--sh-tone' as string]: tone } : null) }}>
      <SceneBack feet={feet} />
      {want3d ? (
        <Suspense fallback={null}>
          <LobbyCharacter on={on && vis} shop early={timed} fill={fill} whole={whole} dress={dress} emoteReplay={emoteReplay} skinOverride={skin} lead={lead} behind={behind} onShown={() => setSeen(true)} onDressed={(n) => setDressed((was) => (was?.key === key && was.n === n ? was : { key, n }))} />
        </Suspense>
      ) : null}
      {noGl ? (
        <>
          {worn ? (
            <span className="sv-flat" style={{ bottom: (1 - feet) * 100 + '%' }}>
              <FlatFigure url={worn.url} slim={worn.slim} />
            </span>
          ) : null}
          {items.length ? (
            <span className="sv-fb-note">
              <ItemsFallback items={items} />
            </span>
          ) : null}
        </>
      ) : loading && hero ? (
        <StageGhost skin={skin} />
      ) : loading ? (
        <>
          {still}
          <span className="spin sv-stage-load" role="status" aria-label={t('Загрузка')} />
        </>
      ) : flat ? (
        (placeholder ?? <ItemsFallback items={items} />)
      ) : bare && lead ? (
        // Рядом с героем — только вещь под мышью: надетое, которое не доехало, висело отдельно от тела (26.12.2026).
        <span className="sv-fb-note">
          <ItemsFallback items={items.filter((x) => x.code === lead)} />
        </span>
      ) : allowed && !seen ? (
        <StageGhost skin={skin} />
      ) : null}
    </div>
  )
}

/** Снимок «ты в наборе» для карточки: скелетон, пока движок до неё не дошёл. */
export function SetShot({ items, focus = 'full' }: { items: ItemRef[]; focus?: ShotFocus }) {
  const skin = usePlayerSkin()
  const ref = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const [shot, setShot] = useState<OutfitShot | null | undefined>(undefined)
  const codes = items.map((it) => it.code)
  const key = codes.join(',')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return setNear(true)
    return whenNear(el, '500px 0px', () => setNear(true))
  }, [])
  useEffect(() => {
    if (!skin || !near) return
    let alive = true
    setShot(undefined)
    const box = ref.current?.getBoundingClientRect()
    // A moving item first arrives as one frame, its loop follows.
    const show = (r: OutfitShot | null) => alive && setShot(r)
    void outfitShot(skin.url, skin.slim, codes, focus, shotAspect(box?.width ?? 0, box?.height ?? 0), ref.current, show).then(show)
    return () => {
      alive = false
    }
  }, [skin?.url, skin?.slim, near, key, focus])
  // Игрок остаётся на карточке, даже если часть вещей не встала (нет модели): набор — это человек, а не россыпь значков.
  const flat = shot === null
  const partial = !!shot && shot.dressed === 0
  return (
    <span ref={ref} className="sv-shot" aria-hidden="true">
      <SceneBack feet={SHOT_FEET} />
      {/* Пока 3D-снимок рендерится — плоские превью вещей, а не пустая плитка. */}
      {shot === undefined ? <span className="skel sv-shot-skel" /> : flat ? <ItemsFallback items={items} /> : <ShotImg shot={shot!} />}
      {partial && !flat ? (
        <span className="sv-fb-note">
          <ItemsFallback items={items} />
        </span>
      ) : null}
    </span>
  )
}
