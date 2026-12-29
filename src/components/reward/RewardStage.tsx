import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { Shard } from '../shop/parts'
import { normRarity, RARITY_NAME_SHORT, rarityRank, shardWord, word } from '../shop/rarity'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { gpuLite } from '../../lib/gpuLite'
import { loadCosmeticCatalog } from '../../lib/gameProfile'
import { holdShelfChests } from '../daily/chestShelf'
import type { CaseReward, ItemRef, Rarity } from '../../lib/rubies'
import type { DropReward, Opening, Spot } from '../chest/fx/scene'
import { intlTag, useT } from '../../i18n'
import { RewardArt } from './RewardArt'
import { rewardTone, type RewardEntry, type RewardShown } from './rewardBus'
import '../../styles/pixel/case-stage.css'

/**
 * Большая награда (23.12.2026) — одна вселенная с открытием сундука: та же комната, вещь, рубины или осколки
 * падают в неё сверху с ударом и волной блоков и встают лицом к зрителю. Без рамки, маскота и повторов в тексте.
 * Движение — chest/fx/gift.ts. Скин, плащ и значок без модели падают рисунком поверх той же комнаты.
 */
const MAX = 8
const MODEL_MS = 2200

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const gemOf = (it: RewardEntry): CaseReward | undefined =>
  it.rubies != null ? { kind: 'rubies', amount: it.rubies } : it.shards != null ? { kind: 'shards', amount: it.shards } : undefined
/** Своего рисунка нет, а картинка каталога есть — вещь выйдет моделью. */
const solid = (it: RewardEntry) => !!gemOf(it) || (!it.art && !!it.preview)

/** CSS-цвет или var(--…) → #rrggbb для сцены. */
function hexOf(css: string): string {
  const el = document.createElement('i')
  el.style.color = css
  document.body.append(el)
  const g = document.createElement('canvas').getContext('2d')
  if (g) g.fillStyle = getComputedStyle(el).color
  el.remove()
  const hex = g?.fillStyle
  return typeof hex === 'string' && /^#[\da-f]{6}$/i.test(hex) ? hex : '#5bcb3f'
}

/** Места награды знают только картинку и имя: код вещи находим в каталоге, чтобы показать модель. */
async function refOf(it: RewardEntry): Promise<ItemRef> {
  const items = (await loadCosmeticCatalog().catch(() => null))?.items ?? []
  const byArt = items.find((c) => c.preview === it.preview || c.variants?.some((v) => v.preview === it.preview))
  const hit = byArt ?? items.find((c) => c.name === it.name)
  const variant = hit?.variants?.find((v) => v.preview === it.preview)?.name
  return { code: hit?.id ?? '', name: it.name, slot: hit?.slot ?? '', rarity: normRarity(it.rarity) ?? 'COMMON', preview: it.preview ?? null, ...(variant ? { variant } : {}) } as ItemRef
}

