import { describe, expect, test } from 'bun:test'
import { msErrorFor } from './msErrors'

const CORE_TEXTS: Array<[string, string, string]> = [
  ['На этом аккаунте Microsoft нет Minecraft Java Edition. Game Pass: активируй Minecraft в приложении Xbox, затем создай профиль на minecraft.net', 'no-licence', 'нет лицензии'],
  ['нет лицензии Minecraft Java', 'no-licence', 'старый текст из телеметрии'],
  ['На аккаунте нет профиля Java: создай ник на minecraft.net (раздел «Профиль») и повтори вход', 'no-java-profile', 'игра есть, ника нет'],
  ['У этого аккаунта Microsoft нет профиля Xbox. Зайди на minecraft.net этим аккаунтом, создай профиль и повтори', 'no-xbox-profile', 'XErr 2148916233'],
  ['Детский аккаунт Microsoft: взрослый должен добавить его в семью на account.microsoft.com/family и разрешить онлайн-игру', 'child', 'XErr 2148916238'],
  ['Аккаунту нужна проверка возраста на xbox.com, после неё повтори вход', 'age', 'XErr 2148916236'],
  ['Xbox недоступен в стране этого аккаунта', 'region', 'XErr 2148916235'],
  ['Время вышло — начни вход заново.', 'timeout', 'код устройства истёк'],
  ['нет связи (operation timed out)', 'timeout', 'обрыв сети'],
  ['Серверы Minecraft сейчас недоступны (HTTP 503) — повтори позже', 'timeout', 'Mojang недоступен'],
]

describe('текст отказа входа Microsoft -> что сказать игроку', () => {
  for (const [text, id, why] of CORE_TEXTS)
    test(why, () => {
      expect(msErrorFor(text)?.id).toBe(id as never)
    })

  test('каждый случай: заголовок до шести слов, строка и хотя бы одно действие', () => {
    for (const [text] of CORE_TEXTS) {
      const e = msErrorFor(text)!
      expect(e.title.split(/\s+/).length).toBeLessThanOrEqual(6)
      expect(e.line.length).toBeGreaterThan(0)
      expect(Number(!!e.fix) + Number(e.offline) + Number(e.retry)).toBeGreaterThanOrEqual(1)
    }
  })

  test('без лицензии — офлайн и покупка, без ссылки-починки; таймаут — только «Повторить»', () => {
    const lic = msErrorFor('нет лицензии Minecraft Java')!
    expect(lic.offline).toBe(true)
    expect(lic.fix).toBeNull()
    const to = msErrorFor('нет связи')!
    expect(to.retry).toBe(true)
    expect(to.offline).toBe(false)
  })

  test('профиль Xbox ведёт на xbox.com, детский — в семью Microsoft', () => {
    expect(msErrorFor('У этого аккаунта Microsoft нет профиля Xbox. x')!.fix?.url).toContain('xbox.com')
    expect(msErrorFor('Детский аккаунт Microsoft: x')!.fix?.url).toBe('https://account.microsoft.com/family')
  })

  test('незнакомый текст не подменяется', () => {
    expect(msErrorFor('Что-то совсем новое')).toBeNull()
  })
})
