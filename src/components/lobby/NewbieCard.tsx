import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { CurrencyIcon } from '../CurrencyIcon'
import { useT } from '../../i18n'
import { useHasMillida } from '../../state/auth'
import { useFriends } from '../../state/friends'
import { setScreen, showToast } from '../../state/ui'
import { readPref, writePref } from '../../lib/prefs'
import { useBareSkin } from '../../state/bareSkin'
import { NEWBIE_IDS, claimNewbie, hideNewbie, loadNewbie, localDone, startNewbieWatch, useNewbie } from '../../state/newbie'
import type { NewbieId } from '../../state/newbie'
import '../../styles/pixel/newbie.css'

/**
 * Путь новичка в лобби: четыре строки, награда осколками за каждую. Без модалок и абзацев.
 * Карточки нет, пока служба не ответила (контракт: docs/NEWBIE-QUESTS.md) или игрок
 * закрыл её крестиком; когда все четыре награды забраны, она исчезает сама.
 */
const HELLO_KEY = 'm-newbie-hello'
/** После последней награды карточка стоит свёрнутой строкой и уходит сама. */
const FOLD_MS = 6000

export function NewbieCard({ on }: { on?: boolean }) {
  const t = useT()
  const signedIn = useHasMillida()
  const answer = useNewbie((s) => s.server)
  const state = useNewbie()
  const bare = useBareSkin((s) => s.bare)
  const friends = useFriends((s) => s.friends.length)
  const shown = useRef<NonNullable<typeof answer> | null>(null)
  const [gone, setGone] = useState(false)

  useEffect(() => {
    if (!signedIn) return
    startNewbieWatch()
    void loadNewbie(on === true)
  }, [signedIn, on])

  const live = answer && answer.eligible ? answer : null
  if (live) shown.current = live
  const view = live ?? shown.current
  const steps = view ? NEWBIE_IDS.map((id) => view.steps.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s) : []
  const finished = steps.length > 0 && steps.every((s) => s.claimed)
  const hello = !!live && steps.length > 0 && !steps.some((s) => s.claimed)

  // Приветствие один раз на аккаунт: строкой-уведомлением, а не абзацем в карточке.
  useEffect(() => {
    if (!hello || readPref(HELLO_KEY, '') === '1') return
    writePref(HELLO_KEY, '1')
    showToast(t('Привет! Добро пожаловать в Millida'))
  }, [hello, t])
  useEffect(() => {
    if (!finished) return
    const id = window.setTimeout(() => setGone(true), FOLD_MS)
    return () => window.clearTimeout(id)
  }, [finished])

  if (!signedIn || !view || state.hidden || gone || !steps.length) return null
  // Свёрнутой карточка остаётся только после прохождения в этом сеансе; новичку с пройденным путём служба её не даёт.
  if (!live && !finished) return null

  const label: Record<NewbieId, string> = {
    skin: t('Смени скин'),
    friend: t('Добавь друга'),
    server: t('Зайди с другом'),
    claim: t('Забери награду'),
  }
  const go: Record<NewbieId, () => void> = {
    skin: () => setScreen('skins'),
    friend: () => setScreen('friends'),
    server: () => setScreen('friends'),
    claim: () => {},
  }
  const claimed = steps.filter((s) => s.claimed).length
  // Текущий шаг один: первый не забранный. Кнопка живая только у него, у остальных серая.
  const current = steps.find((s) => !s.claimed)?.id

  return (
    <aside className={'newbie' + (finished ? ' fold' : '')} aria-label={t('Первые шаги')}>
      <header className="newbie-head">
        <b>{t('Первые шаги')}</b>
        <span className="newbie-n">
          {claimed}/{steps.length}
        </span>
        <button className="newbie-x" aria-label={t('Скрыть')} data-track="newbie_hide" onClick={hideNewbie}>
          <Icon id="i-x" />
        </button>
      </header>
      <div className="newbie-bar" aria-hidden="true">
        {steps.map((s) => (
          <i key={s.id} className={s.claimed ? 'on' : s.done || localDone(s.id, state, bare, friends) ? 'half' : ''} />
        ))}
      </div>
      {finished ? null : (
        <ol className="newbie-list">
          {steps.map((s, i) => {
            const isCur = s.id === current
            const ready = isCur && s.done
            return (
              <li key={s.id} className={'newbie-row' + (s.claimed ? ' got' : isCur ? ' cur' : '')}>
                <span className="newbie-no" aria-hidden="true">
                  {s.claimed ? <Icon id="i-check" /> : i + 1}
                </span>
                <span className="newbie-lab">{label[s.id]}</span>
                <span className="newbie-gain">
                  <CurrencyIcon art="shard" size={16} />+{s.shards}
                </span>
                {s.claimed ? (
                  <span className="newbie-btn" />
                ) : ready ? (
                  <button className="btn sm primary newbie-btn" data-track={'newbie_claim_' + s.id} disabled={!!state.busy} onClick={() => void claimNewbie(s.id)}>
                    {t('Забрать')}
                  </button>
                ) : (
                  <button
                    className={'btn sm newbie-btn ' + (isCur ? 'primary' : 'secondary')}
                    data-track={'newbie_go_' + s.id}
                    disabled={!isCur || s.id === 'claim'}
                    onClick={go[s.id]}
                  >
                    {t('Начать')}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </aside>
  )
}
