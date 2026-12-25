import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FlatFigure } from '../character/FlatFigure'
import { SkinBody } from '../SkinBody'
import { picture } from '../../lib/wearReady'
import { useT } from '../../i18n'
import { LoadFail } from '../loadfail/LoadFail'
import { loadShowcase, showcaseSkinUrl, type ShowcaseCard, type ShowcaseKind } from '../../lib/skinShowcase'
import { ShopItemCard } from './ShopItemCard'
import { WearBtn } from './WearBtn'
import { useVirtualRows } from './useVirtualRows'
import { detectSlim, detectSlimFromUrl } from '../../lib/skinArms'
import '../../styles/pixel/shop-skins.css'


/** Выбранный скин каталога: фигура справа держит его, пока мышь на других карточках. */
export interface CatalogPick {
  name: string
  url: string
  slim: boolean
}

/**
 * Каталог скинов millida.net (/v2/players/showcase/list): категории, поиск, сетка.
 * Клик — примерка на фигуре справа, «Надеть» отдаёт скин вызывающему.
 */
/** Тонкие ли руки на картинке скина: разбирается один раз за сеанс. */
const slimOf = new Map<string, boolean>()

/** Проверка, что текстура скина грузится: плитка без картинки не показывается (QA-3 P2-6). */
function SkinProbe({ url, onBad }: { url: string; onBad: (url: string) => void }) {
  useEffect(() => {
    let live = true
    void picture(url).catch(() => live && onBad(url))
    return () => {
      live = false
    }
  }, [url, onBad])
  return null
}

/**
 * Фигура скина нашим 3D (снимок движка фигуры в PNG, с кешем, лениво и только у видимых плиток). Пока снимка нет —
 * плоская 2D-фигура по текстуре, пока нет и её — скелетон (QA-4 п.2, владелец 18.12.2026).
 */
export function SkinFig({ url, slim, height }: { url: string; slim: boolean; height: number }) {
  const [flat, setFlat] = useState(false)
  const [d3, setD3] = useState(false)
  // Картинка скина с карточки ждёт в памяти, и ширина рук уже известна: нажатие надевает скин на фигуру в том же кадре.
  useEffect(() => {
    void picture(url).then(
      (img) => slimOf.has(url) || slimOf.set(url, detectSlim(img)),
      () => {},
    )
  }, [url])
  return (
    <span className="ssk-fig" style={{ height }}>
      {flat || d3 ? null : <span className="skel ssk-fig-skel" aria-hidden="true" />}
      {d3 ? null : <FlatFigure url={url} slim={slim} height={height} onReady={() => setFlat(true)} />}
      <span className={'ssk-fig3d' + (d3 ? ' on' : '')}>
        <SkinBody url={url} model={slim ? 'slim' : 'default'} height={height} fallback={null} onReady={() => setD3(true)} />
      </span>
    </span>
  )
}

/**
 * Скин на витрине — та же карточка, что у вещей (приёмка 24.12.2026): фигура, имя, «Надеть». Фигуру справа меняет нажатие, а не
 * наведение: мышь шла к кнопке через чужие карточки, и герой переодевался в каждую (владелец 25.12.2026: «лагает при смене»).
 */
export function SkinCard({ url, slim, name, on, worn, act, extra, track, dataId, onPick }: {
  url: string
  slim: boolean
  name: string
  on: boolean
  worn?: boolean
  act: ReactNode
  extra?: ReactNode
  track: string
  dataId?: string
  onPick: () => void
}) {
  return (
    <ShopItemCard
      className="ssk"
      art={<SkinFig url={url} slim={slim} height={138} />}
      name={name}
      rarity="COMMON"
      noRarity
      act={act}
      extra={extra}
      selected={on}
      worn={worn}
      pressed={on}
      kind="skin"
      dataId={dataId}
      extraProps={{ 'data-track': track }}
      onPick={onPick}
      onEnter={noTry}
    />
  )
}

/** Под мышью карточка только щёлкает, как остальные. */
const noTry = () => {}

interface SkinHand {
  pick: (c: ShowcaseCard) => void
  wear: (c: ShowcaseCard) => void
  bad: (url: string) => void
}

/** A card of the feed. It is built anew when it changes, not with every row the player scrolls past. */
const FeedSkin = memo(function FeedSkin({ c, on, worn, hand }: { c: ShowcaseCard; on: boolean; worn: boolean; hand: SkinHand }) {
  const url = showcaseSkinUrl(c.textureId!)
  return (
    <SkinCard
      url={url}
      slim={c.model === 'slim'}
      name={c.name}
      on={on}
      worn={worn}
      track="shop_skin_try"
      onPick={() => hand.pick(c)}
      act={<WearBtn worn={worn} fixed track="shop_skin_cat_wear" onClick={() => hand.wear(c)} />}
      extra={<SkinProbe url={url} onBad={hand.bad} />}
    />
  )
})

