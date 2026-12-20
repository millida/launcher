import { beforeEach, describe, expect, mock, test } from 'bun:test'

let files: string[] = []
let shareImpl: (profile: string, name: string) => Promise<string> = async (_p, name) =>
  'https://millida.net/l/' + name

mock.module('../ipc/commands', () => ({
  listLogs: async () => files,
  shareLog: (profile: string, name: string) => shareImpl(profile, name),
}))
mock.module('./diag', () => ({ buildDiagnostics: async () => 'ОС: тестовая' }))

const { buildCrashReport, shareCrashLog, copyLaunchLogLink } = await import('./crashSupport')

// Поддержке нужен лог ЗАПУСКА: в нём видно, на чём оборвалась установка. Игровой
// latest.log пишет уже сама игра, и при падении на старте его может не быть
// вовсе. Порядок предпочтений проверяется таблицей, потому что это единственное,
// что отличает полезное обращение от «у меня не работает».
const PICK: Array<[string[], string, string]> = [
  [
    ['logs/latest.log', 'logs/launcher-latest.log'],
    'logs/launcher-latest.log',
    'лог лаунчера важнее игрового, даже если лежит вторым',
  ],
  [['logs/latest.log', 'logs/2026-09-20-1.log.gz'], 'logs/latest.log', 'без лога лаунчера берём игровой'],
  [['logs/2026-09-20-1.log.gz'], 'logs/2026-09-20-1.log.gz', 'остались только архивы — отдаём архив'],
  [['crash-reports/hs_err.log'], 'crash-reports/hs_err.log', 'вне logs/ тоже лучше, чем ничего'],
]

describe('shareCrashLog', () => {
  beforeEach(() => {
    files = []
    shareImpl = async (_p, name) => 'https://millida.net/l/' + name
  })

  test('keeps the uploaded link for manual copying only when clipboard access fails', async () => {
    files = ['logs/latest.log']
    const url = 'https://millida.net/l/logs/latest.log'
    const copy = mock(async (_text: string) => false)
    expect(await copyLaunchLogLink('Pack', undefined, copy)).toBe(url)
    expect(copy).toHaveBeenCalledWith(url)
    expect(await copyLaunchLogLink('Pack', undefined, async () => true)).toBeNull()
  })

  test('a failed upload does not reach the clipboard', async () => {
    const copy = mock(async () => true)
    await expect(copyLaunchLogLink('Pack', undefined, copy)).rejects.toThrow('Лога от этого запуска нет')
    expect(copy).not.toHaveBeenCalled()
  })

  for (const [listing, picked, why] of PICK) {
    test(why, async () => {
      files = listing
      expect(await shareCrashLog('Выживание')).toBe('https://millida.net/l/' + picked)
    })
  }

  const SNAPSHOT: Array<[string[], string | undefined, string, string]> = [
    [
      ['logs/launcher-latest.log', 'logs/crash-1790000000-42.log'],
      'logs/crash-1790000000-42.log',
      'logs/crash-1790000000-42.log',
      'снимок вылета важнее лога лаунчера: тот уже мог принадлежать новому запуску',
    ],
    [
      ['logs/launcher-latest.log'],
      'logs/crash-1790000000-42.log',
      'logs/crash-1790000000-42.log',
      'снимок выгружается, даже если список логов ещё не успел его показать',
    ],
    [['logs/launcher-latest.log'], undefined, 'logs/launcher-latest.log', 'без снимка — прежний выбор'],
  ]
  for (const [listing, snapshot, picked, why] of SNAPSHOT) {
    test(why, async () => {
      files = listing
      expect(await shareCrashLog('Выживание', snapshot)).toBe('https://millida.net/l/' + picked)
    })
  }

  test('логов нет — ошибка, а не пустая ссылка', async () => {
    files = []
    expect(shareCrashLog('Выживание')).rejects.toThrow('Лога от этого запуска нет')
  })
})

describe('buildCrashReport', () => {
  beforeEach(() => {
    files = ['logs/launcher-latest.log']
    shareImpl = async (_p, name) => 'https://millida.net/l/' + name
  })

  const crash = { profile: 'Выживание', reason: 'Exit code 1', tail: '…' }

  test('в отчёте есть сборка, причина, ссылка на лог и данные о системе', async () => {
    const text = await buildCrashReport(crash)
    for (const part of ['Выживание', 'Exit code 1', 'https://millida.net/l/logs/launcher-latest.log', 'ОС: тестовая']) {
      expect(text).toContain(part)
    }
  })

  test('в отчёт поддержке уходит ссылка на снимок вылета, а не на текущий лог', async () => {
    const text = await buildCrashReport({ ...crash, logFile: 'logs/crash-1790000000-42.log' })
    expect(text).toContain('https://millida.net/l/logs/crash-1790000000-42.log')
    expect(text).not.toContain('launcher-latest.log')
  })

  // Проглоченная ошибка выгрузки выглядит как обычный отчёт без строки лога:
  // оператор не знает, что лога нет, и ждёт его от игрока.
  test('лог не выгрузился — причина написана в отчёте, а не потеряна', async () => {
    shareImpl = async () => {
      throw new Error('нет связи')
    }
    const text = await buildCrashReport(crash)
    expect(text).toContain('Лог: не выгрузился')
    expect(text).toContain('нет связи')
    expect(text).toContain('ОС: тестовая')
  })

  test('пустой лог пропускается — берётся следующий, а API сервиса не дёргается ошибкой', async () => {
    files = ['logs/latest.log', 'logs/launcher-latest.log', 'crash-reports/crash-1.txt']
    shareImpl = async (_p, name) => {
      if (name !== 'crash-reports/crash-1.txt') throw new Error('Лог пустой')
      return 'https://millida.net/l/' + name
    }
    expect(await shareCrashLog('p')).toBe('https://millida.net/l/crash-reports/crash-1.txt')
  })

  test('все логи пусты — понятный текст вместо ошибки сервиса', async () => {
    files = ['logs/latest.log']
    shareImpl = async () => {
      throw new Error('Лог пустой')
    }
    await expect(shareCrashLog('p')).rejects.toThrow('пустые')
  })
})
