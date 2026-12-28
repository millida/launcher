import { useEffect, useRef, useState, type ReactNode } from 'react'

/*
 * Эффекты в карточке — живым роликом (решение штаба 19.12.2026). Манифест роликов мода: один ролик на модуль,
 * не на вариант эффекта. Постер сразу, ролик играет при наведении или когда карточка видна; одновременно
 * не больше двух. Нет ролика — постер, нет постера (сбой сети) — значок.
 */
const BASE = 'https://cdn.millida.net/mod/visuals/'
const TTL_MS = 10 * 60_000
const MAX_PLAYING = 2

interface Clip { poster?: string; webm?: string }

let cache: { at: number; ask: Promise<Record<string, Clip>> } | null = null
function manifest(): Promise<Record<string, Clip>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.ask
  const ask = fetch(BASE + 'manifest.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { clips?: Record<string, Clip> } | null) => j?.clips ?? {})
    .catch(() => {
      cache = null
      return {} as Record<string, Clip>
    })
  cache = { at: Date.now(), ask }
  return ask
}

/** Код эффекта → id модуля манифеста. */
export function fxModule(code: string): string | null {
  const m = /^FX_([A-Z]+)_/.exec(code)
  switch (m?.[1]) {
    case 'AURA': return 'aura'
    case 'JUMP': return 'jump_circles'
    case 'TRAIL': return 'swing_trail'
    case 'KILL': return 'kill_effect'
    case 'WAKE': return 'trails'
    case 'STREAK': return 'kill_streak'
    default: return null
  }
}

/** Играющие сейчас ролики, старые первыми: третий вытесняет самый давний. */
const playing: HTMLVideoElement[] = []
function play(v: HTMLVideoElement) {
  const at = playing.indexOf(v)
  if (at >= 0) playing.splice(at, 1)
  playing.push(v)
  while (playing.length > MAX_PLAYING) playing.shift()?.pause()
  void v.play().catch(() => undefined)
}
function stop(v: HTMLVideoElement) {
  const at = playing.indexOf(v)
  if (at >= 0) playing.splice(at, 1)
  v.pause()
}

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function FxClip({ code, icon }: { code: string; icon: ReactNode }) {
  const mod = fxModule(code)
  const [clip, setClip] = useState<Clip | null>(null)
  const [bad, setBad] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (!mod) return
    let live = true
    void manifest().then((m) => live && setClip(m[mod] ?? null))
    return () => { live = false }
  }, [mod])
  const webm = clip?.webm
  useEffect(() => {
    const v = video.current
    const el = root.current
    if (!v || !el || !webm || still()) return
    const card = el.closest('.sic') ?? el
    let hover = false
    let seen = false
    const sync = () => (hover || seen ? play(v) : stop(v))
    const enter = () => { hover = true; sync() }
    const leave = () => { hover = false; sync() }
    card.addEventListener('pointerenter', enter)
    card.addEventListener('pointerleave', leave)
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((es) => { seen = es.some((e) => e.isIntersecting); sync() }, { threshold: 0.6 })
    io?.observe(el)
    return () => {
      card.removeEventListener('pointerenter', enter)
      card.removeEventListener('pointerleave', leave)
      io?.disconnect()
      stop(v)
    }
  }, [webm])
  if (!mod || !clip?.poster || bad) return <>{icon}</>
  const poster = BASE + clip.poster
  return (
    <span ref={root} className="sic-fxclip">
      <img src={poster} alt="" draggable={false} onError={() => setBad(true)} />
      {webm && !still() ? <video ref={video} src={BASE + webm} poster={poster} muted loop playsInline preload="none" /> : null}
    </span>
  )
}
