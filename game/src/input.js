// input.js — keyboard and mouse driving controls.
//
// Arrows or WASD steer and pedal, Space holds a drift, Shift or a
// mouse click spends the held item. P pauses, R restarts, M mutes,
// Enter starts. The state object is polled each frame by main.js;
// one-shot actions arrive through callbacks.

export function createInput(canvas, actions) {
  const state = {
    left: false, right: false, up: false, down: false, drift: false,
  };
  const held = new Set();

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

  return state;
}
