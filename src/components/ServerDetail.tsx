import { useEffect, useState } from 'react'
import { intlTag, useT } from '../i18n'
import { Icon } from './Icon'
import { StagePage } from '../stage/StagePage'
import { serverScene } from './servers/serverScene'
import { SrvFacts, SrvLogo, SrvTile } from './servers/SrvTile'
import { RoomPage } from './servers/RoomPage'
import { Stat } from './servers/Stat'
import { fmtN, motdParts } from '../lib/format'
import { honestOnline } from '../lib/onlineHonest'
import { useProfiles } from '../state/profiles'
import { setNewBuildPreset } from '../state/newBuild'
import { openModal, showToast } from '../state/ui'
import { useServerDetail } from '../state/serverDetail'
import { isFav, useServerMemory } from '../state/serverMemory'
import { useServerFull, useServerWeek, useSimilar, type UpPoint } from '../state/serverFull'
import { stripMotdEmoji } from '../lib/serverName'
import { copyText } from '../lib/clipboard'
import { openExt } from '../lib/api'
import { serverVersions, versionFits } from '../lib/mcVersion'
import { useServerJoin, versionRange } from './ServerRow'
import type { SnapshotServer } from '../lib/snapshot'
import '../styles/17-v8-kit.css'
import '../styles/18-v8-servers.css'
import '../styles/18c-servers-v3.css'
import '../screens/servers-stage.css'
import './servers/server-page.css'
import { openImage } from './lightboxStore'

const SOCIAL = new Set(['http:', 'https:'])
const safeUrl = (u?: string | null): string => {
  try {
    return u && SOCIAL.has(new URL(u).protocol) ? u : ''
  } catch {
    return ''
  }
}

/** Онлайн за неделю одной ломаной без градиентов: те же точки, что у графика на millida.net. */
function Week({ points }: { points: UpPoint[] }) {
  const vals = points.map((p) => p.players)
  const max = Math.max(1, ...vals)
  const t0 = Date.parse(points[0]!.time)
  const span = Math.max(1, Date.parse(points[points.length - 1]!.time) - t0)
  const xy = points.map((p) => [((Date.parse(p.time) - t0) / span) * 600, 112 - (p.players / max) * 100] as const)
  const line = xy.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ')
  const fmt = new Intl.DateTimeFormat(intlTag(), { weekday: 'short' })
  const day = (iso: string) => fmt.format(new Date(iso))
  const marks = [0, 2, 4, 6].map((k) => points[Math.min(points.length - 1, Math.round((k / 6) * (points.length - 1)))]!)
  return (
    <>
      <div className="v8-chart" role="img" aria-label={'max ' + fmtN(max)}>
        <svg viewBox="0 0 600 120" preserveAspectRatio="none">
          <polygon className="ar" points={'0,120 ' + line + ' 600,120'} />
          <polyline className="ln" points={line} />
        </svg>
      </div>
      <div className="v8-chart-ax">
        {marks.map((p, i) => (
          <span key={i}>{day(p.time)}</span>
        ))}
      </div>
    </>
  )
}

function Stars({ n }: { n: number }) {
  return (
    <span className="v8-stars" aria-label={n + '/5'}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= Math.round(n) ? '' : 'off'}>
          <Icon id="i-star" />
        </span>
      ))}
    </span>
  )
}

/**
 * Снимки сервера без его же логотипа: владельцы кладут туда квадратную эмблему по нескольку раз. Снимок игры всегда
 * заметно шире, чем выше. `null` — ещё грузятся.
 */
function useShots(urls: string[]): string[] | null {
  const key = urls.join('|')
  const [got, setGot] = useState<{ key: string; list: string[] } | null>(null)
  useEffect(() => {
    let dead = false
    const wide = (u: string) =>
      new Promise<string | null>((done) => {
        const img = new Image()
        img.onload = () => done(img.naturalWidth > img.naturalHeight * 1.25 ? u : null)
        img.onerror = () => done(null)
        img.src = u
      })
    void Promise.all(key ? key.split('|').map(wide) : []).then((l) => !dead && setGot({ key, list: l.filter((x): x is string => !!x) }))
    return () => {
      dead = true
    }
  }, [key])
  return got?.key === key ? got.list : key ? null : []
}

/**
 * Страница сервера: нажали на плитку — провалились в неё, действие внутри одно («Играть»). Из «Похожих» открывается
 * следующая такая же: ключ — сервер, поэтому шапка и содержимое новые.
 */
