// Spell / impact visual effects. Purely cosmetic: reads positions handed in by the scene,
// never touches simulation state. Every visual comes from a fixed pool created up front,
// so a busy 4-player moment recycles objects instead of allocating (no leaks, steady frame).
import * as pc from 'playcanvas';

// Element palettes (caster's element tints a spell; the spell's *shape* never changes).
export const ELEMENTS = {
  FIRE:   { main: '#FF6A2B', accent: '#FFC24A', extra: 'ember' },
  ICE:    { main: '#7FD3FF', accent: '#FFFFFF', extra: 'frost' },
  STORM:  { main: '#4D8DFF', accent: '#FFE14D', extra: 'spark' },
  SHADOW: { main: '#A66BFF', accent: '#2A1840', extra: 'wisp' },
  LIGHT:  { main: '#FFD86B', accent: '#FFFFFF', extra: 'glint' },
  NATURE: { main: '#6FD36F', accent: '#C8F27A', extra: 'leaf' },
};
export const ORB_TINT = '#E040FB';

const FADE = [1, 0.62, 0.36, 0.16];          // brightness / opacity buckets for fading
const SIZE = 2.4;
const TILT = 36; // deg: ring normal pointing at the arena camera // particle size multiplier tuned for the high arena camera
const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
/** How many particles to emit this frame for `perSecond`, independent of frame rate. */
export const rate = (perSecond, dt) => Math.floor(perSecond * dt + Math.random());

