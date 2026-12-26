import { describe, expect, test } from 'bun:test'
import { motdLines, motdText } from './motd'

describe('motd', () => {
  test('hex-цвет и жирный', () => {
    const l = motdLines('§x§f§f§6§9§3§d§lMI§x§0§0§a§2§f§fNE')
    expect(l).toEqual([[{ text: 'MI', color: '#ff693d', bold: true }, { text: 'NE', color: '#00a2ff', bold: false }]])
  })
  test('две строки, классические цвета, сброс', () => {
    const l = motdLines(' §9§lRPM ROLEPLAY §f- проект   \n§a● §7Вселенная.')
    expect(l.length).toBe(2)
    expect(l[0]![0]).toEqual({ text: 'RPM ROLEPLAY ', color: '#5555ff', bold: true })
    expect(motdText(' §9§lRPM ROLEPLAY §f- проект   \n§a● §7Вселенная.')).toBe('RPM ROLEPLAY - проект ● Вселенная.')
  })
  test('пустой и пробельный MOTD — ничего', () => {
    expect(motdLines('   §r  ')).toEqual([])
    expect(motdText(undefined)).toBe('')
  })
})
