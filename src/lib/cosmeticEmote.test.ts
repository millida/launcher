import { describe, expect, it } from 'bun:test'
import { Group, Vector3 } from 'three'
import { readAnimations } from './cosmeticAnimation'
import { PlayerObject } from 'skin3d'
import { CosmeticEmote } from './cosmeticEmote'
import { emoteSequence } from './emoteSequence'

/**
 * The fitting room turns the torso about the middle of its group, the game
 * about the neck. However the gap is bridged, the figure has to stay in one
 * piece: the neck of the posed torso sits where the head turns, and its
 * shoulders where the arms turn. When it did not, "Anime: power" showed the
 * head floating off a torso that had slid away from the arms.
 */
function rig(bodyPivotHeight: number) {
  return {
    format_version: '1.12.0',
    'minecraft:geometry': [
      {
        description: { identifier: 'geometry.rig', texture_width: 64, texture_height: 64 },
        bones: [
          { name: 'root', pivot: [0, 0, 0] },
          { name: 'body_orbit', parent: 'root', pivot: [0, 18, 0] },
          { name: 'body', parent: 'body_orbit', pivot: [0, bodyPivotHeight, 0] },
          { name: 'head', parent: 'body', pivot: [0, 24, 0] },
          { name: 'arm_left', parent: 'body', pivot: [5, 22, 0] },
          { name: 'arm_right', parent: 'body', pivot: [-5, 22, 0] },
          { name: 'leg_left', parent: 'root', pivot: [1.9, 12, 0] },
          { name: 'leg_right', parent: 'root', pivot: [-1.9, 12, 0] },
        ],
      },
    ],
  }
}

const CLIP = readAnimations({
  'animation.rig.lean': {
    loop: true,
    animation_length: 2,
    bones: {
      body_orbit: { rotation: { '0': [0, 0, 0], '1': [20, -35, 15], '2': [0, 0, 0] } },
      body: {
        rotation: { '0': [0, 0, 0], '1': [30, 10, -25], '2': [0, 0, 0] },
        position: { '0': [0, 0, 0], '1': [1, -6, 3], '2': [0, 0, 0] },
      },
      arm_left: { rotation: { '0': [0, 0, 0], '1': [-120, 40, 0], '2': [0, 0, 0] } },
    },
  },
})['animation.rig.lean']!

/** Where each part's group stands before any pose, as the viewer builds the figure. */
const REST: Record<string, [number, number, number]> = {
  head: [0, 0, 0],
  body: [0, -6, 0],
  leftArm: [5, -2, 0],
  rightArm: [-5, -2, 0],
  leftLeg: [1.9, -12, -0.1],
  rightLeg: [-1.9, -12, -0.1],
}

function figure() {
  const parent = new Group()
  const skin: Record<string, Group> = {}
  for (const [name, at] of Object.entries(REST)) {
    const part = new Group()
    part.position.set(...at)
    parent.add(part)
    skin[name] = part
  }
  return { parent, skin, position: { y: 0 } }
}

/** Case -> why it is pinned. */
const CASES: [string, number][] = [
  ['the body bone at the neck, where the game turns the torso', 24],
  ['the body bone twelve pixels lower, as 98 of the hundred emotes hang it', 12],
]

describe('an emote keeps the figure in one piece', () => {
  for (const [why, height] of CASES) {
    it(why, () => {
      const emote = new CosmeticEmote(emoteSequence({}, CLIP)!, rig(height))
      const body = figure()
      for (const step of [0.25, 0.5, 0.75, 1, 1.25]) {
        emote.progress = step
        emote.update(body, 0)
        body.parent.updateMatrixWorld(true)
        const torso = body.skin['body']!
        const neck = torso.localToWorld(new Vector3(0, 6, 0))
        const head = body.skin['head']!.position
        expect(
          neck.distanceTo(head),
          `at ${step}s the torso's neck is ${neck.distanceTo(head).toFixed(2)} px from the head: the figure comes apart`,
        ).toBeLessThan(0.05)
        for (const [arm, side] of [['leftArm', 5], ['rightArm', -5]] as const) {
          const shoulder = torso.localToWorld(new Vector3(side, 4, 0))
          const joint = body.skin[arm]!.position
          expect(
            shoulder.distanceTo(joint),
            `at ${step}s the ${arm} hangs ${shoulder.distanceTo(joint).toFixed(2)} px off its shoulder`,
          ).toBeLessThan(0.05)
        }
      }
    })
  }
})

/**
 * Legs hang off the same node the torso does - body_ext under body_orbit - the
 * way 98 of the hundred emotes rig them, so a lean of body_orbit carries the
 * torso and the legs together. The hip has to stay whole for the same reason
 * the neck and shoulders do: the leg's top sits where the torso's bottom sits.
 * The "figure in one piece" cases above pin the neck and the shoulders but not
 * the hip, and a torso that leaned while its legs hung off root would pass them
 * while the lower body tore away below.
 */
const LEGS_UNDER_BODY = {
  format_version: '1.12.0',
  'minecraft:geometry': [
    {
      description: { identifier: 'geometry.rig', texture_width: 64, texture_height: 64 },
      bones: [
        { name: 'root', pivot: [0, 0, 0] },
        { name: 'body_orbit', parent: 'root', pivot: [0, 18, 0] },
        { name: 'body_ext', parent: 'body_orbit', pivot: [0, 12, 0] },
        { name: 'body', parent: 'body_ext', pivot: [0, 12, 0] },
        { name: 'head', parent: 'body', pivot: [0, 24, 0] },
        { name: 'arm_left', parent: 'body', pivot: [5, 22, 0] },
        { name: 'arm_right', parent: 'body', pivot: [-5, 22, 0] },
        { name: 'legs', parent: 'body_ext', pivot: [0, 12, 0] },
        { name: 'leg_left', parent: 'legs', pivot: [1.9, 12, 0] },
        { name: 'leg_right', parent: 'legs', pivot: [-1.9, 12, 0] },
      ],
    },
  ],
}

