import { expect, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import postcss from 'postcss'
import { ROOT_CLASSES, keyedCss, splitList, weight, writeOut } from './keyed-css.mjs'

const src = join(import.meta.dir, '..', 'src')
const files = (dir, ext) => readdirSync(dir, { recursive: true }).filter((f) => ext.test(f)).map((f) => join(dir, f))

test('a list with no class on the right is written out by class', () => {
  expect(writeOut(':root:root :is(.btn, .seg)')).toEqual([':root:root .btn', ':root:root .seg'])
  expect(writeOut(':is(.a, .b):hover::before')).toEqual(['.a:hover::before', '.b:hover::before'])
  expect(writeOut(':is(.a, .b):is(:hover, :focus)')).toEqual(['.a:is(:hover, :focus)', '.b:is(:hover, :focus)'])
})

test('a lighter part gets the weight of the heaviest', () => {
  expect(writeOut(':is(.a, .b.c)')).toEqual(['.a.a', '.b.c'])
  expect(writeOut(':is(.a, #b .c)')).toEqual(['.a:not(#_)', '#b .c'])
  expect(writeOut(':is(button, .b i)')).toEqual(['button:not(._)', '.b i'])
})

test('what cannot be made equal stays in :is() and keeps its weight', () => {
  expect(writeOut(':is(button, .btn)')).toEqual(['.btn', ':is(button, .btn)'])
  expect(writeOut(':is(.a, #b)')).toEqual(['#b', ':is(.a, #b)'])
  expect(writeOut('.x :is(.a .b, .c.d)')).toEqual(['.x .c.d', '.x :is(.a .b)'])
})

test('an ancestor that may be the page itself is not written out', () => {
  expect(writeOut(':root:root :is(.menu > button)')).toEqual([':root:root .menu > button'])
  expect(writeOut(':root :is(.m-lite .a)')).toEqual([':root :is(.m-lite .a)'])
  expect(writeOut(':root :is([data-off] .a)')).toEqual([':root :is([data-off] .a)'])
})

test('rules found by class already, and lists only new engines read, are left alone', () => {
  for (const s of ['.x:is(.a, .b)', ':is(.a, .b) .c', ':is(.a:has(i), .b:has(i))', ':where(.a, .b)', '.a > *']) expect(writeOut(s)).toEqual([s])
})

test('commas in quotes and brackets do not split', () => {
  expect(splitList('.a[title="x, y"], .b:not(.c, .d)')).toEqual(['.a[title="x, y"]', '.b:not(.c, .d)'])
  expect(weight('#a .b[c]:not(.d, i)::before')).toEqual([1, 3, 1])
})

test('every rule of the launcher keeps its weight', async () => {
  let n = 0
  for (const f of files(src, /\.css$/)) {
    postcss.parse(readFileSync(f, 'utf8')).walkRules((rule) => {
      if (!rule.selector.includes(':is(')) return
      for (const s of splitList(rule.selector)) for (const out of writeOut(s)) {
        if (out === s) continue
        n++
        expect([out, weight(out)]).toEqual([out, weight(s)])
      }
    })
  }
  expect(n).toBeGreaterThan(300)
})

test('every class put on <html> is known', () => {
  const seen = new Set()
  for (const f of files(src, /\.tsx?$/)) {
    if (/\.test\./.test(f)) continue
    for (const m of readFileSync(f, 'utf8').matchAll(/documentElement\.classList\.(?:add|toggle)\(\s*'([\w-]+)'/g)) seen.add(m[1])
  }
  expect(seen.size).toBeGreaterThan(4)
  expect([...seen].filter((c) => !ROOT_CLASSES.includes(c))).toEqual([])
})

test('the plugin rewrites rules and leaves keyframes alone', () => {
  const css = '@keyframes k{0%{color:red}}:root:root :is(.a,.b){color:red}'
  expect(postcss([keyedCss()]).process(css, { from: undefined }).css).toBe('@keyframes k{0%{color:red}}:root:root .a, :root:root .b{color:red}')
})
