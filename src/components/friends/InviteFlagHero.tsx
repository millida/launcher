import { useEffect, useRef, useState } from 'react'
import { hasMillidaAccount } from '../../lib/api'
import { makeInviteFlag, type FlagFriend, type FlagMaterial } from '../../lib/inviteFlag'
import { loadLookSkin } from '../../lib/lobbySkin'
import { outfitShot, type OutfitShot } from '../../lib/outfitShotLazy'
import { useSnug } from '../../lib/snugArt'
import './invite-flag.css'

/** The shot has wide margins for wings; the hero with the flag is stretched to the box. */
const ZOOM = 3
const ASPECT = 1

/**
 * The player's own hero from behind with the invite flag, the faces of the invited friends on the cloth: what the
 * reward looks like before the mod can draw it in the game. `fallback` stays until the shot is ready and where 3D is off.
 */
export function InviteFlagHero({ nick, material, friends, fallback = null }: { nick: string; material: FlagMaterial; friends: readonly FlagFriend[]; fallback?: React.ReactNode }) {
  const box = useRef<HTMLSpanElement>(null)
  const [shot, setShot] = useState<OutfitShot | null>(null)
  const [snug, fit] = useSnug(ZOOM)
  const key = material + '|' + friends.map((f) => (f.counted ? '+' : '-') + (f.nickname ?? '')).join('|')
  useEffect(() => {
    let alive = true
    void Promise.all([loadLookSkin(nick, hasMillidaAccount()), makeInviteFlag(material, friends)])
      .then(([look, code]) => (alive ? outfitShot(look.skin, look.slim, [code], 'wide', ASPECT, box.current) : null))
      .then((s) => alive && s && setShot(s), () => {})
    return () => {
      alive = false
    }
  }, [nick, key])
  return (
    <span className="ifh" ref={box}>
      {shot ? <img src={shot.url} alt="" draggable={false} style={snug ?? { opacity: 0 }} onLoad={fit} /> : fallback}
    </span>
  )
}
