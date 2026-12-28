// «Код автора» at checkout: what the buyer typed, what the service made of it and what to say. The same rules as on the site.
import { create } from 'zustand'
import { api } from './api'
import { apiErrorStatus } from './apiError'
import { isNotFound, loadCreator, publicCreator, type CreatorSupport } from './creator'
import { noted } from './noted'
import { t } from '../i18n'

export const AUTHOR_CODE_MAX = 16
/** Ruby packs take promo codes in the same field, and those run longer. */
export const PROMO_CODE_MAX = 32

const AUTHOR_CODE_RE = /^[a-z0-9_]{3,16}$/
/** Codes are copied from banners and descriptions: spaces, zero-width marks and a leading @ or # come along. */
const JUNK_RE = /[\s\u200b-\u200f\u2060\ufeff]+/g

export const cleanTypedCode = (raw: string, max = AUTHOR_CODE_MAX): string => raw.replace(JUNK_RE, '').replace(/^[@#]+/, '').slice(0, max)

/** The code as the service keeps it; null when no author can have such a code. */
export function authorCodeOf(raw: string): string | null {
  const code = cleanTypedCode(raw, Infinity).toLowerCase()
  return AUTHOR_CODE_RE.test(code) ? code : null
}

const OUTCOMES = ['bound', 'kept', 'own', 'same_device', 'same_card', 'off', 'unknown'] as const
export type CheckoutOutcome = (typeof OUTCOMES)[number]
export type CheckoutAnswer = { outcome: CheckoutOutcome; current: CreatorSupport | null }

export function readCheckoutAnswer(raw: unknown): CheckoutAnswer | null {
  const r = raw as { outcome?: unknown; current?: Partial<CreatorSupport> | null } | null
  const outcome = OUTCOMES.find((o) => o === r?.outcome)
  if (!outcome) return null
  const c = r?.current
  const current = c && typeof c.code === 'string' && c.code ? { code: c.code, name: c.name || c.code, avatarUrl: c.avatarUrl ?? null, since: c.since ?? '' } : null
  return outcome === 'bound' && !current ? null : { outcome, current }
}

/** Why a code is not a promo here. `missing`: there is no such promo code. */
export type PromoRefusal = { text: string; missing: boolean }

export type CodeVerdict =
  | { kind: 'promo' }
  | { kind: 'author' }
  /** Not counted. `folds`: the author who stays is shown instead of the field. */
  | { kind: 'refused'; text: string; folds?: boolean }
  /** The check did not work: the same code may be asked again. */
  | { kind: 'failed'; text: string }

function outcomeRefusal(outcome: Exclude<CheckoutOutcome, 'bound'>, name: string): string {
  switch (outcome) {
    case 'kept':
      return t('Уже привязан автор {name}', { name })
    case 'own':
      return t('Свой код не считается')
    case 'same_device':
    case 'same_card':
      return t('Код не подошёл')
    case 'off':
      return t('Код больше не работает')
    case 'unknown':
      return t('Код не найден')
  }
}

/**
 * One field, two kinds of codes: a promo is asked first because it changes the price, then the author.
 * Never throws: whatever happens here, the payment goes on.
 */
export async function checkTypedCode(
  typed: string,
  ask: { promo?: ((code: string) => Promise<PromoRefusal | null>) | null; author: (code: string) => Promise<CheckoutAnswer> },
): Promise<CodeVerdict> {
  let refused: PromoRefusal | null = null
  try {
    if (ask.promo) {
      refused = await ask.promo(typed)
      if (!refused) return { kind: 'promo' }
    }
    const code = authorCodeOf(typed)
    const { outcome, current } = code ? await ask.author(code) : { outcome: 'unknown' as const, current: null }
    if (outcome === 'bound') return { kind: 'author' }
    if (outcome === 'unknown' && refused && !refused.missing) return { kind: 'refused', text: refused.text }
    return { kind: 'refused', text: outcomeRefusal(outcome, current?.name ?? ''), ...(outcome === 'kept' ? { folds: true } : {}) }
  } catch (e) {
    if (refused && !refused.missing) return { kind: 'refused', text: refused.text }
    return {
      kind: 'failed',
      text: apiErrorStatus(e) === 429 ? t('Слишком много попыток подряд — подожди немного и повтори') : t('Код не проверился, оплатить можно без него'),
    }
  }
}

type AuthorState = {
  account: string | null | undefined
  /** undefined while the first answer is on its way. */
  cur: CreatorSupport | null | undefined
}

/** The player's author, one for every checkout and for the banner of the shop. */
export const useAuthor = create<AuthorState>(() => ({ account: undefined, cur: undefined }))

const setAuthor = (cur: CreatorSupport | null): void => useAuthor.setState({ cur })

type Chosen = Pick<CreatorSupport, 'code' | 'name' | 'avatarUrl'>

/** Chosen before signing in: waits here and goes to the first Millida account that appears. */
const WAITING_KEY = 'm-author-waiting'

export function readWaiting(raw: string | null): Chosen | null {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<Chosen> | null
    return v && typeof v.code === 'string' && authorCodeOf(v.code) ? { code: v.code, name: v.name || v.code, avatarUrl: v.avatarUrl ?? null } : null
  } catch {
    return null
  }
}

function waiting(): Chosen | null {
  try {
    return readWaiting(localStorage.getItem(WAITING_KEY))
  } catch {
    return null
  }
}

function keepWaiting(author: Chosen | null): void {
  try {
    if (author) localStorage.setItem(WAITING_KEY, JSON.stringify(author))
    else localStorage.removeItem(WAITING_KEY)
  } catch {}
}

export const authorAccount = (list: readonly { id: string; kind: string }[]): string | null => list.find((a) => a.kind === 'millida' || a.kind === 'tg')?.id ?? null

let watching = false
function bindWhenSignedIn(): void {
  if (watching) return
  watching = true
  import('../state/accounts')
    .then(({ useAccounts }) => {
      const stop = useAccounts.subscribe((s) => {
        const account = authorAccount(s.list)
        if (!account) return
        stop()
        watching = false
        void syncAuthor(account)
      })
    })
    .catch(noted('author-waiting'))
}

/** Another account has another author; the same one keeps the known author on screen while it is asked again. */
export async function syncAuthor(account: string | null): Promise<void> {
  if (useAuthor.getState().account !== account) useAuthor.setState({ account, cur: undefined })
  const chosen = waiting()
  if (!account) {
    if (chosen) bindWhenSignedIn()
    return setAuthor(chosen ? { ...chosen, since: '' } : null)
  }
  if (chosen) {
    try {
      await bindAtCheckout(chosen.code)
      keepWaiting(null)
    } catch (e) {
      noted('author-waiting')(e)
    }
  }
  const cur = await loadCreator().catch(() => useAuthor.getState().cur ?? null)
  if (useAuthor.getState().account === account) useAuthor.setState({ cur })
}

/** The author named without an account: known by the picked suggestion or looked up by the exact code. */
export async function chooseUnsigned(code: string, picked?: Chosen): Promise<CheckoutAnswer> {
  const found = picked ?? (await publicCreator(code).catch((e) => (apiErrorStatus(e) === 404 || isNotFound(e) ? null : Promise.reject(e))))
  if (!found) return { outcome: 'unknown', current: null }
  const author: Chosen = { code: found.code, name: found.name || found.code, avatarUrl: found.avatarUrl ?? null }
  keepWaiting(author)
  bindWhenSignedIn()
  const current = { ...author, since: '' }
  setAuthor(current)
  return { outcome: 'bound', current }
}

export function dropUnsigned(): void {
  keepWaiting(null)
  setAuthor(null)
}

const CHECK_MS = 8000

export async function bindAtCheckout(code: string): Promise<CheckoutAnswer> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), CHECK_MS)
  })
  const account = useAuthor.getState().account
  try {
    const answer = readCheckoutAnswer(await Promise.race([api<unknown>('/launcher/creator-code/checkout', { method: 'POST', body: JSON.stringify({ code }) }), late]))
    if (!answer) throw new Error('creator-code: unexpected answer')
    if (answer.current && useAuthor.getState().account === account) setAuthor(answer.current)
    return answer
  } finally {
    clearTimeout(timer)
  }
}