export function RewardStage({ r, onClose }: { r: RewardShown; onClose: () => void }) {
  const t = useT()
  const items = useMemo<RewardEntry[]>(() => (r.items.length ? r.items : [{ name: r.title || '', icon: 'trophy' }]), [r])
  const cards = items.slice(0, MAX)
  const more = items.length - cards.length
  const many = cards.length > 1
  const one = cards[0]!
  const gem = many ? undefined : gemOf(one)
  const top = cards.reduce<Rarity | undefined>((b, it) => (rarityRank(normRarity(it.rarity)) > rarityRank(b) ? normRarity(it.rarity) : b), undefined)
  const tone = r.tone ?? (gem ? (gem.kind === 'rubies' ? '#ff6a7e' : '#5fc0ff') : top ? RARITY_PALETTE[top].tone : rewardTone(r))
  const [fell, setFell] = useState<ReadonlySet<number>>(() => new Set())
  const [landed, setLanded] = useState(false)
  const [count, setCount] = useState(0)
  const [flat, setFlat] = useState(false)
  const [spots, setSpots] = useState<Spot[]>([])
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Opening | null>(null)
  const running = useRef<Promise<void> | null>(null)
  const closed = useRef(false)

  useEffect(() => {
    let live = true
    const release = holdShelfChests()
    const all = () => {
      if (!live) return
      setFell(new Set(cards.keys()))
      setCount(1)
      setLanded(true)
    }
    const noScene = () => {
      if (!live) return
      setFlat(true)
      all()
    }
    const fit = () => {
      const el = canvas.current
      const s = scene.current
      if (!el || !s) return
      s.setShift(0, 0)
      s.resize(el.clientWidth, el.clientHeight)
      setSpots(cards.map((_, i) => s.place(i)))
    }
    const run = async () => {
      if (gpuLite()) return noScene()
      const mod = await import('../chest/fx/scene')
      if (!live || !canvas.current) return
      const s = mod.createOpening(canvas.current, { tier: 'COMMON', color: hexOf(tone), calm: reduced(), bare: true, onLost: noScene })
      if (!s) return noScene()
      scene.current = s
      fit()
      const list = cards.map((it): DropReward => {
        const g = gemOf(it)
        return { gem: g, rarity: normRarity(it.rarity) ?? null, tone: hexOf(tone), item: !g && solid(it) ? refOf(it).then((ref) => mod.loadItem3D(ref, MODEL_MS)) : null }
      })
      // Модель грузится до броска: пустая комната ждёт её тёмной, а не роняет вещь по частям.
      await Promise.all(list.map((d) => d.item?.catch(() => null)))
      if (!live) return
      running.current = s.drop(list, {
        onFall: (i) => live && (fit(), setFell((was) => new Set(was).add(i))),
        onLand: (i) => live && i === cards.length - 1 && setLanded(true),
        onCount: (k) => live && setCount(k),
      })
      await running.current
      // Камера могла сменить план вместе с последней вещью (без движения — сразу): подписи встают по ней.
      if (live) fit()
      all()
    }
    void run().catch((e) => {
      console.warn('reward scene failed', e)
      noScene()
    })
    const ro = new ResizeObserver(fit)
    if (canvas.current) ro.observe(canvas.current)
    return () => {
      live = false
      ro.disconnect()
      release()
      scene.current?.dispose()
      scene.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const done = () => {
    if (closed.current) return
    closed.current = true
    onClose()
    r.onDone?.()
  }
  const wear = () => {
    r.onWear?.()
    done()
  }
  const tap = () => {
    if (landed) done()
    else if (running.current) void scene.current?.rush(running.current)
  }
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      done()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const rarity = many || gem ? undefined : normRarity(one.rarity)
  const title = r.title ?? (many ? t('Твоё: {n}', { n: items.length }) : one.name)
  // Над названием одна строка: откуда награда, а если не сказано — редкость.
  const from = r.kicker ?? (many ? t('Новые вещи') : undefined)
  const px = (i: number) => {
    const s = spots[i]
    return s ? s.w * (many ? (cards.length <= 4 ? 14 / (cards.length > 3 ? 20 : 24) : 12.4 / 17.4) : 17 / 60) : 0
  }

  return createPortal(
    <div className={'cst rwd' + (flat ? ' is-flat' : '') + (many ? ' is-many' : '')} style={{ ['--rt' as string]: tone } as CSSProperties} role="dialog" aria-modal="true" aria-label={title} onClick={tap}>
      <canvas ref={canvas} className="cst-gl" aria-hidden="true" />
      {flat ? (
        <div className="rwd-flat">
          {cards.map((it, i) => (
            <span key={i} className="rwd-pic">
              {it.shards != null ? <Shard size={many ? 80 : 180} /> : it.rubies != null && !many ? <Ruby size={180} /> : <RewardArt it={it} size={many ? 110 : 240} />}
              {many ? <b>{it.name}</b> : null}
            </span>
          ))}
        </div>
      ) : (
        cards.map((it, i) => {
          const spot = spots[i]
          if (!spot || !fell.has(i)) return null
          const size = Math.round(px(i))
          return (
            <span key={i} style={{ display: 'contents' }}>
              {solid(it) ? null : (
                <span className="rwd-drop" style={{ left: spot.x, top: spot.y, width: size, height: size }}>
                  <RewardArt it={it} size={it.art ? size : Math.round(size * 1.6)} />
                </span>
              )}
              {many && landed ? (
                <span className="cst-label" style={{ left: spot.x, top: spot.y, width: Math.min(230, spot.w - 8) }}>
                  <b>{it.name}</b>
                </span>
              ) : null}
            </span>
          )
        })
      )}
      <button className="cst-x" aria-label={t('Закрыть')} onClick={done}>
        <Icon id="i-x" />
      </button>
      {landed ? (
        <div className="cst-gift" onClick={(e) => (e.target as HTMLElement).closest('button') && e.stopPropagation()}>
          {from ? (
            <span className="cst-from">{from}</span>
          ) : rarity ? (
            <span className="cst-rar" data-rar={rarity} style={{ background: RARITY_PALETTE[rarity].solid, color: RARITY_PALETTE[rarity].ink }}>
              {RARITY_NAME_SHORT[rarity]}
            </span>
          ) : null}
          {gem ? (
            <b className="cst-name">
              +{Math.round((gem.amount ?? 0) * count).toLocaleString(intlTag())} {gem.kind === 'rubies' ? word(gem.amount ?? 0) : shardWord(gem.amount ?? 0)}
            </b>
          ) : (
            <b className="cst-name">{title}{more > 0 ? ' +' + more : ''}</b>
          )}
          {r.sub ? <span className="cst-note">{r.sub}</span> : null}
          <button className="btn lg primary cst-go" autoFocus onClick={r.onWear ? wear : done}>
            {r.onWear ? r.wearLabel || t('Надеть') : r.doneLabel || t('Круто')}
          </button>
          {r.onWear ? (
            <button className="btn secondary cst-later" onClick={done}>
              {t('Позже')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
