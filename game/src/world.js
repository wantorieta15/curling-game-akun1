// The sheet, the stones and the rules of Granite Ghosts.
//
// Coordinates are canvas pixels on a 1280x720 stage, viewed from above.
// Stones are delivered from the hack on the left and slide right toward the
// house. The physics is deliberately readable rather than maximally exact:
// constant ice friction, a curl force that grows as the stone slows (the
// real reason a curling stone bends late), and elastic stone-on-stone
// collisions with a whisper of energy loss.

import { clamp, dist, makeRng } from './util.js';

export const STAGE = { width: 1280, height: 720 };

// The sheet of ice and everything painted on it.
export const SHEET = {
  left: 56,
  right: 1012,
  top: 84,
  bottom: 636,
  centerY: 360,
  hackX: 148,
  hogNearX: 318, // delivery hog line
  hogFarX: 706, // far hog line: a stone must cross it to stay in play
  teeX: 884, // tee line through the centre of the house
  backX: 1000, // back line: stones past it are removed
  houseX: 884,
  houseY: 360,
  houseR: 122, // outer (12-foot) ring
  rings: [122, 82, 46, 17], // 12ft, 8ft, 4ft, button
};

export const STONE_R = 17;
export const STONES_PER_END = 8;
export const ENDS_IN_MATCH = 4;

// Ice behaviour, tuned so a draw to the button feels like a firm push and a
// takeout needs nearly the whole power meter.
export const ICE = {
  friction: 58, // px/s^2 of deceleration on unswept ice
  sweptFriction: 0.52, // friction multiplier while the brooms are working
  curlAccel: 26, // peak lateral acceleration from rotation, px/s^2
  sweptCurl: 0.45, // sweeping also holds the stone straighter
  restitution: 0.93, // stone-on-stone bounciness
  stopSpeed: 4, // below this a stone is considered at rest
  minPower: 120, // release speed at 0% on the meter, px/s
  maxPower: 452, // release speed at 100%
};

export const TEAMS = {
  red: {
    id: 'red',
    name: 'YOU · RED',
    short: 'RED',
    handle: '#d92b2b',
    handleDark: '#8f1414',
    jacket: '#c22626',
    accent: '#ff6b5e',
  },
  yellow: {
    id: 'yellow',
    name: 'GHOSTS · YELLOW',
    short: 'YELLOW',
    handle: '#f2b705',
    handleDark: '#9a7203',
    jacket: '#d99a06',
    accent: '#ffd94d',
  },
};

export const otherTeam = (team) => (team === 'red' ? 'yellow' : 'red');

let stoneSerial = 0;

/** A fresh stone resting in the hack, ready to be delivered. */
export function makeStone(team) {
  stoneSerial += 1;
  return {
    id: `${team}-${stoneSerial}`,
    team,
    x: SHEET.hackX,
    y: SHEET.centerY,
    vx: 0,
    vy: 0,
    spin: 1, // +1 curls one way, -1 the other; set at release
    angle: 0, // handle orientation, rotates slowly as it slides
    moving: false,
    inPlay: true,
    delivered: false,
    trail: [], // recent positions, for the brush-polished streak
    wobble: 0, // brief ring-out after a collision, purely cosmetic
  };
}

/** The whole match state the renderer and the rules both read. */
export function createMatch(seed = 20261229) {
  return {
    rng: makeRng(seed),
    seed,
    end: 1,
    hammer: 'red', // team that throws last this end
    score: { red: 0, yellow: 0 },
    endScores: [], // [{red, yellow}] per finished end, for the scoreboard
    stones: [], // every stone delivered this end that is still on the sheet
    thrown: { red: 0, yellow: 0 },
    turn: 'yellow', // non-hammer throws first
    phase: 'title', // title | aim | charge | slide | aiThink | endScore | gameOver
    active: null, // the stone currently sliding, if any
    sweeping: false,
    sweepHeat: 0, // 0..1, how hard the brooms are working right now
    aimAngle: 0, // radians from the hack, 0 = straight down the centre line
    curl: 1, // chosen rotation for the next delivery
    power: 0, // 0..1 on the meter
    powerDir: 1,
    banner: null, // {title, sub, t} centre-screen announcement
    message: '',
    shotLabel: '',
    lastEndResult: null,
    winner: null,
    particles: [],
    time: 0,
    aiTimer: 0,
    settleTimer: 0,
  };
}

