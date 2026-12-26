import { useT } from '../../i18n'
import { closePlusAsk, usePlusAsk } from '../../state/plusAsk'
import { Overlay } from '../v8/Overlay'
import { TermStep } from './TermStep'
import '../../styles/pixel/plus-v4.css'
import '../../styles/pixel/plus-offer.css'

/** Нажал «Купить PLUS» — маленькое окно поверх того же экрана: год или месяц, одна кнопка с суммой, за ней сразу оплата. */
export default function TermWindow() {
  const t = useT()
  const ask = usePlusAsk((s) => s.ask)
  if (!ask) return null
  return (
    <Overlay center size={620} onClose={closePlusAsk} label={t('Купить {tier}', { tier: ask.tier })}>
      <TermStep key={ask.tier + ask.wallet} tier={ask.tier} wallet={ask.wallet} onClose={closePlusAsk} />
    </Overlay>
  )
}
