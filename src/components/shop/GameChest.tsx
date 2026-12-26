import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { loadBoughtCase, loadCases, opensOf, seenBoughtCase, type CaseOpened } from '../../lib/rubies'
import { showLogin } from '../../lib/session'
import { bumpLook } from '../../lib/gameProfile'
import { useHasMillida } from '../../state/auth'
import { backToGame, useGameChest } from '../../state/gameChest'
import { wearNow } from '../../state/wearIntent'
import { showToast } from '../../state/ui'
import { useDaily } from '../../state/daily'
import { MILLIDA_USER_KEY, useAccounts } from '../../state/accounts'
import { Overlay } from '../v8/Overlay'
import { CaseOpening, type CaseRun } from './Cases'
import { reelOf } from '../chest/reel/reels'
import { useT } from '../../i18n'

const GamePrize = lazy(() => import('./GamePrize'))

type Ready = { view: CaseRun; result: CaseOpened }

/**
 * Сундук, купленный в игре (владелец 24.12.2026: из игры он открывается в лаунчере). Рубины списаны и вещи выданы ещё в игре,
 * поэтому здесь только показ: итог спрашиваем до сцены, а «показано» говорим службе после неё — закрыли лаунчер на полпути,
 * сундук дождётся следующего раза. Назад — в игру, если её запускал этот лаунчер.
 */
export function GameChest() {
  const t = useT()
  const link = useGameChest((s) => s.link)
  const game = useGameChest((s) => s.game)
  const leave = useGameChest((s) => s.leave)
  const signed = useHasMillida()
  const [ready, setReady] = useState<Ready | null>(null)
  const shown = useRef(false)
  const id = link?.requestId ?? null
  // Вошли заново — номер игрока другой: читаем его на каждую смену аккаунтов.
  const me = useAccounts((s) => (s.list.length ? localStorage.getItem(MILLIDA_USER_KEY) : null))
  // Куплен на другой аккаунт — службу не спрашиваем: она ответит «такого сундука нет». Номера нет — по нику не судим, он в игре бывает другой.
  const foreign = signed && !!link?.userId && !!me && link.userId !== me

  useEffect(() => {
    if (!id || !link || !signed || foreign) return
    let alive = true
    setReady(null)
    shown.current = false
    void Promise.all([loadBoughtCase(id), loadCases().catch(() => null)]).then(
      ([result, shelf]) => {
        if (!alive) return
        const view = shelf?.cases.find((c) => c.id === link.caseId)
        // Сундук сняли с продажи — сцена обычная, под его именем из ссылки прятать нечего.
        setReady({ result, view: view ?? ({ id: link.caseId, title: t('Сундук'), price: 0, currency: 'rubies' } as CaseRun) })
      },
      () => {
        // Служба его не отдала (не выкачена, не помнит) — остаёмся в разделе «Сундуки», он открыт под нами.
        if (alive) leave()
      },
    )
    return () => {
      alive = false
    }
  }, [id, signed, foreign])

  if (!link || !id) return null

  // Не вошли или вошли не тем: сундук не пропадает, link ждёт входа.
  if (!signed || foreign)
    return (
      <Overlay center size={420} onClose={() => void backToGame()} title={t('Сундук')}>
        {link.nick ? <p className="gc-who">{t('Куплен на {nick}', { nick: link.nick })}</p> : null}
        <div className="gc-acts">
          <button className="btn lg primary" data-autofocus data-track="game_chest_login" onClick={() => showLogin('button')}>
            {t('Войти')}
          </button>
          {game ? (
            <button className="btn lg secondary" data-track="game_chest_back" onClick={() => void backToGame()}>
              {t('Вернуться в игру')}
            </button>
          ) : null}
        </div>
      </Overlay>
    )
  if (!ready) return null

  // Вещь одна — развязка с героем; осколки без вещи и открытия пачкой показывает прежняя сцена.
  const opens = opensOf(ready.result)
  const rewards = opens.length === 1 ? opens[0]!.rewards : []
  const prize = rewards.find((r) => r.kind === 'item' && r.item)?.item

  const done = (seen: boolean) => {
    if (!seen || shown.current) return
    shown.current = true
    void seenBoughtCase(id).catch(() => {})
    // Вещи уже у игрока: гардероб и счета перечитываем, а не дописываем.
    bumpLook()
    void useDaily.getState().load()
  }
  if (prize)
    return (
      <Suspense fallback={null}>
        <GamePrize
          reel={reelOf(link.caseId)}
          item={prize}
          coins={rewards.flatMap((r) => (r.item || !r.amount || (r.kind !== 'rubies' && r.kind !== 'shards') ? [] : [{ kind: r.kind, amount: r.amount }]))}
          title={ready.view.title}
          onShown={() => done(true)}
          onWear={() => (done(true), wearNow([{ code: prize.code, variant: prize.variant }]), void backToGame())}
          onBack={game ? () => (done(true), void backToGame()) : undefined}
          onClose={() => void backToGame()}
        />
      </Suspense>
    )
  return (
    <CaseOpening
      view={ready.view}
      balance={0}
      bought={{ result: () => Promise.resolve(ready.result), back: game ? () => (done(true), void backToGame()) : undefined }}
      onBalance={() => {}}
      onFail={() => {
        showToast(t('Сундук не открылся, попробуй позже'), 'error')
        leave()
      }}
      onDone={() => done(true)}
      onClose={() => void backToGame()}
      onWear={(item) => wearNow([{ code: item.code, variant: item.variant }])}
    />
  )
}
