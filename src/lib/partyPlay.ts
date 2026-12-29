import { hasTauri } from '../ipc/tauri'
import {
  PACK_ACCESS_PREFIX,
  installCatalogPack,
  installSharedPack,
  loadProfileSettings,
  packPreview,
  shareProfile,
} from '../ipc/commands'
import type { Profile } from '../ipc/commands'
import { identityOf, launchAgreed, launchBlock, nextLaunch, sameIdentity, type LaunchMark, type Party, type PartyHave, type PartyLaunch, type PartyTarget } from './party'
import type { LobbyMode } from '../state/lobbyMode'
import { useLobby } from '../state/lobbyMode'
import { installedPack, openPremiumPack } from './lobbyPlay'
import { ensureVersionBuild, versionFps } from './versionBuild'
import { joinWithAuth, realLaunch } from './launch'
import { quickJoin } from './joinServer'
import { inviteServer, loadMyServers } from '../state/playInvite'
import { runInstall } from '../state/installs'
import { keyCatalogPack } from './installKeys'
import { useProfiles } from '../state/profiles'
import { showToast } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import {
  isLeader,
  partyWithOthers,
  proposeToParty,
  setPartyReady,
  setPartyTarget,
  startPartyLaunch,
  VOICE_ONLY,
  usePartyStore,
  type PackConfirmAnswer,
} from '../state/party'
import { dropPartyStarting, markPartyStarting, partyStarting } from '../state/partyStarting'
import { t, tx } from '../i18n'

const PACKS_KEY = 'm-party-packs'

type SharedPacks = Record<string, { profile: string; version: string }>

