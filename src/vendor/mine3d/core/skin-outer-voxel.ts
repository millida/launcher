// 3D Skin Layers: extrude outer-пикселей в воксели (порт SolidPixelWrapper / tr7zw)
import type { SkinObject } from "skin3d";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Texture,
} from "three";

const TEX = 64;
/** Как isPresent в моде: любой ненулевой alpha после sanitize */
const ALPHA_PRESENT = 1;
/**
 * Полупрозрачные тексели overlay (стёкла очков, крылья, вуаль) идут отдельным
 * мешем: общий с inner материал непрозрачен, и через него ничего не видно.
 */
const ALPHA_OPAQUE = 250;

/**
 * Имена граней как в SolidPixelWrapper (Minecraft Direction),
 * не путать с «стороной текстуры»: Top→DOWN, Front→NORTH и т.д.
 */
type McDir = "down" | "up" | "north" | "south" | "west" | "east";

interface PartSpec {
  u: number;
  v: number;
  w: number;
  h: number;
  d: number;
  getOuter: (skin: SkinObject) => Mesh;
}

/** Outer UV 64×64 — как skin3d / SkinUtil мода */
export function partSpecs(slim: boolean): PartSpec[] {
  const armW = slim ? 3 : 4;
  return [
    { u: 32, v: 0, w: 8, h: 8, d: 8, getOuter: (s) => s.head.outerLayer as Mesh },
    { u: 16, v: 32, w: 8, h: 12, d: 4, getOuter: (s) => s.body.outerLayer as Mesh },
    { u: 40, v: 32, w: armW, h: 12, d: 4, getOuter: (s) => s.rightArm.outerLayer as Mesh },
    { u: 48, v: 48, w: armW, h: 12, d: 4, getOuter: (s) => s.leftArm.outerLayer as Mesh },
    { u: 0, v: 32, w: 4, h: 12, d: 4, getOuter: (s) => s.rightLeg.outerLayer as Mesh },
    { u: 0, v: 48, w: 4, h: 12, d: 4, getOuter: (s) => s.leftLeg.outerLayer as Mesh },
  ];
}

/**
 * Менеджер 3D outer-слоя: прячет плоский outer и ставит merged-воксели.
 */
export class OuterVoxelLayers {
  private readonly _groups: Group[] = [];
  private readonly _geometries: BufferGeometry[] = [];
  /** Плоские outer, которые заменены вокселями — нельзя снова включать setOuterLayerVisible */
  private readonly _replacedOuters: Mesh[] = [];
  /** Второй слой, на котором ничего не нарисовано: видеокарта рисовала бы пустоту дважды за кадр */
  private readonly _emptyOuters: Mesh[] = [];
  /** Общий материал с inner — не dispose (владеет skin3d) */
  private _material: MeshStandardMaterial | null = null;
  /** Клон inner для полупрозрачных текселей — наш, dispose обязателен */
  private _glassMaterial: MeshStandardMaterial | null = null;

  /** Что собрано сейчас: тот же рисунок на тех же руках второй раз не собирается. */
  private _built = "";

  get hasLayers(): boolean {
    return this._groups.length > 0;
  }

