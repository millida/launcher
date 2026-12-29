import { describe, expect, it } from 'bun:test'
import { addCandidate, isMcNick } from './friendsView'
import type { Friend } from '../../state/friends'

const friend = (p: Partial<Friend> & { userId: string }): Friend => ({ nickname: p.userId, ...p })

describe('поле «Ник друга»', () => {
  it('ник Minecraft — 3–16 символов латиницы, цифр и подчёркивания', () => {
    expect(isMcNick('Steve')).toBe(true)
    expect(isMcNick('ab')).toBe(false)
    expect(isMcNick('вася')).toBe(false)
    expect(isMcNick('a'.repeat(17))).toBe(false)
    expect(isMcNick('  Kir_228 ')).toBe(true)
  })

  it('не предлагает добавить того, кто уже друг, свой ник и уже отправленную заявку', () => {
    const friends = [friend({ userId: 'u1', nickname: 'Kirpich' })]
    const out = [{ id: 'r', nickname: 'PixelMaster' }]
    expect(addCandidate('kirpich', friends, out, 'Me')).toBe('')
    expect(addCandidate('me', friends, out, 'Me')).toBe('')
    expect(addCandidate('pixelmaster', friends, out, 'Me')).toBe('')
    expect(addCandidate('Kirp', friends, out, 'Me')).toBe('Kirp')
  })
})