function readPacks(): SharedPacks {
  try {
    const raw = localStorage.getItem(PACKS_KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : null
    return v && typeof v === 'object' ? (v as SharedPacks) : {}
  } catch {
    return {}
  }
}

function rememberPack(code: string, profile: string, version: string) {
  try {
    localStorage.setItem(PACKS_KEY, JSON.stringify({ ...readPacks(), [code]: { profile, version } }))
  } catch (e) {
    console.error('[party] remember pack', e)
  }
}

const profilesNow = (): Profile[] => useProfiles.getState().profiles

const clip = (s: string, n: number) => s.replace(/\p{C}/gu, '').slice(0, n)

/**
 * What the leader's lobby choice means for everybody. A custom build travels as a
 * share code, so friends install it through the same verified path as any shared pack.
 */
export async function targetForMode(mode: LobbyMode): Promise<PartyTarget | null> {
  if (mode.kind === 'version') {
    return { kind: 'version', ref: mode.version, version: mode.version, title: 'Minecraft ' + mode.version, game: mode.version }
  }
  if (mode.kind === 'server') {
    return { kind: 'server', ref: mode.ip, version: '', title: clip(mode.name, 64), game: mode.versions[mode.versions.length - 1] || '' }
  }
  if (mode.kind === 'premium') {
    const slug = mode.slug || mode.id
    const have = await installedPack(slug, profilesNow())
    const settings = have ? await loadProfileSettings(have).catch(() => null) : null
    return { kind: 'premium', ref: slug, version: settings?.catalogPackVersion || '', title: clip(mode.title, 64), game: '' }
  }
  if (!hasTauri()) return null
  const prof = profilesNow().find((p) => p.name === mode.name)
  if (!prof) return null
  const ok = await uiConfirm(t('Друзья получат список модов этой сборки и поставят её у себя.'), {
    title: t('Поделиться сборкой с пати?'),
    confirmLabel: t('Поделиться'),
  })
  if (!ok) return null
  const shared = await shareProfile(prof.name)
  const preview = await packPreview(shared.code)
  rememberPack(shared.code, prof.name, preview.updatedAt)
  return { kind: 'build', ref: shared.code, version: preview.updatedAt, title: clip(prof.name, 64), game: prof.version }
}

/** The build on this machine that matches the target, if there is one. */
async function localBuild(target: PartyTarget): Promise<string | null> {
  if (target.kind === 'build') {
    const hit = readPacks()[target.ref]
    return hit && hit.version === target.version && profilesNow().some((p) => p.name === hit.profile) ? hit.profile : null
  }
  if (target.kind === 'premium') {
    const name = await installedPack(target.ref, profilesNow())
    if (!name) return null
    if (!target.version) return name
    const settings = await loadProfileSettings(name).catch(() => null)
    return settings?.catalogPackVersion === target.version ? name : null
  }
  return null
}

export async function localHave(target: PartyTarget): Promise<PartyHave | null> {
  if (target.kind === 'version' || target.kind === 'server') return identityOf(target)
  return (await localBuild(target)) ? identityOf(target) : null
}

function askPackConfirm(code: string, title: string): Promise<PackConfirmAnswer> {
  return new Promise((resolve) => usePartyStore.getState().set({ packAsk: { code, title, resolve } }))
}

function installCatalog(slug: string, title: string): Promise<boolean> {
  return new Promise((resolve) => {
    const started = runInstall({
      key: keyCatalogPack(slug),
      title,
      running: t('Скачивание…'),
      run: () => installCatalogPack(slug),
      onError: (e) => {
        if (String(e).startsWith(PACK_ACCESS_PREFIX)) {
          const hit = useLobby.getState().premium.find((p) => p.slug === slug || p.id === slug)
          openPremiumPack(hit ? hit.id : slug)
        } else showToast(t('Сборка не установилась: {error}', { error: tx(e) }), 'error')
        resolve(false)
      },
      onCancel: () => resolve(false),
      onDone: () => {
        void useProfiles.getState().refresh()
        resolve(true)
      },
    })
    if (!started) resolve(false)
  })
}

/**
 * Brings this machine to the leader's choice. Nothing is downloaded before the
 * player agrees: a custom build first shows its full mod list.
 */
export async function prepareTarget(target: PartyTarget): Promise<boolean> {
  if (target.kind === 'version' || target.kind === 'server') return true
  if (await localBuild(target)) return true
  if (!hasTauri()) {
    showToast(t('Установка сборок — в приложении'), 'error')
    return false
  }
  if (target.kind === 'premium') {
    const ok = await uiConfirm(t('У тебя нет сборки «{name}» этой версии. Поставить?', { name: target.title }), {
      title: t('Нужна сборка лидера'),
      confirmLabel: t('Поставить'),
    })
    return ok ? installCatalog(target.ref, target.title) : false
  }
  const answer = await askPackConfirm(target.ref, target.title)
  if (!answer.ok) return false
  try {
    const prof = await installSharedPack(target.ref, answer.jars)
    const preview = await packPreview(target.ref)
    if (preview.updatedAt !== target.version) {
      showToast(t('Лидер успел поменять сборку — дождись новой версии'), 'error')
      return false
    }
    rememberPack(target.ref, prof.name, preview.updatedAt)
    await useProfiles.getState().refresh()
    return true
  } catch (e) {
    showToast(t('Сборка не установилась: {error}', { error: tx(e) }), 'error')
    return false
  }
}

async function buildFor(target: PartyTarget): Promise<string | null> {
  if (target.kind === 'version') return ensureVersionBuild(target.ref, { fps: versionFps(target.ref) })
  return localBuild(target)
}

function notStarted(e: unknown) {
  dropPartyStarting()
  console.error('[party] join', e)
}

/** Everybody starts the same build and lands on the same server when there is one. */
export async function runLaunch(launch: PartyLaunch): Promise<void> {
  const { target, addr } = launch
  if (target.kind === 'server') {
    await quickJoin(target.ref, target.title).catch(notStarted)
    return
  }
  const name = await buildFor(target)
  if (!name) {
    dropPartyStarting()
    showToast(t('Сборки пати нет на компьютере — поставь её и нажми «Готов»'), 'error')
    return
  }
  if (addr) {
    await joinWithAuth(name, null, addr, target.title).catch(notStarted)
    return
  }
  realLaunch(name)
}

const LAUNCH_KEY = 'm-party-launch-mark'

function readMark(): LaunchMark {
  try {
    const v = JSON.parse(sessionStorage.getItem(LAUNCH_KEY) || 'null') as Partial<LaunchMark> | null
    if (v && typeof v.party === 'string' && typeof v.seq === 'number') return { party: v.party, seq: v.seq }
  } catch {}
  return { party: '', seq: 0 }
}

let mark = readMark()
/** Запуск, который уже стартовал игру здесь: лидер стартует свой сам, и отклик службы не должен повторить его. */
let ran = ''

function saveMark(next: LaunchMark) {
  if (next.party === mark.party && next.seq === mark.seq) return
  mark = next
  try {
    sessionStorage.setItem(LAUNCH_KEY, JSON.stringify(mark))
  } catch (e) {
    console.error('[party] launch mark', e)
  }
}

export function maybeRunLaunch() {
  const { party, me } = usePartyStore.getState()
  const next = nextLaunch(party, mark, Date.now())
  saveMark(next.mark)
  const launch = next.run
  if (!launch || !party || ran === party.id + ':' + launch.seq) return
  ran = party.id + ':' + launch.seq
  if (!launchAgreed(party, launch, me)) {
    showToast(t('Лидер запустил игру, но ты не отмечал «Готов» на эту цель — игра не запущена'), 'error')
    return
  }
  // Лидер со старым лаунчером жмёт «Играть» раз в секунду: игра уже поднимается, второй раз не начинаем.
  if (partyStarting(launch.target)) return
  markPartyStarting(launch.target)
  const where = launch.target.kind === 'server' ? launch.target.ref : launch.addr
  if (where && !isLeader(party, me)) showToast(t('Пати заходит на сервер {server}', { server: where }))
  void runLaunch(launch)
}

/**
 * Где играем сборкой или чистой версией: сама по себе она никого не сводит — без сервера
 * каждый оказался бы в своём одиночном мире. Хозяин комнаты выбирает сервер заранее,
 * выбор живёт у него до запуска (цель на сервере пати адреса не хранит).
 */
const PLAN_KEY = 'm-party-where'
const planId = (t: PartyHave | PartyTarget) => t.kind + '|' + t.ref
export function planServer(target: PartyTarget, addr: string) {
  try {
    sessionStorage.setItem(PLAN_KEY, JSON.stringify({ id: planId(target), addr }))
  } catch {}
}
function plannedServer(target: PartyTarget): string | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PLAN_KEY) || 'null') as { id?: string; addr?: string } | null
    return p && p.id === planId(target) && p.addr ? p.addr : null
  } catch {
    return null
  }
}

