import Phaser from 'phaser';
import { CONFIG } from '../config';
import type { PlaneDef } from '../players';
import { PlaneState } from '../types';
import type { PlaneInput, PlaneSnapshot, PlayerId } from '../types';
import { degToRad, lerpExp, normalizeAngle, wrap } from '../utils/math';

export { PlaneState };
export type { PlaneInput };

export class Plane extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  public state: PlaneState = PlaneState.GROUNDED;
  public inCloud = false;
  public readonly id: PlayerId;
  public readonly def: PlaneDef;
  /** Called with the wreck position when the plane crashes. */
  public onCrash?: (x: number, y: number) => void;
  /** Called when a shield absorbs a crash. */
  public onShieldSave?: (x: number, y: number) => void;
  /** Called the moment the plane leaves the ground. */
  public onTakeoff?: () => void;

  /** Power-up / combat modifiers, driven by GameScene. */
  public speedMultiplier = 1;
  public shielded = false;
  public fireCooldownRatio = 0;

  private readonly startX: number;
  private readonly startFacing: number;

  private speed = 0;
  private heading = 0;
  private targetHeading = 0;
  private facing = 1;

  private stallVelocityX = 0;
  private stallVelocityY = 0;
  private takeoffGrace = 0;
  private invulnerable = 0;
  private lastVelocityX = 0;
  private lastVelocityY = 0;
  private boostLocked = false;
  private diving = false;
  private stallImminent = false;
  private wobbleTime = 0;

  // Flip (Immelmann half loop / split-S) state
  private flipRemaining = 0;
  private flipDirection = 1; // +1 = loop up and over, -1 = dive down and under
  private flipStartHeading = 0;
  private prevLeft = false;
  private prevRight = false;

  private propeller?: Phaser.GameObjects.Image;
  private crashTimers: Phaser.Time.TimerEvent[] = [];
  private crashPieces: Phaser.GameObjects.Image[] = [];

  constructor(scene: Phaser.Scene, x: number, def: PlaneDef, id: PlayerId, startFacing: number) {
    super(scene, x, CONFIG.GROUND_Y, def.texture);

    this.id = id;
    this.def = def;
    this.startX = x;
    this.startFacing = startFacing;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(CONFIG.DEPTH.PLANE);
    this.setOrigin(0.5, 0.5);
    this.setScale(CONFIG.PLANE.DISPLAY_WIDTH / this.width);
    this.body.setAllowGravity(false);
    this.applyPlaneHitbox();

    this.facing = startFacing;

    if (scene.textures.exists('prop-blur')) {
      this.propeller = scene.add.image(this.x, this.y, 'prop-blur');
      this.propeller.setDepth(CONFIG.DEPTH.PLANE + 1);
      this.propeller.setDisplaySize(CONFIG.PLANE.PROP_WIDTH, CONFIG.PLANE.PROP_HEIGHT);
    }

    this.resetToStart();
  }

  static groundY() {
    return CONFIG.GROUND_Y - CONFIG.PLANE.HEIGHT * 0.5 + CONFIG.PLANE.GROUND_WHEEL_OFFSET;
  }

  update(dt: number, input: PlaneInput, worldWidth: number, groundY: number) {
    if (this.invulnerable > 0) this.invulnerable = Math.max(0, this.invulnerable - dt);
    if (this.state === PlaneState.CRASHED) {
      this.updatePropeller();
      return;
    }

    const leftPressed = input.left && !this.prevLeft;
    const rightPressed = input.right && !this.prevRight;
    this.prevLeft = input.left;
    this.prevRight = input.right;

    const planeHalfHeight = CONFIG.PLANE.HEIGHT * 0.5;
    this.diving = false;
    this.stallImminent = false;

    if (this.state === PlaneState.GROUNDED) {
      this.setY(groundY - planeHalfHeight + CONFIG.PLANE.GROUND_WHEEL_OFFSET);

      if (input.up) {
        this.speed = Math.min(this.speed + CONFIG.PLANE.GROUND_ACCEL * dt, CONFIG.PLANE.MAX_SPEED);
      } else {
        this.speed = Math.max(this.speed - CONFIG.PLANE.GROUND_ACCEL * dt, 0);
      }

      if (this.speed >= CONFIG.PLANE.MAX_SPEED) {
        this.state = PlaneState.FLYING;
        this.takeoffGrace = CONFIG.PLANE.TAKEOFF_GRACE_MS / 1000;
        this.heading = CONFIG.PLANE.TAKEOFF_ANGLE;
        this.targetHeading = CONFIG.PLANE.TAKEOFF_ANGLE;
        this.boostLocked = false;
        this.onTakeoff?.();
      } else {
        this.targetHeading = 0;
        this.heading = lerpExp(this.heading, this.targetHeading, CONFIG.PLANE.TURN_SMOOTHING, dt);
      }

      this.body.setVelocity(this.facing * this.speed * this.speedMultiplier, 0);
      this.lastVelocityX = this.body.velocity.x;
      this.lastVelocityY = this.body.velocity.y;
    } else if (this.state === PlaneState.FLYING) {
      // Flip: press the direction opposite to where you're travelling -> half loop,
      // then keep flying the other way upside down.
      const travelX = Math.cos(degToRad(this.getWorldAngle()));
      if (
        this.flipRemaining <= 0 &&
        ((leftPressed && travelX > CONFIG.PLANE.FLIP_MIN_TRAVEL_X) || (rightPressed && travelX < -CONFIG.PLANE.FLIP_MIN_TRAVEL_X))
      ) {
        this.startFlip();
      }

      if (this.flipRemaining > 0) {
        this.updateFlip(dt);
      } else {
        if (input.up) this.targetHeading += CONFIG.PLANE.TURN_RATE * dt;
        if (input.down) this.targetHeading -= CONFIG.PLANE.TURN_RATE * dt;
        this.heading = lerpExp(this.heading, this.targetHeading, CONFIG.PLANE.TURN_SMOOTHING, dt);

        const normalizedHeading = normalizeAngle(this.heading);
        const noseDown =
          normalizedHeading >= CONFIG.PLANE.BOOST_ANGLE_MIN && normalizedHeading <= CONFIG.PLANE.BOOST_ANGLE_MAX;
        const noseUp =
          normalizedHeading >= CONFIG.PLANE.CLIMB_ANGLE_MIN && normalizedHeading <= CONFIG.PLANE.CLIMB_ANGLE_MAX;
        const boostMax = CONFIG.PLANE.MAX_SPEED * CONFIG.PLANE.BOOST_MAX_RATIO;
        const climbTarget = CONFIG.PLANE.MAX_SPEED * CONFIG.PLANE.CLIMB_MIN_RATIO;

        if (!this.boostLocked && noseDown) {
          this.speed = lerpExp(this.speed, boostMax, CONFIG.PLANE.BOOST_SPEED_SMOOTHING, dt);
          this.diving = true;
        } else if (noseUp) {
          this.speed = lerpExp(this.speed, climbTarget, CONFIG.PLANE.CLIMB_SPEED_SMOOTHING, dt);
        }

        const absHeading = Math.abs(normalizedHeading);
        if (absHeading >= 70 && absHeading <= 110) {
          this.speed = Math.max(0, this.speed - CONFIG.PLANE.LOOP_DECEL * dt);
        }

        if (this.speed <= CONFIG.PLANE.MAX_SPEED * 0.3) {
          this.enterStall();
        } else {
          const climbing = Math.sin(degToRad(normalizedHeading)) > 0.3;
          this.stallImminent =
            (climbing && this.speed < CONFIG.PLANE.MAX_SPEED * CONFIG.PLANE.STALL_WARN_RATIO) ||
            this.y < CONFIG.PLANE.CEILING_WARN_Y;
        }
      }

      if (this.state === PlaneState.FLYING && this.y <= 0) this.enterStall();

      if (this.state === PlaneState.FLYING) {
        const angleRad = degToRad(this.getWorldAngle());
        const v = this.speed * this.speedMultiplier;
        const vx = Math.cos(angleRad) * v;
        const vy = -Math.sin(angleRad) * v;
        const lowSpeedThreshold = CONFIG.PLANE.MAX_SPEED * CONFIG.PLANE.LOW_SPEED_RATIO;
        this.body.setVelocity(vx, this.speed < lowSpeedThreshold ? Math.max(vy, CONFIG.PLANE.LOW_SPEED_FALL) : vy);
        this.lastVelocityX = this.body.velocity.x;
        this.lastVelocityY = this.body.velocity.y;
      }
    } else if (this.state === PlaneState.STALLED) {
      if (input.up) this.targetHeading += CONFIG.PLANE.TURN_RATE * dt;
      if (input.down) this.targetHeading -= CONFIG.PLANE.TURN_RATE * dt;
      this.heading = lerpExp(this.heading, this.targetHeading, CONFIG.PLANE.TURN_SMOOTHING, dt);

      const stallAccel = CONFIG.PLANE.GROUND_ACCEL * CONFIG.PLANE.STALL_ACCEL_RATIO;
      this.stallVelocityY = Math.min(this.stallVelocityY + stallAccel * dt, CONFIG.PLANE.MAX_SPEED);

      const worldAngle = normalizeAngle(this.getWorldAngle());
      const noseDown = worldAngle >= CONFIG.PLANE.BOOST_ANGLE_MIN && worldAngle <= CONFIG.PLANE.BOOST_ANGLE_MAX;

      let recovered = false;
      if (noseDown) {
        const boostMax = CONFIG.PLANE.MAX_SPEED * CONFIG.PLANE.BOOST_MAX_RATIO;
        this.speed = lerpExp(this.speed, boostMax, CONFIG.PLANE.BOOST_SPEED_SMOOTHING, dt);
        if (this.speed >= CONFIG.PLANE.MAX_SPEED * 0.3) {
          this.state = PlaneState.FLYING;
          this.boostLocked = false;
          recovered = true;
        }
      }

      if (!recovered) {
        this.stallVelocityX = lerpExp(this.stallVelocityX, 0, CONFIG.PLANE.STALL_X_DAMPING, dt);
        this.body.setVelocity(this.stallVelocityX, this.stallVelocityY);
      }
      this.lastVelocityX = this.body.velocity.x;
      this.lastVelocityY = this.body.velocity.y;
    }

    if (this.takeoffGrace > 0) this.takeoffGrace = Math.max(0, this.takeoffGrace - dt);

    this.applyVisualRotation(dt);
    this.updatePropeller();

    this.setX(wrap(this.x, 0, worldWidth));

    const groundContactY = groundY - planeHalfHeight + CONFIG.PLANE.GROUND_WHEEL_OFFSET;
    if (this.state !== PlaneState.GROUNDED && this.takeoffGrace <= 0 && this.y >= groundContactY) {
      this.crash();
    }
  }

  /** Returns true if the plane actually crashed (false if invulnerable or a shield absorbed it). */
  crash(): boolean {
    if (this.state === PlaneState.CRASHED || this.invulnerable > 0) return false;

    if (this.shielded && this.state !== PlaneState.GROUNDED) {
      this.shielded = false;
      this.bounceUp();
      this.onShieldSave?.(this.x, this.y);
      return false;
    }

    this.state = PlaneState.CRASHED;
    this.speed = 0;
    this.flipRemaining = 0;
    this.body?.setVelocity(0, 0);
    this.setVisible(false);
    this.updatePropeller();
    this.onCrash?.(this.x, this.y);

    // The wreck stays on the ground; GameScene calls resetToStart() once the
    // parachuting pilot has landed.
    this.spawnCrashPieces(() => undefined);
    return true;
  }

  /** Confetti hit: knocks a flying plane into a stall, or stops a taxiing one. */
  stun() {
    if (this.invulnerable > 0) return;
    if (this.state === PlaneState.FLYING) {
      this.flipRemaining = 0;
      this.enterStall();
      this.stallVelocityY = CONFIG.PLANE.STUN_DROP_SPEED;
    } else if (this.state === PlaneState.GROUNDED) {
      this.speed = 0;
    }
  }

  /** Short invulnerability (after a bump win or a shield save). */
  makeInvulnerable(seconds: number) {
    this.invulnerable = Math.max(this.invulnerable, seconds);
  }

  isInvulnerable() {
    return this.invulnerable > 0;
  }

  resetToStart() {
    this.cancelCrashPieces();
    this.state = PlaneState.GROUNDED;
    this.speed = 0;
    this.heading = 0;
    this.targetHeading = 0;
    this.facing = this.startFacing;
    this.flipRemaining = 0;
    this.setPosition(this.startX, Plane.groundY());
    this.setAlpha(1);
    this.setVisible(true);
    this.body?.setVelocity(0, 0);
    this.inCloud = false;
    this.takeoffGrace = 0;
    this.invulnerable = 0;
    this.stallVelocityX = 0;
    this.stallVelocityY = 0;
    this.lastVelocityX = 0;
    this.lastVelocityY = 0;
    this.boostLocked = false;
    this.applyVisualRotation(0);
    this.updatePropeller();
  }

  destroy(fromScene?: boolean) {
    this.cancelCrashPieces();
    this.propeller?.destroy();
    super.destroy(fromScene);
  }

  setInCloud(value: boolean) {
    if (this.state === PlaneState.CRASHED) return;
    this.inCloud = value;
    this.setAlpha(value ? CONFIG.PLANE.CLOUD_ALPHA : 1);
  }

  getNosePosition(): { x: number; y: number } {
    const angleRad = degToRad(this.getWorldAngle());
    const noseOffset = this.displayWidth * CONFIG.PLANE.NOSE_OFFSET_RATIO;
    return {
      x: this.x + Math.cos(angleRad) * noseOffset,
      y: this.y - Math.sin(angleRad) * noseOffset
    };
  }

  /** World angle in degrees: 0 = right, 90 = up. */
  getWorldAngle() {
    return this.facing >= 0 ? this.heading : 180 - this.heading;
  }

  isAirborne() {
    return this.state === PlaneState.FLYING || this.state === PlaneState.STALLED;
  }

  snapshot(): PlaneSnapshot {
    return {
      id: this.id,
      x: this.x,
      y: this.y,
      angleDeg: normalizeAngle(this.getWorldAngle()),
      speed: this.speed * this.speedMultiplier,
      maxSpeed: CONFIG.PLANE.MAX_SPEED,
      vx: this.body?.velocity.x ?? 0,
      vy: this.body?.velocity.y ?? 0,
      state: this.state,
      stallImminent: this.stallImminent,
      diving: this.diving,
      flipping: this.flipRemaining > 0,
      pitchSign: this.facing >= 0 ? 1 : -1,
      color: this.def.color,
      fireCooldownRatio: this.fireCooldownRatio
    };
  }

  // ---------------------------------------------------------------------------


  private startFlip() {
    // Loop up and over, unless close to the ceiling: then dive under.
    this.flipDirection = this.y < CONFIG.PLANE.FLIP_SPLIT_S_ABOVE_Y ? -1 : 1;
    this.flipRemaining = CONFIG.PLANE.FLIP_DURATION / 1000;
    this.flipStartHeading = this.heading;
  }

  private updateFlip(dt: number) {
    const total = CONFIG.PLANE.FLIP_DURATION / 1000;
    this.flipRemaining = Math.max(0, this.flipRemaining - dt);
    // Ease in-out so the half loop starts and ends gently.
    const t = 1 - this.flipRemaining / total;
    const eased = 0.5 - 0.5 * Math.cos(Math.PI * t);
    this.heading = this.flipStartHeading + this.flipDirection * 180 * eased;
    this.targetHeading = this.heading;
    if (this.flipRemaining <= 0) {
      // Half loop complete: now flying the other way, upside down. No roll.
      this.heading = normalizeAngle(this.heading);
      this.targetHeading = this.heading;
    }
  }

  private bounceUp() {
    this.state = PlaneState.FLYING;
    this.flipRemaining = 0;
    this.heading = CONFIG.PLANE.SHIELD_BOUNCE_ANGLE;
    this.targetHeading = this.heading;
    this.speed = Math.max(this.speed, CONFIG.PLANE.MAX_SPEED);
    this.boostLocked = false;
    this.y = Math.min(this.y, Plane.groundY() - CONFIG.PLANE.SHIELD_BOUNCE_LIFT);
    this.takeoffGrace = CONFIG.PLANE.TAKEOFF_GRACE_MS / 1000;
    this.makeInvulnerable(CONFIG.PLANE.SHIELD_INVULN_S);
  }

  private enterStall() {
    if (this.state !== PlaneState.FLYING) return;
    this.state = PlaneState.STALLED;
    this.speed = 0;
    this.stallVelocityX = this.body.velocity.x;
    this.stallVelocityY = 0;
    this.targetHeading = this.heading;
    this.body.setVelocity(0, 0);
    this.boostLocked = true;
  }

  private applyVisualRotation(dt: number) {
    const texSign = Math.cos(degToRad(this.def.forwardAngle)) >= 0 ? 1 : -1;
    // During a flip the plane is (correctly) upside down at the top of the loop.
    this.setFlipY(this.facing !== texSign);
    let wobble = 0;
    if (this.stallImminent || this.state === PlaneState.STALLED) {
      this.wobbleTime += dt;
      wobble = Math.sin(this.wobbleTime * CONFIG.PLANE.WOBBLE_FREQ) * CONFIG.PLANE.WOBBLE_DEG;
    }
    this.setRotation(degToRad(-(normalizeAngle(this.getWorldAngle()) - this.def.forwardAngle) + wobble));
  }

  private updatePropeller() {
    if (!this.propeller) return;
    const visible = this.state !== PlaneState.CRASHED && this.visible;
    this.propeller.setVisible(visible);
    if (!visible) return;
    const nose = this.getNosePosition();
    this.propeller.setPosition(nose.x, nose.y);
    this.propeller.setRotation(this.rotation);
    const running = this.state === PlaneState.FLYING || this.speed > 1;
    const baseScaleY = CONFIG.PLANE.PROP_HEIGHT / this.propeller.height;
    this.propeller.setScale(CONFIG.PLANE.PROP_WIDTH / this.propeller.width, baseScaleY * (running ? 0.8 + Math.random() * 0.2 : 0.9));
    this.propeller.setAlpha((this.inCloud ? CONFIG.PLANE.CLOUD_ALPHA : 1) * (running ? 0.85 : 0.4));
  }

  private applyPlaneHitbox() {
    // Body sizes are in un-scaled texture pixels.
    const w = this.width * CONFIG.PLANE.HITBOX_SCALE_X;
    const h = this.height * CONFIG.PLANE.HITBOX_SCALE_Y;
    this.body.setSize(w, h, false);
    this.body.setOffset((this.width - w) * 0.5, (this.height - h) * 0.5);
  }

  private cancelCrashPieces() {
    this.crashTimers.forEach(t => t.remove(false));
    this.crashTimers = [];
    this.crashPieces.forEach(p => {
      const key = p.texture?.key;
      p.destroy();
      if (key && this.scene?.textures.exists(key)) this.scene.textures.remove(key);
    });
    this.crashPieces = [];
  }

  private spawnCrashPieces(onAllLanded: () => void) {
    this.cancelCrashPieces();
    const scene = this.scene;
    const source = this.texture.getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    const sourceWidth = source.width || this.frame.width;
    const sourceHeight = source.height || this.frame.height;
    const slices = 5;
    const sliceWidth = sourceWidth / slices;
    const sliceDisplayWidth = this.displayWidth / slices;
    const sliceDisplayHeight = this.displayHeight;
    const topLeftX = this.x - this.displayWidth * 0.5;
    const topLeftY = this.y - this.displayHeight * 0.5;
    const flipY = this.flipY;
    const startAngle = Phaser.Math.RadToDeg(this.rotation);

    let landedCount = 0;
    const landOne = () => {
      landedCount += 1;
      if (landedCount >= slices) {
        this.crashTimers = [];
        onAllLanded();
      }
    };

    for (let i = 0; i < slices; i += 1) {
      const textureKey = `crash-${this.texture.key}-${scene.time.now}-${i}`;
      const canvasTex = scene.textures.createCanvas(textureKey, Math.ceil(sliceWidth), sourceHeight);
      if (!canvasTex) {
        landOne();
        continue;
      }
      const ctx = canvasTex.getContext();
      ctx.drawImage(source as CanvasImageSource, i * sliceWidth, 0, sliceWidth, sourceHeight, 0, 0, sliceWidth, sourceHeight);
      canvasTex.refresh();

      const piece = scene.add.image(0, 0, textureKey);
      piece.setOrigin(0.5, 0.5);
      piece.setDepth(CONFIG.DEPTH.PLANE);
      piece.setDisplaySize(sliceDisplayWidth, sliceDisplayHeight);
      piece.setFlipY(flipY);
      this.crashPieces.push(piece);

      const g = Phaser.Math.FloatBetween(180, 480);
      const vx = this.lastVelocityX;
      const vy0 = this.lastVelocityY;
      const targetY = CONFIG.GROUND_Y - piece.displayHeight * 0.5 + CONFIG.PLANE.GROUND_WHEEL_OFFSET;
      const startX = topLeftX + (i + 0.5) * sliceDisplayWidth;
      const startY = topLeftY + sliceDisplayHeight * 0.5;
      const spinSpeed = Phaser.Math.FloatBetween(-540, 540);
      const startTime = scene.time.now;
      piece.setPosition(startX, startY);

      let landed = false;
      const timer = scene.time.addEvent({
        delay: 16,
        loop: true,
        callback: () => {
          if (landed) return;
          const elapsed = (scene.time.now - startTime) / 1000;
          const width = CONFIG.DESIGN_WIDTH;
          const x = startX + vx * elapsed;
          piece.x = ((x % width) + width) % width;
          piece.y = Math.min(startY + vy0 * elapsed + 0.5 * g * elapsed * elapsed, targetY);
          piece.angle = startAngle + spinSpeed * elapsed;
          if (piece.y >= targetY || elapsed > 4) {
            landed = true;
            timer.remove(false);
            landOne();
          }
        }
      });
      this.crashTimers.push(timer);
    }
  }
}
