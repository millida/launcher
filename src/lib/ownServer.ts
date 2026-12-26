import { canonAddr } from './serverAddr'
import type { LobbyMode } from '../state/lobbyMode'
import { usePromo } from '../state/promo'
import { t } from '../i18n'

export const ONEBLOCK_PACK = 'oneblock-metalabs'

/** The OneBlock gate asks our session server whether the player joined, never Mojang's. */
export const requiresMillidaAuth = (packSlug: string | null | undefined): boolean => packSlug === ONEBLOCK_PACK

/**
 * Millida SMP пускает и лицензию, но плагин сразу кикает
 * не-Millida аккаунт: вход туда — только с ним.
 */
export const MILLIDA_SMP_ADDR = 'mpvp.millida.host'
/** Тот же сервер под адресом сайта: smp.millida.net. */
const MILLIDA_SMP_ADDRS = [MILLIDA_SMP_ADDR, 'smp.millida.net'].map((a) => canonAddr(a))
export const serverNeedsMillidaAuth = (addr: string | null | undefined): boolean =>
  !!addr && !!addr.trim() && MILLIDA_SMP_ADDRS.includes(canonAddr(addr))

/**
 * OneBlock runs on 1.7.10 through its own client: joining its address with a
 * plain Minecraft build never gets in. The rating hides the address of a
 * launcher-only server, so its card is recognised by slug, a typed or shared
 * address by host and port.
 */
export const OWN_SERVER_SLUG = 'oneblock-7'
export const OWN_SERVER_ADDR = 'proxy-1.metalabsmc.net:25567'
export const OWN_SERVER_MODE = 'ONEBLOCK'

/** The event's tile starts the event; every other mode tile lists its servers. */
export const modeAction = (cat: string): 'launch' | 'open' => (cat === OWN_SERVER_MODE ? 'launch' : 'open')

export const isOwnServerAddr = (addr: string | null | undefined): boolean =>
  !!addr && !!addr.trim() && canonAddr(addr) === canonAddr(OWN_SERVER_ADDR)

export const isOwnServer = (slug: string | null | undefined, addr: string | null | undefined): boolean =>
  slug === OWN_SERVER_SLUG || isOwnServerAddr(addr)

export const joinAddr = (sv: { slug?: string | null; ip?: string | null }): string =>
  isOwnServer(sv.slug, sv.ip) ? OWN_SERVER_ADDR : sv.ip || ''

export const targetsOwnServer = (m: LobbyMode | null | undefined): boolean =>
  !!m && ((m.kind === 'premium' && m.slug === ONEBLOCK_PACK) || (m.kind === 'server' && isOwnServer(m.slug, m.ip)))

export const ownServerMode = (cover: string | null = null): LobbyMode => ({
  kind: 'premium',
  id: ONEBLOCK_PACK,
  slug: ONEBLOCK_PACK,
  title: 'OneBlock',
  cover,
  meta: '',
})

/**
 * Our own survival anarchy. The proxy signs players in with the Millida
 * account, so a clean build of the server's exact version joins it directly.
 * The mode key differs from the rating category ANARCHY, which lists foreign
 * servers.
 */
export const ANARCHY = {
  mode: 'MCRU_ANARCHY',
  slug: 'mcru-anarchy',
  get name() { return t('Анархия') },
  get fullName() { return t('Анархия MCRU') },
  addr: 'mcru.me',
  version: '1.21.11',
  get tagline() { return t('Выживание без правил') },
} as const

export type AnarchyServer = { mode: string; slug: string; name: string; fullName: string; addr: string; version: string; tagline: string }

/** The built-in anarchy with what the API changed since the release laid over it. */
export const withAnarchyPromo = (promo: Partial<AnarchyServer>): AnarchyServer => ({ ...ANARCHY, ...promo })

export const anarchyServer = (): AnarchyServer => withAnarchyPromo(usePromo.getState().promo.anarchy)

export const anarchyMode = (): LobbyMode => {
  const an = anarchyServer()
  return {
    kind: 'server',
    slug: an.slug,
    name: an.fullName,
    ip: an.addr,
    logo: null,
    banner: null,
    versions: [an.version],
    licensed: false,
  }
}

export const isAnarchyAddr = (addr: string | null | undefined): boolean =>
  !!addr && !!addr.trim() && canonAddr(addr) === canonAddr(anarchyServer().addr)

/** Наши серверы пускают аккаунт Millida, что бы ни говорила карточка или комната: лицензию там не спрашиваем (владелец 26.12.2026). */
export const takesMillidaAccount = (addr: string | null | undefined): boolean =>
  serverNeedsMillidaAuth(addr) || isOwnServerAddr(addr) || isAnarchyAddr(addr) || (!!addr && !!addr.trim() && canonAddr(addr) === canonAddr(ANARCHY.addr))

export const targetsAnarchy = (m: LobbyMode | null | undefined): boolean =>
  !!m && m.kind === 'server' && (m.slug === ANARCHY.slug || isAnarchyAddr(m.ip))
