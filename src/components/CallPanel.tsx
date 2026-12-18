import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MilliSays } from './ogonek/MilliSays'
import { Icon } from './Icon'
import { Head } from './Head'
import { Slider } from './Slider'
import {
  acceptCall,
  callQuality,
  declineCall,
  fmtCallTime,
  hangUp,
  ringRoom,
  setCallVolume,
  sharedScreens,
  toggleCamera,
  toggleDeafen,
  toggleMute,
  toggleScreen,
  useCall,
  usePartyVoiceDocked,
  type CallParticipant,
} from '../state/call'
import { activateOnKey } from '../lib/a11yActions'
import { backdropClose } from '../lib/dismiss'
import { CAM_MAX_VIEWERS, SCREEN_MAX_VIEWERS, canShareScreenTo, canShowCamTo } from '../lib/call/mesh-rules'
import { setStoredCallVolume } from '../lib/call/audio'
import { openChat, openRoomChat } from '../state/friends'
import { canShareScreen } from '../lib/call/screen'
import { canUseCamera } from '../lib/call/camera'
import { t, useT } from '../i18n'
import { liveInterval } from '../lib/liveInterval'
import { stopClick } from '../lib/a11yActions'

/// Индикатор связи: точное значение задержки в панели звонка никому не нужно,
/// нужен ответ на вопрос «нормально ли слышно».
function qualityLabel(rttMs: number | null, lossPct: number): { text: string; cls: string } {
  if (rttMs === null) return { text: t('Соединяемся'), cls: 'wait' }
  if (lossPct > 8 || rttMs > 350) return { text: t('Плохая связь'), cls: 'bad' }
  if (lossPct > 3 || rttMs > 180) return { text: t('Связь так себе'), cls: 'mid' }
  return { text: t('Связь хорошая'), cls: 'ok' }
}

function Timer({ from }: { from: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    return liveInterval(() => setNow(Date.now()), 1000)
  }, [])
  return <>{fmtCallTime(now - from)}</>
}

function IncomingCard() {
  const t = useT()
  const nick = useCall((s) => s.peerNick)
  return (
    <div className="call-ring" data-private data-section="call">
      <div className="call-ring-card">
        <Head nick={nick || 'MHF_Steve'} size={56} />
        <div className="call-ring-body">
          <b>{nick || t('Друг')}</b>
          <span>{t('Входящий звонок')}</span>
        </div>
        <div className="call-ring-acts">
          <button className="btn sm primary" onClick={() => void acceptCall()}>
            <Icon id="i-phone" />
            {t('Ответить')}
          </button>
          <button className="btn sm danger" onClick={() => void declineCall()}>
            <Icon id="i-phone-hang" />
            {t('Отклонить')}
          </button>
        </div>
      </div>
    </div>
  )
}

/// Шаг ленты графика и плотность точек: 50 мс дают видимый ход волны, но не
/// превращают речь в частокол.
const GRAPH_STEP_MS = 50
const GRAPH_PX_PER_POINT = 3
const GRAPH_HEIGHT = 52

const graphAmp = (level: number) => Math.min(1, Math.sqrt(Math.max(0, level)) * 1.5)

function themeColor(el: HTMLElement, name: string, fallback: string): string {
  const v = getComputedStyle(el).getPropertyValue(name).trim()
  return v || fallback
}

/**
 * График речи: своя волна идёт вверх, волна собеседника — вниз, каждая своим
 * цветом. Разделение по стороне и цвету отвечает на вопрос «кто сейчас говорит»
 * без единой подписи.
 *
 * Рисование живёт вне React: уровень меняется десятки раз в секунду, и
 * перерисовывать ради него всю панель звонка незачем.
 */
