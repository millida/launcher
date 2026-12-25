import { useEffect, useMemo, useState } from 'react'
import { collect, loadOwned, loadRarities, raritiesOf, type Owned, type Rarities, type Thing } from '../../lib/collection'
import { catalogNow, loadCosmeticCatalog, type CosmeticItem } from '../../lib/gameProfile'
import type { ProfileFlex } from '../../lib/profileFlex'

export interface Got { things: Thing[]; rare: Rarities; /** Мои коды — на чужой странице. */ mine: Set<string> | null }

const bare = (codes: readonly string[]): Owned => ({ items: [...codes], variants: {}, numbers: {} })

/**
 * Вещи игрока и общий счёт владельцев. undefined — ещё едут, null — узнать не вышло: пустой коллекции тогда не показываем.
 * `ref` — чья страница ('' — аккаунта нет или ждать рано), `known` — свои вещи, как их знает лаунчер, на случай без службы,
 * `versus` — с кем сравнить чужую.
 */
export function useCollection({ ref, flex, pins, known, versus }: { ref: string; flex: ProfileFlex | null; pins?: readonly string[]; known?: readonly string[] | null; versus?: string }): Got | null | undefined {
  const [got, setGot] = useState<{ ref: string; items: Owned | null; me: Owned | null; rare: Rarities | null; catalog: readonly CosmeticItem[] } | null>(null)
  const ready = !!flex && (!!ref || known !== undefined)
  useEffect(() => {
    if (!ready) return
    let alive = true
    const spare = known ? bare(known) : null
    void Promise.all([
      ref ? loadOwned(ref).catch(() => spare) : spare,
      versus ? loadOwned(versus).catch(() => null) : null,
      loadRarities().catch(() => null),
      catalogNow()?.items ?? loadCosmeticCatalog().then((c) => c.items, () => []),
    ]).then(([items, me, rare, catalog]) => alive && setGot({ ref, items, me, rare, catalog }))
    return () => {
      alive = false
    }
  }, [ref, versus, known, ready])
  const on = pins?.join() ?? ''
  return useMemo(() => {
    if (!got || got.ref !== ref || !flex) return undefined
    if (!got.items || !got.catalog.length) return null
    const rare = raritiesOf(got.rare, flex)
    return {
      things: collect(got.items, got.catalog, rare, on ? on.split(',') : []),
      rare,
      mine: got.me && new Set(collect(got.me, got.catalog, rare).map((x) => x.ref.code)),
    }
  }, [got, ref, flex, on])
}
