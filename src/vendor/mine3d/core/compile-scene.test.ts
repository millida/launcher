import { expect, test } from "bun:test";
import type { Camera, Object3D, WebGLRenderer } from "three";
import { compileScene } from "./compile-scene";

type Program = { isReady(): boolean };

function renderer(programs: Map<object, { currentProgram?: Program }>): WebGLRenderer {
  return {
    compile: () => new Set(programs.keys()),
    properties: { get: (m: object) => programs.get(m) ?? {} },
  } as unknown as WebGLRenderer;
}

const scene = {} as Object3D;
const camera = {} as Camera;
const within = (p: Promise<void>, ms: number) => Promise.race([p.then(() => "done"), new Promise((r) => setTimeout(() => r("hung"), ms))]);

test("a material disposed while its shader compiles does not hold the scene forever", async () => {
  const material = {};
  const programs = new Map<object, { currentProgram?: Program }>([[material, { currentProgram: { isReady: () => false } }]]);
  const waiting = compileScene(renderer(programs), scene, camera);
  programs.set(material, {});
  expect(await within(waiting, 300), "three drops the program on dispose; waiting for it froze the character").toBe("done");
});

test("the scene waits until every shader is ready", async () => {
  let ready = false;
  const programs = new Map<object, { currentProgram?: Program }>([[{}, { currentProgram: { isReady: () => ready } }]]);
  const waiting = compileScene(renderer(programs), scene, camera);
  expect(await within(waiting, 60)).toBe("hung");
  ready = true;
  expect(await within(waiting, 300)).toBe("done");
});
