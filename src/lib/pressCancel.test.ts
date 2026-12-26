import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

// 25.12.2026: 6 800 раз за день «Играть» нажали дважды за полторы секунды, и второе нажатие отменяло запуск.
const play = readFileSync('src/screens/Play.tsx', 'utf8')
const launch = readFileSync('src/lib/launch.ts', 'utf8')

test('вторая «Играть» отменяет не раньше полутора секунд, крестик — полусекунды', () => {
  expect(play).toContain('pressCancel(1500)')
  expect(play).toContain('onClick={() => pressCancel()}')
  const body = /export function pressCancel\(guardMs = 500\) \{\n {2}if \(Date\.now\(\) - shownAt >= guardMs\) cancelPrelaunch\(\)/.exec(launch)
  expect(body).not.toBeNull()
})
