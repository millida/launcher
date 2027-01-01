// List of all core commands the UI calls (invoke). Only the calls and the answer types are here.
// Account tokens stay in the core. The UI gets only the result (millidaApi adds the token on the core side).
import { showToast, useUi } from '../state/ui'
import { withLauncherSource } from '../lib/linkSource'
import { tauri } from './tauri'
import { getLocale, t, tx } from '../i18n'
import type { BuildHealed } from './events'

export interface Profile {
  name: string
  version: string
  fabric: boolean
  loader?: string | null
  loader_version?: string | null
  icon?: string | null
}

export interface McVersion {
  id: string
  kind: string
}

export interface LoaderBuild {
  version: string
  stable: boolean
  recommended: boolean
}

export interface ModFile {
  name: string
  enabled: boolean
  project_id?: string
  version_number?: string
  title?: string
  icon_url?: string
  author?: string
  description?: string
  mc?: string
  loader?: string
  loaders?: string[]
  size: number
  scanned: boolean
  /** Когда файл появился в сборке, секунды Unix (новое ядро). */
  added?: number
  locked?: boolean
  tags?: string[]
  origin?: 'pack' | 'manual'
  pending?: 'on' | 'off' | 'delete'
}

export interface ScanResult {
  scanned: number
  identified: number
  // Recognised by hash on Modrinth and by fingerprint on CurseForge
  modrinth: number
  curseforge: number
  items: ModFile[]
}

export interface UpdateInfo {
  file_name: string
  new_version_id: string
  new_version_number: string
  old_version_number?: string
  title?: string
  changelog?: string
}

export interface WorldEntry {
  name: string
  folder: string
  last_played: number
}

export interface WorldInstall {
  folder: string
  mismatch: string
}

export interface ServerEntry {
  name: string
  ip: string
}

export interface FoundInstance {
  name: string
  version: string
  loader: string
  path: string
  source: string
  /** Prism, MultiMC или Modrinth App: сборку можно перенести целиком. */
  movable?: boolean
}

export interface MoveCandidate {
  path: string
  name: string
  version: string
  loader: string
  launcher: string
  bytes: number
  files: number
  worlds: number
  mods: number
}

export interface MoveOutcome {
  profile: Profile
}

export interface JavaInfo {
  path: string
  version: string
}

export interface CfHit {
  id: number
  name: string
  summary: string
  logo: string
  downloads: number
  slug: string
  website: string
}

export interface ProfileSettings {
  jvmArgs?: string
  width?: number
  height?: number
  javaPath?: string
  javaMajor?: number
  gpu?: GpuPref
  ramMb?: number
  autoTune?: boolean
  /** Class archive of the game's JVM: on unless false; `cdsBroken` is the mark of a launch the JVM refused it on. */
  cds?: boolean
  cdsBroken?: boolean
  catalogPackSlug?: string
  catalogPackVersion?: string
  /** sha512 of the published archive the build was installed from; empty for builds installed before it was kept. */
  catalogPackSha512?: string
  /** Non-empty when a review candidate is installed instead of the published version. */
  catalogPackReviewFile?: string
  modpackSlug?: string
  /** Memory the build's author asked for, before it was capped by this machine. */
  authorRamMb?: number
  authorJavaMajor?: number
  /** The author asked that no mods are added to this build. */
  authorLocked?: boolean | null
  javaVendor?: JavaVendorId
  /** Jars the imported archive carried as plain files; cleared once the player looked. */
  embeddedJars?: string[] | null
}

export type GpuPref = 'auto' | 'discrete' | 'integrated'

export interface ModpackInfo {
  slug: string
  versionId: string
}

export interface ModpackVersion {
  id: string
  name?: string
  version_number?: string
  date?: string
  changelog?: string
  type?: string
}

export interface DeviceStart {
  device_code: string
  user_code: string
  verification_uri?: string
  interval?: number
}

export interface DevicePoll {
  status: string
  nick: string
  uuid?: string
  xuid?: string
  expires_in?: number
}

export interface MsSessionResult {
  status: 'ok' | 'relogin' | 'unavailable' | 'none' | 'expired'
  nick?: string
  uuid?: string
  xuid?: string
  expires_in?: number
}

export interface McTextures {
  uuid: string
  nick: string
  skin: string | null
  cape: string | null
  slim: boolean
}

export type ProfileGroups = Record<string, string>

type CoreFailureReporter = (cmd: string, err: unknown, args?: Record<string, unknown>) => void | Promise<void>

let coreFailureReporter: CoreFailureReporter | null = null

// Registered from lib/crash.ts rather than imported: crash.ts sends its report
// through this very wrapper, and a direct import would close a module cycle.
export const onCoreFailure = (fn: CoreFailureReporter | null) => {
  coreFailureReporter = fn
}

/** Общий вызов ядра: и для модулей команд вне этого файла (ipc/modTools.ts). */
export const invoke = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
  const T = tauri()
  if (!T) return Promise.reject(new Error('no tauri'))
  return T.core.invoke<T>(cmd, args).catch((err: unknown) => {
    const report = coreFailureReporter
    if (report) void Promise.resolve().then(() => report(cmd, err, args))
    throw err
  })
}

export const convertFileSrc = (path: string): string => {
  const T = tauri()
  return T && T.core.convertFileSrc ? T.core.convertFileSrc(path) : path
}

export interface InstallJob {
  key: string
  title: string
  pct: number
  msg: string
  paused: boolean
  pausable: boolean
}

export const activeInstalls = () => invoke<InstallJob[]>('active_installs', {})

export const cancelInstall = (key: string) => invoke<boolean>('cancel_install', { key })

export const pauseInstall = (key: string, paused: boolean) => invoke<boolean>('pause_install', { key, paused })

export interface BedrockState {
  installed: boolean
  supported: boolean
}

export type BedrockInstall = 'installed' | 'store'

export type BedrockOwnership = 'owned' | 'not_owned' | 'signed_out' | 'unavailable'

export const BEDROCK_INSTALL_JOB = 'bedrock'

export const bedrockState = () => invoke<BedrockState>('bedrock_state', {})
export const bedrockLaunch = () => invoke<void>('bedrock_launch', {})
export const bedrockJoin = (host: string, port: number) => invoke<void>('bedrock_join', { host, port })
export const bedrockInstall = () => invoke<BedrockInstall>('bedrock_install', {})
export const bedrockOwnership = (accountId: string) => invoke<BedrockOwnership>('bedrock_ownership', { accountId })

export const addLocalFile = (profile: string, kind: string, path: string) =>
  invoke<string>('add_local_file', { profile, kind, path })

export const pickContentFiles = (kind: string) => invoke<string[]>('pick_content_files', { kind })

export const addServer = (profile: string, name: string, ip: string) =>
  invoke<ServerEntry[]>('add_server', { profile, name, ip })

export const backupWorld = (profile: string, folder: string) =>
  invoke<string>('backup_world', { profile, folder })

export const listBackups = (profile: string) => invoke<string[]>('list_backups', { profile })

/// Empty `file` with a non-empty `mismatch` means nothing fits the build: the
/// mismatch text lists the versions the project does ship.
export interface ContentInstall {
  file: string
  mismatch: string
  warning: string
}

/// One project the resolver decided about. `problem` is filled only for
/// dependencies nothing compatible was found for.
export interface DepNode {
  source: 'modrinth' | 'curseforge' | 'millida'
  project_id: string
  version_id: string
  title: string
  icon: string
  version_number: string
  file_name: string
  size: number
  relation: string
  required_by: string
  problem: string
}

export interface DepConflict {
  title: string
  file_name: string
  with: string
  reason: string
}

export interface DepPlan {
  title: string
  version_number: string
  mismatch: string
  required: DepNode[]
  optional: DepNode[]
  missing: DepNode[]
  conflicts: DepConflict[]
  truncated: boolean
}

export interface PlanItem {
  source: string
  project_id: string
  version_id?: string
}

export interface DepReport {
  installed: string[]
  failed: string[]
}

export interface AuditIssue {
  kind: 'missing' | 'conflict' | 'version' | 'loader'
  title: string
  detail: string
  file_name: string
  fix: DepNode | null
  dep?: string
  dep_kind?: 'mod' | 'resourcepack' | 'shader' | 'datapack'
}

export interface DepAudit {
  checked: number
  issues: AuditIssue[]
}

export const depPlan = (
  profile: string,
  kind: string,
  source: string,
  project: string,
  versionId?: string,
) => invoke<DepPlan>('dep_plan', { profile, kind, source, project, versionId: versionId || null })

export const installDepItems = (profile: string, kind: string, items: PlanItem[]) =>
  invoke<DepReport>('install_dep_items', { profile, kind, items })

export const auditDeps = (profile: string) => invoke<DepAudit>('audit_deps', { profile })

export const cfInstall = (
  modId: number,
  gameVersion: string,
  profile: string,
  kind: string,
  fileId?: number,
  allowMismatch = false,
) =>
  invoke<ContentInstall>('cf_install', {
    modId,
    gameVersion,
    profile,
    kind,
    fileId: fileId ?? null,
    allowMismatch,
  })

export const cfInstallModpack = (modId: number, fileId?: number) =>
  invoke<Profile>('cf_install_modpack', { modId, fileId: fileId ?? null })

export interface CfImage {
  url: string
  title: string
}

export interface CfProject {
  id: number
  name: string
  summary: string
  logo: string
  downloads: number
  authors: string
  categories: string[]
  game_versions: string[]
  website: string
  updated: string
  description: string
  gallery: CfImage[]
}

export interface CfFileInfo {
  id: number
  name: string
  file_name: string
  game_versions: string[]
  loaders: string[]
  size: number
  date: string
  release: number
  server_pack: boolean
}

export const cfProject = (modId: number) => invoke<CfProject>('cf_project', { modId })

export const cfFiles = (modId: number, gameVersion = '') =>
  invoke<CfFileInfo[]>('cf_files', { modId, gameVersion })

export const cfInstallWorld = (modId: number, profile: string, force = false) =>
  invoke<WorldInstall>('cf_install_world', { modId, profile, force })

