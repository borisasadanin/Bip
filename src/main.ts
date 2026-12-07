import Phaser from 'phaser';
import './style.css';
import { StartScene } from './scenes/StartScene';
import { GameScene } from './scenes/GameScene';
import { PauseScene } from './scenes/PauseScene';
import { CONFIG } from './config';

const gameConfig: Phaser.Types.Core.GameConfig = {
  type: Phaser.WEBGL,
  width: CONFIG.DESIGN_WIDTH,
  height: CONFIG.DESIGN_HEIGHT,
  parent: 'app',
  backgroundColor: CONFIG.COLORS.SKY_TOP,
  input: { gamepad: true },
  render: {
    antialias: true,
    pixelArt: false,
    roundPixels: false,
    antialiasGL: true
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false
    }
  },
  scene: [StartScene, GameScene, PauseScene]
};

const game = new Phaser.Game(gameConfig);

// Dev-only handle for debugging in the browser console.
if (import.meta.env.DEV) (window as unknown as { __bip: Phaser.Game }).__bip = game;