export function createVFX(app, root) {
  // ---------- materials (cached; additive glow or soft alpha)
  const mats = new Map();
  function glow(hex, bucket = 0, intensity = 2) {
    const key = `g${hex}${bucket}${intensity}`;
    if (!mats.has(key)) {
      const m = new pc.StandardMaterial();
      m.diffuse = new pc.Color(0, 0, 0);
      m.emissive = new pc.Color().fromString(hex);
      m.emissiveIntensity = intensity * FADE[bucket];
      m.useLighting = false;
      m.blendType = pc.BLEND_ADDITIVE;
      m.depthWrite = false;
      m.update();
      mats.set(key, m);
    }
    return mats.get(key);
  }
  function soft(hex, bucket = 0, opacity = 0.85) {
    const key = `s${hex}${bucket}${opacity}`;
    if (!mats.has(key)) {
      const m = new pc.StandardMaterial();
      m.diffuse = new pc.Color().fromString(hex);
      m.emissive = new pc.Color().fromString(hex);
      m.emissiveIntensity = 0.35;
      m.opacity = opacity * FADE[bucket];
      m.blendType = pc.BLEND_NORMAL;
      m.depthWrite = false;
      m.update();
      mats.set(key, m);
    }
    return mats.get(key);
  }
  const bucketOf = (t) => Math.min(FADE.length - 1, Math.floor(t * FADE.length)); // t: 0 → 1 age

  const holder = new pc.Entity('VFX');
  root.addChild(holder);
  const setMat = (e, m) => { for (const mi of e.render.meshInstances) mi.material = m; };
  // thin unit ring (radius 1 m) for shockwaves, circles, portals and bands
  const ringMesh = pc.Mesh.fromGeometry(app.graphicsDevice, new pc.TorusGeometry({ tubeRadius: 0.05, ringRadius: 1, segments: 56, sides: 6 }));
  function mesh(type, name) {
    const e = new pc.Entity(name);
    if (type === 'ring') e.addComponent('render', { meshInstances: [new pc.MeshInstance(ringMesh, glow('#FFFFFF'))], castShadows: false, receiveShadows: false });
    else e.addComponent('render', { type, castShadows: false, receiveShadows: false });
    e.enabled = false;
    holder.addChild(e);
    return e;
  }

  // ---------- particles
  // kinds: spark (stretched along velocity), mote (round), shard (cone), leaf/wisp (soft alpha)
  const KIND = {
    spark: { type: 'box', count: 180, blend: 'glow' },
    mote:  { type: 'sphere', count: 220, blend: 'glow' },
    shard: { type: 'cone', count: 70, blend: 'glow' },
    leaf:  { type: 'sphere', count: 50, blend: 'soft' },
    wisp:  { type: 'sphere', count: 60, blend: 'soft' },
  };
  const parts = {};
  for (const [k, d] of Object.entries(KIND)) {
    parts[k] = Array.from({ length: d.count }, (_, i) => ({ e: mesh(d.type, `${k}${i}`), on: false, born: 0 }));
  }
  let clock = 0;
  function take(kind) {
    const pool = parts[kind];
    let best = pool[0];
    for (const p of pool) { if (!p.on) { best = p; break; } if (p.born < best.born) best = p; } // recycle oldest
    best.on = true; best.born = clock;
    best.e.enabled = true;
    return best;
  }
  /**
   * @param {string} kind
   * @param {object} o  pos [x,y,z], vel [x,y,z], life, size, size1, color, grav, drag, spin
   */
  function emit(kind, o) {
    const p = take(kind);
    p.kind = kind;
    p.pos = new pc.Vec3(...o.pos); p.vel = new pc.Vec3(...(o.vel ?? [0, 0, 0]));
    p.age = 0; p.life = o.life ?? 0.5; p.size = o.size ?? 0.12; p.size1 = o.size1 ?? 0;
    p.color = o.color ?? '#FFFFFF'; p.grav = o.grav ?? 0; p.drag = o.drag ?? 2; p.spin = o.spin ?? 0;
    p.rot = rnd(0, 360); p.intensity = o.intensity ?? 2; p.bucket = -1;
    p.flat = o.flat ?? false;
    return p;
  }
  const tmp = new pc.Vec3();
  function updateParticles(dt) {
    for (const [kind, pool] of Object.entries(parts)) {
      const blend = KIND[kind].blend;
      for (const p of pool) {
        if (!p.on) continue;
        p.age += dt;
        const t = p.age / p.life;
        if (t >= 1) { p.on = false; p.e.enabled = false; continue; }
        p.vel.y += p.grav * dt;
        p.vel.mulScalar(Math.exp(-p.drag * dt));
        p.pos.add(tmp.copy(p.vel).mulScalar(dt));
        p.e.setLocalPosition(p.pos);
        const b = bucketOf(t);
        if (b !== p.bucket) { p.bucket = b; setMat(p.e, blend === 'glow' ? glow(p.color, b, p.intensity) : soft(p.color, b)); }
        const s = lerp(p.size, p.size1, t) * SIZE;
        if (kind === 'spark') {
          const sp = p.vel.length();
          if (sp > 0.05) p.e.lookAt(tmp.copy(p.pos).add(p.vel));
          p.e.setLocalScale(s * 0.5, s * 0.5, s + sp * 0.035);
        } else if (kind === 'shard') {
          p.rot += p.spin * dt;
          p.e.setLocalEulerAngles(p.rot, p.rot * 0.7, 90);
          p.e.setLocalScale(s * 0.6, s * 1.6, s * 0.6);
        } else if (kind === 'leaf') {
          p.rot += p.spin * dt;
          p.e.setLocalEulerAngles(p.rot, p.rot * 1.3, p.rot * 0.4);
          p.e.setLocalScale(s, s * 0.12, s * 0.5);
        } else {
          p.e.setLocalScale(s, s, s);
        }
      }
    }
  }

  // Element extras: the secondary particle that tells you who cast it.
  function extra(el, pos, n, spread = 1) {
    const E = ELEMENTS[el];
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2), r = rnd(0.5, 1.6) * spread;
      const p = [pos[0] + rnd(-0.15, 0.15), pos[1], pos[2] + rnd(-0.15, 0.15)];
      switch (E.extra) {
        case 'ember':
          emit('mote', { pos: p, vel: [Math.cos(a) * r, rnd(1.5, 3.5), Math.sin(a) * r], life: rnd(0.5, 0.9), size: 0.09, color: i % 3 ? '#FF8A3C' : '#FFD27A', grav: 1.2, drag: 1.5 });
          if (i % 2) emit('wisp', { pos: p, vel: [Math.cos(a) * r * 0.5, rnd(1, 2), Math.sin(a) * r * 0.5], life: rnd(0.7, 1.1), size: 0.07, color: '#3A3333', grav: 0.6, drag: 1.5 }); // ash
          break;
        case 'frost':
          emit('shard', { pos: p, vel: [Math.cos(a) * r * 1.5, rnd(0.5, 2), Math.sin(a) * r * 1.5], life: rnd(0.4, 0.7), size: 0.1, color: i % 2 ? '#FFFFFF' : '#A8E6FF', grav: -6, drag: 2, spin: 400 });
          break;
        case 'spark':
          emit('spark', { pos: p, vel: [Math.cos(a) * r * 6, rnd(0, 4), Math.sin(a) * r * 6], life: rnd(0.15, 0.3), size: 0.1, color: i % 2 ? '#FFE14D' : '#9EC2FF', drag: 6, intensity: 3 });
          break;
        case 'wisp':
          emit('wisp', { pos: p, vel: [Math.cos(a) * r * 0.8, rnd(0.6, 1.6), Math.sin(a) * r * 0.8], life: rnd(0.6, 1.0), size: rnd(0.15, 0.28), size1: 0.4, color: '#1E1230', drag: 2.5 });
          break;
        case 'glint':
          emit('spark', { pos: p, vel: [Math.cos(a) * r * 3, rnd(1, 3), Math.sin(a) * r * 3], life: rnd(0.35, 0.6), size: 0.12, color: i % 2 ? '#FFFFFF' : '#FFE8A0', drag: 3, intensity: 3 });
          break;
        case 'leaf':
          emit('leaf', { pos: p, vel: [Math.cos(a) * r * 1.4, rnd(1, 2.5), Math.sin(a) * r * 1.4], life: rnd(0.8, 1.2), size: 0.22, color: i % 2 ? '#5FB84E' : '#9AD45A', grav: -3, drag: 2, spin: rnd(-300, 300) });
          break;
      }
    }
  }

  function burst(pos, color, n, speed, { up = 1.5, life = 0.35, size = 0.12, kind = 'spark', flat = false } = {}) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2), s = speed * rnd(0.5, 1);
      emit(kind, { pos, vel: [Math.cos(a) * s, flat ? rnd(0, up * 0.3) : rnd(0, up * s * 0.3), Math.sin(a) * s], life: life * rnd(0.7, 1.2), size, color, drag: 4, intensity: 2.5 });
    }
  }

  // ---------- shaped effects (each pooled, each with its own update)
  const fx = [];
  function pool(n, make) {
    const items = Array.from({ length: n }, make);
    return () => { const it = items.find((x) => !x.on) ?? items.reduce((a, b) => (a.t0 < b.t0 ? a : b)); it.on = true; it.t0 = clock; return it; };
  }
  // ring shockwave (flat torus that grows and dims)
  const takeRing = pool(16, (_, i) => ({ e: mesh('ring', 'Ring' + i) }));
  function ring(pos, color, { r0 = 0.3, r1 = 2.4, life = 0.35, y = 0.25, thick = 0.12, tilt = 0 } = {}) {
    const it = takeRing();
    Object.assign(it, { pos, color, r0, r1, life, y, thick, tilt, age: 0, b: -1 });
    it.e.enabled = true;
    fx.push({ it, update(dt) {
      it.age += dt; const t = it.age / it.life;
      if (t >= 1) { it.e.enabled = false; it.on = false; return false; }
      const r = lerp(it.r0, it.r1, 1 - (1 - t) * (1 - t));
      it.e.setLocalPosition(it.pos[0], it.y, it.pos[2]);
      it.e.setLocalEulerAngles(it.tilt, 0, 0);
      it.e.setLocalScale(r, (it.thick / 0.1) * (1 - t * 0.6), r);
      const b = bucketOf(t); if (b !== it.b) { it.b = b; setMat(it.e, glow(it.color, b, 2.4)); }
      return true;
    } });
  }

  // magic circle (REVERSE): two counter-rotating rings + 6 rune ticks, flat under/around the orb
  const takeCircle = pool(4, (_, i) => {
    const g = new pc.Entity('Circle' + i); holder.addChild(g); g.enabled = false;
    const outer = mesh('ring', 'outer'), inner = mesh('ring', 'inner');
    g.addChild(outer); g.addChild(inner); outer.enabled = inner.enabled = true;
    const runes = Array.from({ length: 6 }, (_, k) => { const r = mesh('box', 'rune' + k); r.enabled = true; inner.addChild(r); return r; });
    return { g, outer, inner, runes };
  });
  function magicCircle(getPos, el, life = 0.55) {
    const it = takeCircle(), E = ELEMENTS[el];
    it.g.enabled = true; let age = 0, b = -1;
    it.runes.forEach((r, k) => { const a = k / 6 * Math.PI * 2; r.setLocalPosition(Math.cos(a) * 1.25, 0, Math.sin(a) * 1.25); r.setLocalEulerAngles(0, -a * 180 / Math.PI, 0); r.setLocalScale(0.08, 0.04, 0.5); });
    fx.push({ update(dt) {
      age += dt; const t = age / life;
      if (t >= 1) { it.g.enabled = false; it.on = false; return false; }
      const p = getPos(); const s = t < 0.2 ? t / 0.2 : 1;
      it.g.setLocalPosition(p[0], 0.06, p[2]);
      it.outer.setLocalScale(1.7 * s, 1, 1.7 * s); it.inner.setLocalScale(1.05 * s, 1, 1.05 * s);
      it.outer.setLocalEulerAngles(0, age * 240, 0); it.inner.setLocalEulerAngles(0, -age * 420, 0);
      const nb = bucketOf(t * t); if (nb !== b) { b = nb; setMat(it.outer, glow(E.main, b, 2.2)); setMat(it.inner, glow(E.accent === '#2A1840' ? E.main : E.accent, b, 2)); for (const r of it.runes) setMat(r, glow(E.main, b, 2.6)); }
      return true;
    } });
  }

  // beam between two moving points (BLAST bolt, GRAB tether)
  const takeBeam = pool(8, (_, i) => ({ e: mesh('cylinder', 'Beam' + i) }));
  const up = new pc.Vec3(0, 1, 0), dirV = new pc.Vec3(), q = new pc.Quat();
  function beam(getA, getB, color, { life = 0.15, width = 0.12, wobble = 0 } = {}) {
    const it = takeBeam(); it.e.enabled = true; let age = 0, b = -1;
    fx.push({ update(dt) {
      age += dt; const t = age / life;
      if (t >= 1) { it.e.enabled = false; it.on = false; return false; }
      const a = getA(), c = getB();
      dirV.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const L = dirV.length(); if (L < 1e-3) return true;
      dirV.mulScalar(1 / L);
      q.setFromDirections(up, dirV);
      it.e.setLocalRotation(q);
      it.e.setLocalPosition((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2);
      const w = width * (1 - t * 0.7) * (1 + Math.sin(age * 60) * wobble);
      it.e.setLocalScale(w, L, w);
      const nb = bucketOf(t); if (nb !== b) { b = nb; setMat(it.e, glow(color, b, 3)); }
      return true;
    } });
  }

  // vertical portal (WARP): ring standing up + swirling motes
  const takePortal = pool(4, (_, i) => {
    const g = new pc.Entity('Portal' + i); holder.addChild(g); g.enabled = false;
    const rim = mesh('ring', 'rim'), core = mesh('cylinder', 'core'); rim.enabled = core.enabled = true;
    g.addChild(rim); g.addChild(core);
    return { g, rim, core };
  });
  function portal(pos, el, { life = 0.6, opening = true } = {}) {
    const it = takePortal(), E = ELEMENTS[el];
    it.g.enabled = true; let age = 0, b = -1;
    it.g.setLocalPosition(pos[0], 0.9, pos[2]);
    it.g.setLocalEulerAngles(TILT, 0, 0); // face the high camera so the opening reads from above
    const sinT = Math.sin(TILT * Math.PI / 180), cosT = Math.cos(TILT * Math.PI / 180);
    fx.push({ update(dt) {
      age += dt; const t = age / life;
      if (t >= 1) { it.g.enabled = false; it.on = false; return false; }
      const open = Math.sin(Math.min(1, t) * Math.PI); // grow then close
      it.rim.setLocalEulerAngles(0, age * 300, 0);
      it.rim.setLocalScale(0.95 * open, 2.4, 0.95 * open);
      it.core.setLocalEulerAngles(0, -age * 200, 0);
      it.core.setLocalScale(1.8 * open, 0.02, 1.8 * open);
      const nb = bucketOf(t * t); if (nb !== b) { b = nb; setMat(it.rim, glow(E.main, b, 3)); setMat(it.core, soft('#120A24', b, 0.8)); }
      for (let n = rate(45, dt); n > 0; n--) { // motes spiralling into (departure) or out of (arrival) the portal plane
        const a = rnd(0, Math.PI * 2), R = 0.95 * open, s = opening ? -2.5 : 2.5;
        const lx = Math.cos(a), lz = Math.sin(a);
        const p0 = [pos[0] + lx * R, 0.9 - lz * R * sinT, pos[2] + lz * R * cosT];
        emit('mote', { pos: p0, vel: [lx * s, -lz * s * sinT, lz * s * cosT], life: 0.3, size: 0.08, color: E.accent === '#2A1840' ? E.main : E.accent, drag: 1 });
      }
      return true;
    } });
  }

  // orbit band (CURVE): two tilted rings spinning around the orb while the curve lasts
  const takeBand = pool(2, (_, i) => {
    const g = new pc.Entity('Band' + i); holder.addChild(g); g.enabled = false;
    const a = mesh('ring', 'a'), c = mesh('ring', 'b'); a.enabled = c.enabled = true; g.addChild(a); g.addChild(c);
    return { g, a, c };
  });
  function band(getPos, isAlive, el) {
    const it = takeBand(), E = ELEMENTS[el];
    it.g.enabled = true; let age = 0;
    setMat(it.a, glow(E.main, 0, 2.4)); setMat(it.c, glow(E.accent === '#2A1840' ? E.main : E.accent, 1, 2.4));
    fx.push({ update(dt) {
      age += dt;
      if (!isAlive() || age > 3) { it.g.enabled = false; it.on = false; return false; }
      const p = getPos(); it.g.setLocalPosition(p[0], p[1], p[2]);
      it.a.setLocalEulerAngles(65, age * 520, 0); it.c.setLocalEulerAngles(-65, -age * 460, 0);
      const s = Math.min(1, age / 0.12);
      it.a.setLocalScale(0.6 * s, 1.4, 0.6 * s); it.c.setLocalScale(0.52 * s, 1.4, 0.52 * s);
      return true;
    } });
  }

  // ice shell (FREEZE): cones around the orb while frozen, shatters on release
  const takeShell = pool(2, (_, i) => {
    const g = new pc.Entity('Shell' + i); holder.addChild(g); g.enabled = false;
    const spikes = Array.from({ length: 10 }, (_, k) => { const s = mesh('cone', 'ice' + k); s.enabled = true; g.addChild(s); return s; });
    return { g, spikes, dirs: spikes.map(() => new pc.Vec3()) };
  });
  let shell = null;
  function iceShell(getPos, el) {
    const it = takeShell(), E = ELEMENTS[el];
    it.g.enabled = true; it.el = el; let age = 0;
    it.spikes.forEach((s, k) => {
      const yaw = k * 137.5, pitch = (k % 3 - 1) * 30 - 15; // spread around, biased upward (visible from above)
      s.setLocalEulerAngles(pitch + 90, yaw, 0);
      const d = new pc.Vec3(); s.getLocalRotation().transformVector(pc.Vec3.UP, d); it.dirs[k] = d;
      setMat(s, k % 2 ? glow(E.main, 1, 1.6) : soft('#E8F8FF', 0, 0.7));
    });
    shell = it;
    fx.push({ update(dt) {
      age += dt;
      if (shell !== it) { it.g.enabled = false; it.on = false; return false; }
      const p = getPos(); const s = Math.min(1, age / 0.1);
      it.g.setLocalPosition(p[0], p[1], p[2]);
      it.spikes.forEach((sp, k) => { const d = it.dirs[k], R = 0.62 * s, L = (k % 3 ? 0.55 : 0.75) * s; sp.setLocalPosition(d.x * R, d.y * R, d.z * R); sp.setLocalScale(0.26 * s, L, 0.26 * s); });
      for (let n = rate(14, dt); n > 0; n--) emit('mote', { pos: [p[0] + rnd(-0.6, 0.6), p[1] + rnd(-0.2, 0.5), p[2] + rnd(-0.6, 0.6)], vel: [0, -0.3, 0], life: 0.6, size: 0.05, color: '#FFFFFF', drag: 1 });
      return true;
    } });
  }
  function shatter(pos) {
    if (!shell) return;
    const E = ELEMENTS[shell.el];
    for (let k = 0; k < 14; k++) {
      const a = rnd(0, Math.PI * 2), s = rnd(3, 6);
      emit('shard', { pos, vel: [Math.cos(a) * s, rnd(1, 4), Math.sin(a) * s], life: rnd(0.35, 0.6), size: 0.13, color: k % 2 ? '#FFFFFF' : E.main, grav: -12, drag: 1.5, spin: rnd(300, 700) });
    }
    burst(pos, '#E8F8FF', 10, 4, { kind: 'mote', size: 0.07, life: 0.4 });
    ring(pos, '#CFF2FF', { r1: 1.8, life: 0.25, y: pos[1] });
    shell = null;
  }

  // ---------- flash lights (pooled point lights for impact glow)
  const lights = Array.from({ length: 4 }, (_, i) => {
    const e = new pc.Entity('Flash' + i);
    e.addComponent('light', { type: 'omni', range: 5, intensity: 0, castShadows: false });
    e.enabled = false; holder.addChild(e);
    return { e, t: 0, life: 0.15, peak: 2 };
  });
  function flash(pos, color, peak = 2.5, life = 0.15, range = 5) {
    const l = lights.reduce((a, b) => (a.t < b.t ? a : b));
    l.t = life; l.life = life; l.peak = peak;
    l.e.enabled = true; l.e.light.color = new pc.Color().fromString(color); l.e.light.range = range;
    l.e.setLocalPosition(pos[0], pos[1] + 0.6, pos[2]);
  }
  function updateLights(dt) {
    for (const l of lights) {
      if (l.t <= 0) continue;
      l.t -= dt;
      if (l.t <= 0) { l.e.enabled = false; continue; }
      l.e.light.intensity = l.peak * (l.t / l.life);
    }
  }

  return {
    ELEMENTS, emit, extra, burst, ring, magicCircle, beam, portal, band, iceShell, shatter, flash, glow, soft,
    get shellActive() { return !!shell; },
    update(dt) {
      clock += dt;
      updateParticles(dt);
      for (let i = fx.length - 1; i >= 0; i--) if (!fx[i].update(dt)) fx.splice(i, 1);
      updateLights(dt);
    },
    stats() {
      let n = 0; for (const pool of Object.values(parts)) for (const p of pool) if (p.on) n++;
      return { particles: n, shaped: fx.length };
    },
  };
}
