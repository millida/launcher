import { useEffect } from 'react'
import { Icon } from '../Icon'
import { CurrencyIcon } from '../CurrencyIcon'
import { showReward } from '../reward/rewardBus'
import { useT } from '../../i18n'
import { useHasMillida } from '../../state/auth'
import { openAccountAdd } from '../../state/accountAdd'
import { claimReady, loadNewbie, startNewbieWatch, useNewbie } from '../../state/newbie'
import { GUEST_CLOSED, dropFirstSteps, goStep, hideFirstSteps, offerFirstSteps, showGain, useFirstSteps, type StepId } from '../../state/firstSteps'
import { Hotbar } from './Hotbar'
import { useSettled, useStepFacts } from './stepFacts'

const NONE: readonly StepId[] = []

/**
 * Прерванные первые шаги в лобби: хотбар под героем вместо карточки-списка. Нажал — продолжил с текущей ячейки.
 * Здесь же награды: служба отдаёт осколки за шаг, лаунчер забирает их сам, без кнопок «Забрать».
 */
export function NewbieCard() {
  const t = useT()
  const signedIn = useHasMillida()
  const phase = useFirstSteps((s) => s.phase)
  const marks = useFirstSteps((s) => s.marks)
  const step = useFirstSteps((s) => s.step)
  const answer = useNewbie((s) => s.server)
  const facts = useStepFacts()
  const closed = signedIn ? NONE : GUEST_CLOSED
  useSettled(signedIn, closed)

  useEffect(() => {
    if (!signedIn) return
    startNewbieWatch()
    void loadNewbie(true)
  }, [signedIn])
  useEffect(() => {
    if (!answer?.eligible) return
    void claimReady((id, n) => {
      if (id === 'skin' || id === 'friend') showGain(id, n)
      else showReward({ level: 'mid', title: t('+{n} осколков', { n }), items: [{ name: t('Осколки'), art: <CurrencyIcon art="shard" size={64} /> }], sub: t('Первые шаги') })
    })
  }, [answer, t])
  // Новичок, прошедший прежний мастер: путь ждёт его в лобби, сам не открывается.
  useEffect(() => {
    if (answer && !answer.eligible) return dropFirstSteps()
    if (phase === 'off' && answer?.eligible && facts.bare !== null && facts.gift !== 'asking') offerFirstSteps(facts)
  }, [phase, answer, facts])

  if (phase !== 'paused') return null
  const go = (id: StepId) => {
    if (closed.includes(id)) return openAccountAdd('millida')
    goStep(marks[id] === 'done' ? step : id)
  }
  return (
    <div className="hb-lobby">
      <Hotbar small shut={closed} onPick={go} />
      <button className="hb-x" aria-label={t('Скрыть')} data-track="first_steps_hide" onClick={hideFirstSteps}>
        <Icon id="i-x" />
      </button>
    </div>
  )
}
