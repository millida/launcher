import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { idle } from '../../lib/idle'
import { liteOn } from '../../lib/liteMode'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { playThrough, takeStage } from '../../lib/renderGate'
import { effectsEnabled, soundVolume } from '../../lib/sound'
import { resumeMusic, suspendMusic } from '../../state/music'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import { ItemCardArt } from '../shop/ItemCardArt'
import { ShopStage } from '../shop/ShopStage'
import { holdShelfChests } from '../daily/chestShelf'
import { RARITY_NAME_SHORT } from '../shop/rarity'
import { ANSWER_TIMEOUT_MS } from './answerDeadline'
import type { Chest } from './reel/chest'
import { askReels, dropReel, type ReelAt } from './reel/reels'
import { filmOf, useFilmStage } from './filmGate'
import { rankOf, wearable, type Prize } from './filmPlan'
import { rowOf } from './filmRow'
import { RowCount, RowEnd } from './RowEnd'
import { WearHere } from './WearHere'
import { track, trackFailure } from '../../lib/telemetry'
import { webviewGpu } from '../../lib/deviceTier'
import { blowsFor, ROW_BLOWS } from './reel/taps'
import type { Thing } from './reel/prize'
import type { RevealData } from './revealData'
import type { CaseReward, ItemRef } from '../../lib/rubies'
import { myCopies, numbered } from '../../lib/copy'
import { Coins, Verdict } from './verdict'
import '../../styles/pixel/case-stage.css'

/** Лёгкая запись: окну уже этого полная ни к чему. */
const FULL_PX = 1300
/**
 * Chests that after the last blow open in their own way, as filmed: this one takes off as a rocket and bursts in the sky (HQ, 26.12.2026).
 * Every film has such a piece (`charge`); the others join after the owner has seen this one.
 */
const OWN_WAY = /^newyear\b/
/** Столько ждём ответ службы молча; дальше говорим, что дело в связи. */
const SLOW_ANSWER_MS = 3500
/** Ролика нет: вещь на герое видна сразу, имя выходит следом. */
const STAND_MS = 700
/** The list of chests is told that this one is open so long after the name; closed earlier — at once. */
const TELL_MS = 2200
/** Столько после приза «Открыть ещё» молчит. */
const ARM_MS = 1200
/** Тот же сундук второй раз за это время — сразу последний удар. */
const REPEAT_FOR_MS = 10 * 60_000
/** Закрыли окно — ролик ещё держим: «Открыть ещё» не качает его заново. */
const KEEP_MS = 2 * 60_000
/** Столько вещей рядом с главной подписываем; больше — одни картинки. */
const NAMED_MORE = 2
const playedAt = new Map<string, number>()
const dropping = new Map<string, { timer: number; reel: ReelAt }>()

const filmSmall = () => liteOn() || window.innerWidth * Math.min(2, window.devicePixelRatio || 1) < FULL_PX
const player = () => import('./reel/chest')
/** Closed films go at once when another one starts: they lie on the disk, and the memory holds one, not ten. */
function dropFilms(but: string) {
  for (const [key, { timer, reel }] of dropping) {
    window.clearTimeout(timer)
    dropping.delete(key)
    if (key === but) continue
    warmed.delete(key)
    void player().then((m) => m.forget(reel.base, reel.id))
  }
}
/** Едет или приехало заранее: ролик → сундук ещё не открывали. */
const warmed = new Map<string, ReelAt>()
const playing = new Set<string>()
/**
 * Ролик едет, пока человек смотрит: рука на плитке — только вход, 1–3 МБ (`head`), открыл карточку — весь. К «Открыть» он уже здесь.
 * Впрок едет один: взялся за другой сундук — прежний больше не качается.
 */
