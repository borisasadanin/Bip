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
  parachute(x: number, y: number, color: number, groundY: number): void {
    if (!this.alive) return;
    const c = this.track(this.scene.add.container(x, y));
    c.setDepth(D.PLANE + 2);

    const canopy = this.scene.add.graphics();
    canopy.fillStyle(color, 1);
    canopy.fillEllipse(0, -58, 66, 44);
    canopy.fillStyle(0xffffff, 1);
    canopy.fillEllipse(0, -58, 22, 44);
    canopy.lineStyle(2, 0x222222, 1);
    canopy.strokeEllipse(0, -58, 66, 44);
    canopy.lineStyle(1.5, 0x222222, 1);
    canopy.lineBetween(-30, -50, 0, -8);
    canopy.lineBetween(30, -50, 0, -8);
    canopy.lineBetween(0, -36, 0, -8);
    canopy.setScale(0);
    canopy.y = -4;

    const pilot = this.scene.add.graphics();
    pilot.fillStyle(0xf2c9a0, 1);
    pilot.fillCircle(0, -4, 6); // head
    pilot.fillStyle(0x5a3b22, 1);
    pilot.fillRoundedRect(-6, -9, 12, 5, 2); // cap
    pilot.fillStyle(0x222222, 1);
    pilot.fillCircle(-2.5, -4, 2.2); // goggles
    pilot.fillCircle(2.5, -4, 2.2);
    pilot.fillStyle(color, 1);
    pilot.fillRoundedRect(-5, 2, 10, 12, 3); // body
    pilot.fillRect(-7, 0, 14, 3); // scarf
    pilot.fillTriangle(5, 1, 14, 6, 9, -2); // scarf tail
    pilot.fillStyle(0x333333, 1);
    pilot.fillRect(-4, 14, 3, 5);
    pilot.fillRect(1, 14, 3, 5);
    c.add([canopy, pilot]);
    c.setScale(0.2);

    const landY = groundY - 20;
    const hoverY = y - FX.CHUTE_POP_HEIGHT;
    this.tween({
      targets: c,
      y: hoverY,
      scale: 1,
      duration: FX.CHUTE_POP_MS,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.tween({ targets: canopy, scale: 1, duration: FX.CHUTE_OPEN_MS, ease: 'Back.easeOut' });
        const fall = Math.max(0, landY - hoverY);
        const ms = (fall / FX.CHUTE_FALL_SPEED) * 1000;
        const baseX = c.x;
        this.tween({
          targets: c,
          y: landY,
          duration: Math.max(200, ms),
          ease: 'Sine.easeInOut',
          onComplete: () => this.chuteLanded(c, canopy, pilot)
        });
        // sway side to side while falling
        this.counter(Math.max(200, ms), p => {
          if (!c.scene) return;
          const phase = (p * Math.max(200, ms)) / FX.CHUTE_SWAY_MS;
          c.x = baseX + Math.sin(phase * Math.PI * 2) * FX.CHUTE_SWAY;
          c.angle = Math.cos(phase * Math.PI * 2) * 12;
        });
      }
    });
  }

  private chuteLanded(
    c: Phaser.GameObjects.Container,
    canopy: Phaser.GameObjects.Graphics,
    pilot: Phaser.GameObjects.Graphics
  ): void {
    if (!c.scene) return;
    c.angle = 0;
    // canopy flops down, pilot waves (little hops)
    this.tween({ targets: canopy, scaleY: 0.15, y: 22, scaleX: 1.2, duration: 220, ease: 'Quad.easeOut' });
    this.tween({ targets: pilot, y: -8, duration: 160, yoyo: true, repeat: 3, ease: 'Sine.easeOut' });
    this.tween({
      targets: pilot,
      angle: { from: -10, to: 10 },
      duration: 140,
      yoyo: true,
      repeat: 4
    });
    this.later(FX.CHUTE_LAND_HANG_MS, () => {
      if (!c.scene) return;
      this.tween({
        targets: c,
        alpha: 0,
        duration: FX.CHUTE_FADE_MS,
        onComplete: () => c.destroy()
      });
    });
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
