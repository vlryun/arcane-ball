// Synthesised spell sounds (Web Audio, no audio files). Each spell has its own cast and
// hit voice so it can be told apart by ear. The context starts on the first user input,
// as browsers require; until then play() is silent.
export function createSfx({ volume = 0.45 } = {}) {
  let ctx = null, master = null, noiseBuf = null;
  const recent = new Map(); // rate-limit identical sounds (busy 4-player moments)

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = volume;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, start, { capture: true });

  // building blocks ---------------------------------------------------------
  function env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function tone({ type = 'sine', f0, f1 = f0, dur = 0.2, peak = 0.3, a = 0.005, at = 0, detune = 0, pan = 0 }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
    o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, a, peak, dur);
    p.pan.value = pan;
    o.connect(g); g.connect(p); p.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise({ dur = 0.2, peak = 0.3, a = 0.003, at = 0, type = 'bandpass', f0 = 1200, f1 = f0, q = 1, pan = 0 }) {
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    s.buffer = noiseBuf; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, a, peak, dur);
    p.pan.value = pan;
    s.connect(f); f.connect(g); g.connect(p); p.connect(master);
    s.start(t); s.stop(t + dur + 0.05);
  }

  // voices ------------------------------------------------------------------
  const V = {
    'BLAST.cast': (o) => { noise({ ...o, dur: 0.12, peak: 0.35, f0: 2500, f1: 600, q: 0.8 }); tone({ ...o, type: 'triangle', f0: 380, f1: 120, dur: 0.12, peak: 0.25 }); },
    'BLAST.hit':  (o) => { tone({ ...o, type: 'sine', f0: 140, f1: 45, dur: 0.22, peak: 0.6 }); noise({ ...o, dur: 0.09, peak: 0.4, type: 'highpass', f0: 3000, q: 0.5 }); },
    'GRAB.cast':  (o) => { tone({ ...o, type: 'sawtooth', f0: 180, f1: 520, dur: 0.35, peak: 0.12, a: 0.05 }); tone({ ...o, type: 'sine', f0: 360, f1: 1040, dur: 0.35, peak: 0.12, a: 0.05 }); },
    'REVERSE.cast': (o) => { tone({ ...o, type: 'square', f0: 900, f1: 220, dur: 0.14, peak: 0.1 }); tone({ ...o, type: 'square', f0: 220, f1: 900, dur: 0.16, peak: 0.1, at: 0.13 }); noise({ ...o, dur: 0.15, peak: 0.2, f0: 800, f1: 3000, at: 0.12 }); },
    'FREEZE.cast': (o) => { [1568, 2093, 2637].forEach((f, i) => tone({ ...o, type: 'triangle', f0: f, dur: 0.35, peak: 0.14, at: i * 0.045 })); noise({ ...o, dur: 0.4, peak: 0.12, type: 'highpass', f0: 5000, q: 0.3 }); },
    'FREEZE.break': (o) => { noise({ ...o, dur: 0.18, peak: 0.35, type: 'highpass', f0: 4000, q: 0.4 }); [3200, 4100, 2700].forEach((f, i) => tone({ ...o, type: 'sine', f0: f, f1: f * 0.9, dur: 0.08, peak: 0.12, at: i * 0.025 })); },
    'SHIELD.cast': (o) => { [262, 330, 392].forEach((f) => tone({ ...o, type: 'triangle', f0: f, f1: f * 1.5, dur: 0.4, peak: 0.1, a: 0.08 })); },
    'SHIELD.hit': (o) => { tone({ ...o, type: 'sine', f0: 880, f1: 860, dur: 0.4, peak: 0.25 }); tone({ ...o, type: 'sine', f0: 1320, f1: 1290, dur: 0.3, peak: 0.12, detune: 12 }); },
    'BOOST.cast': (o) => { tone({ ...o, type: 'sawtooth', f0: 200, f1: 1600, dur: 0.22, peak: 0.13 }); noise({ ...o, dur: 0.25, peak: 0.25, type: 'bandpass', f0: 600, f1: 5000, q: 1.5 }); },
    'WARP.cast':  (o) => { tone({ ...o, type: 'sine', f0: 1200, f1: 150, dur: 0.25, peak: 0.2 }); tone({ ...o, type: 'sine', f0: 150, f1: 1400, dur: 0.25, peak: 0.2, at: 0.2 }); noise({ ...o, dur: 0.45, peak: 0.1, type: 'bandpass', f0: 300, f1: 2400, q: 6 }); },
    'CURVE.cast': (o) => { tone({ ...o, type: 'triangle', f0: 500, f1: 900, dur: 0.18, peak: 0.15 }); tone({ ...o, type: 'triangle', f0: 900, f1: 600, dur: 0.2, peak: 0.12, at: 0.15 }); },
    'GRAB.hit':   (o) => { noise({ ...o, dur: 0.2, peak: 0.25, f0: 400, f1: 1800, q: 3 }); },
    'REVERSE.hit': (o) => { tone({ ...o, type: 'sine', f0: 110, f1: 70, dur: 0.18, peak: 0.45 }); },
    'FREEZE.hit': (o) => { tone({ ...o, type: 'sine', f0: 3136, f1: 3000, dur: 0.25, peak: 0.1 }); },
    'BOOST.hit':  (o) => { noise({ ...o, dur: 0.12, peak: 0.4, type: 'highpass', f0: 1500, q: 0.6 }); tone({ ...o, f0: 160, f1: 60, dur: 0.15, peak: 0.4 }); },
    'WARP.hit':   (o) => { tone({ ...o, type: 'sine', f0: 600, f1: 1800, dur: 0.1, peak: 0.25 }); },
    'CURVE.hit':  (o) => { [1046, 1318, 1568].forEach((f, i) => tone({ ...o, type: 'sine', f0: f, dur: 0.25, peak: 0.07, at: i * 0.03 })); },
    'wall':       (o) => { tone({ ...o, type: 'triangle', f0: 520, f1: 260, dur: 0.06, peak: 0.1 * (o.k ?? 1) }); noise({ ...o, dur: 0.04, peak: 0.08 * (o.k ?? 1), f0: 2500 }); },
    'player':     (o) => { tone({ ...o, type: 'sine', f0: 200, f1: 110, dur: 0.08, peak: 0.18 * (o.k ?? 1) }); },
    'goal':       (o) => { [262, 330, 392, 523].forEach((f, i) => tone({ ...o, type: 'triangle', f0: f, dur: 0.9, peak: 0.12, at: i * 0.06 })); noise({ ...o, dur: 0.6, peak: 0.3, type: 'lowpass', f0: 3000, f1: 200 }); tone({ ...o, f0: 90, f1: 40, dur: 0.5, peak: 0.5 }); },
    'fail':       (o) => { tone({ ...o, type: 'square', f0: 160, f1: 140, dur: 0.08, peak: 0.08 }); },
  };

  return {
    /** @param {string} name e.g. 'GRAB.cast'  @param {{pan?:number,k?:number}} [o] */
    play(name, o = {}) {
      if (!ctx || ctx.state !== 'running' || !V[name]) return;
      const now = ctx.currentTime;
      if (now - (recent.get(name) ?? -1) < 0.045) return;
      recent.set(name, now);
      V[name](o);
    },
    setVolume(v) { volume = v; if (master) master.gain.value = v; },
  };
}
