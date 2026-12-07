import { CONFIG } from '../config';
import { PlaneState } from '../types';
import type { BalloonSnapshot, PlaneInput, PlaneSnapshot, RectLike, WorldView } from '../types';
import { clamp, lerp, normalizeAngle, randRange } from '../utils/math';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

type Plan = {
  kind: 'balloon' | 'envelope' | 'opponent' | 'cruise';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  powerup: boolean;
  age: number;
};

type Box = { l: number; r: number; t: number; b: number };

/**
 * Computer pilot. Pure decision logic: feed it a WorldView every frame, get a PlaneInput back.
 * Expects RectLike (house, basket) as TOP-LEFT based rectangles.
 */
export class BotPilot {
  private difficulty: number;
  private facing: 1 | -1 = 1;
  private prevAngle: number | null = null;
  private omega = 0;
  private lastOut: PlaneInput = { up: false, down: false, left: false, right: false, fire: false };
  private holdTime = 0;
  private ignoreFacingObs = 0;
  private thinkTimer = 0;
  private plan: Plan | null = null;
  private jitter = 0;
  private jitterTimer = 0;
  private blacklist: { x: number; y: number; t: number }[] = [];
  private diving = false;
  private wantEnvelope = false;
  private bigSeen = false;
  private flipTimer = 0;
  private flipCooldown = 0;
  private flipDir: 1 | -1 = 1;
  private lastRotPos = true;
  private alignedFor = 0;

  constructor(opts?: { difficulty?: number }) {
    this.difficulty = clamp(opts?.difficulty ?? CONFIG.AI.DEFAULT_DIFFICULTY, 0, 1);
  }

  think(view: WorldView, dt: number): PlaneInput {
    const A = CONFIG.AI;
    const s = view.self;
    const out: PlaneInput = { up: false, down: false, left: false, right: false, fire: false };
    dt = clamp(dt, 0.001, 0.1);

    if (s.state === PlaneState.CRASHED) {
      this.reset();
      return out;
    }

    if (s.state === PlaneState.GROUNDED) {
      const vxSign = Math.abs(s.vx) > 3 ? Math.sign(s.vx) : s.x < view.worldWidth / 2 ? 1 : -1;
      this.facing = vxSign >= 0 ? 1 : -1;
      this.prevAngle = null;
      this.omega = 0;
      this.diving = false;
      this.plan = null;
      out.up = true;
      this.lastOut = out;
      return out;
    }

    // ---- bookkeeping ----
    this.updateOmega(s, dt);
    this.updateFacing(s, dt);
    // The plane reports how pitch input maps to rotation; trust that over inference
    // (a half-loop flip leaves the plane inverted without changing the mapping).
    this.facing = s.pitchSign;
    this.flipCooldown = Math.max(0, this.flipCooldown - dt);
    this.jitterTimer -= dt;
    this.blacklist = this.blacklist.filter(b => (b.t -= dt) > 0);

    const theta = normalizeAngle(s.angleDeg);
    const ownId = s.id;

    // ---- plan (throttled by reaction time) ----
    if (this.plan) {
      this.plan.age += dt;
      this.plan.x += this.plan.vx * dt;
      this.plan.y += this.plan.vy * dt;
    }
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = lerp(A.REACTION_MAX_S, A.REACTION_MIN_S, this.difficulty) * randRange(0.7, 1.3);
      this.pickPlan(view);
    }

    // ---- desired world angle ----
    let desired = this.baseDesired(view, theta);

    // Avoid opponent-coloured balloons near our path
    desired = this.avoidBad(view, desired);

    // Speed management
    const speedFrac = s.speed / s.maxSpeed;
    if (s.state === PlaneState.STALLED) {
      this.diving = true;
    } else if (speedFrac < A.SPEED_DIVE_BELOW && view.groundY - s.y > A.DIVE_MIN_CLEARANCE) {
      this.diving = true;
    } else if (speedFrac > A.SPEED_DIVE_UNTIL) {
      this.diving = false;
    }
    let preferDown = view.groundY - s.y > A.DIVE_MIN_CLEARANCE;
    if (this.diving) {
      desired = -90;
      preferDown = true;
    }