function VoiceGraph() {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const box = wrap.current
    const cvs = canvas.current
    if (!box || !cvs) return
    const ctx = cvs.getContext('2d')
    if (!ctx) return

    let mine: number[] = []
    let theirs: number[] = []
    let width = 0
    let colorMe = '#5EC64D'
    let colorPeer = '#6AA9E9'
    let colorGrid = 'rgba(255,255,255,.14)'

    const points = () => Math.max(24, Math.round(width / GRAPH_PX_PER_POINT))

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      width = box.clientWidth
      cvs.width = Math.max(1, Math.round(width * dpr))
      cvs.height = Math.round(GRAPH_HEIGHT * dpr)
      cvs.style.height = GRAPH_HEIGHT + 'px'
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const n = points()
      const pad = (list: number[]) => (list.length >= n ? list.slice(-n) : new Array(n - list.length).fill(0).concat(list))
      mine = pad(mine)
      theirs = pad(theirs)
    }

    const readColors = () => {
      colorMe = themeColor(box, '--m-accent', colorMe)
      colorPeer = themeColor(box, '--m-info', colorPeer)
      colorGrid = themeColor(box, '--m-border-strong', colorGrid)
    }

    resize()
    readColors()
    const ro = new ResizeObserver(resize)
    ro.observe(box)

    let ticks = 0
    const push = setInterval(() => {
      const s = useCall.getState()
      const n = points()
      const ease = (list: number[], target: number) => {
        const prev = list.length ? list[list.length - 1] : 0
        return prev + (target - prev) * 0.55
      }
      // Волна собеседников общая: в группе говорить может не один, и график
      // отвечает на вопрос «есть ли речь с той стороны», а не «чья именно».
      const peerLevel = s.parts.reduce((top, p) => (p.muted ? top : Math.max(top, p.level)), 0)
      mine.push(ease(mine, s.muted ? 0 : graphAmp(s.level)))
      theirs.push(ease(theirs, graphAmp(peerLevel)))
      if (mine.length > n) mine = mine.slice(-n)
      if (theirs.length > n) theirs = theirs.slice(-n)
      if (++ticks % 20 === 0) readColors()
    }, GRAPH_STEP_MS)

    const wave = (list: number[], color: string, up: boolean) => {
      const mid = GRAPH_HEIGHT / 2
      const span = mid - 3
      const step = width / Math.max(1, list.length - 1)
      const y = (v: number) => mid + (up ? -v * span : v * span)
      ctx.beginPath()
      ctx.moveTo(0, y(list[0]))
      for (let i = 1; i < list.length; i++) {
        const x = i * step
        const px = (i - 1) * step
        ctx.bezierCurveTo(px + step / 2, y(list[i - 1]), px + step / 2, y(list[i]), x, y(list[i]))
      }
      ctx.lineTo(width, mid)
      ctx.lineTo(0, mid)
      ctx.closePath()
      ctx.globalAlpha = 0.26
      ctx.fillStyle = color
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.strokeStyle = color
      ctx.lineWidth = 2
      ctx.lineJoin = 'round'
      ctx.stroke()
    }

    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      ctx.clearRect(0, 0, width, GRAPH_HEIGHT)
      ctx.strokeStyle = colorGrid
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, GRAPH_HEIGHT / 2 + 0.5)
      ctx.lineTo(width, GRAPH_HEIGHT / 2 + 0.5)
      ctx.stroke()
      wave(mine, colorMe, true)
      wave(theirs, colorPeer, false)
    }
    raf = requestAnimationFrame(draw)

    return () => {
      ro.disconnect()
      clearInterval(push)
      cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <div className="call-graph" ref={wrap}>
      <canvas ref={canvas} />
    </div>
  )
}

const DOCK_KEY = 'm-call-dock'
const DOCK_MIN_W = 260
const DOCK_MAX_W = 980
/// С этой ширины график переезжает в строку с ником: рядом с именем остаётся
/// пустое место, а вертикаль нужнее показу экрана.
const DOCK_WIDE_W = 460
/// Ширина панели под чужой экран: 16:9 от неё даёт превью, на котором видно,
/// что показывают, — с ходу и без разворота на весь экран.
const DOCK_SCREEN_W = 560
/// Дрожь руки на клике — не перетаскивание.
const DRAG_SLOP = 4

/// Отпущенное после перетаскивания нажатие не должно открывать переписку или
/// разворачивать экран: гасим ровно один клик, пришедший следом.
function suppressNextClick() {
  const kill = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }
  window.addEventListener('click', kill, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', kill, true), 0)
}
const DOCK_EDGE = 8

interface DockBox {
  x: number | null
  y: number | null
  w: number
}

