import { useState } from 'react'
import { getAccount } from '../../state/accounts'
import { useAfterGame } from '../../state/afterGame'
import { useGameNick } from '../../state/gameNick'
import { showToast } from '../../state/ui'
import { apiErrorText } from '../../lib/apiError'
import { CLOSED_MS, hushVote, sendVote } from '../../lib/playedVote'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import './vote-note.css'

/** Вышел с сервера, где за голос дают награду: одна плашка справа, под верхними кнопками (.lobby-notes). */
export default function VoteNote() {
  const t = useT()
  const ask = useAfterGame((s) => s.vote)
  const [busy, setBusy] = useState(false)
  if (!ask) return null
  const close = () => useAfterGame.setState({ vote: null })
  const vote = async () => {
    setBusy(true)
    try {
      const res = await sendVote(ask.addr, useGameNick.getState().name || getAccount()?.nick || '')
      showToast(res.message, res.accepted ? 'ok' : 'error')
      close()
    } catch (e) {
      showToast(apiErrorText(e, t('Не получилось — попробуй ещё раз')), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="vote-note" role="status" data-section="vote_note">
      {ask.logoUrl ? <img src={ask.logoUrl} alt="" width={44} height={44} draggable={false} /> : <Icon id="i-server" />}
      <span className="vote-note-txt">
        <b>{ask.name}</b>
        <span>{ask.reward}</span>
      </span>
      <button className="btn sm primary" disabled={busy} data-track="vote_after_game" onClick={() => void vote()}>
        {t('Голосовать')}
      </button>
      <button
        className="vote-note-x"
        aria-label={t('Скрыть')}
        data-track="vote_after_game_hide"
        onClick={() => {
          hushVote(ask.addr, CLOSED_MS)
          close()
        }}
      >
        <Icon id="i-x" />
      </button>
    </div>
  )
}
