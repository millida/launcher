import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { SkinBody } from '../SkinBody'
import { RARITY_TONE, normRarity, rarityRank } from '../shop/rarity'
import { catalogNow, loadCosmeticCatalog, type CosmeticItem } from '../../lib/gameProfile'
import { useIdle3d } from '../../lib/lazy3d'
import { nickLookSkin } from '../../lib/lobbySkin'
import { ownLook } from '../../lib/ownLook'
import { outfitShot, type OutfitShot } from '../../lib/outfitShotLazy'
import { HERO_ASPECT } from '../../lib/outfitShotMeta'
import type { ProfileCard } from '../../lib/profile'
import { wornCodes, type ProfileFlex } from '../../lib/profileFlex'
import { useSnug } from '../../lib/snugArt'

const LobbyCharacter = lazy(() => import('../lobby/LobbyCharacter').then((m) => ({ default: m.LobbyCharacter })))

/** Снимок снят с широкими полями и крупнее карточки: растягивать его до рамки можно сильнее, чем превью вещи. */
const ZOOM = 6

export interface Look { skin: { url: string; slim: boolean } | null; codes: string[] | null; items: CosmeticItem[] }

/** Во что игрок одет: скин из карточки или по нику и надетые вещи каталога. codes = null — каталог ещё не ответил. */
export function useProfileLook(card: ProfileCard, nick: string, flex: ProfileFlex, /** Свой профиль: скин самого игрока, а не того, кто взял такой же ник. */ mine = false): Look {
  const current = flex.skins.find((s) => s.current)
  const own = card.skinUrl || current?.url || null
  const slim = card.skinUrl ? card.slim : (current?.slim ?? false)
  const [found, setFound] = useState<{ url: string; slim: boolean } | null>(null)
  useEffect(() => {
    if (own && !mine) return
    let alive = true
    void (mine ? ownLook(nick, true) : nickLookSkin(nick)).then((l) => alive && setFound({ url: l.skin, slim: l.slim }), () => {})
    return () => {
      alive = false
    }
  }, [own, nick, mine])
  const [catalog, setCatalog] = useState<readonly CosmeticItem[] | null>(() => catalogNow()?.items ?? null)
  useEffect(() => {
    if (catalog || !flex.worn.length) return
    let alive = true
    void loadCosmeticCatalog().then((c) => alive && setCatalog(c.items), () => alive && setCatalog([]))
    return () => {
      alive = false
    }
  }, [catalog, flex.worn.length])
  return useMemo(() => {
    const codes = !flex.worn.length ? [] : catalog ? wornCodes(flex.worn, catalog) : null
    return { skin: mine ? found : own ? { url: own, slim } : found, codes, items: codes && catalog ? codes.flatMap((c) => catalog.find((i) => i.id === c) ?? []) : [] }
  }, [own, slim, mine, found, catalog, flex.worn])
}

/** Свет за героем на картинке «Поделиться» — цвета самой редкой вещи на нём; без вещей спокойный синий. */
export function glowOf(items: readonly CosmeticItem[]): string {
  const best = items.map((i) => normRarity(i.rarity) ?? 'COMMON').sort((a, b) => rarityRank(b) - rarityRank(a))[0]
  return best && best !== 'COMMON' ? RARITY_TONE[best] : 'var(--m-rarity-rare)'
}

/**
 * Игрок живьём: та же фигура, что в магазине, только крупнее и всегда целиком. Голова идёт за курсором, раз в 10–15 секунд
 * своя поза, мышью его можно повернуть. Пока 3D не готово и там, где его нет, стоит снимок в том же образе.
 */
export function ProfileHero({ nick, look, own, number = null, trying = null }: { nick: string; look: Look; own: boolean; /** Лучший номер среди вещей на нём: пьедестал. */ number?: number | null; /** Вещь, на которую навели: стоит на герое вместо своей с того же места. */ trying?: string | null }) {
  const box = useRef<HTMLDivElement>(null)
  const { skin, codes } = look
  const key = codes?.join(',') ?? null
  const [shot, setShot] = useState<OutfitShot | null | undefined>(undefined)
  const [live, setLive] = useState(false)
  const [snug, fit] = useSnug(ZOOM)
  useEffect(() => {
    if (!skin || key === null) return
    let alive = true
    void outfitShot(skin.url, skin.slim, key ? key.split(',') : [], 'hero', HERO_ASPECT, box.current).then((s) => alive && setShot(s))
    return () => {
      alive = false
    }
  }, [skin?.url, skin?.slim, key])
  const want = useIdle3d(true)
  const dress = useMemo(() => {
    const on = key ? key.split(',') : []
    const slot = (code: string) => catalogNow()?.items.find((i) => i.id === code)?.slot
    const at = trying && !on.includes(trying) ? slot(trying) : null
    return [...(at ? on.filter((c) => slot(c) !== at).concat(trying!) : on)].map((code) => ({ code }))
  }, [key, trying])
  return (
    <div className={'pfh-hero' + (live ? ' is-live' : '')} ref={box}>
      <span className="pfh-body" role="img" aria-label={nick}>
        {shot ? <img src={shot.url} alt="" draggable={false} style={snug ?? { opacity: 0 }} onLoad={fit} /> : shot === null && skin ? <SkinBody url={skin.url} model={skin.slim ? 'slim' : 'default'} height={400} yaw={-0.35} /> : null}
      </span>
      {want && skin && key !== null ? (
        <Suspense fallback={null}>
          <LobbyCharacter on shop portrait number={number} cape={own ? undefined : null} dress={dress} skinOverride={skin} onShown={() => setLive(true)} onHidden={() => setLive(false)} />
        </Suspense>
      ) : null}
    </div>
  )
}
