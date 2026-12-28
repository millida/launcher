import { expect, test } from 'bun:test'
import type { Friend } from '../../state/friends'
import type { Room } from '../../state/rooms'

Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, configurable: true })
const { allTalks, people } = await import('./talks')

const f = (userId: string, more: Partial<Friend> = {}): Friend => ({ userId, nickname: userId, lastMessageAt: null, ...more })
const r = (id: string, lastMessageAt: number): Room => ({ id, title: id, ownerId: 'me', members: [], lastMessageAt })
const keys = (l: { key: string }[]) => l.map((x) => x.key)

test('people and groups go in one list by the last message', () => {
  expect(keys(allTalks([f('a', { lastMessageAt: 10 }), f('silent'), f('b', { lastMessageAt: 30 })], [r('g', 20)], []))).toEqual(['u:b', 'r:g', 'u:a'])
})

test('pinned talks stand on top in the order they were pinned', () => {
  expect(keys(allTalks([f('a', { lastMessageAt: 10 }), f('b', { lastMessageAt: 30 })], [r('g', 20)], ['u:a', 'r:g']))).toEqual(['u:a', 'r:g', 'u:b'])
})

test('a talk just opened from the friend list is in the column before its first message', () => {
  expect(keys(allTalks([f('a', { lastMessageAt: 10 }), f('new')], [], [], 'u:new'))).toEqual(['u:new', 'u:a'])
})

test('an old service without message times shows every friend', () => {
  expect(allTalks([{ userId: 'x', nickname: 'x' }], [], [])).toHaveLength(1)
})

test('friends: playing, online, then by the last visit', () => {
  expect(people([f('old', { lastSeen: 1 }), f('fresh', { lastSeen: 9 }), f('on', { online: true }), f('play', { online: true, playing: true })]).map((x) => x.userId)).toEqual(['play', 'on', 'fresh', 'old'])
})
