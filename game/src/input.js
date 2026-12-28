// Pointer and keyboard input for Granite Ghosts.
//
// The control scheme mirrors a real delivery:
//   mouse move      — aim line from the hack
//   A / D or arrows — choose the rotation (curl left / curl right)
//   hold mouse/space— charge the power meter, release to deliver
//   hold mouse/space while your stone slides (or scrub the mouse fast)
//                   — sweep: the stone runs farther and straighter
//   R restart, M mute, Enter start/continue
//
// Input only reports intentions through callbacks; the game state machine in
// main.js decides what they mean in each phase.

import { STAGE } from './world.js';

export function attachInput(canvas, handlers) {
  const state = {
    pointer: { x: STAGE.width * 0.6, y: STAGE.height / 2 },
    pointerDown: false,
    spaceDown: false,
    scrub: 0, // decaying measure of fast mouse movement, for sweep-by-scrub
    lastMoveAt: 0,
    lastX: 0,
    lastY: 0,
  };

  const toStage = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * STAGE.width,
      y: ((event.clientY - rect.top) / rect.height) * STAGE.height,
    };
  };

  canvas.addEventListener('pointermove', (event) => {
    const p = toStage(event);
    const now = performance.now();
    const dt = Math.max(1, now - state.lastMoveAt);
    const speed = Math.hypot(p.x - state.lastX, p.y - state.lastY) / dt; // px per ms
    if (state.lastMoveAt) state.scrub = Math.min(1, state.scrub + speed * 0.55);
    state.lastMoveAt = now;
    state.lastX = p.x;
    state.lastY = p.y;
    state.pointer = p;
    handlers.onAim?.(p);
  });

  canvas.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    state.pointerDown = true;
    state.pointer = toStage(event);
    handlers.onPress?.(state.pointer);
  });

  const release = (event) => {
    if (!state.pointerDown) return;
    state.pointerDown = false;
    handlers.onRelease?.(toStage(event));
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (key === ' ' || key === 'arrowup' || key === 'arrowdown') event.preventDefault();
    if (event.repeat) return;
    if (key === ' ') {
      state.spaceDown = true;
      handlers.onPress?.(state.pointer);
    } else if (key === 'a' || key === 'arrowleft') {
      handlers.onCurl?.(-1);
    } else if (key === 'd' || key === 'arrowright') {
      handlers.onCurl?.(1);
    } else if (key === 'r') {
      handlers.onRestart?.();
    } else if (key === 'm') {
      handlers.onMute?.();
    } else if (key === 'enter') {
      handlers.onConfirm?.();
    }
  });

  window.addEventListener('keyup', (event) => {
    if (event.key === ' ') {
      state.spaceDown = false;
      handlers.onRelease?.(state.pointer);
    }
  });

  return {
    state,
    /** Call once per frame: decays the scrub meter and reports sweeping. */
    poll(dt) {
      state.scrub = Math.max(0, state.scrub - dt * 2.6);
      return state.pointerDown || state.spaceDown || state.scrub > 0.45;
    },
  };
}
