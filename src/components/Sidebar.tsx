import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { Head } from './Head'
import { accKindLabel } from '../lib/format'
import { getAccount, isMillidaKind, useAccounts } from '../state/accounts'
import { useGameNick } from '../state/gameNick'
import { unreadTotal, useFriends } from '../state/friends'
import { radioOn, useMusic } from '../state/music'
import { BugPx } from './BugPx'
import { GearPx } from './GearPx'
import { FEEDBACK_SHARDS, feedbackRewardReady } from './feedbackStatus'

// Окно отзыва открывают редко: его код — отдельный чанк.
const FeedbackModal = lazy(() => import('./Feedback').then((m) => ({ default: m.FeedbackModal })))
import { playSound, setSoundMode, soundMode, soundVolume } from '../lib/sound'
import { writePref } from '../lib/prefs'
import { Slider } from './Slider'
import { roomsUnreadTotal, useRooms } from '../state/rooms'
import { openMessages } from '../state/chatScreen'
import { GiftBellHost, PlayhubBar } from './hosts'
import { openCatalogHome, useHubTab } from './playhub/hubTab'
import { useTopBar } from '../state/topbar'
import { openModal, useUi } from '../state/ui'
import type { ScreenId } from '../state/ui'
import { useHasMillida } from '../state/auth'
import { usePlus } from '../state/plus'
// Кошелёк — своим чанком: его стили не идут в стартовый CSS (бюджет 419 КБ).
const WardrobeTabs = lazy(() => import('./shop/WardrobeTabs'))
const WalletBar = lazy(() => import('./WalletBar').then((m) => ({ default: m.WalletBar })))
import { PlusMark } from './premium/PlusMark'
import { onRealtime } from '../lib/realtime'
import { preloadScreen } from '../screens/registry'
import { useDaily } from '../state/daily'
import { useT } from '../i18n'
import '../styles/25-c6-shell.css'

/* Навигация как в Brawl Stars: у каждого раздела ровно один вход (владелец
   23.09.2026: «всё дублируется»). В лобби вкладок нет — разделы живут на сцене,
   здесь только кошелёк, настройки и аккаунт в углу. На остальных экранах —
   шапка с «← Лобби» и ходом запуска. Имя компонента осталось Sidebar, чтобы не
   трогать раскладку App.tsx. */
/** Две квадратные кнопки лобби: звуки интерфейса и музыка (по умолчанию играет). */
/**
 * Быстрый звук под шестерёнкой (владелец 12.10.2026: «музыку и звуки — в
 * настройки, но чтобы школьник нашёл»). Кнопок звука и музыки в полосе больше
 * нет: всё живёт в «Настройки → Звук», а навёл на шестерёнку — выключил или
 * убавил, не заходя.
 */
