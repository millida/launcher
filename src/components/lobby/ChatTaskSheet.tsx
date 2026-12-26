import { useEffect, useState } from 'react'
import { Overlay } from '../v8/Overlay'
import { SocialTasks, type ClaimOutcome } from '../shop/SocialTasks'
import { claimFailure, type TaskKind } from '../shop/taskRules'
import { claimDiscordReward, claimTelegramReward, loadDiscordReward, loadTelegramReward, unlinkTelegram, type DiscordReward, type TelegramReward } from '../../lib/rubies'
import { trackFailure } from '../../lib/telemetry'
import { apiErrorText } from '../../lib/apiError'
import { noted } from '../../lib/noted'
import { showToast } from '../../state/ui'
import { t } from '../../i18n'

/**
 * Задание «подпишись — получи вещь» окном прямо в лобби: в магазине v3 блока заданий нет,
 * и «Забрать» на баннере Telegram / Discord вело на экран без задания (22.12.2026).
 */
export default function ChatTaskSheet({ kind, onClose }: { kind: TaskKind; onClose: () => void }) {
  const [telegram, setTelegram] = useState<TelegramReward | null>(null)
  const [discord, setDiscord] = useState<DiscordReward | null>(null)
  const [busy, setBusy] = useState('')
  const load = () =>
    kind === 'telegram' ? loadTelegramReward().then(setTelegram).catch(noted('chat-task')) : loadDiscordReward().then(setDiscord).catch(noted('chat-task'))

  useEffect(() => {
    const read = () => void load()
    read()
    // Вернулся из Telegram или Discord — привязка уже могла пройти.
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  const claim = async (k: TaskKind): Promise<ClaimOutcome> => {
    setBusy(k)
    try {
      if (k === 'telegram') {
        const res = await claimTelegramReward()
        setTelegram(res)
        return { granted: res.granted, amount: res.amount }
      }
      const res = await claimDiscordReward()
      setDiscord(res)
      return { granted: res.granted, amount: res.amount }
    } catch (e) {
      trackFailure('shop', e, { step: 'action' })
      void load()
      return { failure: claimFailure(e) }
    } finally {
      setBusy('')
    }
  }

  const relink = async (): Promise<boolean> => {
    setBusy('telegram')
    try {
      await unlinkTelegram()
      void load()
      return true
    } catch (e) {
      trackFailure('shop', e, { step: 'tg_relink' })
      showToast(apiErrorText(e, t('Не получилось отвязать Telegram, попробуй ещё раз')), 'error')
      return false
    } finally {
      setBusy('')
    }
  }

  return (
    <Overlay center size={600} id="chatTask" label={t('Задания')} onClose={onClose}>
      <div className="chat-task">
        {telegram || discord ? <SocialTasks telegram={telegram} discord={discord} busy={busy} onClaim={claim} onRelink={relink} /> : <span className="skel" aria-hidden="true" style={{ display: 'block', height: 220, borderRadius: 0 }} />}
      </div>
    </Overlay>
  )
}
