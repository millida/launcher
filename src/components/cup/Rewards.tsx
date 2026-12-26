import { lazy, Suspense, useState } from 'react'
import type { CSSProperties } from 'react'
import { armsHd, accents, colors, useHouses } from './art'
import { useLocale, useT } from '../../i18n'
import type { House, Panel } from './types'
import './rewards.css'

const RewardFit = import.meta.env.DEV || import.meta.env.CUP_BETA ? lazy(() => import('./RewardFit')) : null

type Copy = ReturnType<typeof useT>
const names = {
  scarf: (t: Copy) => t('cup|Шарф факультета'),
  hat: (t: Copy) => t('cup|Шляпа чародея'),
  book: (t: Copy) => t('cup|Заколдованная книга'),
  aura: (t: Copy) => t('cup|Магическая аура'),
  cape: (t: Copy) => t('cup|Плащ великого факультета'),
  legendary: (t: Copy) => t('cup|Легендарный сундук'),
  epic: (t: Copy) => t('cup|Эпический сундук'),
  rare: (t: Copy) => t('cup|Редкий сундук'),
  banner: (t: Copy) => t('cup|Баннер «Первокурсник»'),
  common: (t: Copy) => t('cup|Обычный сундук'),
  shards: (t: Copy) => t('cup|Осколки'),
} as const
const known = (id: string): id is keyof typeof names => Object.prototype.hasOwnProperty.call(names, id)

export function usePrizeName(): (id: string) => string {
  const t = useT()
  return (id) => {
    if (!known(id)) return t('cup|Награда Кубка')
    return names[id](t)
  }
}

// One integer grid for every sprite, with a dark silhouette and discrete light planes.
const ink = '#151125'
const gild = '#edbb6c'
const chest = {
  legendary: ['#b56345', '#603046', '#f9c871', '#ffe8a5'],
  epic: ['#8557b8', '#40255f', '#e7a4ff', '#ffdcff'],
  rare: ['#458aaf', '#273c75', '#93d4ee', '#dcf8ff'],
  common: ['#926b53', '#503a4b', '#d2bd9e', '#efdec2'],
} as const

