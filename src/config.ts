const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const GROUND_HEIGHT = 110;
const GROUND_Y = DESIGN_HEIGHT - GROUND_HEIGHT + 30;

export const CONFIG = {
  DESIGN_WIDTH,
  DESIGN_HEIGHT,
  GROUND_HEIGHT,
  GROUND_Y,
  SKY_HEIGHT_RATIO: 0.85,
  PLANE: {
    WIDTH: 96,
    HEIGHT: 44,
    MAX_SPEED: 390,
    GROUND_ACCEL: 200,
    TURN_RATE: 240,
    TURN_SMOOTHING: 9.5,
    LOOP_DECEL: 55,
    LOW_SPEED_RATIO: 0.1,
    LOW_SPEED_FALL: 80,
    STALL_ACCEL_RATIO: 0.6,
    STALL_X_DAMPING: 1.8,
    FLIP_DURATION: 520,          // ms for the half-loop direction flip
    FLIP_SPLIT_S_ABOVE_Y: 130,   // above this y the flip dives under instead of looping over
    FLIP_MIN_TRAVEL_X: 0.2,      // must be moving this clearly sideways for a flip to trigger
    DISPLAY_WIDTH: 86,
    PROP_WIDTH: 7,
    PROP_HEIGHT: 40,
    CEILING_WARN_Y: 50,
    STUN_DROP_SPEED: 60,
    SHIELD_BOUNCE_ANGLE: 35,
    SHIELD_BOUNCE_LIFT: 30,
    SHIELD_INVULN_S: 0.8,
    BUMP_INVULN_S: 0.6,
    RESPAWN_FAILSAFE_MS: 5000,   // respawn even if the parachute never reports landing
    WOBBLE_FREQ: 20,
    WOBBLE_DEG: 0.035,           // radians of visual wobble near a stall
    STALL_WARN_RATIO: 0.45,
    SPEED_SMOOTHING: 3,
    BOOST_SPEED_SMOOTHING: 2,
    CLIMB_SPEED_SMOOTHING: 0.5,
    BOOST_MAX_RATIO: 1.5,
    CLIMB_MIN_RATIO: 0,
    BOOST_ANGLE_MIN: -105,
    BOOST_ANGLE_MAX: -75,
    CLIMB_ANGLE_MIN: 75,
    CLIMB_ANGLE_MAX: 105,
    NOSE_OFFSET_RATIO: 0.49,
    TAKEOFF_GRACE_MS: 220,
    TAKEOFF_ANGLE: 10,
    CLOUD_ALPHA: 0.3,
    GROUND_WHEEL_OFFSET: 9,
    HITBOX_SCALE_X: 0.72,
    HITBOX_SCALE_Y: 0.72
  },
  CLOUD: {
    SPEED: 18,
    SPAWN_MIN_MS: 2500,
    SPAWN_MAX_MS: 5000,
    SPAWN_X: -120,
    SPAWN_Y_MIN: 80,
    SPAWN_Y_MAX_OFFSET: 240,
    MIN_SCALE: 0.7,
    MAX_SCALE: 1.5,
    CULL_MARGIN_X: 0.6,
    ALPHA: 0.85,
    INITIAL_COUNT: 3,
    MAX_COUNT: 7,
    SPEED_VARIANCE: 0.4,
    BOB_AMPLITUDE: 4,
    BOB_SPEED: 0.6
  },

  BALLOON: {
    SPAWN_MIN_MS: 1300,
    SPAWN_MAX_MS: 2500,
    DISPLAY_HEIGHT: 72,
    MAX_SAME_IN_A_ROW: 2,
    SWAY_DEG: 6,
    SWAY_SPEED: 1.6,
    SPEED_Y_MIN: 40,
    SPEED_Y_MAX: 90,
    SPEED_X_MIN: 8,
    SPEED_X_MAX: 28,
    BULB_CENTER_Y: 0.24,       // bulb centre, fraction of display height from the top
    BULB_RADIUS_RATIO: 0.75,   // hit radius, fraction of display width
    CULL_MARGIN_X: 120,
    CULL_MARGIN_Y: 80
  },
  BIG_BALLOON: {
    SPEED_MULTIPLIER: 0.3,
    DISPLAY_HEIGHT: 160,
    SPAWN_MIN_MS: 8000,
    SPAWN_MAX_MS: 14000,
    ENVELOPE_CENTER_Y: 0.34,   // fraction of display height from the top
    ENVELOPE_RADIUS: 0.44,     // fraction of display width
    BASKET_CENTER_Y: 0.9,
    BASKET_WIDTH: 0.3,
    BASKET_HEIGHT: 0.16
  },
  SPAWN: {
    PLANE_P1_X_RATIO: 0.05,
    PLANE_P2_X_RATIO: 0.95
  },
  OBSTACLES: {
    HOUSE_WIDTH: 120,
    TREE_OFFSETS: [-360, -210, 210, 360]
  },
  CAMERA: {
    FADE_IN_DURATION: 350,
    FADE_IN_COLOR: { r: 30, g: 60, b: 110 }
  },
  FX: {
    POP_COUNT: 14,
    POP_LIFESPAN: 520,
    POP_SPEED_MIN: 40,
    POP_SPEED_MAX: 160,
    POP_ANGLE_MIN: 0,
    POP_ANGLE_MAX: 360,
    POP_SCALE_START: 0.9,
    POP_SCALE_END: 0,
    CLEAR_DELAY: 80,
    FONT: '"Baloo 2", "Comic Sans MS", cursive',
    HITSTOP_MAX_MS: 400,
    POP_RING_SCALE: 3.2,
    POP_RING_MS: 320,
    POP_SPARKLES: 6,
    POP_STRING_MS: 1000,
    POP_STRING_DROP: 110,
    POPUP_FONT_SIZE: 46,
    POPUP_STROKE: 9,
    POPUP_IN_MS: 170,
    POPUP_HANG_MS: 250,
    POPUP_FLY_MS: 520,
    POPUP_RISE: 40,
    SHAKE_MS: 240,
    SHAKE_INTENSITY: 0.006,
    CRASH_WORDS: ['POFF!', 'KRASCH!', 'BONK!', 'OOPS!'],
    CRASH_WORD_SIZE: 54,
    CRASH_WORD_MS: 900,
    CRASH_PUFFS: 10,
    CRASH_SMOKE: 12,
    CRASH_STARS: 5,
    // Parachute: total crash->touchdown time scales with drop height.
    CHUTE_MIN_MS: 1200,
    CHUTE_MAX_MS: 3000,
    CHUTE_FULL_DROP: 640,
    CHUTE_POP_MS: 280,
    CHUTE_POP_HEIGHT: 46,
    CHUTE_OPEN_MS: 480,
    CHUTE_SWAY: 12,
    CHUTE_SWAY_DEG: 10,
    CHUTE_SWAY_MS: 1500,
    CHUTE_BREATHE_MS: 1300,
    CHUTE_SOFT_DIST: 70,
    CHUTE_LAND_HANG_MS: 1000,
    CHUTE_FADE_MS: 400,
    CHUTE_TEX_SCALE: 3,
    CHUTE_PILOT_SCALE: 0.9,
    CHUTE_PIVOT: 16,
    CHUTE_LINE: 40,
    CHUTE_FOOT: 18.4,
    CHUTE_OUTLINE: 0x2b1a14,
    CHUTE_CREAM: 0xfff1d0,
    CHUTE_LINE_COLOR: 0x3e2a1c,
    BANNER_FONT_SIZE: 40,
    BANNER_MS: 900,
    BANNER_RISE: 70,
    EXHAUST_RATE: 14,
    STALL_SMOKE_RATE: 30,
    WARN_RATE: 14,
    STREAK_RATE: 36,
    STREAK_LEN: 70,
    STREAK_MS: 260,
    WARN_MARK_FLICKER_HZ: 8,
    WARN_MARK_SIZE: 38,
    WARN_MARK_OFFSET: 46,
    CONFETTI_MS: 3500,
    CONFETTI_RATE: 16,
    CONFETTI_BURST: 50,
    SHOT_TRAIL_COUNT: 2
  },
  // ---- Match rules (core / GameScene) ----
  MATCH: {
    SCORE_TO_WIN: 7,          // points to win a round
    ROUNDS_TO_WIN: 2,         // best of 3
    CRASH_PENALTY: 1,         // points the opponent gets when you crash
    BIG_BALLOON_JACKPOT: 3,   // points for popping the hot-air envelope
    RAM_POINTS: 0,            // extra bonus for winning a bump (the loser's crash already gives +1)
    BUMP_ABOVE_PX: 10,        // a plane this much higher than the other wins a bump
    ROUND_BREAK_MS: 2200
  },
  POWERUP: {
    SPAWN_CHANCE: 0.14,       // chance a spawned balloon is a rainbow power-up
    DURATION_MS: 7000,
    SPEED_MULT: 1.3,
    MAGNET_RADIUS: 190,
    MAGNET_PULL: 260
  },
  CANNON: {
    COOLDOWN_MS: 2200,
    SHOT_SPEED: 720,
    SHOT_LIFE_MS: 900,
    SHOT_RADIUS: 9,
    HIT_RADIUS: 34
  },
  // ---- Module-owned sections: each module edits only its own block ----
  ENV: {
    HOUSE_WIDTH: 140,
    HOUSE_BOTTOM_OFFSET: 34,
    HOUSE_BODY_X: 0.2,
    HOUSE_BODY_W: 0.6,
    HOUSE_BODY_Y: 0.08,
    HOUSE_BODY_H: 0.68,
    SUN_X: 1050,
    SUN_Y: 120,
    SUN_RADIUS: 46,
    SUN_RAY_SPEED: 4,
    HILLS_FAR_SPEED: 2,
    HILLS_NEAR_SPEED: 4,
    FOREST_SPEED: 7,
    BIRCH_SPEED: 11,
    FLAG_OFFSET_X: 100,
    FLAG_POLE_HEIGHT: 120,
    FLAG_WIDTH: 46,
    FLAG_HEIGHT: 29,
    FLAG_WAVE_AMP: 3.5,
    FLAG_WAVE_SPEED: 5,
    TREE_SWAY_DEG: 1.4,
    TREE_SWAY_SPEED: 1.3,
    TREE_BASE_OFFSET: 14
  },
  INPUT: {
    P1_KEYS: { up: 'W', down: 'S', left: 'A', right: 'D', fire: 'SPACE' },
    P2_KEYS: { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', fire: 'ENTER' },
    PAUSE_KEYS: ['ESC', 'P'],
    STICK_DEADZONE: 0.4,
    // Standard-mapping button indices (A, B, RB fire; Start pauses; d-pad)
    PAD_FIRE_BUTTONS: [0, 1, 5],
    PAD_START_BUTTON: 9,
    PAD_DPAD_UP: 12,
    PAD_DPAD_DOWN: 13,
    PAD_DPAD_LEFT: 14,
    PAD_DPAD_RIGHT: 15
  },
  AI: {
    DEFAULT_DIFFICULTY: 0.6,
    REACTION_MIN_S: 0.08,          // think interval at difficulty 1
    REACTION_MAX_S: 0.38,          // think interval at difficulty 0
    AIM_JITTER_MAX_DEG: 14,        // per-target aim error at difficulty 0
    ANGLE_DEADBAND_DEG: 3,
    TURN_LAG_S: 0.1,               // heading smoothing lag used for lead
    MAX_CLIMB_DEG: 68,             // steepest commanded climb (>75 bleeds speed)
    FACING_OBS_MIN_S: 0.15,
    FACING_OBS_MIN_RATE: 25,       // deg/s needed to trust a facing observation
    // Safety
    GROUND_MARGIN: 70,             // extra clearance above ground pull-out arc
    PLANE_GROUND_CRASH: 22,        // plane crashes at y >= groundY - this
    CEILING_MARGIN: 85,
    CRUISE_MIN_CLEARANCE: 230,     // preferred minimum height above ground when idle
    CRUISE_MAX_Y_FROM_TOP: 160,
    HOUSE_MARGIN_X: 95,
    HOUSE_MARGIN_TOP: 85,
    HOUSE_LOOKAHEAD_S: 1.4,
    HOUSE_FLIP_ANGLE: 58,          // required climb angle above which the bot flips away
    // Speed management
    SPEED_DIVE_BELOW: 0.62,        // fraction of MAX_SPEED: start a recovery dive
    SPEED_DIVE_UNTIL: 0.82,
    DIVE_MIN_CLEARANCE: 300,       // do not start a speed dive below this height
    // Targeting
    TARGET_MAX_Y_FROM_GROUND: 105, // ignore balloons lower than groundY - this
    TARGET_MIN_Y: 50,
    TARGET_BEHIND_PENALTY: 0.9,    // seconds of cost per radian of turn
    TARGET_BAD_PATH_PENALTY: 6,
    TARGET_MAX_HOLD_S: 5,
    TARGET_BLACKLIST_S: 2,
    POWERUP_BONUS: 0.5,            // seconds subtracted from cost
    BAD_AVOID_RANGE: 230,
    BAD_AVOID_MARGIN: 45,
    BAD_AVOID_DEG: 38,
    ENVELOPE_CHANCE: 0.45,         // chance (x difficulty-ish) to go for the envelope
    ENVELOPE_MAX_DIST: 900,
    BASKET_MARGIN: 55,
    // Combat
    FIRE_RANGE: 550,
    FIRE_ANGLE_DEG: 9,
    FIRE_ANGLE_SLOP_DEG: 8,        // extra tolerance at difficulty 0
    FIRE_CHASE_CHANCE: 0.5,        // chance (x difficulty) to chase opponent when idle
    FIRE_CHASE_MIN_DIST: 260,
    SHOT_SPEED: 720
  },
  HINTS: {
    MAX_MATCHES: 2,          // hints only in the first N matches ever
    IDLE_GROUNDED_S: 1.5,    // grounded this long before the take-off hint
    SHOW_S: 3.2,             // how long a bubble stays
    GAP_S: 1.2,              // pause between bubbles
    FIRST_TIP_DELAY_S: 4,    // 'Pop YOUR colour!' after this long
    OFFSET_Y: 62,            // bubble above the plane
    FONT_SIZE: 20,
    STORAGE_KEY: 'bip.hints.matches'
  },
  DEPTH: {
    BACKGROUND: 0,
    BALLOON: 10,
    OBSTACLE: 15,
    PLANE: 20,
    CLOUD: 30,
    HUD: 40,
    OVERLAY: 50
  },
  COLORS: {
    SKY_TOP: 0x6ec9ff,
    SPACE: 0x0b1b3a,
    GROUND: 0xe0b067,
    HOUSE_BODY: 0xf2d5b2,
    TREE_TRUNK: 0x8b5a3c,
    SMOKE: 0x8d99ae,
    SKY_HORIZON: 0xfff1d0,
    SKY_MID: 0xaee3ff,
    SKY_ZENITH: 0x4aa8ee,
    SUN_CORE: 0xfff6b0,
    SUN_GLOW: 0xffe38a,
    HILLS_FAR: 0xa9d3ec,
    HILLS_NEAR: 0x86c3b6,
    FOREST: 0x3f8a5e,
    FOREST_DARK: 0x2f6e4c,
    BIRCH_TRUNK: 0xf4f0e6,
    BIRCH_LEAF: 0x9fd86a,
    FLAG_BLUE: 0x006aa7,
    FLAG_YELLOW: 0xfecc02
  },
  UI: {
    WIN_FONT_SIZE: 52,
    WIN_HINT_FONT_SIZE: 28,
    TEXT_STROKE: 4,
    WIN_STROKE: 6,
    SCORE_MARGIN_X: 24,
    SCORE_MARGIN_Y: 16,
    OVERLAY_FADE_MS: 260,
    FONT: '"Baloo 2", "Comic Sans MS", cursive',
    STROKE_COLOR: '#0b1b3a',
    HUD_BAR_W: 150,
    HUD_BAR_H: 10,
    HUD_ICON_H: 34,
    HUD_LABEL_SIZE: 20,
    HUD_SCORE_SIZE: 54,
    BANNER_MS: 1100,
    PAUSE_GUARD_MS: 150,
    SETUP_STORAGE_KEY: 'bip.setup',
    TITLE_SIZE: 92,
    MENU_SIZE: 34
  }
} as const;
