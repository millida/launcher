import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { WearIcon } from '../shop/WearIcon'
import { ItemCardArt } from '../shop/ItemCardArt'
import { ShopStage } from '../shop/ShopStage'
import { FragBar } from '../shop/rarityUi'
import { RARITY_NAME_SHORT } from '../shop/rarity'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import type { CaseReward, ItemRef } from '../../lib/rubies'
import { playSound } from '../../lib/sound'
import { landOnHero } from '../../state/buyMoment'
import { lookSlotOf } from '../../state/shopLook'
import { wearNow } from '../../state/wearIntent'
import { intlTag, useT } from '../../i18n'
import type { Prize } from './filmPlan'
import { bestLook, rowSum, type Won } from './filmRow'
import { Coins, Verdict } from './verdict'
import '../../styles/pixel/chest-row.css'

const num = (n: number) => n.toLocaleString(intlTag())
const ART = { rubies: '/packs/ruby-cluster.png', shards: '/currency/shard.png' }
/** Мышь проехала мимо — вещь не переодеваем. */
const HOVER_MS = 70
const PAD_MS = 130
/** Рост героя, доля сцены. Высокий питомец и широкие крылья делают его мельче: вещь видна целиком. */
const HERO_FILL = 0.7
const BEHIND = new Set(['CAPE', 'BACK', 'WINGS'])

/** Место на теле: на одно место — одна вещь. Эмоцию не носят, её добавляют. */
const placeOf = (r: CaseReward): string | null => (r.item!.slot === 'EMOTE' ? null : (lookSlotOf(r.item!.slot, r.item!.name) ?? r.item!.slot))
const canWear = (r: CaseReward) => !!r.item && (r.kind !== 'fragments' || !!r.frag?.done)
/** «Олень — бело-коричневый» → «Олень»: цвет виден на самой вещи. */
const shortName = (it: ItemRef) => it.name.split(' — ')[0]!
const refOf = (it: ItemRef) => ({ code: it.code, variant: it.variant })

/**
 * Итог нескольких сундуков (владелец 26.12.2026: «нельзя навестись, рассмотреть каждый предмет»): слева свой герой, справа всё, что
 * выпало. Навёл — вещь сразу на герое, нажал — осталась; героя крутят рукой, вещь за спиной видна со спины. «Надеть» отвечает на месте.
 */
