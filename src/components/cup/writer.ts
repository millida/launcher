import type { CupService, PurchaseError, Snapshot } from './types'

// One write at a time. An unknown result is settled by the receipt; if even that stays unknown, the same action
// (same kind, item and price) goes again with the same key, so the service runs it at most once however late the
// first request lands. Any final answer forgets the key. Kept apart from the session so it can be tested alone.
export function createWriter(newKey: () => string = () => crypto.randomUUID()) {
  let unsettled: { what: string; requestId: string } | undefined
  return {
    /** `live`: the service is still the current one; a stale service never records an unsettled key. */
    async write(current: CupService, what: string, send: (requestId: string) => Promise<Snapshot>, live: () => boolean = () => true): Promise<Snapshot> {
      const requestId = unsettled?.what === what ? unsettled.requestId : newKey()
      try {
        let data: Snapshot
        try { data = await send(requestId) }
        catch (error) {
          if (error !== 'network') throw error
          const receipt = await current.receipt(requestId)
          if (!receipt) throw 'network'
          data = receipt
        }
        if (unsettled?.requestId === requestId) unsettled = undefined
        return data
      } catch (error) {
        const known = typeof error === 'string' && error !== 'network'
        if (known && unsettled?.requestId === requestId) unsettled = undefined
        if (!known && live()) unsettled = { what, requestId }
        throw (known ? error : 'network') as PurchaseError
      }
    },
    forget() { unsettled = undefined },
    /** The key kept for an unsettled action, for tests and diagnostics. */
    pending() { return unsettled ? { ...unsettled } : undefined },
  }
}
