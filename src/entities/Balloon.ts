import Phaser from 'phaser';
import { CONFIG } from '../config';
import type { BalloonKind, BalloonSnapshot, BigBalloonSnapshot } from '../types';

/**
 * A rising balloon. Moves itself (no physics body) so hit-stop freezes it simply
 * by GameScene skipping update().
 */
export class Balloon extends Phaser.GameObjects.Image {
  public vx = 0;
  public vy = 0;
  public readonly kind: BalloonKind;
  public readonly color: number;
  private swayTime = Math.random() * 10;

  constructor(scene: Phaser.Scene, x: number, y: number, textureKey: string, kind: BalloonKind, color: number) {
    super(scene, x, y, textureKey);
    this.kind = kind;
    this.color = color;
    scene.add.existing(this);
    this.setOrigin(0.5, 0.5);
    this.setDepth(CONFIG.DEPTH.BACKGROUND + 0.5);
    this.setScale(CONFIG.BALLOON.DISPLAY_HEIGHT / this.height);
  }

  launch(vx: number, vy: number) {
    this.vx = vx;
    this.vy = vy;
  }

  update(dt: number, worldWidth: number) {
    if (!this.active) return;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.swayTime += dt;
    this.setAngle(Math.sin(this.swayTime * CONFIG.BALLOON.SWAY_SPEED) * CONFIG.BALLOON.SWAY_DEG);

    const minX = -CONFIG.BALLOON.CULL_MARGIN_X;
    const maxX = worldWidth + CONFIG.BALLOON.CULL_MARGIN_X;
    if (this.x < minX) this.x = maxX;
    if (this.x > maxX) this.x = minX;
    if (this.y < -CONFIG.BALLOON.CULL_MARGIN_Y) this.destroy();
  }

  /** The bulb circle a plane nose (or a shot) must touch. */
  bulb(): { x: number; y: number; radius: number } {
    return {
      x: this.x,
      y: this.y - this.displayHeight * 0.5 + this.displayHeight * CONFIG.BALLOON.BULB_CENTER_Y,
      radius: this.displayWidth * CONFIG.BALLOON.BULB_RADIUS_RATIO
    };
  }

  snapshot(): BalloonSnapshot {
    const b = this.bulb();
    return { ...b, vx: this.vx, vy: this.vy, kind: this.kind };
  }
}

/** The hot-air balloon: envelope = jackpot, basket = crash. */
export class BigBalloon extends Phaser.GameObjects.Image {
  public vx = 0;
  public vy = 0;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, 'big-balloon');
    scene.add.existing(this);
    this.setOrigin(0.5, 0.5);
    this.setDepth(CONFIG.DEPTH.BACKGROUND + 0.5);
    this.setScale(CONFIG.BIG_BALLOON.DISPLAY_HEIGHT / this.height);
  }

  launch(vx: number, vy: number) {
    this.vx = vx;
    this.vy = vy;
  }

  update(dt: number, worldWidth: number) {
    if (!this.active) return;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const margin = CONFIG.BALLOON.CULL_MARGIN_X + this.displayWidth * 0.5;
    if (this.x < -margin) this.x = worldWidth + margin;
    if (this.x > worldWidth + margin) this.x = -margin;
    if (this.y < -this.displayHeight) this.destroy();
  }

  zones(): BigBalloonSnapshot {
    const top = this.y - this.displayHeight * 0.5;
    const w = this.displayWidth;
    const h = this.displayHeight;
    const bw = w * CONFIG.BIG_BALLOON.BASKET_WIDTH;
    const bh = h * CONFIG.BIG_BALLOON.BASKET_HEIGHT;
    return {
      envelope: { x: this.x, y: top + h * CONFIG.BIG_BALLOON.ENVELOPE_CENTER_Y, radius: w * CONFIG.BIG_BALLOON.ENVELOPE_RADIUS },
      basket: { x: this.x - bw * 0.5, y: top + h * CONFIG.BIG_BALLOON.BASKET_CENTER_Y - bh * 0.5, width: bw, height: bh }
    };
  }
}
