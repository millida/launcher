import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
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
import { reelOf, type ReelAt } from './reel/reels'
import { filmOf } from './filmGate'
import { heroOf, wearable, type Prize } from './filmPlan'
import { rowOf } from './filmRow'
import { RowEnd } from './RowEnd'
import { WearHere } from './WearHere'
import { trackFailure } from '../../lib/telemetry'
import type { RevealData } from './revealData'
import type { CaseReward, ItemRef } from '../../lib/rubies'
import { Coins, Verdict } from './verdict'
import '../../styles/pixel/case-stage.css'

/** Лёгкая запись: окну уже этого полная ни к чему. */
const FULL_PX = 1300
/** Столько ждём ответ службы молча; дальше говорим, что дело в связи. */
const SLOW_ANSWER_MS = 3500
/** Ролика нет: вещь на герое видна сразу, имя выходит следом. */
const STAND_MS = 700
/** Не ударили сами — сцена бьёт за человека. */
const SELF_HIT_MS = 600
/** Столько после приза «Открыть ещё» молчит. */
const ARM_MS = 1200
/** Сундуков несколько: лучший приз на герое ролика виден столько, дальше — итог. */
const ROW_LOOK_MS = 1700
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
  warmed.set(reel.base + reel.id, reel)
  void player().then((m) => m.preload(reel.base, reel.id, filmSmall(), { head })).catch(() => {})
}
const shelved = new Set<string>()
/**
 * Открыли раздел «Сундуки»: у всех видимых едут указатель и обложка, у первого — вход. С CDN первый ролик ехал 25 с (25.12.2026).
 * Слабому окну хватает обложек.
 */
export function warmShelf(chests: string[]) {
  const list = chests.flatMap((c) => filmOf(c) ?? []).filter((r) => !shelved.has(r.base + r.id))
  for (const r of list) {
    shelved.add(r.base + r.id)
    new Image().src = `${r.base}${r.id}-0.jpg`
    void fetch(`${r.base}${r.id}.json`).catch(() => shelved.delete(r.base + r.id))
  }
  if (list.length && !filmSmall() && !warmed.size) warmFilm(chests[0]!, true)
}
/** Ушли из магазина: что не играет и не ждёт «Открыть ещё» — забываем, `but` — кроме этого. */
export function coolFilms(but?: ReelAt) {
  for (const [key, r] of warmed) {
    if ((but && key === but.base + but.id) || playing.has(key) || dropping.has(key)) continue
    warmed.delete(key)
    void player().then((m) => m.forget(r.base, r.id))
  }
}

/**
 * Открытие любого сундука (владелец 25.12.2026: «все сундуки должны быть новые»): запись сцены, поверх неё живой герой в выпавшей
 * вещи (chest/reel). Здесь — ведущий: ответ службы, удары, имя и кнопки справа. Ролик не показать (сеть, видеокарта, выключено
 * движение) — сразу приз: тот же герой на пьедестале, места подписи и кнопок те же. Вещей несколько — главная на герое, остальные рядом.
 */
