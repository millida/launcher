/**
 * What has to end before a payment is created. The «author code» field registers here: a buyer types the code and
 * presses «Pay» without «Apply», and the author must still be bound before the payment exists.
 * Nothing here can stop a payment: failures are swallowed and a slow answer is not waited for.
 */
const WAIT_MS = 2500

const waiting = new Set<() => Promise<unknown>>()

export function onBeforePayment(finish: () => Promise<unknown>): () => void {
  waiting.add(finish)
  return () => {
    waiting.delete(finish)
  }
}

export async function beforePayment(waitMs = WAIT_MS): Promise<void> {
  if (!waiting.size) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs)
  })
  const work = Promise.allSettled([...waiting].map(async (finish) => finish()))
  await Promise.race([work, late])
  clearTimeout(timer)
}
