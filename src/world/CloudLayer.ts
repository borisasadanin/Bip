import Phaser from 'phaser';
import { CONFIG } from '../config';
import { Cloud, CLOUD_VARIANT_COUNT } from '../entities/Cloud';

export class CloudLayer {
  private readonly scene: Phaser.Scene;
  private clouds: Cloud[] = [];
  private timer = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    Cloud.createTexture(scene);
    for (let i = 0; i < CONFIG.CLOUD.INITIAL_COUNT; i++) {
      const x = ((i + 0.5) / CONFIG.CLOUD.INITIAL_COUNT) * CONFIG.DESIGN_WIDTH + Phaser.Math.Between(-80, 80);
      this.spawn(x);
    }
    this.resetTimer();
  }

  update(dt: number): void {
    this.timer -= dt * 1000;
    if (this.timer <= 0) {
      if (this.clouds.length < CONFIG.CLOUD.MAX_COUNT) this.spawn();
      this.resetTimer();
    }
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      if (this.clouds[i].tick(dt, CONFIG.DESIGN_WIDTH)) {
        this.clouds[i].destroy();
        this.clouds.splice(i, 1);
      }
    }
  }

  contains(x: number, y: number): boolean {
    for (const c of this.clouds) if (c.containsPoint(x, y)) return true;
    return false;
  }

  destroy(): void {
    for (const c of this.clouds) c.destroy();
    this.clouds = [];
  }

  private resetTimer() {
    this.timer = Phaser.Math.Between(CONFIG.CLOUD.SPAWN_MIN_MS, CONFIG.CLOUD.SPAWN_MAX_MS);
  }

  private spawn(x?: number) {
    const scale = Phaser.Math.FloatBetween(CONFIG.CLOUD.MIN_SCALE, CONFIG.CLOUD.MAX_SCALE);
    const y = Phaser.Math.Between(
      CONFIG.CLOUD.SPAWN_Y_MIN,
      CONFIG.CLOUD.SPAWN_Y_MIN + CONFIG.CLOUD.SPAWN_Y_MAX_OFFSET
    );
    const variant = Phaser.Math.Between(0, CLOUD_VARIANT_COUNT - 1);
    const px = x ?? CONFIG.CLOUD.SPAWN_X - 120 * scale;
    this.clouds.push(new Cloud(this.scene, px, y, variant, scale));
  }
}
