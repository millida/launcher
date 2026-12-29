import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Material, type Object3D } from 'three'
import type { SkinViewEngine } from '../../vendor/mine3d'
import type { Mine3dModule } from '../../lib/mine3d'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { nickSkinUrl, paintStill } from '../../lib/characterStage'
import { detectSlim, loadImg } from '../../lib/skinArms'
import { DEFAULT_PARTY_CAPACITY, huddleSpot, sameIdentity, slotPlan, slotSpot, type PartyMember } from '../../lib/party'
import { isLeader, kickFromParty, partyWithOthers, promoteInParty, usePartyStore } from '../../state/party'
import { useCall } from '../../state/call'
import { openChat } from '../../state/friends'
import { useHasMillida } from '../../state/auth'
import { stopMateSearch, useMateSearch } from '../../state/mateSearch'
import { uiConfirm } from '../../state/confirm'
import { usePartyFlow } from '../../state/partyFlow'
import { cancelBeat, requestBeat } from '../../lib/beat'
import { useT } from '../../i18n'
import { useHeroStage } from './lobbyKeep'

const SHADOW_SIZE = 22
const CHEST = 18
const FLOOR = -16
const OVER_HEAD = 9

interface Seat {
  key: string
  member: PartyMember | null
  spot: { x: number; z: number; yaw: number }
  figure: number
}

function seatsOf(capacity: number, members: PartyMember[], me: string, view: number, panel: boolean): Seat[] {
  const plan = slotPlan(capacity, members, me)
  const cos = Math.cos(view)
  const sin = Math.sin(view)
  let figure = 0
  // Панель пати стоит у правого края: в окне 1200–1280 правая фигура уходила под неё.
  // Пока панель открыта и мест немного, вся пати встаёт слева.
  const leftOnly = panel && plan.cells.length <= 3
  return plan.cells.map((cell, i) => {
    // The promo banner holds the right edge of the lobby, so the wider flank goes left.
    const at = leftOnly ? huddleSpot(i) : slotSpot(i, cell.side === 'right' ? 'left' : 'right')
    return {
      key: cell.member ? cell.member.userId : 'free' + i,
      member: cell.member,
      spot: { x: at.x * cos + at.z * sin, z: -at.x * sin + at.z * cos, yaw: at.yaw * 0.5 },
      figure: cell.member ? ++figure : 0,
    }
  })
}

function viewYaw(engine: SkinViewEngine | null): number {
  const camera = engine?.stageCamera
  if (!camera) return 0
  const v = camera.position
  return Math.round(Math.atan2(v.x, v.z) * 100) / 100
}

let shadowTexture: CanvasTexture | null = null

function shadowMap(): CanvasTexture {
  if (shadowTexture) return shadowTexture
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')!
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  fade.addColorStop(0, 'rgba(0,0,0,0.55)')
  fade.addColorStop(0.55, 'rgba(0,0,0,0.28)')
  fade.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = fade
  g.fillRect(0, 0, 64, 64)
  shadowTexture = new CanvasTexture(canvas)
  return shadowTexture
}

