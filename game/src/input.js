// input.js — keyboard, mouse and gamepad driving controls.
//
// Arrows or WASD steer and pedal, Space holds a drift, Shift or a
// mouse click spends the held item. P pauses, R restarts, M mutes,
// Enter starts. A standard-mapping gamepad works too: left stick or
// d-pad steers, triggers pedal, A/B drift and item. The state object
// is polled each frame by main.js (poll() merges the pad in);
// one-shot actions arrive through callbacks.

export function createInput(canvas, actions) {
  const state = {
    left: false, right: false, up: false, down: false, drift: false,
  };
  const held = new Set();
  const padHeld = { item: false, pause: false, confirm: false };

  const KEYMAP = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
    ArrowUp: "up", KeyW: "up",
    ArrowDown: "down", KeyS: "down",
    Space: "drift",
  };

  function refresh() {
    for (const key of Object.keys(state)) state[key] = held.has(key);
  }

  window.addEventListener("keydown", (event) => {
    if (event.repeat) {
      if (KEYMAP[event.code]) event.preventDefault();
      return;
    }
    const mapped = KEYMAP[event.code];
    if (mapped) {
      held.add(mapped);
      refresh();
      event.preventDefault();
      actions.onFirstGesture?.();
      return;
    }
    switch (event.code) {
      case "ShiftLeft":
      case "ShiftRight":
        actions.onUseItem?.();
        break;
      case "KeyP":
      case "Escape":
        actions.onPause?.();
        break;
      case "KeyR":
        actions.onRestart?.();
        break;
      case "KeyM":
        actions.onMute?.();
        break;
      case "Enter":
        actions.onConfirm?.();
        break;
    }
  });

  window.addEventListener("keyup", (event) => {
    const mapped = KEYMAP[event.code];
    if (mapped) {
      held.delete(mapped);
      refresh();
      event.preventDefault();
    }
  });

  window.addEventListener("blur", () => {
    held.clear();
    refresh();
  });

  // Clicking the track spends the item, like Shift does.
  canvas.addEventListener("pointerdown", () => {
    actions.onFirstGesture?.();
    actions.onUseItem?.();
  });

  /**
   * Merge the first connected gamepad into the polled state. Called
   * once per frame by main.js; keyboard state is preserved underneath
   * so either device can drive. Edge-triggered buttons (item, pause,
   * confirm) fire the same callbacks as their keys.
   */
  function poll() {
    refresh();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].find((p) => p && p.connected);
    if (!pad) return;
    const axisX = pad.axes[0] ?? 0;
    const button = (index) => Boolean(pad.buttons[index]?.pressed);
    if (axisX < -0.35 || button(14)) state.left = true;
    if (axisX > 0.35 || button(15)) state.right = true;
    if (button(7) || button(12)) state.up = true;    // right trigger / d-up
    if (button(6) || button(13)) state.down = true;  // left trigger / d-down
    if (button(0) || button(5)) state.drift = true;  // A / right bumper
    const item = button(1) || button(4);             // B / left bumper
    const pause = button(9);                         // start
    const confirm = button(0);
    if (item && !padHeld.item) { actions.onFirstGesture?.(); actions.onUseItem?.(); }
    if (pause && !padHeld.pause) actions.onPause?.();
    if (confirm && !padHeld.confirm) actions.onConfirm?.();
    padHeld.item = item;
    padHeld.pause = pause;
    padHeld.confirm = confirm;
  }

  return { ...state, poll,
    get left() { return state.left; },
    get right() { return state.right; },
    get up() { return state.up; },
    get down() { return state.down; },
    get drift() { return state.drift; },
  };
}
