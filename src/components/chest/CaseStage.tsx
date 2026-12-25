import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { Shard } from '../shop/parts'
import { ItemCardArt } from '../shop/ItemCardArt'
import { FragBar } from '../shop/rarityUi'
import { RARITY_NAME_SHORT, rarityRank, shardWord, word } from '../shop/rarity'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { gpuLite } from '../../lib/gpuLite'
import { ChestArt, chestShot } from '../daily/ChestArt'
import { holdShelfChests } from '../daily/chestShelf'
import type { Theme } from '../daily/chestThemes'
import type { CaseOpenView, CaseReward, ChestTier, ItemRef } from '../../lib/rubies'
import { ANSWER_TIMEOUT_MS, skipAction } from './answerDeadline'
import { playCase } from './caseSound'
import { createLite, type Lite } from './fx/lite'
import { batchOf, bestOf, isBatch, planOf, rowOf, showOf, showOrder, stageRarity, type Shown } from './fx/plan'
import type { Opening, Spot } from './fx/scene'
import { openOfRewards, type RevealData } from './revealData'
import { intlTag, useT } from '../../i18n'
import '../../styles/pixel/case-stage.css'

/**
 * Открытие ящика (23.12.2026). Сцена — fx/scene.ts: сундук падает, пока служба отвечает, толчки изнутри
 * поднимают цвет комнаты до редкости, крышка откидывается, вещь вылетает 3D-моделью. Здесь — её ведущий:
 * запрос награды, порядок показа, подпись справа от вещи и кнопки. Миллисекунды — fx/plan.ts.
 * Любой шаг пропускается нажатием. Нет WebGL или ПК не тянет сцену — тот же ритм рисует fx/lite.ts, вещь картинкой.
 * Reduced motion — сразу награда.
 */

/** Столько ждём ответ молча; дальше — подсказка, что дело в связи. */
const SLOW_ANSWER_MS = 8000
/** Дольше модель вещи не ждём: сцена возьмёт её картинку. */
const MODEL_MS = 2200
/** Валюта, за которой идёт что-то ещё, сама уступает место. */
const COIN_REST_MS = 750
/** Та же редкость второй раз за это время играет короче (plan.REPEAT_K); новая — целиком. */
const REPEAT_FOR_MS = 10 * 60_000
const playedAt = new Map<string, number>()
const played = (what: string) => performance.now() - (playedAt.get(what) ?? -Infinity) < REPEAT_FOR_MS
/** Только DEV: страница показа каждый раз играет сцену целиком. */
export const forgetPlayed = () => playedAt.clear()

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const pause = (ms: number) => new Promise<void>((ok) => window.setTimeout(ok, ms))
const opensOf = (d: RevealData): CaseOpenView[] => (Array.isArray(d) ? [openOfRewards(d)] : d.opens)

let code: Promise<typeof import('./fx/scene')> | null = null
const sceneCode = () => (code ??= import('./fx/scene').catch((e) => ((code = null), Promise.reject(e))))
/** Указатель на сундуке — сцена едет заранее: к нажатию код уже здесь. */
export const warmCaseScene = () => void (gpuLite() || sceneCode().catch(() => {}))
/** Этот ПК сцену не тянет и на лёгком уровне: до перезапуска показываем картинками. */
let tooSlow = false

const rankOf = (r: CaseReward) => (r.item ? rarityRank(r.item.rarity) : -1)
const toneOf = (r: CaseReward) => (r.item ? RARITY_PALETTE[r.item.rarity].tone : r.kind === 'rubies' ? '#ff4a62' : '#3fb0ff')
// «Надеть» — только то, что стало твоим: недособранный фрагмент не надевается (владелец 20.12).
const wearable = (r: CaseReward) => !!r.item && !r.dup && (r.kind !== 'fragments' || !!r.frag?.done)

/** gift — подарок стоит и просится открыться; wait — сундук упал, ждём службу; play — сцена идёт; show — награда названа; sum — все рядом. */
type View = 'gift' | 'wait' | 'play' | 'show' | 'sum'

function Coins({ kind, n, big, size = big ? 40 : 18 }: { kind: 'rubies' | 'shards'; n: number; big?: boolean; size?: number }) {
  return (
    <span className={'cst-coins' + (big ? ' is-big' : '')}>
      {kind === 'rubies' ? <Ruby size={size} /> : <Shard size={size} />}
      <b>+{n.toLocaleString(intlTag())}</b>
    </span>
  )
}

