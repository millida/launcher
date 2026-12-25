import { EventDispatcher, type WebGLRenderer } from "three";

/**
 * three вешает на каждую текстуру, геометрию и материал слушатель 'dispose' со своим контекстом WebGL и сам его не
 * снимает: renderer.dispose() о нём не помнит. Свои части сцена освобождает и слушатель уходит с ними, а общие живут, пока
 * живёт окно (геометрия частиц, картинка свечения, таблица DFG), и держат контекст, холст и весь экран вокруг него. Магазин
 * оставлял так 2 400 узлов на каждый заход: 6,9 ГБ за два часа (24.12.2026).
 *
 * Слушатели, поставленные за время кадра рендерера, запоминаются за ним, и `release` снимает их со всего, что осталось.
 */
type Listener = (event: never) => void;
/** Чьи кадры сейчас рисуются: слушатель, повешенный в это время, — этого рендерера. */
let drawing: Held | null = null;

type Ref = { deref(): EventDispatcher | undefined };
/** Старый WebKit слабых ссылок не знает: там части держатся до конца сцены. */
const refTo = (part: EventDispatcher): Ref => (typeof WeakRef === "undefined" ? { deref: () => part } : new WeakRef(part));

class Held {
  private readonly on = new WeakMap<object, Set<Listener>>();
  private parts: Ref[] = [];
  private tidyAt = 2000;

  add(part: EventDispatcher, listener: Listener): void {
    const had = this.on.get(part);
    if (had) return void had.add(listener);
    this.on.set(part, new Set([listener]));
    this.parts.push(refTo(part));
    // Лобби живёт часами: ссылки на давно собранные части не копятся.
    if (this.parts.length < this.tidyAt) return;
    this.parts = this.parts.filter((ref) => ref.deref());
    this.tidyAt = Math.max(2000, this.parts.length * 2);
  }

  release(): void {
    for (const ref of this.parts) {
      const part = ref.deref();
      if (part) for (const listener of this.on.get(part) ?? []) part.removeEventListener("dispose" as never, listener as never);
    }
    this.parts = [];
  }
}

let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  const add = EventDispatcher.prototype.addEventListener;
  EventDispatcher.prototype.addEventListener = function (this: EventDispatcher, type: string, listener: Listener) {
    if (type === "dispose" && drawing) drawing.add(this, listener);
    return (add as (t: string, l: Listener) => void).call(this, type, listener);
  } as typeof add;
}

const DRAWS = ["render", "compile", "compileAsync", "initTexture", "copyTextureToTexture", "initRenderTarget"] as const;

/** Вести счёт слушателям рендерера. Ответ — снять их все; зовётся вместе с renderer.dispose(). */
export function trackSharedParts(renderer: WebGLRenderer): () => void {
  watch();
  const held = new Held();
  const own = renderer as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>;
  for (const name of DRAWS) {
    const draw = own[name];
    if (typeof draw !== "function") continue;
    own[name] = (...args) => {
      const outer = drawing;
      drawing = held;
      try {
        return draw.apply(renderer, args);
      } finally {
        drawing = outer;
      }
    };
  }
  return () => held.release();
}
