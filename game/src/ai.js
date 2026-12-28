// The Ghosts' skip: a small tactical planner for the yellow team.
//
// It reads the house the way a human skip does and picks one of three shots:
//   draw    — slide a stone into the house, ideally behind cover
//   takeout — remove the opponent's counting stone with weight
//   guard   — park a stone in front of the house to protect a lead
// Aim is solved by simulating candidate deliveries against the real physics
// (a coarse search over angle and power), then humanised with gaussian error
// so the Ghosts are beatable but never silly.

import {
  SHEET,
  STONE_R,
  drawSpeedTo,
  distToButton,
  inHouse,
  otherTeam,
  predictPath,
  shotStone,
  speedToPower,
} from './world.js';
import { clamp } from './util.js';

/**
 * Plan the AI's next delivery.
 * Returns {angle, power, spin, label} ready for world.deliver().
 */
export function planShot(match, team = 'yellow') {
  const rng = match.rng;
  const rival = otherTeam(team);
  const shot = shotStone(match);
  const stonesLeft = 8 - match.thrown[team];
  const rivalLeft = 8 - match.thrown[rival];
  const lastStone = stonesLeft === 1;
  const weCount = shot && shot.team === team;
  const theyCount = shot && shot.team === rival;

  let plan;
  if (theyCount && (lastStone || rng() < 0.72)) {
    // Their stone is counting: take it out, unless it is buried behind a
    // guard we cannot get past, in which case draw around it.
    plan = buried(match, shot) && !lastStone ? drawPlan(match, team) : takeoutPlan(match, shot);
  } else if (weCount && stonesLeft > 1 && rivalLeft > 0 && rng() < 0.55) {
    // We are counting: protect it with a guard in front of the house.
    plan = guardPlan(match, shot);
  } else if (!shot && match.thrown[team] === 0 && match.hammer === team && rng() < 0.5) {
    // With hammer and an empty house, a centre guard sets up the end.
    plan = guardPlan(match, null);
  } else {
    plan = drawPlan(match, team);
  }

  // Humanise: a touch of angle and weight error, tighter on the last stone.
  const sigma = lastStone ? 0.55 : 1;
  plan.angle += rng.gauss(0, 0.0045 * sigma);
  plan.power = clamp(plan.power + rng.gauss(0, 0.016 * sigma), 0.05, 1);
  return plan;
}

/** Is the counting stone hidden behind a guard on the centre line? */
function buried(match, shot) {
  return match.stones.some(
    (s) =>
      s.inPlay &&
      s !== shot &&
      s.x < shot.x - STONE_R &&
      s.x > SHEET.hogFarX &&
      Math.abs(s.y - shot.y) < STONE_R * 1.6,
  );
}

/**
 * Solve angle/power/spin so the simulated stone stops near (targetX, targetY).
 * Searches both rotations and a fan of aim lines, scoring each simulated
 * resting place; the physics does the rest.
 */
function solveFor(targetX, targetY, speedHint) {
  let best = null;
  for (const spin of [1, -1]) {
    for (let i = -14; i <= 14; i++) {
      const angle = Math.atan2(targetY - SHEET.centerY, targetX - SHEET.hackX) + i * 0.006;
      for (const speedScale of [0.97, 1, 1.03]) {
        const power = speedToPower(speedHint * speedScale);
        const { end } = predictPath(angle, power, spin);
        const err = Math.hypot(end.x - targetX, end.y - targetY);
        if (!best || err < best.err) best = { angle, power, spin, err };
      }
    }
  }
  return best;
}

function drawPlan(match, team) {
  const rng = match.rng;
  const rival = otherTeam(team);
  // Aim for the button, or tuck behind an existing guard when one is ours.
  const ourGuard = match.stones.find(
    (s) => s.inPlay && s.team === team && s.x > SHEET.hogFarX && s.x < SHEET.houseX - 60,
  );
  let targetX = SHEET.houseX + rng.gauss(0, 14);
  let targetY = SHEET.houseY + rng.gauss(0, 20);
  if (ourGuard && rng() < 0.7) {
    targetX = ourGuard.x + 58;
    targetY = ourGuard.y + rng.gauss(0, 8);
  }
  // If the rival already counts two, freeze to their shot stone instead.
  const rivalHouse = match.stones.filter((s) => inHouse(s) && s.team === rival);
  if (rivalHouse.length >= 2) {
    const best = rivalHouse.sort((a, b) => distToButton(a) - distToButton(b))[0];
    targetX = best.x - STONE_R * 2 - 2;
    targetY = best.y;
  }
  const solved = solveFor(targetX, targetY, drawSpeedTo(targetX));
  return { ...solved, label: 'DRAW' };
}

function guardPlan(match, protect) {
  const rng = match.rng;
  const targetX = SHEET.hogFarX + 46 + rng.range(0, 26);
  const targetY = protect ? protect.y + rng.gauss(0, 10) : SHEET.centerY + rng.gauss(0, 16);
  const solved = solveFor(targetX, targetY, drawSpeedTo(targetX));
  return { ...solved, label: 'GUARD' };
}

function takeoutPlan(match, target) {
  // Hit it on the nose with enough weight to remove both stones from the
  // house, but not so much that the shooter flies through the back line.
  const dx = target.x - SHEET.hackX;
  const dy = target.y - SHEET.centerY;
  const distance = Math.hypot(dx, dy);
  // Speed at impact should be ~150px/s; add what friction will eat on the way.
  const impact = 165;
  const speed = Math.sqrt(impact * impact + 2 * 58 * distance);
  // Aim a hair to the side the curl will bend away from, so contact is full.
  const spin = target.y >= SHEET.centerY ? -1 : 1;
  const angle = Math.atan2(dy, dx) - spin * 0.012;
  return { angle, power: speedToPower(speed), spin, label: 'TAKEOUT' };
}

/**
 * Should the AI sweep its own sliding stone right now? Sweep a draw that is
 * dying short of the house; never sweep a takeout (it would hold it straight
 * past the target) and stop once the stone is safely in the rings.
 */
export function aiShouldSweep(match, plan) {
  const stone = match.active;
  if (!stone || !stone.moving || !plan) return false;
  if (plan.label === 'TAKEOUT') return false;
  const speed = Math.hypot(stone.vx, stone.vy);
  if (stone.x > SHEET.houseX - 40) return false;
  // Project the resting place at current speed; sweep if it falls short.
  const restX = stone.x + (speed * speed) / (2 * 58);
  const goalX = plan.label === 'GUARD' ? SHEET.hogFarX + 40 : SHEET.houseX - 30;
  return restX < goalX && stone.x > SHEET.hogNearX;
}
