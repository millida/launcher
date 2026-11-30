import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Group, Row, Segs, Toggle } from '../SetKit'
import { apiErrorText } from '../../lib/apiError'
import { copyText } from '../../lib/clipboard'
import { loadEventClock, markShift, resetEventProgress, setEventClock, type EventClock } from '../../lib/eventClock'
import { FESTIVE_DATE_KEY, FESTIVE_FORCE_KEY } from '../../lib/festive'
import { useFestive } from '../../lib/festiveStore'
import { useNyLab } from '../../lib/nyLab'
import { eventNow, localConfig, localOn, resetLocalData, setLocalConfig, type LocalConfig } from '../../lib/nyLocal'
import { loadCases, loadDaily, loadEconomyProgress, loadPlayChests, loadRules, loadSets, loadShopDay } from '../../lib/rubies'
import { loadElfLetter } from '../../lib/elfLetter'
import { loadInvites } from '../../lib/referrals'
import { loadWeeklyAny } from '../shop/weekly'
import { uiConfirm } from '../../state/confirm'
import { setScreen, showToast } from '../../state/ui'
import '../../styles/pixel/staff.css'

/*
 * Раздел «Новый год · тест» в настройках (пин в lib/nyLab). Только для тестировщиков, поэтому
 * не переводится. Четыре части:
 * - время события на службе — сдвиг даты аккаунта; служба разрешает его только аккаунтам команды;
 * - тема на этом ПК — оформление по выбранной дате без службы, работает у любого с пином;
 * - что отдаёт служба — сводка полей договора docs/NEW-YEAR-2026-API.md, копируется в отчёт о баге;
 * - переходы к экранам события.
 */

const MSK_MS = 3 * 3_600_000

/** Точки проверки из ТЗ (раздел 12): до старта, недели Мастерской, ярмарка, конец письма, куранты, после сезона. */
const PRESETS = [
  '2026-11-30T20:55:00Z',
  '2026-12-01T09:00:00Z',
  '2026-12-07T09:00:00Z',
  '2026-12-14T09:00:00Z',
  '2026-12-25T09:00:00Z',
  '2026-12-31T20:55:00Z',
  '2027-01-01T09:00:00Z',
  '2027-01-11T09:00:00Z',
]

/** Даты темы на этом ПК: «MM-DD» для lib/festive. */
const THEME_DAYS = ['11-30', '12-01', '12-31', '01-01', '01-21']
const dayLabel = (v: string) => v.split('-').reverse().join('.')

const msk = (iso: string) => {
  const d = new Date(Date.parse(iso) + MSK_MS)
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 16).replace('T', ' ') + ' МСК'
}
/** Поле ввода — московское время без пояса: «2026-12-31T23:55» → ISO UTC. */
const fromInput = (v: string) => new Date(Date.parse(v + ':00Z') - MSK_MS).toISOString()

const local = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const setLocal = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* без хранилища выбор не сохранится */
  }
}

/* ---------- Время события на службе ---------- */

