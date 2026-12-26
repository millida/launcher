import {
  AddEquation, BoxGeometry, CustomBlending, DataTexture, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, NearestFilter,
  OneFactor, PlaneGeometry, Quaternion, RGBAFormat, ShaderMaterial, Vector3, ZeroFactor,
} from 'three'
import { BLOCKS, Frame, chance } from './blocks'
import { BLOCK, type Scene } from './steps'

/**
 * Портал позади героя: рамка из чёрного камня, живая плёнка (её высота — ход загрузки), отсвет на полу, пыль ударов и
 * искры, которые он тянет к себе. Рисунки свои, посчитаны здесь; картинок не грузим. Свет ложится на камень, пол и
 * героя, фон лобби не красит (владелец 26.12.2026). Ламп в сцене не прибавляется — шейдеры героя остаются прежними.
 */

const TEX = 16
/** Середина проёма над порогом. */
const MID = BLOCK * 2.5
const OPEN_W = BLOCK * 2
const OPEN_H = BLOCK * 3

/** Почти чёрный камень с фиолетовыми сколами; в четвёртом канале — светящиеся слёзы второго рисунка. */
function stone(): DataTexture {
  const px = new Uint8Array(TEX * 2 * TEX * 4)
  const INK = [[7, 5, 12], [13, 9, 21], [21, 14, 34], [35, 23, 58], [66, 45, 104]] as const
  const TEARS = [
    '................', '.....o..........', '.....O....o.....', '..o..O....O.....', '..O..o....O..o..', '..O.......o..O..', '..o..........O..', '........o....o..',
    '........O.......', '...o....O...o...', '...O....O...O...', '...O....o...O...', '...o........o...', '.......o........', '.......O...o....', '.......o........',
  ]
  for (let tile = 0; tile < 2; tile++)
    for (let y = 0; y < TEX; y++)
      for (let x = 0; x < TEX; x++) {
        // Сколы идут наискось длинными гранями, как на вулканическом стекле.
        const a = Math.floor((x * 2 + y + 40 * chance(Math.floor((x - y + 32) / 5), 1)) / 5)
        const b = Math.floor((x - y * 2 + 64) / 4)
        const n = chance(a * 13 + b, 21 + tile)
        let k = n > 0.955 ? 4 : n > 0.82 ? 3 : n > 0.55 ? 2 : n > 0.24 ? 1 : 0
        if (x === 0 || y === TEX - 1) k = Math.min(4, k + 1)
        if (x === TEX - 1 || y === 0) k = Math.max(0, k - 1)
        const c = INK[k]!
        const t = tile ? TEARS[TEX - 1 - y]![x] : '.'
        const i = (y * TEX * 2 + tile * TEX + x) * 4
        px.set([c[0], c[1], c[2], t === 'O' ? 255 : t === 'o' ? 140 : 0], i)
      }
  const map = new DataTexture(px, TEX * 2, TEX, RGBAFormat)
  map.magFilter = map.minFilter = NearestFilter
  map.needsUpdate = true
  return map
}

const LIN = 'vec3 lin(vec3 c){return pow(c,vec3(2.2));} vec3 enc(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}'
const NOISE = 'float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);} float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}'