export default function ChestFilm({
  chest,
  title,
  color,
  again,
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
  const [named, setNamed] = useState(false)
  /** Сундуков несколько: ролик показывает лучший приз, потом — общий итог, где видно каждую вещь. */
  const [row, setRow] = useState<Prize[]>([])
  const [end, setEnd] = useState(false)
  const [on, setOn] = useState(false)
  /** «Открыть ещё» списывает рубины, а человек ещё бьёт по сундуку: первые мгновения после приза она не нажимается. */
  const [armed, setArmed] = useState(false)
  const [wait, setWait] = useState<'slow' | 'late' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const live3d = useRef<Chest | null>(null)
  /** «Skip» pressed before the player was there. */
  const hurry = useRef(false)
  const retry = useRef<() => void>(() => {})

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
    const reel = filmOf(chest)
    const key = reel ? reel.base + reel.id : ''
    dropFilms(key)
    if (key) playing.add(key)

    /* ── Ответ службы ── */
    let many: Prize[] = []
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
          const got = heroOf(data)
          if (!got) {
            done = true
            onDone(true)
            return onClose()
          }
          setPrize(got)
          many = rowOf(data)
          if (many.length > 1) setRow(many)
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
      through()
      setNamed(true)
      later(() => setArmed(true), ARM_MS)
      onDone(true)
      if (many.length > 1) later(toEnd, ROW_LOOK_MS)
    }
    /** Итог нескольких сундуков: ролик уходит, герой стоит живым и переодевается под мышью. */
    const toEnd = () => {
      live3d.current?.dispose()
      live3d.current = null
      setEnd(true)
    }
    const stand = () => {
      if (!live || fallen) return
      fallen = true
      live3d.current?.dispose()
      live3d.current = null
      setFilm(false)
      void answer.then(() => later(name, STAND_MS))
    }
    let own = 0
    if (!reel) stand()
    else {
      const small = filmSmall()
      const code = player()
      const coins = (got: Prize) => `/currency/${got.hero.r.kind === 'rubies' ? 'ruby' : 'shard'}-96.png`
      const star = answer.then(async (got) => (await import('./filmActor')).filmHero(got.hero.r.item, { kind: got.hero.r.kind === 'rubies' ? 'rubies' : 'shards', amount: got.hero.r.amount ?? 0 }, reel.id))
      let won: Prize | null = null
      void answer.then((got) => (won = got))
      // The film starts with the press: the entrance and the first hits play while the service answers, the last one waits for it.
      void code.then((m) => {
        if (!live || fallen || !host.current) return
        live3d.current = m.openChest(host.current, {
          ...reel,
          small,
          born,
          known: answer,
          // Одни монеты — весь ролик ради них не ждут: сразу взрыв и число.
          quick: () => !!won && !won.hero.r.item,
          short: performance.now() - (playedAt.get(reel.id) ?? -Infinity) < REPEAT_FOR_MS,
          hero: () => star,
          picture: () => won ? won.hero.r.item ? won.hero.r.item.preview ?? undefined : coins(won) : undefined,
          audio: effectsEnabled() ? undefined : null,
          volume: soundVolume() / 100,
          // Сцена идёт сама: нажатие только торопит удар (владелец 25.12.2026: «нажал — опа, у тебя уже открылось»).
          onAsk: (on) => {
            window.clearTimeout(own)
            if (on) own = window.setTimeout(() => live && live3d.current?.hit(), SELF_HIT_MS)
          },
          onNamed: () => {
            if (!live) return
            playedAt.set(reel.id, performance.now())
            void star.then((s) => s.shown())
            name()
          },
          spare: async () => (await import('./filmActor')).filmSelf(),
          onEmpty: (why) => {
            console.warn('[chest] героя нет на сцене', why, won?.hero.r.item?.code ?? 'монеты', reel.id)
            trackFailure('chest_hero', 'empty stage: ' + why, { item: won?.hero.r.item?.code, film: reel.id })
          },
          onError: (e) => console.warn('[chest] film', e),
          instead: stand,
        })
        if (hurry.current) live3d.current.skip()
      }).catch(stand)
    }
    return () => {
      live = false
      window.clearTimeout(own)
      timers.forEach((x) => window.clearTimeout(x))
      live3d.current?.dispose()
      live3d.current = null
      free.forEach((f) => f())
      resumeMusic()
      if (reel) {
        playing.delete(key)
        dropping.set(key, { reel, timer: window.setTimeout(() => dropFilms(''), KEEP_MS) })
      }
      // Закрыли до имени, а сундук уже открыт — список всё равно обновить.
      if (!done) onDone(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    // Escape и Enter забираем себе (capture): иначе тем же нажатием закроется экран под сундуком.
    const press = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return e.stopPropagation(), onClose()
      if ((e.key !== 'Enter' && e.key !== ' ') || (named && armed) || wait === 'late') return
      e.preventDefault()
      e.stopPropagation()
      if (!named) live3d.current?.hit()
    }
    window.addEventListener('keydown', press, true)
    return () => window.removeEventListener('keydown', press, true)
  })

  const cover = reelOf(chest)
  const r = prize?.hero.r
  const item = r?.item
  const pal = item && RARITY_PALETTE[item.rarity]
  const wear = prize ? [prize.hero, ...prize.more].flatMap((s) => (wearable(s.r) ? [s.r.item!] : [])) : []
  return createPortal(
    <div
      ref={root}
      className={'cst gp ' + (on ? 'is-worn ' : '') + (film ? 'is-film' : 'is-stand') + (named ? '' : ' is-play')}
      style={{ ['--rt' as string]: pal?.tone ?? color } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-rar={item?.rarity}
      // Удар — по нажатию, а не по отпусканию: рука и молния вместе.
      onPointerDown={(e) => e.button === 0 && !named && !(e.target as HTMLElement).closest('button') && live3d.current?.hit()}
    >
      {film ? (
        <div ref={host} className="gp-film" style={cover ? { backgroundImage: `url(${cover.base}${cover.id}-0.jpg)` } : undefined} />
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

      {film && !named ? (
        <button className="cst-skip" onClick={() => ((hurry.current = true), live3d.current?.skip())}>
          {t('Пропустить')}
        </button>
      ) : null}
      {end ? (
        <RowEnd
          row={row}
          again={again ? (
            <button className="btn lg secondary cst-again" data-track="case_again" aria-disabled={!armed} onClick={() => armed && again.onClick()}>
              {again.node}
            </button>
          ) : null}
        />
      ) : null}
      {named && prize && !end ? (
        <div className="cst-say gp-say">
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
          {row.length > 1 ? null : <div className="cst-acts">
            {wear.length ? <WearHere items={wear} onWorn={setOn} /> : null}
            {again ? (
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
