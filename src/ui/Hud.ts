import Phaser from 'phaser';
import { CONFIG } from '../config';
import { planeFor } from '../players';
import type { MatchSetup, MatchStats, PlayerId, PowerupType } from '../types';

const PLAYERS: PlayerId[] = ['p1', 'p2'];

type Corner = {
  dir: number;
  x: number;
  score: Phaser.GameObjects.Text;
  bar: Phaser.GameObjects.Graphics;
  pips: Phaser.GameObjects.Graphics;
  cannon: Phaser.GameObjects.Graphics;
  power: Phaser.GameObjects.Graphics;
  powerIcon: Phaser.GameObjects.Image;
  powerFallback: Phaser.GameObjects.Text;
  scoreValue: number;
  rounds: number;
  lastCannon: number;
  lastPower: string;
};

const POWER_COLORS: Record<PowerupType, number> = {
  speed: 0xffd23f, shield: 0x4cd3ff, magnet: 0xff6ad5, reverse: 0xb06cff
};

export class Hud {
  private readonly scene: Phaser.Scene;
  private readonly setup: MatchSetup;
  private readonly corners = {} as Record<PlayerId, Corner>;
  private readonly badge: Phaser.GameObjects.Text;
  private badgeTween: Phaser.Tweens.Tween | null = null;
  private banner: Phaser.GameObjects.Container | null = null;
  private winner: Phaser.GameObjects.Container | null = null;

  constructor(scene: Phaser.Scene, setup: MatchSetup) {
    this.scene = scene;
    this.setup = setup;
    const U = CONFIG.UI;
    const W = CONFIG.DESIGN_WIDTH;
    const hud = CONFIG.DEPTH.HUD;

    PLAYERS.forEach(p => {
      const def = planeFor(setup, p);
      const dir = p === 'p1' ? 1 : -1;
      const x = p === 'p1' ? U.SCORE_MARGIN_X : W - U.SCORE_MARGIN_X;
      const ox = p === 'p1' ? 0 : 1;
      const y0 = U.SCORE_MARGIN_Y;

      // Plane icon facing inward.
      const icon = scene.add.image(x + dir * 36, y0 + U.HUD_ICON_H / 2, def.texture);
      const s = U.HUD_ICON_H / icon.height;
      icon.setScale(s);
      const facesRight = def.forwardAngle === 0;
      icon.setFlipX(p === 'p1' ? !facesRight : facesRight);
      icon.setScrollFactor(0).setDepth(hud);

      const label = this.text(x + dir * 84, y0 + U.HUD_ICON_H / 2, this.labelFor(p), U.HUD_LABEL_SIZE, def.css, ox, 0.5);

      const score = this.text(x, y0 + U.HUD_ICON_H + 24, '0', U.HUD_SCORE_SIZE, def.css, ox, 0.5);
      const bar = scene.add.graphics().setScrollFactor(0).setDepth(hud);
      const pips = scene.add.graphics().setScrollFactor(0).setDepth(hud);
      const cannon = scene.add.graphics().setScrollFactor(0).setDepth(hud);
      const power = scene.add.graphics().setScrollFactor(0).setDepth(hud);
      const powerIcon = scene.add.image(0, 0, 'particle').setScrollFactor(0).setDepth(hud).setVisible(false);
      const powerFallback = this.text(0, 0, '', 16, '#ffffff', 0.5, 0.5).setVisible(false);
      void label;

      this.corners[p] = {
        dir, x, score, bar, pips, cannon, power, powerIcon, powerFallback,
        scoreValue: 0, rounds: 0, lastCannon: -1, lastPower: ''
      };
      this.drawBar(p);
      this.drawPips(p);
      this.drawCannon(p, 1);
    });

    this.badge = this.text(W / 2, U.SCORE_MARGIN_Y + 20, '', 26, '#ffffff', 0.5, 0.5).setVisible(false);
  }

  // ---------- public API ----------

  setScores(p1: number, p2: number): void {
    const vals = { p1, p2 };
    PLAYERS.forEach(p => {
      const c = this.corners[p];
      c.scoreValue = vals[p];
      c.score.setText(String(vals[p]));
      this.drawBar(p);
    });
  }

