import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { StagePage } from '../stage/StagePage'
import { versionScene } from '../lib/sceneArt'
import { api, hasMillidaAccount } from '../lib/api'
import { apiErrorText } from '../lib/apiError'
import { showToast } from '../state/ui'
import { showReward } from './reward/rewardBus'
import { track } from '../lib/telemetry'
import { hasTauri } from '../ipc/tauri'
import { openUrl } from '../ipc/commands'
import { Tabs } from './v8/Tabs'
import { PxIcon } from './PxIcon'
import { fmtN } from '../lib/format'
import './feedback-page.css'
import { t, useT } from '../i18n'
import { replyText, type BugAck } from '../lib/bugReplies'
import { checkForUpdate } from '../lib/updater'
import { FEEDBACK_SHARDS, SHARDS_CHANGED, applyStatus, useRewardReady } from './feedbackStatus'

type FeedbackAnswer = { granted: boolean; shards: number; nextAt?: string }
export { FEEDBACK_SHARDS }

/**
 * Отзыв о лаунчере (владелец 24.09.2026, 16:41): зелёный «жучок» в верхней
 * полосе лобби. Страница на сцене: звёзды и текст сразу, поломки — плитками,
 * с плитки проваливаются в описание.
 * Отзыв идёт в POST /launcher/feedback: сервер кладёт его в оценки сервисов,
 * а не в баг-репорты, и сам решает, давать ли осколки (раз в неделю).
 * Показываем ровно то, что ответил сервер. Отзыв привязан к аккаунту Millida:
 * без входа его некуда положить. Баг-репорт — всегда POST /bug-reports.
 */

const GITHUB_REPO_URL = 'https://github.com/millida/launcher'

const openGithub = () => (hasTauri() ? openUrl(GITHUB_REPO_URL) : window.open(GITHUB_REPO_URL, '_blank'))

/** Сколько звёзд у открытого репозитория сейчас. Не ответил GitHub — числа нет, выдуманного не показываем. */
let starsAsk: Promise<number | null> | null = null
const loadStars = () =>
  (starsAsk ??= fetch('https://api.github.com/repos/millida/launcher')
    .then((r) => (r.ok ? r.json() : null))
    .then((r: { stargazers_count?: unknown } | null) => (typeof r?.stargazers_count === 'number' ? r.stargazers_count : null))
    .catch(() => null))
function useStars(): number | null {
  const [n, setN] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    void loadStars().then((x) => alive && setN(x))
    return () => {
      alive = false
    }
  }, [])
  return n
}

const BUG_KINDS: { id: string; label: string; icon: string; tone: string; art: string }[] = [
  { id: 'crash', label: 'Вылет', icon: 'i-alert', tone: '#6b2f1c', art: '1.21.1' },
  { id: 'game_launch', label: 'Игра не запускается', icon: 'i-play', tone: '#1f5a34', art: '1.21.5' },
  { id: 'download', label: 'Не качается', icon: 'i-download', tone: '#12455e', art: '1.13' },
  { id: 'auth', label: 'Не пускает в аккаунт', icon: 'i-lock', tone: '#5a4a17', art: '1.21.11' },
  { id: 'visual', label: 'Что-то съехало', icon: 'i-ws-looks', tone: '#3b2f6b', art: '1.17' },
  { id: 'other', label: 'Другое', icon: 'i-msg', tone: '#5b2f63', art: '1.20.1' },
]
const kindOf = (id: string) => BUG_KINDS.find((k) => k.id === id) ?? BUG_KINDS[BUG_KINDS.length - 1]!

const starWords = () => ['', t('Плохо'), t('Так себе'), t('Нормально'), t('Хорошо'), t('Отлично')]

async function send(body: Record<string, unknown>): Promise<BugAck | null> {
  const r = await api<{ ack?: BugAck | null }>('/bug-reports', { method: 'POST', body: JSON.stringify({ service: 'launcher', ...body }) })
  return r?.ack ?? null
}

