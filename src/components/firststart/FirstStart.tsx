import { useEffect, useMemo, useRef, useState } from 'react'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { foundKey } from '../../lib/imports'
import { playMode } from '../../lib/lobbyPlay'
import { playSound } from '../../lib/sound'
import { track } from '../../lib/telemetry'
import type { FoundInstance } from '../../ipc/commands'
import { openAccountAdd } from '../../state/accountAdd'
import { getAccount, isGameAccountKind, isOfflineNick, useAccounts } from '../../state/accounts'
import { finishFirstStart, goPlay, moveAll, useFirstStart, type Mark } from '../../state/firstStart'
import { useGameNick } from '../../state/gameNick'
import { sameMode, useLobby, type LobbyMode } from '../../state/lobbyMode'
import { ensureMcVersionList, useMcVersionList } from '../../state/mcVersionList'
import { useProfiles } from '../../state/profiles'
import { VERSION_ART, versionCover } from '../playhub/data'
import { useT } from '../../i18n'
import { AuthorLine } from './AuthorLine'
import { FriendLine } from './FriendLine'
import { FIRST_VERSIONS } from './versions'
import '../../styles/17-v8-kit.css'
import './first-start.css'

const LOADER: Record<string, string> = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' }
/** Больше на экран не ставим: остальное — числом на последней карточке. */
const CARDS = 8

/** Картинка сборки — арт её версии; своего нет — ближайшей старшей линии. */
function artOf(version: string, i: number): string {
  if (VERSION_ART[version]) return versionCover(version, i, true)
  const line = version.split('.').slice(0, 2).join('.')
  const kin = Object.keys(VERSION_ART).find((v) => v === line || v.startsWith(line + '.'))
  return versionCover(kin ?? version, i, !!kin)
}

const Ring = () => <i className="mk-px-ring" aria-hidden="true" />

function Found({ it, i, mark, more }: { it: FoundInstance; i: number; mark?: Mark; more: number }) {
  return (
    <li className={'fst-card' + (mark ? ' ' + mark : '')} style={{ animationDelay: i * 45 + 'ms' }} data-private>
      <img src={artOf(it.version, i)} alt="" draggable={false} />
      <span className="fst-src">{it.source}</span>
      <span className="fst-name">
        <b>{it.name}</b>
        <small>{[LOADER[it.loader], it.version].filter(Boolean).join(' ')}</small>
      </span>
      {mark === 'now' ? <span className="spin" aria-hidden="true" /> : mark ? <Icon id={mark === 'done' ? 'i-check' : 'i-alert'} flat className="fst-mark" /> : null}
      {more ? <em className="fst-more">+{more}</em> : null}
      <Ring />
    </li>
  )
}

function Move() {
  const t = useT()
  const { found, marks, moving } = useFirstStart()
  const done = Object.values(marks).filter((m) => m !== 'now').length
  const shown = found.slice(0, CARDS)
  return (
    <>
      <h1>{t('Нашли твой Minecraft')}</h1>
      <ul className={'fst-found n' + shown.length}>
        {shown.map((it, i) => (
          <Found key={foundKey(it)} it={it} i={i} mark={marks[foundKey(it)]} more={i === CARDS - 1 ? found.length - CARDS : 0} />
        ))}
      </ul>
      <div className="fst-acts">
        <button className="btn lg primary fst-main" data-autofocus data-track="first_move_all" aria-busy={moving || undefined} disabled={moving} onClick={() => void moveAll()}>
          {moving ? t('Переносим {n} из {max}', { n: Math.min(done + 1, found.length), max: found.length }) : t('Перенести всё')}
        </button>
        <button className="btn lg secondary" data-track="first_move_skip" onClick={goPlay}>
          {moving ? t('Дальше') : t('Не сейчас')}
        </button>
      </div>
    </>
  )
}

interface Tile {
  mode: LobbyMode
  title: string
  note: string
  art: string
}

function Pick({ tile, on, big, onPick }: { tile: Tile; on: boolean; big: boolean; onPick: () => void }) {
  return (
    <button className={'fst-ver' + (big ? ' big' : '') + (tile.mode.kind === 'build' ? ' mine' : '') + (on ? ' on' : '')} aria-pressed={on} data-track="first_version" data-kind={tile.mode.kind} data-private={tile.mode.kind === 'build' ? '' : undefined} data-sound="nav" onClick={onPick}>
      <img src={tile.art} alt="" draggable={false} />
      <span className="fst-name">
        <b>{tile.title}</b>
        {tile.note ? <small>{tile.note}</small> : null}
      </span>
      <Ring />
    </button>
  )
}

/** Кем играет: игровой аккаунт есть — он, нет — офлайн-ник из аккаунта Millida. */
function useWho(): { nick: string; ready: boolean; licensed: boolean; ask: string; setAsk: (v: string) => void } {
  const list = useAccounts((s) => s.list)
  const active = useAccounts((s) => s.active)
  const name = useGameNick((s) => s.name)
  const [ask, setAsk] = useState('')
  const own = list.find((a) => a.id === active && isGameAccountKind(a.kind)) ?? list.find((a) => isGameAccountKind(a.kind))
  if (own) return { nick: own.nick, ready: true, licensed: own.kind === 'microsoft', ask, setAsk }
  const from = [name, getAccount()?.nick ?? ''].find(isOfflineNick) ?? ''
  const nick = from || (isOfflineNick(ask) ? ask : '')
  return { nick, ready: !!nick, licensed: false, ask: from ? '' : ask, setAsk }
}

