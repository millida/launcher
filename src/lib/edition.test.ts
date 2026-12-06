import { describe, expect, test } from 'bun:test'
import { editionOf, type Edition } from './edition'

describe('the remembered edition of the play hub', () => {
  const cases: Array<[string | null, boolean, Edition, string]> = [
    ['bedrock', true, 'bedrock', 'Windows keeps the Bedrock choice between starts'],
    ['java', true, 'java', 'Windows keeps the Java choice'],
    ['bedrock', false, 'java', 'macOS and Linux have no Bedrock, whatever was stored'],
    [null, true, 'java', 'nothing stored: Java by default'],
    ['', true, 'java', 'an empty value is Java'],
    ['xbox', true, 'java', 'an unknown value falls back to Java'],
    ['BEDROCK', true, 'java', 'only the exact value the switch writes counts'],
  ]
  for (const [raw, windows, want, why] of cases)
    test(why, () => {
      expect(editionOf(raw, windows), why).toBe(want)
    })
})
