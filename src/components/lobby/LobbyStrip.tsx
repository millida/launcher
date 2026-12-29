import { useMemo, useRef } from 'react'
import { useMarketOffers, useT } from '../../i18n'
import type { Profile } from '../../ipc/commands'
import { ANARCHY, anarchyMode, targetsAnarchy } from '../../lib/ownServer'
import { ANARCHY_HERO } from '../playhub/anarchyArt'
import { usePromo } from '../../state/promo'
import { modeKey, modeName, recentBuilds } from '../../lib/lobbyModes'
import { sameMode, useLobby, type LobbyMode } from '../../state/lobbyMode'
import { usePlayStats } from '../../state/playStats'
import { NEWEST } from '../../lib/sceneArt'
import { FIRST_VERSIONS } from '../firststart/versions'
import { BuildIcon } from '../playhub/BuildIcon'
import { usePackCover } from '../playhub/packCover'

/** Сколько сборок в ряду: за ними на плите стоит «Сменить». */
const N = 4

function BuildArt({ p, size }: { p: Profile; size: number }) {
  const cover = usePackCover(p)
  return cover ? <img className="lst-pic" src={cover} alt="" draggable={false} /> : <BuildIcon icon={p.icon} name={p.name} size={size} />
}

/** Картинка того, во что играем: крупная — в плите полки, мелкая — в ряду сборок. */
export function ModeArt({ m, p, size = 46 }: { m: LobbyMode; p?: Profile; size?: number }) {
  if (m.kind === 'build') return p ? <BuildArt p={p} size={size} /> : null
  if (targetsAnarchy(m))
    return (
      <>
        <img className="lst-pic" src="/versions/1.16.5.webp" alt="" draggable={false} />
        <img className="lst-hero hr" src={ANARCHY_HERO} alt="" draggable={false} />
      </>
    )
  if (m.kind === 'version') return <img className="lst-pic" src={'/versions/' + m.version + '.webp'} alt="" draggable={false} />
  const pic = m.kind === 'premium' ? m.cover : m.logo || m.banner
  return pic ? <img className={m.kind === 'premium' ? 'lst-pic' : 'lst-logo'} src={pic} alt="" draggable={false} /> : null
}

/**
 * Четыре последних в плите полки: своё, анархия, свежая версия. Нажал — плита сменилась на месте, «Играть» запустит это;
 * герой и фон стоят. `calm` — первый день: своё и версии, серверов нет (владелец 26.12.2026). Порядок держится, пока лобби открыто: выбранная не прыгает в начало из-под мыши.
 */
export function LobbyStrip({ mode, profiles, calm = false }: { mode: LobbyMode | null; profiles: Profile[]; calm?: boolean }) {
  const t = useT()
  const builds = usePlayStats((s) => s.stats.builds)
  const promo = usePromo((s) => s.promo.lobby === ANARCHY.mode)
  const partners = useMarketOffers('partners')
  // Что стояло первым, когда лобби открыли: ряд строится от него и не переставляется при выборе.
  const first = useRef(mode)
  if (!first.current) first.current = mode
  const list = useMemo(() => {
    const mine = recentBuilds(profiles, builds)
    const out: LobbyMode[] = []
    const add = (m: LobbyMode) => void (out.some((x) => sameMode(x, m)) || out.push(m))
    // Выбранное из каталога (сервер, премиум) в списке своего нет — ему место в начале.
    const lead = first.current
    if (lead && lead.kind !== 'build') add(lead)
    mine.slice(0, promo && partners && !calm ? N - 1 : N).forEach(add)
    // У новичка своих сборок нет: в ряду только версии Minecraft.
    if (promo && partners && mine.length && !calm) add(anarchyMode())
    if (calm) FIRST_VERSIONS.forEach((version) => add({ kind: 'version', version }))
    add({ kind: 'version', version: NEWEST })
    const cut = out.slice(0, N)
    return !mode || cut.some((x) => sameMode(x, mode)) ? cut : [...cut.slice(0, N - 1), mode]
  }, [profiles, builds, promo, partners, calm, mode && modeKey(mode)])
  // Одна сборка — выбирать не из чего.
  if (list.length < 2) return null
  return (
    <div className="lst" role="group" aria-label={t('Сегодня играем')} data-section="lobby_strip">
      {list.map((m) => (
        <button
          key={modeKey(m)}
          type="button"
          className={'lst-i' + (sameMode(m, mode) ? ' on' : '')}
          data-track="lobby_pick"
          data-kind={m.kind}
          data-private={m.kind === 'build' ? '' : undefined}
          aria-pressed={sameMode(m, mode)}
          aria-label={modeName(m)}
          onClick={() => useLobby.getState().pick(m)}
        >
          <span className="lst-art">
            <ModeArt m={m} p={m.kind === 'build' ? profiles.find((x) => x.name === m.name) : undefined} />
          </span>
        </button>
      ))}
    </div>
  )
}
