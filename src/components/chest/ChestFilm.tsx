import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { liteOn } from '../../lib/liteMode'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { takeStage } from '../../lib/renderGate'
import { effectsEnabled, soundVolume } from '../../lib/sound'
import { resumeMusic, suspendMusic } from '../../state/music'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import { ItemCardArt } from '../shop/ItemCardArt'
import { ShopStage } from '../shop/ShopStage'
import { WearIcon } from '../shop/WearIcon'
import { holdShelfChests } from '../daily/chestShelf'
import { RARITY_NAME_SHORT } from '../shop/rarity'
import { ANSWER_TIMEOUT_MS } from './answerDeadline'
import type { Chest } from './reel/chest'
import { reelOf, type ReelAt } from './reel/reels'
import { filmOf } from './filmGate'
import { heroOf, wearable, type Prize } from './filmPlan'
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
/** Тот же сундук второй раз за это время — сразу последний удар. */
const REPEAT_FOR_MS = 10 * 60_000
/** Закрыли окно — ролик ещё держим: «Открыть ещё» не качает его заново. */
const KEEP_MS = 2 * 60_000
/** Столько вещей рядом с главной подписываем; больше — одни картинки. */
const NAMED_MORE = 2
const playedAt = new Map<string, number>()
const dropping = new Map<string, number>()

const filmSmall = () => liteOn() || window.innerWidth * Math.min(2, window.devicePixelRatio || 1) < FULL_PX
const player = () => import('./reel/chest')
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

