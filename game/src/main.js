// Granite Ghosts — game flow and state machine.
//
// Phases: title -> aim -> charge -> slide -> (aim | aiThink) -> ... ->
// endScore -> aim (next end) ... -> gameOver. The renderer only reads the
// match object; every rule lives here or in world.js.
//
// Screenshot modes (?shot=start|play|end) build a fixed, seeded tableau and
// freeze it, so the dossier renders are identical on every machine. Each
// tableau shows the full sheet from above, the house, stones of both teams,
// a shining brush trail, and the END / HAMMER / SCORE HUD.

import {
  ENDS_IN_MATCH,
  SHEET,
  STONE_R,
  STONES_PER_END,
  TEAMS,
  anyMoving,
  createMatch,
  deliver,
  distToButton,
  inHouse,
  makeStone,
  otherTeam,
  predictPath,
  scoreEnd,
  shotStone,
  stepPhysics,
} from './world.js';
import { aiShouldSweep, planShot } from './ai.js';
import { ClubAudio } from './audio.js';
import { attachInput } from './input.js';
import { Renderer } from './render.js';
import { clamp, lerp } from './util.js';

const canvas = document.getElementById('rink');
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
const baseSeed = Number(params.get('seed')) || 20261229;

const renderer = new Renderer(canvas);
const audio = new ClubAudio();

let match = createMatch(baseSeed);
let matchCount = 0;
let aiPlan = null;
let slideHit = false;
let endTimer = 0;
let lastThrower = null;

const input = attachInput(canvas, {
  onAim(pointer) {
    if (match.frozen) return;
    if (match.phase === 'aim' || match.phase === 'charge') {
      const angle = Math.atan2(pointer.y - SHEET.centerY, Math.max(60, pointer.x - SHEET.hackX));
      match.aimAngle = clamp(angle, -0.34, 0.34);
    }
  },
  onCurl(dir) {
    if (match.frozen) return;
    audio.unlock();
    if (match.phase === 'aim' || match.phase === 'charge') {
      match.curl = dir;
      audio.click();
      match.message = dir > 0 ? 'Curl set: bends RIGHT as it slows (D)' : 'Curl set: bends LEFT as it slows (A)';
    }
  },
  onPress() {
    if (match.frozen) return;
    audio.unlock();
    if (match.phase === 'title') {
      startMatch();
    } else if (match.phase === 'gameOver') {
      startMatch();
    } else if (match.phase === 'endScore' && endTimer > 0.8) {
      advanceAfterEnd();
    } else if (match.phase === 'aim' && match.turn === 'red') {
      match.phase = 'charge';
      match.power = 0;
      match.powerDir = 1;
      match.message = 'Release to deliver — full meter is a takeout!';
    }
  },
  onRelease() {
    if (match.frozen) return;
    if (match.phase === 'charge') {
      if (match.power < 0.04) {
        match.phase = 'aim';
        match.power = 0.66;
        match.message = 'Too gentle — hold longer to charge the throw.';
      } else {
        throwStone('red', match.aimAngle, match.power, match.curl, 'YOUR DELIVERY');
      }
    }
  },
  onConfirm() {
    if (match.frozen) return;
    audio.unlock();
    if (match.phase === 'title' || match.phase === 'gameOver') startMatch();
    else if (match.phase === 'endScore' && endTimer > 0.8) advanceAfterEnd();
  },
  onRestart() {
    if (match.frozen) return;
    audio.unlock();
    startMatch();
  },
  onMute() {
    audio.unlock();
    const muted = audio.toggleMute();
    match.message = muted ? 'Sound off (M to unmute)' : 'Sound on (M to mute)';
  },
});

// ------------------------------------------------------------ match flow

function startMatch() {
  matchCount += 1;
  match = createMatch(baseSeed + matchCount * 7919);
  match.hammer = 'red';
  audio.click();
  startEnd(true);
  showBanner('END 1 — YOU HAVE HAMMER', 'Yellow throws first. Closest stone scores!', TEAMS.red.handle);
}