function Page({ sv }: { sv: SnapshotServer }) {
  const t = useT()
  const close = useServerDetail((s) => s.close)
  const full = useServerFull(sv.slug || undefined)
  const week = useServerWeek(sv.slug || undefined)
  const sim = useSimilar(sv.slug || undefined)
  const { join, label, wakes, busy } = useServerJoin(sv)
  const [more, setMore] = useState(false)
  const [menu, setMenu] = useState(false)
  const fav = useServerMemory((m) => m.fav)
  const favd = isFav(fav, sv)
  const toggleFav = useServerMemory((m) => m.toggleFav)
  const f = full.state === 'ok' ? full.data : null
  const on = sv.isOnline

  const copyIp = async () => {
    if (!sv.ip) return
    showToast((await copyText(sv.ip)) ? t('Адрес скопирован: {ip}', { ip: sv.ip }) : t('Скопируй адрес вручную: {ip}', { ip: sv.ip }))
  }
  const wanted = serverVersions(sv.versions)
  const serverVersion = wanted[0] || ''
  const hasBuild = useProfiles.getState().profiles.some((p) => versionFits(p.version, wanted))
  const makeBuild = () => {
    setNewBuildPreset({ version: serverVersion, name: (sv.name || t('Сервер')).slice(0, 24) })
    close()
    openModal('nbModal')
  }

  const tags = [...new Set([...(f?.featureLabels ?? []), ...(f?.aiTags ?? []), ...(sv.tags ?? [])])].slice(0, 10)
  const desc = stripMotdEmoji(f?.description || f?.shortDesc || f?.aiDescription || sv.desc)
  const reviews = (f?.reviews ?? []).slice(0, 3)
  const site = safeUrl(f?.websiteUrl)
  // «Донат» из карточки рейтинга скрыт: ссылка своя у сервера, не автодонат Millida. Магазин — только когда сервер подключён.
  const shop = safeUrl(f?.tradeShopUrl)
  const sent = (f?.screenshots ?? []).map(safeUrl).filter(Boolean)
  const shots = useShots(sent)
  const created = f?.createdAt || sv.createdAt
  const day = (iso: string) => {
    const d = new Date(iso)
    return Number.isNaN(+d) ? null : d.toLocaleDateString(intlTag(), { day: 'numeric', month: 'short', year: 'numeric' })
  }
  const disc = safeUrl(f?.discordInviteUrl)
  const wait = full.state === 'loading' && !!sv.slug
  const n = (x?: number | null) => (x ? fmtN(Math.round(x)) : null)
  const chart = week.state !== 'none' && !(week.state === 'ok' && week.data.length < 2) && !!sv.slug
  const motd = sv.banner ? '' : sv.motdLine || sv.motd

  const acts = (
    <>
      {sv.ip ? (
        <button className="btn lg secondary sdp-ip" data-track="copy_ip" title={sv.ip} aria-label={t('Скопировать адрес')} onClick={copyIp}>
          <Icon id="i-copy" flat /> <span>{sv.ip}</span>
        </button>
      ) : null}
      {sv.ip ? (
        <button
          className="btn lg primary sp-play"
          disabled={(!on && !wakes) || busy}
          data-track={wakes ? 'join_wake' : 'join'}
          data-autofocus
          onClick={() => {
            join()
            close()
          }}
        >
          <Icon id="i-play" flat /> {wakes && label === 'Играть' ? t('Включить и зайти') : t(label)}
        </button>
      ) : (
        <span className="v8-chip">{t('Вход по заявке')}</span>
      )}
      <span
        className="svx-menu-wrap"
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !menu) return
          e.preventDefault()
          setMenu(false)
        }}
      >
        <button className={'btn lg secondary svx-menu-btn' + (menu ? ' on' : '')} aria-label={t('Ещё')} aria-haspopup="menu" aria-expanded={menu} data-track="server_menu" onClick={() => setMenu((v) => !v)}>
          <Icon id={menu ? 'i-x' : 'i-dots'} />
        </button>
        {menu ? (
          <span className="svx-menu" role="menu" onMouseLeave={() => setMenu(false)}>
            <button role="menuitem" data-track={favd ? 'server_unfav' : 'server_fav'} onClick={() => (toggleFav(sv), setMenu(false))}>
              <Icon id="i-heart" /> {favd ? t('В избранном') : t('В избранное')}
            </button>
            <button role="menuitem" data-track="server_make_build" onClick={makeBuild}>
              <Icon id="i-plus" /> {hasBuild ? t('Ещё сборка') : serverVersion ? t('Сборка {version}', { version: serverVersion }) : t('Сборка под сервер')}
            </button>
            {shop ? (
              <button role="menuitem" data-track="server_shop" onClick={() => openExt(shop)}>
                <Icon id="i-gift" /> {t('Магазин сервера')}
              </button>
            ) : null}
            {site ? (
              <button role="menuitem" data-track="server_site" onClick={() => openExt(site)}>
                <Icon id="i-globe" /> {t('Сайт сервера')}
              </button>
            ) : null}
            {disc ? (
              <button role="menuitem" data-track="server_discord" onClick={() => openExt(disc)}>
                <Icon id="i-msg" /> Discord
              </button>
            ) : null}
          </span>
        ) : null}
      </span>
    </>
  )

  return (
    <StagePage scene={serverScene(sv)} icon={<SrvLogo sv={sv} />} title={sv.name} line={<SrvFacts sv={sv} />} acts={acts} onClose={close} section="server_detail">
      <div className="sdp" data-kind="server" data-id={sv.slug || sv.ip || undefined}>
        {wanted.length && !hasBuild ? (
          <p className="cat-warn">
            <Icon id="i-alert" />
            {t('Нет сборки под {version}', { version: versionRange(wanted) })}
          </p>
        ) : null}

        <div className="sdp-stats">
          <Stat v={on ? (sv.onlineApprox ? '~' : '') + fmtN(honestOnline(sv)) : '0'} label={t('Играют сейчас')} />
          <Stat v={n(f?.peakOnline24h)} wait={wait} label={t('Пик за сутки')} />
          <Stat v={n(f?.avgOnline)} wait={wait} label={t('Средний онлайн')} />
          <Stat v={n(f?.recordOnline)} wait={wait} label={t('Рекорд онлайна')} />
          <Stat v={fmtN(sv.votes ?? f?.votes30d ?? 0)} label={t('Голосов за 30 дней')} />
          <Stat v={f?.avgRating ? f.avgRating.toLocaleString(intlTag(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : null} wait={wait} label={t('Отзывы')} />
          <Stat v={created ? day(created) : null} wait={wait} label={t('Создан')} />
        </div>

        {!shots ? (
          <div className="svx-shots" aria-hidden="true">
            {sent.map((u) => (
              <span key={u} className="svx-shot skel" />
            ))}
          </div>
        ) : shots.length ? (
          <div className="svx-shots" role="list">
            {shots.map((u, i) => (
              <button key={u} type="button" role="listitem" className="svx-shot" aria-label={t('Скриншот {n}', { n: i + 1 })} data-track="server_shot" onClick={() => openImage(u, undefined, shots)}>
                <img src={u} alt="" draggable={false} />
              </button>
            ))}
          </div>
        ) : null}

        <div className="sdp-two">
          {chart ? (
            <section>
              <h2 className="v8-sc-h">{t('Онлайн за неделю')}</h2>
              {week.state === 'ok' ? <Week points={week.data} /> : <div className="v8-chart skel" aria-hidden="true" />}
            </section>
          ) : null}
          {sv.banner || motd || desc || tags.length ? (
            <section className="sdp-about">
              {sv.banner ? <img className="sdp-ban" src={sv.banner} alt="" onError={(e) => e.currentTarget.remove()} /> : null}
              {motd ? (
                <p className="sdp-motd">
                  {motdParts(motd).map((p, i) => (
                    <span key={i} style={{ color: p.color, ...(p.bold ? { fontWeight: 700 } : {}) }}>
                      {p.text}
                    </span>
                  ))}
                </p>
              ) : null}
              {desc ? <p className={'v8-sc-desc' + (more ? '' : ' clamp')}>{desc}</p> : null}
              {desc.length > 320 ? (
                <button className="btn sm secondary" data-track="server_desc_more" onClick={() => setMore((v) => !v)}>
                  {more ? t('Свернуть') : t('Показать полностью')}
                </button>
              ) : null}
              {tags.length ? (
                <div className="v8-sc-chips">
                  {tags.map((x) => (
                    <span key={x} className="v8-chip">
                      {x}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>

        {reviews.length ? (
          <section>
            <h2 className="v8-sc-h">{t('Отзывы')}</h2>
            <div className="v8-revs">
              {reviews.map((r) => (
                <div key={r.id} className="v8-rev">
                  <div className="v8-rev-h">
                    {r.authorName}
                    <Stars n={r.rating} />
                  </div>
                  {r.text ? <p>{r.text}</p> : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {(sim.state === 'ok' && sim.data.length) || (sim.state === 'loading' && sv.slug) ? (
          <section>
            <h2 className="v8-sc-h">{t('Похожие серверы')}</h2>
            <div className="sdp-sim">
              {sim.state === 'ok'
                ? sim.data.slice(0, 6).map((s, i) => <SrvTile key={s.slug} sv={s} row="sim" pos={i + 1} fav={isFav(fav, s)} onFav={() => toggleFav(s)} />)
                : [0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="svp skel" aria-hidden="true" />)}
            </div>
          </section>
        ) : null}
      </div>
    </StagePage>
  )
}

export function ServerDetail() {
  const sv = useServerDetail((s) => s.sv)
  const room = useServerDetail((s) => s.room)
  if (room) return <RoomPage key={room.id} r={room} />
  return sv ? <Page key={sv.slug || sv.ip || sv.name} sv={sv} /> : null
}