/** Подборка с сервера одна на разделы и поиск: минуту живёт в памяти. */
const asked = new Map<ShowcaseKind, { at: number; ask: Promise<ShowcaseCard[]> }>()
function showcase(kind: ShowcaseKind): Promise<ShowcaseCard[]> {
  const was = asked.get(kind)
  if (was && Date.now() - was.at < 60_000) return was.ask
  const ask = loadShowcase(kind)
  asked.set(kind, { at: Date.now(), ask })
  ask.catch(() => asked.delete(kind))
  return ask
}

export function ShopSkinCatalog({ kind, q, pick, worn, onPick, onWear }: {
  /** «search» — поиск по всем трём подборкам сразу. */
  kind: ShowcaseKind | 'search'
  q: string
  /** Кто сейчас на фигуре справа. */
  pick: CatalogPick | null
  /** Адрес скина, надетого из подборок: он один на все разделы. */
  worn: string
  onPick: (p: CatalogPick) => void
  onWear: (p: CatalogPick) => void
}) {
  const t = useT()
  const [cards, setCards] = useState<ShowcaseCard[] | null>(null)
  const [failed, setFailed] = useState(false)
  /** Номер попытки: сеть упала — повторяем сами три раза, дальше кнопка «Повторить». */
  const [attempt, setAttempt] = useState(0)
  const [bad, setBad] = useState<Set<string>>(new Set())
  const onBad = useCallback((u: string) => setBad((b) => (b.has(u) ? b : new Set(b).add(u))), [])
  const [retryTick, setRetryTick] = useState(0)

  const idle = kind === 'search' && !q.trim()
  useEffect(() => {
    if (idle) return
    let live = true
    if (attempt === 0) setCards(null)
    setFailed(false)
    let retry: ReturnType<typeof setTimeout> | undefined
    const kinds: ShowcaseKind[] = kind === 'search' ? ['top', 'new', 'random'] : [kind]
    Promise.allSettled(kinds.map(showcase))
      .then((rs) => {
        if (!live) return
        const seen = new Set<string>()
        const all = rs.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((x) => x.textureId && !seen.has(x.textureId) && !!seen.add(x.textureId))
        const bad = rs.every((r) => r.status === 'rejected')
        if (bad && attempt < 3) {
          retry = setTimeout(() => setAttempt((a) => a + 1), 1500 * (attempt + 1))
          return
        }
        setCards(all)
        setFailed(bad)
      })
    return () => {
      live = false
      if (retry) clearTimeout(retry)
    }
  }, [kind, attempt, retryTick, idle])
  useEffect(() => setAttempt(0), [kind])

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    if (kind === 'search' && !n) return []
    return (cards ?? []).filter((c) => (!n || c.name.toLowerCase().includes(n)) && !bad.has(showcaseSkinUrl(c.textureId!)))
  }, [cards, q, kind, bad])

  const v = useVirtualRows(shown.length, { minCol: 170, gap: 12, overscan: 2, guess: 290, kin: 'skins' })
  // Скин встаёт на фигуру в том же нажатии; ширину рук картинка уточняет следом, и только если подборка ошиблась.
  const choose = (c: ShowcaseCard): CatalogPick => {
    const url = showcaseSkinUrl(c.textureId!)
    const p = { name: c.name, url, slim: c.model === 'slim' || slimOf.get(url) === true }
    onPick(p)
    if (!p.slim && !slimOf.has(url))
      void detectSlimFromUrl(url)
        .catch(() => false)
        .then((slim) => {
          slimOf.set(url, slim)
          if (slim && acting.current.pick?.url === url) onPick({ ...p, slim })
        })
    return p
  }
  const acting = useRef({ choose, onWear, pick })
  acting.current = { choose, onWear, pick }
  const hand = useMemo<SkinHand>(
    () => ({
      pick: (c) => void acting.current.choose(c),
      wear: (c) => acting.current.onWear(acting.current.choose(c)),
      bad: onBad,
    }),
    [onBad],
  )

  return (
    <div className="ssk-cat">
      {idle ? null : (
      <div ref={v.ref} className="ssk-grid" role="list" style={{ paddingTop: v.padTop, paddingBottom: v.padBottom }}>
        {cards === null
          ? Array.from({ length: 12 }, (_, i) => <span key={i} className="skel ssk-skel" aria-hidden="true" />)
          : shown.slice(v.from, v.to).map((c) => {
              const url = showcaseSkinUrl(c.textureId!)
              return <FeedSkin key={c.textureId + c.name} c={c} on={pick?.url === url} worn={worn === url} hand={hand} />
            })}
      </div>
      )}
      {failed && !shown.length && !idle ? (
        <LoadFail shape="section" retryKey={'skins:' + kind} track="shop_skin_retry" onRetry={() => { setCards(null); setAttempt(0); setFailed(false); setRetryTick((n) => n + 1) }} />
      ) : cards && !shown.length && !idle ? (
        <div className="ic-none">{t('Ничего не нашли')}</div>
      ) : null}
    </div>
  )
}
