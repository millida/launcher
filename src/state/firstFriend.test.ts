import { beforeEach, expect, mock, test } from 'bun:test'

let clip: string | null = null
let pending = ''
const asked: string[] = []
mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({ inviteCodeInClipboard: async () => (asked.push('clipboard'), clip) }))
mock.module('../lib/friendLink', () => ({ befriendPending: async (quiet: boolean) => (asked.push(`befriend ${pending || '-'} ${quiet}`), !!pending) }))
mock.module('../lib/referrals', () => ({ peekInviteCode: () => pending, rememberInviteCode: (c: string) => void (pending = c) }))
const { settleFirstFriend } = await import('./firstFriend')

beforeEach(() => {
  clip = null
  pending = ''
  asked.length = 0
})

/** (код пришёл по ссылке, код в буфере) -> что спросили и какой код засчитали. */
test.each([
  ['', 'K7M2QX9R', ['clipboard', 'befriend K7M2QX9R true']],
  ['K7M2QX9R', null, ['befriend K7M2QX9R true']],
  ['', null, ['clipboard', 'befriend - true']],
])('код по ссылке «%s», в буфере %p', async (link, buffer, want) => {
  pending = link
  clip = buffer
  await settleFirstFriend()
  expect(asked).toEqual(want)
})
