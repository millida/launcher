import { describe, expect, test } from 'bun:test'
import { parseQuiet, voteOf } from './playedVote'

const card = { id: '1', slug: 'migos', name: 'MigosMc', logoUrl: null }
const ready = { card, reward: '3 алмаза', played: true, votedToday: false }

describe('the vote card after leaving a server', () => {
  test('stands only where a reward waits for a person who has played and has not voted today', () => {
    expect(voteOf('mc.migos.ru', ready)).toEqual({ addr: 'mc.migos.ru', name: 'MigosMc', logoUrl: null, reward: '3 алмаза' })
    expect(voteOf('a', { ...ready, reward: null })).toBeNull()
    expect(voteOf('a', { ...ready, votedToday: true })).toBeNull()
    expect(voteOf('a', { ...ready, played: false })).toBeNull()
    expect(voteOf('a', { ...ready, card: null })).toBeNull()
    expect(voteOf('a', null), 'the service has no such address yet').toBeNull()
  })
  test('a server asked to be quiet stays quiet until its time, a broken record keeps nobody quiet', () => {
    expect(parseQuiet('{"a":100,"b":300}', 200)).toEqual({ b: 300 })
    expect(parseQuiet('nonsense', 200)).toEqual({})
    expect(parseQuiet('null', 200)).toEqual({})
  })
})
