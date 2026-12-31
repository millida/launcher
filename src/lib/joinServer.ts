import { hasTauri } from '../ipc/tauri'
import { addServer, pingServer } from '../ipc/commands'
import { getAccount } from '../state/accounts'
import { ensureMsAuth } from '../state/msLogin'
import { useProfiles } from '../state/profiles'
import { useLobby } from '../state/lobbyMode'
import { useServers } from '../state/servers'
import { setNewBuildPreset } from '../state/newBuild'
import type { JoinIntent } from '../state/newBuild'
import { rememberServerName } from '../state/playStats'
import { uiChoice, uiConfirm } from '../state/confirm'
import { joinStarted, joinWithAuth, showLaunchError } from './launch'
import { openModal, setScreen, showToast, useUi } from '../state/ui'
import { pingVersions, serverVersions } from './mcVersion'
import { joinPlan, loaderBuild } from './joinPlan'
import { pickBuildForJoin } from '../state/buildPicker'
import { track } from './telemetry'
import { launchAttribution } from './uiTrack'
import { ensureVersionBuild, pvpBuildName } from './versionBuild'
import { pickVersionForServer } from './mcVersion'
import { ensureMcVersionList, useMcVersionList } from '../state/mcVersionList'
import { isOwnServerAddr, serverNeedsMillidaAuth, takesMillidaAccount } from './ownServer'
import { t } from '../i18n'

const addrKey = (ip: string) =>
  (ip || '')
    .trim()
    .toLowerCase()
    .replace(/:25565$/, '')

const pingedVersions = new Map<string, string[]>()

/**
 * Версию знает не только рейтинг: на свой хостинг, к другу и по ссылке из
 * Discord игрок заходит мимо каталога, и раньше в таких случаях запускалась
 * текущая сборка любой версии. Спрашиваем сам сервер — он отвечает точной
 * версией; ответ держим до конца сеанса, чтобы повторный вход не ждал снова.
 */
async function versionsFromPing(ip: string): Promise<string[]> {
  const key = addrKey(ip)
  const seen = pingedVersions.get(key)
  if (seen) return seen
  // The launcher's own ping allows four seconds to connect and four to answer;
  // cutting the wait at 1.5 s meant a server behind a proxy never reported a
  // version, and the join fell through to whatever build was selected.
  const reported = await Promise.race([
    pingServer(ip)
      .then((p) => p.version)
      .catch(() => ''),
    new Promise<string>((r) => setTimeout(() => r(''), 6000)),
  ])
  const out = pingVersions(reported)
  if (out.length) pingedVersions.set(key, out)
  return out
}

function versionsForAddr(ip: string): string[] {
  const key = addrKey(ip)
  if (!key) return []
  const hit = useServers.getState().list.find((s) => addrKey(s.ip) === key)
  return serverVersions(hit ? hit.versions : null)
}

function offerBuild(version: string, join: JoinIntent) {
  setNewBuildPreset({ version, name: join.name.slice(0, 24), join })
  setScreen('builds')
  openModal('nbModal')
}

async function licenseGate(licensed: boolean): Promise<boolean> {
  if (!licensed) return true
  const acc = getAccount()
  const ms = !!acc && acc.kind === 'microsoft'
  if (ms && (await ensureMsAuth(acc))) return true
  const who = ms
    ? t('лицензионный аккаунт, но его вход слетел')
    : acc
      ? acc.kind === 'offline'
        ? t('офлайн-ник')
        : t('аккаунт Millida')
      : t('вход без аккаунта')
  return uiConfirm(
    t('Этот сервер пускает только по лицензии Minecraft, а сейчас активен {who}. Сервер ответит «Не удалось проверить имя пользователя». {fix} — или зайти всё равно?', {
      who,
      fix: ms ? t('Войди в аккаунт Microsoft заново в меню аккаунтов') : t('Добавь аккаунт Microsoft в меню аккаунтов'),
    }),
    { title: t('Нужна лицензия Minecraft'), confirmLabel: t('Всё равно зайти'), danger: false },
  )
}