const clampWidth = (w: number) => Math.max(DOCK_MIN_W, Math.min(DOCK_MAX_W, Math.min(window.innerWidth - DOCK_EDGE * 2, w)))

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function loadDock(): DockBox {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(DOCK_KEY) || 'null')
    if (raw && typeof raw === 'object') {
      const r = raw as Record<string, unknown>
      return { x: finite(r.x), y: finite(r.y), w: clampWidth(finite(r.w) ?? 300) }
    }
  } catch {
    // Значение мог записать другой формат — берём умолчание, а не падаем.
  }
  return { x: null, y: null, w: 300 }
}

const saveDock = (b: DockBox) => {
  try {
    localStorage.setItem(DOCK_KEY, JSON.stringify(b))
  } catch {
    // Переполненное хранилище не повод ронять звонок.
  }
}

function clampPos(x: number, y: number, el: HTMLElement): { x: number; y: number } {
  const w = el.offsetWidth
  const h = el.offsetHeight
  const maxX = Math.max(DOCK_EDGE, window.innerWidth - w - DOCK_EDGE)
  const maxY = Math.max(DOCK_EDGE, window.innerHeight - h - DOCK_EDGE)
  return { x: Math.min(Math.max(DOCK_EDGE, x), maxX), y: Math.min(Math.max(DOCK_EDGE, y), maxY) }
}

/** Положение и ширина дока: человек двигает панель туда, где она не мешает игре или чату. */
function useDockBox(ref: React.RefObject<HTMLDivElement | null>) {
  const [box, setBox] = useState<DockBox>(loadDock)
  const boxRef = useRef(box)
  boxRef.current = box

  const commit = useCallback((next: DockBox) => {
    boxRef.current = next
    setBox(next)
  }, [])

  useLayoutEffect(() => {
    const onResize = () => {
      const el = ref.current
      if (!el) return
      const cur = boxRef.current
      const w = clampWidth(cur.w)
      if (cur.x === null || cur.y === null) {
        if (w !== cur.w) commit({ ...cur, w })
        return
      }
      const pos = clampPos(cur.x, cur.y, el)
      commit({ x: pos.x, y: pos.y, w })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [ref, commit])

  const [dragging, setDragging] = useState<'move' | 'size' | null>(null)

  const drag = useCallback(
    (kind: 'move' | 'size', e: React.PointerEvent) => {
      const el = ref.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const grabX = e.clientX - rect.left
      const grabY = e.clientY - rect.top
      const startX = e.clientX
      const startY = e.clientY
      const startW = boxRef.current.w
      // Панель тянется откуда угодно, включая кнопки: пока указатель не ушёл на
      // DRAG_SLOP, это ещё клик, и кнопка под пальцем должна сработать обычно.
      let started = kind === 'size'
      if (started) setDragging(kind)
      const move = (ev: PointerEvent) => {
        const cur = boxRef.current
        if (kind === 'size') {
          const w = clampWidth(startW + (ev.clientX - startX))
          if (cur.x === null || cur.y === null) commit({ ...cur, w })
          else commit({ ...clampPos(cur.x, cur.y, el), w })
          return
        }
        if (!started) {
          if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < DRAG_SLOP) return
          started = true
          setDragging('move')
        }
        commit({ ...cur, ...clampPos(ev.clientX - grabX, ev.clientY - grabY, el) })
      }
      const up = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', up)
        setDragging(null)
        if (kind === 'move' && started) suppressNextClick()
        if (started) saveDock(boxRef.current)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
      // preventDefault здесь съел бы двойной клик по грипу: выделение и так
      // выключено стилем, а совместимые мышиные события нужны живыми.
    },
    [ref, commit],
  )

  const reset = useCallback(() => {
    const next: DockBox = { x: null, y: null, w: 300 }
    commit(next)
    saveDock(next)
  }, [commit])

  /// Панель раздаётся под пришедшую картинку показа: превью занимает всю её
  /// ширину, и в доке шириной с телефонный столбик чужой экран читался как марка.
  /// Размер не сохраняем: это не выбор человека, а место под конкретный показ.
  const widenTo = useCallback(
    (min: number) => {
      const cur = boxRef.current
      const w = clampWidth(Math.max(cur.w, min))
      if (w === cur.w) return
      const el = ref.current
      if (el && cur.x !== null && cur.y !== null) commit({ ...clampPos(cur.x, cur.y, el), w })
      else commit({ ...cur, w })
    },
    [ref, commit],
  )

  return { box, dragging, drag, reset, widenTo }
}

/**
 * Кто в разговоре: голова светится, пока человек говорит, значок показывает
 * выключенный микрофон и показ экрана. Это ответ на единственный вопрос,
 * который возникает в группе — «кто сейчас говорит».
 */
function RoomParticipants({ parts, screenOf, onRing }: { parts: CallParticipant[]; screenOf: string; onRing: () => void }) {
  const t = useT()
  const set = useCall((s) => s.set)
  if (!parts.length) {
    return (
      <div className="call-room-empty">
        <MilliSays state="wave" cell={2} text={t('Позовём остальных?')}>
          <button className="btn sm primary" data-track="call_ring_empty" onClick={onRing}>
            <Icon id="i-bell" /> {t('Позвать')}
          </button>
        </MilliSays>
      </div>
    )
  }
  return (
    <div className="call-room">
      {parts.map((p) => (
        <button
          key={p.userId}
          className={
            'call-part' +
            (p.speaking ? ' talking' : '') +
            (p.muted ? ' muted' : '') +
            (p.connection === 'failed' ? ' lost' : '')
          }
          title={
            p.connection === 'failed'
              ? t('{nick} — связь потеряна', { nick: p.nick })
              : p.sharing
                ? t('{nick} показывает экран', { nick: p.nick })
                : p.nick
          }
          onClick={() => {
            if (p.screen) set({ screenOf: p.userId, screenFull: true })
          }}
        >
          <Head nick={p.nick} size={30} />
          <span className="call-part-nick">{p.nick}</span>
          {p.muted ? <Icon id="i-mic-off" /> : null}
          {p.sharing ? (
            <Icon id="i-screen-share" />
          ) : null}
          {p.camOn ? <Icon id="i-cam" /> : null}
          {p.userId === screenOf ? <span className="call-part-live" /> : null}
        </button>
      ))}
    </div>
  )
}

function ScreenVideo({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    void el.play().catch(() => {})
    return () => {
      el.srcObject = null
    }
  }, [stream])
  // Звук показа идёт отдельной дорожкой через свой элемент, поэтому видео
  // немое: иначе он играл бы дважды.
  return <video ref={ref} muted playsInline />
}

