import type { CosmeticItem, CosmeticModelFile } from './gameProfile'

/**
 * Items the launcher makes itself, outside the service catalogue: the invite flag with the faces of the
 * player's own friends. They go to the shots like any catalogue item, by code; the service knows nothing of them.
 */
const items = new Map<string, CosmeticItem>()
const models = new Map<string, CosmeticModelFile>()

export function putLocalCosmetic(item: CosmeticItem & { model: string }, file: CosmeticModelFile): void {
  items.set(item.id, item)
  models.set(item.model, file)
}

export const localCosmetic = (code: string): CosmeticItem | undefined => items.get(code)
export const localModel = (modelId: string): CosmeticModelFile | undefined => models.get(modelId)