  /**
   * Пересобрать 3D-слой из canvas скина.
   * Материал — тот же, что у основного слоя (блик/envMap/яркость).
   */
  rebuild(
    skin: SkinObject,
    canvas: HTMLCanvasElement,
    slim: boolean,
    _skinMap?: Texture | null,
    _envMap?: Texture | null,
  ): void {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const { width, height } = canvas;
    if (!ctx || width < TEX || height < TEX) return this.clear(skin);

    const img = ctx.getImageData(0, 0, width, height);
    const scale = width / TEX;

    // Единый PBR с inner (голова/торс) — отражения и тон как у основы
    const material = (skin.head.innerLayer as Mesh).material as MeshStandardMaterial;
    // Смена скина зовёт пересборку трижды: после картинки, после ширины рук и от экрана, который назвал ширину сам.
    const sign = `${width}|${slim}|${material.uuid}|${pictureHash(img.data)}`;
    if (sign === this._built && this._groups.every((g) => g.parent)) {
      // Текстура при каждой смене новая, а стекло — свой материал: прежняя уже выброшена.
      if (this._glassMaterial) this._glassMaterial.map = material.map;
      return;
    }
    this.clear(skin);
    this._built = sign;
    this._material = material;

    for (const spec of partSpecs(slim)) {
      if (!partHasSolidOverlay(img.data, width, height, scale, spec)) {
        if (!partIsEmpty(img.data, width, scale, spec)) continue;
        const outer = spec.getOuter(skin);
        outer.visible = false;
        this._emptyOuters.push(outer);
        continue;
      }
      const { solid, glass } = buildPartVoxels(img.data, width, height, scale, spec);
      if (!solid && !glass) continue;

      const solidMesh = this._mergeMesh(solid, "outer3d", this._material, 3, true);
      const glassMesh = this._mergeMesh(
        glass,
        "outer3dGlass",
        this._glassMaterial ?? (this._glassMaterial = createGlassMaterial(this._material)),
        4,
        false,
      );
      if (!solidMesh && !glassMesh) continue;

      const outer = spec.getOuter(skin);
      const parent = outer.parent;
      if (!parent) continue;

      const group = new Group();
      group.name = "outer3dGroup";
      group.position.copy(outer.position);
      applyShellScale(group, outer, spec.w, spec.h, spec.d);
      if (solidMesh) group.add(solidMesh);
      if (glassMesh) group.add(glassMesh);
      parent.add(group);
      this._groups.push(group);

      outer.visible = false;
      this._replacedOuters.push(outer);
    }
  }

