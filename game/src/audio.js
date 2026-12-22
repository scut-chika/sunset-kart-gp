// audio.js — every sound is synthesized with WebAudio: the engine
// hum that tracks speed, drift squeal, boost whoosh, coin chime,
// item roulette, countdown beeps and the finish fanfare. No files,
// no network. The context starts on the first user gesture.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineGain = null;
  let driftSource = null;
  let driftGain = null;
  let muted = false;

  function ensureContext() {
    if (ctx) {
      if (ctx.state === "suspended") ctx.resume();
      return true;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    ctx = new AudioCtor();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);

    // Engine: a sawtooth through a low-pass, pitch follows speed.
    engineOsc = ctx.createOscillator();
    engineOsc.type = "sawtooth";
    engineOsc.frequency.value = 55;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 620;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(master);
    engineOsc.start();

    // Drift: looped filtered noise, gain follows the slide.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    driftSource = ctx.createBufferSource();
    driftSource.buffer = noiseBuffer;
    driftSource.loop = true;
    const driftFilter = ctx.createBiquadFilter();
    driftFilter.type = "bandpass";
    driftFilter.frequency.value = 1400;
    driftFilter.Q.value = 2.2;
    driftGain = ctx.createGain();
    driftGain.gain.value = 0;
    driftSource.connect(driftFilter).connect(driftGain).connect(master);
    driftSource.start();
    return true;
  }

  function tone(freq, duration, { type = "sine", gain = 0.22, slideTo = null, delay = 0 } = {}) {
    if (!ctx || muted) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
    amp.gain.setValueAtTime(gain, start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp).connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  return {
    unlock() { ensureContext(); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    /** Continuous engine + drift levels from the player's kart. */
    setEngine(speedPercent, drifting, racing) {
      if (!ctx) return;
      const target = racing ? 0.05 + speedPercent * 0.075 : 0;
      engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
      engineOsc.frequency.setTargetAtTime(
        52 + speedPercent * 165, ctx.currentTime, 0.06);
      driftGain.gain.setTargetAtTime(
        drifting && racing ? 0.11 : 0, ctx.currentTime, 0.05);
    },
    countdownBeep(final) {
      tone(final ? 880 : 440, final ? 0.5 : 0.22,
        { type: "square", gain: 0.16 });
    },
    driftTier(tier) {
      tone(tier >= 2 ? 1180 : 840, 0.16, { type: "triangle", gain: 0.2 });
    },
    boost() {
      tone(320, 0.45, { type: "sawtooth", gain: 0.13, slideTo: 980 });
    },
    coin() {
      tone(1320, 0.09, { type: "square", gain: 0.07 });
      tone(1760, 0.16, { type: "square", gain: 0.07, delay: 0.07 });
    },
    itemBox() {
      [660, 880, 1100].forEach((f, i) =>
        tone(f, 0.11, { type: "triangle", gain: 0.16, delay: i * 0.07 }));
    },
    itemReady() { tone(990, 0.14, { type: "triangle", gain: 0.16 }); },
    oilDrop() { tone(300, 0.25, { type: "sine", gain: 0.16, slideTo: 140 }); },
    spin() {
      tone(700, 0.7, { type: "triangle", gain: 0.2, slideTo: 160 });
    },
    shield() {
      tone(520, 0.3, { type: "sine", gain: 0.16, slideTo: 1040 });
    },
    shieldBlock() {
      tone(240, 0.2, { type: "square", gain: 0.15, slideTo: 480 });
    },
    bump() { tone(120, 0.12, { type: "square", gain: 0.12 }); },
    lap(final) {
      const notes = final ? [784, 988, 1175, 1568] : [784, 1047];
      notes.forEach((f, i) =>
        tone(f, 0.18, { type: "triangle", gain: 0.18, delay: i * 0.11 }));
    },
    finishFanfare() {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
        tone(f, 0.34, { type: "triangle", gain: 0.2, delay: i * 0.16 }));
    },
  };
}
