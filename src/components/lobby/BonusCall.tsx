import { useT } from '../../i18n'

/** Ярлык на верхней кромке «Магазина», пока бонус дня не забран. Фраза одна, ничего не меняется и не моргает (владелец 26.12.2026). */
export function BonusCall() {
  const t = useT()
  return (
    <span className="ht-call" aria-hidden="true">
      <b>!</b>
      <span>{t('Бонус готов!')}</span>
      <span className="mk-px-ring" />
    </span>
  )
}
