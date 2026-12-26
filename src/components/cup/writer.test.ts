import { describe, expect, test } from 'bun:test'
import { createWriter } from './writer'
import type { CupService, Snapshot } from './types'

// Только поддельные сервисы: сеть и реальные аккаунты не используются.
const snap = (tag: string) => ({ tag }) as unknown as Snapshot
const counter = () => { let n = 0; return () => `k${++n}` }
const serviceOf = (receipt: (requestId: string) => Promise<Snapshot | null>) => ({ receipt }) as unknown as CupService
const noReceipt = serviceOf(async () => null)
const rejection = async (run: Promise<unknown>): Promise<unknown> => { try { await run } catch (error) { return error } return undefined }
const HUNDRED = 'buy:shards:10'

describe('Кубок: защита записи от двойной покупки', () => {
  test('успех: возвращает состояние, ничего не помнит, в send уходит ключ k1', async () => {
    const writer = createWriter(counter())
    const keys: string[] = []
    const result = await writer.write(noReceipt, HUNDRED, async (key) => { keys.push(key); return snap('ok') })
    expect(result).toEqual(snap('ok'))
    expect(keys).toEqual(['k1'])
    expect(writer.pending()).toBeUndefined()
  })

  test('network и квитанция вернула состояние: отдаёт его, ничего не помнит', async () => {
    const writer = createWriter(counter())
    const asked: string[] = []
    const current = serviceOf(async (key) => { asked.push(key); return snap('receipt') })
    const result = await writer.write(current, HUNDRED, async () => { throw 'network' })
    expect(result).toEqual(snap('receipt'))
    expect(asked).toEqual(['k1'])
    expect(writer.pending()).toBeUndefined()
  })

  test('network и квитанции нет: network, ключ запомнен, повтор того же действия шлёт k1 и после успеха забывает', async () => {
    const writer = createWriter(counter())
    expect(await rejection(writer.write(noReceipt, HUNDRED, async () => { throw 'network' }))).toBe('network')
    expect(writer.pending()).toEqual({ what: HUNDRED, requestId: 'k1' })

    const keys: string[] = []
    const result = await writer.write(noReceipt, HUNDRED, async (key) => { keys.push(key); return snap('ok') })
    expect(keys).toEqual(['k1'])
    expect(result).toEqual(snap('ok'))
    expect(writer.pending()).toBeUndefined()
  })

  test('network и квитанция падает с network: то же, что без квитанции', async () => {
    const writer = createWriter(counter())
    const failing = serviceOf(async () => { throw 'network' })
    expect(await rejection(writer.write(failing, HUNDRED, async () => { throw 'network' }))).toBe('network')
    expect(writer.pending()).toEqual({ what: HUNDRED, requestId: 'k1' })
  })

  test('network и квитанция падает не строкой (Error): network, ключ запомнен', async () => {
    const writer = createWriter(counter())
    const failing = serviceOf(async () => { throw new Error('boom') })
    expect(await rejection(writer.write(failing, HUNDRED, async () => { throw 'network' }))).toBe('network')
    expect(writer.pending()).toEqual({ what: HUNDRED, requestId: 'k1' })
  })

  test('другое действие после неизвестного исхода получает свежий ключ k2, старый не трогается', async () => {
    const writer = createWriter(counter())
    await rejection(writer.write(noReceipt, HUNDRED, async () => { throw 'network' }))
    const keys: string[] = []
    await writer.write(noReceipt, 'buy:common:20', async (key) => { keys.push(key); return snap('ok') })
    expect(keys).toEqual(['k2'])
    // Контроль: успех другого действия не стирает ключ незавершённой покупки.
    expect(writer.pending()).toEqual({ what: HUNDRED, requestId: 'k1' })
  })

  test('отказ с кодом (limit) на повторе того же действия: отдаёт limit и забывает ключ', async () => {
    const writer = createWriter(counter())
    await rejection(writer.write(noReceipt, HUNDRED, async () => { throw 'network' }))
    expect(writer.pending()?.requestId).toBe('k1')
    const keys: string[] = []
    const error = await rejection(writer.write(noReceipt, HUNDRED, async (key) => { keys.push(key); throw 'limit' }))
    expect(error).toBe('limit')
    expect(keys).toEqual(['k1'])
    expect(writer.pending()).toBeUndefined()
  })

  test('устаревший сервис (live() = false): network, но ключ не запоминается', async () => {
    const writer = createWriter(counter())
    const error = await rejection(writer.write(noReceipt, HUNDRED, async () => { throw 'network' }, () => false))
    expect(error).toBe('network')
    expect(writer.pending()).toBeUndefined()
    // Контроль: следующая запись берёт новый ключ, а не старый.
    const keys: string[] = []
    await writer.write(noReceipt, HUNDRED, async (key) => { keys.push(key); return snap('ok') })
    expect(keys).toEqual(['k2'])
  })

  test('forget() очищает запомненный ключ, следующая запись берёт новый', async () => {
    const writer = createWriter(counter())
    await rejection(writer.write(noReceipt, HUNDRED, async () => { throw 'network' }))
    expect(writer.pending()).toBeDefined()
    writer.forget()
    expect(writer.pending()).toBeUndefined()
    const keys: string[] = []
    await writer.write(noReceipt, HUNDRED, async (key) => { keys.push(key); return snap('ok') })
    expect(keys).toEqual(['k2'])
  })

  test('send падает не строкой (Error): отклонение строкой network, ключ запомнен', async () => {
    const writer = createWriter(counter())
    const error = await rejection(writer.write(noReceipt, HUNDRED, async () => { throw new Error('boom') }))
    expect(error).toBe('network')
    expect(typeof error).toBe('string')
    expect(writer.pending()).toEqual({ what: HUNDRED, requestId: 'k1' })
  })
})
