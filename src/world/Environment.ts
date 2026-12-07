import Phaser from 'phaser';
import { CONFIG } from '../config';

const W = CONFIG.DESIGN_WIDTH;
const BASE_Y = CONFIG.GROUND_Y + 10; // layer bottoms hide behind the grass
const TAU = Math.PI * 2;

type Gfx = Phaser.GameObjects.Graphics;

function make(scene: Phaser.Scene, key: string, w: number, h: number, draw: (g: Gfx) => void) {
  if (scene.textures.exists(key)) return;
  const g = scene.add.graphics();
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

function hexToRgb(c: number): [number, number, number] {
  return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
}

function createSkyTexture(scene: Phaser.Scene) {
  if (scene.textures.exists('env-sky')) return;
  const h = CONFIG.DESIGN_HEIGHT;
  const tex = scene.textures.createCanvas('env-sky', 4, h);
  if (!tex) return;
  const ctx = tex.getContext();
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  const css = (c: number) => {
    const [r, g, b] = hexToRgb(c);
    return `rgb(${r},${g},${b})`;
  };
  grad.addColorStop(0, css(CONFIG.COLORS.SKY_ZENITH));
  grad.addColorStop(0.5, css(CONFIG.COLORS.SKY_MID));
  grad.addColorStop(0.92, css(CONFIG.COLORS.SKY_HORIZON));
  grad.addColorStop(1, css(CONFIG.COLORS.SKY_HORIZON));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, h);
  tex.refresh();
}

function createSunTextures(scene: Phaser.Scene) {
  const R = CONFIG.ENV.SUN_RADIUS;
  make(scene, 'env-sun', R * 6, R * 6, (g) => {
    const c = R * 3;
    for (let i = 0; i < 12; i++) {
      g.fillStyle(CONFIG.COLORS.SUN_GLOW, 0.035);
      g.fillCircle(c, c, R * 3 - i * (R * 1.7) / 12);
    }
    g.fillStyle(CONFIG.COLORS.SUN_GLOW, 0.5);
    g.fillCircle(c, c, R * 1.25);
    g.fillStyle(CONFIG.COLORS.SUN_CORE, 1);
    g.fillCircle(c, c, R);
    g.fillStyle(0xffffff, 0.55);
    g.fillCircle(c - R * 0.3, c - R * 0.3, R * 0.45);
  });
  make(scene, 'env-sun-rays', R * 6, R * 6, (g) => {
    const c = R * 3;
    const n = 12;
    g.fillStyle(0xfff3b8, 0.22);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const hw = TAU / n / 4;
      g.fillTriangle(
        c + Math.cos(a - hw) * R * 1.1, c + Math.sin(a - hw) * R * 1.1,
        c + Math.cos(a + hw) * R * 1.1, c + Math.sin(a + hw) * R * 1.1,
        c + Math.cos(a) * R * 2.9, c + Math.sin(a) * R * 2.9
      );
    }
  });
}

/** Rolling hills polygon, seamlessly tileable across W (k = integer wave counts). */
function hillsTexture(scene: Phaser.Scene, key: string, h: number, color: number, base: number, waves: Array<[number, number, number]>) {
  make(scene, key, W, h, (g) => {
    g.fillStyle(color, 1);
    const pts: Phaser.Geom.Point[] = [];
    for (let x = 0; x <= W; x += 8) {
      let y = base;
      for (const [k, amp, ph] of waves) y -= amp * Math.sin((x / W) * TAU * k + ph);
      pts.push(new Phaser.Geom.Point(x, y));
    }
    pts.push(new Phaser.Geom.Point(W, h), new Phaser.Geom.Point(0, h));
    g.fillPoints(pts, true);
  });
}

function drawSpruce(g: Gfx, x: number, baseY: number, w: number, h: number, c1: number, c2: number, trunk?: number) {
  if (trunk !== undefined) {
    g.fillStyle(trunk, 1);
    g.fillRect(x - w * 0.06, baseY - h * 0.14, w * 0.12, h * 0.14);
  }
  const tiers = 3;
  for (let t = 0; t < tiers; t++) {
    const top = baseY - h + (t * h * 0.62) / tiers * 0.9;
    const bottom = baseY - h * 0.1 - (tiers - 1 - t) * h * 0.22;
    const half = w * (0.28 + 0.22 * ((t + 1) / tiers));
    g.fillStyle(t % 2 === 0 ? c1 : c2, 1);
    g.fillTriangle(x, top, x - half, bottom, x + half, bottom);
  }
}

