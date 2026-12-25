import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { CurrencyIcon } from '../CurrencyIcon'
import { FlatFigure } from '../character/FlatFigure'
import { fmtN } from '../../lib/format'
import { addToWardrobe, applyWardrobeItem } from '../../lib/gameProfile'
import { apiErrorText } from '../../lib/apiError'
import { copyText } from '../../lib/clipboard'
import { nickSkinUrl } from '../../lib/characterStage'
import { keptLookSkin } from '../../lib/lookCache'
import { detectSlim, loadImg } from '../../lib/skinArms'
import { dropInviteCode, loadInvites, lookupInviter, onboardingInvite, peekInviteCode } from '../../lib/referrals'
import { cancelPrelaunch, startPrelaunch } from '../../lib/launch'
import { playButtonState } from '../../lib/launchView'
import { playMode } from '../../lib/lobbyPlay'
import { playSound } from '../../lib/sound'
import { textureSource } from '../../lib/textureSource'
import { toPngBase64 } from '../../lib/localLook'
import { useFirstTarget } from '../../lib/lobbyTarget'
import { useLiteMode } from '../../lib/liteMode'
import { loadMine3d } from '../../lib/mine3d'
import { noted } from '../../lib/noted'
import { hasTauri } from '../../ipc/tauri'
import { pickTexture } from '../../ipc/commands'
import { openAccountAdd } from '../../state/accountAdd'
import { getAccount } from '../../state/accounts'
import { useHasMillida } from '../../state/auth'
import { MANNEQUIN_URL } from '../../state/bareSkin'
import { useFriends } from '../../state/friends'
import { useGame } from '../../state/game'
import { useLobby } from '../../state/lobbyMode'
import { loadNewbie, useNewbie, type NewbieId } from '../../state/newbie'
import { useProfiles } from '../../state/profiles'
import { setScreen, showToast, useUi } from '../../state/ui'
import { WELCOME_ART, WELCOME_CODE, useWelcomeGift } from '../../state/welcomeGift'
import { openWelcomeGift } from '../../state/welcomeOpen'
import { GUEST_CLOSED, completeStep, goStep, markStep, pauseFirstSteps, skipStep, useFirstSteps, type StepId } from '../../state/firstSteps'
import { tx, useT } from '../../i18n'
import type { Fighter, FigureBox, FirstStepsStage } from './firstStepsStage'
import { AuthorAsk } from './AuthorAsk'
import { Hotbar } from './Hotbar'
import { keep, subscribe, useHeroStage } from './lobbyKeep'
import { useSettled } from './stepFacts'

/**
 * Готовые скины из витрины сайта, отобраны глазами: первый стоит в центре, вокруг три ряда по шесть, в ряду
 * разные силуэты и цвета. Лежат в лаунчере: первый экран не ждёт сеть.
 */
const ROW = 6
const skinFile = (n: number) => '/skins/start/' + n + '.png'
const FIRST_SKIN = skinFile(1)
const LINES: readonly (readonly string[])[] = [
  [19, 2, 3, 4, 5, 6],
  [7, 8, 9, 10, 11, 12],
  [13, 14, 15, 16, 17, 18],
].map((l) => l.map(skinFile))
/** Сколько ждём 3D-сцену, прежде чем показать плоские фигуры. */
const FLAT_AFTER_MS = 6000
/** Прыжок в портал (firstStepsStage): запуск начинается, когда герой скрылся. */
const JUMP_MS = 520
/** Сделанный шаг виден: предмет лёг в ячейку, герой отозвался. */
const NEXT_AFTER_MS = 1100
const NONE: readonly StepId[] = []

interface Skin extends Fighter {
  url: string
  name: string
}

async function skinOf(url: string, name: string): Promise<Skin> {
  const src = await textureSource(url)
  const skin = await loadImg(src)
  return { url: src, name, skin, slim: detectSlim(skin) }
}

