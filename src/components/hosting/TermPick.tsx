import { formatFixed, useT } from '../../i18n'
import { moneyText } from '../../lib/useMoney'
import { perMonthShown, type PlanView } from '../../lib/hostingPlans'
import { TermArt } from './TermArt'
import '../../styles/pixel/plan-fit.css'

/** Сколько платить за выбранный срок: месяц — помесячная цена, год — сумма за год. */
export function termPay(p: PlanView, months: 1 | 12): number {
  return months === 12 && p.year ? p.year.payKopecks : (p.month?.payKopecks ?? p.monthMinor)
}

/**
 * Срок как на сайте (millida-web `hosting-term-picker`, #308): две равные плитки «1 месяц» и «12 месяцев»,
 * у года — скидка на углу, сумма за год и экономия, человечки вместо значков. Полные цены месяц/год — только здесь.
 */
export function TermPick({ plan, months, onChange }: { plan: PlanView; months: 1 | 12; onChange: (m: 1 | 12) => void }) {
  const t = useT()
  const money = (minor: number) => moneyText(minor, plan.cur) ?? ''
  const monthPay = plan.month?.payKopecks ?? plan.monthMinor
  const year = plan.year
  const yearOn = months === 12 && !!year
  const pct = year ? Math.round(year.discountBps / 100) : 0
  const saved = year ? Math.max(0, monthPay * 12 - year.payKopecks) : 0
  const times = year && year.payKopecks > 0 ? (monthPay * 12) / year.payKopecks : 1
  return (
    <div className="pf-term-wrap">
      <div className="pf-term" role="group" aria-label={t('Срок оплаты')}>
        <div className="pf-term-cell">
          <button type="button" className="pf-term-tile" data-on={!yearOn ? 'y' : undefined} aria-pressed={!yearOn} data-track="term_month" onClick={() => onChange(1)}>
            <span className="pf-term-ico">
              <TermArt kind="month" />
            </span>
            <span className="pf-term-name">{t('1 месяц')}</span>
            <b className="pf-term-price">
              {money(perMonthShown(monthPay, plan.cur))}
              <small>{t('/мес')}</small>
            </b>
            <span className="pf-term-total">{t('{sum} за год', { sum: money(monthPay * 12) })}</span>
          </button>
        </div>
        {year ? (
          <div className="pf-term-cell">
            {pct > 0 ? <span className="pf-term-badge" aria-hidden>{`−${pct}%`}</span> : null}
            <button type="button" className="pf-term-tile is-year" data-on={yearOn ? 'y' : undefined} aria-pressed={yearOn} data-track="term_year" onClick={() => onChange(12)}>
              <span className="pf-term-ico">
                <TermArt kind="year" />
              </span>
              <span className="pf-term-name">{t('12 месяцев')}</span>
              <b className="pf-term-price">
                {money(perMonthShown(year.perMonthKopecks, plan.cur))}
                <small>{t('/мес')}</small>
              </b>
              <span className="pf-term-total is-year">{t('{sum} за год', { sum: money(year.payKopecks) })}</span>
              {saved > 0 ? <span className="pf-term-saved">{t('экономия {sum}', { sum: money(saved) })}</span> : null}
            </button>
          </div>
        ) : null}
      </div>
      {!yearOn && year && saved > 0 ? (
        <div className="pf-term-hint" role="status">
          <span>{t('Точно месяц? За год — в {x} раза дешевле, экономия {sum}', { x: formatFixed(Math.round(times * 10) / 10, 1), sum: money(saved) })}</span>
          <button type="button" className="pf-term-hint-go" onClick={() => onChange(12)}>
            {t('Взять год')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
