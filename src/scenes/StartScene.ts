import Phaser from 'phaser';
import { CONFIG } from '../config';
import { Environment } from '../world/Environment';
import { DEFAULT_SETUP, PLANES, PLANE_ORDER, planeFor, preloadSharedAssets } from '../players';
import type { GameMode, MatchSetup, PlaneId, PlayerId } from '../types';

const TOP = 235;
const PANEL_H = 320;
const PANEL_W = 300;
const TITLE = 'Biplane Bash';
const TITLE_COLORS = ['#ff4a3d', '#ffc21a', '#3d8bff'];
const BALLOON_KEYS = ['balloon-red', 'balloon-yellow', 'balloon-blue', 'balloon-rainbow'];

type Flyer = { img: Phaser.GameObjects.Image; speed: number; baseY: number; phase: number; dir: number };
type RisingBalloon = { img: Phaser.GameObjects.Image; vy: number; baseX: number; phase: number };
type PanelView = {
  g: Phaser.GameObjects.Graphics;
  header: Phaser.GameObjects.Text;
  plane: Phaser.GameObjects.Image;
  name: Phaser.GameObjects.Text;
  arrows: Phaser.GameObjects.Text[];
  keyObjs: Phaser.GameObjects.GameObject[];
  cpuNote: Phaser.GameObjects.Text;
  baseScale: number;
  cx: number;
};

