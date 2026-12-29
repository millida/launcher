import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import '../../styles/pixel/buy-moment.css'
import { useT } from '../../i18n'
import { FragmentIcon, RarityPlate } from './rarityUi'
import { ItemCardArt } from './ItemCardArt'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { holdTry } from '../../lib/shopTry'
import { prefetchWear } from '../../lib/wearPrefetch'
import { playUiSound } from '../../lib/uiSound'
import { heroStage, landOnHero, useBuyMoment, type BuyMoment } from '../../state/buyMoment'
import { lookSlotOf, useShopLook } from '../../state/shopLook'
import { showToast } from '../../state/ui'
import type { ItemRef, Rarity } from '../../lib/rubies'
import { showReward } from '../reward/rewardBus'
import { rarityRank } from './rarity'
import { myCopies, numbered } from '../../lib/copy'
import { NewCopy } from '../copy/CopyMark'

/** Вспышка карточки, полёт, пауза между вещами набора, имя над героем — мс. */
const FLASH = 90
const FLY = 460
const FLY_BIG = 520
const COLLECT = 440
const NAME = 820
const NAME_BIG = 980
/** Сколько вещей набора летит по одной; остальные садятся вместе с последней. */
const MAX = 8

const calmNow = () => document.documentElement.classList.contains('m-lite') || window.matchMedia('(prefers-reduced-motion: reduce)').matches

interface Box { x: number; y: number; w: number; h: number }
const boxOf = (el: Element | null | undefined): Box | null => {
  const r = el?.getBoundingClientRect()
  return r && r.width > 4 && r.bottom > 0 && r.top < window.innerHeight ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
}
const bare = (code: string) => code.split('~')[0]!

/** Карточка на экране, с которой куплена вещь: сперва та же расцветка, потом та же вещь. */
function cardOf(code: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>('#s-rubies [data-almost], #s-rubies .sic[data-id], #s-rubies [data-id]')].filter((el) => boxOf(el))
  const id = (el: HTMLElement) => el.dataset.almost ?? el.dataset.id ?? ''
  return all.find((el) => id(el) === code) ?? all.find((el) => bare(id(el)) === bare(code)) ?? null
}

/** Куда на фигуре садится вещь: доли сцены (кадр постоянный — lib/shopFrame). */
const SEAT: Record<string, [number, number]> = { hat: [0.5, 0.33], wings: [0.5, 0.5], cape: [0.5, 0.56], back: [0.5, 0.52], pet: [0.74, 0.78], shoes: [0.5, 0.82], pants: [0.5, 0.72], aura: [0.5, 0.56] }
const seatOf = (it: ItemRef) => SEAT[lookSlotOf(it.slot, it.name) ?? ''] ?? [0.5, 0.54]

/** Дуга от карточки к герою: вещь взлетает, вырастает к середине пути и садится маленькой. */
function arc(from: Box, to: { x: number; y: number }): Keyframe[] {
  const x0 = from.x + from.w / 2
  const y0 = from.y + from.h / 2
  const lift = Math.min(170, 70 + Math.abs(to.x - x0) * 0.16)
  return Array.from({ length: 13 }, (_, i) => {
    const p = i / 12
    const e = p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2
    const x = (to.x - x0) * e
    const y = (to.y - y0) * e - Math.sin(p * Math.PI) * lift
    const s = 1 + Math.sin(p * Math.PI) * 0.28 - p * 0.3
    return { transform: `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(3)}) rotate(${(Math.sin(p * Math.PI * 2) * 7).toFixed(1)}deg)`, offset: p }
  })
}

export default function BuyMomentHost({ wear }: { wear: (items: ItemRef[]) => void }) {
  const now = useBuyMoment((s) => s.now)
  return now ? <Play key={now.id} m={now} wear={wear} /> : null
}

