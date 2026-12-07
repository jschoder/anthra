import { EDGE_SCROLL_PX, type PanDirection } from './camera';

/** Camera input from the keyboard, the mouse wheel and the screen edge ([15]). */
export interface Controls {
  /** The pan asked for now: WASD, arrow keys and screen-edge scrolling, each component −1..1. */
  pan(): PanDirection;
  /** Mouse-wheel delta (px) since the last call. */
  takeWheel(): number;
}

const UP = ['KeyW', 'ArrowUp'];
const DOWN = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];

export function createControls(canvas: HTMLCanvasElement): Controls {
  const keys = new Set<string>();
  let pointer: { readonly x: number; readonly y: number } | null = null;
  let wheel = 0;
  addEventListener('keydown', (e) => keys.add(e.code));
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointermove', (e) => (pointer = { x: e.clientX, y: e.clientY }));
  canvas.addEventListener('pointerleave', () => (pointer = null));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      wheel += e.deltaY;
    },
    { passive: false },
  );
  const held = (codes: string[]) => (codes.some((c) => keys.has(c)) ? 1 : 0);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    pan() {
      let right = held(RIGHT) - held(LEFT);
      let up = held(UP) - held(DOWN);
      if (pointer) {
        const r = canvas.getBoundingClientRect();
        if (pointer.x < r.left + EDGE_SCROLL_PX) right -= 1;
        else if (pointer.x >= r.right - EDGE_SCROLL_PX) right += 1;
        if (pointer.y < r.top + EDGE_SCROLL_PX) up += 1;
        else if (pointer.y >= r.bottom - EDGE_SCROLL_PX) up -= 1;
      }
      return { right: clamp(right), up: clamp(up) };
    },
    takeWheel() {
      const delta = wheel;
      wheel = 0;
      return delta;
    },
  };
}
