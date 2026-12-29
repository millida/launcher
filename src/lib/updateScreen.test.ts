import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const CODE = readFileSync(new URL('../../public/boot.js', import.meta.url), 'utf8')

/** public/boot.js in a page of its own: what it keeps and what it draws. */
function page(store: Record<string, string>, language = 'ru-RU') {
  const byId = new Map<string, any>()
  const attrs: Record<string, string> = {}
  const el = (): any => {
    const kids: any[] = []
    const node: any = { kids, setAttribute() {}, appendChild: (c: any) => (kids.push(c), (c.parentNode = node), c.id && byId.set(c.id, c), c), removeChild: (c: any) => byId.delete(c.id) }
    return node
  }
  const root = Object.assign(el(), { setAttribute: (k: string, v: string) => (attrs[k] = v), getAttribute: (k: string) => attrs[k] ?? null, style: { setProperty() {} } })
  const window: any = { addEventListener() {} }
  const localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] }
  const document = { documentElement: root, body: null, createElement: el, getElementById: (id: string) => byId.get(id) ?? null }
  new Function('window', 'document', 'localStorage', 'navigator', CODE)(window, document, localStorage, { language })
  return { window, attrs, word: () => byId.get('upd')?.kids[1]?.textContent ?? null }
}

test('the screen of an update goes over to the copy the installer opens, once', () => {
  const store: Record<string, string> = { 'm-upd-word': 'Обновляем…' }
  const old = page(store)
  expect(old.word(), 'an ordinary start').toBeNull()
  old.window.__updScreen(true)
  expect(old.word()).toBe('Обновляем…')

  const fresh = page(store)
  expect([fresh.word(), fresh.attrs['data-upd']]).toEqual(['Обновляем…', '1'])
  expect(page(store).word(), 'the start after that is an ordinary one').toBeNull()
})

test('a failed install takes the screen away, an old mark is not believed', () => {
  const store: Record<string, string> = {}
  const p = page(store, 'en-US')
  p.window.__updScreen(true)
  expect(p.word(), 'no word kept yet').toBe('Updating…')
  p.window.__updScreen(false)
  expect([p.word(), page(store).word()]).toEqual([null, null])
  for (const at of [Date.now() - 301_000, Date.now() + 60_000]) expect(page({ 'm-upd-at': String(at) }).word()).toBeNull()
})
