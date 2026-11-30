export const DUO_EMOTE_CODES = [
  'DUO_HIGH_FIVE',
  'DUO_HUG',
  'DUO_FIST_BUMP',
  'DUO_HANDSHAKE',
  'DUO_BOW',
  'DUO_SELFIE',
  'DUO_DANCE',
  'DUO_WALTZ',
  'DUO_TWIRL',
  'DUO_SWORD_DUEL',
] as const

const KNOWN: ReadonlySet<string> = new Set(DUO_EMOTE_CODES)

export const isDuoEmote = (code: string | null | undefined): boolean => !!code && KNOWN.has(code)

export type DuoInvites = 'all' | 'friends' | 'none'

export const DUO_INVITES_DEFAULT: DuoInvites = 'all'

export const DUO_INVITE_OPTIONS: [DuoInvites, string][] = [
  ['all', 'Все'],
  ['friends', 'Друзья'],
  ['none', 'Никто'],
]

export const isDuoInvites = (value: unknown): value is DuoInvites =>
  value === 'all' || value === 'friends' || value === 'none'