async function sendFeedback(text: string, stars: number): Promise<FeedbackAnswer> {
  if (!hasMillidaAccount()) throw new Error(t('Отзыв привязывается к аккаунту Millida — войди в него и отправь ещё раз'))
  return api<FeedbackAnswer>('/launcher/feedback', {
    method: 'POST',
    body: JSON.stringify(stars ? { text, stars } : { text }),
  })
}

/**
 * `about` — открыть сразу баг-репорт про конкретную вещь (страница сборки:
 * «Сообщить о проблеме»). Строка уходит в заголовок и описание, чтобы
 * поддержка видела, о какой сборке речь, без вопросов игроку.
 */
export function FeedbackModal({ onClose, about, kind: startKind }: { onClose: () => void; about?: string; kind?: string }) {
  const [kind, setKind] = useState(about ? kindOf(startKind || 'crash').id : '')
  // Текст живёт здесь: шаг назад к плиткам и другая плитка его не стирают.
  const [bug, setBug] = useState('')
  return (
    <>
      {about ? null : <RatePage onClose={onClose} onBug={setKind} />}
      {kind ? <BugPage kind={kind} about={about} text={bug} onText={setBug} onKind={about ? setKind : undefined} onBack={about ? onClose : () => setKind('')} onDone={onClose} /> : null}
    </>
  )
}

/** Отправка с аналитикой: оценка, длина и тип — сам текст отзыва не уходит никогда. */
function useSend(sent: Record<string, string | number | boolean>, run: () => Promise<void>, onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (busy) return
    setBusy(true)
    try {
      await run()
      track('feedback_send', { ...sent, ok: true })
      onDone()
    } catch (e) {
      track('feedback_send', { ...sent, ok: false }, { ok: false })
      showToast(apiErrorText(e, t('Не отправилось, попробуй ещё раз')), 'error')
    } finally {
      setBusy(false)
    }
  }
  return { busy, submit }
}

function SendButton({ ready, busy, onClick }: { ready: boolean; busy: boolean; onClick: () => void }) {
  const t = useT()
  return (
    <button className="btn lg primary sp-play" disabled={!ready || busy} data-track="feedback_send" onClick={onClick}>
      {busy ? t('Отправляем…') : t('Отправить')}
    </button>
  )
}

function Say({ hint, max, value, onChange, focus, track: name }: { hint: string; max: number; value: string; onChange: (v: string) => void; focus?: boolean; track?: string }) {
  return (
    <textarea className="fbp-text" data-scene-tint="" data-autofocus={focus ? '' : undefined} data-track={name} aria-label={hint} placeholder={hint} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} />
  )
}