/**
 * Камеры разговора: своя рядом с чужими. Своя показывается зеркальной — человек
 * привык видеть себя в зеркале, и незеркальная картинка читается как чужая.
 */
function CamTiles({ mine, parts }: { mine: MediaStream | null; parts: CallParticipant[] }) {
  const t = useT()
  const set = useCall((s) => s.set)
  const others = parts.filter((p) => p.cam)
  if (!mine && !others.length) return null
  return (
    <div className={'call-cams' + (others.length + (mine ? 1 : 0) > 1 ? ' many' : '')}>
      {mine ? (
        <div className="call-cam self" title={t('Твоя камера')}>
          <ScreenVideo stream={mine} />
          <span className="call-screen-hint">{t('Ты')}</span>
        </div>
      ) : null}
      {others.map((p) => (
        <div
          key={p.userId}
          className="call-cam"
          role="button"
          tabIndex={0}
          title={t('{nick} — нажми, чтобы развернуть', { nick: p.nick })}
          aria-label={t('{nick} — нажми, чтобы развернуть', { nick: p.nick })}
          onClick={() => set({ camOf: p.userId, camFull: true })}
          onKeyDown={activateOnKey(() => set({ camOf: p.userId, camFull: true }))}
        >
          <ScreenVideo stream={p.cam as MediaStream} />
          <span className="call-screen-hint">{p.nick}</span>
        </div>
      ))}
    </div>
  )
}

function ScreenFull({ stream, onClose }: { stream: MediaStream; onClose: () => void }) {
  const t = useT()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="call-screen-full" {...backdropClose(onClose)}>
      <div className="call-screen-stage" {...stopClick()}>
        <ScreenVideo stream={stream} />
      </div>
      <button className="call-screen-x" title={t('Свернуть (Esc)')} onClick={onClose}>
        <Icon id="i-minimize" />
      </button>
    </div>
  )
}

