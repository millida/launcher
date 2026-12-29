import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { idle3d } from '../../lib/lazy3d'
import { liteOn } from '../../lib/liteMode'
import { FlatFigure } from '../character/FlatFigure'
import { friendLook, type Look } from '../friends/friendLook'
import type { CompanyScene } from '../friends/companyScene'
import { Icon } from '../Icon'

export interface Crewman {
  nick: string
  /** Играет прямо сейчас; иначе стоит в тени. */
  on: boolean
  admin: boolean
}

/** Столько холст выше самой картинки: короны и питомцы не режутся (HEADROOM сцены; саму сцену сюда не тянем — в ней three). */
const HEADROOM = 90
const MAX = 5
const FEET = 34
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Кто на сервере — стоят в своём мире, как в игре: свои скины и вещи, ник над головой. Та же сцена, что у компании в «Друзьях».
 * Последнее место свободно: силуэт с плюсом зовёт друга. 3D нет — те же люди плоскими фигурами.
 */
export function ServerCrew({ crew, art, night, pick, onPick, onCall }: { crew: Crewman[]; art: string; /** Сервер спит: в мире ночь. */ night: boolean; pick: string | null; onPick: (nick: string | null) => void; onCall: () => void }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<CompanyScene | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [looks, setLooks] = useState<Record<string, Look>>({})
  /** Кто уже стоит живым и во сколько раз он с вещами выше себя. */
  const [live, setLive] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [ready, setReady] = useState(0)
  const list = crew.slice(0, MAX)
  const key = list.map((c) => c.nick + (c.on ? '+' : '-')).join(',')

  useEffect(() => {
    let alive = true
    for (const c of list) void friendLook(c.nick).then((l) => alive && setLooks((was) => (was[c.nick] === l ? was : { ...was, [c.nick]: l })), () => {})
    return () => {
      alive = false
    }
  }, [key])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setSize((was) => (was.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    let alive = true
    void idle3d().then(async (ok) => {
      if (!ok || !alive) return
      const { CompanyScene } = await import('../friends/companyScene')
      if (!alive || !canvas.current) return
      try {
        const made = new CompanyScene(canvas.current, liteOn() || calm(), (id, top) => alive && setLive((was) => new Map(was).set(id, top)))
        made.onLost = () => alive && setLive(new Map())
        scene.current = made
        setReady((n) => n + 1)
      } catch (e) {
        console.warn('[hosting] crew scene', e)
      }
    })
    return () => {
      alive = false
      scene.current?.dispose()
      scene.current = null
    }
  }, [])

  const places = list.length + 1
  const step = size.w / Math.max(places, 4)
  const start = (size.w - step * places) / 2
  const feet = size.h - FEET
  const tall = Math.min(size.h * 0.58, step * 1.15)
  const x = (i: number) => start + step * (i + 0.5)

  const first = useRef(true)
  useEffect(() => {
    const s = scene.current
    if (!s || !size.w) return
    s.size(size.w, size.h + HEADROOM)
    const people = list.flatMap((c, i) => {
      const look = looks[c.nick]
      return look ? [{ person: { id: c.nick, ...look }, spot: { x: x(i), feet: feet + HEADROOM, tall, yaw: x(i) < size.w / 2 ? 0.4 : -0.4, dim: c.on || pick === c.nick ? 1 : 0.42 } }] : []
    })
    s.set(people, !first.current)
    if (people.length) first.current = false
  }, [ready, size, looks, key, pick])

  return (
    <div ref={box} className={'crew' + (night ? ' is-night' : '')} style={{ backgroundImage: 'url(' + art + ')' }} data-private onClick={(e) => e.target === e.currentTarget && onPick(null)}>
      <i className="crew-floor" aria-hidden="true" />
      {size.w ? list.map((c, i) => <i key={c.nick} className="crew-sh" style={{ left: x(i), top: feet - 6, width: tall * 0.46 }} aria-hidden="true" />) : null}
      <canvas ref={canvas} className="crew-3d" style={{ top: -HEADROOM, height: size.h + HEADROOM }} aria-hidden="true" />
      {size.w
        ? list.map((c, i) => {
            const look = looks[c.nick]
            const top = feet - tall * (live.get(c.nick) ?? 1)
            return (
              <button
                key={c.nick}
                type="button"
                className={'crew-p' + (c.on ? ' is-on' : '') + (pick === c.nick ? ' is-pick' : '')}
                style={{ left: x(i) - step / 2, width: step, top: Math.max(4, top - 40), height: feet - Math.max(4, top - 40) }}
                aria-pressed={pick === c.nick}
                data-track="host_face"
                onPointerEnter={() => scene.current?.hover(c.nick)}
                onPointerLeave={() => scene.current?.hover('')}
                onClick={() => {
                  onPick(pick === c.nick ? null : c.nick)
                  if (pick !== c.nick) scene.current?.wave(c.nick)
                }}
              >
                <span className="crew-tag">
                  {c.admin ? <Icon id="i-crown" /> : null}
                  <bdi>{c.nick}</bdi>
                </span>
                {look && !live.has(c.nick) ? <FlatFigure url={look.url} slim={look.slim} height={tall} className="crew-flat" /> : null}
              </button>
            )
          })
        : null}
      {size.w ? (
        <button type="button" className="crew-p is-free" aria-label={t('Позвать друга')} style={{ left: x(list.length) - step / 2, width: step, top: Math.max(4, feet - tall * 0.9 - 40), height: feet - Math.max(4, feet - tall * 0.9 - 40) }} data-track="host_invite_friends" onClick={onCall}>
          <svg style={{ height: tall * 0.9 }} viewBox="0 0 16 32" shapeRendering="crispEdges" aria-hidden="true">
            <path className="b" d="M4 0h8v8h4v12h-4v12H4V20H0V8h4z" />
            <path className="p" d="M7 11h2v2h2v2H9v2H7v-2H5v-2h2z" />
          </svg>
        </button>
      ) : null}
    </div>
  )
}