function EventClockCard() {
  const [clock, setClock] = useState<EventClock | null>(null)
  const [denied, setDenied] = useState('')
  const [busy, setBusy] = useState(false)
  const [custom, setCustom] = useState('2026-12-31T23:55')

  useEffect(() => {
    loadEventClock()
      .then(setClock)
      .catch((e) => setDenied(apiErrorText(e, 'Нет доступа')))
  }, [])

  /** Новое время — сразу перезапуск интерфейса: магазин, пропуск и тема читают его при старте. */
  const apply = async (at: string | null) => {
    setBusy(true)
    try {
      const next = await setEventClock(at)
      markShift(next.shifted)
      location.reload()
    } catch (e) {
      showToast(apiErrorText(e, 'Служба не приняла дату'), 'error')
      setBusy(false)
    }
  }
  const reset = async () => {
    if (!(await uiConfirm('Стереть тестовый прогресс события на этом аккаунте? Служба принимает это только до старта сезона.'))) return
    setBusy(true)
    try {
      await resetEventProgress()
      location.reload()
    } catch (e) {
      showToast(apiErrorText(e, 'Служба не сбросила прогресс'), 'error')
      setBusy(false)
    }
  }

  if (denied)
    return (
      <p className="stf-note">
        {denied}. Сдвиг даты служба разрешает команде и тестировщикам с отдельным признаком (служба его делает):
        попросите включить его вашему аккаунту. Без него работает локальный режим выше — всё событие на этом ПК.
      </p>
    )
  if (!clock) return <span className="skel stf-skel" aria-hidden="true" />
  return (
    <>
      <p className="stf-now">
        Время события: <b>{msk(clock.now)}</b> {clock.shifted ? <em>сдвинуто</em> : <span>настоящее</span>}
      </p>
      <div className="stf-presets">
        {PRESETS.map((at) => (
          <button key={at} className="btn sm secondary" disabled={busy} onClick={() => void apply(at)}>
            {msk(at)}
          </button>
        ))}
      </div>
      <div className="stf-row">
        <input className="input" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <button className="btn sm primary" disabled={busy || !custom} onClick={() => void apply(fromInput(custom))}>
          Поставить (МСК)
        </button>
      </div>
      <div className="stf-row">
        <button className="btn sm secondary" disabled={busy || !clock.shifted} onClick={() => void apply(null)}>
          Вернуть настоящее время
        </button>
        <button className="btn sm danger" disabled={busy} onClick={() => void reset()}>
          Сбросить тестовый прогресс
        </button>
      </div>
      <p className="stf-note">Сдвиг видит только этот аккаунт. После смены времени интерфейс перезапускается. Диапазон службы — 30.11–11.01.</p>
    </>
  )
}

/* ---------- Локальный режим: всё на этом ПК, на сервер не уходит ---------- */