export function RowEnd({ row, again }: { row: readonly Prize[]; again?: ReactNode }) {
  const t = useT()
  const { things, rubies, shards } = useMemo(() => rowSum(row), [row])
  const best = useMemo(() => bestLook(things, placeOf), [things])
  const grid = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState(0)
  const [hov, setHov] = useState(-1)
  /** Место → код: что надето отсюда. */
  const [worn, setWorn] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState('')
  /** «Надеть всё лучшее»: на герое весь образ, пока не выбрали одну вещь. */
  const [all, setAll] = useState(false)
  const whole = all && hov < 0
  const cur = whole ? undefined : things[hov >= 0 ? hov : sel]
  const r = cur?.s.r
  const item = r?.item
  const pal = item && RARITY_PALETTE[item.rarity]

  // Модели всех вещей — сразу: наведение не ждёт сеть.
  useEffect(() => {
    void import('../../lib/wearPrefetch').then((m) => m.warmWear(things.map((x) => x.s.r.item!.code))).catch(() => {})
  }, [things])
  const timer = useRef(0)
  const hover = (i: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setHov(i), HOVER_MS)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const pick = (i: number) => {
    if (!things.length) return
    window.clearTimeout(timer.current)
    setHov(-1)
    setAll(false)
    setSel(((i % things.length) + things.length) % things.length)
    setWhy('')
  }
  const step = useRef((_by: number, _rows: boolean) => {})
  step.current = (by, rows) => {
    const cols = grid.current ? getComputedStyle(grid.current).gridTemplateColumns.split(' ').length : 1
    const to = sel + (rows ? by * cols : by)
    if (rows && (to < 0 || to >= things.length)) return
    pick(to)
    grid.current?.children[((to % things.length) + things.length) % things.length]?.scrollIntoView({ block: 'nearest' })
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0
      if (!by || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      e.stopPropagation()
      step.current(by, e.key === 'ArrowUp' || e.key === 'ArrowDown')
    }
    window.addEventListener('keydown', onKey, true)
    // Джойстик: крестовина и левый стик листают вещи.
    let held = false
    const pad = window.setInterval(() => {
      const p = Array.from(navigator.getGamepads?.() ?? []).find(Boolean)
      if (!p) return
      const x = (p.buttons[15]?.pressed ? 1 : 0) - (p.buttons[14]?.pressed ? 1 : 0) || (Math.abs(p.axes[0] ?? 0) > 0.6 ? Math.sign(p.axes[0]!) : 0)
      const y = (p.buttons[13]?.pressed ? 1 : 0) - (p.buttons[12]?.pressed ? 1 : 0) || (Math.abs(p.axes[1] ?? 0) > 0.6 ? Math.sign(p.axes[1]!) : 0)
      if ((x || y) && !held) step.current(x || y, !x)
      held = !!(x || y)
    }, PAD_MS)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.clearInterval(pad)
    }
  }, [])

  const isOn = (x: CaseReward) => !!x.item && worn[placeOf(x) ?? 'emote'] === x.item.code
  const wear = async (list: CaseReward[]) => {
    const items = list.flatMap((x) => (x.item && !isOn(x) ? [x] : []))
    if (busy || !items.length) return
    setBusy(true)
    setWhy('')
    const was = worn
    setHov(-1)
    setAll(list === best)
    // Ответ на нажатие — сразу: галочка, прыжок, звук. Служба откажет — вернём, как было, и скажем почему.
    setWorn({ ...worn, ...Object.fromEntries(items.map((x) => [placeOf(x) ?? 'emote', x.item!.code])) })
    playSound('success')
    landOnHero({ tone: RARITY_PALETTE[items[0]!.item!.rarity].tone, power: 1 })
    const a = await wearNow(items.map((x) => refOf(x.item!)), { landed: true, said: true })
    setBusy(false)
    if (a.ok) return
    setWorn(was)
    setAll(false)
    setWhy(a.why)
    playSound('error')
  }

  const look = useMemo(() => (whole ? best.map((x) => x.item!) : item ? [item] : []), [whole, best, item])
  const on = !!r && isOn(r)
  const allOn = best.length > 0 && best.every(isOn)
  return (
    <div className="cre" style={{ ['--rt' as string]: pal?.tone ?? '#3fb4ff' } as CSSProperties}>
      <div className="cre-hero">
        <ShopStage on items={look} lead={item?.code ?? ''} behind={!!item && BEHIND.has(item.slot)} fill={HERO_FILL} whole loader tone={pal?.tone ?? '#3fb4ff'} className="cre-stage" />
        {item && pal ? (
          <div className="cre-say" key={item.code}>
            <span className="cre-rar" style={{ background: pal.solid, color: pal.ink }}>
              {r!.kind === 'fragments' && !r!.frag?.done ? t('Фрагмент') : RARITY_NAME_SHORT[item.rarity]}
            </span>
            <b className="cre-name">{shortName(item)}</b>
            {r!.kind === 'fragments' ? <Verdict s={cur!.s} small /> : null}
          </div>
        ) : whole ? (
          <div className="cre-say" key="all">
            <b className="cre-name">{t('Надето')}</b>
          </div>
        ) : null}
      </div>
      <div className="cre-side">
        <div ref={grid} className="cre-grid" role="listbox" aria-label={t('Награды')} onPointerLeave={() => hover(-1)}>
          {things.map((x, i) => (
            <Tile key={x.s.r.item!.code} x={x} chosen={!whole && i === sel} on={isOn(x.s.r)} onEnter={() => hover(i)} onPick={() => pick(i)} />
          ))}
          {(['rubies', 'shards'] as const).map((k) => {
            const n = k === 'rubies' ? rubies : shards
            return n > 0 ? (
              <span key={k} className={'cre-tile is-coin is-' + k} onPointerEnter={() => hover(-1)}>
                <span className="cre-art"><img src={ART[k]} alt={k === 'rubies' ? t('Рубины') : t('Осколки')} decoding="async" draggable={false} /></span>
                <b>+{num(n)}</b>
                <span className="mk-px-ring" aria-hidden="true" />
              </span>
            ) : null
          })}
        </div>
        {why ? <p className="cre-why" role="alert">{why}</p> : null}
        <div className="cst-acts cre-acts">
          {r && canWear(r) ? (
            <button className={'btn lg primary cre-wear' + (on ? ' is-on' : '')} autoFocus aria-disabled={on || busy} data-track="case_row_wear" data-id={item!.code} onClick={() => void wear([r])}>
              {on ? <Icon id="i-check" /> : <WearIcon />}
              {on ? t('Надето') : t('Надеть')}
            </button>
          ) : null}
          {best.length > 1 ? (
            <button className={'btn lg secondary cre-wear' + (allOn ? ' is-on' : '')} aria-disabled={allOn || busy} data-track="case_row_wear_best" onClick={() => void wear(best)}>
              {allOn ? <Icon id="i-check" /> : null}
              {allOn ? t('Надето') : t('Надеть всё лучшее')}
            </button>
          ) : null}
          {again}
        </div>
      </div>
    </div>
  )
}

function Tile({ x, chosen, on, onEnter, onPick }: { x: Won; chosen: boolean; on: boolean; onEnter: () => void; onPick: () => void }) {
  const t = useT()
  const { r } = x.s
  const item = r.item!
  const pal = RARITY_PALETTE[item.rarity]
  return (
    <button type="button" role="option" aria-selected={chosen} className={'cre-tile' + (chosen ? ' on' : '')} style={{ ['--rt' as string]: pal.tone } as CSSProperties} data-nosound data-track="case_row_look" data-id={item.code} onPointerEnter={(e) => e.pointerType === 'mouse' && onEnter()} onClick={onPick}>
      <span className="cre-art"><ItemCardArt item={item} /></span>
      <b>{shortName(item)}</b>
      {x.n > 1 ? <span className="cre-n">×{x.n}</span> : null}
      {x.back ? <span className="cre-back"><Coins kind="shards" n={x.back} size={16} /></span> : null}
      {r.kind === 'fragments' && !r.frag?.done ? <span className="cre-frag"><FragBar have={r.frag?.have ?? 0} need={r.frag?.need ?? 1} rarity={item.rarity} gain={r.amount ?? 0} /></span> : null}
      {on ? <span className="cre-on" aria-label={t('Надето')}><Icon id="i-check" /></span> : null}
      <span className="mk-px-ring" aria-hidden="true" />
    </button>
  )
}

/** «3/10»: который сундук открывается. Сверху по центру, над роликом. */
export const RowCount = ({ at, of }: { at: number; of: number }) => (
  <span className="cst-row-n" aria-live="polite">
    <b>{at}</b>/{of}
  </span>
)
