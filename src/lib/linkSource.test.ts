import { expect, test } from 'bun:test'
import { withLauncherSource } from './linkSource'

const cases: { url: string; want: string; why: string }[] = [
  { url: 'https://millida.net/mods/sodium', want: 'https://millida.net/mods/sodium?utm_source=launcher&utm_campaign=play', why: 'a catalog page' },
  { url: 'https://millida.net', want: 'https://millida.net?utm_source=launcher&utm_campaign=play', why: 'the bare site' },
  { url: 'https://www.millida.net/en/shaders', want: 'https://www.millida.net/en/shaders?utm_source=launcher&utm_campaign=play', why: 'www and a language' },
  { url: 'https://millida.net/log#top', want: 'https://millida.net/log?utm_source=launcher&utm_campaign=play#top', why: 'the anchor stays last' },
  { url: 'https://millida.net/x?q=a%20b+c', want: 'https://millida.net/x?q=a%20b+c&utm_source=launcher&utm_campaign=play', why: 'the query is not rewritten' },
  { url: 'https://millida.net/hosting/new?plan=a&utm_source=launcher&utm_medium=rooms_create', want: 'https://millida.net/hosting/new?plan=a&utm_source=launcher&utm_medium=rooms_create&utm_campaign=play', why: 'a source without a campaign gets the screen' },
  { url: 'https://millida.net/creators?utm_source=launcher&utm_campaign=creator_code', want: 'https://millida.net/creators?utm_source=launcher&utm_campaign=creator_code', why: 'the caller has said it all' },
  { url: 'https://millida.net/auth/launcher?code=AB12', want: 'https://millida.net/auth/launcher?code=AB12', why: 'sign-in is left alone' },
  { url: 'https://millida.net/en/auth/launcher?code=AB12', want: 'https://millida.net/en/auth/launcher?code=AB12', why: 'sign-in in another language too' },
  { url: 'https://cdn.millida.net/mod/a.jar', want: 'https://cdn.millida.net/mod/a.jar', why: 'files are not pages' },
  { url: 'https://millida.net.evil.com/a', want: 'https://millida.net.evil.com/a', why: 'another site with our name in front' },
  { url: 'https://github.com/millida/launcher', want: 'https://github.com/millida/launcher', why: 'another site' },
]

test.each(cases)('$why', ({ url, want }) => {
  expect(withLauncherSource(url, 'play')).toBe(want)
})

test('a second pass changes nothing', () => {
  const once = withLauncherSource('https://millida.net/mods', 'rubies')
  expect(withLauncherSource(once, 'play')).toBe(once)
})