// Launching a 26.2 build against a 1.21 server ends in "Outdated client" with
// no hint of what to do, so the version gate runs before the game starts. A
// server that never reported its version is a question, not a silent launch of
// the currently selected build.
export async function buildForServer(join: JoinIntent, wanted: string[]): Promise<string | null> {
  const { selected, profiles: all, setSelected } = useProfiles.getState()
  // На сервер заходим чистой сборкой (владелец 24.09.2026, 23:05: HypeGO
  // запускался модпаком Immortal на Forge). Forge/NeoForge/Quilt — это
  // модпаки, сервер их не ждёт; берём Vanilla/Fabric нужной версии.
  const profiles = all.filter((p) => !p.loader || p.loader === 'vanilla' || p.loader === 'fabric')
  const cur = selected && profiles.some((p) => p.name === selected) ? selected : (profiles[0] || { name: '' }).name
  const plan = joinPlan(profiles, cur, wanted)

  // Подходящей чистой сборки нет — создаём её сами, без окон и вопросов.
  if (plan.kind === 'create' || (plan.kind === 'mismatch' && wanted[0])) {
    // Рейтинг отдаёт версии от старой к новой («1.8 … 1.21»): берём самую
    // новую, которую сервер заявил, и ближайший к ней релиз Mojang (владелец
    // 25.09.2026: HypeGO создавал 1.12.2 вместо свежей).
    const version = await newestReleaseFor(wanted)
    if (version) {
      showToast(t('Готовим сборку {version} под «{server}»', { version, server: join.name }))
      const made = await ensureVersionBuild(version, { fps: true })
      if (made) {
        await useProfiles.getState().refresh()
        setSelected(made)
        return made
      }
    }
    offerBuild(version || '', join)
    return null
  }

  if (plan.kind === 'launch') return plan.build

  if (plan.kind === 'switch') {
    setSelected(plan.build)
    showToast(t('Сервер на {versions} — заходим сборкой «{build}» ({version})', { versions: wanted.join(', '), build: plan.build, version: plan.version }))
    return plan.build
  }

  if (plan.kind === 'unknown') {
    const lobbyMode = useUi.getState().screen === 'play' ? useLobby.getState().picked : null
    const activeBuild = lobbyMode?.kind === 'build' ? lobbyMode.name : selected
    if (plan.build === activeBuild) {
      const go = await uiChoice(
        t('Версию сервера «{server}» узнать не удалось — он не ответил на запрос. Сейчас выбрана сборка «{build}» ({version}). Если версии разойдутся, сервер напишет, что клиент устарел. Заходим этой сборкой?', {
          server: join.name,
          build: plan.build,
          version: plan.version,
        }),
        {
          title: t('Какой сборкой заходим?'),
          confirmLabel: t('Этой сборкой'),
          cancelLabel: t('Выбрать другую'),
          danger: false,
        },
      )
      if (go === 'yes') return plan.build
      if (go === 'dismiss') return null
    }
    const picked = await pickBuildForJoin(join.name, wanted)
    if (!picked) return null
    setSelected(picked)
    return picked
  }

  const make = await uiChoice(
    t('Сервер работает на {versions}, а сборки под эту версию у тебя нет — «{build}» на {version}. Сервер не пустит и напишет, что версия не подходит. Создать сборку {target}?', {
      versions: wanted.join(', '),
      build: plan.build,
      version: plan.version,
      target: wanted[0] || '',
    }),
    {
      title: t('Версия не совпадает'),
      confirmLabel: t('Создать сборку'),
      cancelLabel: t('Всё равно зайти'),
      danger: false,
    },
  )
  // Walking away from the question is not "зайти всё равно": the game must not
  // start from a window the user only closed.
  if (make === 'dismiss') return null
  if (make === 'no') return plan.build
  offerBuild(wanted[0] || '', join)
  return null
}

/**
 * Своя сборка под Millida SMP — «Millida PvP 26.2»: ровно та версия, что у
 * сервера (Paper 26.2, без перевода версий — честная регистрация ударов),
 * Fabric, Буст FPS и наш мод, без модов игрока. Чего нет — ставит сама.
 */
async function millidaSmpBuild(wanted: string[]): Promise<string | null> {
  const version = (await newestReleaseFor(wanted)) || wanted[0] || ''
  if (!version) return null
  const name = pvpBuildName(version)
  if (!useProfiles.getState().profiles.some((p) => p.name === name)) showToast(t('Готовим сборку «{name}»', { name }))
  const made = await ensureVersionBuild(version, { fps: true, name })
  if (made) await useProfiles.getState().refresh()
  return made
}

