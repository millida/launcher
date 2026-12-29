import { useState } from 'react'
import { Icon } from '../Icon'
import { WearIcon } from '../shop/WearIcon'
import type { ItemRef } from '../../lib/rubies'
import { playSound } from '../../lib/sound'
import { wearNow } from '../../state/wearIntent'
import { useT } from '../../i18n'

/**
 * «Надеть» под призом (владелец 26.12.2026: «нажимаю «Надеть», ничего не меняется»): герой уже стоит в вещи, поэтому отвечает сама
 * кнопка — галочка, звук и прыжок героя сразу, а отказ службы — красной строкой здесь же. Окно не закрывается.
 */
export function WearHere({ items, onWorn }: { items: readonly ItemRef[]; onWorn: (on: boolean) => void }) {
  const t = useT()
  const [on, setOn] = useState(false)
  const [why, setWhy] = useState('')
  const press = async () => {
    if (on) return
    setOn(true)
    setWhy('')
    onWorn(true)
    playSound('success')
    const a = await wearNow(items.map((it) => ({ code: it.code, variant: it.variant })), { landed: true, said: true })
    if (a.ok) return
    setOn(false)
    setWhy(a.why)
    onWorn(false)
    playSound('error')
  }
  return (
    <>
      {why ? <p className="cre-why" role="alert">{why}</p> : null}
      <button className={'btn lg primary cre-wear' + (on ? ' is-on' : '')} autoFocus aria-disabled={on} data-track="case_wear" onClick={() => void press()}>
        {on ? <Icon id="i-check" /> : <WearIcon />}
        {on ? t('Надето') : t('Надеть')}
      </button>
    </>
  )
}
