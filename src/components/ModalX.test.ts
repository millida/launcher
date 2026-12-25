import { describe, expect, test } from 'bun:test'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.tsx')) out.push(p)
  }
  return out
}

// Окна, которые правит другой агент (комнаты, хостинг «Новый сервер») или у которых свой выход.
// InstancePage, StagePage и ItemPage — страницы во весь экран: выход у них стрелкой слева, как у остальных экранов.
const SKIP = ['rooms/', 'HostPlanPicker', 'ItemPage', 'InstancePage', 'StagePage', 'SetsV2', 'ModalX']

describe('окна лаунчера: крестик справа сверху', () => {
  const files = walk(join(import.meta.dir, '..')).filter((f) => !SKIP.some((s) => f.includes(s)))
  test('каждое окно на .modal-bg имеет ModalX или собственную кнопку закрытия', () => {
    const bad: string[] = []
    for (const f of files) {
      const s = readFileSync(f, 'utf8')
      if (!/className=\{?['"`][^'"`]*\bmodal-bg\b/.test(s) && !/'modal-bg/.test(s)) continue
      const own = /ModalX|pjx-x|tb-card-x|pkb-x|st-x|dp-x|ppx-sm-x|smd-x/.test(s)
      if (!own) bad.push(f)
    }
    expect(bad).toEqual([])
  })
})
