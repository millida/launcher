import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { apiErrorStatus, apiErrorText } from '../../lib/apiError'
import type { PromoRefusal } from '../../lib/authorCode'
import { previewPackPromo, type PackPromo } from '../../lib/rubies'
import { t } from '../../i18n'
import { AuthorCodeField } from './AuthorCodeField'

/**
 * The code outlives the sheet: a player short of money tops up on the site and
 * comes back to the pack, and typing the code again there is where the
 * discount gets lost.
 */
export const usePackPromo = create<{ code: string | null }>(() => ({ code: null }))

export const forgetPackPromo = () => usePackPromo.setState({ code: null })

/** The code field of a ruby pack: a promo code changes the price of the sheet, an author's code only binds the author. */
export function PackCodeField({ pack, applied, onApplied }: { pack: string; applied: PackPromo | null; onApplied: (promo: PackPromo | null) => void }) {
  const remembered = usePackPromo((s) => s.code)
  const [restoring, setRestoring] = useState(false)

  useEffect(() => {
    if (applied || !remembered) return
    let live = true
    setRestoring(true)
    previewPackPromo(pack, remembered)
      .then(
        (promo) => live && onApplied(promo),
        () => live && forgetPackPromo(),
      )
      .finally(() => live && setRestoring(false))
    return () => {
      live = false
    }
  }, [])

  const apply = async (raw: string): Promise<PromoRefusal | null> => {
    try {
      const promo = await previewPackPromo(pack, raw.toUpperCase())
      usePackPromo.setState({ code: promo.code })
      onApplied(promo)
      return null
    } catch (e) {
      return { text: apiErrorText(e, t('Промокод не подходит')), missing: apiErrorStatus(e) === 404 }
    }
  }

  const clear = () => {
    forgetPackPromo()
    onApplied(null)
  }

  return <AuthorCodeField promo={{ applied, apply, clear, busy: restoring }} />
}
