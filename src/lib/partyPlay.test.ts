import { beforeEach, expect, mock, test } from 'bun:test'

const target = { kind: 'server', ref: 'mc.example.net', version: '', title: 'Example', game: '1.21.1' }
const store = { party: null as any, me: 'lead' }
let asked = 0
let joined = 0
const toasts: string[] = []
let answer: () => Promise<any> = async () => null

mock.module('../state/party', () => ({
  usePartyStore: { getState: () => store },
  isLeader: (p: any, me: string) => p?.leaderId === me,
  partyWithOthers: (p: any) => !!p && p.members.length > 1,
  startPartyLaunch: () => (asked++, answer()),
  proposeToParty: async () => null,
  setPartyReady: async () => null,
  setPartyTarget: async () => null,
  VOICE_ONLY: 'voice',
}))
mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({ PACK_ACCESS_PREFIX: 'x:', installCatalogPack: 0, installSharedPack: 0, loadProfileSettings: 0, packPreview: 0, shareProfile: 0 }))
mock.module('../state/lobbyMode', () => ({ useLobby: { getState: () => ({ premium: [] }) } }))
mock.module('./lobbyPlay', () => ({ installedPack: async () => null, openPremiumPack: () => {} }))
mock.module('./versionBuild', () => ({ ensureVersionBuild: async () => null, versionFps: () => 0 }))
mock.module('./launch', () => ({ joinWithAuth: async () => {}, realLaunch: () => {} }))
mock.module('./joinServer', () => ({ quickJoin: async () => void joined++ }))
mock.module('../state/playInvite', () => ({ inviteServer: () => null, loadMyServers: async () => [] }))
mock.module('../state/installs', () => ({ runInstall: () => true }))
mock.module('./installKeys', () => ({ keyCatalogPack: (s: string) => s }))
mock.module('../state/profiles', () => ({ useProfiles: { getState: () => ({ profiles: [] }) } }))
mock.module('../state/ui', () => ({ showToast: (m: string) => void toasts.push(m) }))
mock.module('../state/confirm', () => ({ uiConfirm: async () => true }))
const box = new Map<string, string>()
globalThis.sessionStorage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) } as any

const { maybeRunLaunch, partyPlayPressed } = await import('./partyPlay')
const { usePartyStarting } = await import('../state/partyStarting')

const members = [
  { userId: 'lead', nickname: 'Lead', role: 'leader', ready: true, have: target },
  { userId: 'mate', nickname: 'Mate', role: 'member', ready: true, have: target },
]
const party = (launch: any = null, to: any = target) => ({ id: 'p1', leaderId: 'lead', members, chat: [], target: to, targetRev: 1, launch, capacity: 4 })
let seq = 0

beforeEach(() => {
  asked = joined = 0
  toasts.length = 0
  usePartyStarting.setState({ target: null })
  store.me = 'lead'
  store.party = party()
  answer = async () => party({ seq: ++seq, at: Date.now(), addr: target.ref, target })
})

test('the leader pressing Play every second starts the party once', async () => {
  for (let i = 0; i < 8; i++) await partyPlayPressed(null)
  expect(asked, 'each press used to start the game anew for everybody').toBe(1)
  expect(joined).toBe(1)
  expect(toasts, 'the press is answered, not swallowed').toContain('Игра уже запускается')
  expect(usePartyStarting.getState().target?.ref, 'the panel says where the group goes').toBe(target.ref)
})

test('presses while the service has not answered yet do not queue up', async () => {
  let release = (_: any) => {}
  answer = () => new Promise((r) => (release = r))
  const first = partyPlayPressed(null)
  await Promise.all([partyPlayPressed(null), partyPlayPressed(null)])
  release(party({ seq: ++seq, at: Date.now(), addr: target.ref, target }))
  await first
  expect(asked).toBe(1)
})

test('a refused start and another target are not held', async () => {
  answer = async () => null
  await partyPlayPressed(null)
  await partyPlayPressed(null)
  expect(asked, 'nothing started, so the next press tries again').toBe(2)
  answer = async () => party({ seq: ++seq, at: Date.now(), addr: target.ref, target })
  await partyPlayPressed(null)
  const other = { ...target, ref: 'other.example.net' }
  store.party = party(null, other)
  store.party.members = members.map((m) => ({ ...m, have: other }))
  answer = async () => party({ seq: ++seq, at: Date.now(), addr: other.ref, target: other }, other)
  await partyPlayPressed(null)
  expect(asked, 'the leader moved the group to another server').toBe(4)
})

test('a member does not start again for every press of a leader with an old launcher', () => {
  store.me = 'mate'
  for (let i = 0; i < 6; i++) {
    store.party = party({ seq: ++seq, at: Date.now(), addr: target.ref, target })
    maybeRunLaunch()
  }
  expect(joined).toBe(1)
})