/**
 * Файл каталога Millida (мод, пак, шейдер, дата-пак, карта) в сборку. Ссылку —
 * подписанную для платного — ядро берёт само: webview называет только сборку,
 * материал и id файла.
 */
export const installCatalogFile = (
  profile: string,
  kind: string,
  slug: string,
  fileId: string,
  title: string,
  sha1?: string | null,
) => invoke<ContentInstall>('install_catalog_file', { profile, kind, slug, fileId, title, sha1: sha1 || null })

export const cfSearch = (
  query: string,
  kind: string,
  gameVersion: string,
  loader: string,
  index = 0,
  category = 0,
  sort = 0,
) => invoke<CfHit[]>('cf_search', { query, kind, gameVersion, loader, index, category, sort })

export const checkUpdates = (profile: string, kind: string) =>
  invoke<UpdateInfo[]>('check_updates', { profile, kind })

export const countScreenshots = (profile: string) => invoke<number>('count_screenshots', { profile })

export const createProfile = (
  name: string,
  version: string,
  fabric: boolean,
  loader: string,
  icon: string | null,
  loaderVersion: string | null = null,
) => invoke<Profile>('create_profile', { name, version, fabric, loader, loaderVersion, icon })

export const deleteContent = (profile: string, kind: string, name: string) =>
  invoke<void>('delete_content', { profile, kind, name })

export const deleteProfile = (name: string) => invoke<Profile[]>('delete_profile', { name })

export const deleteWorld = (profile: string, folder: string) => invoke<void>('delete_world', { profile, folder })

export const renameProfile = (name: string, newName: string) =>
  invoke<Profile[]>('rename_profile', { name, newName })

export const setProfileLoader = (name: string, version: string, loader: string, loaderVersion: string | null = null) =>
  invoke<Profile[]>('set_profile_loader', { name, version, loader, loaderVersion })

export const detectJava = () => invoke<JavaInfo[]>('detect_java')

export interface JavaRuntime {
  major: number
  size: number
  path: string
  in_use: boolean
}

export const listJavaRuntimes = () => invoke<JavaRuntime[]>('list_java_runtimes')

export const defaultJava = () => invoke<JavaInfo | null>('default_java')

export const setDefaultJava = (path: string | null) => invoke<void>('set_default_java', { path })

export const javaMajors = () => invoke<number[]>('java_majors')

export const downloadJavaRuntime = (major: number) => invoke<string>('download_java_runtime', { major })

export const removeJavaRuntime = (major: number) => invoke<number>('remove_java_runtime', { major })

export interface DiscordStatus {
  connected: boolean
  app_id: string
  last_error: string
  last_activity: string
  /** Discord account the activity is shown on; empty when nothing is shown. */
  userId: string
}

export const discordPresence = (
  details: string,
  state: string,
  playing: boolean,
  largeImage?: string,
  largeText?: string,
  joinUrl?: string,
  profileSlug?: string,
) => invoke<DiscordStatus>('discord_presence', { details, state, playing, largeImage, largeText, joinUrl, profileSlug })

export const discordStatus = () => invoke<DiscordStatus>('discord_status')

export const discordReconnect = () => invoke<DiscordStatus>('discord_reconnect')

export const discordClear = () => invoke<void>('discord_clear')

export const duplicateProfile = (name: string) => invoke<Profile[]>('duplicate_profile', { name })

export const exportMrpack = (profile: string, name: string, version: string, description: string) =>
  invoke<string>('export_mrpack', { profile, name, version, description })

/** Своя сборка → архив `.mrpack` в корень сервера хостинга; возвращает имя архива. */
export const hostingSendBuild = (profile: string, serverId: string) =>
  invoke<string>('hosting_send_build', { profile, serverId })

export const getPlaytime = (profile: string) => invoke<number>('get_playtime', { profile })

export interface PlayEntry {
  key: string
  label: string
  seconds: number
  last: number
  sessions: number
}

export interface PlayStats {
  total_seconds: number
  sessions: number
  builds: PlayEntry[]
  servers: PlayEntry[]
  last_build: string
  last_server: string
  last_server_name: string
  last_at: number
}

export const getPlayStats = () => invoke<PlayStats>('get_play_stats')

export const labelServer = (addr: string, name: string) => invoke<void>('label_server', { addr, name })

export const getProfileGroups = () => invoke<ProfileGroups>('get_profile_groups')

export interface ImportExtra {
  name: string
  bytes: number
  suggested: boolean
}

export interface ImportedInstance {
  profile: Profile
  left_behind: string[]
}

export const importExtras = (path: string) => invoke<ImportExtra[]>('import_extras', { path })

export const importInstance = (path: string, name: string, version: string, loader: string, extras?: string[]) =>
  invoke<ImportedInstance>('import_instance', { path, name, version, loader, extras: extras ?? null })

export const importPackFile = (path?: string) => invoke<Profile>('import_pack_file', { path: path || null })

export const importDroppedPack = (id: number) => invoke<Profile>('import_dropped_pack', { id })
/// Установка из каталога Millida. Вебвью называет материал и файл, адрес файла
/// ядро узнаёт у API само (engine/content/millida.rs).
export interface CatalogInstallReq {
  slug: string
  title: string
  icon?: string
  via: 'file' | 'curated'
  article?: string
  section?: string
  fileId: string
  profile?: string
  kind: string
  versionLabel?: string
  sha1?: string
  sha256?: string
  size?: number
  game?: string
  loader?: string
  loaderVersion?: string
}

export interface CatalogInstall {
  file: string
  profile: Profile | null
}

export const catalogInstall = (req: CatalogInstallReq) => invoke<CatalogInstall>('catalog_install', { req })

/// Материал каталога с зависимостями по плану API (engine/content/millida_plan.rs).
export interface CatalogPlanReq {
  slug: string
  title: string
  icon?: string
  profile: string
  kind: string
  /// Необязательные зависимости, отмеченные человеком (slug каталога).
  optional?: string[]
}

export interface CatalogPlanDone {
  file: string
  installed: string[]
  skipped: string[]
  missing: string[]
}

export const catalogInstallPlan = (req: CatalogPlanReq) => invoke<CatalogPlanDone>('catalog_install_plan', { req })

export const installContent = (
  project: string,
  gameVersion: string,
  profile: string,
  kind: string,
  allowMismatch = false,
) => invoke<ContentInstall>('install_content', { project, gameVersion, profile, kind, allowMismatch })

export const installMod = (project: string, gameVersion: string, profile: string) =>
  invoke<ContentInstall>('install_mod', { project, gameVersion, profile })

export const installModpack = (slug: string) => invoke<Profile>('install_modpack', { slug })

export const installModpackVersion = (slug: string, versionId: string) =>
  invoke<Profile>('install_modpack_version', { slug, versionId })

/** Готовая сборка каталога Millida: ставится только отсюда, файла в вебе нет. */
export const installCatalogPack = (slug: string) => invoke<Profile>('install_catalog_pack', { slug })

/** The core resolves pack, version and file from the build's settings: the webview names only the build. */
export const updateCatalogPack = (profile: string) => invoke<Profile>('update_catalog_pack', { profile })
/** Card icon and content protection onto an installed catalogue build; true when something changed. */
export const syncCatalogPack = (profile: string) => invoke<boolean>('sync_catalog_pack', { profile })
export const protectedBuilds = () => invoke<string[]>('protected_builds')

export interface PackAutoUpdate {
  catalog: boolean
  on: boolean
  modified: boolean
  chosen: boolean | null
  forced: boolean
  removedMods: string[]
  addedMods: string[]
}

export const packAutoUpdate = (profile: string) => invoke<PackAutoUpdate>('pack_auto_update', { profile })
export const setPackAutoUpdate = (profile: string, on: boolean) =>
  invoke<PackAutoUpdate>('set_pack_auto_update', { profile, on })

export interface PackCandidate {
  fileId: string
  version: string
  side: string
  size: number
  sha512: string | null
  report: unknown
  launchChecked: { ok: boolean; at: string } | null
}

/**
 * Версия сборки, которая ждёт проверки. Для всех, кроме проверяющих, ответ
 * пустой — кнопка появляется только у них, и не потому, что мы её прячем.
 */
export const packReviewCandidate = (slug: string) =>
  invoke<{ slug: string; title?: string; candidate: PackCandidate | null }>('pack_review_candidate', { slug })

export interface PackReviewItem {
  slug: string
  title: string
  fileId: string
  version: string
  size: number
  launchChecked: { ok: boolean; at: string } | null
}

/** Что ждёт проверки лично у меня. У игрока список пустой. */
export const packReviewQueue = () => invoke<PackReviewItem[]>('pack_review_queue')

/** Поставить версию с проверки: запустить её и есть вся работа проверяющего. */
export const installPackCandidate = (slug: string) =>
  invoke<Profile>('install_pack_candidate', { slug })

export interface MillidaPack {
  slug: string
  title: string
  summary: string
  cover: string | null
  downloads: number
  game: string
  loader: string
  /** Платная сборка: ставится по доступу на аккаунте. */
  accessRequired: boolean
  /** Своя сборка студии, файлы закрыты: «Эксклюзив». Остальные сборки студии — переводы. */
  protectedContent?: boolean
  hasServer: boolean
  /** Кто собрал. Пусто — подписи нет. */
  author?: string | null
  /** Draft shown only to this account's reviewers. */
  preview?: boolean
  partner?: { slug: string; name: string } | null
  /** Players right now, polled by the server from the partner's own counter. */
  online?: number | null
  /** Looping mp4 over the cover on cards; the cover is its poster. */
  coverVideo?: string | null
  /** Cards of this pack wear the premium skin. */
  premiumCard?: boolean
}

/** Наши сборки для списка «Контент» — рядом с Modrinth и CurseForge. */
export const millidaPacks = () => invoke<MillidaPack[]>('millida_packs', { lang: getLocale() })

/** Активация ключа доступа к платной сборке. */
export const packBuyUrl = (slug: string) => invoke<string>('pack_buy_url', { slug })
export const redeemPackKey = (slug: string, code: string) =>
  invoke<{ ok: boolean; already: boolean }>('redeem_pack_key', { slug, code })

