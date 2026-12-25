import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const source = (file: string) => readFileSync(join(import.meta.dir, '../..', file), 'utf8')

test('the code field stands in every window where rubies and PLUS are paid, and the payment waits for it', () => {
  const kit = source('components/shop/ShopKit.tsx')
  const pack = kit.slice(kit.indexOf('const doPack ='), kit.indexOf('/** Мастерская'))
  expect(pack, 'ruby pack: field').toContain('<PackCodeField')
  expect(pack.indexOf('await beforePayment()'), 'ruby pack: the author is bound first').toBeGreaterThan(-1)
  expect(pack.indexOf('await beforePayment()')).toBeLessThan(pack.indexOf('payPack('))
  expect(pack.indexOf('await beforePayment()')).toBeLessThan(pack.indexOf('buyPack('))

  const item = kit.slice(0, kit.indexOf('const doPack ='))
  expect(item, 'an item paid with money: field').toContain('extra: sum && !held ? <AuthorCodeField /> : undefined')
  expect(item.indexOf('await beforePayment()')).toBeLessThan(item.indexOf('await payItem('))
  expect(item.indexOf('await beforePayment()')).toBeGreaterThan(-1)

  const chest = kit.slice(kit.indexOf('const doCaseGap ='), kit.indexOf('const doOpenCase ='))
  expect(chest, 'a chest paid with money: field').toContain('<AuthorCodeField />')
  expect(chest.indexOf('await beforePayment()')).toBeGreaterThan(-1)
  expect(chest.indexOf('await beforePayment()')).toBeLessThan(chest.indexOf('await payGap('))

  const set = kit.slice(kit.indexOf('const doBuySet ='), kit.indexOf('const settleSet ='))
  expect(set, 'a set paid with money: field').toContain('<AuthorCodeField />')
  expect(set.indexOf('await beforePayment()')).toBeGreaterThan(-1)
  expect(set.indexOf('await beforePayment()')).toBeLessThan(set.indexOf('await payGap('))
  expect(set.indexOf('await beforePayment()')).toBeLessThan(set.indexOf('await payPack('))

  const window = source('components/shop/Cases.tsx')
  expect(window, 'the chest window that pays at once: field').toContain('<AuthorCodeField />')
  expect(window).toContain("beforePayment().then(() => (setBinding(false), onOpen('one', 'pay')))")

  const plus = source('components/plus/TermStep.tsx')
  expect(plus, 'PLUS: field').toContain('<AuthorCodeField')
  expect(plus.indexOf('await beforePayment()')).toBeGreaterThan(-1)
  expect(plus.indexOf('await beforePayment()')).toBeLessThan(plus.indexOf('renewFromWallet()\n'))
  expect(plus.indexOf('await beforePayment()')).toBeLessThan(plus.indexOf('.startPlus('))
})
