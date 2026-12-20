// ARCANE BALL — central tuning data.
// Values marked "initial test value" are proposals from the planning doc (기획서) or
// prototype guesses; adjust after play-testing. All distances are world units
// (1 unit ≈ 1 m), all times are seconds, speeds are units/second.

export const CONFIG = {
  sim: {
    dt: 1 / 120,            // fixed simulation step
    maxStepsPerFrame: 8,    // avoid spiral of death on slow frames
  },

  arena: {
    // DUEL: rectangle, long axis = x. Goals sit in the middle of the short walls.
    DUEL: {
      halfLength: 12,       // initial test value
      halfWidth: 7,         // initial test value
      goalHalfWidth: 2.5,     // fixed for the whole match (rule)
      centerGap: 0.5,       // neutral strip between the two movement zones
      postRadius: 0.12,
    },
    // 3/4 players: regular polygon, a goal in the middle of every edge. `apothem` = centre to
    // edge distance (initial test values, sized so each zone is close to a DUEL half in area).
    TRINITY: { apothem: 8, goalHalfWidth: 2.5, centerGap: 0.5, postRadius: 0.12 },
    CHAOS:   { apothem: 11, goalHalfWidth: 2.5, centerGap: 0.5, postRadius: 0.12 },
  },

  // Arena themes (기획서 4). Gimmicks act on the orb only, never on characters, and are placed
  // rotationally symmetric so every seat gets the same conditions. All initial test values.
  arenas: {
    GRAND_HALL: {},                                   // no gimmick
    RIFT: {                                           // linked portals on the zone dividers
      portalRadius: 0.8,
      distance: { DUEL: 4.5, TRINITY: 6, CHAOS: 6.5 }, // from the arena centre along each divider
    },
    FROST: { orbDrag: 0.03 },                         // low friction: the orb keeps its speed longer
    VOID: { radius: 6, strength: 5 },                 // centre well: pull = strength × (1 − d/radius)
    CRYSTAL: {                                        // crystals orbiting the centre, orb bounces off
      radius: 0.6, restitution: 0.95, speedDeg: 25,
      orbit: { DUEL: 3.6, TRINITY: 4, CHAOS: 5 },
    },
  },

  // Settings screen (기획서 6-7). Camera distance multiplies the fitted view distance.
  settings: {
    cameraDistance: { NEAR: 0.85, DEFAULT: 1, WIDE: 1.18 },
    quality: { // max device pixel ratio and post effects per graphics level
      LOW: { pixelRatio: 0.75, bloom: false, samples: 1, shadowRes: 1024, ssao: false },
      MEDIUM: { pixelRatio: 1.25, bloom: true, samples: 4, shadowRes: 2048, ssao: false },
      HIGH: { pixelRatio: 2, bloom: true, samples: 4, shadowRes: 2048, ssao: true },
    },
    defaults: { bgm: 80, sfx: 70, quality: 'MEDIUM', camera: 'DEFAULT' },
  },

  match: {
    DUEL: { duration: 120, goalsToWin: 5 },   // rule: 2 min, first to 5
    TRINITY: { duration: 180, lives: 3 },     // rule: 3 min, 3 lives each, last one standing
    CHAOS:   { duration: 180, lives: 3 },
    restartDelay: 1.5,                        // rule: wait 1.5 s after a goal
    pauseClockOnGoal: true,                   // prototype choice, confirm in testing
  },

  orb: {
    radius: 0.35,
    baseMaxSpeed: 16,           // initial test value
    // rule: speed cap multiplier by match progress 0–25/25–50/50–75/75–100 %, overtime
    speedPhases: [1.0, 1.1, 1.2, 1.3],
    overtimeMultiplier: 1.4,
    multiplierRate: 0.08,       // per second, keeps the change smooth (no jumps)
    drag: 0.1,                 // exponential velocity decay per second
    wallRestitution: 0.92,
    playerRestitution: 0.9,
    stallSpeed: 0.35,           // below this the orb counts as stopped
    stallTime: 2.0,             // rule: auto relaunch after 2 s stopped
    relaunchSpeed: 7,
    relaunchNearGoal: 4,        // within this distance of a goal line, relaunch inward
    kickoffSpeed: 6,
  },

  player: {
    radius: 0.6,                // identical hitbox for every wizard (rule)
    moveSpeed: 6,               // initial test value
    accel: 45,
    dash: { distance: 3.2, duration: 0.16, cooldown: 2.0 }, // initial test values
  },

  blast: {
    range: 1.8,                 // orb surface within this distance of the caster centre
    force: 11,                   // initial test value
    cooldown: 0.8,              // rule
  },

  // Special spells (기획서 3). Cooldowns follow the spec table; everything else is an
  // initial test value. Orb-targeted spells need the orb within `range` of the caster.
  spells: {
    range: 5,
    GRAB:    { cooldown: 5, force: 8 },
    REVERSE: { cooldown: 5 },
    FREEZE:  { cooldown: 6, duration: 0.8 },          // 0.8 s proposed in the spec
    SHIELD:  { cooldown: 6, duration: 2, length: 2.4, thickness: 0.3, maxDistance: 9 },
    BOOST:   { cooldown: 4, add: 5 },
    WARP:    { cooldown: 8 },
    CURVE:   { cooldown: 4, duration: 1.2, accel: 10 },
  },
  // Same-step resolution order (deterministic, identical for AI and player):
  // participants in seat order, then their casts in Q, E, R order; BLAST/GRAB forces are
  // summed as vectors and applied after state-changing spells.

  // Passive multipliers (기획서 3-1, initial test values). Missing key = 1.
  wizards: {
    FIRE:   { blastForce: 1.10 },
    ICE:    { nearGoalSpellRange: 1.15, nearGoalDistance: 5 }, // special spells only
    STORM:  { moveSpeed: 1.10 },
    SHADOW: { specialCooldown: 0.92 },
    LIGHT:  { blastRange: 1.15 },
    NATURE: { dashCooldown: 0.80 },
  },

  // AI uses the same stats as the player; difficulty only changes decision quality.
  // Values set by tools/balance.mjs: higher levels dash less recklessly and over-lead less.
  ai: {
    dangerTime: 0.9,            // s: defensive spells only for shots reaching the goal this soon
    spellRethink: 1.2,          // s before an AI that declined a spell reconsiders
    EASY:   { reaction: 0.35, aimErrorDeg: 18, dashUse: 0.5,  lead: 0.35, spellUse: 0.15 },
    NORMAL: { reaction: 0.20, aimErrorDeg: 9,  dashUse: 0.3,  lead: 0.25, spellUse: 0.35 },
    HARD:   { reaction: 0.15, aimErrorDeg: 6,  dashUse: 0.15, lead: 0.15, spellUse: 0.55 },
    MASTER: { reaction: 0.12, aimErrorDeg: 5,  dashUse: 0.05, lead: 0.10, spellUse: 0.8, focusLowLives: 1.2 },
    // focusLowLives (3/4 players): target preference per life an opponent has lost (MASTER only)
  },

  colors: {
    YOU: '#D4B87A', B: '#7FA7D9', R: '#D9826B', G: '#8FBF7F',
    out: '#5A534D',             // sealed goal of an eliminated participant
  },
};

export const passive = (cfg, wizard, key) => cfg.wizards[wizard]?.[key] ?? 1;