/** Что именно выпало — одной строкой: «Твоя», «Уже есть» и осколки, «собери ещё 2». */
function Verdict({ s, count = 1, piece = 1, crumbled = true, small }: { s: Shown; count?: number; piece?: number; crumbled?: boolean; small?: boolean }) {
  const t = useT()
  const { r, back } = s
  if (!r.item) return null
  const frag = r.kind === 'fragments' ? r.frag : undefined
  if (frag) {
    const gain = r.amount ?? 0
    const have = Math.min(frag.need, frag.have - gain + Math.round(gain * piece))
    const done = !!frag.done && piece >= 1
    return (
      <>
        <FragBar have={done ? frag.need : have} need={frag.need} rarity={r.item.rarity} gain={done ? 0 : Math.round(gain * piece)} />
        {done ? (
          <span className="cst-own">
            <Icon id="i-check" />
            {t('Собрана — твоя')}
          </span>
        ) : small ? null : (
          <span className="cst-note">{t('собери ещё {n}', { n: Math.max(0, frag.need - have) })}</span>
        )}
      </>
    )
  }
  if (r.dup)
    return (
      <span className="cst-dup">
        <span className="cst-note">{t('Уже есть')}</span>
        {back && crumbled && count > 0 ? <Coins kind="shards" n={Math.round(back * count)} big={!small} /> : null}
      </span>
    )
  return (
    <span className="cst-own">
      <Icon id="i-check" />
      {t('Твоя')}
    </span>
  )
}

/** Награда картинкой: окно без WebGL. */
function Prize({ r }: { r: CaseReward }) {
  return (
    <span className="cst-prize" style={{ ['--rt' as string]: toneOf(r) } as CSSProperties}>
      <span className="cst-prize-art">{r.item ? <ItemCardArt item={r.item} /> : r.kind === 'rubies' ? <Ruby size={72} /> : <Shard size={72} />}</span>
      <i className="mk-px-ring" aria-hidden="true" />
    </span>
  )
}

/** Сундук подарили: та же сцена начинается с его появления, награду запрашиваем только по «Открыть». */
export interface Gift {
  /** Откуда: «Бонус за вход». */
  from: string
  /** Что пришло вместе с сундуком, одной строкой. */
  more?: string
}