/** The leader's own server, if hosting has one with an address: the party plays there. */
async function leaderAddr(target: PartyTarget): Promise<string | null> {
  if (target.kind === 'server') return target.ref
  const planned = plannedServer(target)
  if (planned) return planned
  const s = inviteServer(await loadMyServers(15_000))
  return s && s.address ? s.address : null
}

let readyBusy = false
let playBusy = false

/** Ready-up for a member: install what the leader picked, then report what is on disk. */
export async function toggleReady(): Promise<void> {
  const { party, me } = usePartyStore.getState()
  if (!party || readyBusy) return
  const mine = party.members.find((m) => m.userId === me)
  if (mine?.ready) {
    await setPartyReady(false, null)
    return
  }
  if (!party.target) {
    showToast(t('Лидер ещё не выбрал, во что играем'), 'error')
    return
  }
  readyBusy = true
  try {
    const target = party.target
    if (!(await prepareTarget(target))) return
    const have = await localHave(target)
    if (!sameIdentity(have, target)) {
      showToast(t('Сборка не совпала с выбором лидера — попробуй ещё раз'), 'error')
      return
    }
    await setPartyReady(true, have)
  } finally {
    readyBusy = false
  }
}

/** Play in a party: the leader starts everybody, a member marks ready. */
export async function partyPlayPressed(mode: LobbyMode | null): Promise<void> {
  const { party, me } = usePartyStore.getState()
  if (!party) return
  if (!isLeader(party, me)) {
    await toggleReady()
    return
  }
  if (playBusy) return
  playBusy = true
  try {
    await leaderPlays(party, mode)
  } finally {
    playBusy = false
  }
}

