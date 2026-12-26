import { Suspense, lazy, useEffect } from 'react'
import { Keep } from './motion/Keep'
import { useShown } from './motion/useShown'
import { bisectTakesCrash } from './state/bisect'
import { SvgSprite } from './components/SvgSprite'
import { Titlebar } from './components/Titlebar'
import { HubTopTabs, Sidebar } from './components/Sidebar'
import { useLayout } from './state/layout'
import type { ScreenId } from './state/ui'
import { openShopAt } from './lib/openShopAt'
import { LaunchToast, Toast } from './components/Toast'
import { initChatScreen } from './state/chatScreen'
// Screens are mounted only while open, and their chunks are prewarmed after boot
// so switching tabs stays instant.
import {
  Builds,
  ClassicHome,
  Friends,
  Top,
  Hosting,
  Messages,
  Mods,
  PlayHub,
  Play,
  Premium,
  Plus,
  Rubies,
  Servers,
  Settings,
  Skins,
  preloadScreens,
} from './screens/registry'
// Раскладка «Классика» — выбор в настройках, у остальных её код не нужен.
const ClassicSidebar = lazy(() => import('./components/ClassicSidebar').then((m) => ({ default: m.ClassicSidebar })))
const InstancePage = lazy(() => import('./modals/InstancePage').then((m) => ({ default: m.InstancePage })))
const ChestOpenHost = lazy(() => import('./components/daily/ChestOpen').then((m) => ({ default: m.ChestOpenHost })))
// Kept out of the startup bundle: most sessions never open them, and each is mounted
// on its first opening and stays mounted so the closing transition still plays.
const ProjectModal = lazy(() => import('./modals/Project').then((m) => ({ default: m.ProjectModal })))
const NewBuildModal = lazy(() => import('./modals/NewBuild').then((m) => ({ default: m.NewBuildModal })))
const OnboardingModal = lazy(() => import('./modals/Onboarding').then((m) => ({ default: m.OnboardingModal })))
import { gameStepPending, hasGameAccount, useFirstRun } from './state/firstRun'
import { UpdateBanner } from './components/UpdateBanner'
import { PartyHost } from './components/party/PartyHost'
import { ChatNotify } from './components/ChatNotify'
import {
  AccountAddModal,
  AccountManagerModal,
  BuildPicker,
  VisualsPicker,
  BuyModal,
  RubyTopupModal,
  CallPanel,
  CommandPalette,
  ConfirmModal,
  CrashModal,
  BisectWizard,
  ImageLightbox,
  DepPlanModal,
  ServerModsModal,
  ProfileHost,
  ImportModal,
  Login,
  MigrateBuildModal,
  LiveLog,
  MilliDock,
  ModpackVersionsOverlay,
  MoveBuildsModal,
  PackCodeHost,
  PackKeyHost,
  AnnounceHost,
  PixelTip,
  PlayhubBar,
  RewardHost,
  FirstStepsBack,
  GiftOpenHost,
  GameChestHost,
  GiftForHost,
  PlusTermHost,
  RoomModals,
  ScreenshotsOverlay,
  ServerDetail,
  Tour,
  LagCard,
  LobbyKeeper,
  McNewsModal,
  WallpaperLibrary,
  WishWatch,
  PayQrHost,
  ResizeEdges,
} from './components/hosts'
import { Installs } from './components/Installs'
import { PackDrop } from './components/PackDrop'
import { initInstalls, useInstalls } from './state/installs'
import { syncNativeTexts } from './lib/nativeTexts'
import { initCalls } from './state/call'
import { loadProfileSettings } from './ipc/commands'
import { pushChatNotify } from './state/chatNotify'
import { notifyAudible, notifyShown } from './state/notifyPrefs'
import { createPresenceMemo, presenceEvents, presenceText, presenceTitle } from './state/presenceNotify'
import { initDesktopToasts, showAwayCard, showDesktopToast } from './lib/desktopToast'
import { parseInvite } from './lib/invite'
import { parseCallLog } from './lib/call/callLog'
import { markPreview, parseMark } from './lib/waypointShare'
import { effectiveNick, getAccount, getMillidaAccount, hydrateAccountsFromCore, restoreAccounts, useAccounts } from './state/accounts'
import { startAccountsBridge } from './state/accountsBridge'
import { markMillidaEver, millidaEver, useOnboarding } from './state/onboarding'
import { useEverTrue } from './lib/everTrue'
import { initAccent } from './lib/accent'
import { initDensity } from './lib/density'
import { refreshGameNick } from './state/gameNick'
import { warmHeads } from './lib/heads'
import { Guard, WindowGuard } from './components/Guard'
import { useUi, closeModal, setScreen as gotoScreen, showToast } from './state/ui'
import { modalToClose, openLayers, overlayOpen } from './lib/escClose'
import { useTopBar } from './state/topbar'
import { installModalFocus } from './lib/modalFocus'
import { useWallpaper } from './state/wallpaper'
import { loadLiveRating } from './state/servers'
import { appendChatMessage, applyChatMessage, applyTypingPush, loadFriends, openRoomChat, useFriends } from './state/friends'
import { bumpRoom, loadRooms, nickInRooms, roomById, useRooms, type VoiceMember } from './state/rooms'
import type {
  ChatAttachment,
  ChatMessage,
  ChatReaction,
  ChatReplyPreview,
  Friend,
  FriendRequest,
} from './state/friends'

interface PolledMessage {
  id?: string
  from: string
  fromNick?: string
  text?: string
  ts?: number
  attachment?: ChatAttachment | null
  replyTo?: ChatReplyPreview | null
  reactions?: ChatReaction[]
}

/// Правка, удаление и реакция приходят целым сообщением с пометкой, чья это
/// переписка: применяем только к открытой, остальное подтянет её загрузка.
type PolledUpdate = ChatMessage & { peer: string }

interface PolledRead {
  userId: string
  readAt: number
}

type PolledRoomMessage = PolledMessage & { roomId: string; id?: string; deleted?: boolean }

interface RoomPoll {
  roomMessages?: PolledRoomMessage[]
  roomUpdates?: PolledRoomMessage[]
  roomTyping?: { roomId: string; users: string[] }[]
  roomVoice?: { roomId: string; members: VoiceMember[] }[]
}

/**
 * Дельта групп из общего опроса. Открытая группа получает сообщение в ленту,
 * закрытая — счётчик и карточку уведомления: то же поведение, что у лички,
 * потому что человеку всё равно, откуда пришло сообщение.
 */