function drawBirch(g: Gfx, x: number, baseY: number, h: number, leaf: number) {
  g.fillStyle(CONFIG.COLORS.BIRCH_TRUNK, 1);
  g.fillRoundedRect(x - 3.5, baseY - h * 0.75, 7, h * 0.75, 3);
  g.fillStyle(0x4a4a4a, 1);
  for (let i = 0; i < 4; i++) g.fillRect(x - 3.5 + (i % 2) * 3, baseY - h * (0.12 + i * 0.15), 3.5, 2);
  g.fillStyle(leaf, 1);
  g.fillCircle(x, baseY - h * 0.78, h * 0.2);
  g.fillCircle(x - h * 0.15, baseY - h * 0.64, h * 0.15);
  g.fillCircle(x + h * 0.15, baseY - h * 0.66, h * 0.16);
  g.fillCircle(x + h * 0.02, baseY - h * 0.92, h * 0.14);
  g.fillStyle(0xffffff, 0.2);
  g.fillCircle(x - h * 0.06, baseY - h * 0.84, h * 0.09);
}

export class Environment {
  readonly house?: Phaser.Physics.Arcade.Image;
  private readonly scene: Phaser.Scene;
  private readonly layers: Array<{ sprite: Phaser.GameObjects.TileSprite; speed: number }> = [];
  private sunRays?: Phaser.GameObjects.Image;
  private flag?: Gfx;
  private flagX = 0;
  private flagY = 0;
  private trees: Phaser.GameObjects.Image[] = [];
  private time = 0;