async function leaderPlays(party: Party, mode: LobbyMode | null): Promise<void> {
  // С предложениями цель у пати общая: «Играть» запускает то, о чём договорились,
  // а не то, что стоит у лидера в «Сегодня играем».
  if (Array.isArray(party.chat) && partyWithOthers(party)) {
    if (party.target) {
      const wait = launchBlock(party)
      if (wait?.kind === 'not_ready') {
        showToast(t('Ждём: {nicks}', { nicks: wait.nicks.join(', ') }), 'error')
        return
      }
      await launchPartyTarget()
      return
    }
    if (!mode) {
      showToast(t('Сначала выбери, куда идём'), 'error')
      return
    }
    const offer = await targetForMode(mode).catch(() => null)
    if (offer) await proposeToParty(offer)
    return
  }
  if (!mode) {
    showToast(t('Сначала выбери, во что играем'), 'error')
    return
  }
  let current = party
  if (!current.target || !(await targetMatchesMode(current.target, mode))) {
    const target = await targetForMode(mode).catch((e) => {
      showToast(t('Не удалось подготовить выбор для пати: {error}', { error: tx(e) }), 'error')
      return null
    })
    if (!target) return
    const next = await setPartyTarget(target)
    if (!next) return
    // Служба не приняла цель из-за голоса: лидер всё равно играет, а не смотрит на тост.
    if (next === VOICE_ONLY) return goWithoutParty(target)
    current = next
  }
  if (!partyWithOthers(current)) return
  const block = launchBlock(current)
  if (block) {
    showToast(block.kind === 'no_target' ? t('Выбери, во что играем') : t('Ждём: {nicks}', { nicks: block.nicks.join(', ') }), 'error')
    return
  }
  if (!current.target) return
  if (!(await prepareTarget(current.target))) return
  await launchTogether(current.target)
}

/**
 * Старт пати лидером. Отказ службы про голос не отменяет игру: лидер запускает
 * цель сам, остальные видят, что игра началась, и заходят по «Готов».
 */
async function launchTogether(target: PartyTarget): Promise<boolean> {
  if (partyStarting(target)) {
    showToast(t('Игра уже запускается'))
    return true
  }
  const addr = await leaderAddr(target)
  if (!addr && target.kind !== 'server') {
    // Без сервера каждый окажется в своём одиночном мире, и встроенный голос сборки
    // скажет «только в сетевой игре». Говорим заранее, запуск не держим.
    showToast(t('У пати нет сервера: каждый окажется в своём мире. Выбери сервер или открой мир по LAN'))
  }
  const res = await startPartyLaunch(addr)
  if (!res) return false
  if (res === VOICE_ONLY) {
    await runLaunch({ seq: 0, at: Date.now(), addr, target })
    return true
  }
  // Свой запуск лидер стартует сам: отметка запуска могла ещё не видеть эту пати,
  // и тогда maybeRunLaunch принял бы его за историю.
  markPartyStarting(target)
  const launch = res.launch
  if (launch && ran !== res.id + ':' + launch.seq) {
    ran = res.id + ':' + launch.seq
    saveMark({ party: res.id, seq: Math.max(launch.seq, mark.party === res.id ? mark.seq : 0) })
    void runLaunch(launch)
  }
  return true
}

async function goWithoutParty(target: PartyTarget): Promise<void> {
  if (!(await prepareTarget(target))) return
  await runLaunch({ seq: 0, at: Date.now(), addr: await leaderAddr(target), target })
}

/**
 * Everybody answered «Идём» to an offer: the target is the party's own now, so the leader
 * starts it as it stands instead of matching it against his lobby card. False while somebody
 * is still installing — the caller tries again on the next party update.
 */
export async function launchPartyTarget(): Promise<boolean> {
  const { party, me } = usePartyStore.getState()
  if (!party || !isLeader(party, me) || !party.target || !partyWithOthers(party)) return false
  if (launchBlock(party)) return false
  if (!(await prepareTarget(party.target))) return false
  return launchTogether(party.target)
}

/** The server stores the address as host:port, the lobby keeps it as typed. */
const serverKey = (addr: string) =>
  addr
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/:25565$/, '')

async function targetMatchesMode(t: PartyTarget, mode: LobbyMode): Promise<boolean> {
  if (mode.kind === 'version') return t.kind === 'version' && t.ref === mode.version
  if (mode.kind === 'server') return t.kind === 'server' && serverKey(t.ref) === serverKey(mode.ip)
  if (mode.kind === 'premium') return t.kind === 'premium' && t.ref === (mode.slug || mode.id)
  if (t.kind !== 'build') return false
  const hit = readPacks()[t.ref]
  return !!hit && hit.profile === mode.name && hit.version === t.version
}

export const partyBlocksSolo = (): boolean => {
  const { party } = usePartyStore.getState()
  return partyWithOthers(party)
}
