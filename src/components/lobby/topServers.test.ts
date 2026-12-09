import { describe, expect, test } from 'bun:test'
import { pickTopServers } from './topServersPick'

const sv = (name: string, online: number, extra: Record<string, unknown> = {}) =>
  ({ name, slug: name, ip: name + '.net', isOnline: true, online, ...extra }) as never

describe('pickTopServers', () => {
  test('по честному онлайну, накрутка не считается', () => {
    const r = pickTopServers([sv('a', 900, { onlineSuspect: true, onlineReal: 5 }), sv('b', 100), sv('c', 300)])
    expect(r.map((s) => s.name)).toEqual(['c', 'b', 'a'])
  })
  test('офлайн и без адреса отбрасываются, максимум 4', () => {
    const list = [sv('a', 5), sv('b', 4), sv('c', 3), sv('d', 2), sv('e', 1), sv('x', 99, { isOnline: false }), sv('y', 99, { ip: '' })]
    expect(pickTopServers(list).map((s) => s.name)).toEqual(['a', 'b', 'c', 'd'])
  })
})
