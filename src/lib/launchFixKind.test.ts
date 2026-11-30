import { describe, expect, test } from 'bun:test'
import { classifyLaunchError, diskShortage, gbText } from './launchFixKind'
import { loaderFallbacks } from './launchFixLoader'

const DEP_MSG =
  'Нельзя запустить сборку после удаления мода: «sodium» нужен моду «Iris»; «sodium» нужен моду «Iris Shader Folder». Отключи зависящий мод или установи удалённый снова.'

describe('classifyLaunchError', () => {
  test('удалённая зависимость: все пары мод-зависимость', () => {
    expect(classifyLaunchError(DEP_MSG)).toEqual({
      kind: 'dep',
      pairs: [
        { dep: 'sodium', by: 'Iris' },
        { dep: 'sodium', by: 'Iris Shader Folder' },
      ],
    })
  })
  test('загрузчик без версии игры', () => {
    const f = (m: string) => classifyLaunchError(m)
    expect(f('Fabric не поддерживает эту версию игры, выберите Forge или другую версию')).toEqual({ kind: 'loader', loader: 'fabric' })
    expect(f('Legacy Fabric не поддерживает эту версию игры, выберите Forge или другую версию')).toEqual({ kind: 'loader', loader: 'legacyfabric' })
    expect(f('Quilt не поддерживает эту версию игры, выберите Forge или другую версию')).toEqual({ kind: 'loader', loader: 'quilt' })
    expect(f('NeoForge для этой версии не найден')).toEqual({ kind: 'loader', loader: 'neoforge' })
  })
  test('диск: Windows, Unix, русский текст', () => {
    expect(classifyLaunchError('Не удалось записать файл: На диске недостаточно места. (os error 112)')).toEqual({ kind: 'disk' })
    expect(classifyLaunchError('write failed: No space left on device (os error 28)')).toEqual({ kind: 'disk' })
    expect(classifyLaunchError('Недостаточно места на диске')).toEqual({ kind: 'disk' })
  })
  test('чужие ошибки не трогает', () => {
    expect(classifyLaunchError('Версия 1.21 не найдена')).toBeNull()
    expect(classifyLaunchError('os error 1120')).toBeNull()
  })
})

describe('loaderFallbacks', () => {
  test('Forge есть под релизы с 1.1, под снапшоты нет', () => {
    expect(loaderFallbacks('1.12.2')).toEqual(['forge', 'vanilla'])
    expect(loaderFallbacks('24w14a', 'snapshot')).toEqual(['vanilla'])
    expect(loaderFallbacks('b1.7.3', 'old_beta')).toEqual(['vanilla'])
  })
})

describe('diskShortage', () => {
  test('хватает или не знаем — молчим', () => {
    expect(diskShortage(5 * 1024 ** 3)).toBeNull()
    expect(diskShortage(null)).toBeNull()
  })
  test('не хватает — числа в ГБ', () => {
    expect(diskShortage(0.4 * 1024 ** 3)).toEqual({ need: '2', free: '0.4' })
    expect(gbText(12.6 * 1024 ** 3)).toBe('13')
  })
})