  bump(player: PlayerId): void {
    const c = this.corners[player];
    this.scene.tweens.killTweensOf(c.score);
    c.score.setScale(1);
    c.score.setColor('#ffffff');
    this.scene.tweens.add({
      targets: c.score, scale: 1.6, duration: 110, yoyo: true, ease: 'Back.easeOut',
      onComplete: () => { c.score.setScale(1).setColor(planeFor(this.setup, player).css); }
    });
    this.scene.time.delayedCall(180, () => c.score.setColor(planeFor(this.setup, player).css));
  }

  getScoreAnchor(player: PlayerId): { x: number; y: number } {
    const c = this.corners[player];
    return { x: c.x + c.dir * 24, y: c.score.y };
  }

  setRounds(p1Rounds: number, p2Rounds: number): void {
    this.corners.p1.rounds = p1Rounds;
    this.corners.p2.rounds = p2Rounds;
    PLAYERS.forEach(p => this.drawPips(p));
  }

  setMatchPoint(player: PlayerId | null): void {
    this.badgeTween?.stop();
    this.badgeTween = null;
    if (!player) {
      this.badge.setVisible(false);
      return;
    }
    const isMatch = this.corners[player].rounds >= CONFIG.MATCH.ROUNDS_TO_WIN - 1;
    this.badge.setText(isMatch ? 'MATCH POINT' : 'ROUND POINT');
    this.badge.setColor(planeFor(this.setup, player).css).setVisible(true).setScale(1);
    this.badgeTween = this.scene.tweens.add({
      targets: this.badge, scale: 1.15, duration: 380, yoyo: true, repeat: -1, ease: 'Sine.easeInOut'
    });
  }

  setPowerup(player: PlayerId, type: PowerupType | null, remainingRatio: number): void {
    const c = this.corners[player];
    const px = c.x + c.dir * 150;
    const py = CONFIG.UI.SCORE_MARGIN_Y + CONFIG.UI.HUD_ICON_H + 24;
    c.power.clear();
    if (!type) {
      c.powerIcon.setVisible(false);
      c.powerFallback.setVisible(false);
      c.lastPower = '';
      return;
    }
    const r = 17;
    const color = POWER_COLORS[type];
    const key = `icon-${type}`;
    const ratio = Phaser.Math.Clamp(remainingRatio, 0, 1);
    c.power.fillStyle(0x0b1b3a, 0.55).fillCircle(px, py, r + 3);
    c.power.lineStyle(5, color, 1);
    c.power.beginPath();
    c.power.arc(px, py, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, false);
    c.power.strokePath();
    if (this.scene.textures.exists(key)) {
      c.powerIcon.setTexture(key).setPosition(px, py).setDisplaySize(22, 22).setVisible(true);
      c.powerFallback.setVisible(false);
    } else {
      c.powerIcon.setVisible(false);
      c.powerFallback.setText(type[0].toUpperCase()).setPosition(px, py).setVisible(true);
    }
    c.lastPower = type;
  }

  setCannon(player: PlayerId, readyRatio: number): void {
    const c = this.corners[player];
    const r = Math.round(Phaser.Math.Clamp(readyRatio, 0, 1) * 50) / 50;
    if (r === c.lastCannon) return;
    c.lastCannon = r;
    this.drawCannon(player, r);
  }

  showBanner(title: string, subtitle?: string, durationMs: number = CONFIG.UI.BANNER_MS): void {
    this.banner?.destroy();
    const W = CONFIG.DESIGN_WIDTH;
    const H = CONFIG.DESIGN_HEIGHT;
    const t = this.text(0, 0, title, 96, '#ffc21a', 0.5, 0.5, CONFIG.UI.WIN_STROKE + 2);
    const items: Phaser.GameObjects.GameObject[] = [t];
    if (subtitle) items.push(this.text(0, 70, subtitle, 32, '#ffffff', 0.5, 0.5));
    items.forEach(i => this.scene.children.remove(i));
    const box = this.scene.add.container(W / 2, H * 0.36, items)
      .setScrollFactor(0).setDepth(CONFIG.DEPTH.OVERLAY).setScale(0.2).setAlpha(0);
    this.banner = box;
    this.scene.tweens.add({ targets: box, scale: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: box, alpha: 0, scale: 1.25, delay: Math.max(0, durationMs - 240), duration: 240,
      onComplete: () => { if (this.banner === box) this.banner = null; box.destroy(); }
    });
  }

  showWinner(player: PlayerId, stats: MatchStats): void {
    this.hideWinner();
    const U = CONFIG.UI;
    const W = CONFIG.DESIGN_WIDTH;
    const H = CONFIG.DESIGN_HEIGHT;
    const def = planeFor(this.setup, player);
    const objs: Phaser.GameObjects.GameObject[] = [];
    const add = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.scene.children.remove(o);
      objs.push(o);
      return o;
    };

