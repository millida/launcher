import { loadCosmeticCatalog, loadCosmeticOwned } from '../../lib/gameProfile'
import type { ShopCard, ShopSource } from '../../lib/rubies'
import { catalogCards } from './Today'
import { collectionMembers, loadCollections } from './collectionData'
import { faceFirst } from './showcase'

/**
 * «Ещё к этому»: первая не купленная вещь с ценой из той же коллекции, что и только что купленная.
 * Данные те же, что у блока коллекций; нет коллекции или нечего докупать — null (кнопки не будет).
 */
export async function relatedCard(code: string, offers?: ReadonlySet<string>): Promise<[ShopCard, ShopSource] | null> {
  const [collections, catalog, owned] = await Promise.all([loadCollections(), loadCosmeticCatalog(), loadCosmeticOwned()])
  const have = new Set(owned.items)
  have.add(code)
  const base = catalog.items.find((c) => c.id === code)?.baseId ?? code
  const faces = faceFirst(catalog.items, have, offers)
  for (const c of collections) {
    if (!c.items.includes(code) && !c.items.includes(base)) continue
    const left = catalogCards(collectionMembers(c, faces), have).filter(([card]) => !card.owned && card.item.code !== code)
    if (left.length) return left[0]
  }
  return null
}
