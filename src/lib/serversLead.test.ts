import { describe, expect, it } from 'bun:test'
import { nearWipes, pickLead } from './serversLead'

const now = Date.parse('2026-12-26T12:00:00Z')
const hours = (n: number) => now - n * 3_600_000
const friend = { userId: 'u', nickname: 'Kirpich', playing: true, serverIp: 'mc.a.ru', serverName: 'A' }
const been = (server: string, h: number) => ({ profile: 'p', world: null, server, name: 'B', at: hours(h) })
const wiped = { rank: 1, name: 'C', slug: 'c', desc: '', ip: 'mc.c.ru', online: 5, isOnline: true, versions: [], cat: '', motd: '', lic: '' }
const wipe = { sv: wiped, at: hours(5) }

describe('плитка «Серверы»: куда звать', () => {
  it('друг важнее прошлого сервера, прошлый — важнее вайпа', () => {
    expect(pickLead({ friends: [friend], recent: [been('mc.b.ru', 1)], wipe, now })?.kind).toBe('friend')
    expect(pickLead({ friends: [], recent: [been('mc.b.ru', 1)], wipe, now })?.kind).toBe('last')
    expect(pickLead({ friends: [], recent: [], wipe, now })?.kind).toBe('wipe')
  })

  it('друг в одиночном мире, старый заход и свой хостинг не зовут', () => {
    expect(pickLead({ friends: [{ ...friend, serverIp: undefined }], recent: [], wipe: null, now })).toBeNull()
    expect(pickLead({ friends: [], recent: [been('mc.b.ru', 80)], wipe: null, now })).toBeNull()
    expect(pickLead({ friends: [], recent: [been('slava.millida.host', 1)], wipe: null, now })).toBeNull()
  })

  it('вайпы: только за сутки и до полусуток вперёд, скорый первым, сервер один раз', () => {
    const near = nearWipes(
      [
        { slug: 'old', at: hours(30) },
        { slug: 'was', at: hours(2) },
        { slug: 'soon', at: hours(-9) },
        { slug: 'was', at: hours(20) },
        { slug: 'far', at: hours(-20) },
      ],
      now,
    )
    expect(near.map((w) => w.slug)).toEqual(['soon', 'was'])
  })
})
