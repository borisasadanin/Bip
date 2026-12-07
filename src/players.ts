import Phaser from 'phaser';
import type { MatchSetup, PlaneId, PlayerId } from './types';

export type PlaneDef = {
  id: PlaneId;
  name: string;
  texture: string;
  file: string;
  /** Direction the nose points in the source image: 0 = right, 180 = left. */
  forwardAngle: number;
  color: number;
  css: string;
  balloonTexture: string;
  balloonFile: string;
};

export const PLANES: Record<PlaneId, PlaneDef> = {
  red: {
    id: 'red', name: 'Red', texture: 'plane-red', file: 'canvas/bilder/red plane right.png',
    forwardAngle: 0, color: 0xe83b3b, css: '#ff4a3d',
    balloonTexture: 'balloon-red', balloonFile: 'canvas/bilder/balloon-red.png'
  },
  yellow: {
    id: 'yellow', name: 'Yellow', texture: 'plane-yellow', file: 'canvas/bilder/yellow plane.png',
    forwardAngle: 180, color: 0xffc21a, css: '#ffc21a',
    balloonTexture: 'balloon-yellow', balloonFile: 'canvas/bilder/balloon-yellow.png'
  },
  blue: {
    id: 'blue', name: 'Blue', texture: 'plane-blue', file: 'canvas/bilder/blue plane.png',
    forwardAngle: 0, color: 0x2f7cf0, css: '#3d8bff',
    balloonTexture: 'balloon-blue', balloonFile: 'canvas/bilder/balloon-blue.png'
  }
};

export const PLANE_ORDER: PlaneId[] = ['red', 'yellow', 'blue'];

export const DEFAULT_SETUP: MatchSetup = { mode: 'pvp', p1Plane: 'red', p2Plane: 'yellow' };

export const planeFor = (setup: MatchSetup, player: PlayerId): PlaneDef =>
  PLANES[player === 'p1' ? setup.p1Plane : setup.p2Plane];

export const otherPlayer = (player: PlayerId): PlayerId => (player === 'p1' ? 'p2' : 'p1');

/** Shared art. Safe to call from any scene's preload(); Phaser skips keys already loaded. */
export function preloadSharedAssets(scene: Phaser.Scene) {
  Object.values(PLANES).forEach(p => {
    scene.load.image(p.texture, p.file);
    scene.load.image(p.balloonTexture, p.balloonFile);
  });
  scene.load.image('balloon-rainbow', 'canvas/bilder/Balloon 2.png');
  scene.load.image('big-balloon', 'canvas/bilder/big balloon.png');
  scene.load.image('house', 'canvas/bilder/house.png');
  scene.load.image('ground-grass', 'canvas/bilder/ground_grass.png');
  scene.load.image('piglet', 'canvas/bilder/piglet.png');
}