/**
 * Release speed for a 0..1 power-meter reading. The meter is deliberately
 * non-linear (power^1.6): real draw weight lives in a narrow speed band, so
 * the curve spreads guard / draw / takeout across the whole meter instead of
 * cramming every useful shot into its middle third.
 */
export const powerToSpeed = (power) =>
  ICE.minPower + clamp(power, 0, 1) ** 1.6 * (ICE.maxPower - ICE.minPower);

/** Inverse of powerToSpeed, for the AI planner. */
export const speedToPower = (speed) =>
  clamp(((speed - ICE.minPower) / (ICE.maxPower - ICE.minPower)) ** (1 / 1.6), 0, 1);

/**
 * Speed a stone needs at the hack to stop exactly at targetX on the centre
 * line, ignoring curl. From v^2 = 2 * a * d.
 */
export function drawSpeedTo(targetX) {
  const d = Math.max(10, targetX - SHEET.hackX);
  return Math.sqrt(2 * ICE.friction * d);
}

/** Launch a stone from the hack. */
export function deliver(match, team, angle, power, spin) {
  const stone = makeStone(team);
  const speed = powerToSpeed(power);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.spin = spin;
  stone.angle = spin > 0 ? -0.5 : 0.5;
  stone.moving = true;
  stone.delivered = true;
  match.stones.push(stone);
  match.thrown[team] += 1;
  match.active = stone;
  return stone;
}

/**
 * Advance every moving stone by dt seconds. `events` collects what happened
 * ({type:'hit', force, x, y}, {type:'out', stone}) so the caller can play
 * sounds and spawn ice spray without the physics knowing about either.
 */
export function stepPhysics(match, dt, events = []) {
  const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (const stone of match.stones) {
      if (!stone.moving) continue;
      integrate(match, stone, h);
    }
    collide(match, events);
  }
  // Retire stones that left the sheet or stopped short of the far hog line
  // without touching anything (the free-guard / hog-line rule, simplified:
  // a delivered stone that never reaches the far hog line is removed).
  for (const stone of match.stones) {
    if (!stone.inPlay) continue;
    const outOfSheet =
      stone.x - STONE_R > SHEET.right + 26 ||
      stone.y < SHEET.top - STONE_R ||
      stone.y > SHEET.bottom + STONE_R ||
      stone.x + STONE_R < SHEET.left - 10;
    if (outOfSheet && stone.moving) {
      stone.inPlay = false;
      stone.moving = false;
      stone.vx = 0;
      stone.vy = 0;
      events.push({ type: 'out', stone });
    }
  }
  match.stones = match.stones.filter((s) => s.inPlay || s === match.active);
  return events;
}

function integrate(match, stone, h) {
  const speed = Math.hypot(stone.vx, stone.vy);
  if (speed <= 0) {
    stone.moving = false;
    return;
  }
  const swept = match.sweeping && stone === match.active;
  const friction = ICE.friction * (swept ? ICE.sweptFriction : 1);

  // Curl: lateral acceleration perpendicular to travel. It is weak while the
  // stone is fast and bites as the stone slows, which is what bends the last
  // third of the journey. Spin sign chooses the side.
  const dirX = stone.vx / speed;
  const dirY = stone.vy / speed;
  const lateFactor = clamp(1.15 - speed / 330, 0.12, 1);
  const curl = ICE.curlAccel * lateFactor * (swept ? ICE.sweptCurl : 1);
  // Perpendicular to travel, rotated by the spin direction. With y down on
  // screen, spin +1 bends the stone toward the bottom of the sheet.
  const perpX = -dirY * stone.spin;
  const perpY = dirX * stone.spin;

  stone.vx += perpX * curl * h;
  stone.vy += perpY * curl * h;

  // Friction opposes travel and never reverses the stone.
  const newSpeed = Math.hypot(stone.vx, stone.vy);
  const slowed = Math.max(0, newSpeed - friction * h);
  if (slowed <= ICE.stopSpeed && newSpeed < 26) {
    stone.vx = 0;
    stone.vy = 0;
    stone.moving = false;
  } else {
    const k = slowed / newSpeed;
    stone.vx *= k;
    stone.vy *= k;
  }

  stone.x += stone.vx * h;
  stone.y += stone.vy * h;
  stone.angle += stone.spin * h * (0.35 + speed / 260);
  stone.wobble = Math.max(0, stone.wobble - h * 2.4);

  // Remember the polished path behind the stone for the brush trail.
  const last = stone.trail[stone.trail.length - 1];
  if (!last || dist(last.x, last.y, stone.x, stone.y) > 7) {
    stone.trail.push({ x: stone.x, y: stone.y, swept: match.sweeping && stone === match.active });
    if (stone.trail.length > 140) stone.trail.shift();
  }
}