function QuickSound() {
  const t = useT()
  const music = useMusic((s) => radioOn(s))
  const musicLevel = useMusic((s) => s.level)
  const setMusicLevel = useMusic((s) => s.setVolume)
  const toggleMusic = useMusic((s) => s.toggleRadio)
  const [sfxLevel, setSfxLevel] = useState(soundVolume)
  const [ui, setUi] = useState(() => soundMode() === 'all')
  useEffect(() => {
    const sync = () => {
      setUi(soundMode() === 'all')
      setSfxLevel(soundVolume())
    }
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [])
  return (
    <span className="lb-vol-pop lb-quick-pop" role="group" aria-label={t('Звук')}>
      <span className="lb-vol-card lb-quick-card">
        <span className="lb-quick-row">
          <button
            className={'lb-quick-tg' + (ui ? '' : ' off')}
            aria-pressed={ui}
            aria-label={ui ? t('Выключить звуки') : t('Включить звуки')}
            data-track={ui ? 'sound_off' : 'sound_on'}
            data-notip
            data-nosound
            onClick={() => {
              const next = !ui
              setSoundMode(next ? 'all' : 'notify')
              setUi(next)
              if (next) playSound('click')
            }}
          >
            <Icon id={ui ? 'i-volume' : 'i-mute'} />
          </button>
          <Slider
            value={sfxLevel}
            min={0}
            max={100}
            width={130}
            onChange={(v) => {
              setSfxLevel(v)
              writePref('m-sound-vol', String(v))
              playSound('click')
            }}
          />
          <b>{sfxLevel + '%'}</b>
        </span>
        <span className="lb-quick-row">
          <button
            className={'lb-quick-tg' + (music ? '' : ' off')}
            aria-pressed={music}
            aria-label={music ? t('Выключить музыку') : t('Включить музыку')}
            data-track={music ? 'music_off' : 'music_on'}
            data-notip
            onClick={() => toggleMusic()}
          >
            <Icon id={music ? 'i-music' : 'i-music-off'} />
          </button>
          <Slider value={musicLevel} min={0} max={100} width={130} onChange={setMusicLevel} />
          <b>{musicLevel + '%'}</b>
        </span>
      </span>
    </span>
  )
}

/** Вкладки хаба в верхней полосе: «Сборки» (своё и рекомендации) и «Каталог» (разделы с фильтрами, как на сайте); поиск — справа. */
export function HubTopTabs({ libLabel }: { libLabel?: string }) {
  const t = useT()
  const all = useHubTab((s) => s.all)
  const go = (v: boolean) => {
    if (v === all) return
    if (v) openCatalogHome()
    else useHubTab.getState().setAll(false)
    const c = document.querySelector('.content')
    if (c) c.scrollTop = 0
  }
  return (
    <div className="tb-tabs" role="tablist" aria-label={t('Во что играем')}>
      <button role="tab" aria-selected={!all} className={'btn md tb-tab ' + (!all ? 'primary on' : 'secondary')} data-sound="nav" data-track="hub_tab_library" onClick={() => go(false)}>
        <Icon id="i-box2" /> {libLabel ?? t('Сборки')}
      </button>
      <button role="tab" aria-selected={all} className={'btn md tb-tab ' + (all ? 'primary on' : 'secondary')} data-sound="nav" data-track="hub_tab_resources" onClick={() => go(true)}>
        <Icon id="i-grid" /> {t('Каталог')}
      </button>
      {/* Поиск — слой на весь экран (HubOmni в PlayHub); «/» и Ctrl K открывают его же. */}
      <button className="btn md secondary tb-tab tb-search" aria-label={t('Поиск')} data-sound="open" data-track="hub_search" onClick={() => window.dispatchEvent(new Event('m-search-open'))}>
        <Icon id="i-search" />
      </button>
    </div>
  )
}

/** Название раздела по центру верхней полосы (владелец 17.12.2026: «← Лобби» слева, заголовок по центру, без серой полосы). */
const SCREEN_TITLE: Partial<Record<ScreenId, string>> = {
  premium: 'Премиум',
  plus: 'Millida PLUS',
  builds: 'Сборки',
  servers: 'Серверы',
  skins: 'Гардероб',
  rubies: 'Гардероб',
  friends: 'Друзья',
  top: 'Топ',
  chat: 'Сообщения',
  hosting: 'Хостинг',
  settings: 'Настройки',
}

export function Sidebar({ onNav }: { onNav: (s: ScreenId) => void }) {
  const t = useT()
  const screen = useUi((s) => s.screen)
  const topBack = useTopBar((s) => s.back)
  const topBare = useTopBar((s) => s.bare)
  // Заголовок плавающей строки прячется, когда страница уехала вниз, и возвращается у верха (владелец 18.12.2026).
  useEffect(() => {
    let raf = 0
    const sync = () => {
      raf = 0
      const c = document.querySelector('.app > .content') as HTMLElement | null
      document.documentElement.classList.toggle('tb-scrolled', !!c && c.scrollTop > 48)
    }
    const on = () => {
      if (!raf) raf = requestAnimationFrame(sync)
    }
    document.addEventListener('scroll', on, { capture: true, passive: true })
    // Не здесь: прокрутку пришлось бы читать посреди смены экрана.
    on()
    return () => {
      document.removeEventListener('scroll', on, { capture: true })
      cancelAnimationFrame(raf)
    }
  }, [screen])
  const friends = useFriends((s) => s.friends)
  const reqIn = useFriends((s) => s.reqIn)
  const rooms = useRooms((s) => s.rooms)
  const millida = useHasMillida()
  const plusActive = usePlus((s) => s.active)
  const plusTier = usePlus((s) => s.tier)
  useAccounts()
  const acc = getAccount()
  const gameName = useGameNick((s) => s.name)
  // The Millida game profile has its own name, and that is what the server sees.
  const inGameNick = acc && isMillidaKind(acc.kind) && gameName ? gameName : acc ? acc.nick : ''
  const chipRef = useRef<HTMLDivElement>(null)
  const [fbOpen, setFbOpen] = useState(false)
  const fbReward = !fbOpen && feedbackRewardReady()
  useEffect(() => {
    void usePlus.getState().load()
  }, [millida])

  useEffect(() => onRealtime('account', () => void usePlus.getState().load()), [])

  // Непрочитанное в группах считается тем же счётчиком: для человека это одно
  // и то же «мне написали», а не два разных места.
  const frAlerts = millida ? unreadTotal(friends) + roomsUnreadTotal(rooms) + reqIn.length : 0

  const lobby = screen === 'play'
  const titled = !lobby && screen !== 'playhub' && screen !== 'rubies' && !!SCREEN_TITLE[screen]
  // Styles read these classes. `.app:has(.topbar…)` said the same, but was weighed again on every change inside the window:
  // each card that came or was hovered cost a new look at all the others (24.12.2026: 200 times over one scroll of the shop).
  useLayoutEffect(() => {
    const app = document.getElementById('scr-app')
    app?.classList.toggle('is-inner', !lobby)
    app?.classList.toggle('is-titled', titled)
  }, [lobby, titled])
  useLayoutEffect(() => () => document.getElementById('scr-app')?.classList.remove('is-inner', 'is-titled'), [])

  if (lobby) {
    const onlineList = friends.filter((f) => f.online)
    const online = onlineList.length
    const unread = (millida ? unreadTotal(friends) + roomsUnreadTotal(rooms) : 0)
    const badge = (n: number) => (n ? <span className="lb-badge">{n > 99 ? '99+' : n}</span> : null)
    return (
      /* Лобби (правка владельца 23.09.2026, 21:00): справа вверху — отдельные
         кнопки, как в Brawl Stars. С 12.10.2026 их четыре: друзья (в сети,
         заявки и непрочитанное одним счётчиком — чат открывается оттуда же),
         аккаунт, отзыв, настройки (под шестерёнкой — быстрый звук). */
      <>
      <header className="topbar is-lobby">
        <div className="lb-btns">
          {/* В лобби кошелька нет (владелец 18.12.2026, 02:39) — только на остальных экранах. */}
          {/* Друзья — первыми, аккаунт за ними: друзей смотрят постоянно,
              аккаунт меняют редко (владелец 24.09.2026, 07:47). Лица тех, кто в сети, внахлёст (как пати в Fortnite):
              живые головы вместо контурной иконки. Никого — серые Стив и Алекс. */}
          <span className="lb-badge-wrap">
            <button
              className="lb-btn lb-friends"
              data-sound="nav"
              data-track={unread && !reqIn.length ? 'nav_messages' : 'nav_friends'}
              aria-label={unread ? t('Друзья, в сети {online}, непрочитанных {unread}', { online, unread }) : t('Друзья, в сети {online}', { online })}
              onMouseEnter={() => preloadScreen(unread ? 'chat' : 'friends')}
              onClick={() => (unread && !reqIn.length ? openMessages() : onNav('friends'))}
            >
              <span className={'lb-heads' + (online ? '' : ' off')} aria-hidden="true">
                {(online ? onlineList.slice(0, 3) : [{ userId: 's', nickname: 'MHF_Steve' }, { userId: 'a', nickname: 'MHF_Alex' }]).map((f) => (
                  <Head key={f.userId} nick={f.nickname || 'MHF_Steve'} src={'avatarUrl' in f ? f.avatarUrl : undefined} size={36} className="lb-head" />
                ))}
              </span>
              <span className="lb-txt">
                <b>{online}</b>
                <i>{t('в сети')}</i>
              </span>
            </button>
            {badge(reqIn.length + unread)}
          </span>
          <div
            className="lb-btn lb-acc account"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.defaultPrevented && e.target === e.currentTarget) e.currentTarget.click()
            }}
            aria-label={t('Аккаунты')}
            data-track="nav_accounts"
            data-private
            ref={chipRef}
            onClick={() => openModal('amModal')}
          >
            <span className={'ava' + (plusActive ? ' is-plus' : '')}>
              <Head
                nick={inGameNick || 'MHF_Steve'}
                kind={acc ? acc.kind : undefined}
                src={acc && acc.avatar}
                size={56}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            </span>
            <span className="lb-acc-txt">
              <span className="acc-nick-row">
                <span className="acc-nick">{inGameNick || t('Гость')}</span>
                <NickStreak />
              </span>
              {plusActive ? (
                <PlusMark tier={plusTier === 'DIAMOND' ? 'DIAMOND' : 'PLUS'} height={14} className="lb-pmark-badge" />
              ) : (
                <i>{acc ? accKindLabel(acc.kind) : t('Войти')}</i>
              )}
            </span>
          </div>
          {/* Отзыв и баги — зелёный «жучок» между чатом и настройками (16:41). */}
          <button
            className={'lb-btn lb-fb' + (fbReward ? ' has-gift' : '')}
            data-sound="open"
            data-track="nav_feedback"
            aria-label={t('Отзыв о лаунчере')}
            onClick={() => setFbOpen(true)}
          >
            <BugPx size={26} light />
            {fbReward ? <span className="lb-fb-gift">+{FEEDBACK_SHARDS}</span> : null}
          </button>
          {fbOpen ? (
            <Suspense fallback={null}>
              <FeedbackModal onClose={() => setFbOpen(false)} />
            </Suspense>
          ) : null}
          <span className="lb-vol lb-quick">
            <button
              className="lb-btn"
              aria-label={t('Настройки')}
              data-notip
              data-track="nav_settings"
              data-screen="settings"
              onMouseEnter={() => preloadScreen('settings')}
              onClick={() => onNav('settings')}
            >
              <GearPx size={26} />
            </button>
            <QuickSound />
          </span>
          <GiftBellHost />
        </div>
      </header>
      </>
    )
  }

  return (
    /* Внутренние экраны: только шапка — возврат в лобби, ход запуска, рубины.
       Название раздела не пишем: у каждого экрана свой заголовок. Вкладок
       разделов нет: в другой раздел — через лобби, как в Brawl Stars. */
    <header className={'topbar tb-clear' + (titled ? ' tb-titled' : '')}>
      <button
        className="tb-back"
        data-screen="play"
        data-sound="nav"
        data-track={topBack ? 'nav_back' : 'nav_play'}
        onClick={() => (topBack ? topBack() : onNav('play'))}
        aria-label={topBack ? t('Назад') : t('Лобби')}
      >
        {/* Только стрелка, без слова (владелец 18.12.2026). */}
        <Icon id="i-chev-l" />
      </button>
      {/* «Библиотека | Ресурсы» — в самой верхней полосе, по центру
          (владелец 24.09.2026, 17:24). */}
      {screen === 'playhub' && !topBare ? <HubTopTabs /> : null}
      {screen === 'rubies' ? (
        <Suspense fallback={null}>
          <WardrobeTabs />
        </Suspense>
      ) : null}
      {screen !== 'playhub' && screen !== 'rubies' && SCREEN_TITLE[screen] ? <b className="tb-title">{t(SCREEN_TITLE[screen]!)}</b> : null}
      <div className="tb-right">
        {/* Число новых — только вместе со значком чата, нажатие открывает друзей; в магазине его нет (владелец 23.12.2026: «что значит эта пять?»). */}
        {frAlerts && screen !== 'rubies' && screen !== 'friends' ? (
          <span className="tb-chat">
            <button className="tb-icon" data-screen="friends" data-sound="nav" data-track="top_chat" title={t('Новые сообщения и заявки')} aria-label={t('Новые сообщения и заявки')} onClick={() => onNav('friends')}>
              <Icon id="i-msg" />
            </button>
            <span className="tb-badge" aria-hidden="true">{frAlerts > 99 ? '99+' : frAlerts}</span>
          </span>
        ) : null}
        {screen === 'playhub' && !topBare ? <PlayhubBar /> : null}
        {/* Слот верхней полосы: магазин и хостинг ставят сюда баланс и действия,
            на один уровень с «← Лобби» (владелец 25.09.2026: убрать крупный
            заголовок, кошелёк — наверх). Экран заполняет его через TopbarPortal. */}
        {/* Каталог и сборки — без кошелька и «Стать PLUS»: это не магазин (владелец 20.12.2026). */}
        {screen !== 'playhub' && screen !== 'mods' ? (
          <Suspense fallback={null}>
            <WalletBar />
          </Suspense>
        ) : null}
        <span className="tb-slot" id="tbSlot" />
      </div>
    </header>
  )
}

/**
 * Огоньки серии — у ника в плашке аккаунта (владелец 11.10.2026: «огоньки
 * около никнейма»). Сегодня день ещё не засчитан — огонь погашен.
 */
function NickStreak() {
  const t = useT()
  const status = useDaily((s) => s.status)
  const n = status?.streak ?? 0
  if (n <= 0) return null
  return (
    <span key={n} className={'acc-streak' + (status?.activeToday === false ? ' pending' : '')} data-tip={t('Серия: {n} дн.', { n })}>
      <Icon id="i-flame" />
      <b>{n}</b>
      <span className="mk-px-ring" aria-hidden="true" />
    </span>
  )
}