  private _mergeMesh(
    shape: BufferGeometry | null,
    name: string,
    material: MeshStandardMaterial,
    renderOrder: number,
    castShadow: boolean,
  ): Mesh | null {
    if (!shape) return null;

    this._geometries.push(shape);
    const mesh = new Mesh(shape, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.renderOrder = renderOrder;
    return mesh;
  }

  /**
   * Согласовать видимость flat outer / outer3d.
   * Важно: setOuterLayerVisible(true) из skin3d снова показывает заменённые flat —
   * отладка должна звать этот метод вместо него.
   */
  syncVisibility(showOuterLayer: boolean, preferVoxels: boolean): void {
    const useVoxels = preferVoxels && this._groups.length > 0;
    for (const g of this._groups) g.visible = showOuterLayer && useVoxels;
    for (const outer of this._replacedOuters) {
      outer.visible = showOuterLayer && !useVoxels;
    }
    for (const outer of this._emptyOuters) outer.visible = false;
  }

  /** Продуктовый режим: воксели вкл., заменённый flat скрыт */
  restoreProductVisibility(): void {
    this.syncVisibility(true, true);
  }

  clear(skin?: SkinObject): void {
    for (const g of this._groups) {
      g.removeFromParent();
    }
    this._groups.length = 0;
    this._replacedOuters.length = 0;
    this._emptyOuters.length = 0;
    this._built = "";

    for (const g of this._geometries) g.dispose();
    this._geometries.length = 0;

    // Материал общий с skin3d — не dispose; стеклянный клон наш
    this._material = null;
    this._glassMaterial?.dispose();
    this._glassMaterial = null;

    if (!skin) return;
    for (const spec of partSpecs(false)) {
      try {
        spec.getOuter(skin).visible = true;
      } catch {
        /* ignore */
      }
    }
    try {
      (skin.leftArm.outerLayer as Mesh).visible = true;
      (skin.rightArm.outerLayer as Mesh).visible = true;
    } catch {
      /* ignore */
    }
  }

  dispose(skin?: SkinObject): void {
    this.clear(skin);
  }
}

/** Масштаб оболочки как у stock outer */
function applyShellScale(group: Group, outer: Mesh, w: number, h: number, d: number): void {
  const geom = outer.geometry;
  if (!(geom instanceof BoxGeometry)) {
    group.scale.set(1, 1, 1);
    return;
  }
  const { width, height, depth } = geom.parameters;
  if (width === 1 && height === 1 && depth === 1) {
    group.scale.set(outer.scale.x / w, outer.scale.y / h, outer.scale.z / d);
  } else {
    group.scale.set(width / w, height / h, depth / d);
  }
}

/** На развёртке второго слоя этой части нет ни одной видимой точки. */
export function partIsEmpty(data: Uint8ClampedArray, imgW: number, scale: number, { u, v, w, h, d }: Pick<PartSpec, "u" | "v" | "w" | "h" | "d">): boolean {
  for (let y = v * scale; y < (v + d + h) * scale; y++)
    for (let x = u * scale; x < (u + 2 * (w + d)) * scale; x++) if (data[(y * imgW + x) * 4 + 3]) return false;
  return true;
}

const VOXEL_SOLID_RATIO = 0.08;
const VOXEL_MIN_SOLID_TEXELS = 2;
const FACE_ORDER: McDir[] = ["down", "up", "north", "south", "west", "east"];

/**
 * Тонкие детали второго слоя (кромка куртки, лямка, одиночные пиксели) не должны
 * превращаться в объём: у скинов с полупустым overlay из них вырастают
 * блочные полки и кубики в воздухе. Признак «настоящей» плотной области —
 * тексели, у которых заняты все четыре соседа: у линии толщиной 1–2 их нет.
 */
function partHasSolidOverlay(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  scale: number,
  spec: PartSpec,
): boolean {
  const { u, v, w, h, d } = spec;
  const dims = { w, h, d };
  let opaque = 0;
  let solid = 0;

  for (const face of FACE_ORDER) {
    const [fuMax, fvMax] = faceSize(dims, face);
    const mask = new Uint8Array(fuMax * fvMax);
    for (let fu = 0; fu < fuMax; fu++) {
      for (let fv = 0; fv < fvMax; fv++) {
        const [tu, tv] = onTextureUV(u, v, dims, face, fu, fv);
        if (!isPresent(data, imgW, imgH, scale, tu, tv)) continue;
        mask[fv * fuMax + fu] = 1;
        opaque++;
      }
    }
    const set = (fu: number, fv: number): boolean =>
      fu >= 0 && fv >= 0 && fu < fuMax && fv < fvMax && mask[fv * fuMax + fu] === 1;
    for (let fu = 0; fu < fuMax; fu++) {
      for (let fv = 0; fv < fvMax; fv++) {
        if (!set(fu, fv)) continue;
        if (set(fu - 1, fv) && set(fu + 1, fv) && set(fu, fv - 1) && set(fu, fv + 1)) solid++;
      }
    }
  }

  return solid >= VOXEL_MIN_SOLID_TEXELS && solid >= opaque * VOXEL_SOLID_RATIO;
}

/** Отпечаток картинки: сравнить два скина дешевле, чем собрать слой заново. */
function pictureHash(data: Uint8ClampedArray): number {
  const px = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2);
  let hash = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) hash = Math.imul(hash ^ px[i]!, 0x01000193);
  return hash >>> 0;
}

/** Куб из three один раз: грани, нормали и порядок вершин берутся отсюда, а не строятся на каждый пиксель. */
let cube: { pos: Float32Array; nor: Float32Array; index: number[] } | null = null;
function unitCube(): { pos: Float32Array; nor: Float32Array; index: number[] } {
  if (cube) return cube;
  const box = new BoxGeometry(1, 1, 1);
  cube = {
    pos: Float32Array.from(box.attributes.position!.array),
    nor: Float32Array.from(box.attributes.normal!.array),
    // Порядок вершин внутри грани у всех граней один.
    index: Array.from({ length: 6 }, (_, i) => box.getIndex()!.getX(i)),
  };
  box.dispose();
  return cube;
}

/** Видимые грани одного материала одним куском. */
class FaceSheet {
  private readonly pos: Float32Array;
  private readonly nor: Float32Array;
  private readonly uv: Float32Array;
  private readonly index: Uint16Array | Uint32Array;
  private n = 0;

  constructor(faces: number) {
    this.pos = new Float32Array(faces * 12);
    this.nor = new Float32Array(faces * 12);
    this.uv = new Float32Array(faces * 8);
    this.index = faces * 4 > 65535 ? new Uint32Array(faces * 6) : new Uint16Array(faces * 6);
  }

