import { describe, expect, it } from 'bun:test'
import { parseChestLink } from './chestLink'

const U = 'tz4a98xxat96iws9zmbrgj3a'
const read = (link: string) => {
  const url = new URL(link)
  return parseChestLink(url.pathname, url.searchParams)
}

describe('a chest bought in the game', () => {
  it('is read whole', () => {
    expect(read(`millida://chest/winter_2027?open=REQ-abc_12345&u=${U}&n=SlavaMine&pid=4312`)).toEqual({
      caseId: 'winter_2027',
      requestId: 'REQ-abc_12345',
      userId: U,
      nick: 'SlavaMine',
      pid: 4312,
    })
  })

  it('without a purchase leads to the chests only', () => {
    expect(read('millida://chest/winter')).toEqual({ caseId: 'winter', requestId: null, userId: null, nick: null, pid: null })
  })

  it('drops everything a web page could put in: the link may come from anywhere', () => {
    const bad = read('millida://chest/winter?open=../../x&u=1&n=' + encodeURIComponent('<img src=x>') + '&pid=-1')
    expect(bad).toEqual({ caseId: 'winter', requestId: null, userId: null, nick: null, pid: null })
    for (const pid of ['0', '1e9', '99999999999', ' 5', '0x10']) expect(read('millida://chest/winter?pid=' + encodeURIComponent(pid))!.pid).toBeNull()
  })

  it('is not ours with a wrong chest name', () => {
    for (const id of ['', 'Winter', 'a/b', 'x'.repeat(33), '%2e%2e']) expect(read('millida://chest/' + id)).toBeNull()
  })
})
