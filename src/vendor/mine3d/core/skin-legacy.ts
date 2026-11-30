// Загрузка PNG-скина в атлас по правилам Minecraft (PlayerSkinTextureDownloader.processLegacySkin)
// и выбор ширины рук, при которой у модели нет пустых граней.
import type { TextureSource } from "skinview-utils";

type Rect = readonly [x: number, y: number, w: number, h: number];

/**
 * Перенос рук и ног старого скина 64×32 на места левых конечностей 64×64, зеркально.
 * [srcX, srcY, dx, dy, w, h] — как copyRect(..., mirrorX = true) в Minecraft.
 */
const LEGACY_LIMB_COPIES: readonly (readonly [number, number, number, number, number, number])[] = [
  [4, 16, 16, 32, 4, 4],
  [8, 16, 16, 32, 4, 4],
  [0, 20, 24, 32, 4, 12],
  [4, 20, 16, 32, 4, 12],
  [8, 20, 8, 32, 4, 12],
  [12, 20, 16, 32, 4, 12],
  [44, 16, -8, 32, 4, 4],
  [48, 16, -8, 32, 4, 4],
  [40, 20, 0, 32, 4, 12],
  [44, 20, -8, 32, 4, 12],
  [48, 20, -16, 32, 4, 12],
  [52, 20, -8, 32, 4, 12],
];

/**
 * «Notch transparency hack» у старого скина: проверяется область (x0, y0, x1, y1) = 32,0,64,32,
 * а в итоге прозрачной остаётся только шапка (строки 0–16): строки 16–32 Minecraft следом
 * снова делает непрозрачными (setNoAlpha 0,16,64,32).
 */
const NOTCH_HACK_AREA = [32, 0, 64, 32] as const;
const NOTCH_HACK_CLEAR_Y1 = 16;

/** Старый формат: ширина вдвое больше высоты (64×32, 128×64…). */
export function isLegacySkinSize(width: number, height: number): boolean {
  return width === 2 * height;
}

/**
 * Старый скин w×w/2 → атлас w×w. Нижняя половина (второй слой тела, рукава, штанины,
 * левые рука и нога) прозрачна, левые конечности — зеркальные копии правых.
 * Затем Notch hack: если в области шапки нет ни одного тексела с alpha < 128,
 * шапка у старого скина считается фоном и становится прозрачной.
 */
export function convertLegacySkin(src: Uint8ClampedArray, width: number): Uint8ClampedArray {
  const s = width / 64;
  const out = new Uint8ClampedArray(width * width * 4);
  out.set(src.subarray(0, width * (width / 2) * 4));
  for (const [sx, sy, dx, dy, w, h] of LEGACY_LIMB_COPIES) {
    const W = w * s;
    const H = h * s;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const from = ((sy * s + j) * width + sx * s + i) * 4;
        const to = ((sy * s + dy * s + j) * width + sx * s + dx * s + (W - 1 - i)) * 4;
        out[to] = out[from];
        out[to + 1] = out[from + 1];
        out[to + 2] = out[from + 2];
        out[to + 3] = out[from + 3];
      }
    }
  }
  notchTransparencyHack(out, width);
  return out;
}

/** true — шапка оказалась сплошной и очищена. */
export function notchTransparencyHack(data: Uint8ClampedArray, width: number): boolean {
  const s = width / 64;
  const [x0, y0, x1, y1] = NOTCH_HACK_AREA.map((v) => v * s);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (data[(y * width + x) * 4 + 3] < 128) return false;
    }
  }
  for (let y = y0; y < NOTCH_HACK_CLEAR_Y1 * s; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
    }
  }
  return true;
}

/** Второй слой 64×64: шапка, куртка, рукава, штанины. */
const OVERLAY_RECTS: readonly Rect[] = [
  [32, 0, 32, 16],
  [0, 32, 56, 16],
  [0, 48, 16, 16],
  [48, 48, 16, 16],
];

/**
 * Скин 64×64 без единого прозрачного тексела: фон нарисован сплошным цветом, и второй
 * слой стал бы коробкой этого цвета вокруг тела. Minecraft его не чистит, превью
 * чистило и раньше (skinview-utils fixOpaqueSkin) — поведение сохранено.
 */
export function clearOverlayOfOpaqueSkin(data: Uint8ClampedArray, width: number): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  const s = width / 64;
  for (const [x, y, w, h] of OVERLAY_RECTS) {
    for (let j = y * s; j < (y + h) * s; j++) {
      data.fill(0, (j * width + x * s) * 4, (j * width + (x + w) * s) * 4);
    }
  }
  return true;
}

/**
 * Грани, которые есть у широкой руки и нет у узкой: нижняя грань и задний столбец.
 * Если у обеих рук они пусты, скин нарисован под узкие руки — на широкой модели
 * эти тексели вышли бы чёрными полосами (внутренний слой не читает alpha).
 */
const CLASSIC_ONLY_ARM_RECTS: readonly Rect[] = [
  [50, 16, 2, 4],
  [54, 20, 2, 12],
  [42, 48, 2, 4],
  [46, 52, 2, 12],
];

export function classicArmsMissing(data: Uint8ClampedArray, width: number, height: number): boolean {
  if (width !== height || width < 64 || width % 64 !== 0) return false;
  const s = width / 64;
  for (const [x, y, w, h] of CLASSIC_ONLY_ARM_RECTS) {
    for (let j = y * s; j < (y + h) * s; j++) {
      for (let i = x * s; i < (x + w) * s; i++) {
        if (data[(j * width + i) * 4 + 3] !== 0) return false;
      }
    }
  }
  return true;
}

/** То же по готовому canvas атласа. */
export function canvasClassicArmsMissing(canvas: HTMLCanvasElement): boolean {
  const { width, height } = canvas;
  if (width !== height || width < 64 || width % 64 !== 0) return false;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  return classicArmsMissing(ctx.getImageData(0, 0, width, height).data, width, height);
}

function sourceSize(image: TextureSource): [number, number] {
  if (typeof HTMLImageElement !== "undefined" && image instanceof HTMLImageElement) {
    return [image.naturalWidth || image.width, image.naturalHeight || image.height];
  }
  return [(image as { width: number }).width, (image as { height: number }).height];
}

/**
 * Замена loadSkinToCanvas из skinview-utils: атлас w×w по правилам Minecraft.
 * setNoAlpha базового слоя здесь не делается: внутренний меш и так непрозрачен,
 * а нулевая alpha нужна bleedInnerCanvas (цвет соседа вместо чёрного) и выбору рук.
 */
export function loadSkinCanvas(canvas: HTMLCanvasElement, image: TextureSource): void {
  const [w, h] = sourceSize(image);
  const legacy = isLegacySkinSize(w, h);
  if (w !== h && !legacy) throw new Error(`Bad skin size: ${w}x${h}`);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  canvas.width = w;
  canvas.height = w;
  ctx.clearRect(0, 0, w, w);
  ctx.drawImage(image as CanvasImageSource, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, w);
  if (legacy) {
    src.data.set(convertLegacySkin(src.data, w));
  } else {
    clearOverlayOfOpaqueSkin(src.data, w);
  }
  ctx.putImageData(src, 0, 0);
}