export function warmFilm(chest: string, head = false) {
  const reel = filmOf(chest)
  if (!reel) return
  coolFilms(reel)
  const key = reel.base + reel.id, mine = (warmedAt = performance.now())
  warmed.set(key, reel)
  void player().then((m) => m.preload(reel.base, reel.id, filmSmall(), head ? { head } : { prime: 'wait0' })).then(() => {
    // The hand has stayed on the chest: the rest of the film too, by the press it is all here (HQ, 26.12.2026).
    if (head) window.setTimeout(() => warmedAt === mine && warmed.has(key) && !playing.size && warmFilm(chest), STAY_MS)
  }).catch(() => {})
  // The card is open: what the prize is put together with is read now, not after the press.
  if (!head && !liteOn()) void player().then((m) => warmed.has(key) && m.warmLight(true)).catch(() => {})
  if (!head) void Promise.all([import('./filmActor'), import('./reel/live'), import('./reel/prize'), import('./fx/item3d')]).catch(() => {})
}
/** The hand is on the chest this long after its beginning has come — he is looking at it. */
const STAY_MS = 1200
const shelved = new Set<string>()
/**
 * Открыли раздел «Сундуки»: у всех видимых едут указатель и картинка, с них сундук и открывается. Сам ролик едет один — у первого на
 * полке, а взялись за другой, то у него (штаб 26.12.2026: «только у сундука, на который он смотрит»).
 */
export async function warmShelf(chests: string[]) {
  // The list of newer films, if it is quick to come: the shelf does not wait for it.
  await Promise.race([askReels(), new Promise((ok) => setTimeout(ok, 700))])
  const list = chests.flatMap((c) => filmOf(c) ?? []).filter((r) => !shelved.has(r.base + r.id))
  for (const r of list) {
    shelved.add(r.base + r.id)
    new Image().src = `${r.base}${r.id}-1.jpg`
    void fetch(`${r.base}${r.id}.json`).then((x) => x.status === 404 && dropReel(r.id)).catch(() => shelved.delete(r.base + r.id))
  }
  const first = chests.find((c) => filmOf(c))
  if (first) void lead(first)
}
/** The first chest of the shelf in a quiet moment, if nobody has taken another one meanwhile. */
async function lead(chest: string) {
  await idle(LEAD_REST_MS)
  if (warmedAt === -Infinity && !playing.size) warmFilm(chest)
}
const LEAD_REST_MS = 700
let warmedAt = -Infinity
/** Ушли из магазина: что не играет и не ждёт «Открыть ещё» — забываем, `but` — кроме этого. */
export function coolFilms(but?: ReelAt) {
  if (!but) warmedAt = -Infinity
  for (const [key, r] of warmed) {
    if ((but && key === but.base + but.id) || playing.has(key) || dropping.has(key)) continue
    warmed.delete(key)
    void player().then((m) => (m.forget(r.base, r.id), but || m.warmLight(false)))
  }
}

/**
 * Открытие любого сундука (владелец 25.12.2026: «все сундуки должны быть новые»): запись сцены, поверх неё живой герой в выпавшей
 * вещи (chest/reel). Здесь — ведущий: ответ службы, удары, имя и кнопки справа. Ролик не показать (сеть, видеокарта, выключено
 * движение) — сразу приз: тот же герой на пьедестале, места подписи и кнопок те же. Вещей несколько — главная на герое, остальные рядом.
 */
/** Chests opened one after another: the next ones take fewer blows. */
let row = { n: 0, at: -Infinity }
/** Where the chest that was pressed stands: the scene grows out of it. The window's own chest, or the picture on the card. */
const CHEST_IN = '.cw-chest, .rp-art'
let pressed: { from: { x: number; y: number; w: number; h: number }; at: number } | null = null
if (typeof window !== 'undefined')
  window.addEventListener('pointerdown', (e) => {
    const card = (e.target as Element | null)?.closest?.('.cw, .rp-case')
    const r = card?.querySelector(CHEST_IN)?.getBoundingClientRect()
    if (r && r.width > 20 && r.bottom > 0 && r.top < window.innerHeight) pressed = { from: { x: r.x, y: r.y, w: r.width, h: r.height }, at: performance.now() }
  }, true)
/** The press was this long ago at most: a chest bought meanwhile on the site opens from the middle. */
const PRESSED_MS = 20_000
function whereFrom() {
  const p = pressed
  pressed = null
  return p && performance.now() - p.at < PRESSED_MS ? p.from : undefined
}
const ROW_MS = 60_000
/** Inside a row: how long the first and the last prize are looked at, and how long each one between them. */
const ROW_LAST_MS = 1100
const ROW_GAP_MS = 320

