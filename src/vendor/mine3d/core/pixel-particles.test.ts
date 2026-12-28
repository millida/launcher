import { afterAll, expect, test } from "bun:test";
import { Vector3, type Material, type Object3D } from "three";

const had = (globalThis as { document?: unknown }).document;
(globalThis as { document?: unknown }).document = { createElement: () => ({ getContext: () => null }) };
afterAll(() => void ((globalThis as { document?: unknown }).document = had));
const { PixelParticles } = await import("./pixel-particles");

/** What three builds a shader from: two materials alike here share one. */
const shader = (o: Object3D) => {
  const m = (o as unknown as { material: Material & { map?: unknown } }).material;
  return [m.type, m.blending, m.side, m.transparent, !!m.map].join();
};
const run = (p: InstanceType<typeof PixelParticles>, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) p.update(0.05);
};

test("every particle finds its shader alive, also after the last one of its kind burned out", () => {
  const p = new PixelParticles();
  p.keepReady();
  p.keepReady();
  const kept = [...p.group.children];
  const ready = new Set(kept.map(shader));
  expect([kept.length, kept.some((o) => o.visible)]).toEqual([3, false]);
  p.spawnDust(new Vector3(), 4);
  p.spawnSparkles(new Vector3(), 4);
  p.ensureAmbientMotes(new Vector3());
  for (const o of p.group.children) expect(ready).toContain(shader(o));
  run(p, 20);
  expect(p.group.children).toEqual(kept);
  p.dispose();
  expect(p.group.children.length).toBe(0);
});