  constructor(scene: Phaser.Scene, opts: { withHouse: boolean }) {
    this.scene = scene;
    this.createTextures();
    this.createSky();
    this.createGround();
    this.createTrees();
    if (opts.withHouse) {
      this.house = this.createHouse();
      this.createFlag();
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (const l of this.layers) l.sprite.tilePositionX += l.speed * dt;
    if (this.sunRays) this.sunRays.rotation += CONFIG.ENV.SUN_RAY_SPEED * dt * (Math.PI / 180);
    this.trees.forEach((t, i) => {
      t.rotation = Math.sin(this.time * CONFIG.ENV.TREE_SWAY_SPEED + i * 1.7) * CONFIG.ENV.TREE_SWAY_DEG * (Math.PI / 180);
    });
    if (this.flag) this.drawFlag();
  }

  // ---- textures ----

  private createTextures() {
    const s = this.scene;
    const C = CONFIG.COLORS;
    createSkyTexture(s);
    createSunTextures(s);

    hillsTexture(s, 'env-hills-far', 230, C.HILLS_FAR, 120, [[2, 34, 0.4], [5, 12, 1.9], [3, 10, 4]]);
    hillsTexture(s, 'env-hills-near', 190, C.HILLS_NEAR, 100, [[3, 26, 2.2], [7, 9, 0.7], [1, 18, 5]]);

    make(s, 'env-forest', W, 150, (g) => {
      const base = 150;
      const xs: number[] = [];
      for (let x = 10; x < W; x += 26 + ((x * 7) % 17)) xs.push(x);
      xs.forEach((x, i) => {
        const h = 70 + ((i * 37) % 46);
        const w = 38 + ((i * 11) % 14);
        for (const off of [-W, 0, W]) {
          drawSpruce(g, x + off, base, w, h, i % 2 ? C.FOREST : C.FOREST_DARK, i % 2 ? C.FOREST_DARK : C.FOREST);
        }
      });
      g.fillStyle(C.FOREST_DARK, 1);
      g.fillRect(0, base - 18, W, 18);
    });

    make(s, 'env-birches', W, 190, (g) => {
      const base = 190;
      const spots = [90, 200, 430, 610, 780, 960, 1130, 1230];
      spots.forEach((x, i) => {
        const h = 100 + ((i * 29) % 40);
        for (const off of [-W, 0, W]) drawBirch(g, x + off, base, h, i % 2 ? C.BIRCH_LEAF : 0x84c95c);
      });
    });

    make(s, 'env-tree-spruce', 90, 120, (g) => {
      drawSpruce(g, 45, 118, 84, 112, C.FOREST, C.FOREST_DARK, C.TREE_TRUNK);
    });
    make(s, 'env-tree-birch', 80, 120, (g) => {
      drawBirch(g, 40, 118, 112, C.BIRCH_LEAF);
    });
  }

  // ---- scene pieces ----

  private createSky() {
    const D = CONFIG.DEPTH.BACKGROUND;
    this.scene.add.image(W / 2, 0, 'env-sky').setOrigin(0.5, 0).setDisplaySize(W, CONFIG.DESIGN_HEIGHT).setDepth(D);

    const sx = CONFIG.ENV.SUN_X;
    const sy = CONFIG.ENV.SUN_Y;
    this.sunRays = this.scene.add.image(sx, sy, 'env-sun-rays').setDepth(D + 0.05);
    this.scene.add.image(sx, sy, 'env-sun').setDepth(D + 0.06);

    const add = (key: string, h: number, depth: number, speed: number) => {
      const ts = this.scene.add.tileSprite(0, BASE_Y - h, W, h, key).setOrigin(0, 0).setDepth(D + depth);
      this.layers.push({ sprite: ts, speed });
    };
    add('env-hills-far', 230, 0.1, CONFIG.ENV.HILLS_FAR_SPEED);
    add('env-hills-near', 190, 0.18, CONFIG.ENV.HILLS_NEAR_SPEED);
    add('env-forest', 150, 0.26, CONFIG.ENV.FOREST_SPEED);
    add('env-birches', 190, 0.34, CONFIG.ENV.BIRCH_SPEED);
  }

  private createGround() {
    const ground = this.scene.add.image(W / 2, CONFIG.GROUND_Y - 30, 'ground-grass');
    ground.setOrigin(0.5, 0);
    ground.setDisplaySize(W, CONFIG.GROUND_HEIGHT);
    ground.setDepth(CONFIG.DEPTH.BACKGROUND + 1);
  }

  private createTrees() {
    const cx = W / 2;
    CONFIG.OBSTACLES.TREE_OFFSETS.forEach((off, i) => {
      const key = i % 2 === 0 ? 'env-tree-spruce' : 'env-tree-birch';
      const tree = this.scene.add.image(cx + off, CONFIG.GROUND_Y + CONFIG.ENV.TREE_BASE_OFFSET, key);
      tree.setOrigin(0.5, 1).setScale(0.8).setDepth(CONFIG.DEPTH.OBSTACLE - 1);
      this.trees.push(tree);
    });
  }

  private createHouse(): Phaser.Physics.Arcade.Image {
    const E = CONFIG.ENV;
    const house = this.scene.physics.add.image(W / 2, CONFIG.GROUND_Y + E.HOUSE_BOTTOM_OFFSET, 'house');
    house.setOrigin(0.5, 1);
    house.setScale(E.HOUSE_WIDTH / house.width);
    house.setDepth(CONFIG.DEPTH.OBSTACLE);
    house.setImmovable(true);
    const body = house.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    // body size/offset are in unscaled texture pixels
    body.setSize(house.width * E.HOUSE_BODY_W, house.height * E.HOUSE_BODY_H, false);
    body.setOffset(house.width * E.HOUSE_BODY_X, house.height * E.HOUSE_BODY_Y);
    return house;
  }

  private createFlag() {
    const E = CONFIG.ENV;
    const px = W / 2 + E.FLAG_OFFSET_X;
    const baseY = CONFIG.GROUND_Y + 22;
    const topY = baseY - E.FLAG_POLE_HEIGHT;
    const depth = CONFIG.DEPTH.OBSTACLE + 0.1;

    const pole = this.scene.add.graphics().setDepth(depth);
    pole.fillStyle(0xf4f0e6, 1);
    pole.fillRoundedRect(px - 2, topY, 4, E.FLAG_POLE_HEIGHT, 2);
    pole.fillStyle(0xe8c547, 1);
    pole.fillCircle(px, topY - 1, 4);

    this.flagX = px + 2;
    this.flagY = topY + 5;
    this.flag = this.scene.add.graphics().setDepth(depth);
    this.drawFlag();
  }

  private drawFlag() {
    const E = CONFIG.ENV;
    const g = this.flag!;
    g.clear();
    const n = 12;
    const sw = E.FLAG_WIDTH / n;
    const h = E.FLAG_HEIGHT;
    for (let i = 0; i < n; i++) {
      const x = this.flagX + i * sw;
      const y = this.flagY + Math.sin(this.time * E.FLAG_WAVE_SPEED - i * 0.6) * E.FLAG_WAVE_AMP * (i / (n - 1));
      g.fillStyle(CONFIG.COLORS.FLAG_BLUE, 1);
      g.fillRect(x, y, sw + 0.6, h);
      g.fillStyle(CONFIG.COLORS.FLAG_YELLOW, 1);
      g.fillRect(x, y + h * 0.38, sw + 0.6, h * 0.24);
      if (i >= 3 && i <= 4) g.fillRect(x, y, sw + 0.6, h);
    }
  }
}