export function Prize({ id, house, size }: { id: string; house: House; size: number }) {
  const dye = colors[house]
  const stripe = accents[house]
  const shade = ['#94243b', '#254a99', '#99521f', '#096151'][house]
  const gleam = ['#ffaba1', '#86dbff', '#ffcf57', '#54f1c1'][house]
  let art
  switch (id) {
    case 'scarf': art = <>
      <path fill={ink} d="M7 3h16v2h4v10h-3v6h3v7h-3v3h-5v-2h-4v-5H5v-8H3V7h4z" />
      <path fill={shade} d="M7 6h17v4h-3V8H9v2H7zm0 9h8v7H7zm9-1h6v7h3v6h-6v-2h-3z" />
      <path fill={dye} d="M7 5h16v2H7zM5 8h4v2h11V8h5v5h-3v2H7v-2H5zm3 8h4v5H8zm8-3h5v8h2v4h-4v-2h-3z" />
      <path fill={stripe} d="M9 10h2v5H9zm4 0h1v5h-1zm5-1h2v5h-2zM7 18h6v2H7zm9 0h6v2h-6zm2 4h7v2h-7z" />
      <path fill={gleam} d="M5 8h2v4H5zm4-3h9v1H9zm6 6h3v1h-3zm1 4h1v3h-1zM7 22h2v3H7zm4 0h2v2h-2zm9 5h2v3h-2zm4 0h2v2h-2z" />
    </>; break
    case 'hat': art = <>
      <path fill={ink} d="M16 3h10v5h-5v4h2v5h2v3h4v2h2v5h-6v2H7v-2H1v-5h3v-2h5v-5h2v-5h2V6h3z" />
      <path fill="#4d3876" d="M17 5h7v1h-5v6h2v6H10v-2h2v-5h2V8h3zM4 23h5v-2h16v1h3v3h-5v2H8v-2H4z" />
      <path fill="#9476c6" d="M17 5h5v1h-5zm-2 3h2v3h-2zm-2 4h2v4h-2zM4 23h6v2H4zm13 2h7v1h-7z" />
      <path fill={shade} d="M9 17h15v6H8z" /><path fill={dye} d="M10 16h5v2h6v-1h2v4H11v-2H8v-2h2z" />
      <path fill={stripe} d="M10 16h4v1h-4zm4 1h6v1h-6zm6 0v-1h2v1zM8 19h3v3H8zm10-9h1v2h-1z" />
      <path fill="#fff1bb" d="M7 5h1v2h2v1H8v2H7V8H5V7h2zm18 7h2v2h-2z" />
    </>; break
    case 'book': art = <>
      <path fill={ink} d="M9 3h19v20h-2v4h-3v2H4v-2H2V10h2V7h3V5h2z" />
      <path fill={shade} d="M4 11h2V8h2V6h3v16h15v2h-2v3H5v-2H4z" />
      <path fill="#d69968" d="M6 22h19v2h-3v2H6z" /><path fill="#fff0c8" d="M6 22h18v1h-3v1H6z" />
      <path fill={dye} d="M10 5h16v15H9v2H6V10h2V7h2z" />
      <path fill={shade} d="M11 7h13v11H11zM7 10h2v10H7z" />
      <path fill={stripe} d="M10 5h5v1h-4v3h-1zm11 0h5v5h-1V6h-4zM10 15h1v4h4v1h-5zm15 0h1v5h-5v-1h4zM4 13h3v2H4zm0 5h3v2H4z" />
      <path fill={gleam} d="M17 8h2v2h2v2h2v1h-2v2h-2v2h-2v-2h-2v-2h-2v-1h2v-2h2z" />
      <path fill="#fff6da" d="M17 11h2v3h-2z" /><path fill="#c14459" d="M12 23h4v8h-1v-1h-2v1h-1z" />
    </>; break
    case 'aura': art = <>
      <path fill={shade} d="M11 4h10v2H11zM6 8h3v2H6zM3 12h2v8H3zm3 10h3v2H6zm5 4h10v2H11zm12-4h3v2h-3zm4-10h2v8h-2zM23 8h3v2h-3z" />
      <path fill={dye} d="M8 6h5v2H8zm13 0h3v2h-3zM5 10h2v4H5zm20 0h2v4h-2zM5 18h2v4H5zm20 0h2v4h-2zM8 24h5v2H8zm11 0h5v2h-5zM14 9h4v4h4v6h-4v4h-4v-4h-4v-6h4z" />
      <path fill={gleam} d="M15 5h2v6h1v2h2v2h5v2h-5v2h-2v2h-1v6h-2v-6h-1v-2h-2v-2H7v-2h5v-2h2v-2h1z" />
      <path fill="#fff9e2" d="M15 12h2v2h1v1h2v2h-2v1h-1v2h-2v-2h-1v-1h-2v-2h2v-1h1zM5 4h2v2H5zm20 21h2v2h-2z" />
      <path fill={stripe} d="M25 2h1v2h2v1h-2v2h-1V5h-2V4h2zM5 24h1v2h2v1H6v2H5v-2H3v-1h2z" />
    </>; break
    case 'cape': art = <>
      <path fill={ink} d="M6 3h7v2h6V3h7v9h1v6h2v8h-4v2h-5v2h-8v-2H7v-2H3v-8h2v-6h1z" />
      <path fill={stripe} d="M7 5h5v2h8V5h5v8h1v6h2v6h-4v2h-5v2h-6v-2H8v-2H4v-6h2v-6h1z" />
      <path fill={shade} d="M8 7h16v7h1v6h2v4h-5v2h-4v2h-4v-2h-4v-2H5v-4h2v-6h1z" />
      <path fill={dye} d="M10 8h12v8h1v5h2v3h-4v-3h-1v-5h-1v9h-2v2h-2v-2h-2v-9h-1v5h-1v3H7v-3h2v-5h1z" />
      <path fill={gleam} d="M10 11h1v5h-1zm11 0h1v5h-1zm-6 4h2v8h-2z" />
      <path fill={ink} d="M8 6h4v2h8V6h4v4h-3v2h-3v2h-4v-2h-3v-2H8z" />
      <path fill={stripe} d="M8 6h3v3H8zm13 0h3v3h-3zM11 9h3v1h-3zm7 0h3v1h-3zm-4 1h4v2h-4z" />
      <path fill="#fff4d2" d="M8 6h2v1H8zm13 0h2v1h-2zm-6 4h2v1h-2z" />
    </>; break
    case 'legendary': case 'epic': case 'rare': case 'common': {
      const [lid, face, trim, shine] = chest[id]
      art = <>
        <path fill={ink} d="M7 5h18v2h4v3h2v14h-3v3h-4v2H5v-2H2V11h2V8h3z" />
        <path fill={lid} d="M8 7h16v2h4v2h2v5h-6v3H3v-7h2v-2h3z" />
        <path fill={face} d="M3 19h21v-3h6v7h-3v3h-4v2H5v-2H3z" />
        <path fill={trim} d="M5 12h2v7H5zm19-3h2v2h2v5h-2v5h-2zm-3 6h2v12h-2zM5 19h2v7H5zm-2-2h20v2H3zm9-2h6v8h-6z" />
        <path fill={shine} d="M8 8h14v1H8zm-3 4h1v3H5zm8 4h4v2h-4zm-7 8h1v2H6z" />
        <path fill={ink} d="M14 19h2v3h-2zm-5 5h11v1H9zm17-4h2v2h-2z" />
        {id !== 'common' && <path fill={shine} d="M15 10h1v1h1v1h-1v1h-1v-1h-1v-1h1z" />}
      </>; break
    }
    case 'banner': art = <>
      <path fill={ink} d="M3 5h26v6h-3v14h-4v3h-4v3h-4v-3h-4v-3H6V11H3z" />
      <path fill={gild} d="M4 6h24v3H4zm4 3h16v15h-4v3h-3v2h-2v-2h-3v-3H8z" />
      <path fill="#5b4791" d="M9 10h14v13h-4v3h-3v2h-1v-2h-2v-3H9z" />
      <path fill="#d5b9ff" d="M15 12h2v3h3v2h2v2h-2v2h-2v2h-4v-2h-2v-2h-2v-2h2v-2h3zm0 6h-2v1h2v2h2v-2h2v-1h-2v-2h-2z" fillRule="evenodd" />
      <path fill="#fff0bb" d="M5 6h22v1H5zm10 18h2v1h-2z" />
    </>; break
    default: art = <>
      <path fill={ink} d="M18 2h4v4h3v12h-3v6h-4v6h-5v-4h-3v-3H5v-9h3v-4h5V6h5z" />
      <path fill="#a283eb" d="M19 4h2v4h2v9h-3v6h-4v5h-2v-4h-3v-4H7v-5h3v-3h5V8h4z" />
      <path fill="#eccdff" d="M19 6h1v8h-4v5h-3v-6h2v-3h4zM8 16h2v3H8z" />
      <path fill="#61458f" d="M21 13h2v4h-3v5h-4v4h-2v-5h2v-4h5z" />
    </>
  }
  return <svg className="cup-prize-sprite" width={size} height={size} viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden="true" focusable="false">{art}</svg>
}