export function CallPanel() {
  const t = useT()
  const status = useCall((s) => s.status)
  const mode = useCall((s) => s.mode)
  const nick = useCall((s) => s.peerNick)
  const peerId = useCall((s) => s.peerId)
  const roomId = useCall((s) => s.roomId)
  const roomTitle = useCall((s) => s.roomTitle)
  const muted = useCall((s) => s.muted)
  const deafened = useCall((s) => s.deafened)
  const sharing = useCall((s) => s.sharing)
  const parts = useCall((s) => s.parts)
  const speaking = useCall((s) => s.speaking)
  const answeredAt = useCall((s) => s.answeredAt)
  const screenOf = useCall((s) => s.screenOf)
  const screenFull = useCall((s) => s.screenFull)
  const camOn = useCall((s) => s.camOn)
  const camStream = useCall((s) => s.camStream)
  const camOf = useCall((s) => s.camOf)
  const camFull = useCall((s) => s.camFull)
  const volume = useCall((s) => s.volume)
  const relayed = useCall((s) => s.relayed)
  const set = useCall((s) => s.set)
  const docked = usePartyVoiceDocked()
  const peer = parts[0]
  const peerMuted = mode === 'dm' && !!peer?.muted
  const peerSpeaking = parts.some((p) => p.speaking)
  const quality = callQuality(parts)
  const shown = sharedScreens(parts)
  const screenBlocked = mode === 'room' && !sharing && !canShareScreenTo(parts.length)
  const camBlocked = mode === 'room' && !camOn && !canShowCamTo(parts.length)
  const fullCam = camFull ? parts.find((p) => p.userId === camOf)?.cam || null : null
  const remoteScreen = (shown.find((p) => p.userId === screenOf) || shown[0])?.screen || null
  const [volOpen, setVolOpen] = useState(false)
  const dockRef = useRef<HTMLDivElement>(null)
  const { box, dragging, drag, reset, widenTo } = useDockBox(dockRef)
  const hasScreen = !!remoteScreen

  useEffect(() => {
    if (hasScreen) widenTo(DOCK_SCREEN_W)
  }, [hasScreen, widenTo])

  if (status === 'idle' || docked) return null
  if (status === 'incoming') return <IncomingCard />

  const q = qualityLabel(quality?.rttMs ?? null, quality?.lossPct ?? 0)
  const state = status === 'outgoing' ? t('Звоним…') : status === 'connecting' ? t('Соединяем…') : relayed && !quality ? '' : q.text
  const placed = box.x !== null && box.y !== null
  const dockStyle = placed
    ? { left: box.x + 'px', top: box.y + 'px', bottom: 'auto', width: box.w + 'px' }
    : { width: box.w + 'px' }
  const dockCls =
    'call-dock' +
    (speaking ? ' talking' : '') +
    (peerSpeaking ? ' peer-talking' : '') +
    ((remoteScreen && screenFull) || fullCam ? ' above' : '') +
    (dragging ? ' dragging' : '')

  return (
    <>
      {remoteScreen && screenFull ? (
        <ScreenFull stream={remoteScreen} onClose={() => set({ screenFull: false })} />
      ) : null}
      {fullCam ? <ScreenFull stream={fullCam} onClose={() => set({ camFull: false })} /> : null}
      <div
        ref={dockRef}
        className={dockCls}
        data-private
        data-section="call"
        style={dockStyle}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          if ((e.target as HTMLElement).closest('input, .m-slider, .call-dock-resize')) return
          drag('move', e)
        }}
      >
        <div className={'call-head' + (box.w >= DOCK_WIDE_W ? ' wide' : '')}>
          <div className="call-dock-top">
            <span
              className="call-dock-grip"
              title={t('Перетащить панель (двойной клик — вернуть на место)')}
              onDoubleClick={reset}
            >
              <Icon id="i-grip" />
            </span>
            <button
              className="call-dock-who"
              title={mode === 'room' ? t('Открыть переписку группы') : t('Открыть переписку')}
              onClick={() =>
                mode === 'room' ? void openRoomChat(roomId, roomTitle) : void openChat(peerId, nick)
              }
            >
              {mode === 'room' ? (
                <span className="room-ava">
                  <Icon id="i-users" />
                </span>
              ) : (
                <Head nick={nick || 'MHF_Steve'} size={34} />
              )}
              <span className="call-dock-name">
                <b>{mode === 'room' ? roomTitle || t('Группа') : nick || t('Друг')}</b>
                <span className={'call-dock-state ' + (status === 'active' ? q.cls : 'wait')}>
                  {status === 'active' ? <Timer from={answeredAt} /> : null}
                  {status === 'active' ? ' · ' : ''}
                  {mode === 'room' && status === 'active' ? t('{n} в разговоре', { n: parts.length + 1 }) + (state ? ' · ' : '') : ''}
                  {state}
                  {peerMuted ? ' · ' + t('без микрофона') : ''}
                </span>
              </span>
            </button>
          </div>

          <VoiceGraph />
        </div>

        {mode === 'room' ? <RoomParticipants parts={parts} screenOf={screenOf} onRing={() => void ringRoom(roomId)} /> : null}

        <CamTiles mine={camStream} parts={parts} />

        {remoteScreen && !screenFull ? (
          <div
            className="call-screen-mini"
            role="button"
            tabIndex={0}
            title={t('Развернуть на весь экран')}
            aria-label={t('Развернуть на весь экран')}
            onClick={() => set({ screenFull: true })}
            onKeyDown={activateOnKey(() => set({ screenFull: true }))}
          >
            <ScreenVideo stream={remoteScreen} />
            <span className="call-screen-hint">
              {(mode === 'room'
                ? t('Экран · {nick}', { nick: shown.find((p) => p.screen === remoteScreen)?.nick || t('участник') })
                : t('Экран собеседника'))}
            </span>
            <button
              className="call-screen-max"
              title={t('Развернуть на весь экран')}
              onClick={() => set({ screenFull: true })}
            >
              <Icon id="i-maximize" />
            </button>
          </div>
        ) : null}

        <div className="call-dock-acts">
          <button
            className={'tb-btn' + (muted ? ' off' : '')}
            title={muted ? t('Включить микрофон') : t('Выключить микрофон')}
            onClick={toggleMute}
          >
            <Icon id={muted ? 'i-mic-off' : 'i-mic'} />
          </button>
          <button
            className={'tb-btn' + (deafened ? ' off' : '')}
            title={deafened ? t('Включить звук') : t('Заглушить звук')}
            onClick={toggleDeafen}
          >
            <Icon id={deafened ? 'i-headset-off' : 'i-headset'} />
          </button>
          {canShareScreen() ? (
            <button
              className={'tb-btn' + (sharing ? ' on' : '')}
              title={
                screenBlocked
                  ? t('Показ экрана — пока в разговоре не больше {n} человек', { n: SCREEN_MAX_VIEWERS + 1 })
                  : sharing
                    ? t('Остановить показ экрана')
                    : t('Показать экран')
              }
              disabled={status !== 'active' || screenBlocked}
              onClick={() => void toggleScreen()}
            >
              <Icon id="i-screen-share" />
            </button>
          ) : null}
          {canUseCamera() ? (
            <button
              className={'tb-btn' + (camOn ? ' on' : '')}
              title={
                camBlocked
                  ? t('Камера — пока в разговоре не больше {n} человек', { n: CAM_MAX_VIEWERS + 1 })
                  : camOn
                    ? t('Выключить камеру')
                    : t('Включить камеру')
              }
              disabled={status !== 'active' || camBlocked}
              onClick={() => void toggleCamera()}
            >
              <Icon id="i-cam" />
            </button>
          ) : null}
          <button
            className={'tb-btn' + (volOpen ? ' on' : '')}
            title={t('Громкость собеседника')}
            onClick={() => setVolOpen((v) => !v)}
          >
            <Icon id="i-volume" />
          </button>
          {mode === 'room' ? (
            <button className="tb-btn" title={t('Позвать остальных')} onClick={() => void ringRoom(roomId)}>
              <Icon id="i-bell" />
            </button>
          ) : null}
          <button
            className="btn sm danger"
            title={mode === 'room' ? t('Выйти из разговора') : t('Завершить звонок')}
            onClick={() => void hangUp()}
          >
            <Icon id="i-phone-hang" />
          </button>
        </div>

        {volOpen ? (
          <div className="call-vol">
            <Icon id="i-volume" />
            <Slider
              value={volume}
              onChange={(v) => {
                setCallVolume(v)
                setStoredCallVolume(v)
              }}
            />
            <span>{volume}%</span>
          </div>
        ) : null}

        <span className="call-dock-resize" title={t('Изменить размер')} onPointerDown={(e) => drag('size', e)} />
      </div>
    </>
  )
}