function applyRoomPoll(r: RoomPoll) {
  const rooms = useRooms.getState()
  ;(r.roomMessages || []).forEach((m) => {
    const f = useFriends.getState()
    const open = f.chatOpen && f.chatRoom === m.roomId
    if (open) {
      appendChatMessage({
        id: m.id,
        text: String(m.text || ''),
        ts: m.ts,
        from: m.from,
        fromNick: m.fromNick,
        attachment: m.attachment || null,
        replyTo: m.replyTo || null,
        reactions: m.reactions || [],
      })
      if (notifyAudible('room')) playSound('notify')
      void api('/friends/rooms/' + encodeURIComponent(m.roomId) + '/read', { method: 'POST' }).catch(() => {})
      bumpRoom(m.roomId, m.ts || Date.now(), false)
      return
    }
    bumpRoom(m.roomId, m.ts || Date.now(), true)
    const title = roomById(m.roomId)?.title || t('Группа')
    const nick = m.fromNick || ''
    pushChatNotify({
      uid: m.roomId,
      nick: title,
      text: (nick ? nick + ': ' : '') + previewOf(m),
      kind: 'room',
      actionLabel: t('Открыть группу'),
      action: () => void openRoomChat(m.roomId, title),
    })
    if (notifyShown('room')) {
      const card = {
        uid: m.roomId,
        nick: title,
        text: (nick ? nick + ': ' : '') + previewOf(m),
        ts: m.ts || Date.now(),
        kind: 'msg' as const,
        open: 'room' as const,
      }
      showAwayCard(card, useGame.getState().list.length > 0)
    }
  })
  ;(r.roomUpdates || []).forEach((u) => {
    if (useFriends.getState().chatRoom === u.roomId) applyChatMessage(u as ChatMessage)
  })
  ;(r.roomVoice || []).forEach((v) => rooms.setVoice(v.roomId, v.members))
  const f = useFriends.getState()
  if (f.chatRoom) {
    const mine = (r.roomTyping || []).find((t) => t.roomId === f.chatRoom)
    polledRoomTypers = { roomId: f.chatRoom, users: mine?.users || [], at: Date.now() }
    showRoomTypers(f.chatRoom)
  }
}

let polledRoomTypers: { roomId: string; users: string[]; at: number } = { roomId: '', users: [], at: 0 }
const pushedRoomTypers = new Map<string, Map<string, number>>()

function showRoomTypers(roomId: string) {
  const f = useFriends.getState()
  if (f.chatRoom !== roomId) return
  const now = Date.now()
  // A poll snapshot only vouches for a typer as long as the server's typing flag lives.
  const fresh = polledRoomTypers.roomId === roomId && now - polledRoomTypers.at < TYPING_FALLBACK_MS
  const users = mergeTypers(fresh ? polledRoomTypers.users : [], pushedRoomTypers.get(roomId) || new Map<string, number>(), now)
  f.set({ chatTypers: users.map((id) => nickInRooms(id) || t('Кто-то')) })
}

function applyRoomTypingPush(p: RoomTypingPush) {
  const now = Date.now()
  const hold = typingHoldMs(p.until, now)
  const room = pushedRoomTypers.get(p.roomId) || new Map<string, number>()
  for (const [id, until] of room) if (until <= now) room.delete(id)
  room.set(p.from, now + hold)
  pushedRoomTypers.set(p.roomId, room)
  showRoomTypers(p.roomId)
  setTimeout(() => showRoomTypers(p.roomId), hold + 50)
}

function previewOf(m: PolledMessage): string {
  const text = String(m.text || '')
  if (m.attachment?.kind === 'voice') return t('Голосовое сообщение')
  if (m.attachment?.kind === 'image') return t('Картинка')
  const call = parseCallLog(text)
  if (call) return call.outcome === 'done' ? t('Звонок завершён') : t('Пропущенный звонок')
  const mark = parseMark(text)
  if (mark) return markPreview(mark)
  return parseInvite(text) ? t('Приглашение на сервер') : text
}
import { refreshPlayStats, rememberServerName, serverNameFor, watchPlaytimeWhileRunning } from './state/playStats'
import { claimJoin, watchJoinClaims } from './lib/joinClaim'
import { quickJoin } from './lib/joinServer'
import { findProfile, refreshProfiles } from './state/profiles'
import { gameCrashData, heapFacts } from './lib/crashEvent'
import { buildTag } from './lib/telemetryPrivacy'
import { initMusic, startMusicAfterLogin, stopMusicNow } from './state/music'
import { initSounds, playSound } from './lib/sound'
import { initUiTracking } from './lib/uiTrack'
import { initWindowResume, windowReopened } from './lib/windowResume'
import { initCli } from './lib/cli'
import { initSessionKick } from './lib/sessionKick'
import { initA11y } from './lib/a11y'
import { initGameInvites } from './lib/gameInvite'
import { initOverlayLink } from './lib/overlayLink'
import { initStreakReminder } from './lib/streakReminder'
import { initAutostart } from './lib/autostart'
import { initStreakActivity } from './lib/streakActivity'
import { useMods } from './state/mods'
import { refreshMsAccounts } from './state/msLogin'
import { enterApp, noAccountReason, showLogin } from './lib/session'
import { initSecrets, refreshSessionState, type SessionCheck } from './lib/secure'
import { listenBuildHealed, listenEarlyWindow, listenGameCrash, listenGameExit, listenGameServer, listenGameStuck, listenGameWindow, listenLaunchWarning, listenDepSteps, listenModProblems, listenPackAccessLost, listenTrayExit } from './ipc/events'
import { useCrash } from './state/crash'
import { fixMark, forgetCrash, rememberCrash } from './lib/crashMemory'
import { exitToastWithFps } from './lib/gfxFpsToast'
import { sendCompatSignal } from './lib/compatSignal'
import { syncRunningGame, useGame } from './state/game'
import { watchPromo } from './state/promo'
import { watchArcania2 } from './lib/arcaniaRelease'
import { watchPromoServers } from './lib/promoServers'
import { startLiveLog } from './components/liveLogStore'
import { hideBoot } from './lib/boot'
import { frontendReady } from './ipc/commands'
import { initTelemetry, track, trackAppExit } from './lib/telemetry'
import { screenPainted } from './lib/screenOpen'
import { reportWebviewFailure, setLauncherIdleMemory, watchWebviewContext } from './lib/webviewHealth'
import { onRenderGate, renderLive } from './lib/renderGate'
import { currentDeviceTier } from './lib/deviceTier'
import { liteOn } from './lib/liteMode'
import { flushPrefs, hydratePrefs, readPref } from './lib/prefs'
const checkOfflineEntry = () => import('./lib/offlineEntry').then((m) => m.checkOfflineEntry())
const launchedModsSet = (profile: string) => import('./lib/modsSet').then((m) => m.launchedSet(profile)).catch(() => '')

/// The window may be unloaded and rebuilt while the game runs (lib/window.ts): the
/// start time has to outlive the page for the exit's duration and «calm» check.
/** Ядро не ответило о сессии: столько раз переспросить на старте (сессии нет — один раз); паузы перед первым и следующими. */
const START_RECHECKS = 5
const START_FIRST_RECHECK_MS = 1500
const START_RECHECK_MS = 10_000
// Alt-tabbing 30k launchers must not turn into a wave of /friends requests on an ailing API.
const FRIENDS_ON_VISIBLE_GAP_MS = 60_000

