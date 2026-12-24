import { expect, test } from 'bun:test'
import { gameCrashData, heapFields } from './crashEvent'

test('game_crash несёт класс, причину, моды, mc и загрузчик, но не имя сборки', () => {
  const d = gameCrashData(
    {
      profile: 'Сборка Васи',
      reason: 'Модам не хватает зависимостей: Millida',
      tail: '',
      culprits: ['sodium-0.5.jar', 'iris.jar'],
      kind: 'missing_deps',
      cause: 'net.fabricmc.loader.impl.FormattedException: Mod resolution failed in Сборка Васи',
    },
    { version: '1.21.11', loader: null, fabric: true },
    { catalogPackSlug: 'fo', modpackSlug: null },
    [['Сборка Васи', '<build>']],
  )
  expect(d).toEqual({
    code: 'Модам не хватает зависимостей: Millida',
    kind: 'missing_deps',
    cause: 'net.fabricmc.loader.impl.FormattedException: Mod resolution failed in <build>',
    suspects: 'sodium-0.5.jar, iris.jar',
    mc: '1.21.11',
    loader: 'fabric',
    pack: 'fo',
    build: 'catalog:fo',
  })
})

const buildCases: Array<[string, string, { catalogPackSlug?: string | null } | null, string | undefined]> = [
  ['Minecraft 1.7.10', 'the same custom:<hash> game_launch writes, so a crash joins its launches: 164 crashes on 1.7.10 in two days had no build', null, 'custom:25134a4b'],
  ['OneBlock 1.0.9', 'a catalogue pack is named by its slug, not by the folder', { catalogPackSlug: 'oneblock-metalabs' }, 'catalog:oneblock-metalabs'],
  ['', 'no build name, nothing to tag', null, undefined],
]

for (const [profile, why, settings, expected] of buildCases) {
  test('game_crash.build: ' + why, () => {
    const d = gameCrashData({ profile, reason: 'crash', tail: '', culprits: [] }, { version: '1.7.10', loader: 'forge', fabric: false }, settings)
    expect(d.build as string | undefined).toBe(expected)
    if (profile) expect(JSON.stringify(d)).not.toContain(profile)
  })
}

const packVersionCases: Array<[string, { catalogPackSlug?: string | null; catalogPackVersion?: string | null }, string | undefined]> = [
  ['версия есть — здоровье считает сбои по версиям, а не по сборке целиком', { catalogPackSlug: 'arcania', catalogPackVersion: '2.3.1' }, '2.3.1'],
  ['пробелы не делают две версии из одной', { catalogPackSlug: 'arcania', catalogPackVersion: ' 2.3.1 ' }, '2.3.1'],
  ['версия без сборки каталога не пишется — ей не к чему относиться', { catalogPackSlug: null, catalogPackVersion: '2.3.1' }, undefined],
  ['старая сборка без версии — поля нет', { catalogPackSlug: 'arcania' }, undefined],
]

for (const [why, settings, expected] of packVersionCases) {
  test('game_crash.packVersion (тот же ключ, что в game_launch): ' + why, () => {
    const d = gameCrashData({ profile: 'p', reason: 'crash', tail: '', culprits: [] }, { version: '1.20.1', loader: 'fabric', fabric: true }, settings)
    expect(d.packVersion as string | undefined).toBe(expected)
  })
}

test('длинные поля режутся, старое ядро без kind/cause не ломает событие', () => {
  const d = gameCrashData(
    { profile: 'p', reason: 'x'.repeat(500), tail: '', culprits: Array.from({ length: 40 }, (_, i) => 'mod-' + i + '-'.repeat(30)) },
    null,
    null,
  )
  expect(d.code.length).toBe(120)
  expect(d.suspects.length).toBe(300)
  expect(d.kind).toBeUndefined()
  expect(d.mc).toBeUndefined()
})

test('game_crash несёт стек вылета до 2000 символов, без имени сборки и ника', () => {
  const frames = Array.from({ length: 15 }, (_, i) => `at net.millida.hud.Sonar.m${i}(Sonar.java:${i}) ~[profiles/Сборка Васи/mods/x.jar:?]`)
  const d = gameCrashData(
    { profile: 'Сборка Васи', reason: 'crash', tail: '', kind: 'own_mod', cause: 'c'.repeat(2500), stack: frames.join(' | ') + ' Steve' },
    { version: '1.20.1', loader: 'forge', fabric: false },
    null,
    [['Сборка Васи', '<build>'], ['Steve', '<nick>']],
  )
  expect(d.cause.length).toBe(2000)
  expect(d.stack.startsWith('at net.millida.hud.Sonar.m0(Sonar.java:0)')).toBe(true)
  expect(d.stack).toContain('profiles/<build>/mods')
  expect(d.stack).toContain('<nick>')
  expect(d.stack).not.toContain('Сборка Васи')
  expect(gameCrashData({ profile: 'p', reason: 'r', tail: '', stack: 's'.repeat(3000) }, null, null).stack.length).toBe(2000)
  expect(gameCrashData({ profile: 'p', reason: 'r', tail: '' }, null, null).stack).toBeUndefined()
})

test('game_crash несёт jar нашего мода, чтобы рубильник считал по версии', () => {
  const d = gameCrashData(
    { profile: 'p', reason: 'r', tail: '', kind: 'own_mod', modJar: 'millida-mod-fabric-1.20.1-0.2.18.jar' },
    { version: '1.20.1', loader: null, fabric: true },
    null,
  )
  expect(d.modJar).toBe('millida-mod-fabric-1.20.1-0.2.18.jar')
  expect(gameCrashData({ profile: 'p', reason: 'r', tail: '' }, null, null).modJar).toBeUndefined()
})

const exitCases: Array<[string | undefined, string | undefined, string]> = [
  ['0xC0000005', '0xC0000005', 'a log that stops mid-loading: the code tells a driver fault from a kill'],
  ['1', '1', 'an exception escaped main'],
  ['sig9', 'sig9', 'killed on macOS or Linux'],
  ['', undefined, 'no code: no empty key in the event'],
  [undefined, undefined, 'an older core sends no exit at all'],
]

for (const [exit, expected, why] of exitCases) {
  test('game_crash.exit: ' + why, () => {
    const d = gameCrashData({ profile: 'p', reason: 'r', tail: '', exit }, null, null)
    expect(d.exit as string | undefined).toBe(expected)
  })
}

test('game_crash несёт длительность и кадр падения JVM без личных путей', () => {
  const d = gameCrashData(
    { profile: 'p', reason: 'x', ranS: 412, nativeFrame: 'EXCEPTION_ACCESS_VIOLATION (0xc0000005) | C  [nvoglv64.dll+0x9a1b30]' } as never,
    null,
    null,
  )
  expect(d.ranS).toBe('412')
  expect(d.hs).toContain('nvoglv64.dll')
})

test('число модов и куча — только числа, нет данных — пусто', () => {
  expect(heapFields({ mods: 214, heapMb: 6144 })).toEqual({ mods: '214', heapMb: '6144' })
  expect(heapFields({ mods: 0, heapMb: 0 })).toEqual({ mods: '0' })
  expect(heapFields(null)).toEqual({})
})

test('вылет несёт правки, с которыми шёл запуск: по ним сравниваем вылеты с правкой и без', () => {
  const data = (fixes?: string) => gameCrashData({ profile: 'p', reason: 'x', fixes } as never, null, null)
  expect(data('openal,args').fixes).toBe('openal,args')
  expect('fixes' in data()).toBe(false)
})
