import { guestLook } from '../../lib/guestHero'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useHasMillida } from '../../state/auth'
import { getAccount, useAccounts } from '../../state/accounts'
import { heroToShop } from '../../lib/heroTap'
import { MAX_WAIT_MS, lobby3dAllowed, mark3dLoaded, preloadQuietMs } from '../../lib/lazy3d'
import { whenIdle } from '../../lib/idle'
import { putShadow } from '../../lib/heroRoom'
import { lobbyFigureBox } from '../../lib/lobbyFrame'
import { STILL_LOOK_EVENT, readLobbyStill, stageGeom, stillPlacement, type LobbyStill, type StillPlace } from '../../lib/lobbyStill'
import { hostEl, keep, notify, subscribe } from './lobbyKeep'
import { noted } from '../../lib/noted'
import { loadMine3d } from '../../lib/mine3d'

/*
 * Персонаж лобби без заморозки на входе (26.10.2026). 3D-сцена тянет three.js и mine3d
 * (≈735 КБ) и собирает WebGL-контекст — по телеметрии это ≈190 тыс. долгих кадров в сутки
 * (293–412 мс). Теперь:
 *   1. первый кадр — снимок прошлой сцены, подогнанный под нынешний размер окна
 *      (lib/lobbyStill); если снимка нет — тёмный силуэт на том же месте (26.12.2026), а не пустота;
 *   2. 3D-сцена (LobbyCharacter, отдельные чанки) подгружается после простоя и проявляется
 *      поверх, когда фигура одета и показана; снимок уходит под ней;
 *   3. плоской 2D-фигурки больше нет (владелец, 10.11.2026): игроки принимали её за поломку.
 *
 * Сцена переживает уход с главной (04.11.2026: «возврат к персонажу 2–3 секунды без движения»).
 * Экран лобби снимается при каждом переходе, и раньше с ним снималась сцена: возврат заново
 * создавал контекст WebGL, компилировал шейдеры и одевал фигуру, а заглушка всё это время
 * стояла картинкой. Теперь LobbyCharacter живёт в LobbyKeeper (App, вне экранов) и рисуется
 * порталом в свой узел (lobbyKeep); лобби вставляет узел к себе, уходя — откладывает.
 */

/** 3D выходит из прозрачности за 240 мс (.lobby-char): заглушку убираем после этого. */
const HANDOFF_MS = 320

/** Силуэт героя: ноги и рост те же, что встанут в 3D. Одним тоном — скин на нём не угадываем. */
function HeroShade({ leaving }: { leaving: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const now = stageGeom(el)
      const { feet, tall } = lobbyFigureBox(now.h, now.top, now.scene, now.feetAt, now.k)
      putShadow(el, feet, tall)
      setAt({ left: now.w / 2 - tall / 4, top: feet - tall, height: tall })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={box} className={'lobby-char lobby-char-still lobby-shade shown' + (leaving ? ' leaving' : '')} aria-hidden="true">
      {at ? (
        <svg viewBox="0 0 16 32" style={{ left: at.left, top: at.top, width: at.height / 2, height: at.height }} shapeRendering="crispEdges">
          <path d="M4 0h8v8h4v12h-4v12H4V20H0V8h4z" />
        </svg>
      ) : null}
    </div>
  )
}

