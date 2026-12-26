import { visibleQuests } from './quests'
import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { intlTag, useT } from '../../i18n'
import { liveInterval } from '../../lib/liveInterval'
import type { Panel, Quest } from './types'
import './tasks.css'

type Copy = ReturnType<typeof useT>
type Text = (t: Copy) => string
type QuestCopy = { icon: string; label: Text; condition?: Text }

const questCopy: Readonly<Partial<Record<string, QuestCopy>>> = {
  hour: { icon: 'clock', label: (t: Copy) => t('cup|Играть 1 час') },
  three: { icon: 'clock', label: (t: Copy) => t('cup|Играть 3 часа') },
  five: { icon: 'clock', label: (t: Copy) => t('cup|Играть 5 часов') },
  chest: { icon: 'chest', label: (t: Copy) => t('cup|Открыть сундук'), condition: (t: Copy) => t('cup|Только бесплатные сундуки за часы игры') },
  friend: { icon: 'users', label: (t: Copy) => t('cup|Играть с другом 30 минут'), condition: (t: Copy) => t('cup|На одном сервере или в одной комнате') },

  'week-days-three': { icon: 'moon', label: (t: Copy) => t('cup|Играть в 3 разных дня'), condition: (t: Copy) => t('cup|От 30 минут в каждый день') },
  'week-days-five': { icon: 'moon', label: (t: Copy) => t('cup|Играть в 5 разных дней'), condition: (t: Copy) => t('cup|От 30 минут в каждый день') },
  'week-dailies': { icon: 'book', label: (t: Copy) => t('cup|Выполнить 5 ежедневных заданий') },
  'week-hours': { icon: 'clock', label: (t: Copy) => t('cup|Наиграть 10 часов суммарно') },
  'week-friends': { icon: 'users', label: (t: Copy) => t('cup|Играть с другом в 2 разных дня') },
  'week-chests': { icon: 'chest', label: (t: Copy) => t('cup|Открыть 5 бесплатных сундуков'), condition: (t: Copy) => t('cup|Сундуки за игровое время') },
  'week-servers': { icon: 'server', label: (t: Copy) => t('cup|Играть на 3 разных серверах') },
  'week-builds': { icon: 'blocks', label: (t: Copy) => t('cup|Играть в 2 разных сборках') },

  banner: { icon: 'flag', label: (t: Copy) => t('cup|Первокурсник'), condition: (t: Copy) => t('cup|Набрать 10 очков') },
  'season-days-ten': { icon: 'book', label: (t: Copy) => t('cup|Прилежный ученик'), condition: (t: Copy) => t('cup|Играть в 10 разных днях') },
  'season-days-twenty': { icon: 'star', label: (t: Copy) => t('cup|Староста'), condition: (t: Copy) => t('cup|Играть в 20 разных днях') },
  'season-dailies': { icon: 'sparkle', label: (t: Copy) => t('cup|Мастер заклинаний'), condition: (t: Copy) => t('cup|Выполнить 20 ежедневных заданий') },
  'season-rounds': { icon: 'shield', label: (t: Copy) => t('cup|Верность факультету'), condition: (t: Copy) => t('cup|Внести вклад во все 4 раунда') },
  'season-servers': { icon: 'map', label: (t: Copy) => t('cup|Исследователь миров'), condition: (t: Copy) => t('cup|Играть на 10 разных серверах') },
  'season-friends': { icon: 'users', label: (t: Copy) => t('cup|Душа компании'), condition: (t: Copy) => t('cup|Играть с друзьями в 5 разных днях') },

  'own-build': { icon: 'blocks', label: (t: Copy) => t('cup|Своя сборка'), condition: (t: Copy) => t('cup|Создать и успешно запустить сборку') },
  'install-mod': { icon: 'box', label: (t: Copy) => t('cup|Новый мод'), condition: (t: Copy) => t('cup|Установить мод и поиграть с ним') },
  'catalog-build': { icon: 'book', label: (t: Copy) => t('cup|Сборка из каталога'), condition: (t: Copy) => t('cup|Успешно запустить готовую сборку') },
  'install-shader': { icon: 'sparkle', label: (t: Copy) => t('cup|Новый шейдер'), condition: (t: Copy) => t('cup|Установить шейдер и запустить ту же сборку') },
  'new-world': { icon: 'map', label: (t: Copy) => t('cup|Новый мир'), condition: (t: Copy) => t('cup|Создать игровой мир') },
  'add-friend': { icon: 'users', label: (t: Copy) => t('cup|Новый друг'), condition: (t: Copy) => t('cup|Взаимно добавить друга') },
  'friend-room': { icon: 'hosting', label: (t: Copy) => t('cup|Игра в комнате'), condition: (t: Copy) => t('cup|Сыграть с другом в одной комнате') },
  'rating-server': { icon: 'server', label: (t: Copy) => t('cup|Сервер из Millida Rating'), condition: (t: Copy) => t('cup|Сыграть на сервере из рейтинга') },
  'save-outfit': { icon: 'shirt', label: (t: Copy) => t('cup|Свой образ'), condition: (t: Copy) => t('cup|Создать и сохранить новый образ') },
}

