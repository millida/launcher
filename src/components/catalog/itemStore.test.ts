import { describe, expect, it } from 'bun:test'
import { setEntryItem, takeEntryItem } from './itemStore'
import { itemCard } from './site'

const pack = () => ({ kind: 'card' as const, section: 'modpacks', card: itemCard('create-above-and-beyond', 'modpacks', { sourceUrl: null, title: 'Create: Above and Beyond' }) })

describe('entry item', () => {
  it('waits for its own section and is handed out once', () => {
    setEntryItem(pack())
    expect(takeEntryItem('mods')).toBeNull()
    expect(takeEntryItem('modpacks')?.card.title).toBe('Create: Above and Beyond')
    expect(takeEntryItem('modpacks')).toBeNull()
  })
})