    add(this.scene.add.rectangle(W / 2, H / 2, W, H, 0x0b1b3a, 0.7));
    const panel = add(this.scene.add.graphics());
    panel.fillStyle(0xfff6e0, 0.97).fillRoundedRect(W / 2 - 400, 28, 800, H - 56, 30);
    panel.lineStyle(6, 0x0b1b3a, 1).strokeRoundedRect(W / 2 - 400, 28, 800, H - 56, 30);

    const title = add(this.text(W / 2 + 50, 84, `${def.name} wins!`, U.WIN_FONT_SIZE + 24, def.css, 0.5, 0.5, U.WIN_STROKE + 2));
    const plane = add(this.scene.add.image(W / 2 - 250, 90, def.texture));
    plane.setScale(120 / plane.height);
    plane.setFlipX(def.forwardAngle === 180);
    this.scene.tweens.add({ targets: plane, y: 76, angle: -6, yoyo: true, repeat: -1, duration: 650, ease: 'Sine.easeInOut' });
    this.scene.tweens.add({ targets: title, scale: 1.05, yoyo: true, repeat: -1, duration: 600, ease: 'Sine.easeInOut' });

    // Stats table
    const colX = [W / 2 - 330, W / 2 + 90, W / 2 + 250];
    const top = 176;
    const rowH = 36;
    const p1 = planeFor(this.setup, 'p1');
    const p2 = planeFor(this.setup, 'p2');
    add(this.text(colX[1], top, this.labelFor('p1'), 28, p1.css, 0.5, 0.5));
    add(this.text(colX[2], top, this.labelFor('p2'), 28, p2.css, 0.5, 0.5));
    const rows: { name: string; get: (s: MatchStats['p1']) => number; fmt?: (n: number) => string; higherBetter: boolean }[] = [
      { name: 'Points', get: s => s.points, higherBetter: true },
      { name: 'Own-colour pops', get: s => s.ownPops, higherBetter: true },
      { name: 'Gifts given', get: s => s.gifts, higherBetter: false },
      { name: 'Crashes', get: s => s.crashes, higherBetter: false },
      { name: 'Longest flight', get: s => s.longestFlightMs, fmt: n => `${(n / 1000).toFixed(1)}s`, higherBetter: true },
      { name: 'Power-ups', get: s => s.powerups, higherBetter: true },
      { name: 'Cannon hits', get: s => s.hits, higherBetter: true }
    ];
    rows.forEach((r, i) => {
      const y = top + 44 + i * rowH;
      const a = r.get(stats.p1);
      const b = r.get(stats.p2);
      const fmt = r.fmt ?? ((n: number) => String(n));
      const aWin = a !== b && (r.higherBetter ? a > b : a < b);
      const bWin = a !== b && (r.higherBetter ? b > a : b < a);
      add(this.text(colX[0], y, r.name, 24, '#0b1b3a', 0, 0.5, 0));
      add(this.text(colX[1], y, fmt(a), aWin ? 30 : 24, aWin ? '#e8a400' : '#5b6b8c', 0.5, 0.5, aWin ? 3 : 0));
      add(this.text(colX[2], y, fmt(b), bWin ? 30 : 24, bWin ? '#e8a400' : '#5b6b8c', 0.5, 0.5, bWin ? 3 : 0));
    });

    // Superlatives
    const lines: string[] = [];
    const pick = (label: string, fn: (s: MatchStats['p1']) => number, text: (who: string, v: number) => string) => {
      const a = fn(stats.p1);
      const b = fn(stats.p2);
      if (a === b || Math.max(a, b) <= 0) return;
      const who: PlayerId = a > b ? 'p1' : 'p2';
      void label;
      lines.push(text(this.labelFor(who), Math.max(a, b)));
    };
    pick('gifts', s => s.gifts, (w, v) => `Most generous: ${w} (gave away ${v})`);
    pick('crashes', s => s.crashes, (w, v) => `Crash-test pilot: ${w} (${v} crashes)`);
    pick('flight', s => s.longestFlightMs, (w, v) => `Ace of the skies: ${w} (${(v / 1000).toFixed(1)}s aloft)`);
    pick('hits', s => s.hits, (w, v) => `Confetti sniper: ${w} (${v} hits)`);
    pick('power', s => s.powerups, (w, v) => `Power-up hoarder: ${w} (${v})`);
    lines.slice(0, 3).forEach((l, i) => {
      add(this.text(W / 2, top + 44 + rows.length * rowH + 34 + i * 34, l, 24, '#0b1b3a', 0.5, 0.5, 0));
    });

