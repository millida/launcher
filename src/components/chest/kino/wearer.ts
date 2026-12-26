import {CanvasTexture, Color, Group, type Material, Matrix3, Matrix4, Mesh, type MeshLambertMaterial, type Object3D, Quaternion, ShaderChunk, Vector3} from 'three'
import { DARK_EDGE } from '../../../lib/darkMaterial'
import { loadCosmeticCatalog } from '../../../lib/gameProfile'
import type { ItemRef } from '../../../lib/rubies'
import { fromPicture, loadWorn, type Worn, type Item3D } from '../fx/item3d'
import { rim } from './rim'

const UP = new Vector3(0, 1, 0)
/** Герой в вещи: настоящая модель каталога, но с контровым светом и живым взмахом. */
export class Star {
  readonly root = new Group()
  readonly u = { uFlap: { value: 0 }, uFrame: { value: new Matrix3() }, uOpen: { value: 1 }, uMid: { value: new Vector3() }, uGain: { value: 1 }, uSheen: { value: -9 }, uThru: { value: 0 }, uThruC: { value: new Color('#ffb070') }, uSmolder: { value: 0 }, uEmber: { value: 1 }, uDrape: { value: 0 } }
  worn: Worn | null = null
  constructor(readonly tall = 2.4) {}
  private slot = ''
  /** Вещь ещё в пути: сцена тянет время перед развязкой. */
  late = false
  /**
   * Сначала запасной герой из самой сборки, потом настоящая вещь — до трёх попыток. Не доехала — герой держит над головой
   * её картинку: кадр после взрыва пустым не бывает. `paint` — новая картинка на ту же развёртку, пока её нет в каталоге.
   */
  async load(code: string, slot: string, paint?: string): Promise<boolean> {
    // Только dev: примерить другую вещь, `?item=КОД`.
    if (import.meta.env.DEV) code = new URLSearchParams(location.search).get('item') ?? code
    this.late = true
    this.slot = slot
    // Запасной — тоже сам игрок (владелец 26.12.2026: «почему какой-то типок, а не мой скин»); гость — только если скина нет.
    let spare: Worn | null = null, done = false
    const spared = import('../fx/hero').then((m) => m.bareHero(true)).catch(() => null).then((w) => {
      if (done) return w?.item.dispose()
      spare = w
      if (w) this.dress(w)
    })
    const cat = await loadCosmeticCatalog().catch(() => ({ items: [] }))
    const hit = cat.items.find((i) => i.id === code) ?? cat.items.find((i) => i.id.startsWith(code + '~'))
    const ref = { code, name: hit?.name ?? code, slot: hit?.slot ?? slot, rarity: 'MYTHIC', preview: hit?.preview ?? null } as ItemRef
    // Картинку просим, только когда модель не пришла с первого раза: лепить её из кубиков — лишняя десятая секунды.
    const fallback = () => {
      // Пока видеокарта собирает шейдеры, поток занят, и срок ожидания картинки сгорает зря: пробуем ещё.
      const picture = async () => (await fromPicture(ref)) ?? (await new Promise((ok) => setTimeout(ok, 1200)), await fromPicture(ref))
      void Promise.all([picture(), spared]).then(([pic]) => {
        if (!pic || !spare || this.worn !== spare) return pic?.dispose()
        this.lift(spare, pic)
      }, () => {})
    }
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((ok) => setTimeout(ok, 300 * 3 ** i))
      const w = await loadWorn(ref, 9000, true)
      if (!w) {
        if (!i) fallback()
        continue
      }
      done = true
      w.wear(true)
      this.root.clear()
      ;(spare as Worn | null)?.item.dispose()
      if (paint) await this.repaint(w, paint)
      this.dress(w)
      this.late = this.held = false
      return true
    }
    this.late = false
    return false
  }
  /** Свой герой без вещи: играет в ролике, пока вещь в пути. */
  async bare(ms?: number): Promise<void> {
    const hero = await import('../fx/hero').then((m) => m.bareHero(true, ms)).catch(() => null)
    if (hero) this.dress(hero)
  }
  /** Выпали одни монеты: свой герой без вещи держит их над головой. */
  async coins(src: string): Promise<void> {
    const hero = await import('../fx/hero').then((m) => m.bareHero(true)).catch(() => null)
    if (!hero) return
    this.dress(hero)
    const pic = await fromPicture({ preview: src } as ItemRef).catch(() => null)
    if (pic) this.lift(hero, pic)
  }
  /** Герой ниже и меньше: предмет над руками целиком в кадре. */
  private lift(hero: Worn, pic: Item3D) {
    hero.item.root.scale.setScalar(this.tall * 0.66)
    hero.item.root.position.y = -this.tall * 0.17
    pic.root.scale.setScalar(this.tall * 0.42)
    pic.root.position.set(0, this.tall * 0.43, this.tall * 0.05)
    pic.cells.dim.value = 1.9
    this.root.add(pic.root)
    this.held = true
  }
  /** Поза и свет вещи — через эти два рычага: запись запоминает их, плеер повторяет. */
  armsAt = 0
  litAt = 0
  pose(arms: number, lit: number) {
    this.armsAt = arms
    this.litAt = lit
    this.u.uEmber.value = lit > 0 ? 0.12 : 0.8
    if (!this.worn) return
    this.worn.item.cells.lit.value = lit
    this.worn.arms(this.held ? 1 : arms)
  }
  private waited = 0
  /** Развязка близко, а вещи ещё нет: сцена тянет время, но не дольше четырёх секунд. */
  stall(dt: number): boolean {
    return this.late && (this.waited += dt) < 4
  }
  /** Вещи нет, есть её картинка над головой: руки остаются поднятыми. */
  held = false
  private async repaint(w: Worn, paint: string) {
    const load = async (src: string) => {
      const img = new Image()
      img.src = src
      return img.decode().then(() => img, () => null)
    }
    const img = await load(paint)
    if (!img) return
    const glow = await load(paint.replace('.png', '.glow.png'))
    w.item.root.traverse((n) => {
      for (const x of [(n as Mesh).material].flat() as (MeshLambertMaterial | undefined)[]) {
        const old = x?.map?.image as { width: number; height: number } | undefined
        if (!old || old.width !== img.width || old.height !== img.height || old.height === old.width) continue
        x!.map!.image = img
        x!.map!.needsUpdate = true
        if (glow) {
          // Сила свечения — в прозрачности: цвет × прозрачность.
          const c = document.createElement('canvas')
          c.width = glow.width
          c.height = glow.height
          const g = c.getContext('2d')!
          g.fillRect(0, 0, c.width, c.height)
          g.drawImage(glow, 0, 0)
          // Своя текстура, а не копия: у копии общая картинка с рисунком крыла, и свечение затёрло бы его.
          const t = new CanvasTexture(c)
          const m = x!.map!
          t.magFilter = m.magFilter
          t.minFilter = m.minFilter
          t.generateMipmaps = m.generateMipmaps
          t.flipY = m.flipY
          t.colorSpace = m.colorSpace
          x!.emissiveMap = t
          x!.emissive.set(0xffffff)
          x!.emissiveIntensity = 1
        }
      }
    })
  }
  /**
   * Каталог осветляет тёмную вещь и обводит её каймой, когда доедет картинка, — для карточки магазина на тёмном фоне.
   * Здесь свет ставит сцена: возвращаем свой материал, кайму снимаем (она не умеет махать вместе с крылом).
   */
  private hold: (() => void)[] = []
  private keep() {
    for (const f of this.hold) f()
    const rim_: Object3D[] = []
    this.worn?.item.root.traverse((n) => void (n.name === DARK_EDGE && rim_.push(n)))
    for (const n of rim_) n.removeFromParent()
  }
  private dress(w: Worn) {
    this.hold = []
    this.worn = w
    w.arms(0)
    w.item.root.scale.setScalar(this.tall)
    w.item.root.rotation.y = w.item.yaw * 0.3
    const seen = new Set<Material>()
    w.item.root.traverse((n) => {
      const m = n as Mesh
      if (!m.isMesh || n.userData.aura) return
      m.frustumCulled = false
      for (const x of (Array.isArray(m.material) ? m.material : [m.material]) as MeshLambertMaterial[]) {
        if (seen.has(x)) continue
        seen.add(x)
        const was = x.onBeforeCompile, body = !!x.userData.body
        const mine: typeof x.onBeforeCompile = (s, gl) => {
          was.call(x, s, gl)
          Object.assign(s.uniforms, this.u, rim)
          // Точка на самом ребре берёт рисунок из своей грани: иначе при сглаживании вокруг крыла висит пунктир.
          for (const k of ['vertexShader', 'fragmentShader'] as const) {
            const name = k === 'vertexShader' ? 'uv_pars_vertex' : 'uv_pars_fragment'
            s[k] = s[k].replace(`#include <${name}>`, ShaderChunk[name].replace(/varying vec2 (v\w*Uv)/g, 'centroid varying vec2 $1'))
          }
          // Взмах: всё, что шире плеч, гнётся вокруг спины; дальше от тела — сильнее.
          s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uFlap, uOpen, uDrape; uniform vec3 uMid; uniform mat3 uFrame;\nvarying vec3 vStar;').replace(
            '#include <project_vertex>',
            `vec4 wp = modelMatrix * vec4(transformed, 1.); vec3 rl = uFrame * (wp.xyz - uMid);${body ? '' : `if (uOpen < .999 || uOpen > 1.001) { float sd = abs(rl.x), nr = min(sd, ${(this.tall * 0.1).toFixed(3)}); rl.x = sign(rl.x) * (nr + (sd - nr) * uOpen); rl.z += (sd - nr) * (uOpen < 1. ? (uOpen - 1.) * .55 : (uOpen - 1.) * .9); rl *= mix(.02, 1., clamp(uOpen * 2.5, 0., 1.)); rl.y *= max(1., uOpen); }`} if (${body ? 'false' : 'uDrape != 0.'}) { float dk = clamp((${(this.tall * 0.09).toFixed(3)} - rl.y) / ${(this.tall * 0.5).toFixed(3)}, 0., 1.4); rl.z -= dk * uDrape; rl.y += dk * uDrape * .28; } float far = max(0., abs(rl.x) - ${(this.tall * 0.22).toFixed(3)});
float an = uFlap * smoothstep(0., ${(this.tall * 0.9).toFixed(3)}, far) * sign(rl.x); float ca = cos(an), sa = sin(an); float rx = rl.x - sign(rl.x) * ${(this.tall * 0.22).toFixed(3)};
if (far > 0.) { rl = vec3(rx * ca - rl.y * sa * .25 + sign(rl.x) * ${(this.tall * 0.22).toFixed(3)}, rl.y + abs(rx) * sin(abs(an)) * sign(uFlap), rl.z - far * abs(sa) * .35); }
vStar = rl; rl = rl * uFrame; vec4 mvPosition = viewMatrix * vec4(rl + uMid, 1.); gl_Position = projectionMatrix * mvPosition;`,
          )
          s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRimC, uRimD; uniform float uRimK, uGain, uSheen, uThru, uSmolder, uEmber; uniform vec3 uThruC;\nvarying vec3 vStar;').replace(
            '#include <opaque_fragment>',
            `float starEdge = 0.; { vec3 V = normalize(vViewPosition); vec3 L = normalize((viewMatrix * vec4(uRimD, 0.)).xyz); float f = pow(1. - clamp(dot(normal, V), 0., 1.), 2.); float b = clamp(dot(normal, L) * .7 + .4, 0., 1.); outgoingLight = outgoingLight * uGain + uRimC * (.2 + diffuseColor.rgb * 1.5) * (f * 1.8 + .14) * b * b * uRimK; float sh = exp(-pow((abs(vStar.x) + vStar.y * .4 - uSheen) * 3.4, 2.)); 
// Перепонка на просвет: свет сзади проходит через светлое и не проходит через жилы; у кромки крыло тлеет.
float wing = smoothstep(${(0.26).toFixed(2)}, .5, abs(vStar.x) / ${this.tall.toFixed(2)}); float lum = dot(diffuseColor.rgb, vec3(.3, .6, .1)); starEdge = smoothstep(.2, .7, lum) * wing; outgoingLight += (diffuseColor.rgb * 1.5 + .03) * sh * 1.5 * (.12 + .88 * wing); outgoingLight += uThruC * smoothstep(.12, .7, lum) * wing * uThru; outgoingLight += uThruC * pow(1. - clamp(lum * 1.6, 0., 1.), 3.) * wing * uSmolder; }
#include <opaque_fragment>`,
          )
          // Светлая кромка тлеет и на силуэте: крылья видно раньше, чем их зажгут.
          s.fragmentShader = s.fragmentShader.replace('gl_FragColor.rgb *= uDim;', 'gl_FragColor.rgb *= uDim; gl_FragColor.rgb += (uThruC * .8 + .1) * starEdge * uEmber;')
        }
        const key = () => (body ? 'star-body' : 'star')
        this.hold.push(() => {
          if (x.onBeforeCompile === mine) return
          x.onBeforeCompile = mine
          x.customProgramCacheKey = key
          x.needsUpdate = true
        })
      }
    })
    this.root.add(w.item.root)
  }
  private readonly turn = new Quaternion()
  private readonly spin = new Matrix4()
  private readonly rise = new Vector3()
  /** Плащ живёт сам: порывы приподнимают его за спиной. */
  private blown = 0
  private seen = 0
  update(dt: number) {
    if (this.slot === 'CAPE') {
      this.blown += dt
      const t = this.blown
      this.u.uDrape.value = this.tall * (0.155 + 0.05 * Math.sin(t * 2.1) + 0.035 * Math.sin(t * 4.3 + 1) + 0.015 * Math.sin(t * 9.1))
      // Плащ продают со спины: герой стоит вполоборота и смотрит на зрителя через плечо.
      this.seen = this.litAt > 0 ? this.seen + dt : 0
      const turn = Math.atan2(Math.sin(this.root.rotation.y), Math.cos(this.root.rotation.y)), k = Math.min(1, Math.max(0, (this.seen - 1.2) / 0.55))
      this.worn?.look?.(Math.max(-1.35, Math.min(1.35, -turn)) * k * k * (3 - 2 * k))
    }
    this.worn?.item.tick?.(dt * 1000)
    this.keep()
    // Взмах и раскрытие считаются в осях самого героя: в полёте он лежит, а не стоит.
    const q = this.turn.setFromAxisAngle(UP, this.worn?.item.root.rotation.y ?? 0).premultiply(this.root.quaternion)
    this.u.uFrame.value.setFromMatrix4(this.spin.makeRotationFromQuaternion(q)).transpose()
    this.root.getWorldPosition(this.u.uMid.value)
    this.u.uMid.value.add(this.rise.set(0, this.tall * 0.18, 0).applyQuaternion(this.root.quaternion))
  }
}
