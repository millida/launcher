import { beforeEach, expect, mock, test } from 'bun:test'

let clip: string | null = null
let pending = ''
let down = false
let overview: { invitedBy: { nickname: string | null } | null; canApply: boolean } = { invitedBy: null, canApply: true }
const asked: string[] = []
mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({ inviteCodeInClipboard: async () => (asked.push('clipboard'), clip) }))
mock.module('../lib/friendLink', () => ({
  befriendPending: async (quiet: boolean) => {
    asked.push(`befriend ${pending || '-'} ${quiet}`)
    if (pending === 'K7M2QX9R') overview = { invitedBy: { nickname: 'Kirpich' }, canApply: false }
    return !!pending
  },
}))
mock.module('../lib/referrals', () => ({
  peekInviteCode: () => pending,
  rememberInviteCode: (c: string) => void (pending = c),
  dropInviteCode: () => void (pending = ''),
  loadInvites: async () => (down ? Promise.reject(new Error('нет связи')) : overview),
  onboardingInvite: async (c: string) => {
    if (c !== 'K7M2QX9R') throw new Error('Такого кода нет')
    return { invitedBy: { nickname: 'Kirpich' }, canApply: false }
  },
}))
const { nameFriend, settleFirstFriend, useFirstFriend } = await import('./firstFriend')

beforeEach(() => {
  clip = null
  pending = ''
  overview = { invitedBy: null, canApply: true }
  asked.length = 0
  down = false
  useFirstFriend.setState({ state: 'wait', nick: '' })
})

test('код из буфера засчитан сам: видно, кто позвал', async () => {
  clip = 'K7M2QX9R'
  await settleFirstFriend()
  expect(asked).toEqual(['clipboard', 'befriend K7M2QX9R true'])
  expect(useFirstFriend.getState()).toEqual({ state: 'known', nick: 'Kirpich' })
})

test('код пришёл по ссылке — в буфер не смотрим', async () => {
  pending = 'K7M2QX9R'
  await settleFirstFriend()
  expect(asked).toEqual(['befriend K7M2QX9R true'])
  expect(useFirstFriend.getState().state).toBe('known')
})

test('кода нет — поле; ввести уже нельзя — ничего', async () => {
  await settleFirstFriend()
  expect(useFirstFriend.getState().state).toBe('ask')
  overview = { invitedBy: null, canApply: false }
  await settleFirstFriend()
  expect(useFirstFriend.getState().state).toBe('off')
})

test('ввели руками: верный код показывает друга, неверный оставляет поле', async () => {
  useFirstFriend.setState({ state: 'ask', nick: '' })
  await expect(nameFriend('AAAAAAAA')).rejects.toThrow()
  expect(useFirstFriend.getState().state).toBe('ask')
  await nameFriend('K7M2QX9R')
  expect(useFirstFriend.getState()).toEqual({ state: 'known', nick: 'Kirpich' })
})

test('служба не ответила — строки нет, место не занято', async () => {
  down = true
  await expect(settleFirstFriend()).rejects.toThrow()
  expect(useFirstFriend.getState().state).toBe('off')
})