const lines = new Map<number, Promise<Skin[]>>()
function lineOf(i: number, name: string): Promise<Skin[]> {
  const hit = lines.get(i)
  if (hit) return hit
  const task = Promise.all(LINES[i]!.map((url) => skinOf(url, name).catch(() => null))).then((l) => {
    const got = l.filter((s): s is Skin => !!s)
    if (!got.length) lines.delete(i)
    return got
  })
  lines.set(i, task)
  return task
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Сцена шагов на движке лобби. null — её ещё нет; `flat` — и не будет, рисуем плоско. */
function useStage(): { stage: FirstStepsStage | null; flat: boolean } {
  const lite = useLiteMode()
  const engine = useSyncExternalStore(subscribe, () => keep.engine)
  const [stage, setStage] = useState<FirstStepsStage | null>(null)
  const [flat, setFlat] = useState(false)
  useLayoutEffect(() => {
    useHeroStage.setState({ held: true })
    return () => useHeroStage.setState({ held: false, skin: null })
  }, [])
  useEffect(() => {
    if (engine) return setFlat(false)
    const id = window.setTimeout(() => setFlat(true), FLAT_AFTER_MS)
    return () => window.clearTimeout(id)
  }, [engine])
  useEffect(() => {
    if (!engine) return
    let alive = true
    let made: FirstStepsStage | null = null
    void Promise.all([loadMine3d(), import('./firstStepsStage')])
      .then(([m3d, mod]) => {
        if (!alive || engine.disposed) return
        made = new mod.FirstStepsStage(engine, m3d, lite || reduced())
        setStage(made)
      })
      .catch(noted('first-steps-stage'))
    return () => {
      alive = false
      made?.close()
      setStage(null)
    }
  }, [engine, lite])
  return { stage, flat }
}

/** Места фигур на экране; пересчитываются за сменой размера окна. */
function useBoxes(stage: FirstStepsStage | null): (FigureBox | null)[] {
  const [boxes, setBoxes] = useState<(FigureBox | null)[]>([])
  useEffect(() => {
    if (!stage) return setBoxes([])
    stage.onBoxes = setBoxes
    let ids: number[] = []
    const again = () => {
      ids.forEach((id) => window.clearTimeout(id))
      ids = [120, 320].map((ms) => window.setTimeout(stage.measure, ms))
    }
    window.addEventListener('resize', again)
    again()
    return () => {
      window.removeEventListener('resize', again)
      ids.forEach((id) => window.clearTimeout(id))
      stage.onBoxes = null
    }
  }, [stage])
  return boxes
}

const REWARD: Partial<Record<StepId, NewbieId>> = { skin: 'skin', friend: 'friend' }
/** Сколько осколков служба даст за шаг; 0 — не обещаем. */
function useReward(step: StepId): number {
  const id = REWARD[step]
  return useNewbie((s) => {
    const got = s.server?.eligible ? s.server.steps.find((x) => x.id === id) : undefined
    return got && !got.claimed ? got.shards : 0
  })
}

function Frame({ title, note, left, main, right, children }: { title: string; note?: ReactNode; left?: ReactNode; main: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <header className="fs-head" key={title}>
        <h1>{title}</h1>
        {note ? <span className="fs-note">{note}</span> : null}
      </header>
      {children}
      <div className="fs-acts">
        <span className="fs-side">{left}</span>
        {main}
        <span className="fs-side">{right}</span>
      </div>
    </>
  )
}

const Shards = ({ n }: { n: number }) =>
  n ? (
    <>
      <CurrencyIcon art="shard" size={22} />+{n}
    </>
  ) : null

interface StepProps {
  stage: FirstStepsStage | null
  flat: boolean
  closed: readonly StepId[]
  skip: ReactNode
}

/** Шаг сделан: предмет в ячейке, герой радуется, через миг — следующий. */
function useFinish(id: StepId, closed: readonly StepId[]) {
  const timer = useRef(0)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const finish = useCallback(
    (ms = NEXT_AFTER_MS) => {
      markStep(id, 'done')
      playSound('success')
      setLeaving(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => completeStep(id, closed), ms)
    },
    [id, closed],
  )
  return { finish, leaving }
}

function SkinStep({ stage, flat, closed, skip }: StepProps) {
  const t = useT()
  const [set, setSet] = useState(0)
  const [row, setRow] = useState<{ set: number; list: Skin[] } | null>(null)
  /** Кто в центре: первый скин, а у того, кто вернулся сменить свой, — он сам. */
  const [hero, setHero] = useState<Skin | null>(null)
  const [picked, setPicked] = useState(false)
  const [busy, setBusy] = useState(false)
  const { finish, leaving } = useFinish('skin', closed)
  const boxes = useBoxes(stage)
  const reward = useReward('skin')
  /** Ряды с учётом обменов: прежний герой стоит там, откуда вышел новый. */
  const rows = useRef(new Map<number, Skin[]>())
  const kept = useRef(false)
  const had = useRef(useFirstSteps.getState().marks.skin === 'done')

  const wear = useCallback((s: Skin, first?: boolean) => useHeroStage.setState({ skin: { url: s.url, slim: s.slim, first } }), [])
  useEffect(() => {
    let alive = true
    const mine = async () => {
      const nick = had.current ? getAccount()?.nick : ''
      const own = nick ? await keptLookSkin(nick) : null
      if (own) return skinOf(own.skin, nick || '')
      const s = await skinOf(FIRST_SKIN, t('Скин')).catch(() => skinOf(MANNEQUIN_URL, ''))
      if (alive && !had.current) wear(s, true)
      return s
    }
    void mine()
      .then((s) => alive && setHero(s))
      .catch(noted('first-steps-hero'))
    return () => {
      alive = false
      if (!kept.current) useHeroStage.setState({ skin: null })
    }
  }, [t, wear])
  useEffect(() => {
    let alive = true
    void lineOf(set, t('Скин')).then((l) => {
      if (!alive) return
      const list = rows.current.get(set) ?? l
      rows.current.set(set, list)
      setRow({ set, list })
    })
    return () => {
      alive = false
    }
  }, [set, t])
  const shown = row?.set
  useEffect(() => {
    if (stage && row) void stage.line(row.list)
    // Ряд строится один раз на набор: обмен местами ставит сама сцена.
  }, [stage, shown])

  const pick = (i: number) => {
    const s = row?.list[i]
    if (!s || !hero || !row || leaving) return
    const list = row.list.map((x, k) => (k === i ? hero : x))
    rows.current.set(row.set, list)
    setRow({ set: row.set, list })
    setHero(s)
    setPicked(true)
    if (stage) stage.pick(i, hero, () => wear(s))
    else wear(s)
  }
  const turn = (by: number) => setSet((n) => (n + by + LINES.length) % LINES.length)
  const upload = async () => {
    const file = hasTauri() ? await pickTexture().catch(() => null) : await browserFile()
    if (!file) return
    const s = await skinOf(file.data, file.name.replace(/\.png$/i, '')).catch(() => null)
    const w = s?.skin.naturalWidth ?? 0
    const h = s?.skin.naturalHeight ?? 0
    if (!s || w < 64 || w % 64 || (h !== w && h !== w / 2)) return showToast(t('Нужен PNG 64×64 или 64×32'), 'error')
    setHero(s)
    setPicked(true)
    if (stage) stage.dress(() => wear(s))
    else wear(s)
  }
  const confirm = async () => {
    if (!hero || busy || leaving) return
    // Свой скин уже стоит, ничего не менял.
    if (had.current && !picked) return completeStep('skin', closed)
    setBusy(true)
    try {
      const made = await addToWardrobe({ kind: 'skin', name: hero.name || t('Скин'), pngBase64: await toPngBase64(hero.url), slim: hero.slim })
      await applyWardrobeItem(made.id)
      kept.current = true
      wear(hero)
      stage?.cheer('victory', 1500)
      finish()
      void loadNewbie(true)
    } catch (e) {
      showToast(apiErrorText(e, t('Не удалось загрузить')), 'error')
    } finally {
      setBusy(false)
    }
  }
  const flats = row && hero ? [4, 2, 0, -1, 1, 3, 5].map((i) => ({ i, s: i < 0 ? hero : row.list[i] })) : []

  return (
    <Frame
      title={t('Кто ты?')}
      note={<Shards n={reward} />}
      left={
        <button className="btn lg secondary" data-track="first_steps_upload" disabled={busy || leaving} onClick={() => void upload()}>
          <Icon id="i-upload" />
          {t('Загрузить свой')}
        </button>
      }
      main={
        <button className="btn lg primary fs-main" data-track="first_steps_skin" aria-busy={busy || undefined} disabled={!hero || busy || leaving} onClick={() => void confirm()}>
          {busy ? <span className="spin" aria-hidden="true" /> : <Icon id="i-check" />}
          {t('Это я')}
        </button>
      }
      right={skip}
    >
      {leaving ? null : (
        <>
          {stage
            ? boxes.map((b, i) =>
                b ? (
                  <button
                    key={set + ':' + i}
                    className="fs-fig"
                    style={{ left: b.x - b.w / 2, top: b.y, width: b.w, height: b.h }}
                    aria-label={t('Скин') + ' ' + (set * ROW + i + 1)}
                    data-track="first_steps_pick"
                    data-sound="nav"
                    onMouseEnter={() => stage.wave(i, true)}
                    onMouseLeave={() => stage.wave(i, false)}
                    onClick={() => pick(i)}
                  />
                ) : null,
              )
            : null}
          {flat && !stage ? (
            <div className="fs-flat">
              {flats.map(({ i, s }) =>
                s ? (
                  <button key={set + ':' + i} className={'fs-flat-fig' + (i < 0 ? ' on' : '')} aria-label={t('Скин') + ' ' + (i + 1)} disabled={i < 0} onClick={() => pick(i)}>
                    <FlatFigure url={s.url} slim={s.slim} />
                  </button>
                ) : null,
              )}
            </div>
          ) : null}
          <button className="fs-turn prev" aria-label={t('Назад')} data-track="first_steps_prev" data-sound="nav" onClick={() => turn(-1)}>
            <Icon id="i-chev-l" />
          </button>
          <button className="fs-turn next" aria-label={t('Дальше')} data-track="first_steps_next" data-sound="nav" onClick={() => turn(1)}>
            <Icon id="i-chev-r" />
          </button>
        </>
      )}
    </Frame>
  )
}

/** Превью в браузере: ядра с диалогом файлов нет. */
function browserFile(): Promise<{ name: string; data: string } | null> {
  return new Promise((done) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png'
    input.onchange = () => {
      const f = input.files?.[0]
      if (!f) return done(null)
      const r = new FileReader()
      r.onload = () => done({ name: f.name, data: String(r.result) })
      r.onerror = () => done(null)
      r.readAsDataURL(f)
    }
    input.click()
  })
}

