import { useId, useRef, useState } from 'react'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { apiErrorText } from '../../lib/apiError'
import { normalizeInviteCode, peekInviteCode } from '../../lib/referrals'
import { playSound } from '../../lib/sound'
import { trackFailure } from '../../lib/telemetry'
import { nameFriend, useFirstFriend } from '../../state/firstFriend'
import { useT } from '../../i18n'

const CODE_LENGTH = 8
/** Вставили не код, а ссылку целиком. */
const codeIn = (typed: string) => normalizeInviteCode(/(?:[?&]ref=|\/\/invite\/)([a-z0-9]+)/i.exec(typed)?.[1] ?? typed)

/** «Код друга» строкой рядом с «Кодом автора»: ничего не держит, можно не заполнять. Пришёл по ссылке — сразу видно, кто позвал. */
export function FriendLine() {
  const t = useT()
  const id = useId()
  const { state, nick } = useFirstFriend()
  const [draft, setDraft] = useState(peekInviteCode)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const tried = useRef('')
  if (state === 'off') return null

  const send = (code: string) => {
    if (busy || !code || code === tried.current) return
    tried.current = code
    setBusy(true)
    nameFriend(code)
      .then(() => playSound('success'))
      .catch((e) => {
        trackFailure('invite', e, { step: 'first' })
        setErr(apiErrorText(e, t('Не удалось ввести код')))
      })
      .finally(() => setBusy(false))
  }

  return (
    <div className={'fst-code' + (state === 'wait' ? ' wait' : '')} role="group" aria-label={t('Код друга')} data-section="friend_code" data-private>
      {state === 'known' ? (
        <div className="acf-row is-author" role="status">
          <span className="mk-px-ring" aria-hidden="true" />
          <Head nick={nick || undefined} size={32} className="acf-head" />
          <span className="acf-who">
            <span>{t('Тебя пригласил')}</span>
            <b translate="no">{nick || t('Друг')}</b>
          </span>
          <Icon id="i-check" flat className="acf-ok" />
        </div>
      ) : (
        <>
          {err ? (
            <span className="acf-err" role="alert">
              {err}
            </span>
          ) : (
            <label className="fst-code-q" htmlFor={id}>
              {t('Код друга')}
            </label>
          )}
          <label className="input">
            <Icon id="i-user" />
            <input
              id={id}
              aria-label={t('Код друга')}
              placeholder={t('Код или ссылка')}
              aria-busy={busy || undefined}
              value={draft}
              maxLength={200}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => {
                const code = codeIn(e.target.value)
                setDraft(code)
                setErr('')
                if (code.length === CODE_LENGTH) send(code)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                tried.current = ''
                send(draft)
              }}
            />
          </label>
        </>
      )}
    </div>
  )
}