/** Сундук подарили: он стоит в своей сцене и ждёт «Открыть», награду запрашиваем только тогда. */
export interface Gift {
  /** Откуда: «Бонус за вход». */
  from: string
  /** Что пришло вместе с сундуком, одной строкой. */
  more?: string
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
  gift,
  again,
  extra,
  request,
  onFail,
  onDone,
  onClose,
  onWear,
}: {
  /** Сундук магазина или уровень сундука за игру: по нему выбирается ролик (reel/reels.ts). */
  chest: string
  title: string
  /** Цвет сундука: свет сцены, пока не ясно, что выпало. */
  color: string
  gift?: Gift
  again?: { node: ReactNode; primary: boolean; onClick: () => void }
  /** Своё под наградой (например «Докупить» фрагменты). */
  extra?: (r: CaseReward, i: number) => ReactNode
  request: (attempt: number) => Promise<RevealData>
  onFail: (e: unknown) => void
  onDone: (shown: boolean) => void
  onClose: () => void
  onWear: (item: ItemRef) => void
}) {
  const t = useT()
  const [asked, setAsked] = useState(!gift)
  const [film, setFilm] = useState(() => !!filmOf(chest))
  const [prize, setPrize] = useState<Prize | null>(null)
  const [turn, setTurn] = useState(false)
  const [named, setNamed] = useState(false)
  const [wait, setWait] = useState<'slow' | 'late' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const live3d = useRef<Chest | null>(null)
  const retry = useRef<() => void>(() => {})

  useEffect(() => {
    // Пока подарок ждёт «Открыть», его ролик уже едет.
    if (!asked) return warmFilm(chest)
    let live = true
    let done = false
    let fallen = false
    const timers: number[] = []
    const later = (fn: () => void, ms: number) => void timers.push(window.setTimeout(() => live && fn(), ms))
    const free = [holdShelfChests(), takeStage(root.current!)]
    suspendMusic()
    const born = performance.now()
    const reel = filmOf(chest)
    const key = reel ? reel.base + reel.id : ''
    window.clearTimeout(dropping.get(key))
    dropping.delete(key)
    if (key) playing.add(key)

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
          const got = heroOf(data)
          if (!got) {
            done = true
            onDone(true)
            return onClose()
          }
          setPrize(got)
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
      onDone(true)
    }
    const stand = () => {
      if (!live || fallen) return
      fallen = true
      live3d.current?.dispose()
      live3d.current = null
      setFilm(false)
      void answer.then(() => later(name, STAND_MS))
    }
    if (!reel) stand()
    else {
      const small = filmSmall()
      const code = player()
      // Ролик и ответ службы едут вместе; ролика на складе нет — узнаём сразу, а не после ответа.
      code.then((m) => m.preload(reel.base, reel.id, small)).catch(stand)
      void answer.then(async (got) => {
        const { item, kind } = got.hero.r
        const coins = `/currency/${kind === 'rubies' ? 'ruby' : 'shard'}-96.png`
        const [m, { filmHero }] = await Promise.all([code, import('./filmActor')])
        if (!live || fallen || !host.current) return
        const star = filmHero(item, coins, reel.id)
        live3d.current = m.openChest(host.current, {
          ...reel,
          small,
          born,
          // Одни монеты — весь ролик ради них не ждут: сразу взрыв и число.
          bare: !item,
          short: performance.now() - (playedAt.get(reel.id) ?? -Infinity) < REPEAT_FOR_MS,
          hero: () => star,
          picture: item ? item.preview ?? undefined : coins,
          audio: effectsEnabled() ? undefined : null,
          volume: soundVolume() / 100,
          onAsk: (on) => live && setTurn(on),
          onNamed: () => {
            if (!live) return
            playedAt.set(reel.id, performance.now())
            void star.then((s) => s.shown())
            name()
          },
          onError: (e) => console.warn('[chest] film', e),
          instead: stand,
        })
      }).catch(stand)
    }
    return () => {
      live = false
      timers.forEach((x) => window.clearTimeout(x))
      live3d.current?.dispose()
      live3d.current = null
      free.forEach((f) => f())
      resumeMusic()
      if (reel) {
        playing.delete(key)
        dropping.set(key, window.setTimeout(() => {
          dropping.delete(key)
          warmed.delete(key)
          void player().then((m) => m.forget(reel.base, reel.id))
        }, KEEP_MS))
      }
      // Закрыли до имени, а сундук уже открыт — список всё равно обновить.
      if (!done) onDone(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])

  useEffect(() => {
    // Escape и Enter забираем себе (capture): иначе тем же нажатием закроется экран под сундуком.
    const press = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return e.stopPropagation(), onClose()
      if ((e.key !== 'Enter' && e.key !== ' ') || named || wait === 'late') return
      e.preventDefault()
      e.stopPropagation()
      if (!asked) setAsked(true)
      else live3d.current?.hit()
    }
    window.addEventListener('keydown', press, true)
    return () => window.removeEventListener('keydown', press, true)
  })

  const cover = reelOf(chest)
  const r = prize?.hero.r
  const item = r?.item
  const pal = item && RARITY_PALETTE[item.rarity]
  const wear = prize && [prize.hero, ...prize.more].find((s) => wearable(s.r))?.r.item
  return createPortal(
    <div
      ref={root}
      className={'cst gp ' + (film || !asked ? 'is-film' : 'is-stand') + (named || !asked ? '' : ' is-play')}
      style={{ ['--rt' as string]: pal?.tone ?? color } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-rar={item?.rarity}
      // Удар — по нажатию, а не по отпусканию: рука и молния вместе.
      onPointerDown={(e) => e.button === 0 && !named && !(e.target as HTMLElement).closest('button') && live3d.current?.hit()}
    >
      {film || !asked ? (
        <div ref={host} className="gp-film" style={cover ? { backgroundImage: `url(${cover.base}${cover.id}-0.jpg)` } : undefined} />
      ) : (
        <ShopStage on items={item ? [item] : []} loader tone={pal?.tone ?? color} className="gp-stand" />
      )}
      <button className="cst-x" aria-label={t('Закрыть')} onClick={onClose}>
        <Icon id="i-x" />
      </button>

      {!asked ? (
        <div className="cst-gift">
          <span className="cst-from">{gift!.from}</span>
          <b className="cst-name">{title}</b>
          {gift!.more ? <span className="cst-note">{gift!.more}</span> : null}
          <button className="btn lg primary cst-go" autoFocus data-track="gift_open" onClick={() => setAsked(true)}>
            {t('Открыть')}
          </button>
          <button className="btn secondary cst-later" data-track="gift_later" onClick={onClose}>
            {t('Позже')}
          </button>
        </div>
      ) : null}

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
      {film && prize && !named ? (
        <button className="cst-skip" onClick={() => live3d.current?.skip()}>
          {t('Пропустить')}
        </button>
      ) : null}
      {named && prize ? (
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
          <div className="cst-acts">
            {wear ? (
              <button className="btn lg primary" autoFocus data-track="case_wear" onClick={() => (onWear(wear), onClose())}>
                <WearIcon />
                {t('Надеть')}
              </button>
            ) : null}
            {again ? (
              <button className={'btn lg cst-again ' + (wear ? 'secondary' : 'primary')} data-track="case_again" onClick={again.onClick}>
                {again.node}
              </button>
            ) : wear ? null : (
              <button className="btn lg primary" autoFocus onClick={onClose}>
                {t('Готово')}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