function HaloStep({ stage, flat, closed, skip }: StepProps) {
  const t = useT()
  const got = useFirstSteps((s) => s.marks.halo === 'done')
  const status = useWelcomeGift((s) => (s.owner ? s.status : 'asking'))
  const { finish, leaving } = useFinish('halo', closed)
  const [up, setUp] = useState(false)
  useEffect(() => {
    if (!stage) return
    let alive = true
    void stage.hover(WELCOME_CODE).then(() => alive && setUp(true))
    return () => {
      alive = false
      setUp(false)
    }
  }, [stage])
  useEffect(() => {
    if (!got || leaving) return
    if (stage && !up) return
    if (!stage) {
      if (flat) finish()
      return
    }
    const id = window.setTimeout(() => stage.settleHalo(() => finish(1700)), 260)
    return () => window.clearTimeout(id)
  }, [got, stage, up, flat, leaving, finish])
  // Служба о подарке не ответила: шаг не держит, нимб дождётся в хотбаре и в магазине.
  useEffect(() => {
    if (status === 'failed' && !got) skipStep(closed)
  }, [status, got, closed])
  return (
    <Frame
      title={got ? t('Нимб твой') : t('Забери нимб')}
      note={got ? null : t('Бесплатно')}
      main={
        <button className={'btn lg primary fs-main' + (got ? ' fs-gone' : '')} data-track="first_steps_halo" disabled={got} onClick={openWelcomeGift}>
          <Icon id="i-bag" />
          {t('В магазин')}
        </button>
      }
      right={got ? null : skip}
    >
      {!stage && flat ? <img className="fs-flat-halo" src={WELCOME_ART} alt="" draggable={false} /> : null}
    </Frame>
  )
}

