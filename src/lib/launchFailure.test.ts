import { expect, test } from 'bun:test'
import { infectedMods, launchErrorDialog, launchFailure } from './launchFailure'

test('провал запуска: класс, этап, без имени сборки даже короткого', () => {
  const f = launchFailure('Версия про не найдена', 'files', [['про', '<build>']])
  expect(f).toMatchObject({ code: 'Версия <build> не найдена', kind: 'version_not_found', stage: 'files' })
  const g = launchFailure(new Error('Версия Моя сборка не найдена'), '', [['Моя сборка', '<build>']])
  expect(g.code).toBe('Версия <build> не найдена')
  expect(g.stage).toBe('prepare')
})

test('ранний выход JVM: detail без authlib-шума и без домашней папки', () => {
  const f = launchFailure(
    'Игра не запустилась (код Some(1)).\n[authlib-injector] [INFO] Logging file: C:\\Users\\Asus\\AppData\\x.log\nError opening zip file or JAR manifest missing : C:/Users/Иван/AppData/Roaming/a.jar',
    'launch',
    [],
  )
  expect(f.kind).toBe('jvm_early_exit')
  expect(f.detail).toBe('Игра не запустилась (код Some(1)). | Error opening zip file or JAR manifest missing : <user>/AppData/Roaming/a.jar')
  expect(f.code).not.toContain('Asus')
})

test('обрыв связи — не блокировка антивирусом, хотя подсказка ядра его называет', () => {
  const reset =
    'https://piston-data.mojang.com/v1/objects/a/client.jar: нет связи (Удаленный хост принудительно разорвал существующее подключение. (os error 10054) — соединение не установилось: проверь брандмауэр, VPN и антивирус)'
  expect(launchErrorDialog(reset)).toBe('network')
  expect(launchErrorDialog('нет связи (invalid peer certificate: UnknownIssuer — соединение подменяет антивирус или прокси: отключи проверку HTTPS/SSL или добавь лаунчер в исключения)')).toBe('antivirus')
  expect(launchErrorDialog('Не удалось запустить Java: файл заблокировал антивирус (Microsoft Defender)')).toBe('antivirus')
  expect(launchErrorDialog('Версия не найдена')).toBeNull()
})

test('вирус в моде: своё окно, названия модов без угадывания по словам', () => {
  const one = 'В моде «Nice «Best» Mod» нашли вирус. Мод убран из сборки, игра не запущена'
  expect(launchErrorDialog(one)).toBe('virus')
  expect(infectedMods(one)).toEqual(['Nice «Best» Mod'])
  const many = 'В модах «a», «Антивирус» нашли вирус. Моды убраны из сборки, игра не запущена'
  expect(launchErrorDialog(many)).toBe('virus')
  expect(infectedMods(many)).toEqual(['a', 'Антивирус'])
  const stuck = 'В моде «Java» нашли вирус, а убрать его не вышло. Удали файл java.jar из папки mods'
  expect(launchErrorDialog(stuck)).toBe('virus')
  expect(launchFailure(stuck, 'launch', []).kind).toBe('infected_mod')
  expect(infectedMods('Версия не найдена')).toEqual([])
})
