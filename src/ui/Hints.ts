import Phaser from 'phaser';
import { CONFIG } from '../config';
import type { MatchSetup, PlaneSnapshot, PlayerId } from '../types';
import { PlaneState } from '../types';

type TipId = 'takeoff' | 'dive' | 'stall' | 'colour';

/** Tips already shown during this page session (per player + tip). */
const shownThisSession = new Set<string>();

type Bubble = {
  tip: TipId;
  container: Phaser.GameObjects.Container;
  age: number;
};

type PlayerHintState = {
  bubble: Bubble | null;
  idleTime: number;
  flyTime: number;
  gap: number;
  wasGrounded: boolean;
};

export class Hints {
  private readonly scene: Phaser.Scene;
  private readonly enabled: boolean;
  private readonly players: PlayerId[];
  private readonly state: Record<PlayerId, PlayerHintState> = {
    p1: { bubble: null, idleTime: 0, flyTime: 0, gap: 0, wasGrounded: false },
    p2: { bubble: null, idleTime: 0, flyTime: 0, gap: 0, wasGrounded: false }
  };

  constructor(scene: Phaser.Scene, setup: MatchSetup) {
    this.scene = scene;
    let count = 0;
    try {
      count = Number(window.localStorage.getItem(CONFIG.HINTS.STORAGE_KEY) ?? '0') || 0;
      count += 1;
      window.localStorage.setItem(CONFIG.HINTS.STORAGE_KEY, String(count));
    } catch {
      count = 1;
    }
    this.enabled = count <= CONFIG.HINTS.MAX_MATCHES;
    this.players = setup.mode === 'cpu' ? ['p1'] : ['p1', 'p2'];
  }

  update(dt: number, planes: PlaneSnapshot[]): void {
    if (!this.enabled) return;
    for (const plane of planes) {
      if (!this.players.includes(plane.id)) continue;
      this.updatePlayer(dt, plane);
    }
  }

  destroy(): void {
    (['p1', 'p2'] as PlayerId[]).forEach(id => this.clearBubble(id));
  }

  private keyName(id: PlayerId): string {
    return id === 'p1' ? 'W' : 'UP';
  }

  private updatePlayer(dt: number, plane: PlaneSnapshot): void {
    const st = this.state[plane.id];
    const grounded = plane.state === PlaneState.GROUNDED;
    const crashed = plane.state === PlaneState.CRASHED;

    st.idleTime = grounded && plane.speed < 5 ? st.idleTime + dt : 0;
    st.flyTime = plane.state === PlaneState.FLYING ? st.flyTime + dt : st.flyTime;
    st.gap = Math.max(0, st.gap - dt);

    // Tip lifecycle
    if (st.bubble) {
      st.bubble.age += dt;
      const t = st.bubble.tip;
      const done =
        crashed ||
        st.bubble.age > CONFIG.HINTS.SHOW_S ||
        (t === 'takeoff' && !grounded) ||
        (t === 'stall' && !plane.stallImminent);
      if (done) {
        this.clearBubble(plane.id);
        st.gap = CONFIG.HINTS.GAP_S;
      } else {
        const pop = Math.min(1, st.bubble.age / 0.18);
        st.bubble.container.setPosition(plane.x, plane.y - CONFIG.HINTS.OFFSET_Y);
        st.bubble.container.setScale(0.6 + 0.4 * Phaser.Math.Easing.Back.Out(pop));
        st.bubble.container.setAlpha(Math.min(1, pop * 2));
      }
    }

    // Stall warning interrupts anything else.
    if (plane.stallImminent && !crashed && st.bubble?.tip !== 'stall' && this.canShow(plane.id, 'stall')) {
      this.clearBubble(plane.id);
      this.show(plane, 'stall', "Nose down or you'll stall!");
    }

    if (!st.bubble && st.gap <= 0 && !crashed) {
      if (grounded && st.idleTime > CONFIG.HINTS.IDLE_GROUNDED_S && this.canShow(plane.id, 'takeoff')) {
        this.show(plane, 'takeoff', `Hold ${this.keyName(plane.id)} to take off!`);
      } else if (plane.state === PlaneState.FLYING && st.wasGrounded && this.canShow(plane.id, 'dive') && st.flyTime > 0.3) {
        this.show(plane, 'dive', 'Dive to gain speed!');
      } else if (st.flyTime > CONFIG.HINTS.FIRST_TIP_DELAY_S && this.canShow(plane.id, 'colour')) {
        this.show(plane, 'colour', 'Pop YOUR colour!');
      }
    }
    if (grounded) st.wasGrounded = true;
  }

  private canShow(id: PlayerId, tip: TipId): boolean {
    return !shownThisSession.has(`${id}:${tip}`);
  }

  private show(plane: PlaneSnapshot, tip: TipId, message: string): void {
    shownThisSession.add(`${plane.id}:${tip}`);
    const text = this.scene.add.text(0, 0, message, {
      fontFamily: CONFIG.UI.FONT,
      fontSize: `${CONFIG.HINTS.FONT_SIZE}px`,
      color: '#0b1b3a'
    }).setOrigin(0.5, 0.5);
    const w = text.width + 26;
    const h = text.height + 12;
    const g = this.scene.add.graphics();
    g.fillStyle(0xffffff, 0.95);
    g.lineStyle(3, plane.color, 1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 14);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 14);
    g.fillTriangle(-8, h / 2 - 1, 8, h / 2 - 1, 0, h / 2 + 10);
    const container = this.scene.add.container(plane.x, plane.y - CONFIG.HINTS.OFFSET_Y, [g, text]);
    container.setDepth(CONFIG.DEPTH.HUD).setAlpha(0).setScale(0.6);
    this.state[plane.id].bubble = { tip, container, age: 0 };
  }

  private clearBubble(id: PlayerId): void {
    const st = this.state[id];
    if (st.bubble) {
      st.bubble.container.destroy();
      st.bubble = null;
    }
  }
}