function collide(match, events) {
  const stones = match.stones.filter((s) => s.inPlay);
  for (let i = 0; i < stones.length; i++) {
    for (let j = i + 1; j < stones.length; j++) {
      const a = stones[i];
      const b = stones[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = STONE_R * 2;
      if (d === 0 || d >= min) continue;

      const nx = dx / d;
      const ny = dy / d;
      // Separate the overlap so stones never interpenetrate visually.
      const overlap = (min - d) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      // Equal masses: exchange the normal components of velocity, scaled by
      // restitution. Tangential components (the "roll" off a hit) survive.
      const aNormal = a.vx * nx + a.vy * ny;
      const bNormal = b.vx * nx + b.vy * ny;
      const approach = aNormal - bNormal;
      if (approach <= 0) continue;
      const impulse = ((1 + ICE.restitution) / 2) * approach;
      a.vx -= impulse * nx;
      a.vy -= impulse * ny;
      b.vx += impulse * nx;
      b.vy += impulse * ny;
      a.moving = Math.hypot(a.vx, a.vy) > ICE.stopSpeed;
      b.moving = Math.hypot(b.vx, b.vy) > ICE.stopSpeed;
      // A struck stone inherits a hint of the hitter's rotation.
      b.spin = a.spin;
      a.wobble = Math.min(1, approach / 220);
      b.wobble = Math.min(1, approach / 220);
      events.push({
        type: 'hit',
        force: approach,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        a,
        b,
      });
    }
  }
}

export const anyMoving = (match) => match.stones.some((s) => s.moving && s.inPlay);

/** Distance from a stone's centre to the button. */
export const distToButton = (stone) => dist(stone.x, stone.y, SHEET.houseX, SHEET.houseY);

/** A stone counts if any part of it touches the outer ring. */
export const inHouse = (stone) => stone.inPlay && distToButton(stone) <= SHEET.houseR + STONE_R;

/**
 * Score the end: the team with the closest stone scores one for each of its
 * stones that lie closer than the opponent's best. Returns
 * {scorer, points, counting:[stoneIds]} with scorer null for a blank end.
 */
export function scoreEnd(match) {
  const house = match.stones.filter(inHouse).sort((a, b) => distToButton(a) - distToButton(b));
  if (house.length === 0) return { scorer: null, points: 0, counting: [] };
  const scorer = house[0].team;
  const bestOther = house.find((s) => s.team !== scorer);
  const limit = bestOther ? distToButton(bestOther) : Infinity;
  const counting = house.filter((s) => s.team === scorer && distToButton(s) < limit);
  return { scorer, points: counting.length, counting: counting.map((s) => s.id) };
}

/** The stone currently counting as shot stone, or null. */
export function shotStone(match) {
  const house = match.stones.filter(inHouse).sort((a, b) => distToButton(a) - distToButton(b));
  return house[0] ?? null;
}

/**
 * Simulate a delivery without touching the match, for the aim preview.
 * Returns sampled points along the predicted path and where it stops.
 */
export function predictPath(angle, power, spin, sweeping = false) {
  const ghost = {
    stones: [],
    active: null,
    sweeping,
  };
  const stone = makeStone('red');
  const speed = powerToSpeed(power);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.spin = spin;
  stone.moving = true;
  stone.delivered = true;
  ghost.stones = [stone];
  ghost.active = stone;
  const points = [{ x: stone.x, y: stone.y }];
  let guard = 0;
  while (stone.moving && guard < 2400) {
    integrate(ghost, stone, 1 / 120);
    guard += 1;
    if (guard % 9 === 0) points.push({ x: stone.x, y: stone.y });
    if (stone.x > SHEET.right + 30) break;
  }
  points.push({ x: stone.x, y: stone.y });
  return { points, end: { x: stone.x, y: stone.y } };
}
