import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { hasParticles } from '../../lib/cosmeticParticleData'
import '../../styles/pixel/shop-reveal.css'
import '../../styles/pixel/item-art.css'
import type { ItemRef } from '../../lib/rubies'
import { useVariantPreview } from '../../lib/variantArt'
import { artNow, itemArt, neverShot, warmItemArt } from '../../lib/itemArtLazy'
import { artMount } from '../../lib/itemArtStore'
import { usePackedArt } from '../../lib/itemPack'
import { whenNear } from '../../lib/near'
import { ItemArt } from './parts'
import { RARITY_SOLID, isShiny } from './rarity'

/** ?v=a — прежняя заливка с картинкой каталога (для сравнения); по умолчанию и при ?v=b — рендер вещи в нашем 3D. */
const FLAT = (() => {
  try { return new URLSearchParams(location.search).get('v') === 'a' } catch { return false }
})()

/** Только dev-сервер: готовые рендеры render-kit (/dev-renders, itemArtLazy) идут первыми у любой вещи, сборка их не заслоняет. */
const RENDER_KIT = import.meta.env.DEV && !!import.meta.hot

/** Картинки с CDN, уже показанные в этом сеансе: повторный заход ставит их без заглушки. */
const shown = new Set<string>()

/**
 * Превью вещи (владелец 19.12.2026 и 23.12.2026, приоритет — скорость). Картинка и объёмный снимок лежат в сборке
 * (lib/itemPack) и стоят с первого кадра. Вещь вышла после сборки: PNG каталога с CDN, а крылья, плащи и питомцев
 * поверх него плавно подменяет живой снимок (120 мс, ступенями), который просят за 700 px до экрана.
 */
export function ItemCardArt({ item }: { item: ItemRef }) {
  // Эмоция — тоже на своём герое и в движении (владелец 24.12.2026); пока лента кадров не готова, стоит крупная картинка каталога.
  if (item.slot === 'EMOTE') {
    const rest = <SolidArt item={item} />
    return (
      <Suspense fallback={rest}>
        <EffectArt item={item} rest={rest} />
      </Suspense>
    )
  }
  if (!hasParticles(item.slot)) return <SolidArt item={item} />
  return (
    <Suspense fallback={<span className="ica" data-rv="wait" />}>
      <EffectArt item={item} />
    </Suspense>
  )
}

const EffectArt = lazy(() => import('./EffectArt'))

/** Картинки этих плащей на CDN сняты на сером манекене: его голова торчала над плащом квадратом (владелец 24.12.2026). Кадр у всех один. */
const MANNEQUIN = /\/MILLIDA_(AURORA|STARFIELD|ENDER_PORTAL|LAVA|GOLD_DRAGON|NEON|OGONEK)_CAPE\b/

function SolidArt({ item }: { item: ItemRef }) {
  const [broken, setBroken] = useState(false)
  const src = useVariantPreview(item.preview, item.tintFrom, item.tintFrom ? item.color : null)
  const [near, setNear] = useState(false)
  const [loaded, setLoaded] = useState('')
  const ref = useRef<HTMLSpanElement>(null)
  const mount = artMount(item.slot)
  // A thing that is never shot must not wake the 3D scene either: a WebGL context for nothing in the middle of the scroll.
  const wants = !FLAT && !item.tintFrom && ((mount === 'solo' && !neverShot(item.code)) || (RENDER_KIT && mount !== null))
  const code = item.variant && !item.code.includes('~') ? item.code + '~' + item.variant : item.code
  const packed = usePackedArt(wants && !RENDER_KIT ? code : null, item.preview)
  const live = wants && packed === undefined
  const [made, setMade] = useState<{ code: string; url: string | null; still: boolean } | null>(null)
  const own = !live ? null : made && made.code === code ? made : madeNow(code)
  useEffect(() => {
    if (!live || !near || own) return
    let alive = true
    warmItemArt()
    void itemArt(code, ref.current, mount).then((url) => alive && setMade({ code, url, still: false }))
    return () => { alive = false }
  }, [live, near, code, own, mount])
  useEffect(() => {
    const el = ref.current
    if (!live || !el) return
    if (typeof IntersectionObserver === 'undefined') return setNear(true)
    return whenNear(el, '700px 0px', () => setNear(true))
  }, [live])
  const art = packed || (live && own ? own.url : null)
  if ((!item.preview && !art && packed !== null) || broken) return <ItemArt item={item} />
  // Снимок из сборки или из памяти стоит один; снятый только что проявляется поверх картинки каталога.
  const alone = !!packed || !!own?.still
  const ready = !!art || (!!src && (src === loaded || src.startsWith('blob:') || shown.has(src)))
  return (
    <span
      ref={ref}
      className={'ica' + (item.slot === 'EMOTE' ? ' ica-emote' : '')}
      data-cut={item.preview && MANNEQUIN.test(item.preview) ? 'head' : undefined}
      data-rv={ready ? 'done' : 'wait'}
      data-rare={isShiny(item.rarity) ? '' : undefined}
      data-art={art ? '3d' : undefined}
      style={{ ['--sh-solid' as string]: RARITY_SOLID[item.rarity] }}
    >
      {src && !(art && alone) && packed !== null ? (
        <img className="ica-png" src={src} alt="" decoding="async" draggable={false} onLoad={() => { shown.add(src); setLoaded(src) }} onError={() => !art && setBroken(true)} />
      ) : null}
      {art ? (
        <img
          key={art}
          className={'ica-3d' + (alone ? '' : ' in')}
          src={art}
          alt=""
          decoding="async"
          draggable={false}
          onAnimationEnd={() => setMade((m) => m && { ...m, still: true })}
          onError={() => (packed ? setBroken(true) : setMade({ code, url: null, still: true }))}
        />
      ) : null}
    </span>
  )
}

/** Живой снимок, снятый раньше в этом сеансе: ставится в первый кадр. */
function madeNow(code: string) {
  const url = artNow(code)
  return url ? { code, url, still: true } : null
}
