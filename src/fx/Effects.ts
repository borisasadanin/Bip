import Phaser from 'phaser';
import { CONFIG } from '../config';
import { clamp, degToRad, randRange } from '../utils/math';
import type { PlaneSnapshot, PlayerId } from '../types';

type PlaneFx = {
  exhaust: Phaser.GameObjects.Particles.ParticleEmitter;
  smoke: Phaser.GameObjects.Particles.ParticleEmitter;
  warn: Phaser.GameObjects.Particles.ParticleEmitter;
  mark: Phaser.GameObjects.Text;
  accExhaust: number;
  accSmoke: number;
  accWarn: number;
  accStreak: number;
  markTime: number;
};

const FX = CONFIG.FX;
const D = CONFIG.DEPTH;

/** All juice: pops, crashes, parachutes, trails, banners, confetti. */
export class Effects {
  private scene: Phaser.Scene;
  private objects = new Set<Phaser.GameObjects.GameObject>();
  private tweens = new Set<Phaser.Tweens.Tween>();
  private timers = new Set<Phaser.Time.TimerEvent>();
  private planeFx = new Map<PlayerId, PlaneFx>();
  private frozenUntil = 0;
  private freezeTimer?: Phaser.Time.TimerEvent;
  private frozen = false;
  private alive = true;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    Effects.createTextures(scene);
  }

  // ---------------------------------------------------------------- textures
  static createTextures(scene: Phaser.Scene): void {
    const make = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
      if (scene.textures.exists(key)) return;
      const g = scene.make.graphics({ x: 0, y: 0 }, false);
      draw(g);
      g.generateTexture(key, w, h);
      g.destroy();
    };
    make('fx-dot', 16, 16, g => {
      g.fillStyle(0xffffff, 1);
      g.fillCircle(8, 8, 8);
    });
    make('fx-puff', 32, 32, g => {
      g.fillStyle(0xffffff, 0.35);
      g.fillCircle(16, 16, 16);
      g.fillStyle(0xffffff, 0.65);
      g.fillCircle(16, 16, 11);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(16, 16, 6);
    });
    make('fx-ring', 64, 64, g => {
      g.lineStyle(5, 0xffffff, 1);
      g.strokeCircle(32, 32, 28);
    });
    make('fx-star', 32, 32, g => {
      g.fillStyle(0xffffff, 1);
      const pts: Phaser.Math.Vector2[] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 15 : 6;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push(new Phaser.Math.Vector2(16 + Math.cos(a) * r, 16 + Math.sin(a) * r));
      }
      g.fillPoints(pts, true);
    });
    make('fx-rect', 12, 7, g => {
      g.fillStyle(0xffffff, 1);
      g.fillRect(0, 0, 12, 7);
    });
    make('fx-streak', 64, 4, g => {
      g.fillStyle(0xffffff, 0.15);
      g.fillRect(0, 0, 64, 4);
      g.fillStyle(0xffffff, 0.55);
      g.fillRect(24, 0, 40, 4);
      g.fillStyle(0xffffff, 0.95);
      g.fillRect(48, 1, 16, 2);
    });
    make('fx-string', 4, 30, g => {
      g.fillStyle(0xffffff, 1);
      g.fillRect(1, 0, 2, 30);
    });
  }

  // ---------------------------------------------------------------- tracking
  private track<T extends Phaser.GameObjects.GameObject>(go: T): T {
    this.objects.add(go);
    go.once(Phaser.GameObjects.Events.DESTROY, () => this.objects.delete(go));
    return go;
  }

  private tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Phaser.Tweens.Tween {
    const tw = this.scene.tweens.add(config);
    this.tweens.add(tw);
    const done = () => this.tweens.delete(tw);
    tw.once('complete', done);
    tw.once('stop', done);
    return tw;
  }

  private counter(ms: number, onUpdate: (t: number) => void, onComplete?: () => void): void {
    const tw = this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: ms,
      onUpdate: t => onUpdate(t.getValue() ?? 0),
      onComplete: () => onComplete?.()
    });
    this.tweens.add(tw);
    const done = () => this.tweens.delete(tw);
    tw.once('complete', done);
    tw.once('stop', done);
  }

  private later(ms: number, fn: () => void): Phaser.Time.TimerEvent {
    const ev = this.scene.time.delayedCall(ms, () => {
      this.timers.delete(ev);
      fn();
    });
    this.timers.add(ev);
    return ev;
  }

  /** Remove a one-shot emitter once its particles are gone. */
  private disposeLater(emitter: Phaser.GameObjects.Particles.ParticleEmitter, ms: number): void {
    this.later(ms, () => {
      if (emitter.scene) emitter.destroy();
    });
  }

  private burst(
    x: number,
    y: number,
    key: string,
    count: number,
    cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig,
    depth: number,
    life: number
  ): void {
    const e = this.track(
      this.scene.add.particles(x, y, key, { ...cfg, emitting: false, lifespan: life })
    );
    e.setDepth(depth);
    e.explode(count);
    this.disposeLater(e, life + FX.CLEAR_DELAY + 100);
  }

  private text(x: number, y: number, str: string, size: number, fill: string, stroke: string, depth: number) {
    const t = this.track(
      this.scene.add.text(x, y, str, {
        fontFamily: FX.FONT,
        fontSize: `${size}px`,
        fontStyle: 'bold',
        color: fill,
        stroke,
        strokeThickness: FX.POPUP_STROKE
      })
    );
    t.setOrigin(0.5).setDepth(depth);
    // Keep comic words fully on screen (events near the wrap edge would be clipped).
    const pad = 8;
    const halfW = t.width * 0.5;
    const halfH = t.height * 0.5;
    t.x = Phaser.Math.Clamp(t.x, halfW + pad, CONFIG.DESIGN_WIDTH - halfW - pad);
    t.y = Phaser.Math.Clamp(t.y, halfH + pad, CONFIG.DESIGN_HEIGHT - halfH - pad);
    return t;
  }

  private hex(c: number): string {
    return `#${c.toString(16).padStart(6, '0')}`;
  }

  private darker(c: number, f = 0.55): number {
    const r = Math.floor(((c >> 16) & 255) * f);
    const g = Math.floor(((c >> 8) & 255) * f);
    const b = Math.floor((c & 255) * f);
    return (r << 16) | (g << 8) | b;
  }

  // ---------------------------------------------------------------- hit-stop
  isFrozen(): boolean {
    return this.frozen;
  }

  hitstop(ms: number): void {
    if (!this.alive) return;
    const dur = clamp(ms, 0, FX.HITSTOP_MAX_MS);
    if (dur <= 0) return;
    const now = performance.now();
    const until = now + dur;
    if (this.frozen && until <= this.frozenUntil) return;
    this.frozenUntil = until;
    if (!this.frozen) {
      this.frozen = true;
      this.scene.physics.world.pause();
    }
    this.freezeTimer?.remove(false);
    if (this.freezeTimer) this.timers.delete(this.freezeTimer);
    // Real-time based so it is not stretched by scene time scale.
    this.freezeTimer = this.later(until - now, () => this.endFreeze());
  }

  private endFreeze(): void {
    if (!this.frozen) return;
    this.frozen = false;
    this.freezeTimer = undefined;
    if (this.scene.physics?.world) this.scene.physics.world.resume();
  }

  // ---------------------------------------------------------------- balloon pop
  balloonPop(x: number, y: number, color: number): void {
    if (!this.alive) return;
    const depth = D.PLANE + 1;
    this.burst(x, y, 'fx-dot', FX.POP_COUNT, {
      speed: { min: FX.POP_SPEED_MIN * 1.4, max: FX.POP_SPEED_MAX * 2 },
      angle: { min: FX.POP_ANGLE_MIN, max: FX.POP_ANGLE_MAX },
      scale: { start: FX.POP_SCALE_START * 0.8, end: FX.POP_SCALE_END },
      tint: [color, color, 0xffffff],
      gravityY: 220
    }, depth, FX.POP_LIFESPAN);
    this.burst(x, y, 'fx-star', FX.POP_SPARKLES, {
      speed: { min: 60, max: 240 },
      angle: { min: 0, max: 360 },
      scale: { start: 0.8, end: 0 },
      rotate: { min: 0, max: 360 },
      tint: 0xffffff
    }, depth + 1, FX.POP_LIFESPAN + 100);

    const ring = this.track(this.scene.add.image(x, y, 'fx-ring').setTint(color).setDepth(depth).setScale(0.2));
    this.tween({
      targets: ring,
      scale: FX.POP_RING_SCALE,
      alpha: 0,
      duration: FX.POP_RING_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy()
    });

    // The string flutters down.
    const str = this.track(this.scene.add.image(x, y + 14, 'fx-string').setTint(0xffffff).setDepth(depth).setOrigin(0.5, 0));
    this.tween({
      targets: str,
      y: y + 14 + FX.POP_STRING_DROP,
      alpha: 0,
      duration: FX.POP_STRING_MS,
      ease: 'Sine.easeIn',
      onComplete: () => str.destroy()
    });
    this.tween({
      targets: str,
      angle: { from: -25, to: 25 },
      duration: FX.POP_STRING_MS / 4,
      yoyo: true,
      repeat: 1,
      ease: 'Sine.easeInOut'
    });
  }

  // ---------------------------------------------------------------- score popup
  scorePopup(
    x: number,
    y: number,
    text: string,
    color: number,
    target: { x: number; y: number },
    onArrive?: () => void
  ): void {
    if (!this.alive) {
      onArrive?.();
      return;
    }
    const t = this.text(x, y, text, FX.POPUP_FONT_SIZE, '#ffffff', this.hex(color), D.HUD - 1);
    t.setScale(0.1);
    const hoverY = y - FX.POPUP_RISE;
    this.tween({
      targets: t,
      scale: 1,
      y: hoverY,
      duration: FX.POPUP_IN_MS,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.later(FX.POPUP_HANG_MS, () => {
          if (!t.scene) return;
          const sx = t.x;
          const sy = t.y;
          const cx = (sx + target.x) / 2 + (target.x < sx ? -80 : 80);
          const cy = Math.min(sy, target.y) - 60;
          this.counter(
            FX.POPUP_FLY_MS,
            p => {
              if (!t.scene) return;
              const e = p * p;
              t.x = Phaser.Math.Interpolation.QuadraticBezier(e, sx, cx, target.x);
              t.y = Phaser.Math.Interpolation.QuadraticBezier(e, sy, cy, target.y);
              t.setScale(1 - 0.65 * e);
            },
            () => {
              if (t.scene) t.destroy();
              onArrive?.();
            }
          );
        });
      }
    });
  }

  // ---------------------------------------------------------------- crash
  crash(x: number, y: number): void {
    if (!this.alive) return;
    const depth = D.PLANE + 2;
    this.scene.cameras.main.shake(FX.SHAKE_MS, FX.SHAKE_INTENSITY);

    this.burst(x, y, 'fx-puff', FX.CRASH_PUFFS, {
      speed: { min: 60, max: 260 },
      angle: { min: 0, max: 360 },
      scale: { start: 2.2, end: 0.4 },
      tint: [0xfff3a0, 0xffb02e, 0xff6a1a, 0xffffff],
      alpha: { start: 1, end: 0 }
    }, depth, 520);
    this.burst(x, y, 'fx-puff', FX.CRASH_SMOKE, {
      speed: { min: 20, max: 110 },
      angle: { min: 200, max: 340 },
      scale: { start: 1.6, end: 3.2 },
      tint: [0x333333, 0x555555, 0x777777],
      alpha: { start: 0.85, end: 0 },
      gravityY: -50
    }, depth - 1, 1300);

    for (let i = 0; i < FX.CRASH_STARS; i++) {
      const s = this.track(this.scene.add.image(x, y, 'fx-star').setTint(0xffe14d).setDepth(depth + 1).setScale(0.3));
      const a = degToRad(randRange(200, 340));
      const dist = randRange(60, 140);
      this.tween({
        targets: s,
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        scale: randRange(0.9, 1.5),
        angle: randRange(-360, 360),
        alpha: 0,
        duration: randRange(550, 800),
        ease: 'Cubic.easeOut',
        onComplete: () => s.destroy()
      });
    }

    const words = FX.CRASH_WORDS;
    const word = words[Math.floor(Math.random() * words.length)];
    const t = this.text(x, y - 20, word, FX.CRASH_WORD_SIZE, '#ffe14d', '#b3261e', depth + 2);
    t.setScale(0.2).setAngle(randRange(-14, 14));
    this.tween({
      targets: t,
      scale: 1.15,
      y: y - 90,
      duration: 220,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.tween({
          targets: t,
          y: y - 60,
          duration: 180,
          yoyo: true,
          ease: 'Sine.easeInOut'
        });
        this.tween({
          targets: t,
          alpha: 0,
          delay: FX.CRASH_WORD_MS - 400,
          duration: 400,
          onComplete: () => t.destroy()
        });
      }
    });
  }

  // ---------------------------------------------------------------- parachute
  private static readonly CANOPY = { W: 72, H: 44, CX: 36, CY: 36, RX: 32.5, RY: 30, N: 7, DROOP: 3, SCALLOP: 3.2 };

  private static mixColor(c: number, to: number, f: number): number {
    const r = ((c >> 16) & 255) * (1 - f) + ((to >> 16) & 255) * f;
    const g = ((c >> 8) & 255) * (1 - f) + ((to >> 8) & 255) * f;
    const b = (c & 255) * (1 - f) + (to & 255) * f;
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
  }

  /** Draw a texture at CHUTE_TEX_SCALE x its display size (scaled down in-game for crisp edges). */
  private static chuteTex(
    scene: Phaser.Scene,
    key: string,
    w: number,
    h: number,
    draw: (g: Phaser.GameObjects.Graphics) => void
  ): void {
    if (scene.textures.exists(key)) return;
    const S = FX.CHUTE_TEX_SCALE;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    g.scaleCanvas(S, S);
    draw(g);
    g.generateTexture(key, Math.ceil(w * S), Math.ceil(h * S));
    g.destroy();
  }

  /** Attachment points of the suspension lines, relative to the canopy rim centre. */
  private static canopyAttach(): { x: number; y: number }[] {
    const C = Effects.CANOPY;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= C.N; i++) {
      const ph = -Math.PI / 2 + (i * Math.PI) / C.N;
      pts.push({ x: C.RX * Math.sin(ph), y: C.DROOP * Math.cos(ph) - C.DROOP });
    }
    return pts;
  }

  private static ensureChuteTextures(scene: Phaser.Scene, color: number) {
    const hex = color.toString(16).padStart(6, '0');
    const keys = { canopy: `chute-canopy-${hex}`, body: `chute-body-${hex}`, scarf: `chute-scarf-${hex}` };
    const OUT = FX.CHUTE_OUTLINE;
    const mix = Effects.mixColor;
    const C = Effects.CANOPY;

    // ---- canopy: dome with gores, shading, gloss, scalloped rim, vent
    Effects.chuteTex(scene, keys.canopy, C.W, C.H, g => {
      const rimY = (ph: number) => C.CY + C.DROOP * Math.cos(ph);
      const P = (ph: number, lat: number) => ({
        x: C.CX + C.RX * Math.cos(lat) * Math.sin(ph),
        y: rimY(ph) - C.RY * Math.sin(lat)
      });
      const goresPts: { x: number; y: number }[][] = [];
      for (let i = 0; i < C.N; i++) {
        const p0 = -Math.PI / 2 + (i * Math.PI) / C.N;
        const p1 = p0 + Math.PI / C.N;
        const pts: { x: number; y: number }[] = [];
        for (let k = 0; k <= 8; k++) pts.push(P(p0, (k / 8) * (Math.PI / 2)));
        for (let k = 7; k >= 0; k--) pts.push(P(p1, (k / 8) * (Math.PI / 2)));
        for (let k = 1; k < 8; k++) {
          const f = k / 8;
          const q = P(p1 + (p0 - p1) * f, 0);
          q.y -= C.SCALLOP * Math.sin(Math.PI * f);
          pts.push(q);
        }
        goresPts.push(pts);
        g.fillStyle(i % 2 === 0 ? color : FX.CHUTE_CREAM, 1);
        g.fillPoints(pts, true, true);
        // darker toward the edges (sphere shading)
        const pc = (p0 + p1) / 2;
        g.fillStyle(0x1d1030, 0.38 * Math.pow(Math.abs(pc) / (Math.PI / 2), 2));
        g.fillPoints(pts, true, true);
      }
      // soft shade under the rim
      g.fillStyle(0x1d1030, 0.1);
      g.fillEllipse(C.CX, C.CY + 1, C.RX * 1.6, 5);
      // Outline as open strokes (closed gore polygons meeting at the pole would
      // spike out with miter joins): silhouette, seams, scalloped rim.
      g.lineStyle(1.8, OUT, 1);
      const silhouette: { x: number; y: number }[] = [];
      for (let k = 0; k <= 16; k++) silhouette.push(P(-Math.PI / 2, (k / 16) * (Math.PI / 2)));
      for (let k = 15; k >= 0; k--) silhouette.push(P(Math.PI / 2, (k / 16) * (Math.PI / 2)));
      g.strokePoints(silhouette, false, false);
      g.lineStyle(1.3, OUT, 1);
      for (let i = 1; i < C.N; i++) {
        const ph = -Math.PI / 2 + (i * Math.PI) / C.N;
        const seam: { x: number; y: number }[] = [];
        for (let k = 0; k <= 8; k++) seam.push(P(ph, (k / 8) * (Math.PI / 2) * 0.9));
        g.strokePoints(seam, false, false);
      }
      g.lineStyle(1.8, OUT, 1);
      goresPts.forEach(pts => g.strokePoints([...pts.slice(16), pts[0]], false, false));
      // line attachment knobs
      g.fillStyle(OUT, 1);
      Effects.canopyAttach().forEach(a => g.fillCircle(C.CX + a.x, C.CY + C.DROOP + a.y, 1.4));
      // vent
      g.fillStyle(FX.CHUTE_CREAM, 1);
      g.fillEllipse(C.CX, C.CY + C.DROOP - C.RY + 0.8, 6, 2.8);
      g.fillStyle(OUT, 1);
      g.fillEllipse(C.CX, C.CY + C.DROOP - C.RY + 0.8, 3.6, 1.6);
      // gloss
      g.save();
      g.translateCanvas(24.5, 16.5);
      g.rotateCanvas(-0.75);
      g.fillStyle(0xffffff, 0.5);
      g.fillEllipse(0, 0, 14, 5.6);
      g.fillStyle(0xffffff, 0.8);
      g.fillEllipse(-1.5, -0.4, 6, 2.2);
      g.restore();
      g.fillStyle(0xffffff, 0.6);
      g.fillCircle(31, 11.5, 1);
    });

    // ---- pilot body: head, helmet, goggles, face, jacket, scarf wrap
    Effects.chuteTex(scene, keys.body, 28, 25, g => {
      g.translateCanvas(0, 1);
      // jacket
      g.fillStyle(0x8f5d37, 1);
      g.fillRoundedRect(8, 16, 12, 7, 3);
      g.fillStyle(0xb98152, 0.8);
      g.fillRoundedRect(9, 16.8, 3, 5, 1.5);
      g.fillStyle(0x4b2c17, 1);
      g.fillRect(8.6, 20.6, 10.8, 1.5);
      g.fillStyle(0xe2b84a, 1);
      g.fillRect(13, 20.4, 2, 1.9);
      g.lineStyle(1.1, OUT, 1);
      g.strokeRoundedRect(8, 16, 12, 7, 3);
      // scarf wrap + knot
      g.fillStyle(color, 1);
      g.fillRoundedRect(7.6, 14.6, 12.8, 3.8, 1.9);
      g.fillStyle(mix(color, 0x000000, 0.25), 1);
      g.fillRect(8.4, 16.6, 11.2, 0.9);
      g.fillStyle(mix(color, 0xffffff, 0.5), 0.8);
      g.fillRoundedRect(9, 15.1, 6, 1, 0.5);
      g.strokeRoundedRect(7.6, 14.6, 12.8, 3.8, 1.9);
      g.fillStyle(color, 1);
      g.fillCircle(19, 16.9, 2.3);
      g.strokeCircle(19, 16.9, 2.3);
      // head
      g.fillStyle(0xf7cba1, 1);
      g.fillCircle(14, 8, 7);
      g.lineStyle(1.2, OUT, 1);
      g.strokeCircle(14, 8, 7);
      // ear flaps
      g.fillStyle(0x6b3f21, 1);
      g.fillEllipse(7.1, 10.2, 3.8, 6.4);
      g.fillEllipse(20.9, 10.2, 3.8, 6.4);
      g.lineStyle(1, OUT, 1);
      g.strokeEllipse(7.1, 10.2, 3.8, 6.4);
      g.strokeEllipse(20.9, 10.2, 3.8, 6.4);
      g.fillStyle(0xd9b27a, 0.85);
      g.fillEllipse(7.3, 11.4, 1.8, 3);
      g.fillEllipse(20.7, 11.4, 1.8, 3);
      // helmet cap
      g.fillStyle(0x7b4a27, 1);
      g.beginPath();
      g.arc(14, 8, 7.5, Math.PI + 0.215, 2 * Math.PI - 0.215);
      g.closePath();
      g.fillPath();
      g.fillStyle(0xb67a46, 0.85);
      g.fillEllipse(10.5, 2.6, 5, 2.2);
      g.fillStyle(0x4e2c15, 1);
      g.fillRoundedRect(6.9, 5.7, 14.2, 1.6, 0.8);
      g.lineStyle(1.2, OUT, 1);
      g.beginPath();
      g.arc(14, 8, 7.5, Math.PI + 0.215, 2 * Math.PI - 0.215);
      g.closePath();
      g.strokePath();
      // goggles
      g.fillStyle(0xd9a93a, 1);
      g.fillRect(13, 4.5, 2, 1.2);
      for (const gx of [10.6, 17.4]) {
        g.fillStyle(0xd9a93a, 1);
        g.fillCircle(gx, 5.1, 3.2);
        g.lineStyle(1, OUT, 1);
        g.strokeCircle(gx, 5.1, 3.2);
        g.fillStyle(0x9fdcf5, 1);
        g.fillCircle(gx, 5.1, 2.3);
        g.fillStyle(0x4aa6d6, 0.55);
        g.fillCircle(gx + 0.5, 5.7, 1.5);
        g.fillStyle(0xffffff, 0.95);
        g.fillCircle(gx - 0.8, 4.2, 0.9);
      }
      // face
      g.fillStyle(0x2a1a14, 1);
      g.fillEllipse(11.4, 10.4, 1.7, 2.4);
      g.fillEllipse(16.6, 10.4, 1.7, 2.4);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(11.7, 9.8, 0.55);
      g.fillCircle(16.9, 9.8, 0.55);
      g.fillStyle(0xff7f86, 0.6);
      g.fillEllipse(9.2, 12.2, 2.8, 1.8);
      g.fillEllipse(18.8, 12.2, 2.8, 1.8);
      g.lineStyle(1, 0x7a3b2e, 1);
      g.beginPath();
      g.arc(14, 11.6, 2.1, 0.25 * Math.PI, 0.75 * Math.PI);
      g.strokePath();
    });

    // ---- scarf tails (point right, knot at left)
    Effects.chuteTex(scene, keys.scarf, 30, 17, g => {
      const ribbon = (len: number, phase: number, col: number, w: number) => {
        const top: { x: number; y: number }[] = [];
        const bot: { x: number; y: number }[] = [];
        for (let k = 0; k <= 12; k++) {
          const x = 1 + ((len - 1) * k) / 12;
          const yc = 8.5 + 2 * Math.sin(k * 0.9 + phase) * (k / 12 + 0.2);
          const ww = w * (0.8 + (0.3 * k) / 12);
          top.push({ x, y: yc - ww / 2 });
          bot.push({ x, y: yc + ww / 2 });
        }
        const last = top.length - 1;
        const notch = { x: top[last].x - 3, y: (top[last].y + bot[last].y) / 2 };
        g.fillStyle(col, 1);
        g.fillPoints([...top, notch, ...[...bot].reverse()], true, true);
        g.lineStyle(1.1, mix(col, 0xfff1d0, 0.85), 0.9);
        g.lineBetween(top[8].x, top[8].y, bot[8].x, bot[8].y);
        g.lineStyle(0.9, mix(col, 0xffffff, 0.55), 0.7);
        g.strokePoints(top.slice(1, 10).map(p => ({ x: p.x, y: p.y + 0.9 })), false, false);
        g.lineStyle(1.1, OUT, 1);
        g.strokePoints([...top, notch, ...[...bot].reverse()], true, true);
      };
      g.save();
      g.translateCanvas(1, 8.5);
      g.rotateCanvas(0.3);
      g.translateCanvas(-1, -8.5);
      ribbon(21, 1.7, mix(color, 0x000000, 0.3), 3.8);
      g.restore();
      ribbon(29, 0, color, 4.4);
    });

    // ---- colour-independent limbs
    Effects.chuteTex(scene, 'chute-leg', 8, 15, g => {
      g.fillStyle(0x5b4636, 1);
      g.fillRoundedRect(1.5, 0.5, 5, 9, 1.5);
      g.lineStyle(1, OUT, 1);
      g.strokeRoundedRect(1.5, 0.5, 5, 9, 1.5);
      g.fillStyle(0x3a2416, 1);
      g.fillRoundedRect(0.7, 7.5, 6.6, 6.5, 2.5);
      g.strokeRoundedRect(0.7, 7.5, 6.6, 6.5, 2.5);
      g.fillStyle(0x8a5a3a, 0.9);
      g.fillEllipse(2.6, 9.4, 1.8, 2.2);
    });
    Effects.chuteTex(scene, 'chute-arm', 6, 12.5, g => {
      g.fillStyle(0x8f5d37, 1);
      g.fillRoundedRect(0.5, 0.5, 5, 8, 2.2);
      g.fillStyle(0x4b2c17, 1);
      g.fillRect(0.8, 6.4, 4.4, 1.5);
      g.lineStyle(1, OUT, 1);
      g.strokeRoundedRect(0.5, 0.5, 5, 8, 2.2);
      g.fillStyle(0x4a2e1a, 1);
      g.fillCircle(3, 9.6, 2.4);
      g.strokeCircle(3, 9.6, 2.4);
      g.fillStyle(0x8a5a3a, 0.9);
      g.fillCircle(2.2, 8.9, 0.8);
    });
    return keys;
  }

  parachute(x: number, y: number, color: number, groundY: number, onLanded?: () => void): void {
    if (!this.alive) return;
    const keys = Effects.ensureChuteTextures(this.scene, color);
    const C = Effects.CANOPY;
    const PS = FX.CHUTE_PILOT_SCALE;
    const PIV = FX.CHUTE_PIVOT;
    const GY = PIV + FX.CHUTE_LINE; // harness y inside root (root origin = swing pivot)
    const FOOT = FX.CHUTE_FOOT;
    const k = 1 / FX.CHUTE_TEX_SCALE;
    const W = CONFIG.DESIGN_WIDTH;
    const TAU = Math.PI * 2;
    const lerp = Phaser.Math.Linear;

    const baseX = clamp(x, 40, W - 40);
    const dir = baseX < W / 2 ? 1 : -1;
    const hLand = groundY - FOOT * PS;
    const groundRoot = GY + FOOT * PS;
    const drop = Math.max(0, hLand - y);
    const total = FX.CHUTE_MIN_MS + (FX.CHUTE_MAX_MS - FX.CHUTE_MIN_MS) * clamp(drop / FX.CHUTE_FULL_DROP, 0, 1);
    const popMs = Math.min(FX.CHUTE_POP_MS, total * 0.3);
    const fallMs = total - popMs;
    const apex = Math.min(Math.max(y - FX.CHUTE_POP_HEIGHT, Math.min(y, 24)), hLand - 6);

    const mk = (key: string, ox: number, oy: number, px: number, py: number) =>
      this.scene.add.image(px, py, key).setOrigin(ox, oy).setScale(k);
    const scarf = mk(keys.scarf, 1 / 30, 0.5, 5, -0.1);
    const legL = mk('chute-leg', 0.5, 0.03, -3.4, 4.4);
    const legR = mk('chute-leg', 0.5, 0.03, 3.4, 4.4);
    const body = mk(keys.body, 0.5, 18 / 25, 0, 0);
    const armL = mk('chute-arm', 0.5, 0.1, -6.2, 0.8);
    const armR = mk('chute-arm', 0.5, 0.1, 6.2, 0.8);
    const pg = this.scene.add.container(0, GY, [scarf, legL, legR, body, armL, armR]);
    const canopy = this.scene.add.image(0, 0, keys.canopy).setOrigin(0.5, (C.CY + C.DROOP) / C.H).setVisible(false);
    const lines = this.scene.add.graphics();
    const root = this.track(this.scene.add.container(baseX, y - GY, [lines, canopy, pg]));
    root.setDepth(D.PLANE + 2);

    const st = {
      k: 0, h: y, spin: 0, pgs: 0.5, cx: 0.1, cy: 0.1, cyPos: GY - 6,
      sway: 0, land: 0, sq: 0, stand: 0, wave: 0, hop: 0
    };
    const attach = Effects.canopyAttach();
    const t0 = this.scene.time.now;
    let fired = false;

    const frame = () => {
      if (!root.scene) return;
      const t = (this.scene.time.now - t0) / 1000;
      const nearK = clamp((hLand - st.h) / FX.CHUTE_SOFT_DIST, 0, 1);
      const amp = st.sway * nearK;
      const ph = (t * 1000 * TAU) / FX.CHUTE_SWAY_MS;
      const swing = Math.sin(ph) * FX.CHUTE_SWAY_DEG * amp;
      root.x = baseX + Math.sin(ph - 0.9) * FX.CHUTE_SWAY * amp;
      root.y = st.h - GY;
      root.angle = swing;

      // canopy: unfurl scale, breathing, landing flop
      const br = Math.sin((t * 1000 * TAU) / FX.CHUTE_BREATHE_MS);
      const L = st.land;
      let sx = st.cx * (1 + 0.04 * br * st.sway);
      let sy = st.cy * (1 - 0.05 * br * st.sway);
      sx = lerp(sx, sx * 1.22, L);
      sy = lerp(sy, 0.26, L);
      canopy.setPosition(dir * L * 34, lerp(st.cyPos, groundRoot, L));
      canopy.setScale(sx * k, sy * k);
      canopy.setAngle(-swing * 0.3 + dir * L * 8);

      // pilot group
      const stand = st.stand;
      const kick = 1 - stand;
      const s = PS * st.pgs;
      pg.setScale(s * (1 + 0.12 * st.sq), s * (1 - 0.2 * st.sq));
      pg.y = GY + FOOT * s * 0.2 * st.sq - st.hop;
      pg.angle = st.spin - swing * 0.4;
      legL.angle = (7 + 9 * Math.sin(t * TAU * 1.1)) * kick;
      legR.angle = (-7 + 9 * Math.sin(t * TAU * 1.1 + 2.2)) * kick;
      armL.angle = lerp(172 + 3 * Math.sin(t * TAU * 1.3), 8, stand);
      armR.angle = lerp(-172 - 3 * Math.sin(t * TAU * 1.3 + 1), -145, stand) + 22 * Math.sin(t * TAU * 3.2) * st.wave;
      scarf.angle = lerp(-34, 28, stand) + (13 * Math.sin(t * TAU * 2.9) + 6 * Math.sin(t * TAU * 5.3 + 1)) * (1 - 0.65 * stand) - swing * 0.5;
      scarf.setScale(k * (1 + 0.12 * Math.sin(t * TAU * 2.9 + 1.2)), k * (1 + 0.18 * Math.sin(t * TAU * 3.7)));

      // suspension lines: canopy rim -> shoulders
      lines.clear();
      if (canopy.visible && L < 1) {
        lines.lineStyle(1.1, FX.CHUTE_LINE_COLOR, 0.9 * (1 - L));
        const pc = Math.cos(pg.rotation);
        const ps = Math.sin(pg.rotation);
        const shoulder = (lx: number) => ({
          x: pg.x + (lx * pc - 0.8 * ps) * pg.scaleX,
          y: pg.y + (lx * ps + 0.8 * pc) * pg.scaleY
        });
        const sL = shoulder(-6.2);
        const sR = shoulder(6.2);
        const cc = Math.cos(canopy.rotation);
        const cs = Math.sin(canopy.rotation);
        attach.forEach((a, i) => {
          const rx = a.x * sx;
          const ry = a.y * sy;
          const ax = canopy.x + rx * cc - ry * cs;
          const ay = canopy.y + rx * cs + ry * cc;
          const tgt = i < attach.length / 2 ? sL : sR;
          lines.lineBetween(ax, ay, tgt.x, tgt.y);
        });
      }
    };

    const loop = this.tween({ targets: st, k: 1, duration: 1000, repeat: -1, onUpdate: frame });
    frame();

    const land = () => {
      if (!root.scene || fired) return;
      fired = true;
      onLanded?.();
      this.burst(root.x, groundY - 2, 'fx-puff', 6, {
        speed: { min: 20, max: 70 },
        angle: { min: 195, max: 345 },
        scale: { start: 0.4, end: 1 },
        alpha: { start: 0.5, end: 0 },
        tint: 0xe0b067
      }, D.PLANE + 1, 450);
      this.tween({ targets: st, sway: 0, duration: 120 });
      this.tween({
        targets: st, sq: 1, duration: 100, ease: 'Quad.easeOut',
        onComplete: () => this.tween({ targets: st, sq: 0, duration: 200, ease: 'Back.easeOut' })
      });
      this.tween({ targets: st, land: 1, duration: 320, ease: 'Quad.easeOut' });
      this.tween({ targets: st, stand: 1, duration: 200, delay: 120 });
      this.tween({ targets: st, wave: 1, duration: 120, delay: 300 });
      this.tween({ targets: st, hop: 4, duration: 110, delay: 700, yoyo: true, repeat: 1, ease: 'Sine.easeOut' });
      this.later(FX.CHUTE_LAND_HANG_MS, () => {
        if (!root.scene) return;
        this.tween({ targets: st, wave: 0, duration: 150 });
        this.tween({
          targets: root, alpha: 0, duration: FX.CHUTE_FADE_MS,
          onComplete: () => {
            loop.stop();
            if (root.scene) root.destroy();
          }
        });
      });
    };

    const fall = () => {
      if (!root.scene) return;
      st.spin = 0;
      canopy.setVisible(true);
      const o = FX.CHUTE_OPEN_MS;
      this.tween({ targets: st, h: hLand, duration: fallMs, ease: 'Sine.easeInOut', onComplete: land });
      // "fwump": stretch tall, squash wide, settle
      this.tween({
        targets: st, cx: 0.6, cy: 1.3, cyPos: PIV, duration: o * 0.3, ease: 'Quad.easeOut',
        onComplete: () => this.tween({
          targets: st, cx: 1.12, cy: 0.88, duration: o * 0.35, ease: 'Sine.easeInOut',
          onComplete: () => this.tween({ targets: st, cx: 1, cy: 1, duration: o * 0.35, ease: 'Sine.easeOut' })
        })
      });
      this.tween({ targets: st, sway: 1, delay: o * 0.3, duration: o * 1.2, ease: 'Sine.easeInOut' });
    };

    // pop out of the wreck with a spin
    this.tween({ targets: st, h: apex, duration: popMs, ease: 'Quad.easeOut', onComplete: fall });
    this.tween({ targets: st, spin: 360, duration: popMs, ease: 'Sine.easeOut' });
    this.tween({ targets: st, pgs: 1, duration: popMs, ease: 'Back.easeOut' });
  }

  // ---------------------------------------------------------------- banner
  banner(x: number, y: number, text: string, color: number): void {
    if (!this.alive) return;
    const t = this.text(x, y, text, FX.BANNER_FONT_SIZE, this.hex(color), this.hex(this.darker(color)), D.PLANE + 2);
    t.setScale(0.2).setAngle(randRange(-10, 10));
    this.tween({
      targets: t,
      scale: 1,
      duration: 200,
      ease: 'Back.easeOut'
    });
    this.tween({
      targets: t,
      y: y - FX.BANNER_RISE,
      alpha: { from: 1, to: 0 },
      delay: 150,
      duration: FX.BANNER_MS,
      ease: 'Sine.easeOut',
      onComplete: () => t.destroy()
    });
  }

  // ---------------------------------------------------------------- confetti
  confetti(colors: number[]): void {
    if (!this.alive) return;
    const W = CONFIG.DESIGN_WIDTH;
    const H = CONFIG.DESIGN_HEIGHT;
    const tint = colors.length ? colors : [0xffffff];
    const rain = this.track(
      this.scene.add.particles(0, -20, 'fx-rect', {
        x: { min: 0, max: W },
        lifespan: 4200,
        speedY: { min: 120, max: 300 },
        speedX: { min: -70, max: 70 },
        rotate: { min: 0, max: 360 },
        scaleX: { min: 0.7, max: 1.6 },
        scaleY: { min: 0.7, max: 1.6 },
        tint,
        frequency: 30,
        quantity: FX.CONFETTI_RATE / 8 + 1
      })
    );
    rain.setDepth(D.OVERLAY);
    this.later(FX.CONFETTI_MS, () => rain.stop());
    this.later(FX.CONFETTI_MS + 4500, () => {
      if (rain.scene) rain.destroy();
    });

    const cannon = (x: number, y: number, a0: number, a1: number) =>
      this.burst(x, y, 'fx-rect', FX.CONFETTI_BURST, {
        speed: { min: 350, max: 800 },
        angle: { min: a0, max: a1 },
        gravityY: 700,
        rotate: { min: 0, max: 360 },
        scale: { min: 0.8, max: 1.8 },
        tint
      }, D.OVERLAY, 2600);
    cannon(0, H, -80, -35);
    cannon(W, H, -145, -100);
    this.later(600, () => cannon(W * 0.5, H * 0.9, -115, -65));
    this.later(1300, () => {
      cannon(0, H, -80, -35);
      cannon(W, H, -145, -100);
    });
  }

  // ---------------------------------------------------------------- shot trail
  shotTrail(x: number, y: number): void {
    if (!this.alive) return;
    const colors = [0xff5a5a, 0xffd23f, 0x4dd2ff, 0x7bd94f, 0xff8ad8];
    for (let i = 0; i < FX.SHOT_TRAIL_COUNT; i++) {
      const b = this.track(
        this.scene.add
          .image(x + randRange(-5, 5), y + randRange(-5, 5), 'fx-rect')
          .setTint(colors[Math.floor(Math.random() * colors.length)])
          .setDepth(D.PLANE + 1)
          .setAngle(randRange(0, 360))
      );
      this.tween({
        targets: b,
        x: b.x + randRange(-20, 20),
        y: b.y + randRange(10, 40),
        angle: b.angle + randRange(-200, 200),
        alpha: 0,
        scale: 0.3,
        duration: randRange(350, 550),
        onComplete: () => b.destroy()
      });
    }
  }

  // ---------------------------------------------------------------- per-plane
  private getPlaneFx(id: PlayerId): PlaneFx {
    let f = this.planeFx.get(id);
    if (f) return f;
    const mk = (cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig, depth: number) => {
      const e = this.track(this.scene.add.particles(0, 0, 'fx-puff', { ...cfg, emitting: false }));
      e.setDepth(depth);
      return e;
    };
    const exhaust = mk({
      lifespan: 380,
      speed: { min: 5, max: 25 },
      scale: { start: 0.35, end: 0.9 },
      alpha: { start: 0.45, end: 0 },
      tint: 0xffffff
    }, D.PLANE - 1);
    const smoke = mk({
      lifespan: 900,
      speed: { min: 10, max: 50 },
      angle: { min: 230, max: 310 },
      scale: { start: 0.6, end: 1.7 },
      alpha: { start: 0.85, end: 0 },
      tint: [0x222222, 0x3a3a3a, 0x555555],
      gravityY: -30
    }, D.PLANE + 1);
    const warn = mk({
      lifespan: 600,
      speed: { min: 5, max: 35 },
      angle: { min: 220, max: 320 },
      scale: { start: 0.3, end: 0.9 },
      alpha: { start: 0.6, end: 0 },
      tint: [0xbbbbbb, 0x999999],
      gravityY: -20
    }, D.PLANE + 1);
    const mark = this.text(0, 0, '!', FX.WARN_MARK_SIZE, '#ffe14d', '#b3261e', D.PLANE + 2);
    mark.setVisible(false);
    f = { exhaust, smoke, warn, mark, accExhaust: 0, accSmoke: 0, accWarn: 0, accStreak: 0, markTime: 0 };
    this.planeFx.set(id, f);
    return f;
  }

  update(dt: number, planes: PlaneSnapshot[]): void {
    if (!this.alive) return;
    for (const p of planes) {
      const f = this.getPlaneFx(p.id);
      const a = degToRad(p.angleDeg);
      const dx = Math.cos(a);
      const dy = -Math.sin(a);
      const tailX = p.x - dx * 34;
      const tailY = p.y - dy * 34;
      f.mark.setVisible(false);

      if (p.state === 'STALLED') {
        f.accSmoke += dt * FX.STALL_SMOKE_RATE;
        while (f.accSmoke >= 1) {
          f.accSmoke -= 1;
          f.smoke.emitParticleAt(p.x + randRange(-10, 10), p.y + randRange(-6, 6), 1);
        }
        continue;
      }
      if (p.state !== 'FLYING') continue;

      if (p.stallImminent) {
        f.accWarn += dt * FX.WARN_RATE;
        while (f.accWarn >= 1) {
          f.accWarn -= 1;
          f.warn.emitParticleAt(tailX, tailY, 1);
        }
        f.markTime += dt;
        const on = Math.floor(f.markTime * FX.WARN_MARK_FLICKER_HZ) % 2 === 0;
        f.mark.setPosition(p.x, p.y - FX.WARN_MARK_OFFSET).setVisible(on);
        continue;
      }

      if (p.diving && p.speed > p.maxSpeed) {
        f.accStreak += dt * FX.STREAK_RATE;
        while (f.accStreak >= 1) {
          f.accStreak -= 1;
          this.streak(p, dx, dy);
        }
      } else {
        f.accExhaust += dt * FX.EXHAUST_RATE;
        while (f.accExhaust >= 1) {
          f.accExhaust -= 1;
          f.exhaust.emitParticleAt(tailX, tailY, 1);
        }
      }
    }
  }

  private streak(p: PlaneSnapshot, dx: number, dy: number): void {
    const off = randRange(-18, 18);
    const px = p.x - dx * 20 + -dy * off;
    const py = p.y - dy * 20 + dx * off;
    const s = this.track(
      this.scene.add
        .image(px, py, 'fx-streak')
        .setOrigin(1, 0.5)
        .setRotation(Math.atan2(dy, dx))
        .setScale(FX.STREAK_LEN / 64, 1)
        .setDepth(D.PLANE - 1)
        .setAlpha(0.9)
    );
    this.tween({
      targets: s,
      x: px - dx * 40,
      y: py - dy * 40,
      scaleX: 0.2,
      alpha: 0,
      duration: FX.STREAK_MS,
      onComplete: () => s.destroy()
    });
  }

  // ---------------------------------------------------------------- cleanup
  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    if (this.frozen) {
      this.frozen = false;
      if (this.scene.physics?.world) this.scene.physics.world.resume();
    }
    this.timers.forEach(t => t.remove(false));
    this.timers.clear();
    this.tweens.forEach(t => t.stop());
    this.tweens.clear();
    [...this.objects].forEach(o => {
      if (o.scene) o.destroy();
    });
    this.objects.clear();
    this.planeFx.clear();
  }
}
