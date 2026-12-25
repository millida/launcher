import { Fragment } from 'react'
import { ItemCardArt } from '../shop/ItemCardArt'
import { formatNumber, useT } from '../../i18n'
import { plural } from '../../lib/format'
import { FIRST_GOLD, type Trophy } from '../../lib/collection'
import { serverName } from '../../lib/profileFlex'

/** Полка: то, что нельзя просто купить, стоит предметами, под каждым — табличка. */
export function TrophyShelf({ list, onItem }: { list: Trophy[]; onItem: (code: string | null) => void }) {
  const t = useT()
  if (!list.length) return null
  const wins = (n: number) => plural(n, t('победа подряд'), t('победы подряд'), t('побед подряд'))
  const say = (x: Trophy): [string, string] => {
    if (x.kind === 'streak') return [formatNumber(x.n), wins(x.n)]
    if (x.kind === 'cup') return [t('{n}-й', { n: formatNumber(x.place) }), serverName(x.server)]
    return [x.kind === 'first' ? '№ ' + formatNumber(x.thing.no) : t('Больше не продаётся'), x.thing.ref.name]
  }
  return (
    <div className="pfh-shelf" role="list">
      {list.map((x) => {
        const [big, small] = say(x)
        const code = 'thing' in x ? x.thing.ref.code : null
        const gold = x.kind === 'first' ? x.thing.no <= FIRST_GOLD : 'gold' in x && x.gold
        return (
          <div key={x.kind + (code ?? ('server' in x ? x.server : ''))} className={'pfh-tr' + (gold ? ' is-gold' : '') + (x.kind === 'gone' ? ' is-gone' : '')} role="listitem" aria-label={big + ', ' + small} onPointerEnter={code ? () => onItem(code) : undefined} onPointerLeave={code ? () => onItem(null) : undefined}>
            <span className="pfh-tr-it" aria-hidden="true">
              {x.kind === 'streak' ? <img className="is-px" src={x.gold ? '/profile/skull-gold.png' : '/profile/skull.png'} alt="" draggable={false} /> : null}
              {x.kind === 'cup' ? (
                <Fragment>
                  <img className="is-px" src={x.gold ? '/profile/cup-gold.png' : '/profile/cup.png'} alt="" draggable={false} />
                  {x.icon ? <img className="pfh-tr-logo" src={x.icon} alt="" draggable={false} /> : null}
                  <i>{x.place}</i>
                </Fragment>
              ) : null}
              {'thing' in x ? <ItemCardArt item={x.thing.ref} /> : null}
            </span>
            <span className="pfh-tr-say">
              <b>{big}</b>
              <small>{small}</small>
            </span>
          </div>
        )
      })}
    </div>
  )
}