  add(face: number, x: number, y: number, z: number, tu: number, tv: number): void {
    const from = unitCube();
    const v = this.n * 4;
    for (let i = 0; i < 4; i++) {
      const src = (face * 4 + i) * 3;
      const to = (v + i) * 3;
      this.pos[to] = from.pos[src]! + x;
      this.pos[to + 1] = from.pos[src + 1]! + y;
      this.pos[to + 2] = from.pos[src + 2]! + z;
      this.nor[to] = from.nor[src]!;
      this.nor[to + 1] = from.nor[src + 1]!;
      this.nor[to + 2] = from.nor[src + 2]!;
      // Все грани куба — один тексель атласа (NearestFilter). V в three: 0 снизу; атлас скина — v сверху.
      this.uv[(v + i) * 2] = (tu + (i % 2 ? 1 - TEXEL_INSET : TEXEL_INSET)) / TEX;
      this.uv[(v + i) * 2 + 1] = 1 - (tv + (i < 2 ? TEXEL_INSET : 1 - TEXEL_INSET)) / TEX;
    }
    for (let i = 0; i < 6; i++) this.index[this.n * 6 + i] = v + from.index[i]!;
    this.n++;
  }

  done(): BufferGeometry | null {
    if (!this.n) return null;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new BufferAttribute(this.uv, 2));
    g.setIndex(new BufferAttribute(this.index, 1));
    return g;
  }
}

const BOX_FACE_NEIGHBOURS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, -1, 0],
  [0, 1, 0],
  [0, 0, -1],
  [0, 0, 1],
];

/**
 * Один воксель на каждый непрозрачный тексель грани (как addPixel в моде). Сразу в готовые массивы: по BoxGeometry на
 * пиксель и склейка полутора тысяч кубов стоили 5 мс на M5 против 0,5, и на каждую смену скина их собирали трижды
 * (24.12.2026).
 */
export function buildPartVoxels(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  scale: number,
  spec: PartSpec,
): { solid: BufferGeometry | null; glass: BufferGeometry | null } {
  const { u, v, w, h, d } = spec;
  const dims = { w, h, d };

  const cellIndex = (mx: number, my: number, mz: number): number => mx + w * (my + h * mz);
  const filled = new Uint8Array(w * h * d);
  const texelU = new Int16Array(w * h * d);
  const texelV = new Int16Array(w * h * d);

  for (const face of FACE_ORDER) {
    const [fuMax, fvMax] = faceSize(dims, face);
    for (let fu = 0; fu < fuMax; fu++) {
      for (let fv = 0; fv < fvMax; fv++) {
        const [tu, tv] = onTextureUV(u, v, dims, face, fu, fv);
        if (!isPresent(data, imgW, imgH, scale, tu, tv)) continue;

        const [mx, my, mz] = uvToModXYZ(dims, face, fu, fv);
        const cell = cellIndex(mx, my, mz);
        if (filled[cell]) continue;
        filled[cell] = 1;
        texelU[cell] = tu;
        texelV[cell] = tv;
      }
    }
  }

  const occupied = (mx: number, my: number, mz: number): boolean => {
    if (mx < 0 || my < 0 || mz < 0 || mx >= w || my >= h || mz >= d) return false;
    return filled[cellIndex(mx, my, mz)] === 1;
  };

  /** Грани по очереди: клетка, грань, стекло ли. Первый проход считает, второй кладёт. */
  const eachFace = (put: (cell: number, face: number, glass: boolean, mx: number, my: number, mz: number) => void): void => {
    for (let mz = 0; mz < d; mz++)
      for (let my = 0; my < h; my++)
        for (let mx = 0; mx < w; mx++) {
          const cell = cellIndex(mx, my, mz);
          if (!filled[cell]) continue;
          const glass = alphaAt(data, imgW, imgH, scale, texelU[cell]!, texelV[cell]!) < ALPHA_OPAQUE;
          for (let face = 0; face < 6; face++) {
            const [dx, dy, dz] = BOX_FACE_NEIGHBOURS[face]!;
            if (!occupied(mx + dx, my + dy, mz + dz)) put(cell, face, glass, mx, my, mz);
          }
        }
  };

  let solidFaces = 0;
  let glassFaces = 0;
  eachFace((_cell, _face, glass) => void (glass ? glassFaces++ : solidFaces++));
  const solid = new FaceSheet(solidFaces);
  const glass = new FaceSheet(glassFaces);
  eachFace((cell, face, isGlass, mx, my, mz) => {
    const [x, y, z] = modToThreeCenter(mx, my, mz, w, h, d);
    (isGlass ? glass : solid).add(face, x, y, z, texelU[cell]!, texelV[cell]!);
  });
  return { solid: solid.done(), glass: glass.done() };
}