/** Признак отказа по доступу: по нему открывается окно ввода ключа. */
export const PACK_ACCESS_PREFIX = 'pack-access: '

export interface MigrateItem {
  file_name: string
  title: string
  project_id: string
  version_number: string
  ok: boolean
  note: string
}

export interface MigratePlan {
  items: MigrateItem[]
  ready: number
  missing: number
  unlinked: string[]
  suggested_name: string
}

export interface MigrateResult {
  profile: Profile
  moved: number
  failed: string[]
}

export const migratePlan = (profile: string, version: string, loader: string) =>
  invoke<MigratePlan>('migrate_plan', { profile, version, loader })

export const migrateProfile = (
  profile: string,
  version: string,
  loader: string,
  loaderVersion: string | null = null,
  name: string | null = null,
) => invoke<MigrateResult>('migrate_profile', { profile, version, loader, loaderVersion, name })

export const installVersion = (
  project: string,
  versionId: string,
  profile: string,
  kind: string,
  allowMismatch = false,
) => invoke<ContentInstall>('install_version', { project, versionId, profile, kind, allowMismatch })

// Names the account to play as; the core resolves the credentials itself.
export interface LaunchAuth {
  kind: 'offline' | 'microsoft' | 'millida'
  accountId?: string
  uuid?: string
  xuid?: string
}

/// What the core answers to Play: "started" is a new game process. The others are not launches:
/// "focused" (that build is running and its window came forward), "running" (running, nothing to
/// raise), "starting" (its first start is still under way).
export type LaunchOutcome = 'started' | 'focused' | 'running' | 'starting'

/// `prepMs`: time between the click and this call, for the timing the core reports.
export const launchGame = (version: string, nick: string, fabric: boolean, ramMb: number, auth: LaunchAuth, prepMs?: number) =>
  invoke<string>('launch_game', { version, nick, fabric, ramMb, auth, prepMs })

/// Play on a build that is already running: its window comes forward and the outcome ("focused" or
/// "running") comes back, or null when the core does not have that game (Play goes the usual way).
export const raiseRunning = (profile: string) => invoke<string | null>('raise_running', { profile })

/// The build of a running game by its process id (without one — the only game running), or null: a game this
/// launcher did not start has no way back.
export const runningProfile = (pid: number | null) => invoke<string | null>('running_profile', { pid })

export const launchProfile = (profile: string, nick: string, ramMb: number, auth: LaunchAuth, prepMs?: number) =>
  invoke<string>('launch_profile', { profile, nick, ramMb, auth, prepMs })

/// What preparing a build ahead of Play found (engine/game/pipeline/warm.rs): `ready` — Play
/// starts the game at once; `cold` — something must be downloaded first; `skipped` — not now.
export interface WarmOutcome {
  state: 'ready' | 'cold' | 'skipped'
  why: string
  ms: number
  missingDeps: number
}

/// Prepares the build for Play without starting it and without downloading the game.
export const warmLaunch = (profile: string, auth?: LaunchAuth) => invoke<WarmOutcome>('warm_launch', { profile, auth })

export const listContent = (profile: string, kind: string) =>
  invoke<ModFile[]>('list_content', { profile, kind })

export const scanContentLocal = (profile: string, kind: string) =>
  invoke<ModFile[]>('scan_content_local', { profile, kind })

export const scanContent = (profile: string, kind: string) =>
  invoke<ScanResult>('scan_content', { profile, kind })

export const listLogs = (profile: string) => invoke<string[]>('list_logs', { profile })

export const listProfiles = () => invoke<Profile[]>('list_profiles')

export const listScreenshots = (profile: string) => invoke<string[]>('list_screenshots', { profile })

export const listServers = (profile: string) => invoke<ServerEntry[]>('list_servers', { profile })

export const listVersions = () => invoke<string[]>('list_versions')

export const listVersionsTyped = () => invoke<McVersion[]>('list_versions_typed')

export const listLoaderVersions = (loader: string, mcVersion: string) =>
  invoke<LoaderBuild[]>('list_loader_versions', { loader, mcVersion })

export const listWorldInstalls = (profile: string) => invoke<string[]>('list_world_installs', { profile })

export const listWorlds = (profile: string) => invoke<WorldEntry[]>('list_worlds', { profile })

/** Desktop shortcut to the build or one of its worlds/servers; returns the file path. */
export const createBuildShortcut = (profile: string, world: string | null = null, server: string | null = null) =>
  invoke<string>('create_build_shortcut', { profile, world, server })
/** A millida://launch link carries a key only shortcuts made here hold. */
export const shortcutTrusted = (key: string, profile: string, quickplay: string | null) =>
  invoke<boolean>('shortcut_trusted', { key, profile, quickplay })

export const loadProfileSettings = (profile: string) =>
  invoke<ProfileSettings>('load_profile_settings', { profile })

export interface FpsBoostState {
  enabled: boolean
  mods: string[]
  skipped: string[]
  flags: string[]
  video: boolean
  vanilla: boolean
  stale: boolean
  /** False for a catalogue pack that starts by its own description: the author tuned it. */
  applicable?: boolean
  /** The player picked VulkanMod over Sodium for the renderer. */
  vulkan?: boolean
  /** VulkanMod exists for this loader, game version and system. */
  vulkanAvailable?: boolean
  /** Shaders are on: Iris needs Sodium, so VulkanMod cannot be picked. */
  vulkanBlocked?: boolean
}

export const fpsBoostState = (profile: string) => invoke<FpsBoostState>('fps_boost_state', { profile })

/** video — options.txt под железо (lib/perfTier.ts); без него ядро ставит общий набор. */
export const setFpsBoost = (profile: string, on: boolean, keepOptions = false, video?: [string, string][], vulkan?: boolean) =>
  invoke<FpsBoostState>('set_fps_boost', { profile, on, keepOptions, video: video ?? null, vulkan: vulkan ?? null })

export interface ShadersState {
  enabled: boolean
  /** The loader takes shader mods at all (Fabric, Quilt, Forge, NeoForge). */
  supported: boolean
  /** False for a catalogue pack whose author tuned its graphics. */
  applicable: boolean
  /** OptiFine is in the build: Iris and Sodium crash next to it. */
  optifine: boolean
  pack: string
}

export const shadersState = (profile: string) => invoke<ShadersState>('shaders_state', { profile })

export interface PackContents {
  game: string
  loader: string
  loaderVersion: string
  mods: { name: string; size: number }[]
  resourcepacks: { name: string; size: number }[]
  shaderpacks: { name: string; size: number }[]
  /** Files the archive carries itself: configs, worlds, own jars. */
  bundled: number
  totalBytes: number
}

/** What a Modrinth modpack holds, read before it is installed. */
export const modpackContents = (slug: string, versionId: string | null = null) =>
  invoke<PackContents>('modpack_contents', { slug, versionId })
/** What a Millida catalogue pack holds, from its archive's table of contents (needs a Millida sign-in). */
export const catalogPackContents = (slug: string) => invoke<PackContents>('catalog_pack_contents', { slug })

/** The .mrpack a hosting server's owner uploaded: the core downloads it from the API and keeps it only if sha512 and size match. */
export const installServerPackFile = (serverId: string, sha512: string, size: number, name: string) =>
  invoke<Profile>('install_server_pack_file', { serverId, sha512, size, name })

/** One of a hosting server's own mods the player approved: downloaded from the API into the build's mods/, kept only if sha512 and size match. */
export const installServerModFile = (profile: string, serverId: string, sha512: string, size: number, fileName: string, ticket: string) =>
  invoke<string>('install_server_mod_file', { profile, serverId, sha512, size, fileName, ticket })

/** What a build shares with the other builds that share the same thing. */
export interface CommonShare {
  options: boolean
  servers: boolean
  resourcepacks: boolean
  shaderpacks: boolean
}

export const commonShareState = (profile: string) => invoke<CommonShare>('common_share_state', { profile })
export const setCommonShare = (profile: string, share: CommonShare) => invoke<CommonShare>('set_common_share', { profile, share })
export const setShaders = (profile: string, on: boolean) => invoke<ShadersState>('set_shaders', { profile, on })

export interface FpsRecord {
  /** Средний FPS сессии: отчёты мода раз в 5 с, только в мире и с окном игры впереди. */
  avg: number
  /** Средний самой медленной двадцатой части отчётов — так ощущаются подлагивания. */
  low: number
  minutes: number
  preset: string | null
  /** Unix-секунды конца сессии. */
  at: number
}

export interface GfxPresetState {
  preset: string | null
  /** 'own' — выбран у сборки, 'global' — взят из общего выбора. */
  source: string | null
  /** Выбор игрока для сборки, применится перед запуском: id, 'auto' (под ПК), 'none' (не трогать) или null (как в общих настройках). */
  want: string | null
  canRevert: boolean
  applicable: boolean
  /** Игра эту сборку ещё не запускала: новая сборка, её берёт общий выбор. */
  fresh: boolean
  /** Загрузчик держит моды-ускорители. */
  mods: boolean
  /** Шейдеры ставятся на этот загрузчик, и ядро видит дискретную карту (или не может сказать). */
  shadersOk: boolean
  lastFps: FpsRecord | null
  beforeFps: FpsRecord | null
  skipped: string[]
  /** Драйвер, на котором Sodium не запускается (Sodium wiki): Sodium не ставим, предлагаем сайт производителя. */
  driver: DriverIssue | null
  /** Пресет поставлен для ноутбука на батарее: ступень ниже и 60 FPS. */
  battery: boolean
  /** Поставлен из «Авто»: у мода Millida включена авто-дальность. */
  auto: boolean
  /** Игрок менял графику пресета в игре — ступень «Своя», лаунчер её не перезаписывает. */
  custom: boolean
}

export interface DriverIssue {
  card: string
  version: string
  url: string
}

export const gpuDriverIssue = () => invoke<DriverIssue | null>('gpu_driver_issue')

export const gfxPresetState = (profile: string) => invoke<GfxPresetState>('gfx_preset_state', { profile })