export function LobbyFigure() {
  const signedIn = useHasMillida()
  // Сессия поднимается после первого кадра: без подписки снимок искался бы у гостя.
  const activeId = useAccounts((s) => s.active)
  const nick = (getAccount() || { nick: '' }).nick || 'MHF_Steve'
  const allowed = lobby3dAllowed()
  // Сцена уже показана в прошлый заход и ждала на паузе — заглушка не нужна.
  const [live, setLive] = useState(() => keep.shown)
  const [still, setStill] = useState<(LobbyStill & { url: string }) | null>(null)
  // undefined — снимок ещё не померили (до первой отрисовки); null — на этот размер окна он не ляжет.
  const [place, setPlace] = useState<StillPlace | null | undefined>(undefined)
  /** Снимка нет или он не подошёл окну: на его месте силуэт. */
  const [bare, setBare] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLSpanElement>(null)
  // Сцену сняли, пока лобби открыто (сбой, лёгкая графика) — заглушка возвращается со свежим снимком.
  const [round, setRound] = useState(0)
  const liveRef = useRef(live)
  liveRef.current = live
  // Таймер ухода заглушки (handoff): фигура пропала в эти 320 мс — заглушка остаётся.
  const handoffTimer = useRef(0)
  useEffect(
    () =>
      subscribe(() => {
        if (keep.shown) return
        window.clearTimeout(handoffTimer.current)
        setLeaving(false)
        if (!liveRef.current) return
        setLive(false)
        setRound((n) => n + 1)
      }),
    [],
  )

  // Сцена из LobbyKeeper встаёт сюда, уходя из лобби — откладывается (холст и контекст WebGL целы).
  useLayoutEffect(() => {
    const el = slot.current
    if (!el) return
    el.appendChild(hostEl())
    keep.slot = el
    notify()
    return () => {
      if (keep.slot !== el) return
      keep.slot = null
      keep.host?.remove()
      notify()
    }
  }, [])

  // Код 3D и образ — с первого кадра лобби, а не после простоя: когда сцене разрешат собраться
  // (lib/lazy3d), ждать останется только WebGL. Повтор с теми же ником и входом ничего не делает.
  useEffect(() => {
    if (!allowed || keep.shown) return
    const preload = () => {
      loadMine3d().catch(noted('lobby-preload'))
      import('./LobbyCharacter').then((m) => m.prefetchLobbyLook(nick, signedIn), noted('lobby-preload'))
    }
    const quiet = preloadQuietMs()
    if (quiet !== null) return whenIdle(preload, quiet, MAX_WAIT_MS)
    const raf = requestAnimationFrame(preload)
    return () => cancelAnimationFrame(raf)
  }, [allowed, nick, signedIn])

  // Снимок прошлой сцены (на слабом ПК его не бывает — сцены нет).
  useEffect(() => {
    if (!allowed || keep.shown) return
    let alive = true
    let url = ''
    void readLobbyStill().then((s) => {
      if (!alive) return
      // Гость каждый запуск видит другого героя: снимок с прошлым — уже не он.
      const hero = guestLook(signedIn)
      if (!s || (hero && !s.look.startsWith(hero.skin))) {
        setStill(null)
        return setBare(true)
      }
      setBare(false)
      url = URL.createObjectURL(s.blob)
      setStill({ ...s, url })
    })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [nick, activeId, allowed, round])

  // Образ сменился, пока на месте фигуры снимок: на снимке старый скин. Без WebGL его не сменило бы
  // ничто, и игрок видел только что заменённый скин на фигуре (11.11.2026). Хранимый снимок
  // удаляет сам lib/lobbyStill.
  useEffect(() => {
    const drop = () => {
      if (liveRef.current) return
      setStill(null)
      setBare(true)
    }
    window.addEventListener(STILL_LOOK_EVENT, drop)
    return () => window.removeEventListener(STILL_LOOK_EVENT, drop)
  }, [])

  // Снимок подгоняется под нынешнюю сцену и следует за размером окна: ноги и рост фигуры те же,
  // что встанут в 3D, даже если окно растянули, пока грузится сцена.
  useLayoutEffect(() => {
    const el = box.current
    if (!still || !el) return setPlace(undefined)
    const measure = () => {
      const now = stageGeom(el)
      const at = lobbyFigureBox(now.h, now.top, now.scene, now.feetAt, now.k && (still.k ?? now.k))
      putShadow(el, at.feet, at.tall)
      setPlace(stillPlacement(still, now))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [still])

  // Сцена сообщает о показе через LobbyKeeper: заглушка этого захода уходит.
  useEffect(() => {
    const handoff = () => {
      mark3dLoaded()
      setLeaving(true)
      window.clearTimeout(handoffTimer.current)
      handoffTimer.current = window.setTimeout(() => setLive(true), HANDOFF_MS)
    }
    keep.onShown = handoff
    return () => {
      if (keep.onShown === handoff) keep.onShown = null
      window.clearTimeout(handoffTimer.current)
    }
  }, [])

  const stillOn = !!still && !!place
  const shade = !live && allowed && (still ? place === null : bare)

  return (
    <>
      {/* Заглушка — снимок сцены. Уходит под проявившимся 3D: картинка та же, просвета нет. */}
      {!live && still ? (
        <div ref={box} className={'lobby-char lobby-char-still shown' + (leaving ? ' leaving' : '')} onClick={heroToShop}>
          {stillOn ? (
            <img src={still!.url} alt="" draggable={false} style={{ left: place!.left, top: place!.top, width: place!.width, height: place!.height }} />
          ) : null}
        </div>
      ) : null}
      {shade ? <HeroShade leaving={leaving} /> : null}
      {/* Место 3D-сцены (LobbyKeeper): после заглушки, чтобы проявляться поверх неё. */}
      <span ref={slot} style={{ display: 'contents' }} />
    </>
  )
}