function FriendStep({ stage, closed, skip }: StepProps) {
  const t = useT()
  const friend = useFriends((s) => s.friends[0]?.nickname ?? '')
  const [link, setLink] = useState('')
  const [sent, setSent] = useState(false)
  const [asking, setAsking] = useState(false)
  const [query, setQuery] = useState(() => peekInviteCode())
  const [host, setHost] = useState<string | null>(null)
  const [miss, setMiss] = useState(false)
  const [busy, setBusy] = useState(false)
  const { finish, leaving } = useFinish('friend', closed)
  const boxes = useBoxes(stage)
  const reward = useReward('friend')
  const known = host ?? friend

  // Рядом стоит серый гость; нашёлся друг — он в своём скине.
  useEffect(() => {
    if (!stage) return
    let alive = true
    const face = known ? skinOf(nickSkinUrl(known), known).catch(() => null) : Promise.resolve(null)
    void face.then((s) => {
      if (alive) void stage.pair(s ?? { skin: MANNEQUIN_URL, slim: false }, !!s)
    })
    return () => {
      alive = false
    }
  }, [stage, known])
  useEffect(() => {
    let alive = true
    void loadInvites()
      .then((d) => alive && setLink(d.link))
      .catch(noted('first-steps-invite'))
    return () => {
      alive = false
    }
  }, [])
  // Пришёл по ссылке друга или ввёл его код — ищем, кто это.
  useEffect(() => {
    const text = query.trim()
    setMiss(false)
    setHost(null)
    if (text.length < 3) return
    let alive = true
    const id = window.setTimeout(() => {
      lookupInviter(text)
        .then((r) => {
          if (!alive) return
          if (r.found) setHost(r.nickname || t('Игрок'))
          else setMiss(true)
        })
        .catch(noted('first-steps-lookup'))
    }, 350)
    return () => {
      alive = false
      window.clearTimeout(id)
    }
  }, [query, t])

  const copy = async () => {
    const url = link || (await loadInvites().then((d) => d.link).catch(() => ''))
    if (!url || !(await copyText(url))) return showToast(t('Не получилось, попробуй ещё раз'), 'error')
    playSound('success')
    markStep('friend', 'done')
    setSent(true)
    stage?.hail()
  }
  const accept = async () => {
    if (!host || busy) return
    setBusy(true)
    try {
      await onboardingInvite(query.trim())
      dropInviteCode()
      stage?.hail()
      finish(1700)
      void loadNewbie(true)
    } catch (e) {
      showToast(apiErrorText(e, t('Не удалось применить')), 'error')
    } finally {
      setBusy(false)
    }
  }
  const b = boxes[0]
  const main = host ? (
    <button className="btn lg primary fs-main" data-track="first_steps_inviter" disabled={busy || leaving} aria-busy={busy || undefined} onClick={() => void accept()}>
      {busy ? <span className="spin" aria-hidden="true" /> : <Icon id="i-check" />}
      {t('Это он')}
    </button>
  ) : asking ? (
    <label className="input fs-code">
      <Icon id="i-user" />
      <input autoFocus placeholder={t('Код друга')} value={query} maxLength={32} spellCheck={false} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
    </label>
  ) : sent ? (
    <button className="btn lg primary fs-main" data-track="first_steps_friend_next" onClick={() => completeStep('friend', closed)}>
      {t('Дальше')}
      <Icon id="i-chev-r" />
    </button>
  ) : (
    <button className="btn lg primary fs-main" data-track="first_steps_link" onClick={() => void copy()}>
      <Icon id="i-link" />
      {t('Скопировать ссылку')}
    </button>
  )
  return (
    <Frame
      title={asking || host ? t('Кто тебя позвал?') : sent ? t('Ссылка скопирована') : t('Позови друга')}
      note={miss ? t('Не нашли') : asking || host || sent ? null : <Shards n={reward} />}
      left={
        leaving || sent ? null : (
          <button
            className="btn lg secondary"
            data-track="first_steps_code"
            onClick={() => {
              setQuery('')
              setAsking(!asking && !host)
            }}
          >
            {asking || host ? t('Назад') : t('Есть код')}
          </button>
        )
      }
      main={main}
      right={leaving || sent ? null : skip}
    >
      {b && known ? (
        <span className="fs-tag" style={{ left: b.x, top: b.y - 14 }}>
          {known}
        </span>
      ) : null}
    </Frame>
  )
}

