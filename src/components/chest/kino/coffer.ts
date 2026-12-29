import { CanvasTexture, Group, Mesh, MeshLambertMaterial, MeshStandardMaterial, NearestFilter, type Material, type Texture } from 'three'
import { buildBbRig, type BbRig } from '../../daily/bbModel'
import { themeModel } from '../../daily/chestModels'
import type { Theme } from '../../daily/chestThemes'
import { Cracks } from '../fx/cracks'
import { withRim } from './stage'

/** Где золото, там металл: блик и отражение неба; лак и камень остаются гладкими, но не зеркальными. */
function metalOf(map: Texture): Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 4
  const t = new CanvasTexture(c)
  t.magFilter = t.minFilter = NearestFilter
  t.generateMipmaps = false
  const read = () => {
    const img = map.image as HTMLImageElement | HTMLCanvasElement | undefined
    if (!img || !img.width) return void setTimeout(read, 20)
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height)
    for (let i = 0; i < d.data.length; i += 4) {
      const [r, gr, b] = [d.data[i]!, d.data[i + 1]!, d.data[i + 2]!]
      const gold = r > 90 && gr > r * 0.52 && b < gr * 0.86
      d.data[i] = 255
      d.data[i + 1] = gold ? 70 + (255 - r) * 0.3 : 92
      d.data[i + 2] = gold ? 170 : 20
    }
    g.putImageData(d, 0, 0)
    t.dispose()
    t.needsUpdate = true
  }
  read()
  return t
}

/** Сундук сцены: та же модель, что в магазине, но материал отвечает на свет. */
export class Coffer {
  readonly root = new Group()
  readonly rig: BbRig
  readonly cracks: Cracks
  readonly mats: MeshStandardMaterial[] = []
  constructor(theme: Theme) {
    this.rig = buildBbRig(themeModel(theme)!.model, undefined, { merge: true })
    const done = new Map<Material, MeshStandardMaterial>()
    this.rig.root.traverse((n) => {
      const m = n as Mesh
      if (!m.isMesh) return
      m.castShadow = m.receiveShadow = true
      m.frustumCulled = false
      const swap = (x: Material) => {
        let s = done.get(x)
        if (!s) {
          const l = x as MeshLambertMaterial
          const orm = metalOf(l.map!)
          s = new MeshStandardMaterial({ map: l.map, alphaTest: 0.5, emissive: l.emissiveMap ? 0xffffff : 0, emissiveMap: l.emissiveMap, emissiveIntensity: 1.6, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, envMapIntensity: 1.5 })
          done.set(x, s)
          this.mats.push(s)
        }
        return s
      }
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material)
    })
    this.cracks = new Cracks(this.rig.root)
    this.mats.forEach((m) => withRim(m, 0.8))
    this.rig.root.rotation.y = Math.PI
    this.root.add(this.rig.root)
    this.root.scale.setScalar(1 / 16)
  }
  pose(lid: number, jitter: number, t: number) {
    this.rig.pose(null, 0)
    if (this.rig.lid) this.rig.lid.rotation.x += lid
    this.rig.root.position.set(Math.sin(t * 97) * jitter, Math.abs(Math.sin(t * 61)) * jitter * 0.5, Math.cos(t * 83) * jitter)
    this.cracks.update(t * 1000, 0, 0)
  }
}