function useTiles(): Tile[] {
  const moved = useFirstStart((s) => s.moved)
  const found = useFirstStart((s) => s.found)
  const profiles = useProfiles((s) => s.profiles)
  return useMemo(() => {
    const mine = moved.slice(0, 2).flatMap((name, i): Tile[] => {
      const p = profiles.find((x) => x.name === name) ?? found.find((x) => x.name === name)
      return p ? [{ mode: { kind: 'build', name }, title: name, note: [LOADER[p.loader ?? ''], p.version].filter(Boolean).join(' '), art: artOf(p.version, i) }] : []
    })
    const plain = FIRST_VERSIONS.map((v, i): Tile => ({ mode: { kind: 'version', version: v }, title: v, note: VERSION_ART[v]?.update ?? '', art: versionCover(v, i, true) }))
    return [...mine, ...plain].slice(0, FIRST_VERSIONS.length)
  }, [moved, found, profiles])
}

function AllVersions({ sel, onPick }: { sel: LobbyMode; onPick: (m: LobbyMode) => void }) {
  const t = useT()
  const list = useMcVersionList((s) => s.list)
  const on = useRef<HTMLButtonElement>(null)
  useEffect(() => void ensureMcVersionList().catch(() => {}), [])
  useEffect(() => {
    on.current?.scrollIntoView({ block: 'center' })
  }, [list.length])
  const names = list.length ? list.filter((v) => v.kind === 'release').map((v) => v.id) : Object.keys(VERSION_ART)
  return (
    <div className="fst-all" role="group" aria-label={t('Все версии')}>
      {names.map((v) => {
        const mode: LobbyMode = { kind: 'version', version: v }
        const here = sameMode(mode, sel)
        return (
          <button key={v} ref={here ? on : undefined} className={here ? 'on' : ''} aria-pressed={here} data-track="first_version" data-kind="all" data-sound="nav" onClick={() => onPick(mode)}>
            {v}
            <Ring />
          </button>
        )
      })}
    </div>
  )
}

function Play() {
  const t = useT()
  const tiles = useTiles()
  const [picked, setPicked] = useState<LobbyMode | null>(null)
  const [all, setAll] = useState(false)
  const who = useWho()
  const sel = picked ?? tiles[0]!.mode
  const inTiles = tiles.some((x) => sameMode(x.mode, sel))
  const start = () => {
    if (!who.ready) return
    const accounts = useAccounts.getState()
    if (!accounts.list.some((a) => isGameAccountKind(a.kind))) accounts.add({ nick: who.nick, kind: 'offline' })
    useLobby.getState().pick(sel)
    finishFirstStart()
    void playMode(sel, useProfiles.getState().profiles)
  }
  return (
    <>
      <h1>{t('Во что играть?')}</h1>
      {all ? (
        <AllVersions sel={sel} onPick={setPicked} />
      ) : (
        <div className="fst-vers">
          {tiles.map((x, i) => (
            <Pick key={x.title} tile={x} big={i === 0} on={sameMode(x.mode, sel)} onPick={() => setPicked(x.mode)} />
          ))}
          <button className={'fst-ver fst-rest' + (inTiles ? '' : ' on')} data-track="first_versions_all" data-sound="open" onClick={() => setAll(true)}>
            <span className="fst-name">
              <b>{inTiles || sel.kind !== 'version' ? t('Все версии') : sel.version}</b>
              {inTiles ? null : <small>{t('Все версии')}</small>}
            </span>
            <Ring />
          </button>
        </div>
      )}
      <div className="fst-acts">
        {all ? (
          <button className="btn lg secondary fst-back" data-track="first_versions_back" data-sound="nav" onClick={() => setAll(false)}>
            {t('Назад')}
          </button>
        ) : who.ready && !who.ask ? (
          <span className="fst-who" data-private>
            <Head nick={who.nick} size={48} />
            <b>{who.nick}</b>
          </span>
        ) : (
          <label className="input fst-nick" data-private>
            <input placeholder={t('Ник в игре (латиница, 3–16)')} value={who.ask} maxLength={16} spellCheck={false} autoComplete="off" onChange={(e) => who.setAsk(e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && start()} />
          </label>
        )}
        <button className="btn lg primary fst-main" data-autofocus data-track="play" data-src="first_start" data-kind={sel.kind} disabled={!who.ready} onClick={start}>
          <Icon id="i-play" flat /> {t('Играть')}
        </button>
        {who.licensed ? null : (
          <button className="btn lg secondary" data-track="first_licence" data-sound="open" onClick={() => openAccountAdd('microsoft')}>
            {t('Лицензия')}
          </button>
        )}
      </div>
      {all ? null : (
        <div className="fst-codes">
          <FriendLine />
          <AuthorLine />
        </div>
      )}
    </>
  )
}

/** Первый запуск поверх лобби: перенос найденного, потом во что играть. Окон до игры больше нет. */
export function FirstStart() {
  const t = useT()
  const phase = useFirstStart((s) => s.phase)
  useEffect(() => {
    if (phase === 'move' || phase === 'play') {
      track('screen_view', { screen: 'first-' + phase })
      if (phase === 'move') playSound('success')
    }
  }, [phase])
  if (phase === 'off') return null
  return (
    <section className={'fst ' + phase} aria-label={phase === 'move' ? t('Нашли твой Minecraft') : t('Во что играть?')} data-section="first_start">
      {phase === 'move' ? <Move /> : phase === 'play' ? <Play /> : null}
    </section>
  )
}