/** video — options.txt уровня под экран (lib/gfxPresets.ts); ядро пропускает только графические ключи. */
/** auto — выбран «Авто»: ядро включит авто-дальность в профиле мода (millida-perf.json). */
export const applyGfxPreset = (profile: string, preset: string, video?: [string, string][], source: 'own' | 'global' = 'own', battery = false, auto = false) =>
  invoke<GfxPresetState>('apply_gfx_preset', { profile, preset, video: video ?? null, source, battery, auto })

export const revertGfxPreset = (profile: string) => invoke<GfxPresetState>('revert_gfx_preset', { profile })

/** Сыгранные сборки без выбора графики — для кнопки «Оптимизировать мои сборки (N)». */
export const gfxUnchosenBuilds = () => invoke<string[]>('gfx_unchosen_builds')

/** Выбор на странице сборки: сохраняется сразу, ставится перед следующим запуском. null — как в общих настройках. */
export const chooseGfxPreset = (profile: string, preset: string | null) =>
  invoke<GfxPresetState>('choose_gfx_preset', { profile, preset })

export type ApiMarket = 'RU' | 'EN'

export const millidaApi = <T = unknown>(path: string, method: string, body?: unknown, market?: ApiMarket, lang?: string, tz?: string) =>
  invoke<T>('millida_api', { path, method, body: body === undefined ? null : body, market: market ?? null, lang: lang ?? null, tz: tz ?? null })

/// Raw bytes to a hosting upload route; the token is added by the core. `id` ties the progress events
/// (`remote-upload-progress`) to this call.
export const millidaUploadRaw = (path: string, method: string, id: string, bytes: Uint8Array) => {
  const T = tauri()
  if (!T) return Promise.reject(new Error('no tauri'))
  return T.core.invoke<unknown>('millida_upload_raw', bytes, {
    headers: { 'x-path': path, 'x-method': method, 'x-upload-id': id },
  })
}

export interface MillidaLoginPoll {
  status: 'pending' | 'ok' | 'denied' | 'expired'
  user?: { id: string; email: string; nickname: string | null } | null
  channel?: string
}

// The issued tokens stay in the core vault; only the signed-in user comes back.
export const millidaLoginPoll = (deviceCode: string) => invoke<MillidaLoginPoll>('millida_login_poll', { deviceCode })

export const millidaLogout = () => invoke<void>('millida_logout')

export const apiReachability = () => invoke<unknown>('api_reachability')

export interface SessionStatus {
  millida: boolean
  accounts: Record<string, boolean>
}

export const sessionStatus = (accountIds: string[]) => invoke<SessionStatus>('session_status', { accountIds })

export const modpackInfo = (profile: string) => invoke<ModpackInfo>('modpack_info', { profile })

export const modpackVersions = (slug: string) => invoke<ModpackVersion[]>('modpack_versions', { slug })

export const msDevicePoll = (deviceCode: string) => invoke<DevicePoll>('ms_device_poll', { deviceCode })

export const msDeviceStart = () => invoke<DeviceStart>('ms_device_start')

export const mcTextures = (query: string) => invoke<McTextures>('mc_textures', { query })

// Binds the tokens the core kept from the finished login to the account row.
export const msSessionCommit = (deviceCode: string, accountId: string) =>
  invoke<void>('ms_session_commit', { deviceCode, accountId })

export const msSessionRefresh = (accountId: string) => invoke<MsSessionResult>('ms_session_refresh', { accountId })

export const msSessionValidate = (accountId: string) => invoke<MsSessionResult>('ms_session_validate', { accountId })

export const msSessionForget = (accountId: string) => invoke<void>('ms_session_forget', { accountId })

/// The account list as the core keeps it (no tokens); null until this window has handed its own over once.
export const accountsLoad = () => invoke<{ accounts: Array<Record<string, unknown>>; active: string } | null>('accounts_load')

export const accountsSync = (accounts: unknown[], active: string) => invoke<void>('accounts_sync', { accounts, active })

export interface MsCape {
  id: string
  alias: string
  url: string | null
  active: boolean
}

export interface MsProfile {
  uuid: string
  nick: string
  skin: string | null
  slim: boolean
  capes: MsCape[]
}

export const msProfile = (accountId: string) => invoke<MsProfile>('ms_profile', { accountId })

export const msResetSkin = (accountId: string) => invoke<unknown>('ms_reset_skin', { accountId })

export const msSetCape = (accountId: string, capeId: string) => invoke<unknown>('ms_set_cape', { accountId, capeId })

export const msUploadSkin = (accountId: string, pngBase64: string, slim: boolean) =>
  invoke<{ skin: string | null }>('ms_upload_skin', { accountId, pngBase64, slim })

export const openProfileFolder = (name: string) => invoke<void>('open_profile_folder', { name })

export const openScreenshots = (profile: string) => invoke<void>('open_screenshots', { profile })

export const openUrl = (url: string) =>
  invoke<void>('open_url', { url: withLauncherSource(url, useUi.getState().screen) }).catch((e) => showToast(t('Не удалось открыть ссылку: {error}', { error: tx(e) }), 'error'))

/** The friend's code when the clipboard holds nothing but it or the link; the text itself never leaves the core. */
export const inviteCodeInClipboard = () => invoke<string | null>('invite_code_in_clipboard')

export const cancelLaunch = () => invoke<void>('cancel_launch')

export const stopGame = (profile?: string | null) => invoke<void>('stop_game', { profile: profile || null })

export const runningGames = () => invoke<string[]>('running_games')

export const setGameInvite = (slug: string, code: string) => invoke<boolean>('set_game_invite', { slug, code })

export const claimGameInvites = () => invoke<string[]>('claim_game_invites')

export const gameDir = () => invoke<string>('game_dir')

export const setGameDir = (path: string, moveData: boolean) => invoke<string>('set_game_dir', { path, moveData })

export const pickGameDir = () => invoke<string | null>('pick_game_dir')
export interface CustomWallpaperFile {
  kind: string
  path: string
  name: string
}
export const pickWallpaper = () => invoke<CustomWallpaperFile | null>('pick_wallpaper')
export interface PublishedWallpaper {
  id: string
  name: string
  status: 'PENDING' | 'ACTIVE' | 'REJECTED'
  moderationNote: string | null
}
export const publishWallpaper = (path: string, name: string) =>
  invoke<PublishedWallpaper>('publish_wallpaper', { path, name })
export const saveLibraryWallpaper = (id: string) => invoke<CustomWallpaperFile>('save_library_wallpaper', { id })
export interface PickedTextureFile {
  name: string
  data: string
}
export const pickTexture = () => invoke<PickedTextureFile | null>('pick_texture')

export const openGameFolder = () => invoke<void>('open_game_folder')
export const openAntivirusSettings = () => invoke<void>('open_antivirus_settings')

export interface CliAction {
  action: 'launch' | 'repair' | 'clean'
  build: string | null
}
export const takeCliAction = () => invoke<CliAction | null>('take_cli_action')

export interface LaunchHooks {
  wrapper: string
  preLaunch: string
  postExit: string
  env: Record<string, string>
}
export const launchHooks = (profile: string) => invoke<LaunchHooks>('launch_hooks', { profile })
/// Resolves false when the player declined the native confirmation.
export const setLaunchHooks = (profile: string, hooks: LaunchHooks) => invoke<boolean>('set_launch_hooks', { profile, hooks })

export const backupsRootDir = () => invoke<string | null>('backups_root_dir')
/// Null when the player closed the folder picker.
export const pickBackupsRoot = () => invoke<string | null>('pick_backups_root')
export const resetBackupsRoot = () => invoke<void>('reset_backups_root')

export interface McNews {
  id: string
  title: string
  text: string
  date: string
  image: string | null
  link: string | null
}
export const minecraftNews = () => invoke<McNews[]>('minecraft_news')

export interface MusicTrackFile {
  path: string
  file: string
  title: string
}

export interface MusicAdded {
  added: number
  too_big: string[]
}

/// Большие медиафайлы из кэша ядра: имя из media/manifest.json → путь на диске.
export const mediaReady = () => invoke<Record<string, string>>('media_ready')

/// Скачать указанные файлы (имя с `/` на конце — всё под ним) и вернуть пути всего, что лежит в кэше из названного.
export const mediaFetch = (names: string[]) => invoke<Record<string, string>>('media_fetch', { names })

export const musicTracks = () => invoke<MusicTrackFile[]>('music_tracks')

export const openMusicFolder = () => invoke<void>('open_music_folder')

export const musicAdd = () => invoke<MusicAdded>('music_add')

export const musicRemove = (file: string) => invoke<void>('music_remove', { file })

export const downloadMcMusic = () => invoke<number>('download_mc_music')

export interface UiSoundFile {
  event: string
  path: string
}

export const uiSounds = () => invoke<UiSoundFile[]>('ui_sounds')

export const downloadUiSounds = () => invoke<UiSoundFile[]>('download_ui_sounds')

/** The game's ten block-breaking frames as PNG data URLs; empty when no installed version has them. */
export const breakingStages = () => invoke<string[]>('breaking_stages')

export const quickPlay = (
  profile: string,
  nick: string,
  ramMb: number,
  world: string | null,
  server: string | null,
  auth?: LaunchAuth,
  prepMs?: number,
) => invoke<string>('quick_play', { profile, nick, ramMb, world, server, auth, prepMs })

export const readLog = (profile: string, name: string) => invoke<string>('read_log', { profile, name })

export const removeServer = (profile: string, ip: string) =>
  invoke<ServerEntry[]>('remove_server', { profile, ip })

/** `true` — the player had this address in the list before the launcher: the entry is theirs. */
export const pinServerDat = (profile: string, name: string, ip: string, autoAdd = false, replaces: ServerEntry[] = []) =>
  invoke<boolean>('pin_server_dat', { profile, name, ip, autoAdd, replaces })
export const unpinServerDat = (profile: string, expired: ServerEntry[]) =>
  invoke<void>('unpin_server_dat', { profile, expired })
