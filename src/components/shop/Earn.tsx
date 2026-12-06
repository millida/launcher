import { useState, type CSSProperties, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { Rays } from '../reward/RewardReveal'
import { Ruby } from '../Ruby'
import { RARITY_NAMES, type Achievement, type EconomyProgress, type FragmentCard, type ItemRef, type WeeklyParcel, type Workshop } from '../../lib/rubies'
import { bestCols, gridCols, Head, ItemArt, Shard, Timer, toneStyle } from './parts'
import { FragBar, RarityFx, RarityPlate } from './rarityUi'
import { shownReward } from './rewardShown'
import type { WeeklyPath } from './weekly'
import { wearNow } from '../../state/wearIntent'
import { openSheet } from './BuySheet'
import { ItemStage } from './Today'
import { intlTag, t, useT } from '../../i18n'

const num = (n: number) => n.toLocaleString(intlTag())
/** Часы с одной цифрой после запятой: «1,6». */
const hrs = (n: number) => (Math.floor(n * 10) / 10).toLocaleString(intlTag())

/** Прогресс достижения события: у часов и минут — единица («12/31 ч»), остальное — штуки («6/10»), их называет условие. */
const ACH_UNIT: Record<string, '{n} ч' | '{n} мин'> = { ny_frost: '{n} ч', ny_voice: '{n} мин' }
function achProgress(a: Achievement, t: ReturnType<typeof useT>): string {
  const unit = ACH_UNIT[a.code]
  const got = hrs(a.progress ?? 0)
  return unit === '{n} ч' ? got + '/' + t('{n} ч', { n: a.target ?? 0 }) : unit === '{n} мин' ? got + '/' + t('{n} мин', { n: a.target ?? 0 }) : got + '/' + a.target
}

/** Что сделать для задания недели или достижения события: строка подсказки у значка «i». */
function taskHint(code: string, t: ReturnType<typeof useT>): string | undefined {
  switch (code) {
    case 'hours':
      return t('Играй через лаунчер: час — звезда')
    case 'friend':
      return t('Сыграй на одном сервере с другом')
    case 'server':
      return t('Зайди на сервер, где ещё не играл')
    case 'look':
      return t('Надень 3 зимние вещи')
    case 'logins':
      return t('Заходи и забирай подарок дня')
    case 'call':
      return t('Позвони другу из лаунчера')
    case 'ny_first_snow':
      return t('Сыграй 1 декабря')
    case 'ny_fashion':
      return t('Надень 5 зимних вещей')
    case 'ny_voice':
      return t('Поговори с друзьями в голосе 30 минут')
    case 'ny_company':
      return t('Сыграй на одном сервере с 3 друзьями')
    case 'ny_hosting':
      return t('Сыграй с другом на своём сервере Millida Hosting')
    case 'ny_frost':
      return t('Наиграй 31 час в декабре')
    case 'ny_chimes':
      return t('Будь в игре в полночь 1 января')
    case 'ny_collector':
      return t('Собери 10 зимних вещей')
    case 'ny_every_day':
      return t('Забирай подарок дня 31 день')
    default:
      return undefined
  }
}

/** Колонки сетки заданий: ряды полные — 4 строки по 4 или по 2, 6 и 9 — по 3. */
const taskCols = (n: number): CSSProperties => ({
  ['--tc' as string]: bestCols(n, 4, 2),
  ['--tc-m' as string]: n % 2 === 0 ? 2 : bestCols(n, 3, 2),
})

/**
 * Строка задания недели и достижения события: одна раскладка на оба блока,
 * чтобы строки в сетке были одной высоты. Полоса есть всегда, у выполненного — полная.
 */
function TaskRow({
  done,
  icon,
  title,
  hint,
  status,
  pct,
  count,
  reward,
}: {
  done: boolean
  icon: string
  title: string
  hint?: string
  status?: string
  pct: number
  count: string
  reward: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const shown = open && !!hint
  const toggle = () => setOpen((v) => !v)
  return (
    <div
      className={'sh-ach-row sh-task' + (done ? ' done' : '') + (hint ? ' has-hint' : '') + (shown ? ' open' : '')}
      role={hint ? 'button' : undefined}
      tabIndex={hint ? 0 : undefined}
      aria-expanded={hint ? shown : undefined}
      onClick={hint ? toggle : undefined}
      onKeyDown={
        hint
          ? (e) => {
              if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
              e.preventDefault()
              toggle()
            }
          : undefined
      }
    >
      <span className="sh-ach-mark">
        <Icon id={done ? 'i-check' : icon} />
      </span>
      <span className="sh-task-body">
        <span className="sh-task-top">
          <b>{title}</b>
          {hint ? <Icon id="i-info" className="icon sh-task-i" /> : null}
          {count ? <span className="sh-ach-n">{count}</span> : null}
        </span>
        <span className="sh-task-line">
          {shown ? (
            <small className="sh-task-note">{hint}</small>
          ) : status ? (
            <small className="sh-task-note">{status}</small>
          ) : (
            <span className="sh-ach-bar">
              <i style={{ width: (done ? 100 : Math.min(100, pct)) + '%' }} />
            </span>
          )}
        </span>
      </span>
      <span className="sh-task-rw">{reward}</span>
    </div>
  )
}

/**
 * Вещь награды: нажатие открывает то же окно, что у вещи витрины — модель на игроке, «Надеть» или
 * «Примерить». Без превью (модель ещё рисуется) показывать нечего.
 */
function TryArt({ item, owned, className, children }: { item: ItemRef; owned?: boolean; className: string; children: ReactNode }) {
  const t = useT()
  if (!item.preview) return <span className={className} style={toneStyle(item)} data-tip={item.name}>{children}</span>
  return (
    <button
      type="button"
      className={className + ' sh-try'}
      style={toneStyle(item)}
      data-tip={item.name}
      aria-label={item.name}
      data-track="reward_item_preview"
      onClick={(e) => {
        e.stopPropagation()
        openSheet({
          kind: 'reward_item',
          name: item.name,
          art: <ItemStage item={item} />,
          confirm: owned ? t('Надеть') : t('Примерить'),
          run: async () => {
            wearNow([{ code: item.code, variant: item.variant }])
            return null
          },
        })
      }}
    >
      {children}
    </button>
  )
}

/** Прокрутить ленту к блоку по id. */
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

/** Откуда берутся осколки — значком и словом, клик ведёт к источнику. */
const SOURCES: { icon: string; label: string; to: string }[] = [
  { icon: 'i-clock', get label() { return t('За игру') }, to: 'shop-weekly' },
  { icon: 'i-star', get label() { return t('Задания недели') }, to: 'shop-weekly' },
  { icon: 'i-gift', get label() { return t('Бонус дня') }, to: 'shop-pass' },
]

/**
 * Обмен осколков (бывшая «Мастерская»; правка владельца 24.09.2026: «непонятно,
 * как работает, откуда осколки, в чём суть»). Суть — без абзацев, картинкой:
 * осколок → стрелка → вещь, полоса до ближайшей вещи и строка источников
 * значками. Ниже — ровная сетка вещей. 12 вещей за осколки (модель
 * предметов v2: до редкой, эпических и выше нет), ротация 1-го числа;
 * потолок копилки 1 500, дневной лимит из сундуков и подарка — 100.
 * Под сеткой — начатые вещи: фрагменты из сундуков, «7/20».
 */
export function WorkshopBlock({
  data,
  busy,
  onCraft,
  onTopUp,
  weekly = true,
}: {
  data: Workshop
  busy: string
  onCraft: (w: { item: ItemRef; cost: number }) => void
  /** «Докупить фрагменты» у начатой вещи. */
  onTopUp: (f: FragmentCard & { topUp: number }) => void
  /** Блок «Задания недели» на экране: без него кнопки-источники к нему не ведут. */
  weekly?: boolean
}) {
  const t = useT()
  const full = data.shards >= data.cap
  const open = data.workshop.items.filter((w) => !w.owned)
  // Цель — самая дешёвая вещь, на которую ещё не хватает; хватает на всё — самая дорогая.
  const goal =
    [...open].filter((w) => w.cost > data.shards).sort((a, b) => a.cost - b.cost)[0] ??
    [...open].sort((a, b) => b.cost - a.cost)[0] ??
    null
  const items = data.workshop.items
  return (
    <div className="card sh-block sh-work" id="shop-work" data-section="workshop">
      <Head title={t('Осколки')}>
        <Timer to={data.workshop.rotatesAt} label={t('Новые через')} />
      </Head>
      <div className="sh-work-how">
        <span className="sh-work-eq" aria-label={t('Осколки меняются на фрагменты вещей')}>
          <span className="sh-work-coin">
            <Shard size={42} />
          </span>
          <Icon id="i-arrow-r" />
          {goal ? <ItemArt item={goal.item} size="sm" /> : <Icon id="i-shirt" />}
        </span>
        <span className="sh-work-bal">
          <span className="sh-work-num" data-tip={full ? t('Потолок {n}: трать, чтобы копить дальше', { n: num(data.cap) }) : undefined}>
            <Shard size={20} />
            <b>{num(data.shards)}</b>
            {goal && goal.cost > data.shards ? <span>/ {num(goal.cost)}</span> : null}
            {full ? <span className="sh-meter-cap full">{t('потолок')}</span> : null}
          </span>
          <span className="sh-meter-bar">
            <i style={{ width: Math.min(100, goal ? (data.shards / goal.cost) * 100 : 100) + '%' }} />
          </span>
          {goal ? <span className="sh-work-goal">{goal.item.name}</span> : null}
          {data.today ? (
            <span
              className={'sh-work-today' + (data.today.earned >= data.today.limit ? ' full' : '')}
              data-tip={t('Из сундуков, подарка и фрагментов — не больше в сутки')}
            >
              {t('Сегодня')} <b>{num(Math.min(data.today.earned, data.today.limit))}</b>/{num(data.today.limit)}
            </span>
          ) : null}
        </span>
        <span className="sh-work-src">
          {SOURCES.filter((s) => weekly || s.to !== 'shop-weekly').map((s) => (
            <button key={s.label} className="sh-src" data-track={'workshop_src_' + s.to} onClick={() => scrollTo(s.to)}>
              <Icon id={s.icon} />
              {s.label}
            </button>
          ))}
        </span>
      </div>
      <div className="sh-grid is-fit" style={gridCols(items.length)}>
        {items.map((w) => {
          const short = w.cost - data.shards
          return (
            <div key={w.item.code} className={'sh-card' + (w.owned ? ' is-owned' : '')} style={toneStyle(w.item)} data-rar={w.item.rarity}>
              <RarityFx />
              <ItemArt item={w.item} />
              <b className="sh-card-name">{w.item.name}</b>
              <span className="sh-card-meta">
                <RarityPlate rarity={w.item.rarity} small />
              </span>
              <span className="sh-card-foot">
                <span className="sh-pr">
                  <Shard size={15} />
                  <b>{num(w.cost)}</b>
                </span>
                {w.owned ? (
                  <span className="sh-owned sm">
                    <Icon id="i-check" />
                    {t('Есть')}
                  </span>
                ) : (
                  <button
                    className={'btn sm ' + (short > 0 ? 'secondary' : 'primary')}
                    disabled={short > 0 || busy === w.item.code}
                    data-track="craft"
                    data-kind="item"
                    data-id={w.item.code}
                    onClick={() => onCraft(w)}
                  >
                    {short > 0 ? t('Ещё {n}', { n: num(short) }) : t('Обменять')}
                  </button>
                )}
              </span>
            </div>
          )
        })}
      </div>
      {data.fragments && data.fragments.length ? <Collecting list={data.fragments} busy={busy} onTopUp={onTopUp} /> : null}
    </div>
  )
}

/**
 * Начатые вещи: фрагменты из сундуков, посылки, обмена и наград копятся в
 * вещь («7/20»), но бесплатно не собирают её — последний шаг «Докупить».
 */
function Collecting({
  list,
  busy,
  onTopUp,
}: {
  list: FragmentCard[]
  busy: string
  onTopUp: (f: FragmentCard & { topUp: number }) => void
}) {
  const t = useT()
  return (
    <div className="sh-collect" data-section="fragments">
      <h3 className="sh-collect-h">{t('Собираются')}</h3>
      <div className="sh-grid is-fit" style={gridCols(list.length)}>
        {list.map((f) => (
          <div key={f.item.code} className="sh-card is-show" style={toneStyle(f.item)} data-rar={f.item.rarity}>
            <RarityFx />
            <ItemArt item={f.item} />
            <b className="sh-card-name">{f.item.name}</b>
            <span className="sh-card-meta">
              <FragBar have={f.have} need={f.need} rarity={f.item.rarity} />
            </span>
            {f.topUp && f.buyable !== false ? (
              <span className="sh-card-foot">
                <button
                  className="btn sm primary"
                  disabled={busy === f.item.code}
                  data-track="fragments_topup"
                  data-kind="item"
                  data-id={f.item.code}
                  onClick={() => onTopUp({ ...f, topUp: f.topUp as number })}
                >
                  {t('Докупить')}
                  <span className="sh-pr">
                    <Ruby size={15} />
                    <b>{num(f.topUp)}</b>
                  </span>
                </button>
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Посылка недели (как в CS2): три часа игры за неделю открывают фрагменты одной
 * вещи на выбор из трёх (не выше редкой) — половину нужного, остаток докупается.
 * Часы — только подтверждённые сервером. Забрал — «Забрана» и таймер до новой.
 */
export function ParcelBlock({ data, busy, onClaim }: { data: WeeklyParcel; busy: string; onClaim: (item: ItemRef) => void }) {
  const t = useT()
  const [pick, setPick] = useState('')
  const claimed = !!data.claimedAt
  const choices = data.ready && !claimed && data.choices?.length ? data.choices : null
  const have = Math.min(data.hours, data.need)
  const pct = Math.min(100, (have / data.need) * 100)
  const left = Math.max(0, data.need - data.hours)
  const chosen = choices?.find((c) => c.code === pick) ?? null
  return (
    <div className={'card sh-block sh-weekly' + (choices ? ' is-ready' : '') + (claimed ? ' is-claimed' : '')} id="shop-weekly" data-section="weekly">
      <Head title={t('Посылка недели')}>
        <Timer to={data.resetsAt} label={claimed ? t('Новая через') : t('Сгорит через')} />
      </Head>
      <div className="sh-meter sh-parcel-meter">
        <Icon id="i-clock" />
        <b>
          {t('{have}/{need} ч', { have: hrs(have), need: data.need })}
        </b>
        <span className="sh-meter-bar">
          <i style={{ width: pct + '%' }} />
        </span>
        {claimed ? (
          <span className="sh-owned">
            <Icon id="i-check" />
            {t('Забрана')}
          </span>
        ) : choices ? null : (
          <span className="sh-meter-cap">{t('Ещё {n} ч в игре', { n: hrs(left) })}</span>
        )}
      </div>
      {choices ? (
        <>
          <div className="sh-pick3" role="radiogroup" aria-label={t('Фрагменты какой вещи забрать')}>
            {choices.map((it) => (
              <button
                key={it.code}
                className={'sh-pick' + (pick === it.code ? ' on' : '')}
                style={toneStyle(it)}
                role="radio"
                aria-checked={pick === it.code}
                data-track="weekly_pick"
                data-kind="item"
                data-id={it.code}
                onClick={() => setPick(it.code)}
              >
                <ItemArt item={it} size="lg" />
                <b className="sh-card-name">{it.name}</b>
                <span className="sh-card-meta">
                  <RarityPlate rarity={it.rarity} small />
                </span>
                <span className="sh-pick-mark">
                  <Icon id="i-check" />
                </span>
              </button>
            ))}
          </div>
          <div className="sh-pick-foot">
            <button
              className="btn md primary"
              disabled={!chosen || busy === 'weekly'}
              data-track="weekly_claim"
              onClick={() => chosen && onClaim(chosen)}
            >
              {chosen ? t('Забрать фрагменты') : t('Выбери одну')}
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}

/**
 * Задания недели (недельный путь). Правки владельца 24.09.2026:
 * «вещь недели выглядит скромно — не хочется собрать» и «задания — непонятно,
 * за что даём». Теперь: вещь недели — герой-карточка во всю ширину (лучи,
 * покачивание, свечение редкости, звёзды «7/10 ★»); строка-суть
 * «Задания → ★ → награды»; над каждой отметкой дорожки — что она даёт
 * (осколки, последняя — вещь недели); у задания — сколько звёзд за него.
 * Ступени 3 и 6 — осколки. С 7 звёзд недостающее можно докупить рубинами.
 */
export function WeeklyPathBlock({
  data,
  busy,
  onClaim,
  onBoost,
  onGold,
}: {
  data: WeeklyPath
  busy: string
  onClaim: (at: number) => void
  onBoost: (stars: number) => void
  onGold?: (item: ItemRef) => void
}) {
  const t = useT()
  const workshop = data.theme === 'workshop'
  const prizeStep = data.steps.find((s) => s.reward.kind === 'ITEM')
  const done = data.stars >= data.need
  const owned = !!prizeStep?.claimed
  const stepAt = new Map(data.steps.map((s) => [s.at, s]))
  const pct = Math.min(100, (data.stars / data.need) * 100)
  return (
    <div className={'card sh-block sh-wp' + (done && !owned ? ' is-ready' : '')} id="shop-weekly">
      <Head title={workshop ? t('Мастерская Деда Мороза') : t('Задания недели')}>
        <Timer to={data.resetsAt} label={t('Новые через')} />
      </Head>
      {data.gold?.choices.length && onGold ? (
        <div className="sh-wp-gold">
          <b>{t('Все вещи Мастерской собраны: золотая расцветка одной из них')}</b>
          <span className="sh-wp-gold-list">
            {data.gold.choices.map((it) => (
              <button key={it.code} className="sh-pick" style={toneStyle(it)} disabled={busy === 'weekly-gold'} data-track="weekly_gold" data-id={it.code} onClick={() => onGold(it)}>
                <ItemArt item={it} size="md" />
                <b className="sh-card-name">{it.name}</b>
              </button>
            ))}
          </span>
        </div>
      ) : null}

      <div
        className={'sh-wp-hero' + (done && !owned ? ' is-ready' : '') + (owned ? ' is-owned' : '')}
        style={{ ...toneStyle(data.prize), ['--rw-tone' as string]: 'var(--sh-tone)' } as CSSProperties}
        data-rar={data.prize.rarity}
      >
        <span className="sh-wp-stage">
          {!owned ? <Rays className="sh-wp-rays" /> : null}
          <TryArt item={data.prize} owned={owned} className="sh-wp-float">
            <ItemArt item={data.prize} size="lg" />
          </TryArt>
        </span>
        <span className="sh-wp-info">
          <span className="sh-kicker">{t('Вещь недели')}</span>
          <b className="sh-feat-name">{data.prize.name}</b>
          <span className="sh-card-meta">
            <i>{RARITY_NAMES[data.prize.rarity]}</i>
            <span>
              {t('в магазине')} <s>{num(data.prizePrice)}</s>
            </span>
          </span>
          <span className="sh-wp-goal">
            <span className="sh-wp-bar">
              <i style={{ width: pct + '%' }} />
            </span>
            <b className="sh-wp-count">
              {data.stars}/{data.need}
              <Icon id="i-star" />
              <span>{t('— твоя')}</span>
            </b>
          </span>
          {owned ? (
            <span className="sh-owned md">
              <Icon id="i-check" />
              {t('Твоя')}
            </span>
          ) : done ? (
            <button className="btn md primary" disabled={busy === 'weekly'} data-track="weekly_claim" onClick={() => prizeStep && onClaim(prizeStep.at)}>
              {t('Забрать')}
            </button>
          ) : data.boost?.available ? (
            <button className="btn md secondary sh-wp-boost" disabled={busy === 'weekly-boost'} data-track="weekly_boost" onClick={() => onBoost(data.boost!.missing)}>
              {t('Докупить {n}', { n: data.boost.missing })}
              <Icon id="i-star" />
              <span className="sh-pr">
                <Ruby size={15} />
                <b>{num(data.boost.price)}</b>
              </span>
            </button>
          ) : null}
        </span>
      </div>

      <div className="sh-wp-sum" aria-label={t('Задания дают звёзды, звёзды открывают награды')}>
        <span>
          <Icon id="i-check" />
          {t('Задания')}
        </span>
        <Icon id="i-arrow-r" />
        <span className="star">
          <Icon id="i-star" />
        </span>
        <Icon id="i-arrow-r" />
        <span>
          <Shard size={16} />
          <ItemArt item={data.prize} size="sm" />
          {t('Награды')}
        </span>
      </div>

      <div
        className="sh-wp-track"
        role="img"
        aria-label={t('Звёзд: {n} из {need}', { n: data.stars, need: data.need })}
        style={{ ['--wp-n' as string]: data.need } as CSSProperties}
      >
        {Array.from({ length: data.need }, (_, i) => {
          const n = i + 1
          const step = stepAt.get(n)
          const got = n <= data.stars
          const rw = shownReward(step?.reward)
          return (
            <span key={n} className={'sh-wp-cell' + (got ? ' got' : '') + (step ? ' step' : '') + (n === data.need ? ' last' : '')}>
              <span className="sh-wp-over">
                {!rw ? null : rw.kind === 'ITEM' ? (
                  <TryArt item={rw.item} owned={step!.claimed} className={'sh-wp-prizemini' + (step!.claimed ? ' done' : '')}>
                    <ItemArt item={rw.item} size="sm" />
                  </TryArt>
                ) : step!.claimed ? (
                  <span className="sh-wp-gift done" data-tip={t('Забрано')}>
                    <Shard size={16} />+{rw.amount}
                    <Icon id="i-check" />
                  </span>
                ) : got ? (
                  <button className="sh-wp-gift ready" disabled={busy === 'weekly'} data-track="weekly_claim_step" onClick={() => onClaim(step!.at)}>
                    <Shard size={16} />+{rw.amount}
                  </button>
                ) : (
                  <span className="sh-wp-gift">
                    <Shard size={16} />+{rw.amount}
                  </span>
                )}
              </span>
              <span className="sh-wp-seg" />
              <small>{n}</small>
            </span>
          )
        })}
      </div>

      <div className="sh-wp-tasks" style={taskCols(data.tasks.length)}>
        {data.tasks.map((task) => {
          const full = task.earned >= task.stars
          return (
            <TaskRow
              key={task.code}
              done={full}
              icon="i-star"
              title={task.title}
              hint={taskHint(task.code, t)}
              pct={task.target ? (task.progress / task.target) * 100 : 0}
              count={full ? '' : hrs(task.progress) + '/' + task.target + (task.unit ? ' ' + task.unit : '')}
              reward={
                <span className={'sh-wp-stars' + (full ? ' done' : '')} data-tip={task.earned > 0 && !full ? t('Уже {n}', { n: task.earned }) : undefined}>
                  +{task.stars}
                  <Icon id="i-star" />
                </span>
              }
            />
          )
        })}
      </div>
      <div className="sh-wp-foot">
        <span className={'sh-tag' + (data.plus ? ' on' : '')}>
          <Icon id="i-crown" />
          {data.plus ? t('PLUS: часы ×{n}', { n: data.plusHoursBoost }) : t('С PLUS часы ×{n}', { n: data.plusHoursBoost })}
        </span>
      </div>
    </div>
  )
}

/** Позиция на шкале часов: логарифм, иначе 10 и 25 ч слиплись бы у левого края. */
const at = (h: number, max: number) => (Math.log10(Math.max(1, h)) / Math.log10(max)) * 100

/**
 * «Плащи за часы» (8 плащей, как Starr Road): порог часов даёт половину
 * фрагментов плаща, остаток докупается в «Собираются» (26.09.2026).
 */
export function PathBlock({ data }: { data: EconomyProgress }) {
  const t = useT()
  const steps = data.hourItems
  const max = steps[steps.length - 1]?.hours ?? 2000
  const min = steps[0]?.hours ?? 10
  // Шкала от первой ступени: всё, что меньше, — у левого края.
  const pos = (h: number) => Math.max(0, ((at(h, max) - at(min, max)) / (100 - at(min, max))) * 100)
  // A passed step pays half of the fragments and stays unowned, so counting from
  // the first unowned step sent «До следующего» below zero.
  const nextHours = steps.find((s) => s.hours > data.hours)

  return (
    <>
      <div className="card sh-block sh-path" id="shop-hours" data-section="hours_path">
        <Head title={t('Плащи')}>
          <span className="sh-tag">
            <Icon id="i-clock" />
            {t('Половина — за часы')}
          </span>
        </Head>
        <div className="sh-meter">
          <Icon id="i-clock" />
          <b>{t('{n} ч в игре', { n: num(Math.floor(data.hours)) })}</b>
          {nextHours ? <span className="sh-meter-cap">{t('До следующего {n} ч', { n: num(Math.ceil(nextHours.hours - data.hours)) })}</span> : null}
        </div>
        <div className="sh-road">
          <span className="sh-road-line">
            <i style={{ width: pos(data.hours) + '%' }} />
          </span>
          {steps.map((s) => (
            <span
              key={s.hours}
              className={'sh-road-step' + (s.owned ? ' got' : '') + (s === nextHours ? ' next' : '')}
              style={{ left: pos(s.hours) + '%', ...toneStyle(s.item) } as CSSProperties}
              data-tip={s.fragments ? s.item.name + ' · ' + s.fragments.have + '/' + s.fragments.need : s.item.name}
            >
              <ItemArt item={s.item} size="sm" />
              <b>{t('{n} ч', { n: num(s.hours) })}</b>
              {s.owned ? (
                <span className="sh-road-mark">
                  <Icon id="i-check" />
                </span>
              ) : null}
            </span>
          ))}
        </div>
      </div>

    </>
  )
}

/** День по Москве: «14 декабря». */
const mskDay = (iso: string) => new Date(iso).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })

/**
 * Достижения события (новогодние, 01.12–10.01): условие, прогресс и награда —
 * осколки или вещь. Награду выдаёт служба сама; если модель вещи ещё рисуется,
 * засчитанное ждёт дня готовности (`rewardAt`).
 */
export function EventAchievements({ list }: { list: Achievement[] }) {
  const t = useT()
  const ends = list.map((a) => a.endsAt).filter((x): x is string => !!x).sort()[0]
  const done = list.filter((a) => a.done).length
  return (
    <section className="sv-sec" data-section="event_achievements">
      <div className="card sh-block sh-evach">
        <Head title={t('Новогодние достижения')}>
          <span className="sh-tag">
            {done}/{list.length}
          </span>
          {ends ? <Timer to={ends} label={t('До конца')} /> : null}
        </Head>
        <div className="sh-wp-tasks" style={taskCols(list.length)}>
          {list.map((a) => {
            const r = shownReward(a.reward)
            const pct = a.target ? Math.min(100, ((a.progress ?? 0) / a.target) * 100) : a.done ? 100 : 0
            const later = a.done && a.rewardAt && Date.parse(a.rewardAt) > Date.now()
            return (
              <TaskRow
                key={a.code}
                done={a.done}
                icon="i-trophy"
                title={a.title}
                hint={taskHint(a.code, t)}
                status={later ? t('Награда придёт {date}', { date: mskDay(a.rewardAt!) }) : undefined}
                pct={pct}
                count={!a.done && a.target ? achProgress(a, t) : ''}
                reward={
                  r?.kind === 'ITEM' ? (
                    <TryArt item={r.item} owned={a.done && !later} className="sh-evach-item">
                      <ItemArt item={r.item} size="sm" />
                    </TryArt>
                  ) : r?.kind === 'SHARDS' ? (
                    <span className="sh-wp-stars">
                      <Shard size={16} />+{r.amount}
                    </span>
                  ) : null
                }
              />
            )
          })}
        </div>
      </div>
    </section>
  )
}
