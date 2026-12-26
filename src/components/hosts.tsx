import { useUi } from '../state/ui'
import { useRubyTopup } from '../state/rubyTopup'
import { useConfirm } from '../state/confirm'
import { useBuildPicker } from '../state/buildPicker'
import { usePackKey } from '../state/packKey'
import { usePackCode } from '../state/packCode'
import { useDepPlan } from '../state/depPlan'
import { useCrash } from '../state/crash'
import { useBisect } from '../state/bisect'
import { useServerDetail } from '../state/serverDetail'
import { useCall, usePartyVoiceDocked } from '../state/call'
import { useLiveLog } from './liveLogStore'
import { useMcNews } from './mcNewsStore'
import { useWallpaperLibrary } from './wallpaperLibStore'
import { useLightbox } from './lightboxStore'
import { useRooms } from '../state/rooms'
import { usePaidOpen } from './catalog/paidOpen'
import { useReward } from './reward/rewardBus'
import { useGifts } from '../state/gifts'
import { useGiftFor } from '../state/giftFor'
import { usePlusAsk } from '../state/plusAsk'
import { useGameChest } from '../state/gameChest'
import { usePayQr } from '../lib/payQr'
import { useVisuals } from '../lib/visualsPreset'
import { useProfileView } from '../state/profileView'
import { useFirstSteps } from '../state/firstSteps'
import { useAfterGame } from '../state/afterGame'
import { lateMount, lazyHost, lazyHostWith } from '../lib/lateMount'
import { isLinuxDesktop } from '../lib/renderGate'

/*
 * Окна и подвалы, которые открываются не в каждом сеансе. Их код — отдельные
 * чанки: грузится, когда окно впервые понадобилось (флаг в хранилище стал true),
 * а не в стартовом бандле (26.10.2026: стартовый JS был 764 КБ при бюджете 300).
 */

const modalOpen = (id: 'impModal' | 'mvModal' | 'accModal' | 'amModal' | 'shotOverlay' | 'mpOverlay' | 'mgModal' | 'smModal') => () =>
  useUi((s) => s.modals[id].open || s.modals[id].vis)

export const ImportModal = lazyHost(() => import('../modals/Import').then((m) => ({ default: m.ImportModal })), modalOpen('impModal'))
export const MoveBuildsModal = lazyHost(() => import('../modals/MoveBuilds').then((m) => ({ default: m.MoveBuildsModal })), modalOpen('mvModal'))
export const AccountAddModal = lazyHost(() => import('../modals/AccountAdd').then((m) => ({ default: m.AccountAddModal })), modalOpen('accModal'))
export const AccountManagerModal = lazyHost(() => import('../modals/AccountManager').then((m) => ({ default: m.AccountManagerModal })), modalOpen('amModal'))
export const ScreenshotsOverlay = lazyHost(() => import('../modals/Overlays').then((m) => ({ default: m.ScreenshotsOverlay })), modalOpen('shotOverlay'))
export const ModpackVersionsOverlay = lazyHost(() => import('../modals/Overlays').then((m) => ({ default: m.ModpackVersionsOverlay })), modalOpen('mpOverlay'))
export const MigrateBuildModal = lazyHost(() => import('../modals/MigrateBuild').then((m) => ({ default: m.MigrateBuildModal })), modalOpen('mgModal'))