export const unpinPaidServerDat = (profile: string, paid: ServerEntry[]) =>
  invoke<void>('unpin_paid_server_dat', { profile, paid })
/** Which servers left which build; an empty profile is the list the builds share. */
export interface ForgottenServer {
  profile: string
  ip: string
}
/** `written` — entries on record as the launcher's own; the core touches no untagged entry that is not among them. */
export const forgetAutoServers = (written: ServerEntry[], listed: ServerEntry[]) =>
  invoke<ForgottenServer[]>('forget_auto_servers', { written, listed })
/** Набор визуалов для мода Millida: ядро кладёт `config/millida-preset.json` в папку сборки (lib/visualsPreset.ts). */
export const writeVisualsPreset = (profile: string, preset: 'pvp189' | 'crystals' | 'anarchy') =>
  invoke<void>('write_visuals_preset', { profile, preset })

export const saveProfileSettings = (
  profile: string,
  jvmArgs: string,
  width: number,
  height: number,
  javaPath: string,
) => invoke<void>('save_profile_settings', { profile, jvmArgs, width, height, javaPath })

export interface MilliOptionsReport {
  written: string[]
  kept: string[]
  rejected: string[]
  shader: boolean
}

/** Настройки сборки Милли: options.txt (белый список) и включённый шейдер. Ядро без команды — ошибка «not found». */
export const applyMilliOptions = (
  profile: string,
  options: Record<string, string>,
  shader: { loader: 'iris' | 'oculus'; file: string } | null,
) => invoke<MilliOptionsReport>('apply_milli_options', { profile, options, shader })

export const setProfileCds = (profile: string, on: boolean) => invoke<boolean>('set_profile_cds', { profile, on })
export const setProfileGpu = (profile: string, pref: GpuPref) =>
  invoke<GpuPref>('set_profile_gpu', { profile, pref })

export const gpuSwitchSupported = () => invoke<boolean>('gpu_switch_supported')

export interface SkinModState {
  on: boolean
  present: boolean
  conflict: string | null
  offReason: string | null
  quarantine: string | null
  millidaOn?: boolean
}

export const skinModState = (profile: string) => invoke<SkinModState>('skin_mod_state', { profile })

export const setSkinMod = (profile: string, on: boolean) =>
  invoke<SkinModState>('set_skin_mod', { profile, on })

export const liftMillidaModQuarantine = (profile: string) =>
  invoke<SkinModState>('lift_millida_mod_quarantine', { profile })

export const setProfileJavaMajor = (profile: string, major: number | null) =>
  invoke<string>('set_profile_java_major', { profile, major })

export const scanImports = () => invoke<FoundInstance[]>('scan_imports')
/** Offline nick from TLauncher's files; null when TLauncher left none. */
export const tlauncherNick = () => invoke<string | null>('tlauncher_nick')
export const planMoves = () => invoke<MoveCandidate[]>('plan_moves')
export const moveInstance = (path: string) => invoke<MoveOutcome>('move_instance', { path })
/** What keeps the picked builds from moving: their launcher (`game: false`, may be closed for the player) or a game from one of them. */
export interface MoveBlocker {
  label: string
  game: boolean
}
export const moveBlockers = (paths: string[]) => invoke<MoveBlocker[]>('move_blockers', { paths })
/** Asks the source launchers to quit and waits up to 10 s; returns those still running. */
export const closeMoveSources = (paths: string[]) => invoke<string[]>('close_move_sources', { paths })
/** «Выбрать папку» в импорте: выбор папки и сборки в ней. null — диалог закрыли. */
export const pickImportDir = () => invoke<FoundInstance[] | null>('pick_import_dir')

export const setProfileGroup = (name: string, group: string) =>
  invoke<void>('set_profile_group', { name, group })

export const setProfileIcon = (name: string, icon: string) =>
  invoke<Profile[]>('set_profile_icon', { name, icon })

export const pickProfileCover = (profile: string) =>
  invoke<Profile[] | null>('pick_profile_cover', { profile })
// Cover for a build that does not exist yet: the New build dialog gets the
// image before there is a profile. null — the picker was dismissed.
export const pickCoverImage = () => invoke<string | null>('pick_cover_image')


export const clearProfileCover = (profile: string) => invoke<Profile[]>('clear_profile_cover', { profile })

export const shareLog = (profile: string, name: string) => invoke<string>('share_log', { profile, name })

export const testJava = (path: string) => invoke<string>('test_java', { path })

export const pickJavaPath = () => invoke<JavaInfo | null>('pick_java_path')

export const toggleContent = (profile: string, kind: string, name: string, enable: boolean) =>
  invoke<void>('toggle_content', { profile, kind, name, enable })

export interface DependentMod {
  name: string
  title: string
}

/** Мод, который собираются выключить, и включённые моды, которым он нужен. */
export interface ModDependents {
  name: string
  title: string
  by: DependentMod[]
}


/** Ход поиска мода-виновника вылета (ядро: engine/content/bisect.rs). */
export interface BisectView {
  profile: string
  phase: 'test' | 'found' | 'stuck' | 'notMods'
  step: number
  suspects: number
  runsLeft: number
  /** Сколько модов сейчас выключено на время проверки. */
  off: number
  culprit: DependentMod | null
  /** Виновник подтверждён запуском без него одного. */
  verified: boolean
  /** Оставшиеся подозреваемые, когда дальше не сузить. */
  left: DependentMod[]
}



export const updateAll = (profile: string, kind: string) => invoke<number>('update_all', { profile, kind })

export const updateContent = (profile: string, kind: string, name: string) =>
  invoke<string>('update_content', { profile, kind, name })

export interface VersionChoice {
  id: string
  number: string
  channel: string
  date: string
  current: boolean
}

export const contentVersions = (profile: string, kind: string, name: string) =>
  invoke<VersionChoice[]>('content_versions', { profile, kind, name })

export const setContentVersion = (profile: string, kind: string, name: string, versionId: string) =>
  invoke<string>('set_content_version', { profile, kind, name, versionId })

export const updateModpack = (profile: string, versionId: string) =>
  invoke<Profile>('update_modpack', { profile, versionId })

export interface CrashEntry {
  file: string
  message: string
  details: string
  /** freeze — сторож интерфейса (не паника), page — страница окна не поднялась, panic — паника ядра. Старое ядро поля не шлёт. */
  kind?: 'freeze' | 'page' | 'panic'
}

export const appVersion = () => invoke<string>('app_version')
export const rememberInstallId = (id: string) => invoke<void>('remember_install_id', { id })
/** Запуск вместе с системой: включён ли и включить/выключить (ответ — итог). */
export const autostartState = () => invoke<boolean>('autostart_state')
/** Иконка окна/панели задач/Dock: default | spark | gold | diamond. */
export const setAppIcon = (id: string) => invoke<void>('set_app_icon', { id })
export const autostartSet = (on: boolean) => invoke<boolean>('autostart_set', { on })

export const uiTextKeys = () => invoke<string[]>('ui_text_keys', {})

export const setUiTexts = (texts: Record<string, string>) => invoke<number>('set_ui_texts', { texts })

export interface DeviceSpecs {
  os: string
  os_version: string
  arch: string
  cpu: string
  cpu_cores: number
  cpu_threads: number
  ram_mb: number
  gpus?: string[]
  /** Linux: how the window is drawn, one line (src-tauri/src/linux_window.rs). */
  window?: string | null
}

export const deviceSpecs = () => invoke<DeviceSpecs>('device_specs')

/// "ssd", "hdd" or "unknown": the drive under the games folder, read by the core.
export const diskKind = () => invoke<string>('disk_kind')

/// Why the webview's render process died last time, reported once by the page
/// that came back after it.
export interface WebviewFailure {
  kind: string
  reason: string
  freeMb: number
  totalMb: number
  reloaded: boolean
}

export const takeWebviewFailure = () => invoke<WebviewFailure | null>('take_webview_failure')

export const setWebviewLowMemory = (on: boolean) => invoke<void>('set_webview_low_memory', { on })

// Flatpak builds are updated by flatpak itself, so the in-app channel is hidden.
export const isFlatpak = () => invoke<boolean>('is_flatpak')


// Fallback update path over the same signed manifest, used when the updater
// plugin can neither check nor install.
export interface FallbackUpdate {
  version: string
  notes: string
  url: string
  file: string
  signature: string
  source: string
  /** CDN-зеркало тех же байтов, когда url ведёт в релиз на GitHub. */
  mirror?: string
  /** Манифест назвал релиз срочным: его не откладывают до выхода. */
  critical?: boolean
  /** Как версия пришла сюда: всем, тестерам, по доле раздачи или по ручной проверке. */
  from?: 'release' | 'beta' | 'share' | 'manual'
}

export interface FallbackInstall {
  version: string
  path: string
  started: boolean
}

export const updateFallbackCheck = (byHand = false) => invoke<FallbackUpdate | null>('update_fallback_check', { byHand })

export const updateNotes = () => invoke<FallbackUpdate | null>('update_notes')

export const updateFallbackStage = (skipDelta = false) => invoke<FallbackInstall | null>('update_fallback_stage', { skipDelta })
/** Обновление, которое ядро уже скачало и проверило: лежит на диске, окно его не теряет. */
export const updateStaged = () => invoke<FallbackInstall | null>('update_staged')

export interface DeltaStaged {
  version: string
  path: string
  patchBytes: number
  fullBytes: number
}

/// Обновление патчем от установленного exe (Windows). null — патча нет или он не вышел: качать обычным путём.
export const updateDeltaStage = () => invoke<DeltaStaged | null>('update_delta_stage')

export const updateFallbackRun = (path: string, restart = true) =>
  invoke<FallbackInstall>('update_fallback_run', { path, restart })

export const updateStableReturnStage = () => invoke<FallbackInstall | null>('update_stable_return_stage')

export const showAfterUpdate = () => invoke<void>('show_after_update')
/** Версия, которая на этом компьютере не открылась и откатилась: её больше не предлагаем. */
export const updateUndone = () => invoke<string | null>('update_undone')


export const uiPrefs = () => invoke<Record<string, string>>('ui_prefs')

