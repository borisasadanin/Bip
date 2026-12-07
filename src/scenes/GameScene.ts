import Phaser from 'phaser';
import { CONFIG } from '../config';
import { BotPilot } from '../ai/BotPilot';
import { Balloon, BigBalloon } from '../entities/Balloon';
import { Plane } from '../entities/Plane';
import { Effects } from '../fx/Effects';
import { createGameTextures } from '../gfx/textures';
import { PlayerControls, pausePressed } from '../input/Controls';
import { DEFAULT_SETUP, otherPlayer, planeFor, preloadSharedAssets } from '../players';
import type {
  BalloonKind,
  MatchSetup,
  MatchStats,
  PlaneInput,
  PlaneSnapshot,
  PlayerId,
  PlayerStats,
  PowerupType,
  WorldView
} from '../types';
import { Hints } from '../ui/Hints';
import { Hud } from '../ui/Hud';
import { degToRad } from '../utils/math';
import { Environment } from '../world/Environment';
import { CloudLayer } from '../world/CloudLayer';

type Phase = 'play' | 'roundBreak' | 'matchOver';
type ActivePowerup = { type: PowerupType; remaining: number };
type Shot = { img: Phaser.GameObjects.Image; vx: number; vy: number; life: number; owner: PlayerId };

const PLAYERS: PlayerId[] = ['p1', 'p2'];
const POWERUPS: PowerupType[] = ['speed', 'shield', 'magnet', 'reverse'];
const POWERUP_LABEL: Record<PowerupType, string> = {
  speed: 'SPEED!',
  shield: 'SHIELD!',
  magnet: 'MAGNET!',
  reverse: 'REVERSED!'
};
const NO_INPUT: PlaneInput = { up: false, down: false, left: false, right: false, fire: false };

const emptyStats = (): PlayerStats => ({
  points: 0, ownPops: 0, gifts: 0, crashes: 0, longestFlightMs: 0, powerups: 0, hits: 0
});

export class GameScene extends Phaser.Scene {
  constructor() {
    super('GameScene');
  }

  private setup: MatchSetup = DEFAULT_SETUP;
  private phase: Phase = 'play';
  private round = 1;

  private planes!: Record<PlayerId, Plane>;
  private controls: Partial<Record<PlayerId, PlayerControls>> = {};
  private bot?: BotPilot;
  private balloons: Balloon[] = [];
  private bigBalloon?: BigBalloon;
  private shots: Shot[] = [];
  private lastKinds: BalloonKind[] = [];

  private scores: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private rounds: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private stats: MatchStats = { p1: emptyStats(), p2: emptyStats() };
  private flightStart: Record<PlayerId, number | null> = { p1: null, p2: null };
  private powerups: Record<PlayerId, ActivePowerup | null> = { p1: null, p2: null };
  private fireCooldown: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private respawnTimers: Partial<Record<PlayerId, Phaser.Time.TimerEvent>> = {};
  private shieldBubbles!: Record<PlayerId, Phaser.GameObjects.Image>;

  private env!: Environment;
  private clouds!: CloudLayer;
  private fx!: Effects;
  private hud!: Hud;
  private hints!: Hints;

  private balloonTimer?: Phaser.Time.TimerEvent;
  private bigBalloonTimer?: Phaser.Time.TimerEvent;
  private rematchKey!: Phaser.Input.Keyboard.Key;
  private menuKey!: Phaser.Input.Keyboard.Key;
  private debugKey!: Phaser.Input.Keyboard.Key;
  private celebrateTween?: Phaser.Tweens.Tween;
  private loserId?: PlayerId;

  init(data?: Partial<MatchSetup>) {
    this.setup = data && data.mode && data.p1Plane && data.p2Plane ? (data as MatchSetup) : DEFAULT_SETUP;
    this.phase = 'play';
    this.round = 1;
    this.controls = {};
    this.bot = undefined;
    this.balloons = [];
    this.bigBalloon = undefined;
    this.shots = [];
    this.lastKinds = [];
    this.scores = { p1: 0, p2: 0 };
    this.rounds = { p1: 0, p2: 0 };
    this.stats = { p1: emptyStats(), p2: emptyStats() };
    this.flightStart = { p1: null, p2: null };
    this.powerups = { p1: null, p2: null };
    this.fireCooldown = { p1: 0, p2: 0 };
    this.respawnTimers = {};
    this.celebrateTween = undefined;
    this.loserId = undefined;
  }