function PlayStep({ stage }: StepProps) {
  const t = useT()
  const profiles = useProfiles((s) => s.profiles)
  const running = useGame((s) => s.list)
  const prelaunch = useUi((s) => s.prelaunch)
  const { mode, title, online } = useFirstTarget()
  const [gone, setGone] = useState(false)
  const started = useRef(false)
  const [jump, setJump] = useState(false)
  const timer = useRef(0)
  useEffect(() => void stage?.openPortal(), [stage])
  useEffect(() => {
    const go = () => {
      started.current = true
      setGone(true)
    }
    window.addEventListener('mc-started', go)
    return () => {
      window.removeEventListener('mc-started', go)
      window.clearTimeout(timer.current)
    }
  }, [])
  const btn = playButtonState({ modeKind: mode.kind, selected: mode.kind === 'build' ? mode.name : null, running, prelaunch })
  const busy = btn.kind === 'installing'
  // Запуск отменён или сорвался — герой возвращается из портала.
  const back = () => {
    if (started.current) return
    setJump(false)
    stage?.leave()
  }
  const was = useRef(false)
  useEffect(() => {
    if (was.current && !busy) back()
    was.current = busy
  }, [busy])
  const press = () => {
    if (busy) return cancelPrelaunch()
    if (!stage?.lively) return start()
    setJump(true)
    stage.enter()
    timer.current = window.setTimeout(start, JUMP_MS)
  }
  const start = () => {
    useLobby.getState().pick(mode)
    // Без ядра играть нечем: превью в браузере проходит те же этапы по таймеру.
    if (!hasTauri()) return startPrelaunch(title)
    // До загрузки могло не дойти (нет входа, отказ): герой не остаётся в портале.
    void Promise.resolve(playMode(mode, profiles))
      .catch(noted('first-steps-play'))
      .then(() => window.setTimeout(() => !useUi.getState().prelaunch.open && back(), 400))
  }
  return (
    <>
      <Frame
        title={t('В игру')}
        note={
          <>
            {title}
            {online ? (
              <span className="fs-online">
                <Icon id="i-users" />
                {fmtN(online)}
              </span>
            ) : null}
          </>
        }
        left={
          busy || gone ? null : (
            <button className="btn lg secondary" data-track="first_steps_change" data-sound="open" onClick={() => setScreen('playhub')}>
              {t('Сменить')}
            </button>
          )
        }
        main={
          <button className={'btn lg fs-main fs-play ' + (busy ? 'secondary' : 'primary')} data-track="play" data-src="first_steps" data-kind={mode.kind} disabled={gone || (jump && !busy)} onClick={press}>
            {busy ? null : <Icon id="i-play" flat />}
            {busy ? t('Отмена') : t('Играть')}
          </button>
        }
        right={
          busy || gone ? null : (
            <button className="btn lg secondary" data-track="first_steps_later" onClick={pauseFirstSteps}>
              {t('Позже')}
            </button>
          )
        }
      />
      {jump ? <i className="fs-flash" /> : null}
    </>
  )
}

