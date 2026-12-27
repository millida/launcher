import { useEffect, useMemo } from 'react'
import { hasPlayedOnce } from '../daily/playedOnce'
import { useBareSkin } from '../../state/bareSkin'
import { useFriends } from '../../state/friends'
import { useNewbie } from '../../state/newbie'
import { finishFirstSteps, settleFirstSteps, useFirstSteps, type StepFacts, type StepId } from '../../state/firstSteps'
import { useWelcomeGift, watchWelcomeGift } from '../../state/welcomeGift'

/** Сколько первый показ ждёт гардероб и подарок: столько же стоит заставка входа. */
const SETTLE_MS = 1800

export function useStepFacts(): StepFacts {
  useEffect(watchWelcomeGift, [])
  const bare = useBareSkin((s) => s.bare)
  const gift = useWelcomeGift((s) => (s.owner ? s.status : 'asking'))
  const friends = useFriends((s) => s.friends.length)
  return useMemo(() => ({ bare, gift, friends, played: hasPlayedOnce() }), [bare, gift, friends])
}

/** Держит отметки шагов в согласии со службой; первый показ — когда она ответила или вышло время. */
export function useSettled(signedIn: boolean, closed: readonly StepId[]): void {
  const facts = useStepFacts()
  const settled = useFirstSteps((s) => s.settled)
  // Свой скин есть, а служба новичком не считает: аккаунт старый, компьютер новый.
  const veteran = useNewbie((s) => s.server?.eligible === false) && facts.bare === false
  const known = !signedIn || (facts.bare !== null && facts.gift !== 'asking')
  useEffect(() => {
    if (veteran && !settled) return finishFirstSteps()
    if (settled || known) return settleFirstSteps(facts, closed)
    const id = window.setTimeout(() => settleFirstSteps(facts, closed), SETTLE_MS)
    return () => window.clearTimeout(id)
  }, [facts, known, settled, veteran, closed])
}