export const setUiPref = (key: string, value: string) => invoke<void>('set_ui_pref', { key, value })

// Liveness signal: without it the core treats the window as blank and restarts it
// with a clean WebView2 profile, then without the GPU. Must be called once the UI
// actually mounted, not from main. `emergency`: the window runs without the GPU.
export interface PageMode {
  emergency: boolean
}
/** Restarts the launcher with the video card on. It comes back without it if the window does not open. */
export const retryGpu = () => invoke<void>('retry_gpu')
export const frontendReady = () => invoke<PageMode | null>('frontend_ready').catch(() => null)

export const readCrashes = () => invoke<CrashEntry[]>('read_crashes')

export const clearCrashes = () => invoke<void>('clear_crashes')

export const hostConsoleStart = (id: string) => invoke<void>('host_console_start', { id })
export const hostConsoleStop = () => invoke<void>('host_console_stop')

// Server files need an authenticated request the webview cannot make.
export const hostDownload = (id: string, path?: string) =>
  invoke<string | null>('host_download', { id, path: path ?? null })
export const hostUpload = (id: string, dir: string) => invoke<string | null>('host_upload', { id, dir })

export interface PingResult { online: number; max: number; motd: string; version: string; favicon: string | null; ms: number; /** Ники тех, кто сейчас на сервере. */ sample?: string[] }
export const pingServer = (addr: string) => invoke<PingResult>('ping_server', { addr })
export interface RepairReport { checked: number; restored: number; broken: string[]; refused: string[] }
export const repairProfile = (profile: string) => invoke<RepairReport>('repair_profile', { profile })

export const setLocalSkin = (skin: string | null, cape: string | null, slim: boolean) =>
  invoke<void>('set_local_skin', { skin, cape, slim })

export interface SkinDiagBuild {
  build: string
  mc: string
  loader: string
  state: string
  text: string
  conflict: string | null
  offReason: string | null
  playedAt: number | null
  agentSeen: boolean | null
  ownMod: boolean
  modToken: string | null
  root: string | null
  rootStale: boolean
  problems: string[]
}
export interface SkinDiagServer {
  ok: boolean
  reason?: string
  profile?: boolean
  licensed?: boolean
  skin?: boolean
  cape?: boolean
  skinReadable?: boolean
  capeReadable?: boolean
}
// The account route: what a vanilla build depends on entirely.
export interface SkinDiagSession {
  ok: boolean
  agent: boolean
  profile: boolean
  signed?: boolean
  skin?: boolean
  cape?: boolean
  domainOk?: boolean
  textureOk?: boolean
}
// What the launcher can put right by itself, and in which build: the report
// names it so the modal offers one button instead of a route into settings.
export interface SkinDiagFix {
  action: 'enable_mod'
  build: string
}
export interface SkinDiag {
  nick: string
  verdict: string
  text: string
  fix: SkinDiagFix | null
  server: SkinDiagServer | null
  session: SkinDiagSession | null
  owned: number | null
  builds: SkinDiagBuild[]
}
export const skinDiagnose = (nick: string, online: boolean, kind: string) =>
  invoke<SkinDiag>('skin_diagnose', { nick, online, kind })

// Textures live on disk: localStorage hit the webview quota and lost them silently.
export interface TextureEntry {
  file: string
  name: string
  slim: boolean
  slimManual: boolean
  data: string
}

export type TextureKind = 'skins' | 'capes'

export const listTextures = (kind: TextureKind) => invoke<TextureEntry[]>('list_textures', { kind })

export const saveTexture = (kind: TextureKind, name: string, data: string, slim: boolean) =>
  invoke<TextureEntry[]>('save_texture', { kind, name, data, slim })

// Downloaded by the core: the webview CSP blocks third-party hosts.
export const fetchTexture = (url: string) => invoke<string>('fetch_texture', { url })

// Returns the chosen path, or null when the save dialog was dismissed.
export const exportPng = (name: string, data: string) => invoke<string | null>('export_png', { name, data })

export const deleteTexture = (kind: TextureKind, file: string) =>
  invoke<TextureEntry[]>('delete_texture', { kind, file })

export const setTextureSlim = (kind: TextureKind, file: string, slim: boolean, manual: boolean) =>
  invoke<TextureEntry[]>('set_texture_slim', { kind, file, slim, manual })

// Served from the core cache, which survives restarts and rate-limits upstream.
export const headAvatar = (nick: string, size?: number) => invoke<string>('head_avatar', { nick, size })

export const cacheSize = () => invoke<number>('cache_size')
export const clearCache = () => invoke<number>('clear_cache')

export const trayAvailable = () => invoke<boolean>('tray_available')
export const hideToTray = () => invoke<void>('hide_to_tray')
export const mainWindowVisible = () => invoke<boolean>('main_window_visible')
export const showFromTray = () => invoke<void>('show_from_tray')
export const setRestoreOnExitNative = (on: boolean) => invoke<void>('set_restore_on_exit', { on })
/** Destroys the main window and its WebView2 (tray, game); `hold` parks it while page-only work runs. */
export const unloadMainWindow = (reason: 'tray' | 'game', hold: 'install' | 'call' | 'launch' | null, screen: string | null) =>
  invoke<void>('unload_main_window', { reason, hold, screen })
export interface WindowResume {
  reopened: boolean
  screen: string | null
  links: string[]
}
/** A rebuilt window asks once what to come back to. */
export const takeWindowResume = () => invoke<WindowResume>('take_window_resume')
/** The core repeats the last presence beat while the game runs without a window. */
export const rememberBeat = (path: '/friends/presence/heartbeat' | '/launcher/heartbeat', body: unknown) =>
  invoke<void>('remember_beat', { path, body })
/** The launcher beat over the core's own socket; "http" means it has to go the old way. */
export const realtimeBeat = (body: unknown) => invoke<'sent' | 'same' | 'http'>('realtime_beat', { body })
export const setTrayLastBuild = (build: string) => invoke<void>('set_tray_last_build', { build })

export interface OverlayState { enabled: boolean; toasts: boolean; cardMs: number }

export interface OverlayCard {
  uid: string
  nick: string
  text: string
  ts: number
  kind?: 'msg' | 'online' | 'play' | 'streak' | 'autostart'
  nicks?: string[]
  // Where a click on the card should land; without it the card is just a notice.
  open?: 'chat' | 'room' | 'friends' | 'call' | 'daily'
}
export const overlayState = () => invoke<OverlayState>('overlay_state')
export const overlaySetEnabled = (on: boolean) => invoke<void>('overlay_set_enabled', { on })
export const overlayNotify = (payload: OverlayCard) => invoke<void>('overlay_notify', { payload })
export const overlaySetToasts = (on: boolean) => invoke<void>('overlay_set_toasts', { on })
export const overlaySetCardMs = (ms: number) => invoke<void>('overlay_set_card_ms', { ms })
export const overlayToast = (payload: OverlayCard) => invoke<void>('overlay_toast', { payload })
export const overlayHide = () => invoke<void>('overlay_hide')
export const overlayAutostartOff = () => invoke<void>('overlay_autostart_off')
export const overlayReady = () => invoke<void>('overlay_ready')
export const overlayCleared = (seq: number) => invoke<void>('overlay_cleared', { seq })
export const overlayHitAreas = (rects: number[][]) => invoke<void>('overlay_hit_areas', { rects })
export const overlayOpen = (payload: OverlayCard) => invoke<void>('overlay_open', { payload })
export interface RealtimeRelayState {
  relay: boolean
  live: boolean
}
export const realtimeRelay = (payload: unknown) => invoke<void>('realtime_relay', { payload })
export const realtimeRelayState = () => invoke<RealtimeRelayState>('realtime_relay_state')


// ---- Shared file store across builds ----

export interface DedupReport {
  files: number
  unique: number
  linked: number
  totalBytes: number
  savedBytes: number
  storeBytes: number
  note?: string
}

/** Место одной сборки по папкам, байты. Общие файлы хранилища — в `shared`, в `total` не входят. */
export interface BuildUsage {
  name: string
  total: number
  mods: number
  saves: number
  screenshots: number
  logs: number
  crashReports: number
  resourcepacks: number
  shaderpacks: number
  other: number
  shared: number
  /** Столько освободит «Удалить старые логи» в этой сборке. */
  oldLogs: number
}

export interface DiskUsage {
  /** Самые тяжёлые первыми. */
  builds: BuildUsage[]
  /** Файлы общего хранилища, каждый один раз. */
  shared: number
  /** Сэкономлено общим хранилищем. */
  saved: number
  /** Версии, библиотеки, ресурсы игры и остальное вне сборок. */
  game: number
}


export const dedupeScan = () => invoke<DedupReport>('dedupe_scan')
export const dedupeRun = () => invoke<DedupReport>('dedupe_run')
export const dedupeGc = () => invoke<number>('dedupe_gc')

// ---- Auto-tuned memory and JVM flags ----

export interface Tuning {
  ramMb: number
  flags: string[]
  reasons: string[]
  totalRamMb: number
  mods: number
  shaders: boolean
  manualRamMb: number
}

export const tuneProfile = (profile: string) => invoke<Tuning>('tune_profile', { profile })
export const setAutoTune = (profile: string, on: boolean) => invoke<void>('set_auto_tune', { profile, on })
/** Auto memory for every build at once; off, a build without its own memory gets half the machine. */
export const autoTuneGlobal = () => invoke<boolean>('auto_tune_global')
export const setAutoTuneGlobal = (on: boolean) => invoke<void>('set_auto_tune_global', { on })
/** Memory of the build in MB, 0 for auto: the one value the launch takes. */
export const setProfileRam = (profile: string, mb: number) => invoke<void>('set_profile_ram', { profile, mb })

// ---- World manager ----

export interface WorldInfo {
  folder: string
  name: string
  lastPlayed: number
  sizeBytes: number
  icon: string
  mode: string
  hardcore: boolean
  cheats: boolean
  difficulty: string
  version: string
  seed: string
  backups: number
  unreadable: boolean
}