function startEnd(first = false) {
  match.stones = [];
  match.thrown = { red: 0, yellow: 0 };
  match.active = null;
  match.sweeping = false;
  match.countingIds = new Set();
  match.shotId = null;
  match.preview = null;
  match.power = 0.66;
  match.curl = 1;
  match.aimAngle = 0;
  match.turn = otherTeam(match.hammer);
  lastThrower = null;
  if (!first) {
    showBanner(
      match.end > ENDS_IN_MATCH ? 'EXTRA END — WINNER TAKES ALL' : `END ${match.end} OF ${ENDS_IN_MATCH}`,
      `Hammer: ${TEAMS[match.hammer].short} · RED ${match.score.red} — ${match.score.yellow} YELLOW`,
      TEAMS[match.hammer].handle,
    );
  }
  beginTurn();
}

function beginTurn() {
  match.active = null;
  match.sweeping = false;
  match.shotLabel = '';
  updateShotMarker();
  if (match.turn === 'red') {
    match.phase = 'aim';
    match.power = 0.66;
    const left = STONES_PER_END - match.thrown.red;
    match.message = `Your throw — ${left} stone${left === 1 ? '' : 's'} left. Aim, set curl (A/D), hold to charge.`;
  } else {
    match.phase = 'aiThink';
    match.aiTimer = 0.95;
    aiPlan = planShot(match, 'yellow');
    match.message = 'The Ghosts are reading the ice…';
  }
}

function throwStone(team, angle, power, spin, label) {
  const stone = deliver(match, team, angle, power, spin);
  lastThrower = team;
  slideHit = false;
  match.phase = 'slide';
  match.settleTimer = 0;
  match.preview = null;
  match.shotLabel = label;
  match.message =
    team === 'red'
      ? 'Stone away! Hold mouse / SPACE (or scrub) to SWEEP it farther.'
      : `Ghosts throw a ${label.toLowerCase()}…`;
  audio.hurry();
  return stone;
}

function afterSlide() {
  const stone = match.active;
  // Hog-line rule: a delivery that stops short of the far hog line without
  // touching another stone is removed from play.
  if (stone && stone.inPlay && !slideHit && stone.x + STONE_R < SHEET.hogFarX) {
    stone.inPlay = false;
    match.stones = match.stones.filter((s) => s !== stone);
    match.message = 'Hogged! The stone never crossed the far hog line and is removed.';
    showBanner('HOGGED!', 'A stone must cross the far hog line to stay in play.', '#9beaff');
  }
  // Stones completely over the back line or off the sides leave the sheet.
  match.stones = match.stones.filter((s) => {
    const gone = s.x - STONE_R > SHEET.backX || s.y < SHEET.top + 4 || s.y > SHEET.bottom - 4;
    return !gone;
  });
  match.active = null;
  match.sweeping = false;
  updateShotMarker();

  const totalThrown = match.thrown.red + match.thrown.yellow;
  if (totalThrown >= STONES_PER_END * 2) {
    finishEnd();
    return;
  }
  match.turn = otherTeam(lastThrower);
  beginTurn();
}

function finishEnd() {
  const result = scoreEnd(match);
  match.lastEndResult = result;
  match.countingIds = new Set(result.counting);
  match.endScores[match.end - 1] = {
    red: result.scorer === 'red' ? result.points : 0,
    yellow: result.scorer === 'yellow' ? result.points : 0,
  };
  if (result.scorer) match.score[result.scorer] += result.points;

  // Hammer passes to the team that did not score; a blank end keeps it.
  const nextHammer = result.scorer ? otherTeam(result.scorer) : match.hammer;
  match.pendingHammer = nextHammer;
  match.phase = 'endScore';
  endTimer = 0;
  match.shotLabel = '';

  if (!result.scorer) {
    showBanner(`END ${match.end} — BLANK END`, `No stones in the house. Hammer stays with ${TEAMS[nextHammer].short}.`, '#9beaff');
    match.message = 'Blank end — hammer stays put.';
  } else {
    const team = TEAMS[result.scorer];
    showBanner(
      `END ${match.end} — ${team.short} SCORES ${result.points}`,
      `Hammer passes to ${TEAMS[nextHammer].short} · RED ${match.score.red} — ${match.score.yellow} YELLOW`,
      team.handle,
    );
    match.message =
      result.scorer === 'red'
        ? `You score ${result.points}! Click or wait for the next end.`
        : `The Ghosts score ${result.points}. Click or wait for the next end.`;
    audio.chime(result.points);
    audio.cheer(result.points >= 3);
    spawnCelebration(result.scorer);
  }
  updateShotMarker();
}