/** Прибавляет свет поверх страницы: холст прозрачный, непрозрачность не трогаем. */
const ADD = { transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const

const DUST = 150
type Mote = { at: Vector3; vel: Vector3; age: number; life: number; size: number; kind: 'dust' | 'spark'; tone: number }

const X = new Matrix4()
const P = new Vector3()
const S = new Vector3()
const NO = new Quaternion()

export class Portal {
  readonly group = new Group()
  readonly frame = new Frame()
  /** Удар этого кадра: герой вздрагивает, сцена чуть встряхивается. */
  jolt = 0

  private readonly map = stone()
  private readonly blocks: InstancedMesh
  private readonly mark = new InstancedBufferAttribute(new Float32Array(BLOCKS * 3), 3)
  private readonly film: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly floor: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly shade: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly motes: InstancedMesh
  private readonly ink = new InstancedBufferAttribute(new Float32Array(DUST * 4), 4)
  private readonly pool: Mote[] = []
  private next = 0
  private owed = 0
  private ring = 9
  private flash = 0
  private readonly stoneU = { map: { value: this.map }, film: { value: 0 }, flash: { value: 0 }, time: { value: 0 } }
  private readonly filmU = { level: { value: 0 }, time: { value: 0 }, flash: { value: 0 }, ring: { value: 9 } }
  private readonly floorU = { power: { value: 0 }, time: { value: 0 } }
  private readonly shadeU = { power: { value: 0 } }

  constructor() {
    const box = new BoxGeometry(BLOCK, BLOCK, BLOCK)
    box.setAttribute('mark', this.mark)
    this.mark.setUsage(DynamicDrawUsage)
    this.blocks = new InstancedMesh(
      box,
      new ShaderMaterial({
        uniforms: this.stoneU,
        vertexShader: `attribute vec3 mark; varying vec2 vUv; varying vec3 vN,vP,vMark;
void main(){vMark=mark;float r=mark.z;vec2 u=uv-.5;u=r<.5?u:r<1.5?vec2(-u.y,u.x):r<2.5?-u:vec2(u.y,-u.x);vUv=u+.5;
mat3 m=mat3(instanceMatrix);vN=normalize(m*normal);vec4 w=instanceMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*modelViewMatrix*w;}`,
        fragmentShader: `uniform sampler2D map;uniform float film,flash,time;varying vec2 vUv;varying vec3 vN,vP,vMark;${LIN}
void main(){vec2 u=clamp(vUv,.002,.998);vec4 t=texture2D(map,vec2((u.x+vMark.y)*.5,u.y));vec3 n=normalize(vN);
vec3 base=lin(t.rgb*1.3);
float key=max(dot(n,normalize(vec3(.55,.62,.72))),0.),top=max(n.y,0.),side=max(dot(n,normalize(vec3(-.8,.25,.35))),0.);
vec3 c=base*(.42+1.5*key+.55*top)+base*vec3(.55,.7,1.25)*side*.8;
// Скол ловит свет: светлые грани камня блестят холоднее.
c+=vec3(.016,.015,.03)*pow(key,3.)*step(.2,t.b);
// Плёнка светит на внутренние грани.
float h=clamp(vP.y,${BLOCK.toFixed(1)},${BLOCK.toFixed(1)}+${OPEN_H.toFixed(1)}*max(film,.02));
vec3 to=vec3(clamp(vP.x,-${(OPEN_W / 2 - 1).toFixed(1)},${(OPEN_W / 2 - 1).toFixed(1)}),h,0.)-vP;float d=length(to);
float lit=(film*.9+flash*2.2)*(.25+.75*max(dot(n,to/max(d,.01)),0.))/(1.+d*d*.018);
c+=lit*vec3(.26,.06,.74)*(.16+5.*base.b);
vec2 e=abs(vUv-.5)*2.;float edge=step(.86,max(e.x,e.y));
c+=vMark.x*(vec3(.42,.14,1.)*(edge*1.1+.10)+base*2.5);
c+=t.a*vec3(.62,.16,1.)*(.62+.38*sin(time*2.1+vUv.y*7.+vMark.z*2.))*(1.+film+flash*2.);
gl_FragColor=vec4(enc(c),1.);}`,
      }),
      BLOCKS,
    )
    const pane = new PlaneGeometry(OPEN_W, OPEN_H)
    this.film = new Mesh(
      pane,
      new ShaderMaterial({
        uniforms: this.filmU,
        transparent: true,
        depthWrite: false,
        side: 2,
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform float level,time,flash,ring;varying vec2 vUv;${NOISE}
vec3 pal(float q){return q<.5?vec3(.115,.020,.27):q<1.5?vec3(.235,.050,.52):q<2.5?vec3(.41,.105,.84):q<3.5?vec3(.60,.25,1.):q<4.5?vec3(.79,.52,1.):vec3(.96,.88,1.);}
void main(){vec2 g=vec2(32.,48.),p=(floor(vUv*g)+.5)/g;float t=floor(time*14.)/14.;
float edge=level*1.06-.03+(level<.999?.028*sin(p.x*13.+t*4.2)+.05*(ns(vec2(p.x*8.,t*1.7))-.5):.1);float up=edge-p.y;if(up<0.)discard;
vec2 c=(p-.5)*vec2(1.,1.5);float r=length(c),a=atan(c.y,c.x);
float warp=ns(p*vec2(5.,7.)+vec2(t*.35,-t*.55));
float s=sin(a*2.+r*15.-t*3.4+warp*4.2)*.55+sin(-a*3.+r*23.+t*2.3+warp*3.)*.35;
float v=.40+.30*s+.55*(ns(p*vec2(9.,13.)+vec2(sin(t*.7),-t*1.3))-.5);
v+=smoothstep(.13,0.,up)*.62*step(level,.999);
v+=smoothstep(.12,0.,abs(r-ring))*.75*step(ring,1.4);
v=mix(v,1.02,clamp(flash,0.,1.)*(.35+.65*smoothstep(.9,.0,r)));
float q=floor(clamp(v,0.,.999)*6.);
gl_FragColor=vec4(pal(q),.84+.03*q);}`,
      }),
    )
    this.film.position.set(0, MID, 0)
    this.film.renderOrder = 2
    const soft = (uniforms: Record<string, { value: number }>, shape: string, tint: string) =>
      new ShaderMaterial({
        uniforms,
        ...ADD,
        side: 2,
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform float power,time;varying vec2 vUv;${NOISE}
void main(){${shape} k=floor(clamp(k,0.,1.)*14.+.9*h2(p*91.)-.1)/14.;gl_FragColor=vec4(${tint}*k*power,0.);}`,
      })
    // Лужа света: от порога к ногам героя.
    this.floor = new Mesh(
      new PlaneGeometry(BLOCK * 7.2, BLOCK * 6.4),
      soft(this.floorU, 'vec2 p=(floor(vUv*vec2(58.,40.))+.5)/vec2(58.,40.);vec2 d=vec2((p.x-.5)*2.,(p.y-.55)*2.);float k=pow(max(0.,1.-length(d)),1.25)*(.8+.4*ns(p*vec2(9.,6.)+vec2(0.,time*.6)));', 'vec3(.40,.13,.88)'),
    )
    this.floor.rotation.x = -Math.PI / 2
    this.floor.position.set(0, 0.15, BLOCK * 1.5)
    this.floor.renderOrder = -1
    this.shade = new Mesh(
      new PlaneGeometry(BLOCK * 5.4, BLOCK * 2.6),
      new ShaderMaterial({
        uniforms: this.shadeU,
        transparent: true,
        depthWrite: false,
        side: 2,
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: 'uniform float power;varying vec2 vUv;void main(){vec2 p=(floor(vUv*vec2(44.,18.))+.5)/vec2(44.,18.);vec2 d=abs(p-.5)*2.;float k=smoothstep(1.,.35,max(d.x*1.02,d.y)+.25*min(d.x,d.y));gl_FragColor=vec4(.012,.006,.03,floor(k*5.)/5.*.62*power);}',
      }),
    )
    this.shade.rotation.x = -Math.PI / 2
    this.shade.position.set(0, 0.1, 0)
    this.shade.renderOrder = -3

    const grain = new BoxGeometry(1, 1, 1)
    grain.setAttribute('ink', this.ink)
    this.ink.setUsage(DynamicDrawUsage)
    this.motes = new InstancedMesh(
      grain,
      new ShaderMaterial({
        vertexShader: 'attribute vec4 ink;varying vec4 vInk;varying vec3 vN;void main(){vInk=ink;vN=normal;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
        fragmentShader: 'varying vec4 vInk;varying vec3 vN;void main(){float l=.72+.28*max(vN.y,0.)+.14*vN.z;gl_FragColor=vec4(vInk.rgb*mix(l,1.,vInk.a),1.);}',
      }),
      DUST,
    )
    for (let i = 0; i < DUST; i++) this.pool.push({ at: new Vector3(), vel: new Vector3(), age: 9, life: 1, size: 0, kind: 'dust', tone: 0 })
    for (const m of [this.blocks, this.film, this.floor, this.shade, this.motes]) {
      m.frustumCulled = false
      this.group.add(m)
    }
    this.group.visible = false
  }

  /** Плёнка светит на героя сзади: 0…1, в миг открытия больше. */
  get light(): number {
    return this.filmU.level.value * 0.8 + this.flash * 1.6
  }

  raise(): void {
    this.frame.raise()
    this.flash = 0
    this.ring = 9
    this.group.visible = true
  }

  /** Герой прошёл сквозь плёнку: по ней бежит кольцо. */
  touch(): void {
    this.ring = 0
    this.flash = Math.max(this.flash, 0.75)
  }

  step(s: Scene, dt: number): void {
    const f = this.frame
    if (s.fall >= 0) f.drop()
    f.step(dt)
    const was = this.filmU.level.value
    const time = (this.stoneU.time.value += dt)
    this.filmU.time.value = this.floorU.time.value = time
    this.filmU.level.value = s.film
    if (s.goal === 'in' && was < 1 && s.film >= 1) this.flash = 1.25
    this.flash *= Math.exp(-dt * 4.2)
    if (this.ring < 2) this.ring += dt * 1.9
    this.filmU.ring.value = this.ring
    this.filmU.flash.value = this.stoneU.flash.value = this.flash
    this.stoneU.film.value = s.film
    const breath = 0.93 + 0.07 * Math.sin(time * 3.1)
    this.floorU.power.value = (s.film > 0 ? 0.24 + 0.5 * s.film : 0) * breath + this.flash * 0.9
    this.film.visible = s.film > 0.01

    this.jolt *= Math.exp(-dt * 16)
    for (const h of f.hits) {
      this.jolt = Math.max(this.jolt, h.force)
      this.puff(h.at, h.dir, h.force)
    }
    let stands = 0
    f.bodies.forEach((b, i) => {
      X.compose(b.at, b.turn, S.setScalar(Math.max(1e-4, b.size)))
      this.blocks.setMatrixAt(i, X)
      // Слёзы текут вниз, остальной камень повёрнут как попало.
      const cries = i % 5 === 3
      this.mark.setXYZ(i, b.heat, cries ? 1 : 0, cries ? 0 : Math.floor(chance(i, 31) * 4))
      if (b.at.y < BLOCK * 1.6) stands += b.size / 4
    })
    this.shadeU.power.value = Math.min(1, stands)
    this.blocks.instanceMatrix.needsUpdate = this.mark.needsUpdate = true
    this.draw(s, dt)
    if (s.fall >= 0 && f.empty && this.pool.every((m) => m.age >= m.life)) this.group.visible = false
  }

  private mote(): Mote {
    const m = this.pool[this.next]!
    this.next = (this.next + 1) % DUST
    return m
  }

  private puff(at: Vector3, dir: Vector3, force: number): void {
    const n = Math.round(6 * force) + 2
    for (let i = 0; i < n; i++) {
      const m = this.mote()
      const r = () => Math.random() - 0.5
      m.kind = 'dust'
      m.age = 0
      m.life = 0.35 + Math.random() * 0.35
      m.size = 0.8 + Math.random() * 1.1
      m.tone = Math.random()
      m.at.set(at.x + r() * BLOCK, at.y + r() * BLOCK, at.z + r() * BLOCK + 2)
      m.vel.set(r() * 34 - dir.x * 14, 8 + r() * 30 - dir.y * 10, r() * 30 + 8).multiplyScalar(0.7 + 0.4 * force)
    }
  }

  private draw(s: Scene, dt: number): void {
    // Искры рождаются вокруг и втягиваются в плёнку по спирали.
    this.owed += s.film > 0.02 && s.fall < 0 ? dt * (10 + 22 * s.film) : 0
    while (this.owed >= 1) {
      this.owed--
      const m = this.mote()
      const a = Math.random() * Math.PI * 2
      const far = 20 + Math.random() * 20
      m.kind = 'spark'
      m.age = 0
      m.life = 0.9 + Math.random() * 0.7
      m.size = 0.7 + Math.random() * 0.9
      m.tone = Math.random()
      m.at.set(Math.cos(a) * far, MID + Math.sin(a) * far * 0.8, 6 + Math.random() * 16)
      m.vel.set(-Math.sin(a) * 16, Math.cos(a) * 16, 0)
    }
    const top = BLOCK + OPEN_H * s.film
    this.pool.forEach((m, i) => {
      m.age += dt
      const u = m.age / m.life
      if (u >= 1) {
        X.compose(P.set(0, -999, 0), NO, S.setScalar(1e-4))
        return void this.motes.setMatrixAt(i, X)
      }
      if (m.kind === 'dust') {
        m.vel.y -= 95 * dt
        if (m.at.y < m.size / 2 && m.vel.y < 0) m.vel.set(m.vel.x * 0.5, -m.vel.y * 0.3, m.vel.z * 0.5)
        const t = 0.16 + 0.3 * m.tone
        this.ink.setXYZW(i, t * 0.85, t * 0.62, t * 1.35, 0)
      } else {
        P.set(m.at.x * 0.1, Math.min(top - 3, Math.max(BLOCK + 3, m.at.y)), 0).sub(m.at)
        m.vel.addScaledVector(P, dt * (5 + 16 * u)).multiplyScalar(1 - 1.6 * dt)
        this.ink.setXYZW(i, 0.62 + 0.36 * m.tone, 0.24 + 0.5 * m.tone, 1, 1)
      }
      m.at.addScaledVector(m.vel, dt)
      const k = m.kind === 'dust' ? 1 - u * u : Math.min(1, u * 6) * (1 - u * u)
      X.compose(m.at, NO, S.setScalar(Math.max(1e-4, m.size * k)))
      this.motes.setMatrixAt(i, X)
    })
    this.motes.instanceMatrix.needsUpdate = this.ink.needsUpdate = true
  }

  hide(): void {
    this.frame.clear()
    this.group.visible = false
    this.filmU.level.value = 0
    this.flash = 0
    for (const m of this.pool) m.age = 9
  }

  dispose(): void {
    for (const m of [this.blocks, this.film, this.floor, this.shade, this.motes]) {
      m.geometry.dispose()
      ;(m.material as ShaderMaterial).dispose()
    }
    this.blocks.dispose()
    this.motes.dispose()
    this.map.dispose()
  }
}
