import { Icon } from '../Icon'
import { ChestLive } from '../daily/ChestLive'
import { playLeftText, usePlayChests, usePlayChestsLive } from '../../state/playChests'
import { Countdown } from './parts'
import { useT } from '../../i18n'
import '../../styles/pixel/fair.css'

const WINTER_TINT = '#e9eeff'

/** До 00:00 МСК — когда обновятся сундуки за игру. */
const mskReset = () => {
  const msk = Date.now() + 3 * 3_600_000
  return new Date(Math.floor(msk / 86_400_000 + 1) * 86_400_000 - 3 * 3_600_000).toISOString()
}

/**
 * Сундуки за время игры отдельным блоком магазина: три слота, таймер до следующего
 * и одна яркая кнопка «Забрать сундуки» со счётчиком готовых. Выдача — прежняя
 * (state/playChests), здесь только место и вид. Из лобби сюда ведёт openShopAt('shop-playchests').
 */
export function PlayChestsBlock({ on }: { on: boolean }) {
  const t = useT()
  const view = usePlayChests((s) => s.view)
  const at = usePlayChests((s) => s.at)
  const busy = usePlayChests((s) => s.busy)
  usePlayChestsLive(on)
  if (!view) return null
  const left = view.nextInS === null ? null : Math.max(0, view.nextInS - Math.floor((Date.now() - at) / 1000))
  const winter = view.theme === 'newyear'
  return (
    <section id="shop-playchests" className="sv-sec ws-pc" data-section="playchests">
      <div className="sh-head">
        <h2>{winter ? t('Новогодние сундучки') : t('Сундуки за игру')}</h2>
        <span className="bn-reset" title={t('Обновятся в 00:00 МСК')}>
          <Icon id="i-clock" />
          <Countdown to={mskReset()} />
        </span>
      </div>
      <div className={'card ws-pc-card' + (view.ready ? ' is-ready' : '')}>
        <div className="ws-pc-slots">
          {Array.from({ length: view.limit }, (_, i) => {
            const state = i < view.claimed ? 'got' : i < view.earned ? 'ready' : i === view.earned ? 'next' : 'locked'
            return (
              <div key={i} className={'ws-pc-slot is-' + state}>
                <ChestLive ready={state === 'ready'} tier="COMMON" tint={winter ? WINTER_TINT : undefined} size={64} />
                {state === 'got' ? <Icon id="i-check" /> : null}
              </div>
            )
          })}
        </div>
        <div className="ws-pc-main">
          <b className="ws-pc-timer">
            {left !== null ? t('Следующий сундук через {time}', { time: playLeftText(left) }) : view.ready ? t('Сундуков готово: {n}', { n: view.ready }) : t('Сундуки — завтра')}
          </b>
          <button className="btn lg primary ws-pc-claim" disabled={!view.ready || busy} data-track="play_chest_claim" onClick={() => void usePlayChests.getState().claim()}>
            <Icon id="i-chest" />
            {t('Забрать сундуки')}
            <span className="ws-pc-n">{view.ready}</span>
          </button>
        </div>
      </div>
    </section>
  )
}