function RatePage({ onClose, onBug }: { onClose: () => void; onBug: (kind: string) => void }) {
  const t = useT()
  const [stars, setStars] = useState(0)
  const [hover, setHover] = useState(0)
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  const reward = useRewardReady()
  const gold = useStars()
  const words = text.trim()
  const { busy, submit } = useSend(stars ? { kind: 'review', len: words.length, rating: stars } : { kind: 'review', len: words.length }, async () => {
    const answer = await sendFeedback(words, stars)
    applyStatus(false, answer.nextAt)
    if (answer.granted) window.dispatchEvent(new Event(SHARDS_CHANGED))
    showReward({
      level: 'mid',
      kicker: t('Спасибо за отзыв'),
      title: answer.granted ? t('+{n} осколков', { n: answer.shards }) : t('Отзыв принят'),
      sub: answer.granted ? t('Мы читаем каждый') : t('Награда раз в неделю'),
    })
  }, () => setSent(true))

  return (
    <StagePage
      portal
      scene={versionScene('1.21.5')}
      icon={<Icon id="i-star" />}
      title={sent ? t('Спасибо за отзыв') : t('Что думаешь о лаунчере?')}
      label={t('Отзыв о лаунчере')}
      line={reward && !sent ? <span className="fbp-gift">{t('+{n} осколков за отзыв', { n: FEEDBACK_SHARDS })}</span> : null}
      section="feedback"
      onClose={onClose}
    >
      <div className="fbp">
        {/* Отзыв ушёл: на его месте вырастает полоса звезды (владелец 26.12.2026: отдельный экран был непонятен). */}
        {sent ? null : (
        <>
        <div className="fbp-rate">
          <div className="fbp-stars" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={'fbp-star' + ((hover || stars) >= n ? ' on' : '')}
                aria-label={t('{n} из 5', { n })}
                aria-pressed={stars === n}
                data-track="feedback_star"
                data-pos={n}
                onMouseEnter={() => setHover(n)}
                onClick={() => setStars(n)}
              >
                <Icon id="i-star" />
              </button>
            ))}
          </div>
          <b className="fbp-word">{starWords()[hover || stars] || t('Оценка — по желанию')}</b>
        </div>
        <Say hint={t('Что нравится, что бесит, чего не хватает')} max={2000} value={text} onChange={setText} track="feedback_review" />
        <div className="fbp-send">
          <SendButton ready={words.length >= 10 && !sent} busy={busy} onClick={() => void submit()} />
        </div>
        </>
        )}
        <button type="button" className={'fbp-gold' + (sent ? ' is-big' : '')} data-tile data-sound="open" data-track={sent ? 'feedback_star_go' : 'feedback_github'} data-autofocus={sent ? '' : undefined} onClick={() => void openGithub()}>
          <PxIcon name="star" size={sent ? 120 : 40} />
          <b>{sent ? t('Нравится лаунчер? Поставь звезду') : t('Звезда на GitHub')}</b>
          {gold ? <span>{fmtN(gold)}</span> : null}
        </button>
        <h2>{t('Что сломалось?')}</h2>
        <div className="fbp-kinds">
          {BUG_KINDS.map((k) => (
            <button key={k.id} type="button" className="fbp-kind" data-tile data-sound="open" data-track="feedback_bug_kind" data-id={k.id} style={{ backgroundColor: k.tone }} onClick={() => onBug(k.id)}>
              <Icon id={k.icon} />
              <b>{t(k.label)}</b>
            </button>
          ))}
        </div>
      </div>
    </StagePage>
  )
}

function BugPage({ kind, about, text, onText, onKind, onBack, onDone }: { kind: string; about?: string; text: string; onText: (v: string) => void; onKind?: (kind: string) => void; onBack: () => void; onDone: () => void }) {
  const t = useT()
  const k = kindOf(kind)
  const words = text.trim()
  const { busy, submit } = useSend({ kind, len: words.length }, async () => {
    const ack = await send({
      category: kind,
      severity: kind === 'crash' || kind === 'game_launch' || kind === 'auth' ? 'high' : 'medium',
      title: k.label + ': ' + (about ? about + ' — ' : '') + words.slice(0, 60),
      description: about ? about + '\n\n' + words : words,
    })
    // Known problem: answer at once instead of "we will look" — with the advice, or "update" when it is already fixed.
    if (ack) showToast(replyText(ack, t), 'ok', undefined, ack.kind === 'fixed' ? { label: t('Обновиться'), run: () => void checkForUpdate(true) } : undefined)
    else showToast(t('Баг отправлен — спасибо, разберёмся'), 'ok')
  }, onDone)
  const line: ReactNode = about || t('Что сломалось?')

  return (
    <StagePage
      portal
      scene={versionScene(k.art)}
      icon={<Icon id={k.icon} />}
      title={t(k.label)}
      line={line}
      section="feedback"
      onClose={onBack}
      acts={<SendButton ready={words.length >= 10} busy={busy} onClick={() => void submit()} />}
      tabs={onKind ? <Tabs label={t('Что сломалось?')} value={kind} onChange={onKind} tabs={BUG_KINDS.map((x) => ({ key: x.id, label: t(x.label) }))} /> : undefined}
    >
      <div className="fbp">
        <Say hint={t('Что делал и что случилось')} max={4000} value={text} onChange={onText} focus />
      </div>
    </StagePage>
  )
}