function advanceAfterEnd() {
  match.hammer = match.pendingHammer ?? match.hammer;
  match.countingIds = new Set();
  match.banner = null;
  const decided = match.score.red !== match.score.yellow;
  if (match.end >= ENDS_IN_MATCH && decided) {
    match.phase = 'gameOver';
    match.winner = match.score.red > match.score.yellow ? 'red' : 'yellow';
    match.message = match.winner === 'red' ? 'Champions of the Aurora Curling Club!' : 'The Ghosts defend their ice.';
    audio.cheer(match.winner === 'red');
    if (match.winner === 'red') spawnCelebration('red', 140);
    return;
  }
  match.end += 1;
  startEnd();
}

function showBanner(title, sub, color) {
  match.banner = { title, sub, color, t: 0 };
}

function updateShotMarker() {
  const shot = shotStone(match);
  match.shotId = shot ? shot.id : null;
}

// -------------------------------------------------------------- particles

function spawnParticles(x, y, count, color, speed, type = 'ice') {
  for (let i = 0; i < count; i++) {
    const angle = match.rng() * Math.PI * 2;
    const v = match.rng.range(speed * 0.25, speed);
    match.particles.push({
      x,
      y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - 26,
      life: match.rng.range(0.4, 1.1),
      maxLife: 1.1,
      size: match.rng.range(1.6, 4.2),
      color,
      type,
    });
  }
}

function spawnCelebration(team, count = 80) {
  const colors = [TEAMS[team].handle, '#ffd94d', '#9beaff', '#ffffff'];
  for (let i = 0; i < count; i++) {
    match.particles.push({
      x: match.rng.range(SHEET.houseX - 170, SHEET.houseX + 90),
      y: match.rng.range(SHEET.top + 30, SHEET.centerY),
      vx: match.rng.range(-36, 36),
      vy: match.rng.range(18, 74),
      life: match.rng.range(1.2, 2.6),
      maxLife: 2.6,
      size: match.rng.range(2, 4.6),
      color: colors[i % colors.length],
      type: i % 3 === 0 ? 'spark' : 'ice',
    });
  }
}

function updateParticles(dt) {
  for (const p of match.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.type === 'spark' ? -12 : 130) * dt;
    p.vx *= 1 - dt * 1.4;
  }
  match.particles = match.particles.filter((p) => p.life > 0);
}

// ---------------------------------------------------------------- update

function update(dt) {
  match.time += dt;
  if (match.banner) {
    match.banner.t += dt;
    if (match.banner.t > 3.1 && match.phase !== 'endScore' && match.phase !== 'gameOver') {
      match.banner = null;
    }
  }
  updateParticles(dt);

  const wantsSweep = input.poll(dt);

  switch (match.phase) {
    case 'charge': {
      match.power += match.powerDir * dt * 0.92;
      if (match.power >= 1) {
        match.power = 1;
        match.powerDir = -1;
      } else if (match.power <= 0) {
        match.power = 0;
        match.powerDir = 1;
      }
      match.preview = predictPath(match.aimAngle, match.power, match.curl);
      break;
    }
    case 'aim': {
      match.preview = predictPath(match.aimAngle, match.power, match.curl);
      break;
    }
    case 'aiThink': {
      match.aiTimer -= dt;
      if (match.aiTimer <= 0 && aiPlan) {
        throwStone('yellow', aiPlan.angle, aiPlan.power, aiPlan.spin, `GHOSTS: ${aiPlan.label}`);
      }
      break;
    }
    case 'slide': {
      const active = match.active;
      if (active && active.team === 'red') {
        match.sweeping = wantsSweep && active.moving;
      } else if (active && active.team === 'yellow') {
        match.sweeping = aiShouldSweep(match, aiPlan);
      }
      match.sweepHeat = lerp(match.sweepHeat, match.sweeping ? 1 : 0, Math.min(1, dt * 7));

      const events = stepPhysics(match, dt, []);
      for (const event of events) {
        if (event.type === 'hit') {
          slideHit = true;
          audio.clack(event.force);
          spawnParticles(event.x, event.y, Math.min(26, 6 + event.force / 9), '#ffffff', 130);
          if (event.force > 150) {
            match.message = 'CRACK! Granite on granite — what a hit!';
            audio.cheer(false);
          }
        } else if (event.type === 'out') {
          match.message = `${TEAMS[event.stone.team].short} stone slides out of play.`;
        }
      }

      if (match.sweeping && active && active.moving && match.rng() < 0.75) {
        spawnParticles(
          active.x + 26,
          active.y + match.rng.gauss(0, 17),
          2,
          '#bdf3ff',
          62,
          'spark',
        );
      }
      updateShotMarker();

      if (!anyMoving(match)) {
        match.settleTimer += dt;
        match.sweeping = false;
        if (match.settleTimer > 0.45) afterSlide();
      } else {
        match.settleTimer = 0;
      }
      break;
    }
    case 'endScore': {
      endTimer += dt;
      if (endTimer > 3.6) advanceAfterEnd();
      break;
    }
    default:
      break;
  }

  const activeSpeed =
    match.active && match.active.moving ? Math.hypot(match.active.vx, match.active.vy) : 0;
  audio.update(activeSpeed, match.sweeping);
}