export function CaseStage({
  title,
  gift,
  tier,
  tint,
  theme,
  color,
  again,
  fan,
  extra,
  request,
  onFail,
  onDone,
  onClose,
  onWear,
}: {
  title: string
  gift?: Gift
  tier: ChestTier
  tint?: string
  /** Свой сундук ящика: без него играет сундук уровня. */
  theme?: Theme
  /** Цвет ящика: свет сцены до открытия. */
  color: string
  again?: { node: ReactNode; primary: boolean; onClick: () => void }
  /** Мини-веер лучших вещей ящика на экране результата: только картинки. */
  fan?: ItemRef[]
  /** Своё под карточкой награды (например «Докупить» фрагменты). */
  extra?: (r: CaseReward, i: number) => ReactNode
  request: (attempt: number) => Promise<RevealData>
  onFail: (e: unknown) => void
  onDone: (shown: boolean) => void
  onClose: () => void
  onWear: (item: ItemRef) => void
}) {
  const t = useT()
  const [view, setView] = useState<View>(gift ? 'gift' : 'wait')
  /** Подарок приземлился: можно называть и открывать. */
  const [landed, setLanded] = useState(false)
  const [list, setList] = useState<Shown[]>([])
  const [batch, setBatch] = useState(false)
  const [at, setAt] = useState(0)
  /** Подпись догоняет сцену: имя видно, сумма считается, куски встают, повтор рассыпался. */
  const [seen, setSeen] = useState(false)
  const [count, setCount] = useState(0)
  const [piece, setPiece] = useState(0)
  const [crumbled, setCrumbled] = useState(false)
  const [popped, setPopped] = useState<ReadonlySet<number>>(() => new Set())
  /** Лучшая из ×10 вышла вперёд: подписи соседей уступают ей. */
  const [star, setStar] = useState(false)
  const [flat, setFlat] = useState(false)
  /** Сундук рисует лёгкий уровень (fx/lite). */
  const [sprite, setSprite] = useState(false)
  const [late, setLate] = useState(false)
  const [slow, setSlow] = useState(false)
  const [, bump] = useState(0)

  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Opening | null>(null)
  const small = useRef<HTMLCanvasElement>(null)
  const lite = useRef<Lite | null>(null)
  const running = useRef<Promise<unknown> | null>(null)
  const go = useRef<((all: boolean) => void) | null>(null)
  const retry = useRef<() => void>(() => {})
  const openGift = useRef<() => void>(() => {})
  const answered = useRef(false)

  useEffect(() => {
    let live = true
    let finished = false
    const timers: number[] = []
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(() => live && fn(), ms))
    const calm = reduced()
    const release = holdShelfChests()

    /* ── Ответ службы ── */
    let attempt = 0
    let give: (d: RevealData) => void = () => {}
    const answer = new Promise<RevealData>((ok) => (give = ok))
    const send = () => {
      const mine = attempt
      setLate(false)
      later(() => !answered.current && attempt === mine && setLate(true), ANSWER_TIMEOUT_MS)
      request(mine).then(
        (d) => {
          // Каждая попытка возвращает тот же итог: кто ответил первым, тот и прав.
          if (answered.current) return
          answered.current = true
          give(d)
        },
        (e) => {
          if (answered.current || attempt !== mine || !live) return
          onFail(e)
        },
      )
    }
    retry.current = () => {
      if (answered.current) return
      attempt += 1
      send()
    }
    const ask = () => {
      later(() => !answered.current && setSlow(true), SLOW_ANSWER_MS)
      send()
    }
    const wanted = gift
      ? new Promise<void>((ok) => {
          openGift.current = () => {
            openGift.current = () => {}
            setView('wait')
            ask()
            ok()
          }
        })
      : null
    if (!wanted) ask()

    /* ── Сцена ── */
    const noScene = () => live && setFlat(true)
    // Приз уже на экране, а ПК перестал тянуть: сцена доигрывает как может, и кадр остаётся стоять, пока человек сам не нажмёт.
    // Карточка вместо сцены посреди показа выглядит поломкой.
    let out = false
    let rests = false
    let still = false
    const tired = () => {
      tooSlow = true
      if (rests) still = true
      else if (!out) noScene()
      return rests || !out
    }
    const goOn = () => {
      out = rests = false
      if (still) noScene()
    }
    const stage = gpuLite() || tooSlow
      ? Promise.resolve(null)
      : sceneCode().then(
          (mod) => {
            if (!live || !canvas.current) return null
            const s = mod.createOpening(canvas.current, { tier, tint, theme, color, calm, onLost: noScene, onSlow: tired })
            if (!s) return null
            scene.current = s
            fitScene()
            return { s, load: mod.loadItem3D }
          },
          (e) => {
            console.warn('chest scene failed to load', e)
            return null
          },
        )

    const finish = () => {
      if (!live) return
      if (!finished) {
        finished = true
        playedAt.set('any', performance.now())
        onDone(true)
      }
    }
    const play = <T,>(p: Promise<T>): Promise<T> => {
      running.current = p
      return p
    }

    const greet = async (s?: Opening) => {
      if (s) await play(s.present(() => live && setLanded(true)))
      else playCase({ t: 'slam', rank: 0 }, timers)
      if (live) setLanded(true)
      await wanted
      if (s && live) await play(s.take())
    }

    const run = async () => {
      const got = await stage
      if (!live) return
      if (!got) noScene()
      const s = got?.s
      const l = s || calm || gift || !small.current ? null : createLite(small.current, chestShot(tier, tint, theme), color)
      if (l) {
        lite.current = l
        setSprite(true)
        fitScene()
      }
      const first = planOf({ kind: 'rubies' }, { first: true, repeat: played('any'), theme })
      const arrived = wanted ? greet(s) : s || l ? play((s ?? l)!.arrive(first.arrive)) : pause(calm ? 0 : 500)
      const ready = answer.then((d) => {
        const opens = opensOf(d)
        const many = isBatch(opens)
        const shown = many ? batchOf(opens) : showOrder(opens.flatMap((o) => o.rewards))
        // Модели едут с первой миллисекунды после ответа, пока сундук ещё стучит.
        return { many, shown, items: shown.map(({ r }) => (got && r.item ? got.load(r.item, MODEL_MS) : Promise.resolve(null))) }
      })
      await arrived
      if (s || l) await play((s ?? l)!.wait(ready))
      const { many, shown, items } = await ready
      if (!live) return
      setSlow(false)
      setLate(false)
      setList(shown)
      setBatch(many)
      if (!shown.length) {
        finish()
        return setView('sum')
      }
      if (many) {
        setView('play')
        const repeat = played('batch')
        playedAt.set('batch', performance.now())
        if (s) await play(s.batch(shown.map(({ r }, i) => ({ r, item: items[i]! })), planOf(bestOf(shown), { repeat }), repeat, (i) => live && setPopped((was) => new Set(was).add(i)), (on) => live && setStar(on)))
        else if (l) await play(l.show(planOf(bestOf(shown), { repeat }), 'EPIC', color))
        if (!live) return
        setPopped(new Set(shown.keys()))
        finish()
        rests = true
        return setView('sum')
      }
      let all = false
      for (let i = 0; i < shown.length && live; i++) {
        const { r, back } = shown[i]!
        const last = i === shown.length - 1
        const what = showOf(r) + stageRarity(r)
        const plan = planOf(r, { repeat: played(what) })
        playedAt.set(what, performance.now())
        setAt(i)
        setSeen(false)
        setCount(0)
        setPiece(0)
        setCrumbled(false)
        setView('play')
        if (s) {
          const done = play(
            s.show(
              { r, plan, item: items[i]!, back },
              { onSeen: () => ((out = true), live && setSeen(true)), onCount: (k) => live && setCount(k), onPiece: (k) => live && setPiece(k), onCrumble: () => ((out = true), live && (setSeen(true), setCrumbled(true))) },
            ),
          )
          if (all) void s.rush(done)
          await done
        } else {
          if (l && i) l.reset()
          if (l && !all) await play(l.show(plan, stageRarity(r), toneOf(r)))
          if (!live) return
          playCase({ t: 'reveal', kind: r.kind, rarity: r.item?.rarity }, timers)
        }
        if (!live) return
        setSeen(true)
        setCount(1)
        setPiece(1)
        setCrumbled(true)
        setView('show')
        rests = true
        if (last && shown.length === 1) return finish()
        if (!all) {
          all = await new Promise<boolean>((ok) => {
            go.current = ok
            if (!r.item && !last) later(() => ok(false), COIN_REST_MS)
          })
          go.current = null
        }
        if (!live) return
        goOn()
        if (s) {
          setView('play')
          setSeen(false)
          const away = play(s.shelve(i))
          if (all) void s.rush(away)
          await away
        }
      }
      if (!live) return
      if (s) await play(s.lineup(rowOf(shown), (i) => shown[i]!.r))
      if (!live) return
      finish()
      rests = true
      setView('sum')
    }
    void run().catch((e) => {
      // Сцена упала — награда уже выдана: показываем её картинкой, а не чёрным окном.
      console.warn('chest scene failed', e)
      if (!live) return
      void answer.then((d) => {
        if (!live) return
        const opens = opensOf(d)
        setList(showOrder(opens.flatMap((o) => o.rewards)))
        setBatch(false)
        setFlat(true)
        setView('sum')
        finish()
      })
    })

    const ro = new ResizeObserver(() => fitScene())
    if (canvas.current) ro.observe(canvas.current.parentElement!)
    return () => {
      live = false
      timers.forEach((x) => window.clearTimeout(x))
      ro.disconnect()
      release()
      scene.current?.dispose()
      scene.current = null
      lite.current?.dispose()
      lite.current = null
      // Закрыли до итога, а покупка уже прошла — список ящиков всё равно обновить.
      if (!finished) onDone(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function fitScene() {
    const el = canvas.current?.parentElement
    if (!el) return
    const { clientWidth: w, clientHeight: h } = el
    lite.current?.resize(w, h)
    const s = scene.current
    if (!s) return
    // Широкое окно: вещь слева, подпись справа. Узкое — подпись снизу.
    if (w / h > 1.2) s.setShift(0.15, 0)
    else s.setShift(0, 0.14)
    s.resize(w, h)
    bump((n) => n + 1)
  }

  // Подписи ряда и клеток стоят под своими вещами: место спрашиваем у сцены после кадра.
  const [spots, setSpots] = useState<Spot[]>([])
  const labelled = !flat && (view === 'sum' || (batch && popped.size > 0))
  useLayoutEffect(() => {
    if (!labelled) return
    const take = () => scene.current && setSpots(list.map((_, i) => scene.current!.place(i)))
    take()
    const id = requestAnimationFrame(take)
    window.addEventListener('resize', take)
    return () => {
      cancelAnimationFrame(id)
      window.removeEventListener('resize', take)
    }
  }, [labelled, view, list, popped.size])

  const cur = list[at]
  const single = list.length === 1
  const end = view === 'sum' || (view === 'show' && single)
  /** Нажатие в любом месте: сцена доигрывает остаток сразу, а названная награда уступает следующей. */
  const tap = () => {
    if (view === 'gift' && landed) openGift.current()
    else if ((view === 'play' || view === 'gift') && running.current) void (scene.current ?? lite.current)?.rush(running.current)
    else if (view === 'show') go.current?.(false)
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Escape и Enter забираем себе (capture): иначе экран магазина под сценой закрывается тем же нажатием.
      if (e.key === 'Escape') {
        e.stopPropagation()
        return onClose()
      }
      if (e.key !== 'Enter' && e.key !== ' ') return
      // На итоге Enter жмёт выбранную кнопку.
      if (end || late) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) tap()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const best = list.reduce<Shown | null>((b, s) => (wearable(s.r) && (!b || rankOf(s.r) > rankOf(b.r)) ? s : b), null)?.r.item
  const tone = cur && !batch ? toneOf(cur.r) : color
  const named = !!cur && !batch && (view === 'show' || (view === 'play' && seen))
  const totals = batch ? sumOf(list) : null
  /** Итог: кто главный и кто за кем стоит — одно и то же у сцены и у карточек. */
  const row = batch ? null : rowOf(list)
  const isMain = (i: number) => !!row?.find((p) => p.i === i)?.main

  const wear = best ? (
    <button
      className="btn lg primary"
      data-track="case_wear"
      autoFocus
      onClick={() => {
        onWear(best)
        onClose()
      }}
    >
      <Icon id="i-check" />
      {t('Надеть')}
    </button>
  ) : null
  const more = again ? (
    <button className={'btn lg cst-again ' + (wear ? 'secondary' : 'primary')} data-track="case_again" onClick={again.onClick}>
      {again.node}
    </button>
  ) : null
  const acts = end ? (
    <>
      {wear}
      {more}
      {wear || more ? null : (
        <button className="btn lg primary" autoFocus onClick={onClose}>
          {t('Готово')}
        </button>
      )}
    </>
  ) : view === 'show' ? (
    <>
      <button className="btn lg primary" onClick={() => go.current?.(false)}>
        {t('Дальше')}
      </button>
      {at + 1 < list.length ? (
        <button className="btn lg secondary" onClick={() => go.current?.(true)}>
          {t('Пропустить')}
        </button>
      ) : null}
    </>
  ) : null

  return createPortal(
    <div
      className={'cst is-' + view + (flat ? ' is-flat' : '') + (batch ? ' is-batch' : '') + (star ? ' is-star' : '')}
      style={{ ['--rt' as string]: tone } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-rar={cur?.r.item?.rarity}
      onClick={tap}
    >
      <canvas ref={canvas} className="cst-gl" aria-hidden="true" />
      <canvas ref={small} className="cst-lite" hidden={!flat || !sprite || view === 'sum'} aria-hidden="true" />
      {flat && view !== 'sum' ? (
        <div className={'cst-flat' + (named ? '' : ' is-shut')}>{named ? <Prize key={at} r={cur!.r} /> : sprite ? null : <ChestArt ready={false} opening tier={tier} tint={tint} theme={theme} size={260} />}</div>
      ) : null}
      <button className="cst-x" aria-label={t('Закрыть')} onClick={onClose}>
        <Icon id="i-x" />
      </button>

      {view === 'gift' && landed ? (
        <div className="cst-gift" onClick={(e) => (e.target as HTMLElement).closest('button') && e.stopPropagation()}>
          <span className="cst-from">{gift!.from}</span>
          <b className="cst-name">{title}</b>
          {gift!.more ? <span className="cst-note">{gift!.more}</span> : null}
          <button className="btn lg primary cst-go" autoFocus data-track="gift_open" onClick={() => openGift.current()}>
            {t('Открыть')}
          </button>
          <button className="btn secondary cst-later" data-track="gift_later" onClick={onClose}>
            {t('Позже')}
          </button>
        </div>
      ) : null}

      {view === 'wait' && late && skipAction(answered.current) === 'close' ? (
        <div className="cst-stall" role="alert" onClick={(e) => e.stopPropagation()}>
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
      ) : view === 'wait' && slow ? (
        <span className="cst-hint">{t('Связь медленная — ждём ответ')}</span>
      ) : null}

      {named ? (
        <div className="cst-say" key={at} onClick={(e) => (e.target as HTMLElement).closest('button') && e.stopPropagation()}>
          {cur.r.item ? (
            <>
              <span className="cst-rar" data-rar={cur.r.item.rarity} style={{ background: RARITY_PALETTE[cur.r.item.rarity].solid, color: RARITY_PALETTE[cur.r.item.rarity].ink } as CSSProperties}>
                {cur.r.kind === 'fragments' && !(cur.r.frag?.done && piece >= 1) ? t('Фрагмент') : RARITY_NAME_SHORT[cur.r.item.rarity]}
              </span>
              <b className="cst-name">{cur.r.item.name}</b>
              <Verdict s={cur} count={count} piece={piece} crumbled={crumbled} />
              {view === 'show' && extra ? <span className="cst-extra">{extra(cur.r, cur.at)}</span> : null}
            </>
          ) : (
            <>
              <b className="cst-sum-n">+{Math.round((cur.r.amount ?? 0) * count).toLocaleString(intlTag())}</b>
              <span className="cst-note">{cur.r.kind === 'shards' ? shardWord(cur.r.amount ?? 0) : word(cur.r.amount ?? 0)}</span>
            </>
          )}
          <div className="cst-acts">{acts}</div>
        </div>
      ) : null}

      {labelled
        ? list.map((s, i) => {
            const spot = spots[i]
            if (!spot || (batch && !popped.has(i))) return null
            return (
              <span key={i} className={'cst-label' + (isMain(i) ? ' is-main' : '')} style={{ left: spot.x, top: spot.y, width: Math.min(isMain(i) ? 420 : 260, spot.w - 8), ['--rt' as string]: toneOf(s.r) } as CSSProperties} onClick={(e) => e.stopPropagation()}>
                {s.r.item ? <b>{s.r.item.name}</b> : <Coins kind={s.r.kind === 'rubies' ? 'rubies' : 'shards'} n={s.r.amount ?? 0} size={batch ? 18 : 28} />}
                {view === 'sum' ? <Verdict s={s} small /> : null}
                {view === 'sum' && extra ? extra(s.r, s.at) : null}
              </span>
            )
          })
        : null}
      {flat && view === 'sum' ? (
        <div className={'cst-cards' + (batch ? ' is-many' : '')}>
          {(row ?? list.map((_, i) => ({ i, main: false }))).map(({ i, main }) => {
            const s = list[i]!
            return (
              <span key={i} className={'cst-card' + (main ? ' is-main' : '')}>
                <Prize r={s.r} />
                {s.r.item ? <b>{s.r.item.name}</b> : <Coins kind={s.r.kind === 'rubies' ? 'rubies' : 'shards'} n={s.r.amount ?? 0} size={batch ? 18 : 28} />}
                <Verdict s={s} small />
                {extra ? extra(s.r, s.at) : null}
              </span>
            )
          })}
        </div>
      ) : null}

      {view === 'sum' ? (
        <div className="cst-foot" onClick={(e) => e.stopPropagation()}>
          {totals ? (
            <span className="cst-totals">
              {totals.rubies ? <Coins kind="rubies" n={totals.rubies} /> : null}
              {totals.shards ? <Coins kind="shards" n={totals.shards} /> : null}
            </span>
          ) : null}
          <div className="cst-acts">
            {acts}
            {fan?.length && more && !batch ? (
              <span className="cst-minifan" aria-hidden="true">
                {fan.slice(0, 3).map((it) => (
                  <span key={it.code} className="cst-mf">
                    <ItemCardArt item={it} />
                  </span>
                ))}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
      {view === 'play' ? (
        <button className="cst-skip" onClick={(e) => (e.stopPropagation(), tap())}>
          {t('Пропустить')}
        </button>
      ) : null}
    </div>,
    document.body,
  )
}

const sumOf = (list: Shown[]) => ({
  rubies: list.reduce((n, { r }) => n + (r.kind === 'rubies' && !r.item ? r.amount ?? 0 : 0), 0),
  shards: list.reduce((n, { r, back }) => n + (r.kind === 'shards' && !r.item ? r.amount ?? 0 : 0) + (back ?? 0), 0),
})

export default CaseStage
