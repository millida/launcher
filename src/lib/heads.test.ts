import { expect, mock, test } from 'bun:test'

let release: Record<string, (ok: boolean) => void> = {}
class FakeImage {
  src = ''
  decode() {
    return new Promise<void>((resolve, reject) => (release[this.src] = (ok) => (ok ? resolve() : reject(new Error('broken')))))
  }
}
globalThis.Image = FakeImage as never
mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({ headAvatar: async (nick: string, px: number) => 'head:' + nick + '@' + px }))
mock.module('./api', () => ({ LAUNCHER_API: '' }))
const { cachedHead, faceNow, loadHead, steveFace } = await import('./heads')
const flush = () => new Promise((r) => setTimeout(r, 0))

test('голова отдаётся, только когда её уже можно нарисовать: до этого на экране стоит прежнее лицо', async () => {
  let got: string | null | undefined
  void loadHead('Kirpich', undefined, 96).then((url) => (got = url))
  await flush()
  expect(got).toBeUndefined()
  expect(cachedHead('Kirpich', undefined, 96)).toBeNull()
  release['head:Kirpich@96']!(true)
  await flush()
  expect(got).toBe('head:Kirpich@96')
  expect(cachedHead('Kirpich', undefined, 96)).toBe('head:Kirpich@96')
})

test('битая картинка голову не подменяет', async () => {
  const asked = loadHead('Zaya', undefined, 96)
  await flush()
  release['head:Zaya@96']!(false)
  expect(await asked).toBeNull()
  expect(cachedHead('Zaya', undefined, 96)).toBeNull()
})

test('пока едет другой размер, стоит уже известное лицо, а не Стив', () => {
  expect(faceNow('kirpich', 16)).toBe('head:Kirpich@96')
  expect(faceNow('Незнакомец', 16)).toBe(steveFace())
})
