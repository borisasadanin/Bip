import Phaser from 'phaser';
import { CONFIG } from '../config';
import type { PlaneInput, PlayerId } from '../types';

type KeySet = Record<keyof PlaneInput, Phaser.Input.Keyboard.Key>;
type KeyNames = Record<keyof PlaneInput, string>;

const NO_INPUT = (): PlaneInput => ({ up: false, down: false, left: false, right: false, fire: false });

function makeKeys(scene: Phaser.Scene, names: KeyNames): KeySet | null {
  const kb = scene.input.keyboard;
  if (!kb) return null;
  // addKey(..., enableCapture = true) stops the browser from scrolling on arrows/space.
  return {
    up: kb.addKey(names.up, true),
    down: kb.addKey(names.down, true),
    left: kb.addKey(names.left, true),
    right: kb.addKey(names.right, true),
    fire: kb.addKey(names.fire, true)
  };
}

function connectedPads(scene: Phaser.Scene): Phaser.Input.Gamepad.Gamepad[] {
  const plugin = scene.input.gamepad;
  if (!plugin) return [];
  return plugin.gamepads.filter(p => p && p.connected);
}

function btn(pad: Phaser.Input.Gamepad.Gamepad, index: number): boolean {
  const b = pad.buttons[index];
  return !!b && b.pressed;
}

function readPad(pad: Phaser.Input.Gamepad.Gamepad, out: PlaneInput) {
  const C = CONFIG.INPUT;
  const dz = C.STICK_DEADZONE;
  const sx = pad.axes.length > 0 ? pad.axes[0].getValue() : 0;
  const sy = pad.axes.length > 1 ? pad.axes[1].getValue() : 0;
  if (sy < -dz || btn(pad, C.PAD_DPAD_UP)) out.up = true;
  if (sy > dz || btn(pad, C.PAD_DPAD_DOWN)) out.down = true;
  if (sx < -dz || btn(pad, C.PAD_DPAD_LEFT)) out.left = true;
  if (sx > dz || btn(pad, C.PAD_DPAD_RIGHT)) out.right = true;
  for (const i of C.PAD_FIRE_BUTTONS) {
    if (btn(pad, i)) out.fire = true;
  }
}

export class PlayerControls {
  private scene: Phaser.Scene;
  private player: PlayerId;
  private both: boolean;
  private sets: KeySet[] = [];
  private destroyed = false;
  private onShutdown = () => this.destroy();

  constructor(scene: Phaser.Scene, player: PlayerId, opts?: { acceptBothKeysets?: boolean }) {
    this.scene = scene;
    this.player = player;
    this.both = !!opts?.acceptBothKeysets;

    const own = player === 'p1' ? CONFIG.INPUT.P1_KEYS : CONFIG.INPUT.P2_KEYS;
    const other = player === 'p1' ? CONFIG.INPUT.P2_KEYS : CONFIG.INPUT.P1_KEYS;
    const a = makeKeys(scene, own);
    if (a) this.sets.push(a);
    if (this.both) {
      const b = makeKeys(scene, other);
      if (b) this.sets.push(b);
    }
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown);
  }

  read(): PlaneInput {
    const out = NO_INPUT();
    if (this.destroyed) return out;

    for (const s of this.sets) {
      if (s.up.isDown) out.up = true;
      if (s.down.isDown) out.down = true;
      if (s.left.isDown) out.left = true;
      if (s.right.isDown) out.right = true;
      if (s.fire.isDown) out.fire = true;
    }

    // Pads are looked up every call so pads connected mid-scene just work.
    const pads = connectedPads(this.scene);
    if (this.both) {
      pads.forEach(p => readPad(p, out));
    } else {
      const pad = pads[this.player === 'p1' ? 0 : 1];
      if (pad) readPad(pad, out);
    }
    return out;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown);
    const kb = this.scene.input?.keyboard;
    if (kb) {
      for (const s of this.sets) {
        (Object.keys(s) as (keyof PlaneInput)[]).forEach(k => kb.removeKey(s[k], false, true));
      }
    }
    this.sets = [];
  }
}

type PauseState = {
  keys: Phaser.Input.Keyboard.Key[];
  startWasDown: boolean;
  frame: number;
  result: boolean;
};
const pauseStates = new WeakMap<Phaser.Scene, PauseState>();

/** True once on the frame ESC / P / any pad's Start goes down. Safe to call several times per frame. */
export function pausePressed(scene: Phaser.Scene): boolean {
  let st = pauseStates.get(scene);
  if (!st) {
    const kb = scene.input.keyboard;
    st = {
      keys: kb ? CONFIG.INPUT.PAUSE_KEYS.map(k => kb.addKey(k, true)) : [],
      startWasDown: false,
      frame: -1,
      result: false
    };
    pauseStates.set(scene, st);
    const state = st;
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      pauseStates.delete(scene);
      const kb2 = scene.input?.keyboard;
      if (kb2) state.keys.forEach(k => kb2.removeKey(k, false, true));
    });
  }

  const frame = scene.game.getFrame();
  if (st.frame === frame) return st.result;
  st.frame = frame;

  let pressed = false;
  for (const k of st.keys) {
    if (Phaser.Input.Keyboard.JustDown(k)) pressed = true;
  }
  const startDown = connectedPads(scene).some(p => btn(p, CONFIG.INPUT.PAD_START_BUTTON));
  if (startDown && !st.startWasDown) pressed = true;
  st.startWasDown = startDown;

  st.result = pressed;
  return pressed;
}
