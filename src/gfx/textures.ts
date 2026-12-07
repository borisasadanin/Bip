import Phaser from 'phaser';

/** Creates all shared procedural textures. Idempotent. Call once early in create(). */
export function createGameTextures(scene: Phaser.Scene): void {
  createParticle(scene);
  createPropBlur(scene);
  createShot(scene);
  createShieldBubble(scene);
  createIcons(scene);
}

function make(scene: Phaser.Scene, key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) {
  if (scene.textures.exists(key)) return;
  const g = scene.add.graphics();
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

function createParticle(scene: Phaser.Scene) {
  make(scene, 'particle', 12, 12, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(6, 6, 6);
  });
}

function createPropBlur(scene: Phaser.Scene) {
  make(scene, 'prop-blur', 12, 60, (g) => {
    g.fillStyle(0xffffff, 0.16);
    g.fillEllipse(6, 30, 12, 60);
    g.fillStyle(0xf2f4f8, 0.22);
    g.fillEllipse(6, 30, 9, 52);
    g.fillStyle(0xffffff, 0.25);
    g.fillEllipse(6, 30, 5, 40);
    g.lineStyle(1, 0xffffff, 0.35);
    g.lineBetween(4, 6, 4, 54);
    g.lineBetween(8, 10, 8, 50);
  });
}

function createShot(scene: Phaser.Scene) {
  make(scene, 'shot', 20, 20, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(10, 10, 9);
    const blobs: Array<[number, number, number, number]> = [
      [6, 6, 4, 0xff5a5f], [14, 6, 4, 0xffd23f], [14, 14, 4, 0x3bb273],
      [6, 14, 4, 0x4ea8de], [10, 10, 3, 0xc77dff]
    ];
    for (const [x, y, r, c] of blobs) {
      g.fillStyle(c, 1);
      g.fillCircle(x, y, r);
    }
    // little confetti flecks poking out
    g.fillStyle(0xff9f1c, 1);
    g.fillRect(1, 9, 3, 2);
    g.fillStyle(0xff5a5f, 1);
    g.fillRect(16, 2, 2, 3);
    g.fillStyle(0x4ea8de, 1);
    g.fillRect(15, 16, 3, 2);
    g.lineStyle(1.5, 0xffffff, 0.9);
    g.strokeCircle(10, 10, 9);
  });
}

function createShieldBubble(scene: Phaser.Scene) {
  make(scene, 'shield-bubble', 90, 90, (g) => {
    g.fillStyle(0xffffff, 0.14);
    g.fillCircle(45, 45, 42);
    g.lineStyle(4, 0xffffff, 0.35);
    g.strokeCircle(45, 45, 41);
    g.lineStyle(2, 0xffffff, 0.9);
    g.strokeCircle(45, 45, 42);
    // highlight arc, upper-left
    g.lineStyle(4, 0xffffff, 0.85);
    g.beginPath();
    g.arc(45, 45, 32, Phaser.Math.DegToRad(200), Phaser.Math.DegToRad(255), false);
    g.strokePath();
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(26, 62, 3);
  });
}

function createIcons(scene: Phaser.Scene) {
  const S = 28;
  make(scene, 'icon-speed', S, S, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillPoints(
      [
        new Phaser.Geom.Point(16, 1), new Phaser.Geom.Point(5, 16), new Phaser.Geom.Point(12, 16),
        new Phaser.Geom.Point(9, 27), new Phaser.Geom.Point(23, 11), new Phaser.Geom.Point(15, 11),
        new Phaser.Geom.Point(19, 1)
      ],
      true
    );
  });

  make(scene, 'icon-shield', S, S, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillPoints(
      [
        new Phaser.Geom.Point(14, 2), new Phaser.Geom.Point(24, 5), new Phaser.Geom.Point(24, 14),
        new Phaser.Geom.Point(21, 20), new Phaser.Geom.Point(14, 26), new Phaser.Geom.Point(7, 20),
        new Phaser.Geom.Point(4, 14), new Phaser.Geom.Point(4, 5)
      ],
      true
    );
  });

  make(scene, 'icon-magnet', S, S, (g) => {
    // horseshoe opening downwards
    g.lineStyle(7, 0xffffff, 1);
    g.beginPath();
    g.arc(14, 14, 8, Math.PI, 0, false);
    g.lineTo(22, 20);
    g.moveTo(6, 14);
    g.lineTo(6, 20);
    g.strokePath();
    // pole tips
    g.fillStyle(0xffffff, 1);
    g.fillRect(2, 21, 8, 5);
    g.fillRect(18, 21, 8, 5);
  });

  make(scene, 'icon-reverse', S, S, (g) => {
    g.lineStyle(4, 0xffffff, 1);
    g.beginPath();
    g.arc(14, 14, 9, Phaser.Math.DegToRad(200), Phaser.Math.DegToRad(340), false);
    g.strokePath();
    g.beginPath();
    g.arc(14, 14, 9, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(160), false);
    g.strokePath();
    g.fillStyle(0xffffff, 1);
    // arrow head at end of top arc (right side, pointing down)
    g.fillTriangle(27, 12, 19, 11, 24, 19);
    // arrow head at end of bottom arc (left side, pointing up)
    g.fillTriangle(1, 16, 9, 17, 4, 9);
  });
}