/** Без WebGL герой и друг стоят плоскими фигурами: шаг не остаётся пустым. */
function FlatCast({ pair }: { pair: boolean }) {
  const tried = useHeroStage((s) => s.skin)
  const [own, setOwn] = useState<{ url: string; slim?: boolean } | null>(null)
  useEffect(() => {
    let alive = true
    const nick = getAccount()?.nick
    void (nick ? keptLookSkin(nick) : Promise.resolve(null)).then((k) => alive && k && setOwn({ url: k.skin, slim: k.slim }))
    return () => {
      alive = false
    }
  }, [])
  const guest = !useHasMillida()
  const nick = getAccount()?.nick
  const hero = tried ?? own ?? { url: guest && nick ? nickSkinUrl(nick) : MANNEQUIN_URL, slim: undefined }
  return (
    <div className="fs-flat">
      <span className="fs-flat-fig on">
        <FlatFigure url={hero.url} slim={hero.slim} />
      </span>
      {pair ? (
        <span className="fs-flat-fig on">
          <FlatFigure url={MANNEQUIN_URL} slim={false} />
        </span>
      ) : null}
    </div>
  )
}

const VIEW: Record<StepId, (p: StepProps) => ReactNode> = { skin: SkinStep, halo: HaloStep, friend: FriendStep, play: PlayStep }

