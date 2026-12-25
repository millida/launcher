import { useEffect, useId, useRef, useState } from 'react'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { AuthorSuggestInput } from '../shop/AuthorSuggestInput'
import { AUTHOR_CODE_MAX, authorAccount, bindAtCheckout, checkTypedCode, chooseUnsigned, cleanTypedCode, dropUnsigned, syncAuthor, useAuthor } from '../../lib/authorCode'
import type { SuggestedAuthor } from '../../lib/authorSuggest'
import { playSound } from '../../lib/sound'
import { useAccounts } from '../../state/accounts'
import { useT } from '../../i18n'

/** «Кто посоветовал Millida?» in the first steps: open from the start, holds nothing up and may be left empty. */
export function AuthorAsk() {
  const t = useT()
  const id = useId()
  const account = useAccounts((s) => authorAccount(s.list))
  const author = useAuthor((s) => (s.account === account ? s.cur : undefined))
  const [draft, setDraft] = useState('')
  const [err, setErr] = useState('')
  const [changing, setChanging] = useState(false)
  const asking = useRef(false)

  useEffect(() => void syncAuthor(account), [account])

  const choose = async (typed: string, picked?: SuggestedAuthor) => {
    if (asking.current || typed.length < 3) return
    asking.current = true
    const verdict = await checkTypedCode(typed, { author: (code) => (account ? bindAtCheckout(code) : chooseUnsigned(code, picked)) })
    asking.current = false
    if (verdict.kind === 'author') {
      setDraft('')
      setErr('')
      setChanging(false)
      playSound('success')
    } else if (verdict.kind === 'refused') setErr(verdict.text)
  }

  return (
    <div className="fs-author" role="group" aria-label={t('Кто посоветовал Millida?')} data-section="author_code" data-private>
      <span className="fs-author-back" aria-hidden="true" />
      <span className="mk-px-ring" aria-hidden="true" />
      {author && !changing ? (
        <>
          <span className="fs-author-q">{t('Кто посоветовал Millida?')}</span>
          <div className="acf-row is-author" role="status">
            <span className="mk-px-ring" aria-hidden="true" />
            <Head nick={author.name} src={author.avatarUrl} size={32} className="acf-head" />
            <span className="acf-who">
              <span>{t('Код принят')}</span>
              <b translate="no">{author.name}</b>
            </span>
            {account ? (
              <button type="button" className="btn sm ghost" aria-label={t('Сменить')} data-track="author_code_change" onClick={() => setChanging(true)}>
                <Icon id="i-edit" />
              </button>
            ) : (
              <button type="button" className="btn sm ghost" aria-label={t('Убрать автора')} data-track="author_code_remove" onClick={dropUnsigned}>
                <Icon id="i-x" />
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          {err ? (
            <span className="acf-err" role="alert">
              {err}
            </span>
          ) : (
            <label className="fs-author-q" htmlFor={id}>
              {t('Кто посоветовал Millida?')}
            </label>
          )}
          <AuthorSuggestInput
            id={id}
            icon
            value={draft}
            label={t('Кто посоветовал Millida?')}
            placeholder={t('Ник или код автора')}
            autoFocus={changing}
            err={!!err}
            onValue={(v) => {
              setDraft(cleanTypedCode(v, AUTHOR_CODE_MAX))
              setErr('')
            }}
            onPick={(a) => void choose(a.code, a)}
            onEnter={() => void choose(draft)}
            onLeave={() => (draft ? void choose(draft) : setChanging(false))}
          />
        </>
      )}
    </div>
  )
}