function loadSetup(): MatchSetup {
  try {
    const raw = window.localStorage.getItem(CONFIG.UI.SETUP_STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<MatchSetup>;
      if (
        (s.mode === 'pvp' || s.mode === 'cpu') &&
        s.p1Plane && s.p2Plane && s.p1Plane in PLANES && s.p2Plane in PLANES && s.p1Plane !== s.p2Plane
      ) {
        return { mode: s.mode, p1Plane: s.p1Plane, p2Plane: s.p2Plane };
      }
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_SETUP };
}

export class StartScene extends Phaser.Scene {
  private setup: MatchSetup = { ...DEFAULT_SETUP };
  private env!: Environment;
  private t = 0;
  private starting = false;
  private flyers: Flyer[] = [];
  private balloons: RisingBalloon[] = [];
  private balloonTimer = 0;
  private titleChars: Phaser.GameObjects.Text[] = [];
  private panels = {} as Record<PlayerId, PanelView>;
  private modeG!: Phaser.GameObjects.Graphics;
  private modeTexts: Phaser.GameObjects.Text[] = [];
  private ruleIcons: { img: Phaser.GameObjects.Image; role: 'mine' | 'theirs' | 'fixed' }[] = [];
  private prompt!: Phaser.GameObjects.Text;
  private padPrev: Record<string, boolean> = {};

  constructor() {
    super('StartScene');
  }

  init(data?: Partial<MatchSetup>): void {
    const stored = loadSetup();
    this.setup = data && data.mode && data.p1Plane && data.p2Plane && data.p1Plane !== data.p2Plane
      ? { mode: data.mode, p1Plane: data.p1Plane, p2Plane: data.p2Plane }
      : stored;
    this.starting = false;
    this.t = 0;
    this.flyers = [];
    this.balloons = [];
    this.titleChars = [];
    this.modeTexts = [];
    this.ruleIcons = [];
    this.padPrev = {};
    this.balloonTimer = 0;
  }

  preload(): void {
    preloadSharedAssets(this);
  }

  create(): void {
    const W = CONFIG.DESIGN_WIDTH;
    this.env = new Environment(this, { withHouse: false });

    this.createDecor();
    this.createTitle();
    this.createModeSelect();
    this.panels.p1 = this.createPanel('p1', 40 + PANEL_W / 2);
    this.panels.p2 = this.createPanel('p2', W - 40 - PANEL_W / 2);
    this.createRules();

    this.prompt = this.label(W / 2, 588, 'Press SPACE or ENTER to start', 34, '#ffffff', 0.5, 0.5);
    this.tweens.add({ targets: this.prompt, scale: 1.08, yoyo: true, repeat: -1, duration: 520, ease: 'Sine.easeInOut' });
    this.label(
      W / 2, 626,
      'Hold UP on the ground to take off · dive to gain speed · climb too steep and you stall · ESC = pause',
      18, '#fff6e0', 0.5, 0.5, 3
    );

    this.bindInput();
    this.enforcePlanes();
    this.refresh(false);
  }

  update(_time: number, delta: number): void {
    const dt = delta / 1000;
    this.t += dt;
    this.env.update(dt);
    this.updateDecor(dt);
    this.updateTitle();
    (['p1', 'p2'] as PlayerId[]).forEach((p, i) => {
      const v = this.panels[p];
      v.plane.y = TOP + 100 + Math.sin(this.t * 2 + i * 1.7) * 5;
      v.plane.angle = Math.sin(this.t * 1.6 + i) * 3;
    });
    this.pollGamepads();
  }

  // ---------- construction ----------

  private label(
    x: number, y: number, str: string, size: number, color: string,
    ox = 0.5, oy = 0.5, stroke: number = CONFIG.UI.TEXT_STROKE
  ): Phaser.GameObjects.Text {
    return this.add.text(x, y, str, {
      fontFamily: CONFIG.UI.FONT, fontSize: `${size}px`, color,
      stroke: CONFIG.UI.STROKE_COLOR, strokeThickness: stroke
    }).setOrigin(ox, oy).setDepth(CONFIG.DEPTH.HUD);
  }

  private fitImage(img: Phaser.GameObjects.Image, maxW: number, maxH: number): number {
    const s = Math.min(maxW / img.width, maxH / img.height);
    img.setScale(s);
    return s;
  }

  private createDecor(): void {
    const W = CONFIG.DESIGN_WIDTH;
    PLANE_ORDER.forEach((id, i) => {
      const def = PLANES[id];
      const img = this.add.image(0, 0, def.texture).setDepth(CONFIG.DEPTH.PLANE);
      this.fitImage(img, 110, 56);
      const dir = i % 2 === 0 ? 1 : -1;
      img.x = Phaser.Math.Between(0, W);
      const baseY = 60 + i * 55;
      img.y = baseY;
      this.flyers.push({ img, speed: 70 + i * 25, baseY, phase: i * 2, dir });
      img.setFlipX(dir > 0 ? def.forwardAngle === 180 : def.forwardAngle === 0);
    });

    const piglet = this.add.image(CONFIG.DESIGN_WIDTH - 62, CONFIG.DESIGN_HEIGHT - 52, 'piglet')
      .setOrigin(0.5, 1).setDepth(CONFIG.DEPTH.CLOUD);
    this.fitImage(piglet, 90, 118);
    this.tweens.add({ targets: piglet, angle: { from: -7, to: 7 }, yoyo: true, repeat: -1, duration: 520, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: piglet, y: piglet.y - 8, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.easeInOut' });
  }

  private spawnBalloon(initial = false): void {
    const key = Phaser.Utils.Array.GetRandom(BALLOON_KEYS);
    const img = this.add.image(0, 0, key).setDepth(CONFIG.DEPTH.BALLOON);
    this.fitImage(img, 70, 100);
    const baseX = Phaser.Math.Between(30, CONFIG.DESIGN_WIDTH - 30);
    img.setPosition(baseX, initial ? Phaser.Math.Between(100, CONFIG.DESIGN_HEIGHT) : CONFIG.DESIGN_HEIGHT + 80);
    this.balloons.push({ img, vy: Phaser.Math.Between(45, 95), baseX, phase: Math.random() * 6 });
  }

  private updateDecor(dt: number): void {
    const W = CONFIG.DESIGN_WIDTH;
    for (const f of this.flyers) {
      f.img.x += f.dir * f.speed * dt;
      if (f.dir > 0 && f.img.x > W + 100) f.img.x = -100;
      if (f.dir < 0 && f.img.x < -100) f.img.x = W + 100;
      f.img.y = f.baseY + Math.sin(this.t * 1.4 + f.phase) * 18;
      f.img.angle = Math.sin(this.t * 1.4 + f.phase + 0.8) * 6 * -f.dir;
    }
    this.balloonTimer -= dt;
    if (this.balloonTimer <= 0) {
      this.spawnBalloon();
      this.balloonTimer = Phaser.Math.FloatBetween(0.8, 1.8);
    }
    for (let i = this.balloons.length - 1; i >= 0; i--) {
      const b = this.balloons[i];
      b.img.y -= b.vy * dt;
      b.img.x = b.baseX + Math.sin(this.t * 1.2 + b.phase) * 14;
      if (b.img.y < -120) {
        b.img.destroy();
        this.balloons.splice(i, 1);
      }
    }
  }

  private createTitle(): void {
    const W = CONFIG.DESIGN_WIDTH;
    const size = CONFIG.UI.TITLE_SIZE;
    const chars = TITLE.split('');
    const texts = chars.map((ch, i) => this.label(0, 0, ch === ' ' ? '' : ch, size, TITLE_COLORS[i % 3], 0, 0.5, 10));
    const widths = chars.map((ch, i) => (ch === ' ' ? size * 0.3 : texts[i].width));
    const total = widths.reduce((a, b) => a + b, 0);
    let x = W / 2 - total / 2;
    texts.forEach((t, i) => {
      t.setPosition(x + widths[i] / 2, 72).setOrigin(0.5, 0.5);
      x += widths[i];
    });
    this.titleChars = texts;
    this.label(W / 2, 140, 'Two-player biplane duel. Pop balloons, dodge crashes, outsmart your rival!', 22, '#fff6e0', 0.5, 0.5, 4);
  }

  private updateTitle(): void {
    this.titleChars.forEach((t, i) => {
      t.y = 72 + Math.sin(this.t * 3 + i * 0.55) * 7;
      t.angle = Math.sin(this.t * 2.2 + i * 0.7) * 4;
    });
  }

  private createModeSelect(): void {
    const cx = CONFIG.DESIGN_WIDTH / 2;
    this.modeG = this.add.graphics().setDepth(CONFIG.DEPTH.HUD - 1);
    const labels: [string, GameMode][] = [['2 Players', 'pvp'], ['vs Computer', 'cpu']];
    labels.forEach(([text, mode], i) => {
      const t = this.label(cx + (i === 0 ? -130 : 130), 190, text, CONFIG.UI.MENU_SIZE, '#ffffff', 0.5, 0.5);
      t.setInteractive({ useHandCursor: true });
      t.on('pointerup', () => this.setMode(mode));
      this.modeTexts.push(t);
    });
  }

  private createPanel(p: PlayerId, cx: number): PanelView {
    const D = CONFIG.DEPTH.HUD;
    const g = this.add.graphics().setDepth(D - 1);
    const header = this.label(cx, TOP + 26, '', 26, '#ffffff');
    const plane = this.add.image(cx, TOP + 100, PLANES.red.texture).setDepth(D);
    const name = this.label(cx, TOP + 160, '', 24, '#ffffff');
    const arrows = [-1, 1].map(dir => {
      const a = this.label(cx + dir * 125, TOP + 100, dir < 0 ? '<' : '>', 44, '#ffffff');
      a.setInteractive({ useHandCursor: true });
      a.on('pointerup', () => this.cycle(p, dir));
      return a;
    });
    plane.setInteractive({ useHandCursor: true });
    plane.on('pointerup', () => this.cycle(p, 1));

    const keyObjs: Phaser.GameObjects.GameObject[] = [];
    const rows: [string, string[]][] = p === 'p1'
      ? [['Pitch', ['W', 'S']], ['Flip / pick', ['A', 'D']], ['Fire', ['SPACE']]]
      : [['Pitch', ['↑', '↓']], ['Flip / pick', ['←', '→']], ['Fire', ['ENTER']]];
    rows.forEach(([lab, caps], i) => {
      const y = TOP + 212 + i * 38;
      keyObjs.push(this.label(cx - PANEL_W / 2 + 18, y, lab, 18, '#fff6e0', 0, 0.5, 3));
      let x = cx + PANEL_W / 2 - 18;
      for (let k = caps.length - 1; k >= 0; k--) {
        const cap = this.makeCap(x, y, caps[k]);
        keyObjs.push(...cap.objs);
        x -= cap.width + 6;
      }
    });
    const cpuNote = this.label(cx, TOP + 250, 'The computer picks a\ndifferent plane for itself', 20, '#fff6e0', 0.5, 0.5, 3)
      .setAlign('center');
    return { g, header, plane, name, arrows, keyObjs, cpuNote, baseScale: 1, cx };
  }

  /** Little key-cap icon whose right edge is at x. */
  private makeCap(rightX: number, y: number, label: string): { objs: Phaser.GameObjects.GameObject[]; width: number } {
    const D = CONFIG.DEPTH.HUD;
    const txt = this.add.text(0, 0, label, {
      fontFamily: CONFIG.UI.FONT, fontSize: '18px', color: '#0b1b3a'
    }).setOrigin(0.5).setDepth(D + 1);
    const w = Math.max(32, txt.width + 16);
    const h = 30;
    const cx = rightX - w / 2;
    txt.setPosition(cx, y - 2);
    const g = this.add.graphics().setDepth(D);
    g.fillStyle(0x0b1b3a, 1).fillRoundedRect(cx - w / 2, y - h / 2 + 3, w, h, 7);
    g.fillStyle(0xfff6e0, 1).fillRoundedRect(cx - w / 2, y - h / 2, w, h - 2, 7);
    g.lineStyle(2, 0x0b1b3a, 1).strokeRoundedRect(cx - w / 2, y - h / 2, w, h - 2, 7);
    return { objs: [g, txt], width: w };
  }

  private createRules(): void {
    const cx = CONFIG.DESIGN_WIDTH / 2;
    const D = CONFIG.DEPTH.HUD;
    const g = this.add.graphics().setDepth(D - 1);
    const w = 500;
    g.fillStyle(0x0b1b3a, 0.5).fillRoundedRect(cx - w / 2, TOP, w, PANEL_H, 22);
    g.lineStyle(3, 0xffffff, 0.7).strokeRoundedRect(cx - w / 2, TOP, w, PANEL_H, 22);
    this.label(cx, TOP + 26, 'How to win', 26, '#ffc21a');

    const rows: { role: 'mine' | 'theirs' | 'fixed'; key: string; text: string }[] = [
      { role: 'mine', key: '', text: 'Pop YOUR colour: +1 for you' },
      { role: 'theirs', key: '', text: 'Pop THEIR colour: +1 for them' },
      { role: 'fixed', key: 'balloon-rainbow', text: 'Rainbow: speed, shield, magnet, reverse' },
      { role: 'fixed', key: 'big-balloon', text: 'Hot-air: envelope +3, basket = crash' },
      { role: 'fixed', key: 'plane-red', text: 'Crash = +1 for them. Bump from above = +1' }
    ];
    rows.forEach((r, i) => {
      const y = TOP + 70 + i * 44;
      const img = this.add.image(cx - w / 2 + 40, y, r.key || 'balloon-red').setDepth(D);
      this.fitImage(img, 40, 40);
      this.ruleIcons.push({ img, role: r.role });
      if (r.key === 'plane-red') img.setTexture(PLANES.red.texture);
      this.label(cx - w / 2 + 74, y, r.text, 19, '#ffffff', 0, 0.5, 3);
    });
    this.label(
      cx, TOP + PANEL_H - 28,
      `First to ${CONFIG.MATCH.SCORE_TO_WIN} wins a round · best of ${CONFIG.MATCH.ROUNDS_TO_WIN * 2 - 1} · confetti stuns`,
      17, '#fff6e0', 0.5, 0.5, 3
    );
  }

  // ---------- state ----------

  private bindInput(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    kb.on('keydown-A', () => this.cycle('p1', -1));
    kb.on('keydown-D', () => this.cycle('p1', 1));
    kb.on('keydown-LEFT', () => this.cycle(this.setup.mode === 'cpu' ? 'p1' : 'p2', -1));
    kb.on('keydown-RIGHT', () => this.cycle(this.setup.mode === 'cpu' ? 'p1' : 'p2', 1));
    ['W', 'S', 'UP', 'DOWN', 'TAB'].forEach(k => kb.on(`keydown-${k}`, (e?: KeyboardEvent) => {
      e?.preventDefault();
      this.setMode(this.setup.mode === 'pvp' ? 'cpu' : 'pvp');
    }));
    kb.on('keydown-SPACE', () => this.start());
    kb.on('keydown-ENTER', () => this.start());
  }

  private pollGamepads(): void {
    const pads = this.input.gamepad?.gamepads ?? [];
    for (const pad of pads) {
      if (!pad) continue;
      const edge = (name: string, v: boolean) => {
        const k = `${pad.index}${name}`;
        const was = this.padPrev[k] ?? false;
        this.padPrev[k] = v;
        return v && !was;
      };
      const x = pad.axes[0]?.getValue() ?? 0;
      const y = pad.axes[1]?.getValue() ?? 0;
      const left = edge('l', !!pad.buttons[14]?.pressed || x < -0.6);
      const right = edge('r', !!pad.buttons[15]?.pressed || x > 0.6);
      const vert = edge('v', !!pad.buttons[12]?.pressed || !!pad.buttons[13]?.pressed || Math.abs(y) > 0.6);
      const a = edge('a', !!pad.buttons[0]?.pressed || !!pad.buttons[9]?.pressed);
      const who: PlayerId = pad.index === 1 && this.setup.mode === 'pvp' ? 'p2' : 'p1';
      if (left) this.cycle(who, -1);
      if (right) this.cycle(who, 1);
      if (vert) this.setMode(this.setup.mode === 'pvp' ? 'cpu' : 'pvp');
      if (a) this.start();
    }
  }

  private setMode(mode: GameMode): void {
    if (this.setup.mode === mode) return;
    this.setup.mode = mode;
    this.enforcePlanes();
    this.refresh(true);
  }

  private cycle(player: PlayerId, dir: number): void {
    if (this.starting) return;
    const n = PLANE_ORDER.length;
    const cpu = this.setup.mode === 'cpu';
    if (cpu && player === 'p2') return;
    const key = player === 'p1' ? 'p1Plane' : 'p2Plane';
    const other: PlaneId = player === 'p1' ? this.setup.p2Plane : this.setup.p1Plane;
    let i = PLANE_ORDER.indexOf(this.setup[key]);
    do {
      i = (i + dir + n) % n;
    } while (!cpu && PLANE_ORDER[i] === other);
    this.setup[key] = PLANE_ORDER[i];
    this.enforcePlanes();
    this.refresh(true, player);
  }

  /** Keep the two planes distinct; in cpu mode the bot takes the next plane after the human's. */
  private enforcePlanes(): void {
    const n = PLANE_ORDER.length;
    const i1 = PLANE_ORDER.indexOf(this.setup.p1Plane);
    if (this.setup.mode === 'cpu' || this.setup.p1Plane === this.setup.p2Plane) {
      this.setup.p2Plane = PLANE_ORDER[(i1 + 1) % n];
    }
  }

  private refresh(animate: boolean, changed?: PlayerId): void {
    const cpu = this.setup.mode === 'cpu';

    // Mode buttons
    this.modeG.clear();
    this.modeTexts.forEach((t, i) => {
      const sel = (i === 0) === !cpu;
      t.setColor(sel ? '#0b1b3a' : '#ffffff').setStroke(sel ? '#ffffff' : CONFIG.UI.STROKE_COLOR, sel ? 0 : CONFIG.UI.TEXT_STROKE);
      const w = t.width + 40;
      const h = 52;
      this.modeG.fillStyle(sel ? 0xffc21a : 0x0b1b3a, sel ? 1 : 0.45).fillRoundedRect(t.x - w / 2, t.y - h / 2, w, h, 26);
      this.modeG.lineStyle(3, 0x0b1b3a, 1).strokeRoundedRect(t.x - w / 2, t.y - h / 2, w, h, 26);
    });

    (['p1', 'p2'] as PlayerId[]).forEach(p => {
      const v = this.panels[p];
      const def = planeFor(this.setup, p);
      v.header.setText(p === 'p1' ? 'PLAYER 1' : cpu ? 'COMPUTER' : 'PLAYER 2').setColor(def.css);
      v.name.setText(`${def.name} plane`).setColor(def.css);
      v.plane.setTexture(def.texture);
      v.baseScale = this.fitImage(v.plane, 170, 84);
      const faceRight = p === 'p1';
      v.plane.setFlipX(faceRight ? def.forwardAngle === 180 : def.forwardAngle === 0);
      const locked = cpu && p === 'p2';
      v.arrows.forEach(a => a.setVisible(!locked).setColor(def.css));
      v.keyObjs.forEach(o => (o as Phaser.GameObjects.Text).setVisible(!locked));
      v.cpuNote.setVisible(locked);
      v.g.clear();
      v.g.fillStyle(0x0b1b3a, 0.5).fillRoundedRect(v.cx - PANEL_W / 2, TOP, PANEL_W, PANEL_H, 22);
      v.g.lineStyle(5, def.color, 1).strokeRoundedRect(v.cx - PANEL_W / 2, TOP, PANEL_W, PANEL_H, 22);
      if (animate && (p === changed || changed === undefined)) {
        this.tweens.add({
          targets: v.plane, scaleX: v.baseScale * 1.3, scaleY: v.baseScale * 1.3,
          duration: 160, ease: 'Back.easeOut', yoyo: true
        });
      }
    });

    this.ruleIcons.forEach(r => {
      if (r.role === 'fixed') return;
      const def = planeFor(this.setup, r.role === 'mine' ? 'p1' : 'p2');
      r.img.setTexture(def.balloonTexture);
      this.fitImage(r.img, 40, 40);
    });
  }

  private start(): void {
    if (this.starting) return;
    this.starting = true;
    const setup: MatchSetup = { ...this.setup };
    try {
      window.localStorage.setItem(CONFIG.UI.SETUP_STORAGE_KEY, JSON.stringify(setup));
    } catch { /* ignore */ }
    this.scene.start('GameScene', setup);
  }
}
