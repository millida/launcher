import type { ItemRef, WelcomeGift } from '../../lib/rubies'
import type { DemoCatalogItem } from './demoGoods'

/**
 * ДЕМО ПОДАРКА НОВИЧКУ (только dev): `?preview=user&newbie=1` — нимб ждёт в лобби и магазине. Забранное помнится
 * до закрытия вкладки, поэтому перезагрузка показывает повторный вход, а новая вкладка — снова новичка.
 *   &halo=fail — первое «Забрать» отвечает ошибкой, второе выдаёт; &halo=down — служба не отвечает о подарке;
 *   &halo=slow — ответ идёт три секунды.
 */
const CODE = 'ANGEL_HALO'
const TAKEN_KEY = 'm-demo-halo'

export function demoWelcome(deps: { newbie: boolean; catalog: () => Promise<DemoCatalogItem[]>; worn: () => unknown[]; wear: (items: unknown[]) => void }) {
  const mode = () => new URLSearchParams(location.search).get('halo')
  let failed = false
  const taken = () => {
    try {
      return !deps.newbie || sessionStorage.getItem(TAKEN_KEY) === '1'
    } catch {
      return !deps.newbie
    }
  }
  const item = async (): Promise<ItemRef> => {
    const hit = (await deps.catalog().catch(() => [])).find((x) => x.id === CODE)
    return { code: CODE, name: hit?.name || 'Ангельский нимб', slot: hit?.slot || 'HAT', rarity: 'UNCOMMON', preview: hit?.preview ?? null }
  }
  return {
    taken,
    status: async (): Promise<WelcomeGift> => {
      if (mode() === 'down') throw new Error('http 503')
      return { item: await item(), claimed: taken() }
    },
    claim: async (): Promise<WelcomeGift> => {
      if (mode() === 'slow') await new Promise((r) => setTimeout(r, 3000))
      if (mode() === 'fail' && !failed) {
        failed = true
        throw new Error('http 503')
      }
      const it = await item()
      if (taken()) return { item: it, claimed: true, granted: false, equipped: false }
      try {
        sessionStorage.setItem(TAKEN_KEY, '1')
      } catch {}
      const worn = deps.worn() as { slot?: string }[]
      const free = !worn.some((w) => w.slot === it.slot)
      if (free) deps.wear([...worn, { id: it.code, slot: it.slot }])
      return { item: it, claimed: true, granted: true, equipped: free }
    },
  }
}