const tone = (color: string) => ({ '--cup-prize-tone': color }) as CSSProperties

// Season month `YYYY-MM` as a month name (and year) in the interface language. The service describes the season; this only words it.
export function useMonthLabel(): (month: string, withYear: boolean) => string {
  const locale = useLocale()
  return (month, withYear) => {
    const [y, m] = month.split('-').map(Number)
    const date = new Date(Date.UTC(y, (m || 1) - 1, 1))
    if (!Number.isFinite(date.getTime())) return month
    const options: Intl.DateTimeFormatOptions = withYear ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { month: 'long', timeZone: 'UTC' }
    let text: string
    try { text = new Intl.DateTimeFormat(locale, options).format(date) } catch { text = new Intl.DateTimeFormat('en', options).format(date) }
    return withYear ? text.charAt(0).toLocaleUpperCase(locale) + text.slice(1) : text.toLocaleLowerCase(locale)
  }
}

export function Rewards({ data, go }: Panel) {
  const t = useT()
  const name = usePrizeName()
  const month = useMonthLabel()
  const { season } = data
  const houses = useHouses()
  const owned = new Set(data.prizes)
  const shopClosed = data.closed || data.now >= data.shopEnd
  const crest = (house: House) => <span className="cup-prize-crest" role="img" aria-label={houses[house][0]}><img src={armsHd[house]} alt="" width={30} height={31} style={{imageRendering: 'pixelated'}} /></span>
  const upcoming = t('cup|Предстоит')
  const pending = t('cup|Ожидает подтверждения')
  const missed = t('cup|Не получено')
  const eligible = t('cup|Условие выполнено')
  const obtained = t('cup|Получено')
  const exclusive = t('cup|Не продаётся')
  const teamState = (id: string, winner: House | null, ended: boolean) =>
    owned.has(id) ? obtained : !ended ? upcoming : data.house == null || (winner != null && winner !== data.house) ? missed : pending
  // The cape is drawn in the player's colours as well; only the corner crest names the champion.
  const monthlyHouse = data.house ?? data.champion
  const progress = Math.min(data.points, season.banner.points)
  const bannerState = owned.has(season.banner.prize) ? obtained : data.points >= season.banner.points ? eligible : data.finished ? missed : t('cup|Набирай очки')

  const [fit, setFit] = useState<{ id: string; house: House } | null>(null)
  const tryOn = (id: string, house: House) => RewardFit && ['scarf','hat','book','aura','cape'].includes(id) && (
    <button type="button" className="btn secondary" aria-label={`${t('cup|Примерить')}: ${name(id)}`}
      onClick={() => setFit({ id, house })}>{t('cup|Примерить')}</button>
  )
  if (fit && RewardFit) return <Suspense fallback={<Prize id={fit.id} house={fit.house} size={96} />}>
    <RewardFit id={fit.id} initial={fit.house} back={() => setFit(null)} />
  </Suspense>
  return <div className="cup-prize-gallery">
    <div className="cup-prize-hall">
      <section className="cup-prize-section">
        <header className="cup-prize-heading"><h2>{t('cup|Награды раундов')}</h2><span>{exclusive}</span></header>
        <div className="cup-prize-weeks">
          {season.rounds.map(({ prize: id }, i) => {
            const winner = data.winners[i] ?? null
            const preview = data.house ?? winner ?? (i as House)
            const ended = winner != null || data.finished || data.round > i + 1
            const active = !ended && data.round === i + 1
            const status = owned.has(id) || ended ? teamState(id, winner, ended) : active
              ? t('cup|Текущий раунд') : upcoming
            return <article className="cup-card cup-prize-card" key={i} data-active={active} style={tone(colors[preview])}>
              <div className="cup-prize-stage">
                <span className="cup-prize-index">{t('cup|Раунд {n}', { n: i + 1 })}</span>
                <Prize id={id} house={preview} size={80} />
              </div>
              <div className="cup-prize-label"><h3>{name(id)}</h3><span data-earned={owned.has(id)}>{status}</span></div>
              {tryOn(id, preview)}
            </article>
          })}
        </div>
        <p className="cup-prize-note">{t('cup|Победа факультета и вклад в этом раунде.')}</p>
      </section>
      <section className="cup-prize-section">
        <header className="cup-prize-heading"><h2>{t('cup|Приз месяца')}</h2><span>{exclusive}</span></header>
        <article className="cup-card cup-prize-card cup-prize-feature" style={tone(monthlyHouse == null ? '#9171c9' : colors[monthlyHouse])}>
          <div className="cup-prize-stage">
            <span className="cup-prize-index">{month(season.month, true)}</span>
            {data.champion != null && crest(data.champion)}
            <Prize id={season.champion} house={monthlyHouse ?? 0} size={96} />
          </div>
          <div className="cup-prize-label"><h3>{name(season.champion)}</h3>
            <span data-earned={owned.has(season.champion)}>{teamState(season.champion,data.champion, data.finished || data.champion != null)}</span>
          </div>
          {tryOn(season.champion, monthlyHouse ?? 0)}
        </article>
        <p className="cup-prize-note">{t('cup|Плащ получат 10 лучших игроков по итогам всего сезона.')}</p>
      </section>
    </div>

    <div className="cup-prize-extras">
      <section className="cup-prize-section">
        <header className="cup-prize-heading"><h2>{t('cup|Баннер за очки')}</h2></header>
        <article className="cup-card cup-prize-card cup-prize-row" style={tone('#b093e6')}>
          <div className="cup-prize-stage"><Prize id={season.banner.prize} house={0} size={64} /></div>
          <div className="cup-prize-label"><h3>{name(season.banner.prize)}</h3><span data-earned={owned.has(season.banner.prize)}>{bannerState}</span>
            <p>{t('cup|Очки за сезон: {points} / {target}', { points: progress, target: season.banner.points })}</p>
          </div>
        </article>
      </section>
      <section className="cup-prize-section">
        <header className="cup-prize-heading"><h2>{t('cup|Магазин за монеты')}</h2></header>
        <div className="cup-card cup-prize-card cup-prize-row" style={tone('#c18bd6')}>
          <div className="cup-prize-stage"><Prize id="epic" house={0} size={64} /></div>
          <div className="cup-prize-label"><h3>{t('cup|Лавка чародея')}</h3>
            <p>{shopClosed ? t('cup|Покупки завершены') : t('cup|Монеты Кубка: {n}', { n: data.coins })}</p>
            <button type="button" className="btn secondary" onClick={() => go('shop')}>{t('cup|В магазин')}</button>
          </div>
        </div>
      </section>
    </div>
  </div>
}
