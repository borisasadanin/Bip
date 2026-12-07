// Shared contracts between game modules. Keep this file dependency-free.

export const PlaneState = {
  GROUNDED: 'GROUNDED',
  FLYING: 'FLYING',
  STALLED: 'STALLED',
  CRASHED: 'CRASHED'
} as const;
export type PlaneState = (typeof PlaneState)[keyof typeof PlaneState];

export type PlayerId = 'p1' | 'p2';
export type PlaneId = 'red' | 'yellow' | 'blue';
export type GameMode = 'pvp' | 'cpu';

/** Per-frame control intent for one plane (from keyboard, gamepad or bot). */
export type PlaneInput = {
  up: boolean;    // throttle on ground / pitch up in the air
  down: boolean;  // pitch down
  left: boolean;  // flip to face left
  right: boolean; // flip to face right
  fire: boolean;  // confetti cannon
};

/** What StartScene hands to GameScene (and PauseScene) as scene data. */
export type MatchSetup = {
  mode: GameMode; // 'cpu' => p2 is the bot
  p1Plane: PlaneId;
  p2Plane: PlaneId;
};

/** Read-only view of a plane, for FX, bot and hints. Angles in degrees, 0 = right, 90 = up. */
export type PlaneSnapshot = {
  id: PlayerId;
  x: number;
  y: number;
  angleDeg: number;
  speed: number;
  maxSpeed: number;
  vx: number;
  vy: number;
  state: PlaneState;
  stallImminent: boolean;
  diving: boolean;
  flipping: boolean;
  /** +1 if `up` rotates the nose counter-clockwise on screen (world angle increases), -1 if clockwise. */
  pitchSign: 1 | -1;
  color: number;
  fireCooldownRatio: number; // 0 = ready, 1 = just fired
};

export type BalloonKind = 'p1' | 'p2' | 'powerup';

/** Bulb centre + radius (what the nose must touch). */
export type BalloonSnapshot = {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  kind: BalloonKind;
};

export type BigBalloonSnapshot = {
  envelope: { x: number; y: number; radius: number };
  basket: { x: number; y: number; width: number; height: number };
};

export type RectLike = { x: number; y: number; width: number; height: number };

/** Everything the bot pilot is allowed to know. */
export type WorldView = {
  self: PlaneSnapshot;
  opponent: PlaneSnapshot;
  balloons: BalloonSnapshot[];
  bigBalloon?: BigBalloonSnapshot;
  house: RectLike;
  groundY: number;
  worldWidth: number;
  worldHeight: number;
};

export type PowerupType = 'speed' | 'shield' | 'magnet' | 'reverse';

export type PlayerStats = {
  points: number;
  ownPops: number;       // balloons of your colour popped
  gifts: number;         // opponent-coloured balloons popped (points given away)
  crashes: number;
  longestFlightMs: number;
  powerups: number;
  hits: number;          // confetti shots that hit the opponent
};

export type MatchStats = Record<PlayerId, PlayerStats>;
