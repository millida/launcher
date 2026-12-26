import type { CosmeticItem, CosmeticModelFile } from './gameProfile'
import rewards from '../components/cup/models/jan27/catalog.json'
import shop from '../components/cup/models/hp26/catalog.json'

// Только примерка в бете: не добавляем эти вещи в магазин и кэш аккаунта.
const images = import.meta.glob<string>('../components/cup/models/{jan27,hp26}/*.png', { query: '?url', import: 'default', eager: true })
const models = import.meta.glob<CosmeticModelFile>('../components/cup/models/{jan27,hp26}/{cup27_,hp26_}*.json', { import: 'default' })
const items = new Map<string, CosmeticItem>()
const files = new Map<string, () => Promise<CosmeticModelFile>>()
for (const [dir, catalog] of [['jan27', rewards], ['hp26', shop]] as const) {
  const root = `../components/cup/models/${dir}/`
  for (const row of catalog.items) {
    const model = models[root + row.model.replace(/^geometry\./, '') + '.json']
    const texture = images[root + row.texture]
    const emissive = 'emissive' in row && row.emissive ? images[root + row.emissive] : undefined
    if (!model || !texture) continue
    files.set(row.model, model)
    items.set(row.id, { id: row.id, name: row.name, slot: row.slot, access: 'EVENT', model: row.model, texture, emissive })
  }
}

export const fitModel = (id: string) => files.get(id)?.()

export async function fitCatalog(codes: string[], remote: (ids: string[]) => Promise<{ items: CosmeticItem[] }>) {
  const local = codes.flatMap((id) => items.get(id) ?? [])
  const other = codes.filter((id) => !items.has(id))
  return { items: other.length ? [...local, ...(await remote(other)).items] : local }
}