export const BuyModal = lazyHost(() => import('./catalog/PaidActs').then((m) => ({ default: m.BuyModal })), () => usePaidOpen((s) => s.open))
export const RubyTopupModal = lazyHost(() => import('./shop/RubyTopup'), () => useRubyTopup((s) => s.open))
export const ConfirmModal = lazyHost(() => import('./ConfirmModal').then((m) => ({ default: m.ConfirmModal })), () => useConfirm((s) => s.open))
export const BuildPicker = lazyHost(() => import('./BuildPicker').then((m) => ({ default: m.BuildPicker })), () => useBuildPicker((s) => s.open))
/** «Визуалы под…»: набор мода Millida для сборки (ссылка «Под PvP» на плашке лобби и строка в настройках). */
export const VisualsPicker = lazyHost(() => import('./VisualsPicker').then((m) => ({ default: m.VisualsPicker })), () => useVisuals((s) => !!s.picker))
export const PackKeyHost = lazyHost(() => import('./PackKeyHost').then((m) => ({ default: m.PackKeyHost })), () => usePackKey((s) => !!s.slug))
export const PackCodeHost = lazyHost(() => import('./PackCodeHost').then((m) => ({ default: m.PackCodeHost })), () => usePackCode((s) => s.open))
export const DepPlanModal = lazyHost(() => import('./DepPlanModal').then((m) => ({ default: m.DepPlanModal })), () => useDepPlan((s) => s.open))
export const ServerModsModal = lazyHost(() => import('./ServerModsModal').then((m) => ({ default: m.ServerModsModal })), modalOpen('smModal'))
export const CrashModal = lazyHost(() => import('./CrashModal').then((m) => ({ default: m.CrashModal })), () => useCrash((s) => !!s.info))
export const BisectWizard = lazyHost(() => import('../modals/BisectWizard').then((m) => ({ default: m.BisectWizard })), () => useBisect((s) => !!s.profile))
export const ServerDetail = lazyHost(() => import('./ServerDetail').then((m) => ({ default: m.ServerDetail })), () => useServerDetail((s) => !!s.sv || !!s.room))
export const LiveLog = lazyHost(() => import('./LiveLog').then((m) => ({ default: m.LiveLog })), () => useLiveLog((s) => s.open))
export const McNewsModal = lazyHost(() => import('./McNews').then((m) => ({ default: m.McNewsModal })), () => useMcNews((s) => s.open))
export const WallpaperLibrary = lazyHost(() => import('./WallpaperLibrary').then((m) => ({ default: m.WallpaperLibrary })), () => useWallpaperLibrary((s) => s.open))
export const ImageLightbox = lazyHost(() => import('./ImageLightbox').then((m) => ({ default: m.ImageLightbox })), () => useLightbox((s) => !!s.src))
/** QR СБП одно на лаунчер: его открывают и магазин, и оплата хостинга с комнатами. */
export const PayQrHost = lazyHost(() => import('./shop/PayQr').then((m) => ({ default: m.PayQrHost })), () => usePayQr((s) => !!s.spec))
export const CallPanel = lazyHost(
  () => import('./CallPanel').then((m) => ({ default: m.CallPanel })),
  () => {
    const live = useCall((s) => s.status !== 'idle')
    const docked = usePartyVoiceDocked()
    return live && !docked
  },
)
export const RoomModals = lazyHost(() => import('./RoomManage').then((m) => ({ default: m.RoomModals })), () => useRooms((s) => !!s.manageId || s.createOpen))

/** Помощник Милли / кнопка поддержки: появляется после простоя, не с первым кадром. */
export const MilliDock = lateMount(() => import('./milli/MilliDock').then((m) => ({ default: m.MilliDock })), 700)

/** «Почему лагало»: карточка и её логика (lagHelp, lagPlan) — отдельный чанк, не стартовый; слушатели ставит startLagHelp из App. */
export const LagCard = lateMount(() => import('./LagCard').then((m) => ({ default: m.LagCard })), 1500)

/** Награды: рисуются, только когда есть что показать. В DEV грузится всегда — там ставится демо-кнопка. */
export const RewardHost = lazyHost(
  () => import('./reward/RewardReveal').then((m) => ({ default: m.RewardHost })),
  () => useReward((s) => !!(s.big[0] || s.mid || s.small)) || import.meta.env.DEV,
)

