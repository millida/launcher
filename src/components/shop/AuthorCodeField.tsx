import { useEffect, useRef, useState } from 'react'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { AuthorSuggestInput } from './AuthorSuggestInput'
import { AUTHOR_CODE_MAX, bindAtCheckout, checkTypedCode, cleanTypedCode, PROMO_CODE_MAX, syncAuthor, useAuthor, type PromoRefusal } from '../../lib/authorCode'
import { onBeforePayment } from '../../lib/payGate'
import { useAccounts } from '../../state/accounts'
import { useT } from '../../i18n'
import '../../styles/pixel/author-code.css'

/** A purchase that also takes promo codes: the same field asks here first, then looks for an author. */
export interface PromoSide {
  applied: { code: string; percent: number } | null
  /** null when the promo is counted in the price. */
  apply: (code: string) => Promise<PromoRefusal | null>
  clear: () => void
  busy?: boolean
}

/**
 * «Код автора» in the purchase of rubies and PLUS. The author is bound before the payment is created:
 * by the field's own button, or by «Pay» when the typed code was left unsubmitted (lib/payGate.ts).
 */
export function AuthorCodeField({ promo, disabled }: { promo?: PromoSide; disabled?: boolean }) {
  const t = useT()
  const account = useAccounts((s) => s.list.find((a) => a.kind === 'millida' || a.kind === 'tg')?.id ?? null)
  const author = useAuthor((s) => (s.account === account ? s.cur : undefined))
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const inflight = useRef<Promise<void> | null>(null)
  const refusedDraft = useRef('')
  const alive = useRef(true)

  useEffect(() => void syncAuthor(account), [account])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const close = () => {
    setOpen(false)
    setDraft('')
    setErr('')
  }

  const check = async (pressed: 'apply' | 'pay' | 'pick', picked?: string) => {
    const typed = picked ?? cleanTypedCode(draft, promo ? PROMO_CODE_MAX : AUTHOR_CODE_MAX)
    if (!typed || (pressed === 'pay' && refusedDraft.current === typed)) return
    setBusy(true)
    setErr('')
    const verdict = await checkTypedCode(typed, { promo: promo && !promo.applied && pressed === 'apply' ? promo.apply : null, author: bindAtCheckout })
    if (!alive.current) return
    setBusy(false)
    if (verdict.kind === 'promo' || verdict.kind === 'author') return close()
    if (verdict.kind === 'refused') refusedDraft.current = typed
    if (verdict.kind === 'refused' && verdict.folds) close()
    // «Pay» with an unapplied promo code: it is not an author's, but it may well be a promo.
    else if (pressed === 'pay' && promo) return
    setErr(verdict.text)
  }

  const run = (pressed: 'apply' | 'pay' | 'pick', picked?: string): Promise<void> => {
    inflight.current ??= check(pressed, picked).finally(() => {
      inflight.current = null
    })
    return inflight.current
  }
  const runRef = useRef(run)
  useEffect(() => {
    runRef.current = run
  })
  useEffect(() => onBeforePayment(() => runRef.current('pay')), [])

  const wantsPromo = !!promo && !promo.applied
  const label = author ? t('Промокод') : wantsPromo ? t('Код автора или промокод') : t('Код автора')
  const working = busy || !!promo?.busy
  return (
    <div className="acf" role="group" aria-label={promo ? t('Код автора или промокод') : t('Код автора')} data-section="author_code" data-private>
      {author === undefined && !open ? <span className="skel acf-skel" aria-hidden="true" /> : null}
      {author ? (
        <div className="acf-row is-author" role="status">
          <span className="mk-px-ring" aria-hidden="true" />
          <Head nick={author.name} src={author.avatarUrl} size={32} className="acf-head" />
          <span className="acf-who">
            <span>{t('Код принят')}</span>
            <b translate="no">{author.name}</b>
          </span>
          {!open && !wantsPromo ? (
            <button type="button" className="btn sm ghost" aria-label={t('Сменить')} disabled={disabled} data-track="author_code_change" onClick={() => setOpen(true)}>
              <Icon id="i-edit" />
            </button>
          ) : null}
        </div>
      ) : null}
      {promo?.applied ? (
        <div className="acf-row" role="status">
          <span className="mk-px-ring" aria-hidden="true" />
          <Icon id="i-check" className="acf-ok" />
          <span className="acf-who">
            <span>{t('Промокод')}</span>
            <b translate="no">
              {promo.applied.code} · −{promo.applied.percent}%
            </b>
          </span>
          <button type="button" className="btn sm ghost" aria-label={t('Убрать промокод')} disabled={disabled} data-track="pack_promo_remove" onClick={promo.clear}>
            <Icon id="i-x" />
          </button>
        </div>
      ) : null}
      {open ? (
        <form
          className="acf-entry"
          onSubmit={(e) => {
            e.preventDefault()
            void run('apply')
          }}
        >
          <AuthorSuggestInput
            value={draft}
            autoFocus
            label={label}
            placeholder={label}
            err={!!err}
            disabled={disabled}
            mixed={wantsPromo}
            suggest={!author || !wantsPromo}
            onValue={(v) => {
              setDraft(cleanTypedCode(v, promo ? PROMO_CODE_MAX : AUTHOR_CODE_MAX))
              if (err) setErr('')
            }}
            onPick={(a) => {
              setDraft(a.code)
              void run('pick', a.code)
            }}
            onEnter={() => void run('apply')}
            onLeave={() => {
              if (!draft && !busy) close()
            }}
          />
          <button type="submit" className="btn md secondary" disabled={disabled || working || draft.length < 3} aria-busy={working} data-track="author_code_apply">
            {working ? <span className="spin" aria-label={t('Проверяем…')} /> : t('Применить')}
          </button>
        </form>
      ) : author === null || (author && wantsPromo) ? (
        <button type="button" className="btn md ghost acf-line" aria-expanded={false} disabled={disabled || working} data-track="author_code_open" onClick={() => setOpen(true)}>
          <Icon id={author ? 'i-star' : 'i-heart'} flat />
          <span>{author ? t('Есть промокод?') : label}</span>
          <Icon id="i-chev-d" flat />
        </button>
      ) : null}
      {err ? (
        <span className="acf-err" role="alert">
          {err}
        </span>
      ) : null}
    </div>
  )
}