/** Тема окна идёт по тем же часам: тестовая тема с датой события (lib/festive). */
function themeAt(ms: number | null) {
  if (ms === null) {
    setLocal(FESTIVE_FORCE_KEY, null)
    setLocal(FESTIVE_DATE_KEY, null)
    return
  }
  const d = new Date(ms + MSK_MS)
  setLocal(FESTIVE_FORCE_KEY, '1')
  setLocal(FESTIVE_DATE_KEY, String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'))
}

function LocalMode() {
  const on = localOn()
  const toggle = () => {
    if (on) {
      setLocalConfig(null)
      themeAt(null)
    } else {
      setLocalConfig({ at: PRESETS[1]!, setAt: Date.now() })
      themeAt(Date.parse(PRESETS[1]!))
    }
    location.reload()
  }
  return (
    <Row
      title="Локальный режим"
      hint="Событие считает этот ПК: сезон, Мастерская, письмо, достижения, ящик, наборы, ярмарка, посох. Нажатия сохраняются только здесь, покупки и другие действия магазина на сервер не уходят"
    >
      <Toggle label="Локальный режим" on={on} onChange={toggle} />
    </Row>
  )
}

function LocalClockCard() {
  const cfg = localConfig()
  const [custom, setCustom] = useState('2026-12-31T23:55')
  const set = (patch: Partial<LocalConfig>, reload = true) => {
    setLocalConfig(patch)
    if (patch.at !== undefined) themeAt(patch.at ? Date.parse(patch.at) : null)
    if (reload) location.reload()
  }
  const go = (iso: string) => set({ at: iso, setAt: Date.now() })
  const tier = cfg.diamond ? 'diamond' : cfg.plus ? 'plus' : 'none'
  return (
    <>
      <p className="stf-now">
        Время события на этом ПК: <b>{msk(new Date(eventNow(cfg)).toISOString())}</b> <em>локально</em>
      </p>
      <div className="stf-presets">
        {PRESETS.map((at) => (
          <button key={at} className="btn sm secondary" onClick={() => go(at)}>
            {msk(at)}
          </button>
        ))}
      </div>
      <div className="stf-row">
        <input className="input" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <button className="btn sm primary" disabled={!custom} onClick={() => go(fromInput(custom))}>
          Поставить (МСК)
        </button>
      </div>
      <div className="stf-row">
        <span className="stf-note">Подписка:</span>
        <Segs
          value={tier}
          options={[
            ['none', 'Без подписки'],
            ['plus', 'PLUS'],
            ['diamond', 'Diamond'],
          ]}
          onPick={(v) => set({ plus: v !== 'none', diamond: v === 'diamond' })}
        />
      </div>
      <div className="stf-row">
        <span className="stf-note">Посох за друга:</span>
        <Segs
          value={cfg.invite}
          options={[
            ['none', 'Не звал'],
            ['waiting', 'Ждёт 72 ч'],
            ['granted', 'Выдан'],
          ]}
          onPick={(v) => set({ invite: v })}
        />
      </div>
      <div className="stf-row">
        <button
          className="btn sm danger"
          onClick={async () => {
            if (!(await uiConfirm('Стереть локальный прогресс события: клетки, письмо, Мастерскую?'))) return
            resetLocalData()
            location.reload()
          }}
        >
          Сбросить локальный прогресс
        </button>
      </div>
      <p className="stf-note">
        Часы идут дальше сами от выбранной точки. Подписка здесь — только для показа строк сезона и Мастерской, аккаунт не меняется. Клетки и
        вещи — заглушки «Демо»: настоящая таблица сезона только в службе.
      </p>
    </>
  )
}

/* ---------- Тема на этом ПК ---------- */

function ThemeHere() {
  const forced = local(FESTIVE_FORCE_KEY) === '1'
  const day = local(FESTIVE_DATE_KEY)
  const reload = () => location.reload()
  return (
    <>
      <Row title="Тема без службы" hint="Оформление окна как в тестовой сборке: снег, гирлянда, снежинка. Данные аккаунта не меняются">
        <Toggle
          label="Тема без службы"
          on={forced}
          onChange={() => {
            setLocal(FESTIVE_FORCE_KEY, forced ? null : '1')
            reload()
          }}
        />
      </Row>
      {forced ? (
        <div className="stf-row nyl-days">
          {THEME_DAYS.map((v) => (
            <button
              key={v}
              className={'btn sm ' + (day === v ? 'primary' : 'secondary')}
              onClick={() => {
                setLocal(FESTIVE_DATE_KEY, v)
                reload()
              }}
            >
              {dayLabel(v)}
            </button>
          ))}
          <button
            className={'btn sm ' + (!day ? 'primary' : 'secondary')}
            onClick={() => {
              setLocal(FESTIVE_DATE_KEY, null)
              reload()
            }}
          >
            По часам ПК
          </button>
          <p className="stf-note">30.11 — до старта, снега нет; 01.12 — снег; 31.12 — фейерверки; 21.01 — тема кончилась.</p>
        </div>
      ) : null}
    </>
  )
}

/* ---------- Что отдаёт служба ---------- */

type Mark = 'ok' | 'none' | 'err'
interface Line {
  name: string
  mark: Mark
  text: string
}

const yes = (name: string, text: string): Line => ({ name, mark: 'ok', text })
const no = (name: string, text: string): Line => ({ name, mark: 'none', text })

/** Каждая проверка — один запрос; сбой одной не роняет остальные. */
const CHECKS: { name: string; run: () => Promise<Line[]> }[] = [
  {
    name: 'Правила',
    run: async () => {
      const r = await loadRules()
      const n = r.season?.next
      return [
        r.now ? yes('Время службы (now)', msk(r.now)) : no('Время службы (now)', 'не пришло — темы не будет ни у кого'),
        n
          ? yes(
              'Следующий сезон (next)',
              `${n.theme ?? 'без темы'}, ${n.cells} клеток, с ${msk(n.startsAt)}; вещей: ${n.free.items?.length ?? 0} + ${n.plus.items?.length ?? 0} (пусто — подарок)`,
            )
          : no('Следующий сезон (next)', 'нет — после старта сезона так и должно быть'),
      ]
    },
  },
  {
    name: 'Сезон',
    run: async () => {
      const d = await loadDaily()
      const s = d.season
      if (!s) return [no('Сезон (/rubies/daily)', 'сезона нет')]
      const track = (d as { track?: unknown[] }).track
      return [
        (s.theme === 'newyear' ? yes : no)(
          'Сезон (/rubies/daily)',
          `тема ${s.theme ?? '—'}, клеток ${s.cells ?? '—'}${Array.isArray(track) ? ` (в треке ${track.length})` : ''}, открыто ${s.day}, до ${msk(s.endsAt)}`,
        ),
      ]
    },
  },
  {
    name: 'Достижения',
    run: async () => {
      const p = await loadEconomyProgress()
      const ny = (p.achievements ?? []).filter((a) => a.group === 'newyear')
      return [(ny.length ? yes : no)('Достижения newyear', ny.length ? `${ny.length}: ${ny.map((a) => a.code).join(', ')}` : 'нет')]
    },
  },
  {
    name: 'Ящик',
    run: async () => {
      const c = (await loadCases()).cases.find((x) => x.id === 'newyear')
      return [c ? yes('Ящик newyear', `${c.title}, до ${c.endsAt ? msk(c.endsAt) : '—'}`) : no('Ящик newyear', 'нет')]
    },
  },
  {
    name: 'Сундучки',
    run: async () => {
      const p = await loadPlayChests()
      return [(p.theme === 'newyear' ? yes : no)('Сундучки за игру', `тема ${p.theme ?? '—'}, готово ${p.ready} из ${p.limit}`)]
    },
  },
  {
    name: 'Магазин дня',
    run: async () => {
      const d = await loadShopDay()
      const o = d.monthOffer
      const m = d.nightMarket
      return [
        o
          ? (o.item ? yes : no)('Предложение месяца', `${o.title}: ${o.item ? o.item.name : 'без вещи'}, ${(o.kopecks / 100).toFixed(0)} ₽, ${o.rubies} рубинов`)
          : no('Предложение месяца', 'нет (или вещь уже есть)'),
        m ? (m.theme === 'fair' ? yes : no)('Ярмарка', `тема ${m.theme ?? '—'}, до ${msk(m.endsAt)}`) : no('Ярмарка', 'нет — с 14.12'),
      ]
    },
  },
  {
    name: 'Наборы',
    run: async () => {
      const ny = (await loadSets()).sets.filter((s) => s.id.startsWith('ny_'))
      return [
        (ny.length ? yes : no)('Наборы ny_*', ny.length ? ny.map((s) => `${s.id}${s.endsAt ? ' до ' + msk(s.endsAt) : ''}`).join('; ') : 'нет'),
      ]
    },
  },
  {
    name: 'Мастерская',
    run: async () => {
      const w = await loadWeeklyAny()
      if (w?.path) return [yes('Мастерская', `путь ${w.path.theme ?? '—'}, звёзд ${w.path.stars} из ${w.path.need}`)]
      if (w?.parcel) return [no('Мастерская', 'посылка недели — до 01.12 так и должно быть')]
      return [no('Мастерская', 'служба отдала незнакомую форму')]
    },
  },
  {
    name: 'Письмо эльфам',
    run: async () => {
      const l = await loadElfLetter()
      return [(l.open ? yes : no)('Письмо эльфам', `${l.open ? 'открыто' : 'закрыто'}, до ${msk(l.endsAt)}, ${l.sent ? 'отправлено: ' + l.sent.mood : 'не отправлено'}`)]
    },
  },
  {
    name: 'Приглашение',
    run: async () => {
      const s = (await loadInvites()).season
      return [s ? yes('Посох за друга', `${s.item.name}, состояние ${s.state}, приём до ${msk(s.endsAt)}`) : no('Посох за друга', 'нет')]
    },
  },
]

const MARK: Record<Mark, string> = { ok: '✓', none: '–', err: '✕' }

function ServiceReport() {
  const [lines, setLines] = useState<Line[] | null>(null)
  const run = useCallback(() => {
    setLines(null)
    void Promise.all(
      CHECKS.map((c) => c.run().catch((e: unknown): Line[] => [{ name: c.name, mark: 'err', text: apiErrorText(e, 'запрос не прошёл') }])),
    ).then((all) => setLines(all.flat()))
  }, [])
  useEffect(run, [run])

  const copy = async () => {
    if (!lines) return
    const text = [`Новый год · сводка службы, ${new Date().toISOString()}`, ...lines.map((l) => `${MARK[l.mark]} ${l.name}: ${l.text}`)].join('\n')
    showToast((await copyText(text)) ? 'Сводка скопирована' : 'Не удалось скопировать', 'ok')
  }

  return (
    <>
      {lines ? (
        <ul className="nyl-report">
          {lines.map((l) => (
            <li key={l.name} className={'is-' + l.mark}>
              <i aria-hidden="true">{MARK[l.mark]}</i>
              <b>{l.name}</b>
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="skel stf-skel" aria-hidden="true" />
      )}
      <div className="stf-row">
        <button className="btn sm secondary" disabled={!lines} onClick={run}>
          Обновить
        </button>
        <button className="btn sm secondary" disabled={!lines} onClick={() => void copy()}>
          Скопировать в отчёт
        </button>
      </div>
      <p className="stf-note">«–» — служба поле не прислала: до нужной даты это нормально. «✕» — запрос не прошёл.</p>
    </>
  )
}

/* ---------- Переходы ---------- */

/** Открыть магазин и доехать до блока по data-section (блок появляется, только когда служба прислала данные). */
function goShop(section: string) {
  setScreen('rubies')
  let tries = 0
  const go = () => {
    const el = document.querySelector(`[data-section="${section}"]`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else if (++tries < 20) window.setTimeout(go, 150)
    else showToast('Блока нет на экране: служба его сейчас не отдаёт', 'error')
  }
  window.setTimeout(go, 120)
}

const JUMPS: [string, () => void][] = [
  ['Сезон (пропуск)', () => goShop('pass')],
  ['Блок «С 1 декабря»', () => goShop('next_season')],
  ['Мастерская', () => goShop('weekly')],
  ['Достижения', () => goShop('event_achievements')],
  ['Новогодний ящик', () => goShop('cases')],
  ['Наборы', () => goShop('sets')],
  ['Предложение месяца', () => goShop('month_offer')],
  ['Ярмарка', () => goShop('night_market')],
  ['«Хочу»', () => goShop('wishlist')],
  ['Новогодний набор', () => goShop('ny_bundle')],
  ['Письмо эльфам', () => void import('../elf/ElfLetter').then((m) => m.openElfLetter())],
  ['Приглашение друга', () => setScreen('friends')],
]

/* ---------- Раздел ---------- */

/** Сбросить локальные новогодние выборы этого ПК: тема, дата, снег, музыка. Аккаунт не трогается. */
function resetLocal() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('m-festive') || k.startsWith('m-ny-local') || k === 'm-event-clock') localStorage.removeItem(k)
  } catch {
    /* без хранилища сбрасывать нечего */
  }
  useFestive.getState().setOn(true)
  location.reload()
}

function Card({ children }: { children: ReactNode }) {
  return <div className="nyl-card">{children}</div>
}

export default function NewYearLab() {
  const lock = useNyLab((s) => s.lock)
  return (
    <>
      <Group title="Режим">
        <LocalMode />
      </Group>
      {localOn() ? (
        <Group title="Время события на этом ПК">
          <Card>
            <LocalClockCard />
          </Card>
        </Group>
      ) : (
        <>
          <Group title="Время события на службе">
            <Card>
              <EventClockCard />
            </Card>
          </Group>
          <Group title="Тема на этом ПК">
            <ThemeHere />
          </Group>
        </>
      )}
      <Group title={localOn() ? 'Что видит лаунчер (локально)' : 'Что отдаёт служба'}>
        <Card>
          <ServiceReport />
        </Card>
      </Group>
      <Group title="Открыть">
        <Card>
          <div className="stf-presets">
            {JUMPS.map(([label, go]) => (
              <button key={label} className="btn sm secondary" onClick={go}>
                {label}
              </button>
            ))}
          </div>
        </Card>
      </Group>
      <Group title="Раздел">
        <Row title="Сбросить локальное" hint="Локальный режим, тема, дата, снег и музыка на этом ПК. Аккаунт и данные службы не трогаются">
          <button className="btn sm secondary" onClick={resetLocal}>
            Сбросить
          </button>
        </Row>
        <Row title="Спрятать раздел" hint="Вернуть его — снова ввести пин">
          <button className="btn sm secondary" onClick={lock}>
            Спрятать
          </button>
        </Row>
      </Group>
    </>
  )
}