const LEAN = readAnimations({
  'animation.rig.lean': {
    loop: true,
    animation_length: 2,
    bones: {
      body_orbit: { rotation: { '0': [0, 0, 0], '1': [25, -30, 18], '2': [0, 0, 0] } },
      leg_left: { rotation: { '0': [0, 0, 0], '1': [-35, 0, 0], '2': [0, 0, 0] } },
      leg_right: { rotation: { '0': [0, 0, 0], '1': [30, 0, 0], '2': [0, 0, 0] } },
    },
  },
})['animation.rig.lean']!

describe('an emote keeps the legs on the hips', () => {
  it('the top of each leg stays under the torso through a body lean', () => {
    const emote = new CosmeticEmote(emoteSequence({}, LEAN)!, LEGS_UNDER_BODY)
    const body = figure()
    // The rest hip already sits 0.1 px behind the torso (the leg's own z), so
    // the lean may not add more than a hair to that on top of it.
    for (const step of [0.25, 0.5, 0.75, 1, 1.25]) {
      emote.progress = step
      emote.update(body, 0)
      body.parent.updateMatrixWorld(true)
      const torso = body.skin['body']!
      for (const [leg, side] of [['leftLeg', 1.9], ['rightLeg', -1.9]] as const) {
        const hip = torso.localToWorld(new Vector3(side, -6, 0))
        const joint = body.skin[leg]!.getWorldPosition(new Vector3())
        expect(
          hip.distanceTo(joint),
          `at ${step}s the ${leg} hangs ${hip.distanceTo(joint).toFixed(2)} px off the hip: the lower body tears away`,
        ).toBeLessThan(0.15)
      }
    }
  })
})

/**
 * The vanilla cape hangs beside the skin group, eight pixels above the torso's
 * frame, and an emote carries it with the torso. Carried in the wrong frame, it
 * came off the back by twice that offset times the sine of half the turn: in 85
 * of the hundred catalogue emotes more than a pixel, a full 16 in a flip.
 *
 * pose of the torso -> the top of the cape stays on the top of the back
 */
const CAPE_CASES: [string, Record<string, unknown>][] = [
  ['a bow forward, as in most idle emotes', { rotation: { '0': [70, 0, 0] } }],
  ['a lean to the side, as in the dances', { rotation: { '0': [0, 20, -45] } }],
  ['upside down, as in a flip, where the gap was the largest', { rotation: { '0': [180, 0, 0] } }],
  ['a step with a turn, shift and turn together', { rotation: { '0': [30, -35, 15] }, position: { '0': [1, -6, 3] } }],
]

describe('an emote keeps the cape on the back', () => {
  for (const [why, body] of CAPE_CASES) {
    it(why, () => {
      const clip = readAnimations({
        'animation.rig.cape': { loop: true, animation_length: 1, bones: { body } },
      })['animation.rig.cape']!
      const emote = new CosmeticEmote(emoteSequence({}, clip)!, rig(24))
      const player = new PlayerObject()
      emote.update(player, 0.5)
      player.updateMatrixWorld(true)
      const top = player.cape.localToWorld(new Vector3(0, 0, 0))
      const back = player.skin.body.localToWorld(new Vector3(0, 6, -2))
      expect(
        top.distanceTo(back),
        `the cape hangs ${top.distanceTo(back).toFixed(2)} px off the back: it is carried in the frame of the player, not of the skin`,
      ).toBeLessThan(0.01)
    })
  }
})

/**
 * A solo emote without a skeleton must turn its parts the way the same clip does with one. The fix for
 * paired clips (their own axes, see duoPreview.ts) once reversed every clip, and solo emotes bent inside out.
 */
describe('an emote without a skeleton turns its parts like the same emote with one', () => {
  const clip = readAnimations({
    'animation.rig.reach': {
      loop: true,
      animation_length: 2,
      bones: {
        arm_right: { rotation: { '0': [0, 0, 0], '1': [-80, 0, 20], '2': [0, 0, 0] } },
        arm_left: { rotation: { '0': [0, 0, 0], '1': [-30, 0, -40], '2': [0, 0, 0] } },
        head: { rotation: { '0': [0, 0, 0], '1': [25, 30, 0], '2': [0, 0, 0] } },
      },
    },
  })
  const sequence = emoteSequence(clip, clip['animation.rig.reach']!)!
  const pose = (geometry?: unknown) => {
    const emote = new CosmeticEmote(sequence, geometry)
    emote.paused = true
    emote.progress = 1
    const f = figure()
    emote.update(f, 0)
    return f
  }
  const down = (part: Group) => new Vector3(0, -1, 0).applyEuler(part.rotation)
  const front = (part: Group) => new Vector3(0, 0, 1).applyEuler(part.rotation)

  it('arms and head point the same way', () => {
    const skeleton = pose(rig(24))
    const plain = pose()
    for (const [part, at] of [['rightArm', down], ['leftArm', down], ['head', front]] as const) {
      const a = at(skeleton.skin[part]!)
      const b = at(plain.skin[part]!)
      expect(a.angleTo(b), `${part} goes the other way without a skeleton`).toBeLessThan(0.2)
    }
  })
})
