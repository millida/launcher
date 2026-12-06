import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { api, mirrorAsset } from '../../lib/api'
import { plural } from '../../lib/format'
import type { RatingServer } from '../../state/servers'
import { intlTag, useT } from '../../i18n'

type BedrockServer = RatingServer & { port?: number | null; bedrockIp?: string | null; bedrockPort?: number | null; edition?: string }

const SERVERS = 12
const BEDROCK_PORT = 19132

const address = (s: BedrockServer): { host: string; port: number } | null => {
  const host = s.bedrockIp || s.ip
  if (!host) return null
  const port = s.bedrockPort || (s.edition === 'BEDROCK' ? s.port : null) || BEDROCK_PORT
  return { host, port }
}

export function BedrockServers({ on, onJoin }: { on: boolean; onJoin: (host: string, port: number) => void }) {
  const t = useT()
  const [servers, setServers] = useState<BedrockServer[] | null>(null)

  useEffect(() => {
    if (!on) return
    let alive = true
    api<{ servers?: BedrockServer[] }>('/rating/servers?limit=' + SERVERS + '&offset=0&sort=online&edition=BEDROCK')
      .then((r) => alive && setServers(r.servers || []))
      .catch(() => alive && setServers([]))
    return () => {
      alive = false
    }
  }, [on])

  if (servers && !servers.length) return null
  return (
    <section className="hub-sec">
      <div className="ph-shelf-head">
        <h2>{t('Серверы Bedrock')}</h2>
      </div>
      <div className="hub-grid gm-bd-grid">
        {servers === null
          ? Array.from({ length: 6 }, (_, i) => (
              <span key={i} className="ph-card skel-card" aria-hidden="true">
                <span className="ph-card-art skel"></span>
                <span className="ph-card-body">
                  <span className="skel skel-line" style={{ width: '60%' }}></span>
                </span>
              </span>
            ))
          : servers.map((s, i) => {
              const a = address(s)
              const art = s.bannerUrl || s.logoUrl
              const online = s.online ? s.online.toLocaleString(intlTag()) : ''
              return (
                <button
                  key={s.slug}
                  className="ph-card"
                  data-sound="play"
                  data-track="bedrock_join"
                  data-id={s.slug}
                  data-pos={i}
                  disabled={!a}
                  onClick={() => a && onJoin(a.host, a.port)}
                >
                  <span className={'ph-card-art' + (s.bannerUrl ? '' : ' gm-bd-logo')}>
                    {art ? (
                      <img
                        src={mirrorAsset(art)}
                        alt=""
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none'
                        }}
                      />
                    ) : (
                      <Icon id="i-server" />
                    )}
                    <span className="gm-bd-play">
                      <Icon id="i-play" />
                    </span>
                  </span>
                  <span className="ph-card-body">
                    <b>{s.name}</b>
                    <span className="ph-card-meta">
                      {s.online
                        ? plural(s.online, t('{n} игрок', { n: online }), t('{n} игрока', { n: online }), t('{n} игроков', { n: online }))
                        : a
                          ? a.host
                          : ''}
                    </span>
                  </span>
                </button>
              )
            })}
      </div>
    </section>
  )
}
