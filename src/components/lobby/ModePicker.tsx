import { useEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent as Key } from 'react'
import { createPortal } from 'react-dom'
import { useMarketOffers, useT } from '../../i18n'
import type { Profile } from '../../ipc/commands'
import { LOADER_NAME, fmtPlaytime } from '../../lib/format'
import { modeKey, modeName, pickList, recentBuilds } from '../../lib/lobbyModes'
import { ANARCHY, anarchyMode } from '../../lib/ownServer'
import { NEWEST } from '../../lib/sceneArt'
import { sameMode, useLobby, type LobbyMode } from '../../state/lobbyMode'
import { usePlayStats } from '../../state/playStats'
import { usePromo } from '../../state/promo'
import { setScreen } from '../../state/ui'
import { Icon } from '../Icon'
import { openCatalogHome } from '../playhub/hubTab'
import { ModeArt } from './LobbyStrip'
import '../../styles/pixel/bp-pop.css'
import './mode-picker.css'

const GAP = 10
/** Ниже этого список неудобно листать, выше — он закрывает всё лобби. */
const TALL = 460

/**
 * «Во что играем»: список над плашкой лобби. Нажал на строку — плашка сменилась, на стрелку — игра запускается сразу.
 * Чего здесь нет, ищут в «Серверах» и «Каталоге».
 */
export function ModePicker({ at, mode, profiles, busy, onPlay, onClose }: { at: DOMRect; mode: LobbyMode | null; profiles: Profile[]; busy: boolean; onPlay: (m: LobbyMode) => void; onClose: () => void }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const played = usePlayStats((s) => s.stats.builds)
  const promo = usePromo((s) => s.promo.lobby === ANARCHY.mode)
  const partners = useMarketOffers('partners')
  const list = useMemo(
    () => pickList(mode, recentBuilds(profiles, played), [...(promo && partners ? [anarchyMode()] : []), { kind: 'version', version: NEWEST }]),
    [profiles, played, promo, partners, mode && modeKey(mode)],
  )
  useEffect(() => {
    const rows = box.current?.querySelector<HTMLElement>('.mp-row.on .bp-item') ?? box.current?.querySelector<HTMLElement>('.bp-item')
    rows?.focus({ preventScroll: true })
    rows?.scrollIntoView({ block: 'nearest' })
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose())
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', onClose)
    }
  }, [])
  const step = (e: Key) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('.bp-item') ?? [])]
    const i = rows.findIndex((r) => r.parentElement!.contains(document.activeElement))
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }
  const go = (screen: 'servers' | 'playhub') => {
    onClose()
    if (screen === 'playhub') openCatalogHome()
    setScreen(screen)
  }
  // На большом окне полка крупнее (lobby-dock.css): список растёт вместе с ней.
  const side = document.querySelector('.lobby-side')
  const k = (side && parseFloat(getComputedStyle(side).zoom)) || 1
  const place = { zoom: k, left: at.left / k, width: at.width / k, bottom: (window.innerHeight - at.top + GAP) / k, maxHeight: Math.min(TALL, (at.top - GAP * 2) / k) } as CSSProperties
  return createPortal(
    <div className="bp-pop-bg mp-bg" onPointerDown={onClose}>
      <div ref={box} className="bp-pop mp" role="dialog" aria-modal="true" aria-label={t('Во что играем?')} data-section="mode_picker" style={place} onPointerDown={(e) => e.stopPropagation()} onKeyDown={step}>
        <span className="mk-px-ring" aria-hidden="true" />
        <div className="bp-list">
          {list.map((m) => {
            const p = m.kind === 'build' ? profiles.find((x) => x.name === m.name) : undefined
            const time = p && played.find((b) => b.key === p.name)?.seconds
            const about = p ? LOADER_NAME(p) + ' · ' + p.version : m.kind === 'server' ? t('Сервер') : m.kind === 'premium' ? m.meta || t('Премиум') : ''
            const on = sameMode(m, mode)
            return (
              <div key={modeKey(m)} className={'mp-row' + (on ? ' on' : '')}>
                <button
                  type="button"
                  className="bp-item"
                  aria-pressed={on}
                  data-track="lobby_pick"
                  data-kind={m.kind}
                  data-private={p ? '' : undefined}
                  onClick={() => {
                    useLobby.getState().pick(m)
                    onClose()
                  }}
                >
                  <span className="lst-art bp-cover">
                    <ModeArt m={m} p={p} />
                  </span>
                  <span className="bp-meta">
                    <b>{modeName(m)}</b>
                    {about ? <span>{about + (time && time >= 60 ? ' · ' + fmtPlaytime(time) : '')}</span> : null}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn sm primary mp-play"
                  disabled={busy}
                  aria-label={t('Играть') + ': ' + modeName(m)}
                  data-track="play"
                  data-src="mode_picker"
                  data-kind={m.kind}
                  data-private={p ? '' : undefined}
                  onClick={() => {
                    onClose()
                    onPlay(m)
                  }}
                >
                  <Icon id="i-play" flat />
                </button>
              </div>
            )
          })}
        </div>
        <div className="mp-more">
          <button type="button" className="btn sm secondary" data-sound="nav" data-track="lobby_servers" onClick={() => go('servers')}>
            <Icon id="i-server" /> {t('Серверы')}
          </button>
          <button type="button" className="btn sm secondary" data-sound="nav" data-track="lobby_catalog" onClick={() => go('playhub')}>
            <Icon id="i-grid" /> {t('Каталог')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