/**
 * Стекло второго слоя: клон inner-материала с blend'ом вместо cutout.
 * depthWrite оставляем — так стеклянные грани не просвечивают друг друга,
 * а inner под ними уже нарисован (renderOrder меньше).
 */
function createGlassMaterial(inner: MeshStandardMaterial): MeshStandardMaterial {
  const glass = inner.clone();
  glass.transparent = true;
  glass.alphaTest = 1e-5;
  glass.depthWrite = true;
  glass.alphaToCoverage = false;
  glass.needsUpdate = true;
  return glass;
}

function faceSize(dims: { w: number; h: number; d: number }, face: McDir): [number, number] {
  if (face === "down" || face === "up") return [dims.w, dims.d];
  if (face === "north" || face === "south") return [dims.w, dims.h];
  return [dims.d, dims.h]; // west / east
}

/** getOnTextureUV — точный порт SolidPixelWrapper */
function onTextureUV(
  texU: number,
  texV: number,
  dims: { w: number; h: number; d: number },
  face: McDir,
  fu: number,
  fv: number,
): [number, number] {
  const { w, d } = dims;
  switch (face) {
    case "down": // Top на атласе
      return [texU + d + fu, texV + fv];
    case "up": // Bottom на атласе
      return [texU + w + d + fu, texV + fv];
    case "north": // Front
      return [texU + d + fu, texV + d + fv];
    case "south": // Back
      return [texU + d + w + d + fu, texV + d + fv];
    case "west": // Left
      return [texU + fu, texV + d + fv];
    case "east": // Right
      return [texU + d + w + fu, texV + d + fv];
  }
}

/** UVtoXYZ — координаты мода (Y вниз по текстуре, NORTH при z=0) */
function uvToModXYZ(
  dims: { w: number; h: number; d: number },
  face: McDir,
  fu: number,
  fv: number,
): [number, number, number] {
  const { w, h, d } = dims;
  switch (face) {
    case "down":
      return [fu, 0, d - 1 - fv];
    case "up":
      return [fu, h - 1, d - 1 - fv];
    case "north":
      return [fu, fv, 0];
    case "south":
      return [w - 1 - fu, fv, d - 1];
    case "west":
      return [0, fv, d - 1 - fu];
    case "east":
      return [w - 1, fv, fu];
  }
}

/**
 * Mod → Three.js (центрированный бокс skin3d):
 * Y вверх, +Z = front (как setSkinUVs → pz).
 */
function modToThreeCenter(
  mx: number,
  my: number,
  mz: number,
  w: number,
  h: number,
  d: number,
): [number, number, number] {
  return [
    mx - w / 2 + 0.5,
    h - 1 - my - h / 2 + 0.5,
    d - 1 - mz - d / 2 + 0.5,
  ];
}

function alphaAt(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  scale: number,
  tu: number,
  tv: number,
): number {
  const x = Math.min(imgW - 1, Math.floor(tu * scale));
  const y = Math.min(imgH - 1, Math.floor(tv * scale));
  if (x < 0 || y < 0 || tu < 0 || tv < 0) return 0;
  return data[(y * imgW + x) * 4 + 3]!;
}

function isPresent(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  scale: number,
  tu: number,
  tv: number,
): boolean {
  return alphaAt(data, imgW, imgH, scale, tu, tv) >= ALPHA_PRESENT;
}

const TEXEL_INSET = 0.25;