    add(this.text(W / 2, H - 70, 'R = Rematch · M = Menu', U.WIN_HINT_FONT_SIZE, '#ffffff', 0.5, 0.5));

    const box = this.scene.add.container(0, 0, objs).setScrollFactor(0).setDepth(CONFIG.DEPTH.OVERLAY).setAlpha(0);
    this.winner = box;
    this.scene.tweens.add({ targets: box, alpha: 1, duration: U.OVERLAY_FADE_MS });
  }

  hideWinner(): void {
    if (this.winner) {
      this.scene.tweens.killTweensOf(this.winner);
      this.winner.destroy();
      this.winner = null;
    }
  }

  // ---------- internals ----------

  private labelFor(p: PlayerId): string {
    return p === 'p2' && this.setup.mode === 'cpu' ? 'CPU' : p.toUpperCase();
  }

  private text(
    x: number, y: number, str: string, size: number, color: string,
    ox = 0, oy = 0, stroke: number = CONFIG.UI.TEXT_STROKE
  ): Phaser.GameObjects.Text {
    return this.scene.add.text(x, y, str, {
      fontFamily: CONFIG.UI.FONT, fontSize: `${size}px`, color,
      stroke: CONFIG.UI.STROKE_COLOR, strokeThickness: stroke
    }).setOrigin(ox, oy).setScrollFactor(0).setDepth(CONFIG.DEPTH.HUD);
  }

  private drawBar(p: PlayerId): void {
    const c = this.corners[p];
    const U = CONFIG.UI;
    const def = planeFor(this.setup, p);
    const w = U.HUD_BAR_W;
    const h = U.HUD_BAR_H;
    const y = U.SCORE_MARGIN_Y + U.HUD_ICON_H + 24 + U.HUD_SCORE_SIZE / 2 + 4;
    const x0 = c.dir === 1 ? c.x : c.x - w;
    const ratio = Phaser.Math.Clamp(c.scoreValue / CONFIG.MATCH.SCORE_TO_WIN, 0, 1);
    c.bar.clear();
    c.bar.fillStyle(0x0b1b3a, 0.55).fillRoundedRect(x0 - 2, y - 2, w + 4, h + 4, 6);
    if (ratio > 0) {
      const fw = w * ratio;
      c.bar.fillStyle(def.color, 1).fillRoundedRect(c.dir === 1 ? x0 : x0 + w - fw, y, fw, h, 5);
    }
  }

  private drawPips(p: PlayerId): void {
    const c = this.corners[p];
    const U = CONFIG.UI;
    const def = planeFor(this.setup, p);
    const y = U.SCORE_MARGIN_Y + U.HUD_ICON_H / 2;
    const startX = c.x + c.dir * (84 + 56);
    c.pips.clear();
    for (let i = 0; i < CONFIG.MATCH.ROUNDS_TO_WIN; i++) {
      const x = startX + c.dir * i * 24;
      c.pips.fillStyle(0x0b1b3a, 0.55).fillCircle(x, y, 10);
      if (i < c.rounds) c.pips.fillStyle(def.color, 1).fillCircle(x, y, 8);
      c.pips.lineStyle(2, 0xffffff, 0.9).strokeCircle(x, y, 9);
    }
  }

  private drawCannon(p: PlayerId, ratio: number): void {
    const c = this.corners[p];
    const U = CONFIG.UI;
    const def = planeFor(this.setup, p);
    const x = c.x + c.dir * 100;
    const y = U.SCORE_MARGIN_Y + U.HUD_ICON_H + 24;
    const r = 13;
    c.cannon.clear();
    c.cannon.fillStyle(0x0b1b3a, 0.55).fillCircle(x, y, r + 3);
    if (ratio >= 1) {
      c.cannon.fillStyle(def.color, 1).fillCircle(x, y, r);
      c.cannon.fillStyle(0xffffff, 1).fillCircle(x, y, 4);
    } else {
      c.cannon.lineStyle(5, 0xffffff, 0.8);
      c.cannon.beginPath();
      c.cannon.arc(x, y, r - 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, false);
      c.cannon.strokePath();
    }
  }
}