function Play({ m, wear }: { m: BuyMoment; wear: (items: ItemRef[]) => void }) {
  const t = useT()
  const top = m.items.reduce<Rarity>((b, it) => (rarityRank(it.rarity) > rarityRank(b) ? it.rarity : b), 'COMMON')
  const big = rarityRank(top) >= rarityRank('EPIC')
  // Мифическая и реликвия — той же комнатой, что финал сундука; набор всегда садится на героя.
  // На слабом ПК — тоже просто вспышка и посадка.
  const calm = useMemo(calmNow, [])
  const grand = !calm && m.items.length === 1 && rarityRank(top) >= rarityRank('MYTHIC')
  const flying = m.items.slice(0, MAX)
  const scene = useMemo(() => {
    const hero = heroStage()
    const box = boxOf(hero) ?? { x: window.innerWidth * 0.7, y: 120, w: 280, h: 420 }
    const middle: Box = { x: window.innerWidth / 2 - 70, y: window.innerHeight / 2 - 70, w: 140, h: 140 }
    const shared = m.from ? cardOf(m.from) : null
    const cards = flying.map((it) => shared ?? cardOf(it.code))
    return {
      hero, box,
      flashes: [...new Set(cards)].map((c) => boxOf(c)).filter((b): b is Box => !!b),
      bar: m.collect ? cards[0]?.querySelector<HTMLElement>('.rar-fbar-track') ?? null : null,
      from: cards.map((c) => boxOf(c?.querySelector('.sic-art')) ?? boxOf(c) ?? middle),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [hits, setHits] = useState(0)
  const [lit, setLit] = useState(false)
  const [out, setOut] = useState(false)
  const flyers = useRef<(HTMLSpanElement | null)[]>([])
  const skip = useRef<() => void>(() => {})

  useEffect(() => {
    const { hero } = scene
    const codes = m.items.map((it) => it.code)
    // Номер купленной вещи выдаёт отдельная ручка: к имени над героем он уже здесь.
    if (m.items.some((it) => numbered(it.rarity))) void myCopies(true)
    prefetchWear(m.items.map((it) => ({ code: it.code, variant: it.variant })))
    // Примеренная вещь слезает с героя: ей ещё лететь. Мышь под событием фигуру не переодевает.
    useShopLook.getState().dropCodes(codes)
    holdTry(true)

    const put = (it: ItemRef) => {
      const slot = lookSlotOf(it.slot, it.name)
      if (slot) useShopLook.getState().put({ slot, item: it, price: 0, owned: true })
    }
    const land = (i: number) => {
      const last = i >= flying.length - 1
      for (const it of last ? m.items.slice(i) : [flying[i]!]) put(it)
      const tone = RARITY_PALETTE[flying[i]!.rarity].tone
      if (hero) hero.dataset.moment = big ? 'big' : 'small'
      landOnHero({ tone, power: big ? 2 : 1 })
      playUiSound(last ? 'success' : 'select', true)
      setHits(i + 1)
      if (last) wear(m.items)
    }
    const end = () => {
      holdTry(false)
      if (hero) delete hero.dataset.moment
      useBuyMoment.setState((s) => (s.now?.id === m.id ? { now: null } : s))
      void m.more?.then((x) => x && showToast(t('Вещь твоя: {item}', { item: m.items[0]!.name }), 'ok', false, x))
    }

    const start = m.collect && !calm ? COLLECT : 0
    const plan: { at: number; run: () => void }[] = []
    if (scene.bar) plan.push({ at: 0, run: () => scene.bar?.querySelector<HTMLElement>('i')?.style.setProperty('width', '100%') })
    plan.push({ at: start, run: () => setLit(true) })
    if (grand) {
      const it = m.items[0]!
      plan.push({
        at: start + 170,
        run: () => {
          let worn = false
          showReward({
            level: 'big',
            items: [{ name: it.name, preview: it.preview, rarity: it.rarity }],
            onWear: () => void (worn = true),
            onDone: () => {
              if (!worn) return end()
              land(0)
              window.setTimeout(end, calm ? NAME : NAME_BIG)
            },
          })
          setOut(true)
        },
      })
    } else {
      const fly = big ? FLY_BIG : FLY
      const gap = flying.length > 1 ? Math.max(140, Math.min(260, 1300 / flying.length)) : 0
      flying.forEach((it, i) => {
        const from = start + FLASH + i * gap
        if (calm) return void plan.push({ at: start + FLASH + i * 90, run: () => land(i) })
        plan.push({
          at: from,
          run: () => {
            const [sx, sy] = seatOf(it)
            const el = flyers.current[i]
            if (!el) return
            el.style.visibility = 'visible'
            el.animate(arc(scene.from[i]!, { x: scene.box.x + scene.box.w * sx, y: scene.box.y + scene.box.h * sy }), { duration: fly, easing: 'linear', fill: 'forwards' })
          },
        })
        plan.push({
          at: from + fly,
          run: () => {
            const el = flyers.current[i]
            if (el) el.style.visibility = 'hidden'
            land(i)
          },
        })
      })
      const lastAt = calm ? start + FLASH + (flying.length - 1) * 90 : start + FLASH + (flying.length - 1) * gap + fly
      plan.push({ at: lastAt + (big ? NAME_BIG : NAME), run: end })
    }

    plan.sort((a, b) => a.at - b.at)
    let done = 0
    let timer = 0
    const born = performance.now()
    const step = () => {
      const now = performance.now() - born
      while (done < plan.length && plan[done]!.at <= now) plan[done++]!.run()
      if (done < plan.length) timer = window.setTimeout(step, Math.max(0, plan[done]!.at - now))
    }
    step()
    // Нажатие доигрывает всё сразу: вещь на герое, надета, событие закрыто.
    skip.current = () => {
      window.clearTimeout(timer)
      while (done < plan.length) plan[done++]!.run()
    }
    return () => {
      window.clearTimeout(timer)
      holdTry(false)
      if (hero) delete hero.dataset.moment
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (out) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      e.stopPropagation()
      skip.current()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [out])

  const { box } = scene
  const now = flying[Math.max(0, hits - 1)]!
  const tone = RARITY_PALETTE[(hits ? now : m.items[0]!).rarity].tone
  const px = (n: number) => Math.round(n) + 'px'
  const hole = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h], [box.x, box.y]].map(([x, y]) => px(x!) + ' ' + px(y!)).join(', ')
  const at = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h })
  const barBox = m.collect ? boxOf(scene.bar) : null
  const goal = scene.from[0]!
  return createPortal(
    <div className={'bm' + (big ? ' is-big' : '') + (calm ? ' is-calm' : '') + (out ? ' is-out' : '')} style={{ ['--bm' as string]: tone } as CSSProperties} role="status" aria-label={t('Вещь твоя: {item}', { item: m.items.map((it) => it.name).join(', ') })} onPointerDown={() => !out && skip.current()}>
      {big && !out ? <i className="bm-dim" style={{ clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${hole})` }} /> : null}
      {lit ? scene.flashes.map((b, i) => <i key={i} className="bm-flash" style={at(b)} />) : null}
      {barBox && !calm
        ? Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="bm-frag" style={{ left: barBox.x + (barBox.w * (i + 0.5)) / 8, top: barBox.y, ['--dx' as string]: px(goal.x + goal.w / 2 - barBox.x - (barBox.w * (i + 0.5)) / 8), ['--dy' as string]: px(goal.y + goal.h / 2 - barBox.y), animationDelay: 60 + i * 22 + 'ms' } as CSSProperties}>
              <FragmentIcon rarity={top} size={18} />
            </span>
          ))
        : null}
      {calm || grand
        ? null
        : flying.map((it, i) => {
            const f = scene.from[i]!
            const size = Math.min(150, Math.max(84, Math.min(f.w, f.h)))
            return (
              <span key={it.code} ref={(el) => void (flyers.current[i] = el)} className="bm-fly" style={{ left: f.x + f.w / 2, top: f.y + f.h / 2, width: size, height: size }}>
                <ItemCardArt item={it} />
              </span>
            )
          })}
      {hits ? (
        <div className="bm-hero" style={at(box)}>
          <i key={'r' + hits} className="bm-ring" />
          <i key={'h' + hits} className={'bm-hit' + (hits < flying.length ? ' is-soft' : '')} />
          <div key={'n' + hits} className="bm-name">
            <b>{now.name}</b>
            <RarityPlate rarity={now.rarity} />
            <NewCopy code={now.code} rarity={now.rarity} small />
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