    // Altitude band when cruising (no real target)
    if (!this.plan || this.plan.kind === 'cruise') {
      desired = this.applyBand(view, theta, desired);
    }

    // Hazards: house / basket
    const haz = this.hazardAvoid(view, out);
    if (haz !== null) desired = haz;

    // Ceiling and ground safety override everything (stall can only dive)
    if (s.state === PlaneState.FLYING) {
      const safe = this.boundarySafety(view, theta);
      if (safe !== null) {
        desired = safe;
        this.diving = false;
      }
    }

    // ---- pitch control ----
    const pred = theta + this.omega * A.TURN_LAG_S;
    const diff = normalizeAngle(desired - pred);
    if (Math.abs(diff) > A.ANGLE_DEADBAND_DEG) {
      let rotPos = diff > 0;
      if (Math.abs(diff) > 165) {
        // straight behind: commit to a loop direction
        const overTheTop = !preferDown;
        rotPos = Math.cos(theta * RAD) > 0 ? overTheTop : !overTheTop;
        if (Math.abs(diff) < 172) rotPos = this.lastRotPos;
      }
      this.lastRotPos = rotPos;
      const up = this.facing > 0 ? rotPos : !rotPos;
      out.up = up;
      out.down = !up;
    }

    // ---- flip manoeuvre (house escape) ----
    if (this.flipTimer > 0) {
      this.flipTimer -= dt;
      if (this.flipDir > 0) out.right = true;
      else out.left = true;
    }

    // ---- fire ----
    out.fire = this.decideFire(view, dt, theta, ownId);