/**
 * Первые шаги в лобби: сцена и герой лобби, всё остальное убрано. Один шаг на экране, прогресс — хотбар
 * внизу. Выход — крестик или Esc: в лобби остаётся тот же хотбар.
 */
export function FirstSteps() {
  const t = useT()
  const on = useFirstSteps((s) => s.phase === 'on')
  return on ? <Steps label={t('Первые шаги')} /> : null
}

function Steps({ label }: { label: string }) {
  const t = useT()
  const { step, settled, marks } = useFirstSteps()
  const signedIn = useHasMillida()
  const closed = signedIn ? NONE : GUEST_CLOSED
  useSettled(signedIn, closed)
  const { stage, flat } = useStage()
  const prelaunch = useUi((s) => s.prelaunch)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal.open, .v8-ov')) return
      e.preventDefault()
      pauseFirstSteps()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const plain = flat && !stage
  useEffect(() => {
    document.documentElement.classList.toggle('fs-plain', plain)
    return () => document.documentElement.classList.remove('fs-plain')
  }, [plain])

  const btn = playButtonState({ modeKind: null, selected: null, running: [], prelaunch })
  const load = btn.kind === 'installing' ? { pct: btn.pct, text: tx(btn.stage) + ' · ' + btn.pct + '%' } : null
  const View = VIEW[step]
  const skip = useMemo(
    () => (
      <button className="btn lg secondary" data-track="first_steps_skip" data-id={step} onClick={() => skipStep(closed)}>
        {t('Пропустить')}
      </button>
    ),
    [step, closed, t],
  )
  const go = (id: StepId) => {
    if (closed.includes(id)) return openAccountAdd('millida')
    if (id !== step && (marks[id] !== 'done' || id === 'skin')) goStep(id)
  }
  return (
    <section className={'fs' + (settled ? ' on' : '')} aria-label={label}>
      {settled ? <View key={step} stage={stage} flat={flat} closed={closed} skip={skip} /> : null}
      {settled && plain && step !== 'skin' ? <FlatCast pair={step === 'friend'} /> : null}
      {settled && step !== 'friend' && (step !== 'play' || !signedIn) ? <AuthorAsk /> : null}
      <Hotbar shut={closed} load={load} onPick={go} />
      <button className="fs-x" aria-label={t('Закрыть')} data-track="first_steps_close" onClick={pauseFirstSteps}>
        <Icon id="i-x" />
      </button>
    </section>
  )
}