  preload() {
    preloadSharedAssets(this);
  }

  create() {
    createGameTextures(this);
    this.env = new Environment(this, { withHouse: true });
    this.clouds = new CloudLayer(this);
    this.fx = new Effects(this);

    this.planes = {
      p1: new Plane(this, CONFIG.DESIGN_WIDTH * CONFIG.SPAWN.PLANE_P1_X_RATIO, planeFor(this.setup, 'p1'), 'p1', 1),
      p2: new Plane(this, CONFIG.DESIGN_WIDTH * CONFIG.SPAWN.PLANE_P2_X_RATIO, planeFor(this.setup, 'p2'), 'p2', -1)
    };
    this.shieldBubbles = { p1: this.makeShieldBubble('p1'), p2: this.makeShieldBubble('p2') };

    PLAYERS.forEach(id => {
      const plane = this.planes[id];
      plane.onCrash = (x, y) => this.handleCrash(id, x, y);
      plane.onTakeoff = () => {
        this.flightStart[id] = this.time.now;
      };
      plane.onShieldSave = (x, y) => {
        this.fx.banner(x, y - 40, 'SAVED!', plane.def.color);
        this.fx.hitstop(60);
        this.clearPowerup(id);
      };
    });

    this.hud = new Hud(this, this.setup);
    this.hud.setScores(0, 0);
    this.hud.setRounds(0, 0);
    this.hints = new Hints(this, this.setup);

    if (this.setup.mode === 'cpu') {
      this.controls.p1 = new PlayerControls(this, 'p1', { acceptBothKeysets: true });
      this.bot = new BotPilot();
    } else {
      this.controls.p1 = new PlayerControls(this, 'p1');
      this.controls.p2 = new PlayerControls(this, 'p2');
    }

    const keyboard = this.input.keyboard!;
    this.rematchKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    this.menuKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.M);
    this.debugKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ZERO);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup());

    this.cameras.main.fadeIn(
      CONFIG.CAMERA.FADE_IN_DURATION,
      CONFIG.CAMERA.FADE_IN_COLOR.r,
      CONFIG.CAMERA.FADE_IN_COLOR.g,
      CONFIG.CAMERA.FADE_IN_COLOR.b
    );

    this.startRound(1);
  }

  update(_time: number, delta: number) {
    const dt = Math.min(delta / 1000, 1 / 30);

    if (this.phase !== 'matchOver' && pausePressed(this)) {
      this.scene.launch('PauseScene', this.setup);
      this.scene.pause();
      return;
    }

    this.env.update(dt);
    this.clouds.update(dt);
    this.toggleDebug();

    if (this.phase === 'matchOver') {
      this.updateMatchOver(dt);
      return;
    }

    const snaps = this.snapshots();
    this.fx.update(dt, snaps);
    this.hints.update(dt, snaps);
    this.updateHud();
    if (this.fx.isFrozen()) return;

    // --- Input -------------------------------------------------------------
    const inputs: Record<PlayerId, PlaneInput> = { p1: NO_INPUT, p2: NO_INPUT };
    if (this.phase === 'play') {
      inputs.p1 = this.controls.p1?.read() ?? NO_INPUT;
      inputs.p2 = this.bot ? this.bot.think(this.worldView('p2', snaps), dt) : (this.controls.p2?.read() ?? NO_INPUT);
      PLAYERS.forEach(id => {
        if (this.powerups[otherPlayer(id)]?.type === 'reverse') {
          const i = inputs[id];
          inputs[id] = { ...i, up: i.down, down: i.up };
        }
      });
    }

    // --- Planes ------------------------------------------------------------
    PLAYERS.forEach(id => {
      const plane = this.planes[id];
      plane.update(dt, inputs[id], CONFIG.DESIGN_WIDTH, CONFIG.GROUND_Y);
      plane.setInCloud(plane.isAirborne() && this.clouds.contains(plane.x, plane.y));
      this.updateShieldBubble(id);
    });

    this.balloons.forEach(b => b.update(dt, CONFIG.DESIGN_WIDTH));
    this.balloons = this.balloons.filter(b => b.active);
    this.updateBigBalloon(dt);

    if (this.phase !== 'play') return;

    this.checkHouse();
    this.updatePowerups(dt);
    this.updateCannons(dt, inputs);
    this.updateShots(dt);
    this.checkPlaneBump();
    this.checkBalloonHits();
    this.checkBigBalloonHits();
  }

  // ===========================================================================
  // Rounds & scoring
  // ===========================================================================

  private startRound(n: number) {
    this.round = n;
    this.phase = 'play';
    this.clearField();
    this.scores = { p1: 0, p2: 0 };
    this.hud.setScores(0, 0);
    this.hud.setMatchPoint(null);
    PLAYERS.forEach(id => {
      this.endFlight(id);
      this.clearPowerup(id);
      this.fireCooldown[id] = 0;
      this.respawnTimers[id]?.remove(false);
      this.respawnTimers[id] = undefined;
      this.planes[id].resetToStart();
    });
    this.hud.showBanner(`ROUND ${n}`, n === 1 ? 'Pop YOUR colour!' : `First to ${CONFIG.MATCH.SCORE_TO_WIN}`, 1400);
    this.scheduleBalloonSpawn();
    this.scheduleBigBalloonSpawn();
  }

  private award(player: PlayerId, points: number, x: number, y: number) {
    if (this.phase !== 'play' || points <= 0) return;
    this.scores[player] += points;
    this.stats[player].points += points;
    const def = planeFor(this.setup, player);
    this.fx.scorePopup(x, y, `+${points}`, def.color, this.hud.getScoreAnchor(player), () => {
      this.hud.setScores(this.scores.p1, this.scores.p2);
      this.hud.bump(player);
    });
    this.updateMatchPoint();
    this.checkRoundWin();
  }

  private updateMatchPoint() {
    const target = CONFIG.MATCH.SCORE_TO_WIN - 1;
    const leader = this.scores.p1 >= this.scores.p2 ? 'p1' : 'p2';
    this.hud.setMatchPoint(this.scores[leader] >= target && this.scores[leader] < CONFIG.MATCH.SCORE_TO_WIN ? leader : null);
  }

  private checkRoundWin() {
    const winner = PLAYERS.find(id => this.scores[id] >= CONFIG.MATCH.SCORE_TO_WIN);
    if (!winner) return;

    this.phase = 'roundBreak';
    this.rounds[winner] += 1;
    this.hud.setRounds(this.rounds.p1, this.rounds.p2);
    this.hud.setMatchPoint(null);
    this.balloonTimer?.remove(false);
    this.bigBalloonTimer?.remove(false);
    PLAYERS.forEach(id => this.endFlight(id));

    if (this.rounds[winner] >= CONFIG.MATCH.ROUNDS_TO_WIN) {
      this.time.delayedCall(700, () => this.matchWon(winner));
      return;
    }
    const name = planeFor(this.setup, winner).name.toUpperCase();
    this.hud.showBanner(`${name} TAKES ROUND ${this.round}!`, `${this.rounds.p1} – ${this.rounds.p2}`, CONFIG.MATCH.ROUND_BREAK_MS);
    this.time.delayedCall(CONFIG.MATCH.ROUND_BREAK_MS, () => this.startRound(this.round + 1));
  }

  private matchWon(winner: PlayerId) {
    this.phase = 'matchOver';
    this.clearField();
    PLAYERS.forEach(id => this.clearPowerup(id));
    this.hud.showWinner(winner, this.stats);
    this.fx.confetti([this.planes[winner].def.color, 0xffffff, 0xff7ac8, 0x7be0ff, 0xb6f37b]);

    // Winner loops the loop over the village, loser smoulders on the runway.
    const loser = otherPlayer(winner);
    this.loserId = loser;
    const w = this.planes[winner];
    const l = this.planes[loser];
    w.resetToStart();
    l.resetToStart();
    const cx = CONFIG.DESIGN_WIDTH / 2;
    const cy = CONFIG.DESIGN_HEIGHT * 0.34;
    const r = 120;
    const dir = w.def.forwardAngle === 0 ? 1 : -1;
    const loop = { t: 0 };
    this.celebrateTween = this.tweens.add({
      targets: loop,
      t: Math.PI * 2,
      duration: 2600,
      repeat: -1,
      onUpdate: () => {
        const a = -Math.PI / 2 + loop.t * dir;
        w.setPosition(cx + Math.cos(a) * r, cy - Math.sin(a) * r);
        // Tangent of a counter-clockwise (dir=1) circle in screen space
        const heading = a + (Math.PI / 2) * dir;
        w.setFlipY(false);
        w.setRotation(-heading + degToRad(w.def.forwardAngle));
      }
    });
  }

  private updateMatchOver(dt: number) {
    const smoke: PlaneSnapshot[] = [];
    if (this.loserId) {
      const s = this.planes[this.loserId].snapshot();
      smoke.push({ ...s, state: 'STALLED' });
    }
    this.fx.update(dt, smoke);
    if (Phaser.Input.Keyboard.JustDown(this.rematchKey)) {
      this.hud.hideWinner();
      this.scene.restart(this.setup);
    } else if (Phaser.Input.Keyboard.JustDown(this.menuKey)) {
      this.scene.start('StartScene', this.setup);
    }
  }

  private handleCrash(id: PlayerId, x: number, y: number) {
    this.stats[id].crashes += 1;
    this.endFlight(id);
    this.clearPowerup(id);
    this.fx.crash(x, y);
    // A new plane only rolls out once the pilot has landed.
    this.respawnTimers[id]?.remove(false);
    this.respawnTimers[id] = this.time.delayedCall(CONFIG.PLANE.RESPAWN_FAILSAFE_MS, () => this.respawn(id));
    this.fx.parachute(x, y, this.planes[id].def.color, CONFIG.GROUND_Y, () => this.respawn(id));
    this.award(otherPlayer(id), CONFIG.MATCH.CRASH_PENALTY, x, y - 30);
  }

  private respawn(id: PlayerId) {
    this.respawnTimers[id]?.remove(false);
    this.respawnTimers[id] = undefined;
    if (this.phase === 'matchOver') return;
    if (this.planes[id].state === 'CRASHED') this.planes[id].resetToStart();
  }

  private endFlight(id: PlayerId) {
    const start = this.flightStart[id];
    if (start === null) return;
    this.stats[id].longestFlightMs = Math.max(this.stats[id].longestFlightMs, this.time.now - start);
    this.flightStart[id] = null;
  }

  // ===========================================================================
  // Balloons
  // ===========================================================================

  private scheduleBalloonSpawn() {
    this.balloonTimer?.remove(false);
    this.balloonTimer = this.time.addEvent({
      delay: Phaser.Math.Between(CONFIG.BALLOON.SPAWN_MIN_MS, CONFIG.BALLOON.SPAWN_MAX_MS),
      callback: () => {
        if (this.phase !== 'play') return;
        this.spawnBalloon();
        this.scheduleBalloonSpawn();
      }
    });
  }

  private nextBalloonKind(): BalloonKind {
    if (Math.random() < CONFIG.POWERUP.SPAWN_CHANCE) return 'powerup';
    const recent = this.lastKinds.slice(-CONFIG.BALLOON.MAX_SAME_IN_A_ROW);
    let kind: BalloonKind = Math.random() < 0.5 ? 'p1' : 'p2';
    if (recent.length === CONFIG.BALLOON.MAX_SAME_IN_A_ROW && recent.every(k => k === recent[0])) {
      kind = recent[0] === 'p1' ? 'p2' : 'p1';
    }
    this.lastKinds.push(kind);
    if (this.lastKinds.length > 8) this.lastKinds.shift();
    return kind;
  }

  private spawnBalloon() {
    const kind = this.nextBalloonKind();
    const x = Phaser.Math.Between(40, CONFIG.DESIGN_WIDTH - 40);
    const y = CONFIG.GROUND_Y + CONFIG.GROUND_HEIGHT * 0.3;
    const texture = kind === 'powerup' ? 'balloon-rainbow' : planeFor(this.setup, kind).balloonTexture;
    const color = kind === 'powerup' ? 0xff7ac8 : planeFor(this.setup, kind).color;
    const balloon = new Balloon(this, x, y, texture, kind, color);
    const vy = -Phaser.Math.Between(CONFIG.BALLOON.SPEED_Y_MIN, CONFIG.BALLOON.SPEED_Y_MAX);
    const vx = Phaser.Math.Between(CONFIG.BALLOON.SPEED_X_MIN, CONFIG.BALLOON.SPEED_X_MAX) * (Math.random() < 0.5 ? -1 : 1);
    balloon.launch(vx, vy);
    this.balloons.push(balloon);
  }

  private popBalloon(balloon: Balloon, by: PlayerId) {
    if (!balloon.active) return;
    const bulb = balloon.bulb();
    this.fx.balloonPop(bulb.x, bulb.y, balloon.color);
    this.fx.hitstop(45);
    balloon.destroy();

    if (balloon.kind === 'powerup') {
      this.grantPowerup(by);
    } else if (balloon.kind === by) {
      this.stats[by].ownPops += 1;
      this.award(by, 1, bulb.x, bulb.y);
    } else {
      this.stats[by].gifts += 1;
      this.award(otherPlayer(by), 1, bulb.x, bulb.y);
    }
  }

  private checkBalloonHits() {
    PLAYERS.forEach(id => {
      const plane = this.planes[id];
      if (!plane.isAirborne()) return;
      const nose = plane.getNosePosition();
      for (const balloon of this.balloons) {
        if (!balloon.active) continue;
        const b = balloon.bulb();
        const dx = nose.x - b.x;
        const dy = nose.y - b.y;
        if (dx * dx + dy * dy < b.radius * b.radius) {
          this.popBalloon(balloon, id);
          if (this.phase !== 'play') return;
        }
      }
    });
    this.balloons = this.balloons.filter(b => b.active);
  }

  private scheduleBigBalloonSpawn() {
    this.bigBalloonTimer?.remove(false);
    this.bigBalloonTimer = this.time.addEvent({
      delay: Phaser.Math.Between(CONFIG.BIG_BALLOON.SPAWN_MIN_MS, CONFIG.BIG_BALLOON.SPAWN_MAX_MS),
      callback: () => {
        if (this.phase !== 'play') return;
        if (!this.bigBalloon) this.spawnBigBalloon();
        else this.scheduleBigBalloonSpawn();
      }
    });
  }

  private spawnBigBalloon() {
    const x = Phaser.Math.Between(120, CONFIG.DESIGN_WIDTH - 120);
    const big = new BigBalloon(this, x, CONFIG.GROUND_Y + CONFIG.BIG_BALLOON.DISPLAY_HEIGHT * 0.3);
    const m = CONFIG.BIG_BALLOON.SPEED_MULTIPLIER;
    const vy = -Phaser.Math.Between(CONFIG.BALLOON.SPEED_Y_MIN, CONFIG.BALLOON.SPEED_Y_MAX) * m;
    const vx = Phaser.Math.Between(CONFIG.BALLOON.SPEED_X_MIN, CONFIG.BALLOON.SPEED_X_MAX) * m * (Math.random() < 0.5 ? -1 : 1);
    big.launch(vx, vy);
    this.bigBalloon = big;
  }

  private updateBigBalloon(dt: number) {
    if (!this.bigBalloon) return;
    this.bigBalloon.update(dt, CONFIG.DESIGN_WIDTH);
    if (!this.bigBalloon.active) {
      this.bigBalloon = undefined;
      if (this.phase === 'play') this.scheduleBigBalloonSpawn();
    }
  }

  private popBigBalloon(by: PlayerId) {
    const big = this.bigBalloon;
    if (!big) return;
    const env = big.zones().envelope;
    this.fx.balloonPop(env.x, env.y, 0xff9f1a);
    this.fx.balloonPop(env.x - 20, env.y + 10, 0x3fd1ff);
    this.fx.balloonPop(env.x + 20, env.y - 10, 0x8be04e);
    this.fx.banner(env.x, env.y - 50, 'JACKPOT!', this.planes[by].def.color);
    this.fx.hitstop(110);
    big.destroy();
    this.bigBalloon = undefined;
    this.scheduleBigBalloonSpawn();
    this.award(by, CONFIG.MATCH.BIG_BALLOON_JACKPOT, env.x, env.y);
  }

  private checkBigBalloonHits() {
    const big = this.bigBalloon;
    if (!big) return;
    const zones = big.zones();
    const basket = new Phaser.Geom.Rectangle(zones.basket.x, zones.basket.y, zones.basket.width, zones.basket.height);
    for (const id of PLAYERS) {
      const plane = this.planes[id];
      if (!plane.isAirborne()) continue;
      const nose = plane.getNosePosition();
      const e = zones.envelope;
      if (Phaser.Math.Distance.Between(nose.x, nose.y, e.x, e.y) < e.radius) {
        this.popBigBalloon(id);
        return;
      }
      if (Phaser.Geom.Intersects.RectangleToRectangle(this.planeRect(plane), basket)) {
        plane.crash();
      }
    }
  }

  // ===========================================================================
  // Collisions
  // ===========================================================================

  private planeRect(plane: Plane) {
    const b = plane.body;
    return new Phaser.Geom.Rectangle(b.x, b.y, b.width, b.height);
  }

  private checkHouse() {
    const house = this.env.house;
    if (!house) return;
    const hb = house.body as Phaser.Physics.Arcade.Body;
    const rect = new Phaser.Geom.Rectangle(hb.x, hb.y, hb.width, hb.height);
    PLAYERS.forEach(id => {
      const plane = this.planes[id];
      if (plane.state === 'CRASHED') return;
      if (Phaser.Geom.Intersects.RectangleToRectangle(this.planeRect(plane), rect)) plane.crash();
    });
  }

  /** BIP-03: hit from above or behind wins; head-on = both crash. */
  private checkPlaneBump() {
    const a = this.planes.p1;
    const b = this.planes.p2;
    if (!a.isAirborne() || !b.isAirborne()) return;
    if (a.isInvulnerable() || b.isInvulnerable()) return;
    if (!Phaser.Geom.Intersects.RectangleToRectangle(this.planeRect(a), this.planeRect(b))) return;

    let winner: Plane | null = null;
    const dy = b.y - a.y; // > 0: a is higher
    if (dy > CONFIG.MATCH.BUMP_ABOVE_PX) winner = a;
    else if (dy < -CONFIG.MATCH.BUMP_ABOVE_PX) winner = b;
    else {
      const va = a.body.velocity;
      const vb = b.body.velocity;
      if (va.x * vb.x + va.y * vb.y > 0) {
        // Same direction: whoever is behind rams the one in front.
        const len = Math.hypot(vb.x, vb.y) || 1;
        const along = ((a.x - b.x) * vb.x + (a.y - b.y) * vb.y) / len;
        winner = along < 0 ? a : b;
      }
    }

    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    if (!winner) {
      this.fx.banner(mx, my - 40, 'CLONK!', 0xffffff);
      a.crash();
      b.crash();
      return;
    }
    const loser = winner === a ? b : a;
    winner.makeInvulnerable(CONFIG.PLANE.BUMP_INVULN_S);
    this.fx.banner(mx, my - 40, 'BONK!', winner.def.color);
    this.fx.hitstop(90);
    loser.crash();
    if (CONFIG.MATCH.RAM_POINTS > 0) this.award(winner.id, CONFIG.MATCH.RAM_POINTS, mx, my);
  }

  // ===========================================================================
  // Power-ups (BIP-09)
  // ===========================================================================

  private grantPowerup(id: PlayerId) {
    this.clearPowerup(id);
    const type = POWERUPS[Phaser.Math.Between(0, POWERUPS.length - 1)];
    this.powerups[id] = { type, remaining: CONFIG.POWERUP.DURATION_MS / 1000 };
    this.stats[id].powerups += 1;
    const plane = this.planes[id];
    if (type === 'speed') plane.speedMultiplier = CONFIG.POWERUP.SPEED_MULT;
    if (type === 'shield') plane.shielded = true;
    if (type === 'reverse') {
      const victim = this.planes[otherPlayer(id)];
      this.fx.banner(victim.x, victim.y - 40, 'CONTROLS REVERSED!', plane.def.color);
    } else {
      this.fx.banner(plane.x, plane.y - 40, POWERUP_LABEL[type], plane.def.color);
    }
  }

  private clearPowerup(id: PlayerId) {
    const plane = this.planes?.[id];
    if (plane) {
      plane.speedMultiplier = 1;
      plane.shielded = false;
    }
    this.powerups[id] = null;
  }

  private updatePowerups(dt: number) {
    PLAYERS.forEach(id => {
      const p = this.powerups[id];
      if (!p) return;
      p.remaining -= dt;
      if (p.remaining <= 0 || (p.type === 'shield' && !this.planes[id].shielded)) {
        this.clearPowerup(id);
        return;
      }
      if (p.type === 'magnet' && this.planes[id].isAirborne()) {
        const nose = this.planes[id].getNosePosition();
        this.balloons.forEach(b => {
          if (b.kind !== id && b.kind !== 'powerup') return;
          const bulb = b.bulb();
          const dx = nose.x - bulb.x;
          const dy = nose.y - bulb.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < CONFIG.POWERUP.MAGNET_RADIUS) {
            b.x += (dx / dist) * CONFIG.POWERUP.MAGNET_PULL * dt;
            b.y += (dy / dist) * CONFIG.POWERUP.MAGNET_PULL * dt;
          }
        });
      }
    });
  }

  private makeShieldBubble(id: PlayerId) {
    const img = this.add.image(0, 0, 'shield-bubble');
    img.setDepth(CONFIG.DEPTH.PLANE + 2);
    img.setTint(planeFor(this.setup, id).color);
    img.setDisplaySize(CONFIG.PLANE.DISPLAY_WIDTH * 1.25, CONFIG.PLANE.DISPLAY_WIDTH * 1.25);
    img.setVisible(false);
    return img;
  }

  private updateShieldBubble(id: PlayerId) {
    const plane = this.planes[id];
    const bubble = this.shieldBubbles[id];
    const on = plane.shielded && plane.state !== 'CRASHED';
    bubble.setVisible(on);
    if (on) {
      bubble.setPosition(plane.x, plane.y);
      bubble.setAlpha(0.55 + Math.sin(this.time.now / 120) * 0.15);
    }
  }

  // ===========================================================================
  // Confetti cannon (BIP-10)
  // ===========================================================================

  private updateCannons(dt: number, inputs: Record<PlayerId, PlaneInput>) {
    const total = CONFIG.CANNON.COOLDOWN_MS / 1000;
    PLAYERS.forEach(id => {
      const plane = this.planes[id];
      this.fireCooldown[id] = Math.max(0, this.fireCooldown[id] - dt);
      if (inputs[id].fire && this.fireCooldown[id] <= 0 && plane.state === 'FLYING') {
        this.fireShot(id);
        this.fireCooldown[id] = total;
      }
      plane.fireCooldownRatio = this.fireCooldown[id] / total;
    });
  }

  private fireShot(owner: PlayerId) {
    const plane = this.planes[owner];
    const nose = plane.getNosePosition();
    const a = degToRad(plane.getWorldAngle());
    const img = this.add.image(nose.x, nose.y, 'shot').setDepth(CONFIG.DEPTH.PLANE + 1);
    this.shots.push({
      img,
      vx: Math.cos(a) * CONFIG.CANNON.SHOT_SPEED,
      vy: -Math.sin(a) * CONFIG.CANNON.SHOT_SPEED,
      life: CONFIG.CANNON.SHOT_LIFE_MS / 1000,
      owner
    });
  }

  private updateShots(dt: number) {
    const r = CONFIG.CANNON.SHOT_RADIUS;
    for (const shot of this.shots) {
      const { img } = shot;
      img.x += shot.vx * dt;
      img.y += shot.vy * dt;
      img.rotation += dt * 12;
      if (img.x < 0) img.x += CONFIG.DESIGN_WIDTH;
      if (img.x > CONFIG.DESIGN_WIDTH) img.x -= CONFIG.DESIGN_WIDTH;
      shot.life -= dt;
      this.fx.shotTrail(img.x, img.y);
      if (shot.life <= 0 || img.y > CONFIG.GROUND_Y || img.y < -20) {
        img.destroy();
        continue;
      }

      // Opponent hit
      const target = this.planes[otherPlayer(shot.owner)];
      if (target.state !== 'CRASHED' && Phaser.Math.Distance.Between(img.x, img.y, target.x, target.y) < CONFIG.CANNON.HIT_RADIUS) {
        if (target.shielded) {
          target.shielded = false;
          this.fx.banner(target.x, target.y - 40, 'BLOCKED!', target.def.color);
        } else {
          target.stun();
          this.stats[shot.owner].hits += 1;
          this.fx.banner(target.x, target.y - 40, 'SPLAT!', this.planes[shot.owner].def.color);
          this.fx.hitstop(60);
        }
        img.destroy();
        continue;
      }

      // Balloons popped by confetti count as popped by the shooter
      const hit = this.balloons.find(b => {
        if (!b.active) return false;
        const bulb = b.bulb();
        return Phaser.Math.Distance.Between(img.x, img.y, bulb.x, bulb.y) < bulb.radius + r;
      });
      if (hit) {
        this.popBalloon(hit, shot.owner);
        img.destroy();
        continue;
      }
      if (this.bigBalloon) {
        const e = this.bigBalloon.zones().envelope;
        if (Phaser.Math.Distance.Between(img.x, img.y, e.x, e.y) < e.radius) {
          this.popBigBalloon(shot.owner);
          img.destroy();
        }
      }
    }
    this.shots = this.shots.filter(s => s.img.active);
    this.balloons = this.balloons.filter(b => b.active);
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private snapshots(): PlaneSnapshot[] {
    return PLAYERS.map(id => this.planes[id].snapshot());
  }

  private worldView(self: PlayerId, snaps: PlaneSnapshot[]): WorldView {
    const house = this.env.house?.body as Phaser.Physics.Arcade.Body | undefined;
    return {
      self: snaps.find(s => s.id === self)!,
      opponent: snaps.find(s => s.id !== self)!,
      balloons: this.balloons.filter(b => b.active).map(b => b.snapshot()),
      bigBalloon: this.bigBalloon?.zones(),
      house: house
        ? { x: house.x, y: house.y, width: house.width, height: house.height }
        : { x: 0, y: 0, width: 0, height: 0 },
      groundY: CONFIG.GROUND_Y,
      worldWidth: CONFIG.DESIGN_WIDTH,
      worldHeight: CONFIG.DESIGN_HEIGHT
    };
  }

  private updateHud() {
    PLAYERS.forEach(id => {
      const p = this.powerups[id];
      this.hud.setPowerup(id, p ? p.type : null, p ? p.remaining / (CONFIG.POWERUP.DURATION_MS / 1000) : 0);
      this.hud.setCannon(id, 1 - this.planes[id].fireCooldownRatio);
    });
  }

  private clearField() {
    this.balloonTimer?.remove(false);
    this.bigBalloonTimer?.remove(false);
    this.balloons.forEach(b => b.destroy());
    this.balloons = [];
    this.bigBalloon?.destroy();
    this.bigBalloon = undefined;
    this.shots.forEach(s => s.img.destroy());
    this.shots = [];
  }

  private toggleDebug() {
    if (!Phaser.Input.Keyboard.JustDown(this.debugKey)) return;
    const world = this.physics.world;
    world.drawDebug = !world.drawDebug;
    if (world.drawDebug) {
      if (!world.debugGraphic) world.createDebugGraphic();
      world.debugGraphic?.setVisible(true).setDepth(CONFIG.DEPTH.OVERLAY);
    } else {
      world.debugGraphic?.clear();
      world.debugGraphic?.setVisible(false);
    }
  }

  private cleanup() {
    this.celebrateTween?.stop();
    this.clearField();
    this.fx.destroy();
    this.clouds.destroy();
    this.hints.destroy();
    this.controls.p1?.destroy();
    this.controls.p2?.destroy();
    this.time.removeAllEvents();
  }
}