    // facing observation bookkeeping
    const same = out.up === this.lastOut.up && out.down === this.lastOut.down && (out.up || out.down);
    this.holdTime = same ? this.holdTime + dt : 0;
    this.lastOut = out;
    return out;
  }

  // ------------------------------------------------------------------
  private reset() {
    this.prevAngle = null;
    this.omega = 0;
    this.plan = null;
    this.diving = false;
    this.holdTime = 0;
    this.flipTimer = 0;
    this.alignedFor = 0;
  }

  private updateOmega(s: PlaneSnapshot, dt: number) {
    const a = normalizeAngle(s.angleDeg);
    if (this.prevAngle !== null) {
      const raw = normalizeAngle(a - this.prevAngle) / dt;
      this.omega = lerp(this.omega, clamp(raw, -600, 600), 0.45);
    }
    this.prevAngle = a;
  }

  /** Learn which way the plane faces by watching how it responds to pitch input. */
  private updateFacing(s: PlaneSnapshot, dt: number) {
    this.ignoreFacingObs = Math.max(0, this.ignoreFacingObs - dt);
    if (s.flipping) this.ignoreFacingObs = 0.4;
    const o = this.lastOut;
    if (
      this.ignoreFacingObs <= 0 &&
      this.holdTime >= CONFIG.AI.FACING_OBS_MIN_S &&
      Math.abs(this.omega) > CONFIG.AI.FACING_OBS_MIN_RATE &&
      (o.up !== o.down)
    ) {
      const rotPos = this.omega > 0;
      this.facing = rotPos === o.up ? 1 : -1;
    }
  }

  private wdx(view: WorldView, fromX: number, toX: number) {
    const W = view.worldWidth;
    let d = (toX - fromX) % W;
    if (d > W / 2) d -= W;
    if (d < -W / 2) d += W;
    return d;
  }

  private isBad(view: WorldView, b: BalloonSnapshot) {
    return b.kind !== 'powerup' && b.kind !== view.self.id;
  }

  private interceptOf(view: WorldView, px: number, py: number, vx: number, vy: number) {
    const s = view.self;
    const v = Math.max(s.speed, s.maxSpeed * 0.6);
    let tx = px;
    let ty = py;
    for (let i = 0; i < 3; i++) {
      const dx = this.wdx(view, s.x, tx);
      const dy = ty - s.y;
      const t = Math.hypot(dx, dy) / v;
      tx = px + vx * t;
      ty = py + vy * t;
    }
    return { x: s.x + this.wdx(view, s.x, tx), y: ty };
  }

  private distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
    const abx = bx - ax;
    const aby = by - ay;
    const len2 = abx * abx + aby * aby;
    const t = len2 > 0 ? clamp(((px - ax) * abx + (py - ay) * aby) / len2, 0, 1) : 0;
    return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
  }

  private box(r: RectLike, mx: number, mt: number, groundY: number, toGround: boolean): Box {
    return { l: r.x - mx, r: r.x + r.width + mx, t: r.y - mt, b: toGround ? groundY + 50 : r.y + r.height + mt };
  }

  private segHitsBox(ax: number, ay: number, bx: number, by: number, bo: Box) {
    for (let i = 0; i <= 8; i++) {
      const x = lerp(ax, bx, i / 8);
      const y = lerp(ay, by, i / 8);
      if (x > bo.l && x < bo.r && y > bo.t && y < bo.b) return true;
    }
    return false;
  }

  private houseBox(view: WorldView) {
    return this.box(view.house, CONFIG.AI.HOUSE_MARGIN_X, CONFIG.AI.HOUSE_MARGIN_TOP, view.groundY, true);
  }

  private basketBox(view: WorldView): Box | null {
    if (!view.bigBalloon) return null;
    const m = CONFIG.AI.BASKET_MARGIN;
    return this.box(view.bigBalloon.basket, m, m, view.groundY, false);
  }

  // ------------------------------------------------------------------
  private pickPlan(view: WorldView) {
    const A = CONFIG.AI;
    const s = view.self;
    const opp = view.opponent;
    const theta = normalizeAngle(s.angleDeg);
    const speed = Math.max(s.speed, s.maxSpeed * 0.6);
    const houseBox = this.houseBox(view);
    const basketBox = this.basketBox(view);

    // Envelope roll, once per appearance
    if (view.bigBalloon && !this.bigSeen) {
      this.wantEnvelope = Math.random() < A.ENVELOPE_CHANCE * (0.5 + 0.5 * this.difficulty);
    }
    this.bigSeen = !!view.bigBalloon;
    if (!view.bigBalloon) this.wantEnvelope = false;

    const hazardPenalty = (tx: number, ty: number) => {
      let p = 0;
      if (this.segHitsBox(s.x, s.y, tx, ty, houseBox)) p += A.TARGET_BAD_PATH_PENALTY;
      if (basketBox && this.segHitsBox(s.x, s.y, tx, ty, basketBox)) p += A.TARGET_BAD_PATH_PENALTY;
      return p;
    };
    const turnCost = (tx: number, ty: number) => {
      const ang = Math.atan2(-(ty - s.y), tx - s.x) * DEG;
      return Math.abs(normalizeAngle(ang - theta)) * RAD * A.TARGET_BEHIND_PENALTY;
    };

    // Keep the old target if it is still valid (hysteresis)
    let keepIdx = -1;
    if (this.plan && this.plan.kind === 'balloon' && this.plan.age < A.TARGET_MAX_HOLD_S) {
      let bestD = 90;
      view.balloons.forEach((b, i) => {
        if (this.isBad(view, b)) return;
        const d = Math.hypot(this.wdx(view, this.plan!.x, b.x), b.y - this.plan!.y);
        if (d < bestD) {
          bestD = d;
          keepIdx = i;
        }
      });
    } else if (this.plan && this.plan.kind === 'balloon' && this.plan.age >= A.TARGET_MAX_HOLD_S) {
      this.blacklist.push({ x: this.plan.x, y: this.plan.y, t: A.TARGET_BLACKLIST_S });
    }

    let bestCost = Infinity;
    let best: Plan | null = null;

    view.balloons.forEach((b, i) => {
      if (this.isBad(view, b)) return;
      if (b.y > view.groundY - A.TARGET_MAX_Y_FROM_GROUND || b.y < A.TARGET_MIN_Y) return;
      if (this.blacklist.some(bl => Math.hypot(this.wdx(view, bl.x, b.x), b.y - bl.y) < 70)) return;
      const ic = this.interceptOf(view, b.x, b.y, b.vx, b.vy);
      if (ic.y > view.groundY - A.TARGET_MAX_Y_FROM_GROUND || ic.y < A.TARGET_MIN_Y) return;
      const dist = Math.hypot(ic.x - s.x, ic.y - s.y);
      let cost = dist / speed + turnCost(ic.x, ic.y) + hazardPenalty(ic.x, ic.y);
      if (b.kind === 'powerup') cost -= A.POWERUP_BONUS;
      for (const o of view.balloons) {
        if (!this.isBad(view, o)) continue;
        const d = this.distToSegment(o.x, o.y, s.x, s.y, ic.x, ic.y);
        if (d < o.radius + b.radius + 20) cost += A.TARGET_BAD_PATH_PENALTY;
      }
      if (i === keepIdx) cost -= 0.35;
      if (cost < bestCost) {
        bestCost = cost;
        best = { kind: 'balloon', x: b.x, y: b.y, vx: b.vx, vy: b.vy, radius: b.radius, powerup: b.kind === 'powerup', age: 0 };
        if (i === keepIdx && this.plan) best.age = this.plan.age;
      }
    });

    // Envelope
    const big = view.bigBalloon;
    if (big && this.wantEnvelope) {
      const e = big.envelope;
      const dx = this.wdx(view, s.x, e.x);
      const dist = Math.hypot(dx, e.y - s.y);
      if (dist < A.ENVELOPE_MAX_DIST && e.y > A.TARGET_MIN_Y && e.y < view.groundY - 200) {
        best = { kind: 'envelope', x: e.x, y: e.y - e.radius * 0.25, vx: 0, vy: 0, radius: e.radius, powerup: false, age: 0 };
      }
    }

    // Opponent chase when nothing else
    if (!best || (this.difficulty * A.FIRE_CHASE_CHANCE > Math.random() * 3 && bestCost > 3)) {
      if (opp.state === PlaneState.FLYING || opp.state === PlaneState.STALLED) {
        const d = Math.hypot(this.wdx(view, s.x, opp.x), opp.y - s.y);
        if (d > A.FIRE_CHASE_MIN_DIST && (!best || Math.random() < this.difficulty * A.FIRE_CHASE_CHANCE)) {
          best = { kind: 'opponent', x: opp.x, y: opp.y, vx: opp.vx, vy: opp.vy, radius: 0, powerup: false, age: 0 };
        }
      }
    }

    const changed = !this.plan || !best || (best as Plan).kind !== this.plan.kind ||
      Math.hypot(this.wdx(view, (best as Plan).x, this.plan.x), (best as Plan).y - this.plan.y) > 80;
    if (changed || this.jitterTimer <= 0) {
      this.jitter = randRange(-1, 1) * A.AIM_JITTER_MAX_DEG * (1 - this.difficulty);
      this.jitterTimer = 1.2;
    }
    this.plan = best ?? { kind: 'cruise', x: s.x, y: s.y, vx: 0, vy: 0, radius: 0, powerup: false, age: 0 };
  }

  private baseDesired(view: WorldView, theta: number): number {
    const s = view.self;
    const p = this.plan;
    if (!p || p.kind === 'cruise') {
      const dir = this.horizDir(theta);
      return dir > 0 ? 0 : 180;
    }
    const ic = p.kind === 'envelope' ? { x: p.x, y: p.y } : this.interceptOf(view, p.x, p.y, p.vx, p.vy);
    const dx = this.wdx(view, s.x, ic.x);
    const dy = ic.y - s.y;
    let ang = Math.atan2(-dy, dx) * DEG + this.jitter;
    if (p.kind === 'balloon' || p.kind === 'envelope') {
      // never command steeper climbs than the speed-bleed limit unless target is almost overhead
      const up = normalizeAngle(ang);
      if (up > CONFIG.AI.MAX_CLIMB_DEG && up <= 90 && Math.abs(dx) > 60) ang = CONFIG.AI.MAX_CLIMB_DEG;
      else if (up > 90 && up < 180 - CONFIG.AI.MAX_CLIMB_DEG && Math.abs(dx) > 60) ang = 180 - CONFIG.AI.MAX_CLIMB_DEG;
    }
    return normalizeAngle(ang);
  }

  private horizDir(theta: number): 1 | -1 {
    const c = Math.cos(theta * RAD);
    if (Math.abs(c) < 0.15) return this.facing;
    return c >= 0 ? 1 : -1;
  }

  private applyBand(view: WorldView, theta: number, desired: number): number {
    const A = CONFIG.AI;
    const s = view.self;
    const top = A.CRUISE_MAX_Y_FROM_TOP;
    const bottom = view.groundY - A.CRUISE_MIN_CLEARANCE;
    const dir = this.horizDir(theta);
    if (s.y > bottom) {
      const k = clamp((s.y - bottom) / 120, 0, 1);
      return dir > 0 ? 10 + 35 * k : 170 - 35 * k;
    }
    if (s.y < top) {
      const k = clamp((top - s.y) / 120, 0, 1);
      return dir > 0 ? -10 - 25 * k : -170 + 25 * k;
    }
    return desired;
  }

  /** Steer around opponent-coloured balloons in our way. */
  private avoidBad(view: WorldView, desired: number): number {
    const A = CONFIG.AI;
    const s = view.self;
    const dx0 = Math.cos(desired * RAD);
    const dy0 = -Math.sin(desired * RAD);
    let offset = 0;
    for (const b of view.balloons) {
      if (!this.isBad(view, b)) continue;
      const rx = this.wdx(view, s.x, b.x);
      const ry = b.y - s.y;
      const along = rx * dx0 + ry * dy0;
      if (along < 0 || along > A.BAD_AVOID_RANGE) continue;
      const lat = rx * -dy0 + ry * dx0; // + = to the right of travel in screen coords
      const need = b.radius + A.BAD_AVOID_MARGIN;
      if (Math.abs(lat) > need) continue;
      const k = 1 - (along / A.BAD_AVOID_RANGE) * 0.6;
      // balloon to the right of travel (lat > 0) => rotate CCW (+) away from it
      const side = lat >= 0 ? 1 : -1;
      offset += side * A.BAD_AVOID_DEG * k * (0.4 + (0.6 * (need - Math.abs(lat))) / need);
    }
    return normalizeAngle(desired + clamp(offset, -70, 70));
  }

  /** Returns a replacement desired angle if flying into the house or basket looks likely. */
  private hazardAvoid(view: WorldView, out: PlaneInput): number | null {
    const A = CONFIG.AI;
    const s = view.self;
    const boxes: Box[] = [this.houseBox(view)];
    const bk = this.basketBox(view);
    if (bk) boxes.push(bk);
    // plane moves with (vx, vy); if vx/vy are zero (stalled) there is nothing to predict
    for (const bo of boxes) {
      const inside = s.x > bo.l && s.x < bo.r && s.y > bo.t && s.y < bo.b;
      let hit = inside;
      let tHit = 0;
      if (!hit) {
        for (let t = 0.1; t <= A.HOUSE_LOOKAHEAD_S; t += 0.1) {
          const x = s.x + s.vx * t;
          const y = s.y + s.vy * t;
          if (x > bo.l && x < bo.r && y > bo.t && y < bo.b) {
            hit = true;
            tHit = t;
            break;
          }
        }
      }
      if (!hit) continue;

      const cx = (bo.l + bo.r) / 2;
      const away = s.x >= cx ? 1 : -1;
      const heading = Math.sign(s.vx) || this.facing;
      if (bo.b >= view.groundY) {
        // ground-based house: go over the top
        const edgeX = heading > 0 ? bo.l : bo.r;
        const dxEdge = Math.max(40, Math.abs(edgeX - s.x));
        const rise = s.y - bo.t + 25;
        if (inside) {
          // already within the zone: climb out, toward the nearer side if above the roof
          return away > 0 ? 65 : 115;
        }
        const ang = Math.atan2(rise, dxEdge) * DEG;
        if (ang > A.HOUSE_FLIP_ANGLE && s.state === PlaneState.FLYING && this.flipCooldown <= 0 && tHit < 1.0) {
          this.flipDir = heading > 0 ? -1 : 1;
          this.flipTimer = 0.12;
          this.flipCooldown = 1.2;
          this.ignoreFacingObs = 0.5;
          out.up = false;
        }
        const a = Math.min(ang + 8, CONFIG.AI.MAX_CLIMB_DEG + 8);
        return heading > 0 ? a : 180 - a;
      }
      // basket: go over or around (up and away)
      const a = 50;
      return s.x < cx ? 180 - a : a;
    }
    return null;
  }

  /** Ground / ceiling clearance based on the pull-out arc at the current speed. */
  private boundarySafety(view: WorldView, theta: number): number | null {
    const A = CONFIG.AI;
    const s = view.self;
    const turnRad = CONFIG.PLANE.TURN_RATE * RAD;
    const v = Math.max(s.speed * 1.25, s.maxSpeed * 0.45);
    const r = (v / turnRad) * 1.15;
    const sinT = Math.sin(theta * RAD);
    const down = Math.max(0, -sinT);
    const up = Math.max(0, sinT);
    const phiDown = Math.asin(clamp(down, 0, 1));
    const phiUp = Math.asin(clamp(up, 0, 1));
    const lag = v * 0.14;
    const needDown = r * (1 - Math.cos(phiDown)) + lag * down;
    const needUp = r * (1 - Math.cos(phiUp)) + lag * up;
    const dir = this.horizDir(theta);

    const groundRoom = view.groundY - A.PLANE_GROUND_CRASH - s.y;
    if (groundRoom < needDown + A.GROUND_MARGIN) {
      return dir > 0 ? 20 : 160;
    }
    if (s.y - needUp < A.CEILING_MARGIN && up > 0.1) {
      return dir > 0 ? -8 : -172;
    }
    if (s.y < A.CEILING_MARGIN * 0.6) {
      return dir > 0 ? -25 : -155;
    }
    return null;
  }

  private decideFire(view: WorldView, dt: number, theta: number, _ownId: string): boolean {
    const A = CONFIG.AI;
    const s = view.self;
    const o = view.opponent;
    if (s.fireCooldownRatio > 0 || o.state === PlaneState.CRASHED || o.state === PlaneState.GROUNDED) {
      this.alignedFor = 0;
      return false;
    }
    const dx = this.wdx(view, s.x, o.x);
    const dist = Math.hypot(dx, o.y - s.y);
    if (dist > A.FIRE_RANGE) {
      this.alignedFor = 0;
      return false;
    }
    const t = dist / A.SHOT_SPEED;
    const px = dx + o.vx * t;
    const py = o.y + o.vy * t - s.y;
    const ang = Math.atan2(-py, px) * DEG;
    const err = Math.abs(normalizeAngle(ang - theta));
    const tol = A.FIRE_ANGLE_DEG + A.FIRE_ANGLE_SLOP_DEG * (1 - this.difficulty);
    if (err > tol) {
      this.alignedFor = 0;
      return false;
    }
    this.alignedFor += dt;
    return this.alignedFor >= lerp(0.3, 0.05, this.difficulty);
  }
}