function questLabel(t: Copy, task: Quest): string {
  if (task.minutes && ['hour', 'three', 'five', 'week-hours'].includes(task.id)) {
    const standard = { hour: 60, three: 180, five: 300, 'week-hours': 600 }
    if (task.target !== standard[task.id as keyof typeof standard]) {
      return t('Играть {title}', { title: duration(t, new Intl.NumberFormat(intlTag()), task.target) })
    }
  }
  const entry = questCopy[task.id]
  return entry ? entry.label(t) : t('cup|Задание')
}

export function useQuestLabel(): (task: Quest) => string {
  const t = useT()
  return (task) => questLabel(t, task)
}

const groups: readonly Quest['group'][] = ['daily', 'weekly', 'season', 'launcher']
const groupPeriods: Record<Quest['group'], readonly Quest['period'][]> = {
  daily: ['day'], weekly: ['round'], season: ['season'], launcher: ['round', 'season'],
}

function useServerNow(now: number, active: boolean): number {
  const [sample, setSample] = useState({ now, elapsed: 0 })
  useEffect(() => {
    if (!active) return
    const start = performance.now()
    setSample({ now, elapsed: 0 })
    return liveInterval(() => setSample({ now, elapsed: performance.now() - start }), 15_000)
  }, [now, active])
  return active && sample.now === now ? now + sample.elapsed : now
}

function duration(t: Copy, number: Intl.NumberFormat, minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = Math.floor(minutes % 60)
  const hourText = t('cup|{n} ч', { n: number.format(hours) })
  const minuteText = t('cup|{n} мин', { n: number.format(rest) })
  return hours ? (rest ? `${hourText} ${minuteText}` : hourText) : minuteText
}