// -------------------------------------------------------- screenshot mode

function placeStone(team, x, y, angle = 0.4) {
  const stone = makeStone(team);
  stone.x = x;
  stone.y = y;
  stone.angle = angle;
  stone.delivered = true;
  stone.moving = false;
  match.stones.push(stone);
  return stone;
}

/** A shining swept trail along a gentle curve from the hack to a stone. */
function paintTrail(stone, bend = 46) {
  stone.trail = [];
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = lerp(SHEET.hackX, stone.x, u);
    const y = lerp(SHEET.centerY, stone.y, u) + Math.sin(u * Math.PI) * bend * (1 - u * 0.35);
    stone.trail.push({ x, y, swept: u > 0.22 });
  }
}

function setupShot(kind) {
  match = createMatch(baseSeed);
  match.frozen = true;
  match.time = 12.34;
  match.countingIds = new Set();

  if (kind === 'start') {
    match.phase = 'title';
    match.end = 1;
    match.hammer = 'red';
    match.score = { red: 0, yellow: 0 };
    match.thrown = { red: 3, yellow: 3 };
    match.turn = 'red';
    match.power = 0.62;
    match.message = 'Welcome to the Aurora Curling Club — 4 ends, hammer throws last.';
    placeStone('yellow', SHEET.houseX + 30, SHEET.centerY + 34, 0.9);
    placeStone('red', SHEET.houseX - 8, SHEET.centerY - 30, -0.4);
    placeStone('yellow', SHEET.houseX - 52, SHEET.centerY + 62, 0.2);
    placeStone('red', 742, SHEET.centerY - 8, 0.7); // centre guard
    placeStone('yellow', 806, SHEET.centerY - 96, -0.8);
    const sliding = placeStone('red', 656, SHEET.centerY + 102, -0.5);
    paintTrail(sliding, 58);
    match.active = sliding;
    match.sweeping = true;
    match.shotLabel = 'DRAW — SWEPT HOME';
  } else if (kind === 'play') {
    match.phase = 'slide';
    match.end = 2;
    match.hammer = 'yellow';
    match.score = { red: 2, yellow: 0 };
    match.endScores = [{ red: 2, yellow: 0 }];
    match.thrown = { red: 5, yellow: 4 };
    match.turn = 'red';
    match.power = 0.64;
    match.message = 'Hold mouse / SPACE to SWEEP — the stone runs farther and straighter!';
    placeStone('yellow', SHEET.houseX + 4, SHEET.centerY - 12, 0.8); // shot stone
    placeStone('red', SHEET.houseX + 34, SHEET.centerY + 40, -0.3);
    placeStone('yellow', 748, SHEET.centerY - 44, 0.5); // guard
    placeStone('red', SHEET.houseX - 58, SHEET.centerY + 58, 1.1);
    placeStone('yellow', SHEET.houseX - 30, SHEET.centerY - 78, -0.9);
    const sliding = placeStone('red', 566, SHEET.centerY + 34, -0.5);
    sliding.moving = true;
    sliding.vx = 216;
    sliding.vy = -14;
    sliding.spin = 1;
    paintTrail(sliding, 40);
    match.active = sliding;
    match.sweeping = true;
    match.sweepHeat = 1;
    match.shotLabel = 'DRAW — SWEEP IT HOME!';
    showBanner('SWEEP! SWEEP!', 'Brush trail shining ahead of the stone', '#9beaff');
    match.banner.t = 1;
    spawnParticles(606, SHEET.centerY + 18, 16, '#bdf3ff', 70, 'spark');
    match.particles.forEach((p) => {
      p.life = p.maxLife;
    });
  } else {
    // end
    match.phase = 'endScore';
    match.end = 2;
    match.hammer = 'yellow';
    match.pendingHammer = 'yellow';
    match.score = { red: 3, yellow: 2 };
    match.endScores = [
      { red: 0, yellow: 2 },
      { red: 3, yellow: 0 },
    ];
    match.thrown = { red: 8, yellow: 8 };
    match.turn = 'yellow';
    match.power = 0.7;
    match.message = 'End 2 scored — counting stones glow gold. Hammer to YELLOW.';
    const counting = [
      placeStone('red', SHEET.houseX - 6, SHEET.centerY - 8, -0.4),
      placeStone('red', SHEET.houseX + 26, SHEET.centerY + 22, 0.6),
      placeStone('red', SHEET.houseX - 38, SHEET.centerY + 30, 1.0),
    ];
    placeStone('yellow', SHEET.houseX + 58, SHEET.centerY - 34, 0.9);
    placeStone('yellow', SHEET.houseX - 66, SHEET.centerY - 52, -0.7);
    placeStone('yellow', SHEET.houseX + 12, SHEET.centerY + 76, 0.3);
    placeStone('red', 752, SHEET.centerY + 6, 0.8); // guard that held
    placeStone('yellow', 700, SHEET.centerY - 88, -1.0);
    placeStone('red', SHEET.houseX - 92, SHEET.centerY - 18, 0.1);
    paintTrail(counting[0], 44);
    match.countingIds = new Set(counting.map((s) => s.id));
    match.active = counting[0];
    match.sweeping = false;
    match.shotLabel = 'RED COUNTS THREE';
    showBanner('END 2 — RED SCORES 3', 'Hammer passes to YELLOW · RED 3 — 2 YELLOW', TEAMS.red.handle);
    match.banner.t = 1;
    spawnCelebration('red', 46);
    match.particles.forEach((p) => {
      p.life = p.maxLife;
    });
  }
  updateShotMarker();
  // In the end tableau the gold counting rings carry the story; the shot
  // star would only add noise.
  if (kind === 'end') match.shotId = null;
  renderer.draw(match);
}

