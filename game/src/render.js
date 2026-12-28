// All painting for Granite Ghosts: a top-down sheet under an aurora sky,
// drawn with plain canvas 2D and no image assets. Textures (pebbled ice,
// granite speckle, crowd, stars) come from seeded generators built once in
// the constructor, so every frame is cheap and every screenshot is stable.

import { SHEET, STAGE, STONE_R, TEAMS, STONES_PER_END, ENDS_IN_MATCH } from './world.js';
import { TAU, clamp, hashString, lerp, makeRng, smooth, withAlpha } from './util.js';

const PANEL = { x: 1030, y: 84, w: 226, h: 552 };
const FONT = 'Georgia, "Times New Roman", serif';
const SANS = '"Trebuchet MS", Verdana, sans-serif';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    const rng = makeRng(987654321);

    // Pebbled ice: thousands of tiny frozen droplets catching the light.
    this.pebbles = Array.from({ length: 2600 }, () => ({
      x: rng.range(SHEET.left, SHEET.right),
      y: rng.range(SHEET.top, SHEET.bottom),
      r: rng.range(0.6, 1.9),
      a: rng.range(0.05, 0.22),
    }));
    // Skate scratches and old slide marks.
    this.scratches = Array.from({ length: 90 }, () => ({
      x: rng.range(SHEET.left + 20, SHEET.right - 120),
      y: rng.range(SHEET.top + 16, SHEET.bottom - 16),
      len: rng.range(30, 150),
      tilt: rng.range(-0.06, 0.06),
      a: rng.range(0.04, 0.13),
    }));
    this.stars = Array.from({ length: 170 }, () => ({
      x: rng.range(0, STAGE.width),
      y: rng.range(0, 210),
      r: rng.range(0.6, 1.8),
      tw: rng.range(0, TAU),
    }));
    // The club crowd: rows of bundled-up heads along both boards.
    this.crowd = [];
    for (const rowY of [52, 668]) {
      for (let x = 70; x < 1010; x += rng.range(17, 26)) {
        this.crowd.push({
          x,
          y: rowY + rng.range(-5, 5),
          r: rng.range(6.5, 9),
          coat: rng.pick(['#274b63', '#5d2f3a', '#2e5d4b', '#6b5320', '#3a3f6b', '#704214', '#51386b']),
          hat: rng.pick(['#d92b2b', '#f2b705', '#e8eef2', '#2f6fb2', '#39b58a']),
          bob: rng.range(0, TAU),
        });
      }
    }
    // Pine silhouettes on the horizon.
    this.pines = Array.from({ length: 46 }, (_, i) => ({
      x: (i / 45) * STAGE.width + rng.range(-8, 8),
      h: rng.range(26, 58),
      w: rng.range(13, 24),
    }));
    this.speckleCache = new Map();
    this.snow = Array.from({ length: 110 }, () => ({
      x: rng.range(0, STAGE.width),
      y: rng.range(0, STAGE.height),
      r: rng.range(1, 2.6),
      drift: rng.range(4, 14),
      fall: rng.range(9, 26),
      phase: rng.range(0, TAU),
    }));
  }

  draw(match) {
    const ctx = this.ctx;
    const t = match.time;
    this.#sky(ctx, t);
    this.#crowd(ctx, t, match);
    this.#boards(ctx);
    this.#ice(ctx, t);
    this.#lines(ctx);
    this.#house(ctx);
    this.#trails(ctx, match, t);
    if (match.preview && (match.phase === 'aim' || match.phase === 'charge')) {
      this.#preview(ctx, match);
    }
    this.#stones(ctx, match, t);
    this.#people(ctx, match, t);
    this.#particles(ctx, match);
    this.#snowfall(ctx, t);
    this.#scoreboard(ctx, match);
    this.#topHud(ctx, match);
    this.#powerBar(ctx, match);
    if (match.phase === 'title') this.#titleCard(ctx, match, t);
    if (match.banner) this.#banner(ctx, match);
    if (match.phase === 'gameOver') this.#gameOverCard(ctx, match);
  }

  // ------------------------------------------------------------- backdrop

  #sky(ctx, t) {
    const grad = ctx.createLinearGradient(0, 0, 0, STAGE.height);
    grad.addColorStop(0, '#071826');
    grad.addColorStop(0.35, '#0b2436');
    grad.addColorStop(1, '#0a1a26');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, STAGE.width, STAGE.height);

    // Stars.
    for (const s of this.stars) {
      const a = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(t * 1.7 + s.tw));
      ctx.fillStyle = `rgba(220, 240, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }

    // Aurora ribbons: three translucent sine curtains breathing slowly.
    const ribbons = [
      { base: 34, amp: 20, hue: '64, 224, 178', alpha: 0.20, speed: 0.16, width: 46 },
      { base: 58, amp: 26, hue: '96, 200, 255', alpha: 0.15, speed: 0.11, width: 60 },
      { base: 16, amp: 14, hue: '186, 130, 255', alpha: 0.12, speed: 0.21, width: 34 },
    ];
    for (const r of ribbons) {
      ctx.beginPath();
      for (let x = -20; x <= STAGE.width + 20; x += 16) {
        const y = r.base + Math.sin(x / 190 + t * r.speed) * r.amp + Math.sin(x / 67 - t * r.speed * 1.7) * 6;
        if (x === -20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let x = STAGE.width + 20; x >= -20; x -= 16) {
        const y = r.base + r.width + Math.sin(x / 190 + t * r.speed) * r.amp;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      const g = ctx.createLinearGradient(0, r.base - 10, 0, r.base + r.width + 20);
      g.addColorStop(0, `rgba(${r.hue}, 0)`);
      g.addColorStop(0.45, `rgba(${r.hue}, ${r.alpha})`);
      g.addColorStop(1, `rgba(${r.hue}, 0)`);
      ctx.fillStyle = g;
      ctx.fill();
    }

    // Moon.
    const moon = ctx.createRadialGradient(1196, 40, 4, 1196, 40, 46);
    moon.addColorStop(0, 'rgba(245, 250, 255, 0.95)');
    moon.addColorStop(0.35, 'rgba(220, 238, 250, 0.55)');
    moon.addColorStop(1, 'rgba(220, 238, 250, 0)');
    ctx.fillStyle = moon;
    ctx.beginPath();
    ctx.arc(1196, 40, 46, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#eef6fb';
    ctx.beginPath();
    ctx.arc(1196, 40, 15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(180, 205, 220, 0.7)';
    ctx.beginPath();
    ctx.arc(1190, 35, 3.4, 0, TAU);
    ctx.arc(1202, 46, 2.6, 0, TAU);
    ctx.fill();

    // Pine horizon behind the far board.
    ctx.fillStyle = '#0a2531';
    for (const p of this.pines) {
      const baseY = 88;
      ctx.beginPath();
      ctx.moveTo(p.x - p.w / 2, baseY);
      ctx.lineTo(p.x, baseY - p.h);
      ctx.lineTo(p.x + p.w / 2, baseY);
      ctx.closePath();
      ctx.fill();
    }
  }

  #crowd(ctx, t, match) {
    const excitement = match.banner || match.phase === 'gameOver' ? 1 : 0.25;
    for (const c of this.crowd) {
      const bob = Math.sin(t * (2 + excitement * 5) + c.bob) * (0.8 + excitement * 2.2);
      // Coat.
      ctx.fillStyle = c.coat;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + c.r * 1.15 + bob * 0.4, c.r * 1.25, c.r * 0.95, 0, 0, TAU);
      ctx.fill();
      // Head and bobble hat.
      ctx.fillStyle = '#e8b98d';
      ctx.beginPath();
      ctx.arc(c.x, c.y + bob, c.r * 0.72, 0, TAU);
      ctx.fill();
      ctx.fillStyle = c.hat;
      ctx.beginPath();
      ctx.arc(c.x, c.y - c.r * 0.28 + bob, c.r * 0.74, Math.PI, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x, c.y - c.r * 1.02 + bob, c.r * 0.3, 0, TAU);
      ctx.fill();
    }
    // String lights sagging over both stands.
    for (const y of [24, 700]) {
      for (let span = 0; span < 6; span++) {
        const x0 = 60 + span * 160;
        const x1 = x0 + 160;
        ctx.strokeStyle = 'rgba(20, 30, 40, 0.8)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.quadraticCurveTo((x0 + x1) / 2, y + 17, x1, y);
        ctx.stroke();
        for (let i = 1; i < 8; i++) {
          const u = i / 8;
          const lx = lerp(x0, x1, u);
          const ly = y + 2 * u * (1 - u) * 17 + 3;
          const warm = 0.65 + 0.35 * Math.sin(t * 2.4 + span * 7 + i * 1.9);
          ctx.fillStyle = `rgba(255, 196, 92, ${0.25 * warm})`;
          ctx.beginPath();
          ctx.arc(lx, ly, 7, 0, TAU);
          ctx.fill();
          ctx.fillStyle = `rgba(255, 214, 130, ${warm})`;
          ctx.beginPath();
          ctx.arc(lx, ly, 2.4, 0, TAU);
          ctx.fill();
        }
      }
    }
  }

  #boards(ctx) {
    // Wooden rink boards framing the sheet.
    const x = SHEET.left - 16;
    const y = SHEET.top - 16;
    const w = SHEET.right - SHEET.left + 32;
    const h = SHEET.bottom - SHEET.top + 32;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = '#5a3d22';
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.restore();

    // Planks.
    ctx.save();
    roundRect(ctx, x, y, w, h, 16);
    ctx.clip();
    for (let px = x; px < x + w; px += 46) {
      const shade = 0.9 + ((px * 7919) % 23) / 90;
      ctx.fillStyle = `rgb(${Math.round(104 * shade)}, ${Math.round(70 * shade)}, ${Math.round(40 * shade)})`;
      ctx.fillRect(px, y, 44, h);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(px + 44, y, 2, h);
    }
    // Snow dusting on the top board.
    ctx.fillStyle = 'rgba(240, 248, 252, 0.85)';
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + 5, w / 2, 8, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------------ ice

  #ice(ctx, t) {
    const { left, right, top, bottom } = SHEET;
    const grad = ctx.createLinearGradient(left, top, right, bottom);
    grad.addColorStop(0, '#dceef5');
    grad.addColorStop(0.45, '#c4e2ee');
    grad.addColorStop(0.75, '#d7ecf4');
    grad.addColorStop(1, '#b9d9e8');
    ctx.fillStyle = grad;
    roundRect(ctx, left, top, right - left, bottom - top, 8);
    ctx.fill();

    ctx.save();
    roundRect(ctx, left, top, right - left, bottom - top, 8);
    ctx.clip();

    // Floodlight sheen sweeping slowly across the sheet.
    const sheenX = left + ((t * 26) % (right - left + 500)) - 250;
    const sheen = ctx.createLinearGradient(sheenX - 180, top, sheenX + 180, bottom);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.13)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(left, top, right - left, bottom - top);

    // Free-guard zone tint between the far hog line and the house.
    ctx.fillStyle = 'rgba(64, 180, 170, 0.10)';
    ctx.fillRect(SHEET.hogFarX, top, SHEET.houseX - SHEET.houseR - SHEET.hogFarX, bottom - top);

    // Pebble and scratches.
    for (const p of this.pebbles) {
      ctx.fillStyle = `rgba(255, 255, 255, ${p.a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
    }
    ctx.lineCap = 'round';
    for (const s of this.scratches) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${s.a})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.len, s.y + s.len * s.tilt);
      ctx.stroke();
    }

    // Frost creeping in from the corners.
    for (const [fx, fy] of [[left, top], [right, top], [left, bottom], [right, bottom]]) {
      const frost = ctx.createRadialGradient(fx, fy, 8, fx, fy, 190);
      frost.addColorStop(0, 'rgba(255,255,255,0.5)');
      frost.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = frost;
      ctx.fillRect(left, top, right - left, bottom - top);
    }
    ctx.restore();
  }

  #lines(ctx) {
    const { left, right, top, bottom, centerY } = SHEET;
    ctx.save();
    roundRect(ctx, left, top, right - left, bottom - top, 8);
    ctx.clip();

    const vLine = (x, color, width, dash = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    // Centre line, dashed the length of the sheet.
    ctx.strokeStyle = 'rgba(38, 84, 124, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.moveTo(left, centerY);
    ctx.lineTo(right, centerY);
    ctx.stroke();
    ctx.setLineDash([]);

    vLine(SHEET.hogNearX, 'rgba(201, 58, 58, 0.85)', 9);
    vLine(SHEET.hogFarX, 'rgba(201, 58, 58, 0.85)', 9);
    vLine(SHEET.teeX, 'rgba(38, 84, 124, 0.75)', 3);
    vLine(SHEET.backX, 'rgba(38, 84, 124, 0.75)', 3);
    // Side lines.
    ctx.strokeStyle = 'rgba(38, 84, 124, 0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(left, top + 7);
    ctx.lineTo(right, top + 7);
    ctx.moveTo(left, bottom - 7);
    ctx.lineTo(right, bottom - 7);
    ctx.stroke();

    // Hack: two rubber foot-holds the deliverer pushes from.
    ctx.fillStyle = '#233140';
    for (const dy of [-13, 13]) {
      roundRect(ctx, SHEET.hackX - 22, centerY + dy - 6, 30, 12, 4);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `bold 11px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText('HACK', SHEET.hackX - 6, centerY + 44);

    // Line labels along the bottom edge, like paint under the ice.
    ctx.font = `bold 12px ${SANS}`;
    ctx.fillStyle = 'rgba(160, 40, 40, 0.9)';
    ctx.fillText('HOG LINE', SHEET.hogNearX, bottom - 14);
    ctx.fillText('HOG LINE', SHEET.hogFarX, bottom - 14);
    ctx.fillStyle = 'rgba(38, 84, 124, 0.9)';
    ctx.fillText('TEE', SHEET.teeX, top + 24);
    ctx.save();
    ctx.translate(SHEET.backX - 4, centerY - 150);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('BACK LINE', 0, 0);
    ctx.restore();
    ctx.fillText('FREE-GUARD ZONE', (SHEET.hogFarX + SHEET.houseX - SHEET.houseR) / 2, top + 24);
    ctx.restore();
  }

  #house(ctx) {
    const { houseX: x, houseY: y, rings } = SHEET;
    const colors = ['#2f6fb2', '#f4f9fb', '#c93a3a', '#f4f9fb'];
    // Soft shadow the painted rings sit in.
    ctx.fillStyle = 'rgba(30, 70, 100, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x + 4, y + 7, rings[0] + 5, rings[0] + 5, 0, 0, TAU);
    ctx.fill();

    for (let i = 0; i < rings.length; i++) {
      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.arc(x, y, rings[i], 0, TAU);
      ctx.fill();
      // Pebbled texture inside each ring.
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, rings[i], 0, TAU);
      ctx.clip();
      const rng = makeRng(4000 + i);
      for (let n = 0; n < 260; n++) {
        const a = rng() * TAU;
        const r = Math.sqrt(rng()) * rings[i];
        ctx.fillStyle = `rgba(255,255,255,${rng.range(0.05, 0.2)})`;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, rng.range(0.7, 1.8), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(20, 50, 80, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, rings[i], 0, TAU);
      ctx.stroke();
    }
    // The button.
    ctx.fillStyle = '#c93a3a';
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, TAU);
    ctx.stroke();

    ctx.font = `bold 11px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText('12 FT', x, y - rings[0] + 16);
    ctx.fillStyle = 'rgba(38, 84, 124, 0.85)';
    ctx.fillText('8 FT', x, y - rings[1] + 15);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText('4 FT', x, y - rings[2] + 14);
  }

  // --------------------------------------------------------------- stones

  #trails(ctx, match, t) {
    // The brush-polished streak behind every delivered stone. Swept sections
    // shine brighter and throw sparkles: this is the visible record of the
    // brooms' work, and it must read clearly in every screenshot.
    for (const stone of match.stones) {
      if (stone.trail.length < 2) continue;
      const team = TEAMS[stone.team];
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < stone.trail.length; i++) {
        const a = stone.trail[i - 1];
        const b = stone.trail[i];
        const fade = i / stone.trail.length;
        ctx.strokeStyle = b.swept
          ? `rgba(140, 235, 255, ${0.16 + fade * 0.5})`
          : `rgba(255, 255, 255, ${0.05 + fade * 0.22})`;
        ctx.lineWidth = b.swept ? 15 : 10;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        if (b.swept && i % 3 === 0) {
          const tw = 0.5 + 0.5 * Math.sin(t * 9 + i * 1.7);
          ctx.fillStyle = `rgba(255, 255, 255, ${0.35 + tw * 0.55})`;
          star(ctx, b.x, b.y - 6, 3.6 + tw * 2.4);
        }
      }
      // A faint team-coloured centre line in the polish.
      ctx.strokeStyle = withAlpha(team.handle, 0.28);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      stone.trail.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    // Live brush fan in front of the sliding stone while sweeping.
    const active = match.active;
    if (active && active.moving && match.sweeping) {
      const speed = Math.hypot(active.vx, active.vy) || 1;
      const dx = active.vx / speed;
      const dy = active.vy / speed;
      for (let i = -4; i <= 4; i++) {
        const spread = i * 0.16 + Math.sin(t * 22 + i) * 0.05;
        const len = 44 + Math.sin(t * 18 + i * 2.1) * 12;
        const ex = active.x + (dx * Math.cos(spread) - dy * Math.sin(spread)) * len;
        const ey = active.y + (dx * Math.sin(spread) + dy * Math.cos(spread)) * len;
        ctx.strokeStyle = `rgba(170, 240, 255, ${0.5 - Math.abs(i) * 0.07})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(active.x + dx * STONE_R, active.y + dy * STONE_R);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        star(ctx, ex, ey, 4);
      }
    }
  }

  #preview(ctx, match) {
    const { points, end } = match.preview;
    ctx.fillStyle = 'rgba(20, 60, 90, 0.75)';
    points.forEach((p, i) => {
      if (i % 2 === 1) return;
      const r = 3.4 - (i / points.length) * 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.4, r), 0, TAU);
      ctx.fill();
    });
    // Where it would stop: a ghost stone outline.
    ctx.strokeStyle = withAlpha(TEAMS.red.handle, 0.85);
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(end.x, end.y, STONE_R, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    // Aim line from the hack.
    ctx.strokeStyle = 'rgba(20, 60, 90, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SHEET.hackX, SHEET.centerY);
    ctx.lineTo(SHEET.hackX + Math.cos(match.aimAngle) * 120, SHEET.centerY + Math.sin(match.aimAngle) * 120);
    ctx.stroke();
  }

  #stones(ctx, match, t) {
    const sorted = [...match.stones].sort((a, b) => a.y - b.y);
    for (const stone of sorted) this.#stone(ctx, match, stone, t);
    // The stone about to be delivered, resting in the hack during aim.
    if (match.phase === 'aim' || match.phase === 'charge') {
      this.#stone(ctx, match, {
        id: 'hack-red',
        team: match.turn,
        x: SHEET.hackX,
        y: SHEET.centerY,
        angle: match.curl > 0 ? -0.5 : 0.5,
        wobble: 0,
      }, t);
    }
  }

  #stone(ctx, match, stone, t) {
    const team = TEAMS[stone.team];
    const { x, y } = stone;
    const wob = stone.wobble ? Math.sin(t * 40) * stone.wobble * 1.6 : 0;

    // Counting stones glow gold once the end is being scored.
    if (match.countingIds?.has(stone.id)) {
      const pulse = 0.55 + 0.3 * Math.sin(t * 5);
      ctx.fillStyle = `rgba(255, 205, 64, ${pulse * 0.4})`;
      ctx.beginPath();
      ctx.arc(x, y, STONE_R + 11, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 205, 64, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, STONE_R + 6, 0, TAU);
      ctx.stroke();
    }
    // Shot stone marker.
    if (match.shotId === stone.id && match.phase !== 'endScore') {
      ctx.fillStyle = 'rgba(255, 205, 64, 0.95)';
      star(ctx, x, y - STONE_R - 12 + Math.sin(t * 4) * 2, 7);
    }

    // Shadow.
    ctx.fillStyle = 'rgba(25, 55, 80, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x + 5, y + 8, STONE_R + 2, STONE_R * 0.82, 0, 0, TAU);
    ctx.fill();

    // Granite body.
    const body = ctx.createRadialGradient(x - 6, y - 7 + wob, 3, x, y + wob, STONE_R + 2);
    body.addColorStop(0, '#9fb2bd');
    body.addColorStop(0.55, '#6d818f');
    body.addColorStop(0.85, '#46565f');
    body.addColorStop(1, '#2e3b42');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y + wob, STONE_R, 0, TAU);
    ctx.fill();

    // Speckle, fixed per stone id.
    let speckles = this.speckleCache.get(stone.id);
    if (!speckles) {
      const rng = makeRng(hashString(stone.id));
      speckles = Array.from({ length: 34 }, () => {
        const a = rng() * TAU;
        const r = Math.sqrt(rng()) * (STONE_R - 3);
        return { dx: Math.cos(a) * r, dy: Math.sin(a) * r, r: rng.range(0.7, 1.9), light: rng() > 0.45 };
      });
      this.speckleCache.set(stone.id, speckles);
    }
    for (const s of speckles) {
      ctx.fillStyle = s.light ? 'rgba(235, 245, 250, 0.55)' : 'rgba(18, 28, 34, 0.55)';
      ctx.beginPath();
      ctx.arc(x + s.dx, y + wob + s.dy, s.r, 0, TAU);
      ctx.fill();
    }

    // Running band groove and polished top.
    ctx.strokeStyle = 'rgba(20, 32, 40, 0.65)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(x, y + wob, STONE_R - 1.6, 0, TAU);
    ctx.stroke();
    const top = ctx.createRadialGradient(x - 4, y - 5 + wob, 2, x, y + wob, STONE_R - 4);
    top.addColorStop(0, 'rgba(255,255,255,0.5)');
    top.addColorStop(0.6, 'rgba(255,255,255,0.08)');
    top.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.arc(x, y + wob, STONE_R - 4, 0, TAU);
    ctx.fill();

    // Handle: two posts and a grip, rotated with the stone.
    ctx.save();
    ctx.translate(x, y + wob);
    ctx.rotate(stone.angle || 0);
    ctx.fillStyle = '#39464e';
    ctx.beginPath();
    ctx.arc(0, 0, 6.4, 0, TAU);
    ctx.fill();
    const grip = ctx.createLinearGradient(-13, 0, 13, 0);
    grip.addColorStop(0, team.handleDark);
    grip.addColorStop(0.5, team.handle);
    grip.addColorStop(1, team.handleDark);
    ctx.fillStyle = grip;
    roundRect(ctx, -14, -4.6, 28, 9.2, 4.6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    roundRect(ctx, -11, -3.4, 22, 2.6, 1.3);
    ctx.fill();
    ctx.restore();
  }

  // --------------------------------------------------------------- people

  #people(ctx, match, t) {
    const active = match.active;
    const sliding = active && active.moving;
    const teamId = sliding ? active.team : match.turn;
    const team = TEAMS[teamId];

    let focusX = SHEET.hackX + 46;
    let focusY = SHEET.centerY;
    if (sliding || (match.phase === 'title' && active)) {
      focusX = active.x;
      focusY = active.y;
    } else if (match.phase === 'endScore') {
      // Park the sweepers beside the house for the portrait shots.
      focusX = SHEET.houseX - 186;
      focusY = SHEET.centerY + 112;
    }

    const sweepingNow = sliding && match.sweeping;
    const stride = sliding ? Math.sin(t * 11) * 5 : 0;
    // Two sweepers flank the stone, brooms working the ice ahead of it.
    this.#sweeper(ctx, focusX + 16, focusY - 40, team, t, sweepingNow, stride, 1);
    this.#sweeper(ctx, focusX + 16, focusY + 40, team, t, sweepingNow, -stride, -1);

    // The skip stands behind the house, broom raised as a target.
    const skipTeam = TEAMS[match.turn];
    this.#skip(ctx, SHEET.houseX + 58, SHEET.centerY - 128, skipTeam, t, match);
  }

  #sweeper(ctx, x, y, team, t, sweeping, stride, side) {
    const brushSwing = sweeping ? Math.sin(t * 17 + side) * 13 : Math.sin(t * 2 + side) * 2;
    // Shadow.
    ctx.fillStyle = 'rgba(25, 55, 80, 0.32)';
    ctx.beginPath();
    ctx.ellipse(x + 4, y + 24, 17, 6, 0, 0, TAU);
    ctx.fill();
    // Legs in a sliding stride.
    ctx.strokeStyle = '#26313c';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y + 8);
    ctx.lineTo(x - 9 + stride, y + 24);
    ctx.moveTo(x, y + 8);
    ctx.lineTo(x + 10 - stride, y + 23);
    ctx.stroke();
    // Boots.
    ctx.fillStyle = '#141c22';
    ctx.beginPath();
    ctx.ellipse(x - 9 + stride, y + 25, 6, 3.4, 0, 0, TAU);
    ctx.ellipse(x + 11 - stride, y + 24, 6, 3.4, 0, 0, TAU);
    ctx.fill();
    // Jacket.
    const jacket = ctx.createLinearGradient(x, y - 16, x, y + 12);
    jacket.addColorStop(0, team.accent);
    jacket.addColorStop(1, team.jacket);
    ctx.fillStyle = jacket;
    roundRect(ctx, x - 10, y - 15, 20, 27, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x - 10, y + 2, 20, 3.4);
    // Head, hat, scarf.
    ctx.fillStyle = '#eec39b';
    ctx.beginPath();
    ctx.arc(x + 2, y - 22, 8, 0, TAU);
    ctx.fill();
    ctx.fillStyle = team.handleDark;
    ctx.beginPath();
    ctx.arc(x + 2, y - 25, 8.2, Math.PI * 0.95, TAU * 1.02);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + 2, y - 33, 3.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#f4f9fb';
    roundRect(ctx, x - 5, y - 16, 15, 5, 2.5);
    ctx.fill();

    // Broom: shaft from the hands down to a brush head on the ice ahead,
    // scrubbing side to side while sweeping.
    const brushX = x + 34;
    const brushY = y + side * 16 + brushSwing * 0.55;
    ctx.strokeStyle = '#7a5a34';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(x + 8, y - 6);
    ctx.lineTo(brushX, brushY);
    ctx.stroke();
    // Arms reaching for the shaft.
    ctx.strokeStyle = team.jacket;
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(x + 6, y - 8);
    ctx.lineTo(x + 17, y - 2 + brushSwing * 0.18);
    ctx.moveTo(x + 6, y - 2);
    ctx.lineTo(x + 23, y + 4 + brushSwing * 0.3);
    ctx.stroke();
    ctx.fillStyle = '#26313c';
    ctx.beginPath();
    ctx.arc(x + 17, y - 2 + brushSwing * 0.18, 3.6, 0, TAU);
    ctx.arc(x + 23, y + 4 + brushSwing * 0.3, 3.6, 0, TAU);
    ctx.fill();
    // Brush head with bristles and a spray of ice crystals.
    ctx.save();
    ctx.translate(brushX, brushY);
    ctx.rotate(0.5 + brushSwing * 0.012);
    ctx.fillStyle = team.handle;
    roundRect(ctx, -4, -13, 9, 26, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240, 250, 255, 0.9)';
    ctx.lineWidth = 1.6;
    for (let i = -11; i <= 11; i += 3.4) {
      ctx.beginPath();
      ctx.moveTo(5, i);
      ctx.lineTo(11, i + 2);
      ctx.stroke();
    }
    ctx.restore();
    if (sweeping) {
      for (let i = 0; i < 5; i++) {
        const a = t * 13 + i * 1.7 + side;
        ctx.fillStyle = `rgba(255,255,255,${0.5 + 0.4 * Math.sin(a * 3)})`;
        star(ctx, brushX + 12 + Math.cos(a) * 9, brushY + Math.sin(a) * 8, 3.2);
      }
    }
  }

  #skip(ctx, x, y, team, t, match) {
    ctx.fillStyle = 'rgba(25, 55, 80, 0.3)';
    ctx.beginPath();
    ctx.ellipse(x + 3, y + 26, 15, 5.5, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#26313c';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y + 8);
    ctx.lineTo(x - 7, y + 25);
    ctx.moveTo(x, y + 8);
    ctx.lineTo(x + 8, y + 25);
    ctx.stroke();
    const jacket = ctx.createLinearGradient(x, y - 16, x, y + 12);
    jacket.addColorStop(0, team.accent);
    jacket.addColorStop(1, team.jacket);
    ctx.fillStyle = jacket;
    roundRect(ctx, x - 10, y - 15, 20, 27, 8);
    ctx.fill();
    ctx.fillStyle = '#eec39b';
    ctx.beginPath();
    ctx.arc(x, y - 22, 8, 0, TAU);
    ctx.fill();
    ctx.fillStyle = team.handleDark;
    ctx.beginPath();
    ctx.arc(x, y - 25, 8.2, Math.PI * 0.95, TAU * 1.02);
    ctx.fill();
    // Broom held upright as the aiming target, tapping when calling sweep.
    const tap = match.sweeping ? Math.sin(t * 17) * 3 : 0;
    ctx.strokeStyle = '#7a5a34';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x - 14, y + 24 + tap);
    ctx.lineTo(x - 10, y - 34);
    ctx.stroke();
    ctx.fillStyle = team.handle;
    roundRect(ctx, x - 15, y - 46, 10, 14, 3);
    ctx.fill();
    ctx.strokeStyle = team.jacket;
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 8);
    ctx.lineTo(x - 12, y + 2);
    ctx.stroke();
  }

  #particles(ctx, match) {
    for (const p of match.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = withAlpha(p.color, a * 0.9);
      if (p.type === 'spark') {
        star(ctx, p.x, p.y, p.size * (0.6 + a * 0.7));
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
      }
    }
  }

  #snowfall(ctx, t) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (const f of this.snow) {
      const x = (f.x + Math.sin(t * 0.7 + f.phase) * f.drift + t * 6) % STAGE.width;
      const y = (f.y + t * f.fall) % STAGE.height;
      ctx.globalAlpha = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(t + f.phase));
      ctx.beginPath();
      ctx.arc(x, y, f.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ HUD

  #topHud(ctx, match) {
    // A bold pill over the sheet so END / HAMMER / SCORE read at a glance,
    // in play and in every screenshot.
    const hammer = TEAMS[match.hammer];
    const text = `END ${Math.min(match.end, ENDS_IN_MATCH)}/${ENDS_IN_MATCH}   ·   HAMMER: ${hammer.short}   ·   RED ${match.score.red} — ${match.score.yellow} YELLOW`;
    ctx.font = `bold 21px ${SANS}`;
    const w = ctx.measureText(text).width + 52;
    const x = SHEET.left + 6;
    const y = 14;
    ctx.fillStyle = 'rgba(8, 26, 38, 0.82)';
    roundRect(ctx, x, y, w, 42, 21);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150, 220, 240, 0.45)';
    ctx.lineWidth = 1.6;
    roundRect(ctx, x, y, w, 42, 21);
    ctx.stroke();
    // Hammer glyph.
    drawHammer(ctx, x + 24, y + 21, hammer.handle);
    ctx.fillStyle = '#f2f8fb';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 42, y + 22);
    ctx.textBaseline = 'alphabetic';

    // Turn / instruction line under the pill.
    if (match.message) {
      ctx.font = `bold 16px ${SANS}`;
      const mw = ctx.measureText(match.message).width + 30;
      ctx.fillStyle = 'rgba(8, 26, 38, 0.66)';
      roundRect(ctx, x, y + 50, mw, 30, 15);
      ctx.fill();
      ctx.fillStyle = '#cfe9f4';
      ctx.fillText(match.message, x + 15, y + 71);
    }
  }

  #scoreboard(ctx, match) {
    const { x, y, w, h } = PANEL;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    // Wooden planks.
    for (let i = 0; i < 5; i++) {
      const shade = [0.94, 1.05, 0.9, 1.0, 0.97][i];
      ctx.fillStyle = `rgb(${Math.round(92 * shade)}, ${Math.round(61 * shade)}, ${Math.round(34 * shade)})`;
      ctx.fillRect(x + i * (w / 5), y, w / 5, h);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(30, 18, 8, 0.8)';
    ctx.lineWidth = 3;
    roundRect(ctx, x, y, w, h, 12);
    ctx.stroke();
    // Nails.
    ctx.fillStyle = '#2c2c30';
    for (const [nx, ny] of [[x + 12, y + 12], [x + w - 12, y + 12], [x + 12, y + h - 12], [x + w - 12, y + h - 12]]) {
      ctx.beginPath();
      ctx.arc(nx, ny, 3.4, 0, TAU);
      ctx.fill();
    }
    // Snow on top of the board.
    ctx.fillStyle = 'rgba(242, 249, 252, 0.92)';
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + 3, w / 2 - 4, 8, 0, 0, TAU);
    ctx.fill();

    const cx = x + w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9b8';
    ctx.font = `bold 17px ${FONT}`;
    ctx.fillText('AURORA', cx, y + 38);
    ctx.fillText('CURLING CLUB', cx, y + 60);
    ctx.strokeStyle = 'rgba(255, 233, 184, 0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 22, y + 72);
    ctx.lineTo(x + w - 22, y + 72);
    ctx.stroke();

    // End and hammer.
    ctx.fillStyle = '#f6ecd8';
    ctx.font = `bold 25px ${SANS}`;
    const endLabel = match.end > ENDS_IN_MATCH ? 'EXTRA END' : `END ${match.end} / ${ENDS_IN_MATCH}`;
    ctx.fillText(endLabel, cx, y + 106);
    const hammer = TEAMS[match.hammer];
    ctx.font = `bold 16px ${SANS}`;
    ctx.fillStyle = hammer.accent;
    const hammerText = `HAMMER: ${hammer.short}`;
    ctx.fillText(hammerText, cx + 12, y + 134);
    drawHammer(ctx, cx - ctx.measureText(hammerText).width / 2 - 4, y + 128, hammer.handle);

    // Big score.
    const scoreY = y + 200;
    ctx.font = `bold 15px ${SANS}`;
    ctx.fillStyle = TEAMS.red.accent;
    ctx.fillText('RED (YOU)', x + 56, scoreY - 44);
    ctx.fillStyle = TEAMS.yellow.accent;
    ctx.fillText('YELLOW', x + w - 56, scoreY - 44);
    ctx.font = `bold 58px ${SANS}`;
    ctx.fillStyle = '#fff7e6';
    ctx.fillText(String(match.score.red), x + 56, scoreY + 12);
    ctx.fillText(String(match.score.yellow), x + w - 56, scoreY + 12);
    ctx.font = `bold 30px ${SANS}`;
    ctx.fillStyle = 'rgba(246, 236, 216, 0.7)';
    ctx.fillText('—', cx, scoreY + 4);

    // Per-end mini table.
    const tableY = y + 244;
    ctx.font = `bold 12.5px ${SANS}`;
    ctx.fillStyle = 'rgba(246, 236, 216, 0.85)';
    ctx.fillText('END', x + 40, tableY);
    ctx.fillText('R', cx - 26, tableY);
    ctx.fillText('Y', cx + 26, tableY);
    for (let e = 0; e < ENDS_IN_MATCH; e++) {
      const rowY = tableY + 22 + e * 21;
      const result = match.endScores[e];
      ctx.fillStyle = e + 1 === match.end ? 'rgba(255, 233, 184, 0.18)' : 'rgba(0,0,0,0.14)';
      roundRect(ctx, x + 18, rowY - 14, w - 36, 19, 5);
      ctx.fill();
      ctx.fillStyle = '#f6ecd8';
      ctx.fillText(String(e + 1), x + 40, rowY);
      ctx.fillText(result ? String(result.red) : '·', cx - 26, rowY);
      ctx.fillText(result ? String(result.yellow) : '·', cx + 26, rowY);
      if (result && result.red === 0 && result.yellow === 0) {
        ctx.font = `11px ${SANS}`;
        ctx.fillText('blank', cx + 62, rowY);
        ctx.font = `bold 12.5px ${SANS}`;
      }
    }

    // Stones remaining, as little handles.
    const stonesY = tableY + 112;
    ctx.font = `bold 13px ${SANS}`;
    ctx.fillStyle = 'rgba(246, 236, 216, 0.9)';
    ctx.fillText('STONES LEFT', cx, stonesY);
    for (const [teamId, rowY] of [['red', stonesY + 24], ['yellow', stonesY + 50]]) {
      const team = TEAMS[teamId];
      ctx.fillStyle = team.accent;
      ctx.textAlign = 'left';
      ctx.fillText(team.short, x + 20, rowY + 4);
      ctx.textAlign = 'center';
      const left = STONES_PER_END - match.thrown[teamId];
      for (let i = 0; i < STONES_PER_END; i++) {
        const sx = x + 92 + i * 15.5;
        ctx.fillStyle = i < left ? team.handle : 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.arc(sx, rowY, 6, 0, TAU);
        ctx.fill();
        if (i < left) {
          ctx.fillStyle = 'rgba(255,255,255,0.5)';
          ctx.beginPath();
          ctx.arc(sx - 2, rowY - 2, 2, 0, TAU);
          ctx.fill();
        }
      }
    }

    // Whose throw / what is happening.
    const turnY = stonesY + 88;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    roundRect(ctx, x + 16, turnY - 22, w - 32, 40, 9);
    ctx.fill();
    ctx.font = `bold 16.5px ${SANS}`;
    ctx.fillStyle = match.sweeping ? '#9beaff' : '#ffe9b8';
    ctx.fillText(turnText(match), cx, turnY + 4);
    if (match.shotLabel) {
      ctx.font = `bold 13px ${SANS}`;
      ctx.fillStyle = 'rgba(246, 236, 216, 0.85)';
      ctx.fillText(match.shotLabel, cx, turnY + 38);
    }

    // Controls crib at the foot of the board.
    ctx.font = `12.5px ${SANS}`;
    ctx.fillStyle = 'rgba(246, 236, 216, 0.78)';
    const lines = [
      'Mouse: aim · A/D: curl',
      'Hold + release: throw',
      'Hold / scrub: SWEEP!',
      'R restart · M mute',
    ];
    lines.forEach((line, i) => ctx.fillText(line, cx, y + h - 52 + i * 15));
  }

  #powerBar(ctx, match) {
    // Along the bottom board: curl choice on the left, power in the middle.
    const y = 656;
    ctx.fillStyle = 'rgba(8, 26, 38, 0.8)';
    roundRect(ctx, 52, y - 6, 252, 44, 12);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = `bold 15px ${SANS}`;
    ctx.fillStyle = '#cfe9f4';
    const curlText = match.curl > 0 ? 'CURL ⟳ RIGHT (D)' : 'CURL ⟲ LEFT (A)';
    ctx.fillText(curlText, 64, y + 22);

    const barX = 330;
    const barW = 470;
    ctx.fillStyle = 'rgba(8, 26, 38, 0.8)';
    roundRect(ctx, barX - 12, y - 6, barW + 24, 44, 12);
    ctx.fill();
    ctx.fillStyle = '#f2f8fb';
    ctx.font = `bold 13px ${SANS}`;
    ctx.fillText('POWER', barX, y + 8);
    // Track with draw / takeout zones.
    const trackY = y + 14;
    const zones = [
      [0, 0.57, '#3d7ea6'],
      [0.57, 0.8, '#39b58a'],
      [0.8, 1, '#d9534f'],
    ];
    for (const [a, b, color] of zones) {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(barX + a * barW, trackY, (b - a) * barW, 14);
      ctx.globalAlpha = 1;
    }
    const p = clamp(match.power, 0, 1);
    if (p > 0) {
      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, '#7fd4ff');
      grad.addColorStop(0.6, '#5ee0a0');
      grad.addColorStop(1, '#ff7a5e');
      ctx.fillStyle = grad;
      roundRect(ctx, barX, trackY, Math.max(10, p * barW), 14, 7);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(220, 240, 250, 0.7)';
    ctx.lineWidth = 1.6;
    roundRect(ctx, barX, trackY, barW, 14, 7);
    ctx.stroke();
    ctx.font = `bold 11px ${SANS}`;
    ctx.fillStyle = 'rgba(207, 233, 244, 0.9)';
    ctx.fillText('GUARD', barX + barW * 0.24, trackY + 26);
    ctx.fillText('DRAW', barX + barW * 0.65, trackY + 26);
    ctx.fillText('TAKEOUT', barX + barW - 62, trackY + 26);
    if (match.phase === 'charge') {
      ctx.font = `bold 17px ${SANS}`;
      ctx.fillStyle = '#ffe9b8';
      ctx.fillText(`${Math.round(p * 100)}%`, barX + barW + 26, trackY + 13);
    }
  }

  // --------------------------------------------------------------- cards

  #titleCard(ctx, match, t) {
    const x = 84;
    const y = 128;
    const w = 452;
    const h = 356;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = 'rgba(7, 24, 36, 0.88)';
    roundRect(ctx, x, y, w, h, 18);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(120, 224, 196, 0.55)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 18);
    ctx.stroke();

    const cx = x + w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9beaff';
    ctx.font = `bold 15px ${SANS}`;
    ctx.fillText('❄  A U R O R A   C U R L I N G   C L U B  ❄', cx, y + 42);
    ctx.fillStyle = '#f6ecd8';
    ctx.font = `bold 54px ${FONT}`;
    ctx.fillText('Granite Ghosts', cx, y + 100);
    ctx.fillStyle = '#ffd94d';
    ctx.font = `italic 19px ${FONT}`;
    ctx.fillText('Out-curl the Ghosts under the northern lights', cx, y + 132);

    ctx.strokeStyle = 'rgba(155, 234, 255, 0.4)';
    ctx.beginPath();
    ctx.moveTo(x + 50, y + 152);
    ctx.lineTo(x + w - 50, y + 152);
    ctx.stroke();

    ctx.fillStyle = '#e6f2f8';
    ctx.font = `16.5px ${SANS}`;
    const how = [
      'Aim with the mouse — the dotted line is your stone\'s path.',
      'A / D chooses the curl. Hold mouse or SPACE to charge,',
      'release to deliver. Hold again (or scrub) to SWEEP!',
      'Closest stone scores. 8 stones each, 4 ends, hammer last.',
    ];
    how.forEach((line, i) => ctx.fillText(line, cx, y + 184 + i * 25));

    const pulse = 0.75 + 0.25 * Math.sin(t * 3.4);
    ctx.fillStyle = `rgba(255, 217, 77, ${pulse})`;
    ctx.font = `bold 21px ${SANS}`;
    ctx.fillText('▶  CLICK OR PRESS ENTER TO PLAY', cx, y + h - 34);
  }

  #banner(ctx, match) {
    const banner = match.banner;
    const age = banner.t;
    const scale = 0.86 + 0.14 * smooth(Math.min(1, age * 3.2));
    const alpha = age < 0.25 ? age / 0.25 : 1;
    const cx = (SHEET.left + SHEET.right) / 2;
    const cy = 176;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;
    ctx.font = `bold 40px ${FONT}`;
    const w = Math.max(ctx.measureText(banner.title).width, 340) + 72;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = 'rgba(7, 24, 36, 0.9)';
    roundRect(ctx, -w / 2, -52, w, banner.sub ? 118 : 92, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = banner.color || 'rgba(255, 217, 77, 0.8)';
    ctx.lineWidth = 2.4;
    roundRect(ctx, -w / 2, -52, w, banner.sub ? 118 : 92, 16);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f6ecd8';
    ctx.fillText(banner.title, 0, 2);
    if (banner.sub) {
      ctx.font = `bold 19px ${SANS}`;
      ctx.fillStyle = '#cfe9f4';
      ctx.fillText(banner.sub, 0, 38);
    }
    ctx.restore();
  }

  #gameOverCard(ctx, match) {
    const x = 252;
    const y = 196;
    const w = 564;
    const h = 300;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = 'rgba(7, 24, 36, 0.93)';
    roundRect(ctx, x, y, w, h, 20);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 217, 77, 0.75)';
    ctx.lineWidth = 2.4;
    roundRect(ctx, x, y, w, h, 20);
    ctx.stroke();

    const cx = x + w / 2;
    const won = match.winner === 'red';
    ctx.textAlign = 'center';
    ctx.font = `54px ${SANS}`;
    ctx.fillText(won ? '🏆' : '👻', cx, y + 76);
    ctx.fillStyle = '#f6ecd8';
    ctx.font = `bold 44px ${FONT}`;
    ctx.fillText(won ? 'You take the bonspiel!' : 'The Ghosts keep the ice', cx, y + 132);
    ctx.font = `bold 30px ${SANS}`;
    ctx.fillStyle = '#ffd94d';
    ctx.fillText(`RED ${match.score.red} — ${match.score.yellow} YELLOW`, cx, y + 182);
    ctx.font = `17px ${SANS}`;
    ctx.fillStyle = '#cfe9f4';
    ctx.fillText(
      won ? 'The aurora applauds. The Ghosts demand a rematch.' : 'So close. The Ghosts are already sweeping for next time.',
      cx,
      y + 220,
    );
    ctx.fillStyle = '#9beaff';
    ctx.font = `bold 20px ${SANS}`;
    ctx.fillText('Press R or click for a rematch', cx, y + h - 36);
  }
}

function turnText(match) {
  if (match.phase === 'title') return 'WELCOME TO THE CLUB';
  if (match.phase === 'gameOver') return match.winner === 'red' ? '🏆 RED WINS' : '👻 GHOSTS WIN';
  if (match.phase === 'endScore') return 'END SCORED';
  if (match.sweeping) return '🧹 SWEEP! SWEEP!';
  const active = match.active;
  if (active && active.moving) {
    return active.team === 'red' ? 'YOUR STONE SLIDES…' : 'GHOST STONE SLIDES…';
  }
  if (match.phase === 'aiThink') return 'GHOSTS ARE PLOTTING…';
  return match.turn === 'red' ? '🔴 YOUR THROW' : '🟡 GHOSTS TO THROW';
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * TAU;
    const rad = i % 2 === 0 ? r : r * 0.38;
    const px = x + Math.cos(angle) * rad;
    const py = y + Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawHammer(ctx, x, y, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.6);
  ctx.fillStyle = '#a9743c';
  ctx.fillRect(-2, -2, 4, 17);
  ctx.fillStyle = color;
  roundRect(ctx, -9, -11, 18, 9, 2.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.fillRect(-9, -11, 18, 3);
  ctx.restore();
}
