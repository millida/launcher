import { Logo, useServerJoin } from '../ServerRow'
import { useRatingFeed } from '../../state/ratingFeed'
import { honestOnline } from '../../lib/onlineHonest'
import { fmtN } from '../../lib/format'
import { openServerDetail } from '../../state/serverDetail'
import type { SnapshotServer } from '../../lib/snapshot'
import { useT } from '../../i18n'
import { MIN_ROWS, pickTopServers } from './topServersPick'
import '../../styles/pixel/top-servers.css'

function Row({ sv }: { sv: SnapshotServer }) {
  const t = useT()
  const { join, label, busy } = useServerJoin(sv)
  return (
    <div className="tsv-row" data-track="top_server_open" data-id={sv.slug || sv.ip || undefined} onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) openServerDetail(sv) }}>
      <Logo sv={sv} />
      <b className="tsv-name">{sv.name}</b>
      <span className="tsv-on">{fmtN(honestOnline(sv))}</span>
      <button type="button" className="btn sm primary" disabled={busy} data-track="top_server_join" data-id={sv.slug || sv.ip || undefined} onClick={join}>
        {t(label)}
      </button>
    </div>
  )
}

/** Блок лобби «Топ-серверы»: 3–4 людных сервера рейтинга, «Играть» — тот же быстрый вход, что у строк рейтинга. */
export function TopServers({ on }: { on: boolean }) {
  const t = useT()
  const feed = useRatingFeed({ step: 10, on })
  const top = pickTopServers(feed.list)
  if (top.length < MIN_ROWS) return null
  return (
    <section className="tsv" aria-label={t('Топ-серверы')}>
      <b className="tsv-head">{t('Топ-серверы')}</b>
      {top.map((sv) => (
        <Row key={sv.slug || sv.ip || sv.name} sv={sv} />
      ))}
    </section>
  )
}
