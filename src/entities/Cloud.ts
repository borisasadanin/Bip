import Phaser from 'phaser';
import { CONFIG } from '../config';

const TEX_W = 240;
const TEX_H = 120;
const FLAT_Y = 100; // flat-ish bottom of the cloud

/** Lumps per variant: [x, y, radius] in texture space. */
const VARIANTS: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  [[60, 72, 30], [100, 52, 40], [145, 62, 36], [186, 78, 26], [120, 80, 30]],
  [[50, 78, 26], [88, 58, 34], [128, 38, 38], [172, 60, 34], [200, 82, 22], [120, 82, 30]],
  [[70, 76, 32], [118, 60, 38], [165, 76, 30], [118, 84, 28]]
];

export const CLOUD_VARIANT_COUNT = VARIANTS.length;

export class Cloud extends Phaser.GameObjects.Image {
  readonly variant: number;
  private readonly speed: number;
  private baseY: number;
  private bobPhase = Math.random() * Math.PI * 2;
  private age = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, variant = 0, scale = 1) {
    Cloud.createTexture(scene);
    super(scene, x, y, `cloud-${variant}`);
    scene.add.existing(this);
    this.variant = variant;
    this.baseY = y;
    this.setScale(scale);
    this.setAlpha(CONFIG.CLOUD.ALPHA);
    this.setDepth(CONFIG.DEPTH.CLOUD);
    this.speed = CONFIG.CLOUD.SPEED * (1 + (Math.random() * 2 - 1) * CONFIG.CLOUD.SPEED_VARIANCE);
  }

  /** Returns true when the cloud has drifted off-screen and should be removed. */
  tick(dt: number, worldWidth: number): boolean {
    this.age += dt;
    this.x += this.speed * dt;
    this.y = this.baseY + Math.sin(this.age * CONFIG.CLOUD.BOB_SPEED + this.bobPhase) * CONFIG.CLOUD.BOB_AMPLITUDE;
    return this.x - this.displayWidth * CONFIG.CLOUD.CULL_MARGIN_X > worldWidth;
  }

  /** True when the world point lies inside one of the cloud's puffs. */
  containsPoint(wx: number, wy: number): boolean {
    const lx = (wx - this.x) / this.scaleX + TEX_W / 2;
    const ly = (wy - this.y) / this.scaleY + TEX_H / 2;
    if (ly > FLAT_Y) return false;
    for (const [cx, cy, r] of VARIANTS[this.variant]) {
      const dx = lx - cx;
      const dy = ly - cy;
      if (dx * dx + dy * dy <= r * r) return true;
    }
    return false;
  }

  /** Creates 'cloud-0..N' textures. Idempotent. */
  static createTexture(scene: Phaser.Scene) {
    VARIANTS.forEach((lumps, i) => {
      const key = `cloud-${i}`;
      if (scene.textures.exists(key)) return;
      const gfx = scene.add.graphics();
      // soft blue-grey underside
      gfx.fillStyle(0xc9dff2, 1);
      for (const [x, y, r] of lumps) gfx.fillCircle(x, y + 6, r);
      gfx.fillRoundedRect(lumps[0][0] - 10, 70, lumps[lumps.length - 1][0] - lumps[0][0] + 30, FLAT_Y - 64, 18);
      // white body
      gfx.fillStyle(0xffffff, 1);
      for (const [x, y, r] of lumps) gfx.fillCircle(x, y, r);
      gfx.fillRoundedRect(lumps[0][0] - 10, 70, lumps[lumps.length - 1][0] - lumps[0][0] + 20, FLAT_Y - 76, 16);
      // top highlight lumps (warm white)
      gfx.fillStyle(0xfffbf0, 1);
      for (const [x, y, r] of lumps) gfx.fillCircle(x - r * 0.15, y - r * 0.2, r * 0.6);
      gfx.generateTexture(key, TEX_W, TEX_H);
      gfx.destroy();
    });
  }
}
