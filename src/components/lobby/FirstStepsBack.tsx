import { useEffect } from 'react'
import { useReward } from '../reward/rewardBus'
import { useFirstSteps, markStep } from '../../state/firstSteps'
import { useWelcomeGift } from '../../state/welcomeGift'
import { setScreen, useUi } from '../../state/ui'
import { Hotbar } from './Hotbar'

/** Нимб выдан и окно награды закрыто — обратно к герою через столько. */
const BACK_MS = 900

/** Поход за нимбом: поверх магазина тот же хотбар. Любая ячейка — назад к герою; забрал нимб — вернёт сам. */
export function FirstStepsBack() {
  const here = useFirstSteps((s) => s.phase === 'on' && s.step === 'halo')
  const shop = useUi((s) => s.screen === 'rubies')
  const gone = useWelcomeGift((s) => !!s.owner && s.status === 'gone')
  const showing = useReward((s) => s.big.length > 0 || !!s.mid)
  const live = here && shop
  useEffect(() => {
    if (!live || !gone) return
    markStep('halo', 'done')
    if (showing) return
    const id = window.setTimeout(() => setScreen('play'), BACK_MS)
    return () => window.clearTimeout(id)
  }, [live, gone, showing])
  if (!live) return null
  return (
    <div className="hb-dock">
      <Hotbar small onPick={() => setScreen('play')} />
    </div>
  )
}