// ------------------------------------------------------------------ loop

if (shotMode === 'start' || shotMode === 'play' || shotMode === 'end') {
  setupShot(shotMode);
} else {
  // A welcoming tableau behind the title card, so the first screen already
  // looks like curling; the first click starts a fresh match.
  match.phase = 'title';
  match.message = 'Welcome to the Aurora Curling Club — click to play.';
  match.hammer = 'red';
  match.thrown = { red: 3, yellow: 3 };
  placeStone('yellow', SHEET.houseX + 30, SHEET.centerY + 34, 0.9);
  placeStone('red', SHEET.houseX - 8, SHEET.centerY - 30, -0.4);
  placeStone('yellow', SHEET.houseX - 52, SHEET.centerY + 62, 0.2);
  placeStone('red', 742, SHEET.centerY - 8, 0.7);
  const sliding = placeStone('red', 618, SHEET.centerY + 84, -0.5);
  paintTrail(sliding, 52);
  match.active = sliding;
  match.sweeping = true;
  match.power = 0.62;
  updateShotMarker();

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    renderer.draw(match);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Exposed for headless smoke tests; harmless in play.
window.__graniteGhosts = {
  get match() {
    return match;
  },
  startMatch,
  scoreEnd: () => scoreEnd(match),
  distToButton,
  inHouse,
};