/** The build the server asks for; null when it asks for none, false when the player said no. */
async function serverOwnBuild(ip: string, name: string): Promise<string | null | false> {
  const { SKIP_JOIN, serverPackBuild } = await import('./serverPack')
  const pack = await serverPackBuild(ip, name)
  if (pack === SKIP_JOIN) return false
  const mods = await import('./serverMods')
  const own = pack ? await mods.serverModsTopUp(ip, name, pack) : await mods.serverModsBuild(ip, name)
  return own === SKIP_JOIN ? false : own
}

export async function buildForHostedServer(join: JoinIntent, wanted: string[], core: string): Promise<string | null> {
  const own = await serverOwnBuild(join.ip, join.name)
  if (own === false) return null
  const { selected, profiles } = useProfiles.getState()
  return own ?? loaderBuild(profiles, selected ?? '', wanted, core) ?? buildForServer(join, wanted)
}

/** `ratedSlug` — the caller already knows the rating card (the website rating screen lists servers the local page has not loaded). */
export async function quickJoin(ip: string, name: string, licensed?: boolean, versions?: string[], ratedSlug?: string, stillWanted?: () => boolean): Promise<void> {
  if (!hasTauri()) {
    // Показ в браузере: запуск проходит те же шаги по таймеру (в сборку для людей не попадает).
    if (import.meta.env.DEV) return void import('./launch').then((m) => m.startPrelaunch('demo'))
    showToast(t('Подключение к серверу доступно в приложении'), 'error')
    return Promise.reject(new Error('no-tauri'))
  }
  if (isOwnServerAddr(ip)) return (await import('./lobbyPlay')).playOwnServer(useProfiles.getState().profiles)
  // Адрес и имя пишем только для серверов рейтинга: приватный сервер друга
  // (домашний IP, название) в телеметрию не уходит (аудит 24.09.2026).
  const key = addrKey(ip)
  const rated = ratedSlug ? { slug: ratedSlug } : key ? useServers.getState().list.find((s) => s.slug && addrKey(s.ip) === key) : undefined
  track('server_join', {
    ...(rated ? { addr: ip.slice(0, 64), name: name.slice(0, 64), slug: rated.slug.slice(0, 80) } : { rated: false }),
    ...launchAttribution('other'),
  })
  const own = await serverOwnBuild(ip, name)
  if (own === false) return
  let wanted = versions && versions.length ? serverVersions(versions) : versionsForAddr(ip)
  if (!wanted.length && !own) wanted = await versionsFromPing(ip)
  // Millida SMP: только своя чистая сборка «Millida PvP 26.2».
  // Владелец 12.10.2026: поиск пати зашёл туда его сборкой с Essential и
  // Meteor — «чистой» она считалась лишь потому, что на Fabric.
  const prof = own
    ? own
    : serverNeedsMillidaAuth(ip)
      ? await millidaSmpBuild(wanted)
      : await buildForServer({ ip, name, licensed, versions: wanted }, wanted)
  if (!prof) return Promise.reject(new Error('no-profile'))
  if (!(await licenseGate(!!licensed && !takesMillidaAccount(ip)))) return
  if (stillWanted && !stillWanted()) return
  addServer(prof, name, ip).catch(() => {})
  rememberServerName(ip, name)
  return joinWithAuth(prof, null, ip, name, { showProgress: useUi.getState().screen === 'play' })
    .then((res) => {
      if (joinStarted(res)) showToast(t('Заходим на «{name}»', { name }))
    })
    .catch((err) => {
      showLaunchError(err)
      throw err
    })
}

const verCmp = (a: string, b: string) => {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

/** Самая новая версия из заявленных сервером → точный релиз Mojang (линия «1.21» → 1.21.x). */
export async function newestReleaseFor(wanted: string[]): Promise<string> {
  const desc = [...wanted].sort((a, b) => verCmp(b, a))
  await ensureMcVersionList().catch(() => {})
  const rel = useMcVersionList
    .getState()
    .list.filter((v) => v.kind === 'release')
    .map((v) => v.id)
  if (!rel.length) return desc[0] || ''
  for (const w of desc) {
    if (rel.includes(w)) {
      // «1.21» как линия: берём последний релиз этой линии, если сервер не назвал патч.
      const line = rel.filter((v) => v === w || v.startsWith(w + '.'))
      return w.split('.').length === 2 && line.length ? line.sort((a, b) => verCmp(b, a))[0]! : w
    }
    const line = rel.filter((v) => v.startsWith(w + '.'))
    if (line.length) return line.sort((a, b) => verCmp(b, a))[0]!
  }
  return pickVersionForServer(rel, desc) || desc[0] || ''
}
