import { E_TURN, EDGE_SCROLL_PX, type PanDirection, type Turn } from './camera';

/** Camera input from the keyboard, the mouse wheel and the screen edge ([15], [16]). */
export interface Controls {
  /** The pan asked for now: WASD, arrow keys and screen-edge scrolling, each component −1..1. */
  pan(): PanDirection;
  /** Mouse-wheel delta (px) since the last call. */
  takeWheel(): number;
  /** Q/E key-downs since the last call, in order. A held key's auto-repeat adds none. */
  takeTurns(): Turn[];
}

const UP = ['KeyW', 'ArrowUp'];
const DOWN = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const TURN_KEYS: Readonly<Record<string, Turn>> = { KeyE: E_TURN, KeyQ: -E_TURN as Turn };

export function createControls(canvas: HTMLCanvasElement): Controls {
  const keys = new Set<string>();
  let pointer: { readonly x: number; readonly y: number } | null = null;
  let wheel = 0;
  let turns: Turn[] = [];
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    const turn = TURN_KEYS[e.code];
    if (turn !== undefined && !e.repeat) turns.push(turn);
  });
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
    takeTurns() {
      const taken = turns;
      turns = [];
      return taken;
    },
  };
}
