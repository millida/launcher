import { expect, test } from 'bun:test'
import { BoxGeometry } from 'three'
import { heightAt, piecesOf, plan, Pour, settled } from './pour'

let seed = 7
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

test('пять осколков — пять монет, большая сумма — горсть с потолком', () => {
  expect([1, 5, 8].map(piecesOf)).toEqual([1, 5, 8])
  expect(piecesOf(40)).toBeGreaterThan(12)
  expect(piecesOf(100000)).toBe(46)
})
test('всё лежит быстрее двух секунд, и монеты не под героем', () => {
  for (const n of [1, 5, 20, 46]) {
    const list = plan(n, 0.5, random)
    expect(list.length).toBe(n)
    expect(settled(list)).toBeLessThan(2.4)
    for (const p of list) expect(Math.hypot(p.x / 1.25, (p.z - 0.15) / 0.8)).toBeGreaterThan(0.5)
  }
})
test('падает, подскакивает и остаётся лежать; под землю не уходит', () => {
  const p = plan(1, 0.5, random)[0]!
  let low = 9
  for (let t = 0; t < 4; t += 0.01) low = Math.min(low, heightAt(p, t))
  expect(low).toBeGreaterThanOrEqual(0)
  expect(heightAt(p, 0)).toBeCloseTo(p.from - p.rest)
  expect(heightAt(p, 3.5)).toBe(0)
})
test('каждая монета звенит один раз, а без звона горсть просто сыплется', () => {
  for (const loud of [true, false]) {
    const p = new Pour(new BoxGeometry(), 12, 0.5, -1.5, random), rung: number[] = []
    if (loud) p.onLand = (n) => rung.push(n)
    p.start()
    for (let t = 0; t < 4; t += 1 / 60) p.update(1 / 60)
    expect(rung).toEqual(loud ? Array.from({ length: piecesOf(12) }, (_, i) => i) : [])
    p.dispose()
  }
})
