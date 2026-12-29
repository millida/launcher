import { Suspense, lazy, useEffect, useState } from 'react'
import { Head } from '../Head'
import { Overlay } from '../v8/Overlay'
import { RARITY_NAME_SHORT } from '../shop/rarity'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { shareOf, type Thing } from '../../lib/collection'
import { loadCopy, wearName, wearStep, wearText, type CopyPage } from '../../lib/copy'
import { wearNow } from '../../state/wearIntent'
import { formatNumber, intlTag, useT } from '../../i18n'
import { CopyNo, WearBar } from './CopyMark'
import './copy.css'

const ShopStage = lazy(() => import('../shop/ShopStage').then((m) => ({ default: m.ShopStage })))

const day = (iso: string | null): string => {
  const at = iso ? new Date(iso) : null
  return at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString(intlTag(), { day: 'numeric', month: 'long' }) : ''
}

/**
 * Окно экземпляра: вещь на герое, номер, доля игроков, износ и история. Номер и износ уже пришли с коллекцией, историю
 * спрашиваем здесь; не ответила — её просто нет.
 */
export default function CopyWindow({ x, players, own, onShare, onClose }: { x: Thing; players: number; own: boolean; onShare: () => void; onClose: () => void }) {
  const t = useT()
  const [page, setPage] = useState<CopyPage | null>(null)
  useEffect(() => {
    let alive = true
    loadCopy(x.ref.code, x.no).then((p) => alive && setPage(p), () => {})
    return () => {
      alive = false
    }
  }, [x.ref.code, x.no])
  const pal = RARITY_PALETTE[x.ref.rarity]
  const share = shareOf(x.owners, players)
  const wear = x.wear ?? 0
  const step = wearStep(wear)
  return (
    <Overlay center size={980} backdrop label={x.ref.name} onClose={onClose}>
      <div className="cpw" style={{ ['--rt' as string]: pal.tone }}>
        <div className="cpw-art">
          <Suspense fallback={null}>
            <ShopStage on items={[x.ref]} loader tone={pal.tone} />
          </Suspense>
        </div>
        <div className="cpw-say">
          <span className="cpw-tags">
            <span style={{ background: pal.solid, color: pal.ink }}>{RARITY_NAME_SHORT[x.ref.rarity]}</span>
            {x.gone ? <span>{t('Больше не продаётся')}</span> : null}
            {page?.first ? <span className="is-gold">{t('Первый выпуск')}</span> : null}
          </span>
          <h2>{x.ref.name}</h2>
          <span className="cpw-two">
            <span>
              <CopyNo n={x.no} big />
              {page && page.minted > 1 ? <small>{t('из {n}', { n: formatNumber(page.minted) })}</small> : null}
            </span>
            {share ? (
              <span>
                <b>{share}</b>
                <small>{t('игроков с такой')}</small>
              </span>
            ) : null}
          </span>
          <span className="cpy">
            <span className="cpy-w">
              <b style={{ color: step.tone }}>{wearName(step.key)}</b>
              <small>{wearText(wear)}</small>
            </span>
            <WearBar wear={wear} />
          </span>
          {page?.by || page?.top ? (
            <span className="cpw-who">
              {page.by ? (
                <span>
                  <Head nick={page.by} size={32} />
                  <b>{page.by}</b>
                  <small>{[day(page.at), page.from].filter(Boolean).join(', ')}</small>
                </span>
              ) : null}
              {page.top && x.no !== 1 ? (
                <span>
                  <CopyNo n={1} />
                  <Head nick={page.top.name} size={32} />
                  <b>{page.top.name}</b>
                  <small>{day(page.top.at)}</small>
                </span>
              ) : null}
            </span>
          ) : null}
          <span className="cpw-acts">
            <button type="button" className="btn lg primary" data-track="copy_share" data-id={x.ref.code} onClick={onShare}>
              {t('Похвастаться')}
            </button>
            {own ? (
              <button type="button" className="btn lg secondary" data-track="copy_wear" data-id={x.ref.code} onClick={() => (onClose(), void wearNow([{ code: x.ref.code }]))}>
                {t('Надеть')}
              </button>
            ) : null}
          </span>
        </div>
      </div>
    </Overlay>
  )
}
