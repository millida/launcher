import { lookOwner } from '../state/accounts'
import { api } from './api'
import { bumpLook, type WornCosmetic } from './gameProfile'
import { forgetWorn, noteWorn } from './lookHint'
import { splitVariantCode } from './variantNames'
import { normalizeHeadwear } from './wearSlots'

/** Карточка → пара для службы: код вещи и расцветка. */
function toServer(w: WornCosmetic): WornCosmetic {
  const { code, variant } = splitVariantCode(w.id)
  return variant ? { ...w, id: code, variant } : w
}

/// Гардероб целиком: сервер перезаписывает набор, поэтому шлём всё надетое, а
/// не разницу.
export function applyCosmetics(outfit: WornCosmetic[]): Promise<{ ok: boolean; applied: number }> {
  const items = normalizeHeadwear(outfit)
  return api<{ ok: boolean; applied: number }>('/cosmetics/wardrobe', {
    method: 'POST',
    body: JSON.stringify({ items: items.map(toServer) }),
  }).then((r) => {
    // Служба приняла всё — лобби надевает этот список сразу; приняла не всё — читает службу.
    if (r.ok && r.applied >= items.length) noteWorn(items, lookOwner())
    else forgetWorn(lookOwner())
    bumpLook()
    return r
  })
}