export const worldDetails = (profile: string) => invoke<WorldInfo[]>('world_details', { profile })
export const renameWorld = (profile: string, folder: string, name: string) =>
  invoke<WorldInfo>('rename_world', { profile, folder, name })
export const duplicateWorld = (profile: string, folder: string) =>
  invoke<WorldInfo>('duplicate_world', { profile, folder })
// null — the save dialog was dismissed
export const exportWorld = (profile: string, folder: string) =>
  invoke<string | null>('export_world', { profile, folder })
export const importWorld = (profile: string) => invoke<WorldInfo>('import_world', { profile })
export const restoreWorldBackup = (profile: string, file: string) =>
  invoke<WorldInfo>('restore_world_backup', { profile, file })
export const deleteWorldBackup = (profile: string, file: string) =>
  invoke<void>('delete_world_backup', { profile, file })
export const openWorldFolder = (profile: string, folder: string) =>
  invoke<void>('open_world_folder', { profile, folder })

// ---- Pictures in the viewer ----

// One of the two: a link the app itself rendered, or a file the launcher wrote.
export interface PictureRef {
  url?: string
  path?: string
  /** Картинка, нарисованная в самом лаунчере: байты в base64 и имя файла для «Сохранить». */
  data?: string
  name?: string
}

export const copyPicture = (src: PictureRef) => invoke<void>('copy_picture', { src })
export const savePictureAs = (src: PictureRef) => invoke<string | null>('save_picture_as', { src })

// ---- Screenshot gallery ----

export interface Screenshot {
  profile: string
  name: string
  path: string
  sizeBytes: number
  takenAt: number
  width: number
  height: number
  caption: string
  album: string
}

// An empty build name means screenshots of every build.
export const screenshotGallery = (profile: string) => invoke<Screenshot[]>('screenshot_gallery', { profile })
export const deleteScreenshot = (profile: string, name: string) =>
  invoke<void>('delete_screenshot', { profile, name })
export const saveScreenshotAs = (profile: string, name: string) =>
  invoke<string | null>('save_screenshot_as', { profile, name })
export const shareScreenshot = (profile: string, name: string) =>
  invoke<string>('share_screenshot', { profile, name })
export const setScreenshotNote = (profile: string, name: string, caption: string, album: string) =>
  invoke<{ caption: string; album: string }>('set_screenshot_note', { profile, name, caption, album })
export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}
/// Resolves to the new file's name; the original is kept.
export const cropScreenshot = (profile: string, name: string, rect: CropRect) => invoke<string>('crop_screenshot', { profile, name, rect })

// ---- Mod safety check ----

export interface ModVerdict {
  file: string
  title: string
  verdict: 'ok' | 'unknown' | 'suspicious' | 'blocked'
  reasons: string[]
  sha1: string
  source: string
  enabled: boolean
  size: number
}

export interface SafetyReport {
  profile: string
  checked: number
  ok: number
  unknown: number
  suspicious: number
  blocked: number
  items: ModVerdict[]
  checkedAt: number
  note?: string
}

/// The player has read that a harmful mod was taken out: the refused build may start again.
export const threatsRead = () => invoke<void>('threats_read')
export const scanModSafety = (profile: string) => invoke<SafetyReport>('scan_mod_safety', { profile })
export const scanPickedFiles = () => invoke<SafetyReport | null>('scan_picked_files')
export const quarantineMods = (profile: string, files: string[]) =>
  invoke<number>('quarantine_mods', { profile, files })

// ---- Crash diagnosis ----

export const applyCrashFix = (profile: string, kind: string, arg: string) =>
  invoke<string>('apply_crash_fix', { profile, kind, arg })

export interface LiveLogSnapshot {
  profile: string
  seq: number
  lines: string[]
}

/** Всё, что игра написала с запуска: лог, открытый позже, видит и начало. */
export const gameLogSnapshot = () => invoke<LiveLogSnapshot>('game_log_snapshot')

/** Совет помощника лагов на острове запущенной игры; false — мод не подключён, в игре его не увидят. */
export const gameNotice = (profile: string, title: string, detail: string) => invoke<boolean>('game_notice', { profile, title, detail })

export interface RamCheck {
  heapMb: number
  needMb: number
  fitMb: number
  totalMb: number
  availableMb: number
  mods: number
  manual: boolean
  packOwned: boolean
  /** -Xmx of the build's own JVM arguments, 0 without one. */
  ownArgsMb: number
  /** Memory bounds of a catalogue pack, 0 for no bound. */
  packMinMb: number
  packMaxMb: number
  /** Сколько памяти нужно этой сборке каталога по телеметрии, 0 — нет в списке. */
  packNeedMb?: number
  /** Сколько памяти Windows ещё может выдать программам, 0 — неизвестно. */
  commitFreeMb?: number
}

/** Моды каталога в сборке: номера проектов и версий, без имён файлов. */
export interface ModsSet {
  /** Отпечаток набора, 16 знаков. */
  set: string
  /** `источник:проект:версия`, `:1` в конце — мод поставил сам лаунчер. */
  items: string[]
  /** Сколько модов без номера проекта. */
  unknown: number
  shader: string
}

export const modsSet = (profile: string) => invoke<ModsSet>('mods_set', { profile })

export const ramCheck = (profile: string, requested: number) => invoke<RamCheck>('ram_check', { profile, requested })

/** Графика под ПК перед первым запуском сборки; options.txt, который уже есть, не трогается. */
export const seedVideoOptions = (profile: string, video?: [string, string][]) =>
  invoke<boolean>('seed_video_options', { profile, video: video ?? null })

// ---- Sharing a build ----

export interface SharedPack {
  code: string
  url: string
  files: number
  skipped: string[]
  sizeBytes: number
}

export interface PackPreview {
  code: string
  name: string
  summary: string
  game: string
  loader: string
  files: number
  author: string
  installs: number
  updatedAt: string
  sizeBytes: number
  mods?: PackPreviewFile[]
  customMods?: PackPreviewOwnJar[]
  overrides?: string[]
  dropped?: string[]
}

export interface PackPreviewOwnJar {
  name: string
  size: number
  sha512: string
}

export interface PackPreviewFile {
  name: string
  kind: string
  source: 'modrinth' | 'curseforge' | 'millida' | 'unknown'
  size: number
}

export const shareProfile = (profile: string, summary?: string) =>
  invoke<SharedPack>('share_profile', { profile, summary })
export const unshareProfile = (code: string) => invoke<void>('unshare_profile', { code })
export const packPreview = (code: string) => invoke<PackPreview>('pack_preview', { code })
export const installSharedPack = (code: string, approvedJars: string[] = []) =>
  invoke<Profile>('install_shared_pack', { code, approvedJars })

/** What the author's new version does to a friend's build; shown before anything changes. */
export interface SharedChanges {
  added: string[]
  removed: string[]
  game: [string, string] | null
  loader: [string, string] | null
  /** Mod settings the author changed and the update writes. */
  configs: string[]
  /** The player's own or edited files the update leaves alone. */
  kept: string[]
  /** The author's new own jars: shown before they land. */
  newJars: { name: string; sha512: string }[]
}

export interface SharedSync {
  /** none: not a friend's build; current; stale: a new version waits; updated; gone: code revoked. */
  status: 'none' | 'current' | 'stale' | 'updated' | 'gone'
  code: string
  changes: SharedChanges
}

/** A friend's build follows its author: `apply` (only from the player's button) installs the difference, otherwise it only checks. `approved` — sha512 of new jars the player saw. */
export const sharedPackSync = (profile: string, apply: boolean, approved: string[] = []) =>
  invoke<SharedSync>('shared_pack_sync', { profile, apply, approved })

// ---- Cloud sync ----

export interface CloudStatus {
  signedIn: boolean
  hasRemote: boolean
  updatedAt: string
  device: string
  remoteProfiles: number
  localProfiles: number
  sizeBytes: number
  missingHere: string[]
  missingThere: string[]
}

export interface PullReport {
  installed: string[]
  updated: string[]
  failed: string[]
  prefsApplied: number
}

export const cloudStatus = () => invoke<CloudStatus>('cloud_status')
export const cloudPush = () => invoke<CloudStatus>('cloud_push')
// only — reinstall exactly these builds over the local ones; without it only
// builds missing on this machine are installed.
export const cloudPull = (only: string[] | null, applyPrefs: boolean) =>
  invoke<PullReport>('cloud_pull', { only, applyPrefs })
export const cloudForget = () => invoke<void>('cloud_forget')

export interface MillidaModState {
  installed: string
  available: string
  version: string
  loader: string
  game_version: string
  reason: string
  enabled: boolean
}

export const millidaModState = (profile: string) => invoke<MillidaModState>('millida_mod_state', { profile })
export const millidaModFits = (version: string, loader: string) => invoke<boolean>('millida_mod_fits', { version, loader })
export const millidaModInstall = (profile: string) => invoke<MillidaModState>('millida_mod_install', { profile })
export const millidaModEnabled = () => invoke<boolean>('millida_mod_enabled')
export const setMillidaModEnabled = (on: boolean) => invoke<void>('set_millida_mod_enabled', { on })
/** «Обычное меню Minecraft»: `ready` — мод сборок слушает выключатель на всех экранах. */
export interface GameMenu {
  vanilla: boolean
  ready: boolean
}
export const gameMenu = (profile: string) => invoke<GameMenu>('game_menu', { profile })
export const setGameMenu = (vanilla: boolean) => invoke<void>('set_game_menu', { vanilla })
export const setGameTelemetry = (on: boolean) => invoke<void>('set_game_telemetry', { on })
export const pvpHudDefault = () => invoke<boolean>('pvp_hud_default')
export const setPvpHudDefault = (on: boolean) => invoke<void>('set_pvp_hud_default', { on })

/// Party voice over the Millida relay. Only the party and member ids cross the
/// bridge; the ticket, secret and relay address stay in the core.
/** Device labels, not webview ids: the core finds devices by name. */
export interface PartyVoiceAudio {
  input: string | null
  output: string | null
  noise: 'off' | 'standard' | 'strong'
  agc: boolean
  micGain: number
}
export const partyVoiceJoin = (partyId: string, members: string[], audio: PartyVoiceAudio) =>
  invoke<void>('party_voice_join', { partyId, members, audio })