/** A soft contact shadow under a party figure, the same kind of blot the player stands on. */
function shadow(): Mesh {
  const mesh = new Mesh(
    new PlaneGeometry(SHADOW_SIZE, SHADOW_SIZE * 0.8),
    new MeshBasicMaterial({ map: shadowMap(), transparent: true, depthWrite: false }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = 0.05
  mesh.renderOrder = -1
  return mesh
}

/** Where a seat stands; a figure gets a shadow, a free seat stays empty under its «+». */
function anchor(x: number, z: number, taken: boolean): Group {
  const group = new Group()
  if (taken) group.add(shadow())
  group.position.set(x, FLOOR, z)
  return group
}

const NO_MEMBERS: PartyMember[] = []

interface FigureSkin {
  skin: HTMLImageElement | string
  slim: boolean
}

const figureSkins = new Map<string, Promise<FigureSkin>>()

/**
 * Each mate's skin is fetched and decoded once: someone joining rebuilds every figure, and
 * each rebuild loaded every skin twice (once to tell the arm width, once more for the model).
 */
function figureSkin(url: string): Promise<FigureSkin> {
  const hit = figureSkins.get(url)
  if (hit) return hit
  const task = loadImg(url).then(
    (img): FigureSkin => ({ skin: img, slim: detectSlim(img) }),
    (): FigureSkin => {
      figureSkins.delete(url)
      return { skin: url, slim: false }
    },
  )
  figureSkins.set(url, task)
  return task
}

function dispose(root: Object3D) {
  root.traverse((node) => {
    const mesh = node as Mesh
    mesh.geometry?.dispose()
    const material = mesh.material as Material | Material[] | undefined
    if (Array.isArray(material)) material.forEach((m) => m.dispose())
    else material?.dispose()
  })
}

/**
 * Party seats live in the lobby's own 3D scene: friends are real figures beside me on
 * glowing pads, free seats are bare pads with a «+» above them. Labels and hit areas are
 * DOM laid over the canvas and follow the projected heads every frame.
 */
export function usePartyStage(engine: SkinViewEngine | null, m3d: Mine3dModule | null, ready: number, enabled: boolean) {
  // Narrow picks: this hook lives in the lobby character, and chat lines, voice and polls
  // must not re-render it. The members array keeps its identity until a member changes.
  const members = usePartyStore((s) => s.party?.members ?? NO_MEMBERS)
  const capacity = usePartyStore((s) => s.party?.capacity ?? DEFAULT_PARTY_CAPACITY)
  const me = usePartyStore((s) => s.me)
  const partyPanel = usePartyStore((s) => partyWithOthers(s.party) || !!s.party?.room?.open)
  const searching = useMateSearch((s) => s.searching)
  const view = ready ? viewYaw(engine) : 0
  const panel = partyPanel || searching
  const seats = useMemo(
    () => (enabled ? seatsOf(capacity, members, me, view, panel) : []),
    [enabled, capacity, members, me, view, panel],
  )
  const figuresKey = view + '/' + seats.map((s) => (s.member ? s.member.userId + ':' + s.member.nickname : '-')).join('|')
  // A ready mark changes the members but not where anyone stands: the pads stay as they are.
  const padsKey = seats.map((s) => s.spot.x + ',' + s.spot.z + (s.member ? '+' : '-')).join('|')
  const pads = useRef<Group[]>([])

  useEffect(() => {
    if (!engine || !m3d || !ready) return
    const group = new Group()
    engine.addStageProp(group)
    const list: Group[] = []
    for (const seat of seats) {
      const at = anchor(seat.spot.x, seat.spot.z, !!seat.member)
      group.add(at)
      list.push(at)
    }
    pads.current = list
    return () => {
      pads.current = []
      engine.removeStageProp(group)
      dispose(group)
    }
  }, [engine, m3d, ready, padsKey])

  useEffect(() => {
    if (!engine || !m3d || !ready) return
    let alive = true
    const taken = seats.filter((s) => s.member)
    void Promise.all(
      taken.map(async (s) => {
        const { skin, slim } = await figureSkin(nickSkinUrl(s.member!.nickname || 'MHF_Steve'))
        return { skin, slim, animation: m3d.createSkinAnimation('idle'), at: { x: s.spot.x, y: 0, z: s.spot.z, yaw: s.spot.yaw } }
      }),
    ).then((figures) => {
      // Первые шаги ставят на сцену своих: пустая пати их не снимает.
      if (!alive || useHeroStage.getState().held) return
      void engine
        .setExtras(figures)
        .then(() => {
          // The lobby loop stands still while the game has the focus: figures that
          // arrive then get a frame of their own instead of waiting for the next focus.
          if (alive && !engine.running) paintStill(engine)
        })
        .catch(() => {})
    })
    return () => {
      alive = false
    }
  }, [engine, m3d, ready, figuresKey])

  useEffect(() => {
    if (!engine || !ready) return
    return () => {
      void engine.setExtras([]).catch(() => {})
    }
  }, [engine, ready])

  return { seats, pads }
}

type Point = { x: number; y: number }
type Size = { w: number; h: number }

function project(engine: SkinViewEngine, size: Size, at: Vector3): Point {
  at.project(engine.stageCamera)
  return { x: ((at.x + 1) / 2) * size.w, y: ((1 - at.y) / 2) * size.h }
}

function MemberMenu({
  m,
  leader,
  ready,
  close,
}: {
  m: PartyMember
  leader: boolean
  ready: boolean
  close: () => void
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  useCloseOutside(ref, close)
  const nick = m.nickname || t('Игрок')
  return (
    <div className="party-pop" ref={ref} role="menu">
      <div className="party-pop-head">
        <Head nick={nick} src={m.avatarUrl} size={28} />
        <span className="party-pop-who">
          <b>{nick}</b>
          <span className={ready ? 'on' : ''}>{m.role === 'leader' ? t('Лидер') : ready ? t('Готов') : t('Не готов')}</span>
        </span>
      </div>
      <button role="menuitem" onClick={() => void openChat(m.userId, nick).then(close)}>
        <Icon id="i-msg" />
        {t('Написать')}
      </button>
      {leader ? (
        <>
          <button role="menuitem" onClick={() => void promoteInParty(m.userId).then(close)}>
            <Icon id="i-crown" />
            {t('Сделать лидером')}
          </button>
          <button
            role="menuitem"
            onClick={() =>
              void uiConfirm(t('Исключить {nick} из пати?', { nick }), { confirmLabel: t('Исключить'), danger: true }).then((ok) => {
                close()
                if (ok) void kickFromParty(m.userId)
              })
            }
          >
            <Icon id="i-logout" />
            {t('Исключить')}
          </button>
        </>
      ) : null}
      <button
        role="menuitem"
        className="danger"
        onClick={() => {
          close()
          usePartyStore.getState().set({ reportAsk: { userId: m.userId, nick, context: 'party' } })
        }}
      >
        <Icon id="i-flag" />
        {t('Пожаловаться')}
      </button>
    </div>
  )
}

/** Only while a mate search runs: the seat then has two things to offer — calling a friend or stopping the search. */
function SeatMenu({ close }: { close: () => void }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  useCloseOutside(ref, close)
  return (
    <div className="party-pop seat" ref={ref} role="menu">
      <button
        role="menuitem"
        onClick={() => {
          close()
          usePartyStore.getState().set({ inviteOpen: true })
        }}
      >
        <Icon id="i-users" />
        {t('Позвать друга')}
      </button>
      <button
        role="menuitem"
        className="danger"
        onClick={() => {
          close()
          void stopMateSearch()
        }}
      >
        <Icon id="i-x" />
        {t('Отменить поиск')}
      </button>
    </div>
  )
}

function useCloseOutside(ref: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [ref, close])
}

/** Labels, «+» buttons and member menus over the lobby canvas. */
export function PartyOverlay({
  engine,
  stage,
  seats,
  pads,
  awake,
}: {
  engine: SkinViewEngine | null
  stage: RefObject<HTMLDivElement | null>
  seats: Seat[]
  pads: RefObject<Group[]>
  awake: boolean
}) {
  const t = useT()
  const millida = useHasMillida()
  const party = usePartyStore((s) => s.party)
  const me = usePartyStore((s) => s.me)
  // Who is talking, as one string: voice levels move many times a second, the labels only care who speaks.
  const speakers = useCall((s) => s.parts.filter((p) => p.speaking).map((p) => p.userId).join('\n'))
  const callRoom = useCall((s) => s.roomId)
  const [menu, setMenu] = useState('')
  const refs = useRef<Record<string, HTMLElement | null>>({})
  const saying = usePartyFlow((s) => s.say)
  // Хук стоит до раннего выхода: после него число хуков менялось между кадрами, и лобби падало
  // с «Rendered more hooks» (React #310) — 1152 установки за три часа на 2.0.215.
  const searching = useMateSearch((st) => st.searching)

  useEffect(() => {
    if (!engine || !seats.length) return
    let raf = 0
    const v = new Vector3()
    const written = new WeakMap<HTMLElement, string>()
    let measured: { w: number; h: number } | null = null
    let watched: HTMLElement | null = null
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => void (measured = null))
    const place = () => {
      const host = stage.current
      if (!host) return false
      // Measured again only after the stage has changed size: asking on every frame made the browser lay the window out each time.
      const size = (measured ??= { w: host.clientWidth, h: host.clientHeight })
      if (!sizes) measured = null
      else if (watched !== host) sizes.observe((watched = host))
      let all = true
      seats.forEach((seat, i) => {
        const el = refs.current[seat.key]
        if (!el) return
        const padMesh = pads.current?.[i]
        if (!padMesh) return void (all = false)
        let top: Point
        let foot: Point
        if (seat.member) {
          const head: Object3D | null = engine.figureHead(seat.figure)
          if (!head) return void (all = false)
          head.getWorldPosition(v)
          v.y += OVER_HEAD
          top = project(engine, size, v)
        } else {
          padMesh.localToWorld(v.set(0, CHEST - FLOOR - 16, 0))
          top = project(engine, size, v)
        }
        padMesh.localToWorld(v.set(0, 0, 0))
        foot = project(engine, size, v)
        const x = Math.round(top.x)
        const y = Math.round(top.y)
        const h = Math.max(0, Math.round(foot.y - top.y))
        const spot = x + ',' + y + ',' + h
        // A figure at rest projects to the same pixels frame after frame: no style to recalc then.
        if (written.get(el) === spot) return
        written.set(el, spot)
        el.style.transform = 'translate(' + x + 'px,' + y + 'px)'
        el.style.setProperty('--seat-h', h + 'px')
      })
      return all
    }
    let t = 0
    // Labels built while the window stands still are put in place once: unplaced
    // they pile up in the corner of the stage until the next focus. Once placed,
    // a still stage has nothing to follow, so the check stops instead of waking twice a second.
    let placed = false
    const loop = () => {
      if (awake || !placed) placed = place()
      if (awake) raf = requestBeat(loop)
      else if (!placed) t = window.setTimeout(loop, 500)
    }
    raf = requestBeat(loop)
    return () => {
      sizes?.disconnect()
      cancelBeat(raf)
      window.clearTimeout(t)
    }
  }, [engine, seats, pads, stage, awake])

  if (!millida || !seats.length) return null
  const leader = isLeader(party, me)
  const inVoice = !!party && callRoom === party.id
  const talking = inVoice && speakers ? speakers.split('\n') : []

  // One way to call someone, not a «+» on every empty seat (владелец 11.10.2026):
  // the button stands on the next seat to fill, the rest stay bare.
  const inviteSeat = seats.find((s) => !s.member)?.key

  return (
    <div className="party-overlay" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      {seats.map((seat) => {
        const m = seat.member
        if (!m) {
          // Идёт поиск или пати собрана — справа стоит панель пати со своими «Позвать»
          // и «Ещё игрок»: свободное место под неё не лезет.
          // Кнопки «+ Позвать» у персонажа больше нет (владелец 12.10.2026: «убери позвать в центре
          // экрана»): позвать друга — только кнопкой над «Играть». Место остаётся лишь для отметки поиска.
          if (seat.key !== inviteSeat || !searching || partyWithOthers(party)) return null
          return (
            <span
              key={seat.key}
              className={'party-seat free' + (searching ? ' searching' : '') + (seat.spot.x > 0 ? ' flip' : '')}
              ref={(el) => void (refs.current[seat.key] = el)}
            >
              <button
                className={'party-add' + (menu === seat.key ? ' open' : '')}
                data-sound="open"
                data-notip
                aria-haspopup={searching ? 'menu' : 'dialog'}
                aria-label={searching ? t('Ищем напарника') : t('Позвать в пати')}
                onClick={() => {
                  if (searching) setMenu(menu === seat.key ? '' : seat.key)
                  else usePartyStore.getState().set({ inviteOpen: true })
                }}
              >
                {searching ? (
                  <span className="party-dots" aria-hidden="true"><i /><i /><i /></span>
                ) : (
                  <>
                    <Icon id="i-user" />
                    <Icon id="i-plus" className="icon party-add-badge" />
                  </>
                )}
              </button>
              <span className="party-add-label">{searching ? t('Ищем напарника') : t('Позвать')}</span>
              {menu === seat.key ? <SeatMenu close={() => setMenu('')} /> : null}
            </span>
          )
        }
        const speaking = talking.includes(m.userId)
        const ready = m.role === 'leader' || (m.ready && !!party?.target && sameIdentity(m.have, party.target))
        const open = menu === m.userId
        return (
          <span key={seat.key} className={'party-seat' + (speaking ? ' speaking' : '') + (seat.spot.x > 0 ? ' flip' : '')} ref={(el) => void (refs.current[seat.key] = el)}>
            <span className="seat-tag">
              {/* Реплика из чата пати — облачком над ником: видно, кто что сказал. */}
              {saying[m.userId] ? <span className="seat-say" key={saying[m.userId].until}>{saying[m.userId].text}</span> : null}
              <span className="seat-nick">
                {m.role === 'leader' ? <Icon id="i-crown" className="party-crown" /> : null}
                {m.nickname || t('Игрок')}
                {speaking ? <Icon id="i-mic" className="party-mic" /> : null}
                {ready && m.role !== 'leader' ? <Icon id="i-check" className="party-ready" /> : null}
              </span>
            </span>
            <button
              className={'party-hit' + (open ? ' open' : '')}
              aria-label={m.nickname || t('Игрок')}
              aria-haspopup="menu"
              onClick={() => setMenu(open ? '' : m.userId)}
            />
            {open ? <MemberMenu m={m} leader={leader} ready={ready} close={() => setMenu('')} /> : null}
          </span>
        )
      })}
    </div>
  )
}