const GAME_START_KEY = 'm-game-started-at'
const readGameStart = (): number => {
  try {
    const v = Number(localStorage.getItem(GAME_START_KEY) || 0)
    return v > 0 && Date.now() - v < 86_400_000 ? v : 0
  } catch {
    return 0
  }
}
const storeGameStart = (at: number) => {
  try {
    if (at) localStorage.setItem(GAME_START_KEY, String(at))
    else localStorage.removeItem(GAME_START_KEY)
  } catch {}
}
let gameStartedAt = readGameStart()
/** Когда запускали в последний раз. Не обнуляется выходом: событие выхода приходит и раньше события вылета. */
let lastGameStartAt = gameStartedAt
import { flushNativeCrashes, installErrorHandlers, reportGameCrash } from './lib/crash'
// The updater (~30 KB with its Tauri plugins) is its own chunk: the check never holds the first frame (updater.ts).
// `updater` is filled once the chunk arrives (at boot, before any window close), so the exit handlers stay synchronous.
let updater: typeof import('./lib/updater') | null = null
const loadUpdater = () => import('./lib/updater').then((m) => (updater = m))
const updateReady = () => !!updater && updater.updateReady()
const installUpdateOnExit = () => (updater ? updater.installUpdateOnExit() : Promise.resolve(false))
import { pickReplies, replyText } from './lib/bugReplies'
import { BootUpdate } from './components/BootUpdate'
import { Welcome } from './components/Welcome'
import { adoptRunningGame, beatAfterReconnect, gameSession, gameWindowNever, gameWindowShown, heartbeat, launchInProgress, ramMbFor, reconcileGameSession, setGameSession, updateSessionServer } from './lib/launch'
import { POLL_BASE_MS, pollIntervalFrom } from './lib/pollPace'
import { retryAfterFrom } from './lib/net/backoff'
import { beatFallbackDelayMs, catchUpDelayMs, fallbackDelayMs, friendsPollDelayMs, friendsPollWait, pokeGate, safetyRefresh } from './lib/realtimePace'
import {
  isPresenceTracked,
  isRealtimeLive,
  onRealtime,
  onRealtimeData,
  onRealtimeLiveChange,
  onPresenceModeChange,
  onRealtimeSettled,
  retainRealtime,
} from './lib/realtime'
import { initRealtimeRelay } from './lib/realtimeRelay'
import {
  TYPING_FALLBACK_MS,
  mergeTypers,
  readPresencePush,
  readRoomTypingPush,
  readTypingPush,
  typingHoldMs,
  withPresence,
  type RoomTypingPush,
} from './lib/friendsPush'
import { hideLauncherToTray, initTray, restoreLauncher, restoreOnGameExit, trayCloseEnabled } from './lib/window'
import { SESSION_EXPIRED_EVENT, api, hasMillidaAccount } from './lib/api'
import { hasTauri, tauri } from './ipc/tauri'
import type { UnlistenFn } from './ipc/tauri'
import { syncLocaleFromPrefs, t, useT } from './i18n'
import { awakeInterval } from './lib/renderGate'

function joinAction(f: Friend): (() => void) | undefined {
  const addr = f.serverIp || ''
  if (!addr) return undefined
  const name = f.serverName || (f.nickname ? t('Сервер {nick}', { nick: f.nickname }) : t('Сервер друга'))
  return () => {
    rememberServerName(addr, name)
    void quickJoin(addr, name).catch(() => {})
  }
}

/// One card per batch, Steam-style: a poll tick that brings five friends online
/// used to stack five toasts and five sounds.
function announcePresence(list: Friend[], kind: 'play' | 'online') {
  if (!list.length || !notifyShown(kind)) return
  const head = list[0]
  const card = {
    uid: kind + ':' + head.userId,
    nick: presenceTitle(list),
    text: presenceText(list, kind),
    ts: Date.now(),
    kind,
    nicks: list.map((f) => f.nickname || t('Друг')),
    open: 'friends' as const,
  }
  if (showDesktopToast(card)) {
    if (notifyAudible(kind)) playSound('notify')
    return
  }
  const join = list.length === 1 && kind === 'play' ? joinAction(head) : undefined
  pushChatNotify({
    uid: card.uid,
    nick: card.nick,
    text: card.text,
    kind,
    actionLabel: join ? t('Зайти к нему') : t('Открыть друзей'),
    action: join || (() => gotoScreen('friends')),
  })
}

const presenceMemo = createPresenceMemo()

function notifyPresence(before: Friend[], now: Friend[]) {
  const { started, cameOnline } = presenceEvents(before, now, presenceMemo)
  announcePresence(started, 'play')
  announcePresence(cameOnline, 'online')
}

/** Пока грузится кусок экрана — серые строки, а не пустое окно под шапкой. */
/// Sits inside the screens' Suspense boundary, so it mounts only once the new screen's code has
/// loaded and its content is committed; the next frame after that is "the screen is open".
function ScreenOpenProbe({ screen }: { screen: ScreenId }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      setTimeout(() => {
        const opened = screenPainted(screen)
        if (opened) track('perf', { what: 'screen_open', screen: opened.screen, from: opened.from, ms: opened.ms, visit: opened.visit })
      }, 0),
    )
    return () => cancelAnimationFrame(frame)
  }, [screen])
  return null
}

/** Экран ещё грузится: ряд плиток под верхней строкой, а не полоски поверх кнопки «назад». */
function ScreenSkeleton() {
  return (
    <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 16, padding: '80px 16px 0' }}>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <span key={i} className="skel" style={{ height: 180, borderRadius: 0, clipPath: 'var(--px-10)', ['--px-n' as string]: '10px' }} />
      ))}
    </div>
  )
}

