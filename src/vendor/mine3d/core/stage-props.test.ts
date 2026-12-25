import { describe, expect, test } from 'bun:test'
import { Group } from 'three'

// The module draws the glow of its particles while it loads: the test has no page, so it gets a blank canvas.
const g = globalThis as { document?: unknown }
const page = g.document
const brush = { createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {} }
g.document ??= { createElement: () => ({ getContext: () => brush }) }
const { SkinViewEngine } = await import('./scene-loop')
g.document = page

/** The parts of the engine these two methods touch: a real one needs WebGL. */
const engine = () => ({ _props: [] as Group[], playerWrapper: new Group() })
const add = (e: ReturnType<typeof engine>, o: Group) => SkinViewEngine.prototype.addStageProp.call(e as never, o)
const remove = (e: ReturnType<typeof engine>, o: Group) => SkinViewEngine.prototype.removeStageProp.call(e as never, o)

describe('stage props', () => {
  test('the lobby hero lives until the window closes: what was put beside him and taken away is not kept', () => {
    const e = engine()
    const stays = new Group()
    add(e, stays)
    // Every return to the lobby puts the party pads in anew (25.12.2026: two more objects kept on each one).
    for (let visit = 0; visit < 50; visit++) {
      const pads = new Group()
      add(e, pads)
      remove(e, pads)
    }
    expect(e._props).toEqual([stays])
    expect(e.playerWrapper.children).toEqual([stays])
  })

  test('taking away what was never put in changes nothing', () => {
    const e = engine()
    const stays = new Group()
    add(e, stays)
    remove(e, new Group())
    expect(e._props).toEqual([stays])
  })
})