/** Unopened gifts under the settings gear: the chunk (pixel art included) loads only when a gift waits. */
export const GiftBellHost = lazyHost(
  () => import('./gifts/GiftBell').then((m) => ({ default: m.GiftBell })),
  () => useGifts((s) => (s.history?.unopened ?? 0) > 0),
)
/** «Купить PLUS»: год или месяц, поверх любого экрана. */
export const PlusTermHost = lazyHost(() => import('./plus/TermWindow'), () => usePlusAsk((s) => !!s.ask))
export const GiftForHost = lazyHost(() => import('./gifts/GiftFor').then((m) => ({ default: m.GiftFor })), () => useGiftFor((s) => !!s.friend))
/** Сундук, купленный в игре: millida://chest (lib/chestLink). */
export const GameChestHost = lazyHost(() => import('./shop/GameChest').then((m) => ({ default: m.GameChest })), () => useGameChest((s) => !!s.link))
export const GiftOpenHost = lazyHost(() => import('./gifts/GiftOpen').then((m) => ({ default: m.GiftOpen })), () => useGifts((s) => !!s.opening))

/** Вход: нужен только тому, кто не вошёл (первый запуск, выход из аккаунта). */
export const Login = lazyHostWith<{ on: boolean }>(
  () => import('../screens/Login').then((m) => ({ default: m.Login })),
  (p) => p.on,
)

/** Панель «Мои сборки» над экраном: только на вкладке библиотеки. */
export const PlayhubBar = lazyHost(
  () => import('./playhub/MyBuilds').then((m) => ({ default: m.PlayhubBar })),
  () => useUi((s) => s.screen === 'playhub'),
)

/** Подсказки поверх интерфейса: нужны не с первым кадром, а когда человек начал водить мышью. */
export const NewbieCard = lateMount(() => import('./lobby/NewbieCard').then((m) => ({ default: m.NewbieCard })), 900)
/** «Голосовать» после выхода с сервера, где за голос дают награду (state/afterGame). */
export const VoteHost = lazyHost(() => import('./lobby/VoteNote'), () => useAfterGame((s) => !!s.vote))

/** Первые шаги новичка в лобби и хотбар над магазином, пока он ходит за нимбом (state/firstSteps). */
export const FirstSteps = lazyHost(() => import('./lobby/FirstSteps').then((m) => ({ default: m.FirstSteps })), () => useFirstSteps((s) => s.phase === 'on'))
export const FirstStepsBack = lazyHost(
  () => import('./lobby/FirstStepsBack').then((m) => ({ default: m.FirstStepsBack })),
  () => {
    const halo = useFirstSteps((s) => s.phase === 'on' && s.step === 'halo')
    return useUi((s) => s.screen === 'rubies') && halo
  },
)
/** Окно-объявление, которое включает служба: распродажа, новогодняя ночь (state/announce). */
export const AnnounceHost = lateMount(() => import('./announce/AnnounceHost'), 2500)
export const PixelTip = lateMount(() => import('./PixelTip').then((m) => ({ default: m.PixelTip })), 800)
export const Tour = lateMount(() => import('./Tour').then((m) => ({ default: m.Tour })), 1200)
/** «Вещь из „Хочу“ сегодня в магазине» — один запрос магазина через полминуты простоя после старта. */
export const WishWatch = lateMount(() => import('./shop/WishWatch'), 30_000)
export const CommandPalette = lateMount(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })), 1200)
// 3D-персонаж лобби переживает уход с главной (components/lobby/LobbyKeeper); чанк — с первым заходом в лобби.
export const LobbyKeeper = lazyHost(
  () => import('./lobby/LobbyKeeper').then((m) => ({ default: m.LobbyKeeper })),
  () => useUi((s) => s.screen === 'play'),
)

export const ResizeEdges = lazyHost(() => import('./ResizeEdges').then((m) => ({ default: m.ResizeEdges })), isLinuxDesktop)

/** Профиль игрока (свой и чужой) поверх экранов; код и стили — отдельный чанк. */
export const ProfileHost = lazyHost(() => import('./profile/ProfileHost').then((m) => ({ default: m.ProfileHost })), () => useProfileView((s) => !!s.target))
