import type { Camera, Material, Object3D, WebGLRenderer } from "three";

const POLL_MS = 10;

type Compiled = { currentProgram?: { isReady(): boolean } };

/**
 * three's own compileAsync polls from a timer and throws there when a material is disposed before its shader is ready
 * ("Cannot read properties of undefined (reading 'isReady')"): the promise then never settles, and a scene that waits
 * for it never draws again. A material without a program has nothing left to wait for.
 */
export function compileScene(renderer: WebGLRenderer, scene: Object3D, camera: Camera): Promise<void> {
  const waiting = renderer.compile(scene, camera) as Set<Material>;
  return new Promise((resolve) => {
    const check = () => {
      for (const material of [...waiting]) {
        const program = (renderer.properties.get(material) as Compiled).currentProgram;
        if (!program || program.isReady()) waiting.delete(material);
      }
      if (waiting.size) setTimeout(check, POLL_MS);
      else resolve();
    };
    check();
  });
}