export function Tasks({ data, go }: Panel) {
  const t = useT()
  const [group, setGroup] = useState<Quest['group']>('daily')
  const now = useServerNow(data.now, !data.finished)
  const finished = data.finished || now >= data.seasonEnd
  const groupLabels: Record<Quest['group'], string> = {
    daily: t('cup|Ежедневные'),
    weekly: t('cup|Еженедельные'),
    season: t('cup|На весь сезон'),
    launcher: t('cup|В лаунчере'),
  }
  const periodLabels: Record<Quest['period'], string> = {
    day: t('cup|Раз в сутки'),
    round: t('cup|Раз за раунд'),
    season: t('cup|Раз за сезон'),
  }
  const deadlineLabels: Record<Quest['period'], string> = {
    day: t('cup|Сброс суток'),
    round: t('cup|Конец раунда'),
    season: t('cup|Конец сезона'),
  }
  const deadlines = { day: data.reset, round: data.ends, season: data.seasonEnd }
  const number = new Intl.NumberFormat(intlTag())
  const date = new Intl.DateTimeFormat(intlTag(), {
    timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const visible = visibleQuests(data.tasks).filter((task) => task.group === group && (import.meta.env.DEV || task.group !== 'launcher' || !task.pending))

  return (
    <section className="cup-quest" aria-label={t('cup|Задания')}>
      <header className="cup-quest-header">
        <h2>{t('cup|Журнал заданий')}</h2>
        <button type="button" className="btn secondary cup-quest-rules" onClick={() => go('rules')}>
          {t('cup|Правила')}
        </button>
      </header>
      <div className="cup-quest-filters" role="group" aria-label={t('cup|Категории заданий')}>
        {groups.map((item) => (
          <button key={item} type="button" className="btn secondary cup-quest-filter" aria-pressed={group === item} onClick={() => setGroup(item)}>
            {groupLabels[item]}
          </button>
        ))}
      </div>
      <div className="cup-quest-deadlines">
        {(finished ? groupPeriods.season : groupPeriods[group]).map((period) => {
          const end = deadlines[period]
          const remaining = Math.ceil((end - now) / 60_000)
          const left = remaining >= 1440
            ? t('cup|{n} д', { n: number.format(Math.floor(remaining / 1440)) })
            : duration(t, number, Math.max(0, remaining))
          return (
            <div key={period} className="cup-quest-deadline">
              <span>{deadlineLabels[period]}:</span>
              <time dateTime={new Date(end).toISOString()}>{date.format(end)} {t('cup|МСК')}</time>
              {!finished && remaining > 0 && <span className="cup-quest-countdown">{t('cup|Через {time}', { time: left })}</span>}
            </div>
          )
        })}
      </div>
      {visible.length ? (
        <ul className="cup-quest-list" aria-label={groupLabels[group]}>
          {visible.map((task) => (
            <QuestCard key={task.id} task={task} t={t} number={number} period={periodLabels[task.period]} expired={finished || now >= deadlines[task.period]} />
          ))}
        </ul>
      ) : (
        <div className="cup-card cup-quest-empty">
          <span aria-hidden="true"><Icon id="i-book" className="cup-quest-icon" flat /></span>
          <strong>{t('cup|Здесь пока нет заданий')}</strong>
        </div>
      )}
    </section>
  )
}

function QuestCard({ task, t, number, period, expired }: {
  task: Quest; t: Copy; number: Intl.NumberFormat; period: string; expired: boolean
}) {
  const label = questLabel(t, task)
  const entry = questCopy[task.id]
  const complete = !task.repeat && !task.pending && task.progress >= task.target
  const state = task.pending ? 'pending' : complete ? 'done' : expired ? 'ended' : task.progress > 0 ? 'active' : 'idle'
  const status = {
    pending: task.group === 'launcher'
      ? t('cup|Временно недоступно')
      : t('cup|Ожидает синхронизации'),
    done: t('cup|Выполнено'),
    ended: t('cup|Период завершён'),
    active: t('cup|В процессе'),
    idle: t('cup|Не начато'),
  }[state]
  const format = (value: number) => task.minutes ? duration(t, number, value) : number.format(value)
  const score = number.format(task.points)
  const reward = task.id === 'banner'
    ? t('cup|Баннер профиля')
    : task.repeat
      ? t('cup|+{n} за каждый', { n: score })
      : t('cup|+{n} б.', { n: score })
  const progress = task.repeat
    ? t('cup|Открыто сегодня: {n}', { n: number.format(task.progress) })
    : `${format(task.progress)} / ${format(task.target)}`

  return (
    <li className="cup-card cup-quest-card" data-state={state}>
      <span className="cup-quest-emblem" aria-hidden="true"><Icon id={'i-' + (entry?.icon ?? 'book')} className="cup-quest-icon" flat /></span>
      <div className="cup-quest-body">
        <div className="cup-quest-titleline">
          <h3>{label}</h3>
          <span className="cup-quest-reward">{reward}</span>
        </div>
        {entry?.condition && <p className="cup-quest-condition">{entry.condition(t)}</p>}
        <div className="cup-quest-progress">
          <span>{progress}</span>
          {!task.repeat && (
            <progress aria-label={label} aria-valuetext={progress} max={task.target} value={Math.min(task.progress, task.target)} />
          )}
        </div>
        <div className="cup-quest-meta">
          <span>{task.repeat ? t('cup|Каждое открытие') : period}</span>
          <span className="cup-quest-state">
            {complete && <span aria-hidden="true"><Icon id="i-check" className="cup-quest-check" flat /></span>}
            {status}
          </span>
        </div>
      </div>
    </li>
  )
}
