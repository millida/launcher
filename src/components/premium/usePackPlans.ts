import { useEffect, useMemo, useState } from 'react'
import { useLocale } from '../../i18n'
import { loadPremiumPack, ownPlan, viaCatalog, type PremiumPack, type PremiumPlan } from '../../lib/premium'

/**
 * План «только эта сборка» для каждой сборки витрины. В списке служба отдаёт один общий план «все сборки»: его цена на плитке
 * одной сборки называла вдвое больше, чем эта сборка стоит. Свою цену присылает страница сборки.
 */
export function usePackPlans(packs: readonly PremiumPack[]): Record<string, PremiumPlan> {
  const locale = useLocale()
  const [plans, setPlans] = useState<Record<string, PremiumPlan>>({})
  const ids = useMemo(() => packs.filter((p) => p.inSubscription && !p.owned && !viaCatalog(p)).map((p) => p.id).join(' '), [packs])
  useEffect(() => {
    let live = true
    for (const id of ids ? ids.split(' ') : []) {
      void loadPremiumPack(id)
        .then((d) => {
          const plan = ownPlan(d)
          if (live && plan) setPlans((was) => ({ ...was, [id]: plan }))
        })
        .catch(() => undefined)
    }
    return () => {
      live = false
    }
  }, [ids, locale])
  return plans
}