export function App() {
  // Subscribes the shell to language changes; long-lived effects below read the global t, not a captured one.
  useT()
  const classic = useLayout((st) => st.layout === 'classic')
  // Subscribe field by field: subscribing to the whole store re-rendered the active
  // screen on every toast, animation frame and install progress event.
  const logged = useUi((s) => s.logged)
  const setScreen = useUi((s) => s.setScreen)
  const shown = useShown()
  const instanceMounted = useUi((s) => s.modals.bsModal.open || s.modals.bsModal.vis)
  const projectOpen = useUi((s) => s.modals.pjModal.open || s.modals.pjModal.vis)
  const projectMounted = useEverTrue(projectOpen)
  const newBuildOpen = useUi((s) => s.modals.nbModal.open || s.modals.nbModal.vis)
  const newBuildMounted = useEverTrue(newBuildOpen)
  const onboardingOpen = useOnboarding((s) => s.open)
  const onboardingMounted = useEverTrue(onboardingOpen)

  useEffect(() => {
    // Until this lands, the native watchdog treats the window as blank and
    // restarts it with a clean profile, then without the GPU.
    void frontendReady().then((mode) => {
      // Rare: the module stays out of the start bundle.
      if (mode?.emergency) void import('./lib/emergencyMode').then((m) => m.enterEmergencyMode())
    })
    installErrorHandlers()
    initChatScreen()
    void initAccent()
    void initDensity()
    initTray()
    initMusic()
    initSounds()
    initUiTracking(
      () => useUi.getState().screen,
      (cb) => useUi.subscribe((st, prev) => cb(st.screen, prev.screen)),
    )
    watchWebviewContext(
      () => useUi.getState().screen,
      (cb) => useUi.subscribe((st, prev) => void (st.screen !== prev.screen && cb(st.screen))),
    )
    void initDesktopToasts()
    void initAutostart()
    initWindowResume()
    initCli()
    initSessionKick()
    initA11y()
    initGameInvites()
    initOverlayLink()
    initInstalls()
    syncNativeTexts()
    // Сборки обновляются только при «Играть» (владелец 08.10.2026: фоновая докачка мешала) — initPackAutoUpdate не запускаем.
    const releaseRealtime = retainRealtime()
    const stopRelay = initRealtimeRelay()
    initCalls()
    const stopPromo = watchPromo()
    const stopArcania2 = watchArcania2(() => void import('./components/arcania/ArcaniaCard').then((m) => m.warmArcaniaCover()))
    const stopStreakReminder = initStreakReminder()
    // Its own chunk: the startup set is at its size budget (scripts/check-startup-budget.mjs).
    let stopPlusReminder: (() => void) | null = null
    let plusReminderOff = false
    void import('./lib/plusReminder')
      .then((m) => {
        if (!plusReminderOff) stopPlusReminder = m.initPlusReminder()
      })
      .catch(() => {})
    const stopStreakActivity = initStreakActivity()
    const stopPromoServers = watchPromoServers()
    let stopGiftWatch: (() => void) | null = null
    let giftWatchOff = false
    void import('./state/giftWatch')
      .then((m) => {
        if (!giftWatchOff) stopGiftWatch = m.initGiftWatch()
      })
      .catch((err) => console.warn('[gifts] watch', err))
    // The update never holds the start: screens warm up at once, the check runs next to them,
    // and only a release the manifest calls critical takes the window over (updater.ts).
    // По одному, в простое и после первого движения мыши; на слабом ПК — только два самых вероятных.
    preloadScreens(
      () => useUi.getState().screen,
      () => currentDeviceTier() === 'low' || liteOn(),
    )
    void loadUpdater().then((m) => {
      m.setUpdateBusyProbe(() => launchInProgress() || Object.values(useInstalls.getState().tasks).some((x) => x.state === 'run'))
      void m.bootUpdate()
    })
    const updPoll = setInterval(() => updater?.pollUpdate(), 1_800_000)
    // The launcher can sit in the tray longer than an MC token lives, so refresh
    // near-expiry accounts periodically.
    const msPoll = setInterval(() => {
      void refreshMsAccounts()
    }, 1_800_000)
    let friendsAskedAt = -FRIENDS_ON_VISIBLE_GAP_MS
    const onVisible = () => {
      if (document.hidden) {
        void flushPrefs()
        setLauncherIdleMemory(true)
        return
      }
      setLauncherIdleMemory(false)
      if (performance.now() - friendsAskedAt >= FRIENDS_ON_VISIBLE_GAP_MS) {
        friendsAskedAt = performance.now()
        void loadFriends()
      }
      heartbeat()
    }
    document.addEventListener('visibilitychange', onVisible)
    // В трее и под игрой окно для WebView2 остаётся видимым, visibilitychange не
    // приходит: кэши вебвью отдаются игре и тогда, но не на каждый alt-tab.
    let idleMemory = 0
    const offIdleMemory = onRenderGate(() => {
      window.clearTimeout(idleMemory)
      if (renderLive()) {
        if (!document.hidden) setLauncherIdleMemory(false)
        return
      }
      idleMemory = window.setTimeout(() => {
        if (!renderLive()) setLauncherIdleMemory(true)
      }, 30_000)
    })
    const onLeave = () => void flushPrefs()
    window.addEventListener('pagehide', onLeave)
    const safety = setTimeout(hideBoot, 4000)
    // The "logged in at least once" flag lives in the durable prefs file, so the
    // disk copy has to land before boot decides whether this account may skip login.
    // No way in without a Millida account (owner 27.10.2026: no guest mode, sign-in only).
    // The browser preview (dev only) has neither the core nor a sign-in.
    const preview = import.meta.env.DEV && !hasTauri()
    // Решение о входе ничего не стирает: showLogin только открывает экран входа (lib/session).
    // «Не смогли проверить» — не «сессии нет» (04.11.2026: «разлогинивает»): ядро не ответило
    // или хранилище на миг занято (антивирус) — спрашиваем ещё, а не уводим на вход.
    // Оболочка уже открыта, пока ядро молчало: при подтверждении сессии только догружаем данные.
    let entered = false
    const decide = (check: SessionCheck, rechecks: number) => {
      const acc = getAccount()
      const millida = getMillidaAccount()
      if (millida) markMillidaEver()
      // Ядро не ответило: сессия, скорее всего, жива — открываем лаунчер сразу и переспрашиваем в фоне.
      if (!preview && millida && check === 'failed') {
        if (!entered) {
          entered = true
          enterApp()
        }
        if (rechecks < START_RECHECKS) window.setTimeout(() => void refreshSessionState().then((c) => decide(c, rechecks + 1)), rechecks ? START_RECHECK_MS : START_FIRST_RECHECK_MS)
        return
      }
      if (!preview && millida && !hasMillidaAccount() && rechecks === 0) {
        window.setTimeout(() => void refreshSessionState().then((c) => decide(c, 1)), START_FIRST_RECHECK_MS)
        return
      }
      if (millida && !hasMillidaAccount() && !preview) {
        showLogin('start-no-session')
        showToast(t('Сессия истекла — войди заново'), 'error')
        void checkOfflineEntry()
      } else if (!millida && !preview) {
        showLogin(noAccountReason(millidaEver()))
        if (acc) showToast(t('Войди в аккаунт Millida — это нужно один раз'), 'error')
        void checkOfflineEntry()
      } else if (acc && gameStepPending() && !hasGameAccount()) {
        useUi.getState().setLogged(false)
        useFirstRun.setState({ open: true })
      } else if (acc) {
        enterApp(entered)
        entered = true
      } else showLogin(noAccountReason(millidaEver()))
    }
    void Promise.all([initSecrets(), hydratePrefs(), hydrateAccountsFromCore()]).then(([check, , fromCore]) => {
      clearTimeout(safety)
      syncLocaleFromPrefs()
      // Список аккаунтов стёрт вместе с хранилищем вебвью — берём копию с диска; сессии её
      // игровых аккаунтов спрашиваем заново (первый вопрос был по пустому списку).
      // The core's list differs from this window's copy (the game changed it while no window was open): sessions are asked again too.
      if (restoreAccounts() || fromCore) void refreshSessionState()
      decide(check, 0)
      void refreshProfiles()
      loadLiveRating()
      warmHeads(useAccounts.getState().list.filter((x) => !x.avatar).map((x) => x.nick))
      // Каталог — своим куском сборки, не в стартовом: тянем его после загрузки.
      void import('./components/catalog/siteStore').then((m) => m.warmCatalog()).catch(() => {})
      void loadFriends()
      void refreshGameNick()
      void refreshMsAccounts()
      void flushNativeCrashes()
      hideBoot()
      void windowReopened()
        .then((again) => initTelemetry(performance.now(), again))
        .then(reportWebviewFailure)
      void import('./lib/heapWatch').then((m) => m.watchHeap(readPref('m-beta', '') === '1')).catch(() => {})
      void import('./lib/windowSize').then((m) => m.noteWindowSize()).catch(() => {})
    })
    return () => {
            stopRelay()
      stopPromo()
      stopArcania2()
      stopStreakReminder()
      plusReminderOff = true
      stopPlusReminder?.()
      stopStreakActivity()
      stopPromoServers()
      giftWatchOff = true
      stopGiftWatch?.()
      releaseRealtime()
      clearInterval(updPoll)
      clearInterval(msPoll)
      document.removeEventListener('visibilitychange', onVisible)
      offIdleMemory()
      window.clearTimeout(idleMemory)
      window.removeEventListener('pagehide', onLeave)
    }
  }, [])

  useEffect(() => {
    const T = tauri()
    const w = hasTauri() && T && T.window ? T.window.getCurrentWindow() : null
    if (!w || !w.onCloseRequested) return
    let unlisten: UnlistenFn | null = null
    let leaving = false
    void w
      .onCloseRequested(async (e) => {
        if (leaving) return
        // The cross goes to the tray even with an update waiting: the update lands on «Выход»
        // from the tray or on the next start, never by closing the window someone meant to keep.
        if (trayCloseEnabled()) {
          e.preventDefault()
          hideLauncherToTray()
          return
        }
        if (updateReady()) {
          leaving = true
          e.preventDefault()
          await installUpdateOnExit()
        }
      })
      .then((u) => {
        unlisten = u
      })
      .catch(() => {})
    return () => {
      if (unlisten) unlisten()
    }
  }, [])

  // The core allows ~1.5s here before it exits on its own.
  useEffect(() => {
    let unlisten: UnlistenFn | null = null
    void listenTrayExit(() => {
      trackAppExit()
      stopMusicNow()
      void flushPrefs()
      if (updateReady()) void installUpdateOnExit()
    }).then((u) => {
      unlisten = u
    })
    return () => {
      if (unlisten) unlisten()
    }
  }, [])

  useEffect(() => {
    const onExpired = () => {
      // Чистим состояние и при logged=false: фоновые опросы (присутствие,
      // телеметрия, синк) идут и до входа в оболочку, и без очистки аккаунт
      // остаётся наполовину залогиненным до перезапуска.
      const wasLogged = useUi.getState().logged
      // Настоящий отказ: ядро уже стёрло токены на 401 продления. Строку аккаунта не трогаем —
      // новый вход займёт её же, а лаунчер не «забывает» аккаунт.
      showLogin('expired')
      if (wasLogged) showToast(t('Сессия истекла — войди заново'), 'error')
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [])

  useEffect(() => {
    let unlisten: UnlistenFn | null = null
    void listenLaunchWarning((msg) => showToast(msg, 'error')).then((u) => {
      unlisten = u
    })
    return () => {
      if (unlisten) unlisten()
    }
  }, [])

  // Мод Millida выключен или проверялся: всё об этом — отдельным чанком.
  useEffect(() => {
    const stop = import('./lib/ownModNotices').then((m) => m.watchOwnMod())
    return () => void stop.then((off) => off())
  }, [])

  useEffect(() => startAccountsBridge(), [])

  useEffect(() => {
    let unlisten: UnlistenFn | null = null
    // The window lives in its own chunk: it is shown to a handful of builds, never at startup.
    let unlistenProblems: UnlistenFn | null = null
    let unlistenDeps: UnlistenFn | null = null
    let unlistenHealed: UnlistenFn | null = null
    void listenEarlyWindow((n) => void import('./lib/earlyWindow').then((m) => m.explainEarlyWindow(n))).then((u) => {
      unlisten = u
    })
    // Same chunking: shown only to builds the loader would refuse.
    void listenModProblems((n) => void import('./lib/modProblems').then((m) => m.explainModProblems(n))).then((u) => {
      unlistenProblems = u
    })
    // Что этап deps сделал с каждой зависимостью: по этому видно, помогает ли он (content_install, stage=deps).
    void listenDepSteps((steps) => {
      for (const s of steps) track('content_install', { stage: 'deps', id: s.id, result: s.result, source: s.source }, { durationMs: s.ms, ok: ['installed', 'enabled', 'refitted'].includes(s.result) })
    }).then((u) => {
      unlistenDeps = u
    })
    // Запуск сам доставил зависимость или переставил мод на нужную версию: одно уведомление «Починили сборку».
    void listenBuildHealed((n) => void import('./lib/crashGuard').then((m) => m.buildHealed(n))).then((u) => {
      unlistenHealed = u
    })
    // Обход всех сборок теми же проверками, что у «Играть»: фоном, когда интерфейс уже открылся.
    const sweep = window.setTimeout(() => void import('./lib/crashGuard').then((m) => m.sweepBuilds()), 45_000)
    return () => {
      window.clearTimeout(sweep)
      if (unlisten) unlisten()
      if (unlistenDeps) unlistenDeps()
      if (unlistenProblems) unlistenProblems()
      if (unlistenHealed) unlistenHealed()
    }
  }, [])

  useEffect(() => {
    const screen = safetyRefresh({
      load: () => Promise.all([loadFriends(), loadRooms()]),
      allowed: () => !document.hidden && useUi.getState().screen === 'friends',
      live: isRealtimeLive,
      hidden: () => document.hidden,
    })
    const t = setInterval(screen.tick, 30000)
    const offFriends = onRealtime('friends', screen.poke)
    const offPresence = onRealtime('presence', screen.poke)
    return () => {
      clearInterval(t)
      offFriends()
      offPresence()
    }
  }, [])

  useEffect(() => {
    // The backend keeps a friend online for 60s after the last beat, so beating
    // faster than 45s is pointless; hidden windows only slow down, never stop.
    let lastBeat = 0
    const beat = awakeInterval(() => {
      const quiet = document.hidden && !gameSession()
      if (Date.now() - lastBeat < (quiet ? 55000 : 45000)) return
      lastBeat = Date.now()
      void reconcileGameSession().then(() => heartbeat('lobby'))
    }, 15000, 28000)
    const t0 = setTimeout(() => heartbeat('lobby'), 1500)
    let settledBeat: ReturnType<typeof setTimeout> | undefined
    const offSettled = onRealtimeSettled(() => {
      clearTimeout(settledBeat)
      settledBeat = setTimeout(() => {
        if (isPresenceTracked()) beatAfterReconnect()
      }, catchUpDelayMs())
    })
    // A rollback or a grant without socket presence hands the beat back to HTTP right away.
    const offPresenceMode = onPresenceModeChange((tracked) => {
      if (tracked) {
        beatAfterReconnect()
        return
      }
      lastBeat = Date.now()
      void reconcileGameSession().then(() => heartbeat('lobby'))
    })
    // Once the socket is gone the server keeps the player online only until the last
    // presence mark is a minute old, so the HTTP beat has to take over well before that.
    let dropTimer: ReturnType<typeof setTimeout> | undefined
    const offLive = onRealtimeLiveChange((live) => {
      clearTimeout(dropTimer)
      if (live) return
      dropTimer = setTimeout(() => {
        if (isPresenceTracked()) return
        lastBeat = Date.now()
        void reconcileGameSession().then(() => heartbeat('lobby'))
      }, beatFallbackDelayMs())
    })
    void syncRunningGame().then(adoptRunningGame)
    let unlisten: (() => void) | null = null
    const onGameStarted = () => {
      gameStartedAt = Date.now()
      lastGameStartAt = gameStartedAt
      storeGameStart(gameStartedAt)
    }
    window.addEventListener('millida-game-started', onGameStarted)

    // Пока идёт игра, счёт часов перечитывается сам: ядро пишет его раз в
    // минуту, а до сих пор интерфейс спрашивал только при выходе, и под
    // запущенной сборкой время не появлялось вовсе.
    watchPlaytimeWhileRunning(() => useGame.getState().list.length > 0)
    void import('./lib/lagHelp').then((m) => m.startLagHelp())
    // Сундук оплатили, а приз не увидели: лаунчер закрылся посреди открытия (components/chest/unseenOpen).
    if (localStorage.getItem('m-case-open')) window.setTimeout(() => void import('./components/chest/unseenOpen').then((m) => m.offerUnseen()), 6000)
    void import('./lib/worldAutoBackupToast').then((m) => m.watchWorldAutoBackups())
    startLiveLog()
    let hostWatchDropped = false
    let offHostWatch = () => {
      hostWatchDropped = true
    }
    void import('./state/hostingEntry').then((m) => {
      if (hostWatchDropped) return
      offHostWatch = m.watchHostingCreate()
    })
    const stopJoinClaims = watchJoinClaims()
    void listenGameWindow(gameWindowShown)
    void listenGameStuck((profile) => void import('./lib/gameStuck').then((m) => m.gameStuck(profile)))
    void listenGameExit((profile) => {
      gameWindowNever(profile)
      // Отыграл спокойно 3+ минуты — план вылета, случившегося до этого запуска, больше не нужен,
      // а починка перед ним засчитывается.
      const calm = !!gameStartedAt && Date.now() - gameStartedAt > 180_000
      const fixed = fixMark(profile, calm)
      const played = gameStartedAt ? Date.now() - gameStartedAt : undefined
      // Сборка в событии: по ней видно, играют ли в неё после вылета.
      void Promise.all([loadProfileSettings(profile).catch(() => null), launchedModsSet(profile)]).then(([s, set]) => {
        const build = buildTag(profile, s?.catalogPackSlug || null)
        track('game_exit', { ...(fixed ? { fix: fixed } : {}), ...(build ? { build } : {}), ...(set ? { set } : {}) }, { durationMs: played })
      })
      if (calm) {
        forgetCrash(profile, gameStartedAt)
        void import('./lib/crashGuardPlan').then((m) => m.clearGuard(profile))
        void sendCompatSignal(profile, null)
      }
      useGame.getState().removeRunning(profile)
      // A second copy may still be alive — only the last exit puts the launcher back into lobby.
      if (useGame.getState().list.length) {
        void refreshPlayStats()
        showToast(t('Игра «{name}» закрыта', { name: profile }))
        return
      }
      // Одиночный мир (сервер в журнале не появился) — раз в день зовём друга на свой сервер.
      const exitServer = gameSession()?.server
      if (calm) void import('./state/afterGame').then((m) => m.afterGameExit(exitServer))
      gameStartedAt = 0
      storeGameStart(0)
      setGameSession(null)
      heartbeat('lobby')
      void refreshPlayStats()
      if (restoreOnGameExit()) restoreLauncher()
      void exitToastWithFps(profile)
    }).then((u) => {
      unlisten = u
    })
    let unServer: UnlistenFn | null = null
    void listenGameServer((addr) => {
      if (addr) void claimJoin(addr)
      const name = addr ? serverNameFor(addr) : ''
      if (addr && name) rememberServerName(addr, name)
      updateSessionServer(addr || null, name || null)
      void refreshPlayStats()
    }).then((u) => {
      unServer = u
    })
    let unCrash: UnlistenFn | null = null
    void listenGameCrash((info) => {
      // Слаг сборки в событии — чтобы «здоровье сборки» знало, чья это
      // ошибка, а не угадывало по последнему запуску на устройстве; mc и
      // загрузчик — чтобы не склеивать их с запусками задним числом.
      const crashed = info && info.profile ? info.profile : ''
      if (crashed) gameWindowNever(crashed)
      const prof = crashed ? findProfile(crashed) : null
      void Promise.all([
        crashed ? loadProfileSettings(crashed).catch(() => null) : Promise.resolve(null),
        crashed ? heapFacts(crashed) : Promise.resolve({}),
        launchedModsSet(crashed),
      ]).then(([s, heap, set]) => {
        const fixed = crashed ? fixMark(crashed, true) : undefined
        track('game_crash', { ...gameCrashData(info, prof, s, crashed ? [[crashed, '<build>'], [effectiveNick(), '<nick>']] : []), ...heap, ...(set ? { set } : {}), ...(fixed ? { fix: fixed } : {}) }, {
          ok: false,
        })
      })
      // Вылет на проверке поиска виновника — ответ мастеру, а не окно вылета и не авто-починка.
      if (bisectTakesCrash(info?.profile ?? '')) return
      // Известную причину чиним сами и запускаем снова, один раз; повтор той же причины и неизвестную — окну вылета.
      const startedAt = lastGameStartAt
      if (info?.profile)
        void import('./lib/crashGuard')
          .then((g) => g.guardCrash(info, startedAt))
          .catch(() => useCrash.getState().show(info))
      else useCrash.getState().show(info)
      if (info && info.profile) {
        rememberCrash(info)
        void sendCompatSignal(info.profile, info)
      }
      if (info && info.profile) {
        void reportGameCrash(info, {
          profile: findProfile(info.profile),
          ramRequestedMb: ramMbFor(info.profile),
          nick: effectiveNick(),
        })
      }
    }).then((u) => {
      unCrash = u
    })
    let unPackAccess: UnlistenFn | null = null
    void listenPackAccessLost((info) => {
      showToast(info.message, 'error')
      if (info.removed) void refreshProfiles()
    }).then((u) => {
      unPackAccess = u
    })
    return () => {
      window.removeEventListener('millida-game-started', onGameStarted)
      clearInterval(beat)
      clearTimeout(t0)
      clearTimeout(dropTimer)
      clearTimeout(settledBeat)
      offSettled()
      offPresenceMode()
      offLive()
      if (unlisten) unlisten()
      stopJoinClaims()
      offHostWatch()
      if (unServer) unServer()
      if (unCrash) unCrash()
      if (unPackAccess) unPackAccess()
    }
  }, [])

  useEffect(() => {
    let stopped = false
    // The cursor survives a restart, so messages that arrived while the
    // launcher was closed still show up as unread instead of silently landing
    // in history.
    const CURSOR = 'm-poll-since'
    let since = Number(localStorage.getItem(CURSOR)) || Date.now()
    let firstPass = true
    let timer: ReturnType<typeof setTimeout>
    // Частоту задаёт сервер: установленный лаунчер живёт у игрока днями, и
    // жёсткое значение в клиенте нельзя пересмотреть без выпуска версии.
    let serverPollMs = POLL_BASE_MS
    let failures = 0
    let retryAfterMs = 0
    let waited = false
    // Refocusing the window wakes the loop early; a second loop next to one still
    // waiting on the long poll would fetch the same messages and notify twice.
    let inFlight = false
    const seenMessages = new Set<string>()
    const loop = async () => {
      if (stopped || inFlight) return
      inFlight = true
      if (hasMillidaAccount()) {
        try {
          const r = await api('/friends/poll?wait=' + friendsPollWait(isRealtimeLive()) + '&since=' + since)
          serverPollMs = pollIntervalFrom(r.nextPollMs)
          waited = r.waited === true
          failures = 0
          since = r.now || Date.now()
          localStorage.setItem(CURSOR, String(since))
          if (r.presence) {
            const before = useFriends.getState().friends
            useFriends.getState().set({ friends: r.presence })
            if (!firstPass) notifyPresence(before, r.presence)
          }
          if (r.requests) {
            const seen = new Set(useFriends.getState().reqIn.map((x) => x.id))
            const incoming: FriendRequest[] = r.requests.incoming || []
            useFriends.getState().set({ reqIn: incoming, reqOut: r.requests.outgoing || [] })
            if (!firstPass)
              incoming
                .filter((x) => !seen.has(x.id))
                .forEach((x) =>
                  pushChatNotify({
                    uid: x.userId || x.id,
                    nick: x.nickname || t('Игрок'),
                    text: t('Хочет добавить тебя в друзья'),
                    kind: 'request',
                    actionLabel: t('Открыть заявки'),
                    action: () => setScreen('friends'),
                  }),
                )
          }
          ;(r.messages || []).forEach((m: PolledMessage) => {
            if (m.id && seenMessages.has(m.id)) return
            if (m.id) seenMessages.add(m.id)
            if (seenMessages.size > 500) seenMessages.delete(seenMessages.values().next().value as string)
            const f = useFriends.getState()
            if (f.chatOpen && f.chatWith === m.from) {
              appendChatMessage({
                id: m.id,
                text: String(m.text || ''),
                ts: m.ts,
                attachment: m.attachment || null,
                replyTo: m.replyTo || null,
                reactions: m.reactions || [],
              })
              if (notifyAudible('msg')) playSound('notify')
              void api('/friends/chat/' + encodeURIComponent(m.from) + '/read', { method: 'POST' }).catch(() => {})
            } else {
              const nick = m.fromNick || f.friends.find((x) => x.userId === m.from)?.nickname || ''
              pushChatNotify({ uid: m.from, nick, text: previewOf(m) })
              // While the game holds the screen, the launcher's own toast is
              // invisible — the card has to go over the game instead.
              if (notifyShown('msg')) {
                const card = {
                  uid: m.from,
                  nick,
                  text: previewOf(m),
                  ts: m.ts || Date.now(),
                  kind: 'msg' as const,
                  open: 'chat' as const,
                }
                showAwayCard(card, useGame.getState().list.length > 0)
              }
            }
          })
          ;(r.updates || []).forEach((u: PolledUpdate) => {
            if (useFriends.getState().chatWith === u.peer) applyChatMessage(u)
          })
          applyRoomPoll(r)
          const chat = useFriends.getState()
          if (chat.chatWith) {
            const mine = (r.reads || []).find((x: PolledRead) => x.userId === chat.chatWith)
            if (mine) chat.set({ chatPeerReadAt: mine.readAt })
            chat.set({ chatTyping: (r.typing || []).includes(chat.chatWith) })
          }
          firstPass = false
        } catch (e) {
          failures += 1
          waited = false
          retryAfterMs = retryAfterFrom(e) ?? 0
        }
      }
      inFlight = false
      // Retry-After сервера (503/429) — нижняя граница паузы.
      const pause = Math.max(
        friendsPollDelayMs(isRealtimeLive(), serverPollMs, failures, document.hidden, Math.random, waited),
        failures > 0 ? retryAfterMs : 0,
      )
      timer = setTimeout(loop, pause)
      if (gate.take()) fire()
    }
    const fire = () => {
      if (stopped) return
      clearTimeout(timer)
      timer = setTimeout(loop, 0)
    }
    const gate = pokeGate(() => inFlight, fire)
    const offPoke = onRealtime('friends', gate.poke)
    const offPresencePoke = onRealtime('presence', gate.poke)
    const offPresenceData = onRealtimeData('presence', (data) => {
      const u = readPresencePush(data)
      if (!u) return
      const before = useFriends.getState().friends
      const next = withPresence(before, u)
      if (!next) {
        gate.poke()
        return
      }
      useFriends.getState().set({ friends: next })
      notifyPresence(before, next)
    })
    const offTyping = onRealtimeData('friends', (data) => {
      const typing = readTypingPush(data)
      if (typing) applyTypingPush(typing)
    })
    const offRoomTyping = onRealtimeData('rooms', (data) => {
      const typing = readRoomTypingPush(data)
      if (typing) applyRoomTypingPush(typing)
    })
    let fallback: ReturnType<typeof setTimeout> | undefined
    const offLive = onRealtimeLiveChange((live) => {
      clearTimeout(fallback)
      if (!live) fallback = setTimeout(gate.poke, fallbackDelayMs())
    })
    const wake = () => {
      if (document.hidden || inFlight || isRealtimeLive()) return
      clearTimeout(timer)
      timer = setTimeout(loop, 200)
    }
    document.addEventListener('visibilitychange', wake)
    timer = setTimeout(loop, 3000)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearTimeout(fallback)
      offPoke()
      offPresencePoke()
      offPresenceData()
      offTyping()
      offRoomTyping()
      offLive()
      document.removeEventListener('visibilitychange', wake)
    }
  }, [])

  useEffect(() => {
    if (logged) startMusicAfterLogin()
  }, [logged])

  // "Fixed in version X" for the player's own bug reports: asked once per start, a while after login so it does not compete with the boot.
  useEffect(() => {
    if (!logged) return
    let off = false
    const timer = setTimeout(() => {
      if (!hasMillidaAccount()) return
      void api('/bug-reports/me/replies')
        .then((r) => {
          const items = off ? [] : pickReplies(r?.items)
          items.forEach((it, i) =>
            setTimeout(() => {
              showToast(replyText({ kind: 'fixed', workaround: null, version: it.version }, t), 'ok', undefined, {
                label: t('Обновиться'),
                run: () => void loadUpdater().then((m) => m.checkForUpdate(true)),
              })
            }, i * 8000),
          )
          if (items.length) {
            void api('/bug-reports/me/replies/seen', { method: 'POST', body: JSON.stringify({ ids: items.map((x) => x.id) }) }).catch(() => {})
          }
        })
        .catch(() => {})
    }, 20_000)
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [logged])

  // A burned SBP link of the last day (разбор денег 29.11.2026): one toast with "Новая ссылка" a while after login.
  // The service hands each unpaid payment out once, so a restart does not repeat it.
  useEffect(() => {
    if (!logged) return
    let off = false
    const timer = setTimeout(() => {
      if (!hasMillidaAccount()) return
      void import('./lib/unfinishedPay')
        .then(({ fetchUnfinishedPay, openFreshLink, unfinishedSum }) => fetchUnfinishedPay().then((p) => ({ p, openFreshLink, unfinishedSum })))
        .then(({ p, openFreshLink, unfinishedSum }) => {
          if (off || !p) return
          showToast(t('Оплата на {sum} ₽ не завершена', { sum: unfinishedSum(p.amountKopecks) }), 'ok', undefined, {
            label: t('Новая ссылка'),
            run: () => void openFreshLink(p.topupId).catch(() => showToast(t('Не получилось открыть оплату'), 'error')),
          })
        })
        .catch(() => {})
    }, 25_000)
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [logged])

  // PLUS lapsed and the balance covers it: one toast with an explicit "Продлить с баланса" (the service never charges the wallet by itself while the SBP binding is alive).
  useEffect(() => {
    if (!logged) return
    let off = false
    const timer = setTimeout(() => {
      if (!hasMillidaAccount()) return
      void import('./lib/plusRenew')
        .then(({ fetchRenewOffer }) => fetchRenewOffer())
        .then((offer) => {
          if (off || !offer || (offer.tier !== 'PLUS' && offer.tier !== 'DIAMOND')) return
          const plan = offer.tier
          showToast(t('Подписка') + ' ' + plan, 'ok', undefined, {
            label: t('Продлить с баланса'),
            run: () => void import('./state/plusFlow').then((m) => m.showPlus(plan, 'wallet')),
          })
        })
        .catch(() => {})
    }, 30_000)
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [logged])

  useEffect(() => {
    // Окно со своим Esc закрывается раньше, чем очередь дойдёт до нас: было ли оно, запоминаем в начале нажатия.
    let covered = false
    const before = (e: KeyboardEvent) => {
      if (e.key === 'Escape') covered = overlayOpen()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const id = modalToClose(openLayers())
      if (id) closeModal(id)
      useWallpaper.getState().setPopOpen(false)
      // Esc в разделе без открытого окна — назад в лобби (владелец 17.12.2026); в поле ввода Esc остаётся полю.
      const el = document.activeElement
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable)
      if (id || covered || typing || useUi.getState().screen === 'play') return
      // Открыт раздел внутри экрана — Esc делает то же, что стрелка наверху: на шаг назад, а не сразу в лобби.
      const up = useTopBar.getState().back
      if (up) up()
      else gotoScreen('play')
    }
    window.addEventListener('keydown', before, true)
    document.addEventListener('keydown', onKey)
    const offFocus = installModalFocus()
    return () => {
      window.removeEventListener('keydown', before, true)
      document.removeEventListener('keydown', onKey)
      offFocus()
    }
  }, [])

  return (
    <>
      <SvgSprite />
      <BootUpdate />
      <Welcome />
      <div className="window" id="win" data-at={shown}>
        <Titlebar />
        <ResizeEdges />
        <UpdateBanner />

        <Login on={!logged} />

        <div className="app" id="scr-app" data-screen={shown} style={{ display: logged ? 'flex' : 'none' }}>
          {(() => {
            const onNav = (s: ScreenId) => {
              if (s === 'hosting') track('hosting_open', {})
              if (s === 'servers') track('rating_open', {})
              if (s === 'mods') useMods.getState().scopeTo(null)
              // Пункт «Скины»/«Гардероб» ведёт в блок скинов внутри магазина (приказ владельца 18.12.2026).
              if (s === 'skins') return openShopAt('shop-skins')
              setScreen(s)
              const c = document.querySelector('.content')
              if (c) c.scrollTop = 0
            }
            return classic ? (
              <Guard what="Меню">
                <Suspense fallback={null}>
                  <ClassicSidebar onNav={onNav} />
                </Suspense>
              </Guard>
            ) : (
              <Sidebar onNav={onNav} />
            )
          })()}
          <main className="content">
            {/* Классика: шапки с вкладками нет — переключатель «Мои сборки / Каталог» над экраном. */}
            {classic && shown === 'playhub' ? (
              <div className="cl-hubbar">
                <HubTopTabs libLabel={t('Мои сборки')} />
                <span className="cl-hubbar-act">
                  <PlayhubBar />
                </span>
              </div>
            ) : null}
            {/* Navigation runs in a transition, so the fallback only ever shows on
                the very first render. */}
            <Suspense fallback={<ScreenSkeleton />}>
              <ScreenOpenProbe screen={shown} />
              {/* Лобби и «Сборки» после первого захода не снимаются, а прячутся: возврат к ним не рисует экран заново. */}
              <Keep on={shown === 'play'}>
                <Guard what="Лобби">
                  {classic ? <ClassicHome on /> : <Play on />}
                </Guard>
              </Keep>
              {shown === 'premium' && (
                <Guard what="PLUS">
                  <Premium on />
                </Guard>
              )}
              {shown === 'plus' && (
                <Guard what="PLUS">
                  <Plus on />
                </Guard>
              )}
              {shown === 'builds' && (
                <Guard what="Сборки">
                  <Builds on />
                </Guard>
              )}
              {shown === 'servers' && (
                <Guard what="Серверы">
                  <Servers on />
                </Guard>
              )}
              {shown === 'mods' && (
                <Guard what="Каталог">
                  <Mods on />
                </Guard>
              )}
              {shown === 'skins' && (
                <Guard what="Экран скинов">
                  <Skins on />
                </Guard>
              )}
              {shown === 'rubies' && (
                <Guard what="Магазин">
                  <Rubies on />
                </Guard>
              )}
              {shown === 'friends' && (
                <Guard what="Друзья">
                  <Friends on />
                </Guard>
              )}
              {shown === 'top' && (
                <Guard what="Топ">
                  <Top on />
                </Guard>
              )}
              {shown === 'chat' && (
                <Guard what="Сообщения">
                  <Messages on />
                </Guard>
              )}
              {shown === 'hosting' && (
                <Guard what="Хостинг">
                  <Hosting on />
                </Guard>
              )}
              <Keep on={shown === 'playhub'} warm>
                <Guard what="Библиотека">
                  <PlayHub on />
                </Guard>
              </Keep>
              {shown === 'settings' && (
                <Guard what="Настройки">
                  <Settings on />
                </Guard>
              )}
            </Suspense>
          </main>
        </div>

        {instanceMounted && (
          <WindowGuard what="Окно сборки" open={instanceMounted} close={() => closeModal('bsModal')}>
            <InstancePage />
          </WindowGuard>
        )}
        {/* 3D-персонаж лобби переживает уход с главной: возврат без пересборки сцены. */}
        <LobbyKeeper />
        <MilliDock />
        <ImportModal />
        <MoveBuildsModal />
        {projectMounted && (
          <WindowGuard what="Окно мода" open={projectOpen} close={() => closeModal('pjModal')}>
            <ProjectModal />
          </WindowGuard>
        )}
        {newBuildMounted && (
          <WindowGuard what="Новая сборка" open={newBuildOpen} close={() => closeModal('nbModal')}>
            <NewBuildModal />
          </WindowGuard>
        )}
        <AccountAddModal />
        <AccountManagerModal />
        <BuyModal />
        <RubyTopupModal />
        <ScreenshotsOverlay />
        <ModpackVersionsOverlay />
        <MigrateBuildModal />
        <BuildPicker />
        <VisualsPicker />
        <PackKeyHost />
        <DepPlanModal />
        <ServerModsModal />
        <ProfileHost />
        <PackCodeHost />
        <PartyHost />
        <CrashModal />
        <BisectWizard />
        <LagCard />
        <LiveLog />
        <ServerDetail />
        <ChatNotify />
        <CallPanel />
        <RoomModals />
        {/* Mounted last: it asks on top of any other modal, and DOM order breaks
            ties between equal z-index values. */}
        <McNewsModal />
        <WallpaperLibrary />
        <CommandPalette />
        <ConfirmModal />
        <ImageLightbox />
        {onboardingMounted && (
          <WindowGuard what="Знакомство" open={onboardingOpen} close={() => useOnboarding.setState({ open: false })}>
            <OnboardingModal />
          </WindowGuard>
        )}
        <Tour />
        <Installs />
        <PackDrop />
        <LaunchToast />
        <Toast />
        <FirstStepsBack />
        <RewardHost />
        <GiftOpenHost />
        <GameChestHost />
        <PlusTermHost />
        <GiftForHost />
        <PayQrHost />
        <Guard what="Открытие сундука" silent>
          <Suspense fallback={null}>
            <ChestOpenHost />
          </Suspense>
        </Guard>
        <AnnounceHost />
        <PixelTip />
        <WishWatch />
      </div>
    </>
  )
}