export default function ChestFilm({
  chest,
  title,
  color,
  again,
  daily = false,
  extra,
  request,
  onFail,
  onDone,
  onClose,
}: {
  /** Сундук магазина или уровень сундука за игру: по нему выбирается ролик (reel/reels.ts). */
  chest: string
  title: string
  /** Цвет сундука: свет сцены, пока не ясно, что выпало. */
  color: string
  again?: { node: ReactNode; primary: boolean; onClick: () => void }
  /** The free chest of every day: fewer blows. */
  daily?: boolean
  /** Своё под наградой (например «Докупить» фрагменты). */
  extra?: (r: CaseReward, i: number) => ReactNode
  request: (attempt: number) => Promise<RevealData>
  onFail: (e: unknown) => void
  onDone: (shown: boolean) => void
  onClose: () => void
  /** Не зовётся: вещь надевает сама кнопка (WearHere). */
  onWear: (item: ItemRef) => void
}) {
  const t = useT()
  const [film, setFilm] = useState(() => !!filmOf(chest))
  const [prize, setPrize] = useState<Prize | null>(null)
  /** Several chests at once («1 · 10»): the prizes in the order of the show, which one is on, and the common grid that closes the row. */
  const [many, setMany] = useState<Prize[]>([])
  const [at, setAt] = useState(0)
  const [end, setEnd] = useState(false)
  const [named, setNamed] = useState(false)
  /** The hero has the thing on: time for the buttons. */
  const [worn, setWorn] = useState(false)
  /** The first picture of the scene is here; until then the window the chest stood in is seen. */
  const [onScreen, setOnScreen] = useState(false)
  const [turn, setTurn] = useState(false)
  /** «Надеть» pressed here: the hero hops, the button says «Надето». */
  const [on, setOn] = useState(false)
  /** «Открыть ещё» списывает рубины, а человек ещё бьёт по сундуку: первые мгновения после приза она не нажимается. */
  const [armed, setArmed] = useState(false)
  const [wait, setWait] = useState<'slow' | 'late' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  /** Under the prize: its name and the buttons. The prize stands over it, however many lines there are. */
  const plate = useRef<HTMLDivElement>(null)
  const live3d = useRef<Chest | null>(null)
  const pressedAt = useRef(0)
  /** «Skip» pressed before the player was there. */
  const hurry = useRef(false)
  const retry = useRef<() => void>(() => {})
  /** Straight to the grid of a row; null — one chest, there is nowhere to go. */
  const toEnd = useRef<(() => void) | null>(null)

  useEffect(() => {
    let live = true
    let done = false
    let fallen = false
    const timers: number[] = []
    const later = (fn: () => void, ms: number) => void timers.push(window.setTimeout(() => live && fn(), ms))
    const through = playThrough()
    const free = [holdShelfChests(), takeStage(root.current!), through]
    suspendMusic()
    const born = performance.now()
    const before = born - row.at < ROW_MS ? row.n : 0
    useFilmStage.setState({ coming: true, shown: false })
    const show = () => live && (setOnScreen(true), useFilmStage.setState({ shown: true }))
    const reel = filmOf(chest)
    const key = reel ? reel.base + reel.id : ''
    dropFilms(key)
    if (key) playing.add(key)

    /** The row and its things; one chest is a row of one. */
    let list: Prize[] = []
    let things: Promise<Thing | null>[] = []
    let used = 0
    const bring = async ({ hero: { r } }: Prize): Promise<Thing | null> => {
      // An effect lives on a hero, and the prize is shown without one (the owner, 26.12.2026): the picture from its card, large.
      if (liteOn() || r.item?.slot === 'EFFECT') return null
      const m = await import('./filmActor')
      return (r.item ? m.filmThing(r.item) : m.filmCoin(r.kind === 'rubies' ? 'rubies' : 'shards')).catch(() => null)
    }
    const dress = async ({ hero: { r } }: Prize) => (await import('./filmActor')).filmHero(r.item, { kind: r.kind === 'rubies' ? 'rubies' : 'shards', amount: r.amount ?? 0 }, reel?.id)
    const pictureOf = ({ hero: { r } }: Prize) => (r.item ? r.item.preview ?? undefined : `/currency/${r.kind === 'rubies' ? 'ruby' : 'shard'}-96.png`)
    let told = false
    const tell = () => {
      if (told) return
      told = true
      onDone(true)
    }

    /* ── Ответ службы ── */
    let attempt = 0
    let answered = false
    let give: (p: Prize) => void = () => {}
    const answer = new Promise<Prize>((ok) => (give = ok))
    const send = () => {
      const mine = attempt
      setWait(null)
      later(() => !answered && attempt === mine && setWait('slow'), SLOW_ANSWER_MS)
      later(() => !answered && attempt === mine && setWait('late'), ANSWER_TIMEOUT_MS)
      request(mine).then(
        (data) => {
          // Каждая попытка возвращает тот же итог: кто ответил первым, тот и прав.
          if (answered || !live) return
          answered = true
          setWait(null)
          list = rowOf(data)
          const got = list[0]
          if (!got) {
            done = true
            onDone(true)
            return onClose()
          }
          setPrize(got)
          if (list.length > 1) {
            setMany(list)
            toEnd.current = finish
            if (hurry.current) finish()
          }
          // The models of the whole row at once: a chest that waits for its thing stands a second more.
          things = list.map((p) => bring(p))
          give(got)
        },
        (e) => {
          if (!answered && attempt === mine && live) onFail(e)
        },
      )
    }
    retry.current = () => {
      if (answered) return
      attempt += 1
      send()
    }
    send()

    /* ── Показ ── */
    const name = () => {
      done = true
      setTurn(false)
      setNamed(true)
      // The shop behind counts itself anew after that: not in the very frame of the prize.
      later(tell, TELL_MS)
    }
    const buttons = () => {
      if (!live) return
      setWorn(true)
      pressedAt.current = performance.now()
      // From the last press, not from the moment the button came: a hand that goes on by inertia must not hit it.
      const arm = () => {
        const left = ARM_MS - (performance.now() - pressedAt.current)
        if (left > 0) later(arm, left)
        else setArmed(true)
      }
      arm()
    }
    /** The end of a row: the film goes, everything that fell out stands in one grid. */
    const finish = () => {
      if (!live || ended) return
      ended = true
      toEnd.current = null
      live3d.current?.dispose()
      live3d.current = null
      show()
      // The cards of the grid draw their own pictures. Before that nothing else is drawn: right after the prize it took its frames away.
      through()
      name()
      setEnd(true)
      buttons()
    }
    let ended = false
    /** The next chest of the row in the same scene. */
    const step = (i: number) => {
      if (!live || ended) return
      const p = list[i]
      if (!p) return finish()
      const last = i === list.length - 1
      used = i
      setNamed(false)
      setPrize(p)
      setAt(i)
      const on = live3d.current?.next({
        picture: () => pictureOf(p),
        blows: {
          of: ROW_BLOWS[1],
          rank: () => rankOf(p.hero.r),
          coins: () => (p.hero.r.item ? 0 : p.hero.r.amount ?? 1),
          thing: () => things[i]!,
          brief: !last,
          weak: liteOn(),
          onWorn: () => {
            later(() => step(i + 1), last ? ROW_LAST_MS : ROW_GAP_MS)
          },
        },
      })
      if (!on) finish()
    }
    const stand = () => {
      if (!live || fallen || ended) return
      fallen = true
      live3d.current?.dispose()
      live3d.current = null
      setFilm(false)
      show()
      void answer.then(() => later(() => (list.length > 1 ? finish() : (name(), buttons())), STAND_MS))
    }
    if (!reel) stand()
    else {
      const small = filmSmall()
      const code = player()
      let won: Prize | null = null
      void answer.then((got) => {
        won = got
        // Номер новой вещи выдаёт отдельная ручка: зовём её сразу, пока идёт ролик.
        if ([got.hero, ...got.more].some((s) => wearable(s.r) && numbered(s.r.item?.rarity))) void myCopies(true)
      })
      // The film starts with the press: the entrance and the first hits play while the service answers, the last one waits for it.
      void code.then((m) => {
        if (!live || fallen || ended || !host.current) return
        live3d.current = m.openChest(host.current, {
          ...reel,
          small,
          born,
          from: whereFrom(),
          known: answer,
          // Одни монеты — весь ролик ради них не ждут: сразу взрыв и число.
          quick: () => !!won && !won.hero.r.item,
          short: performance.now() - (playedAt.get(reel.id) ?? -Infinity) < REPEAT_FOR_MS,
          // Only a film where the hero plays himself asks for him: the prize is a thing by itself (the owner, 26.12.2026).
          hero: () => answer.then(dress),
          picture: () => (won ? pictureOf(won) : undefined),
          audio: effectsEnabled() ? undefined : null,
          volume: soundVolume() / 100,
          onShown: show,
          blows: {
            of: blowsFor(daily, before),
            rank: () => (won ? rankOf(won.hero.r) : 0),
            coins: () => (won && !won.hero.r.item ? won.hero.r.amount ?? 1 : 0),
            thing: () => answer.then(() => things[0]!),
            weak: liteOn(),
            stays: () => list.length < 2,
            floor: () => plate.current?.offsetTop,
            // The second one in a minute goes straight to the prize.
            way: !before && OWN_WAY.test(reel.id),
            onAsk: (on) => live && setTurn(on),
            onWorn: () => {
              if (!live) return
              if (list.length > 1) later(() => step(1), ROW_LAST_MS)
              else buttons()
            },
          },
          onNamed: () => {
            if (!live) return
            playedAt.set(reel.id, performance.now())
            name()
          },
          spare: async () => (await import('./filmActor')).filmSelf(),
          onEmpty: (why) => {
            const code = list[used]?.hero.r.item?.code
            console.warn('[chest] героя нет на сцене', why, code ?? 'монеты', reel.id)
            trackFailure('chest_hero', 'empty stage: ' + why, { item: code, film: reel.id })
          },
          onError: (e) => console.warn('[chest] film', e),
          // Only numbers and the name of the video card: whether the film is smooth is seen on players' machines and nowhere else.
          onWent: (p) => track('perf', { what: 'chest', film: reel.id.split('.')[0]!, ...p, gpu: webviewGpu() }),
          instead: stand,
        })
        if (hurry.current) live3d.current.skip()
      }).catch(stand)
    }
    return () => {
      live = false
      timers.forEach((x) => window.clearTimeout(x))
      row = { n: done ? before + 1 : before, at: performance.now() }
      useFilmStage.setState({ coming: false })
      live3d.current?.dispose()
      live3d.current = null
      toEnd.current = null
      // The things the row did not come to: nobody else will put them away.
      things.slice(used + 1).forEach((x) => void x.then((it) => it?.dispose()))
      free.forEach((f) => f())
      resumeMusic()
      if (reel) {
        playing.delete(key)
        dropping.set(key, { reel, timer: window.setTimeout(() => dropFilms(''), KEEP_MS) })
      }
      // Закрыли до имени, а сундук уже открыт — список всё равно обновить.
      if (!done) onDone(false)
      else tell()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** «Skip»: a row goes to its grid, one chest to its prize. */
  const hasten = () => {
    hurry.current = true
    if (toEnd.current) toEnd.current()
    else live3d.current?.skip()
  }

  useEffect(() => {
    // Escape и Enter забираем себе (capture): иначе тем же нажатием закроется экран под сундуком.
    const press = (e: KeyboardEvent) => {
      // Escape skips the show; after the prize it closes.
      if (e.key === 'Escape') return e.stopPropagation(), toEnd.current ? toEnd.current() : film && !named && onScreen ? hasten() : onClose()
      if ((e.key !== 'Enter' && e.key !== ' ') || (named && armed) || wait === 'late') return
      e.preventDefault()
      e.stopPropagation()
      pressedAt.current = performance.now()
      if (!named) live3d.current?.hit()
    }
    window.addEventListener('keydown', press, true)
    return () => window.removeEventListener('keydown', press, true)
  })

  const r = prize?.hero.r
  const item = r?.item
  const pal = item && RARITY_PALETTE[item.rarity]
  const wear = prize ? [prize.hero, ...prize.more].flatMap((s) => (wearable(s.r) ? [s.r.item!] : [])) : []
  return createPortal(
    <div
      ref={root}
      className={'cst gp ' + (on ? 'is-worn ' : '') + (film ? 'is-film' : 'is-stand') + (named ? '' : ' is-play') + (onScreen ? '' : ' is-wait')}
      style={{ ['--rt' as string]: pal?.tone ?? color } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-rar={item?.rarity}
      // Удар — по нажатию, а не по отпусканию: рука и молния вместе.
      onPointerDown={(e) => (pressedAt.current = performance.now()) && e.button === 0 && !named && !(e.target as HTMLElement).closest('button') && live3d.current?.hit()}
    >
      {film ? (
        <div ref={host} className="gp-film" />
      ) : (
        <ShopStage on items={item ? [item] : []} loader tone={pal?.tone ?? color} className="gp-stand" />
      )}
      <button className="cst-x" aria-label={t('Закрыть')} onClick={onClose}>
        <Icon id="i-x" />
      </button>

      {wait === 'late' ? (
        <div className="cst-stall" role="alert">
          <b>{t('Сервер не ответил')}</b>
          <span>{t('Награда не пропадёт: повтори или закрой окно')}</span>
          <span className="cst-stall-acts">
            <button className="btn lg primary" data-track="case_retry" onClick={() => retry.current()}>
              {t('Повторить')}
            </button>
            <button className="btn lg secondary" data-track="case_stall_close" onClick={onClose}>
              {t('Закрыть')}
            </button>
          </span>
          <i className="mk-px-ring" aria-hidden="true" />
        </div>
      ) : wait === 'slow' ? (
        <span className="cst-hint">{t('Связь медленная — ждём ответ')}</span>
      ) : null}

      {turn ? <span className="cst-turn">{t('Жми!')}</span> : null}
      {many.length > 1 && !end ? <RowCount at={at + 1} of={many.length} /> : null}
      {film && !end && (!named || many.length > 1) ? (
        <button className="cst-skip" onClick={hasten}>
          {t('Пропустить')}
        </button>
      ) : null}
      {end ? (
        <RowEnd
          row={many}
          again={again && worn ? (
            <button className="btn lg secondary cst-again" data-track="case_again" aria-disabled={!armed} onClick={() => armed && again.onClick()}>
              {again.node}
            </button>
          ) : null}
        />
      ) : null}
      {named && prize && !end ? (
        <div className="cst-say gp-say" ref={plate}>
          {item && pal ? (
            <>
              <span className="cst-rar" data-rar={item.rarity} style={{ background: pal.solid, color: pal.ink }}>
                {r!.kind === 'fragments' && !r!.frag?.done ? t('Фрагмент') : RARITY_NAME_SHORT[item.rarity]}
              </span>
              <b className="cst-name">{item.name}</b>
              <Verdict s={prize.hero} />
            </>
          ) : (
            <Coins kind={r!.kind === 'rubies' ? 'rubies' : 'shards'} n={r!.amount ?? 0} big />
          )}
          {prize.spare.length ? (
            <span className="cst-poured">
              {prize.spare.map((x, i) => (
                <Coins key={i} kind={x.kind === 'rubies' ? 'rubies' : 'shards'} n={x.amount ?? 0} size={30} />
              ))}
            </span>
          ) : null}
          {extra ? <span className="cst-extra">{extra(r!, prize.hero.at)}</span> : null}
          {prize.more.length ? (
            <ul className={'gp-more' + (prize.more.length > NAMED_MORE ? ' is-many' : '')}>
              {prize.more.map((s) => (
                <li key={s.at} title={s.r.item!.name}>
                  <span className="gp-more-art" style={{ ['--rt' as string]: RARITY_PALETTE[s.r.item!.rarity].tone } as CSSProperties}>
                    <ItemCardArt item={s.r.item!} />
                  </span>
                  {prize.more.length > NAMED_MORE ? null : (
                    <span className="gp-more-say">
                      <b>{s.r.item!.name}</b>
                      <Verdict s={s} small />
                      {extra?.(s.r, s.at)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {many.length > 1 ? null : <div className="cst-acts" data-wait={worn ? undefined : ''}>
            {worn && wear.length ? <WearHere items={wear} onWorn={setOn} /> : null}
            {!worn ? null : again ? (
              <button className={'btn lg cst-again ' + (wear.length ? 'secondary' : 'primary')} data-track="case_again" aria-disabled={!armed} onClick={() => armed && again.onClick()}>
                {again.node}
              </button>
            ) : wear.length && !on ? null : (
              <button className="btn lg primary" autoFocus onClick={onClose}>
                {t('Готово')}
              </button>
            )}
          </div>}
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