export const partyVoiceAudio = (audio: PartyVoiceAudio) => invoke<void>('party_voice_audio', { audio })
export const partyVoiceLeave = () => invoke<void>('party_voice_leave', {})
export const partyVoiceTransmit = (open: boolean) => invoke<void>('party_voice_transmit', { open })
export const partyVoiceDeafen = (on: boolean) => invoke<void>('party_voice_deafen', { on })
export const partyVoiceMembers = (members: string[]) => invoke<void>('party_voice_members', { members })
export const partyVoiceBind = (partyId: string | null) => invoke<void>('party_voice_bind', { partyId })
/** Громкость всего разговора (0–100) и каждого участника (0–200 %) по id аккаунта. */
export const partyVoiceVolume = (master: number, peers: Record<string, number>) =>
  invoke<void>('party_voice_volume', { master, peers })

export type RewindQuality = '720p' | '1080p' | 'native'
export interface RewindSettings {
  enabled: boolean
  seconds: number
  quality: RewindQuality
  fps: number
  gameAudio: boolean
  mic: boolean
  hotkey: string
}
export interface RewindStatus {
  recording: boolean
  videoProblem: string | null
  audioProblem: string | null
  hotkeyProblem: string | null
}
export interface RewindState {
  supported: boolean
  settings: RewindSettings
  status: RewindStatus
  folder: string
  customFolder: boolean
}
export interface ClipFile {
  folderId: string
  name: string
  path: string
  sizeBytes: number
  createdAt: number
  durationMs: number
}
export const rewindState = () => invoke<RewindState>('rewind_state')
export const rewindChangeFolder = (reset: boolean) => invoke<RewindState | null>('rewind_change_folder', { reset })
export const rewindSetSettings = (settings: RewindSettings) => invoke<RewindState>('rewind_set_settings', { settings })
export interface MomentFile {
  bytes: number
  sha256: string
}
/** Размер и sha256 клипа для публикации момента. */
export const momentPrepare = ({ name, folderId }: ClipFile) => invoke<MomentFile>('moment_prepare', { name, folderId })
/** Заливка клипа ядром по подписанной ссылке (без CORS окна); ход — событие `moment-upload`. */
export const momentPut = ({ name, folderId }: ClipFile, url: string, contentType: string) =>
  invoke<void>('moment_put', { name, folderId, url, contentType })
export const rewindClips = () => invoke<ClipFile[]>('rewind_clips')
export const rewindDeleteClip = ({ name, folderId }: ClipFile) => invoke<void>('rewind_delete_clip', { name, folderId })
export const rewindOpenFolder = () => invoke<void>('rewind_open_folder')
export const rewindRevealClip = ({ name, folderId }: ClipFile) => invoke<void>('rewind_reveal_clip', { name, folderId })

export const setContentLocked = (profile: string, kind: string, name: string, on: boolean) =>
  invoke<boolean>('set_content_locked', { profile, kind, name, on })

export const setContentTags = (profile: string, kind: string, name: string, tags: string[]) =>
  invoke<string[]>('set_content_tags', { profile, kind, name, tags })

export const contentTags = (profile: string, kind: string) => invoke<string[]>('content_tags', { profile, kind })

export interface BuildFile {
  name: string
  dir: boolean
  size: number
  modified: number
  service: boolean
}

export const listBuildFiles = (profile: string, rel: string) => invoke<BuildFile[]>('list_build_files', { profile, rel })
export const revealBuildFile = (profile: string, rel: string) => invoke<void>('reveal_build_file', { profile, rel })
export const deleteBuildFile = (profile: string, rel: string) => invoke<void>('delete_build_file', { profile, rel })

export type ExportFormat = 'mrpack' | 'curseforge' | 'multimc'
export const exportPack = (profile: string, format: ExportFormat, ramMb: number, lockContent: boolean) =>
  invoke<string>('export_pack', { profile, format, ramMb, lockContent })
export const dismissEmbeddedJars = (profile: string) => invoke<void>('dismiss_embedded_jars', { profile })

export interface WorldPack {
  name: string
  enabled: boolean
  size: number
  folder: boolean
}
export const worldDatapacks = (profile: string, world: string) => invoke<WorldPack[]>('world_datapacks', { profile, world })
export const setWorldDatapack = (profile: string, world: string, name: string, enable: boolean) =>
  invoke<void>('set_world_datapack', { profile, world, name, enable })
export const deleteWorldDatapack = (profile: string, world: string, name: string) => invoke<void>('delete_world_datapack', { profile, world, name })
export const addDatapackToWorld = (profile: string, world: string, name: string) => invoke<void>('add_datapack_to_world', { profile, world, name })

export type JavaVendorId = 'temurin' | 'zulu' | 'semeru'
/** Resolves with the installed Java version line once the runtime is in place. */
export const setProfileJavaVendor = (profile: string, vendor: JavaVendorId) => invoke<string>('set_profile_java_vendor', { profile, vendor })

export interface LinuxTools {
  supported: boolean
  gamemodeInstalled: boolean
  gamescopeInstalled: boolean
  gamemode: boolean
  gamescope: boolean
}
export const linuxToolsState = (profile: string) => invoke<LinuxTools>('linux_tools_state', { profile })
export const setLinuxTools = (profile: string, gamemode: boolean, gamescope: boolean) =>
  invoke<LinuxTools>('set_linux_tools', { profile, gamemode, gamescope })

/** Horizon beta engine (engine/game/horizon.rs): only vanilla 26.3 on a platform with a pinned build. */
export interface HorizonState {
  available: boolean
  enabled: boolean
  reason: string | null
  release: string
}

/** Launch errors with this prefix came from Horizon: the window offers the usual Java start. */
export const HORIZON_FAIL_PREFIX = 'horizon: '

export const horizonState = (profile: string) => invoke<HorizonState>('horizon_state', { profile })
export const horizonStateFor = (version: string, loader: string) => invoke<HorizonState>('horizon_state_for', { version, loader })
export const setHorizon = (profile: string, on: boolean) => invoke<HorizonState>('set_horizon', { profile, on })
export const horizonJavaOnce = (profile: string) => invoke<void>('horizon_java_once', { profile })

export const scanPackSafety = (profile: string) => invoke<SafetyReport>('scan_pack_safety', { profile })
export const quarantinePacks = (profile: string, files: string[]) => invoke<number>('quarantine_packs', { profile, files })

export interface BuildTemplate {
  id: string
  name: string
  version: string
  loader: string
  loaderVersion?: string | null
  items: { kind: string; source: string; projectId: string; versionId: string }[]
  created: number
}
export const listBuildTemplates = () => invoke<BuildTemplate[]>('list_build_templates')
export const saveBuildTemplate = (profile: string, name: string) => invoke<BuildTemplate>('save_build_template', { profile, name })
export const deleteBuildTemplate = (id: string) => invoke<void>('delete_build_template', { id })
export const applyBuildTemplate = (id: string, profile: string) => invoke<DepReport>('apply_build_template', { id, profile })

export interface PackwizResult {
  profile: string
  added: number
  removed: number
  skipped: string[]
}
export interface PackwizCheck {
  linked: boolean
  url: string
  version: string
  newer: boolean
}
export const importPackwiz = (url: string) => invoke<PackwizResult>('import_packwiz', { url })
export const packwizCheck = (profile: string) => invoke<PackwizCheck>('packwiz_check', { profile })
export const packwizUpdate = (profile: string) => invoke<PackwizResult>('packwiz_update', { profile })

export interface FtbPack {
  id: number
  name: string
  synopsis: string
  icon: string
  installs: number
  version: string
  mc: string
  loader: string
}
export const ftbSearch = (term: string) => invoke<FtbPack[]>('ftb_search', { term })
export const ftbInstall = (id: number) => invoke<Profile>('ftb_install', { id })
/** Новая версия FTB для сборки, поставленной из FTB; null — свежая или сборка не из FTB. */
export interface FtbUpdate {
  current: string
  version: string
  mc: string
}
export const ftbCheckUpdate = (profile: string) => invoke<FtbUpdate | null>('ftb_check_update', { profile })
export const ftbUpdate = (profile: string) => invoke<Profile>('ftb_update', { profile })

export type PackVisibility = 'link' | 'friends' | 'private'
export const setPackVisibility = (code: string, visibility: PackVisibility) => invoke<PackVisibility>('set_pack_visibility', { code, visibility })

/// Launch error «X нужен моду Y»: the removed mod comes back; true when nothing required is missing now.
export const restoreRemovedDeps = (profile: string) => invoke<boolean>('restore_removed_deps', { profile })
/** Обход сборок после старта: та же подготовка, что у запуска (зависимости, версии модов), без игры. */
export const settleBuildDeps = (profile: string) => invoke<BuildHealed>('settle_build_deps', { profile })
/** «Вернуть» под уведомлением о смене версий. false — вернёт перед следующим запуском: игра уже запускается. */
export const undoModSwaps = (profile: string, files: string[], starting: boolean) => invoke<boolean>('undo_mod_swaps', { profile, files, starting })
/// Launch error «X нужен моду Y»: switches off the enabled mods with these titles, file names or ids.
export const disableModsNamed = (profile: string, names: string[]) => invoke<number>('disable_mods_named', { profile, names })
/// Free bytes on the disk of the game folder; null when the system does not say.
export const freeDiskSpace = () => invoke<number | null>('free_disk_space')
/** Mods for Horizon (engine/game/horizon_mods.rs): files go to the build's own Horizon home; the core looks the mod up by id in src/data/horizon-mods.json. */
export interface HorizonModsState {
  installed: { id: string; version: string; enabled: boolean }[]
}
export const horizonModsState = (profile: string) => invoke<HorizonModsState>('horizon_mods_state', { profile })
export const horizonModInstall = (profile: string, id: string) => invoke<HorizonModsState>('horizon_mod_install', { profile, id })
export const horizonModRemove = (profile: string, id: string) => invoke<HorizonModsState>('horizon_mod_remove', { profile, id })
