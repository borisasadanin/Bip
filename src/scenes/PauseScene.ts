import Phaser from 'phaser';
import { CONFIG } from '../config';
import { DEFAULT_SETUP } from '../players';
import type { MatchSetup } from '../types';

const OPTIONS = ['Resume', 'Restart', 'Menu'] as const;

export class PauseScene extends Phaser.Scene {
  private setup: MatchSetup = DEFAULT_SETUP;
  private index = 0;
  private openedAt = 0;
  private items: Phaser.GameObjects.Text[] = [];
  private padPrev: Record<string, boolean> = {};
  private done = false;

  constructor() {
    super('PauseScene');
  }

  init(data?: MatchSetup): void {
    this.setup = data && data.mode ? data : DEFAULT_SETUP;
    this.index = 0;
    this.done = false;
    this.items = [];
    this.padPrev = {};
  }

  create(): void {
    const W = CONFIG.DESIGN_WIDTH;
    const H = CONFIG.DESIGN_HEIGHT;
    this.openedAt = this.time.now;
    const font = CONFIG.UI.FONT;
    const stroke = CONFIG.UI.STROKE_COLOR;

    this.add.rectangle(W / 2, H / 2, W, H, 0x0b1b3a, 0.55).setDepth(CONFIG.DEPTH.OVERLAY);
    const panel = this.add.graphics().setDepth(CONFIG.DEPTH.OVERLAY);
    panel.fillStyle(0xfff6e0, 0.97).fillRoundedRect(W / 2 - 230, H / 2 - 200, 460, 400, 28);
    panel.lineStyle(6, 0x0b1b3a, 1).strokeRoundedRect(W / 2 - 230, H / 2 - 200, 460, 400, 28);

    const title = this.add.text(W / 2, H / 2 - 140, 'Paused', {
      fontFamily: font, fontSize: '64px', color: '#ffc21a', stroke, strokeThickness: CONFIG.UI.WIN_STROKE
    }).setOrigin(0.5).setDepth(CONFIG.DEPTH.OVERLAY);
    this.tweens.add({ targets: title, scale: 1.06, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.easeInOut' });

    OPTIONS.forEach((label, i) => {
      const t = this.add.text(W / 2, H / 2 - 40 + i * 62, label, {
        fontFamily: font, fontSize: `${CONFIG.UI.MENU_SIZE + 6}px`, color: '#0b1b3a'
      }).setOrigin(0.5).setDepth(CONFIG.DEPTH.OVERLAY);
      t.setInteractive({ useHandCursor: true });
      t.on('pointerover', () => { this.index = i; this.refresh(); });
      t.on('pointerup', () => this.choose(i));
      this.items.push(t);
    });

    this.add.text(W / 2, H / 2 + 165, 'ESC/P resume · R restart · M menu', {
      fontFamily: font, fontSize: '18px', color: '#5b6b8c'
    }).setOrigin(0.5).setDepth(CONFIG.DEPTH.OVERLAY);

    this.refresh();

    const kb = this.input.keyboard;
    if (kb) {
      const on = (key: string, fn: () => void) => kb.on(`keydown-${key}`, () => {
        if (this.guarded()) return;
        fn();
      });
      on('UP', () => this.move(-1));
      on('W', () => this.move(-1));
      on('DOWN', () => this.move(1));
      on('S', () => this.move(1));
      on('ENTER', () => this.choose(this.index));
      on('SPACE', () => this.choose(this.index));
      on('ESC', () => this.choose(0));
      on('P', () => this.choose(0));
      on('R', () => this.choose(1));
      on('M', () => this.choose(2));
    }
  }

  update(): void {
    const pads = this.input.gamepad?.gamepads ?? [];
    for (const pad of pads) {
      if (!pad) continue;
      const start = !!pad.buttons[9]?.pressed;
      const a = !!pad.buttons[0]?.pressed;
      const up = !!pad.buttons[12]?.pressed || pad.axes[1]?.getValue() < -0.6;
      const down = !!pad.buttons[13]?.pressed || pad.axes[1]?.getValue() > 0.6;
      const k = `p${pad.index}`;
      const edge = (name: string, v: boolean) => {
        const was = this.padPrev[k + name] ?? false;
        this.padPrev[k + name] = v;
        return v && !was;
      };
      const eStart = edge('s', start);
      const eA = edge('a', a);
      const eUp = edge('u', up);
      const eDown = edge('d', down);
      if (this.guarded()) continue;
      if (eStart) this.choose(0);
      else if (eA) this.choose(this.index);
      else if (eUp) this.move(-1);
      else if (eDown) this.move(1);
    }
  }

  private guarded(): boolean {
    return this.done || this.time.now - this.openedAt < CONFIG.UI.PAUSE_GUARD_MS;
  }

  private move(d: number): void {
    this.index = (this.index + d + OPTIONS.length) % OPTIONS.length;
    this.refresh();
  }

  private refresh(): void {
    this.items.forEach((t, i) => {
      const sel = i === this.index;
      t.setText(sel ? `> ${OPTIONS[i]} <` : OPTIONS[i]);
      t.setColor(sel ? '#e83b3b' : '#0b1b3a');
      t.setScale(sel ? 1.12 : 1);
    });
  }

  private choose(i: number): void {
    if (this.done) return;
    this.done = true;
    if (i === 0) {
      this.scene.resume('GameScene');
      this.scene.stop();
    } else if (i === 1) {
      const setup = this.setup;
      this.scene.stop('GameScene');
      this.scene.start('GameScene', setup); // also shuts this scene down
    } else {
      this.scene.stop('GameScene');
      this.scene.start('StartScene'); // also shuts this scene down
    }
  }
}
