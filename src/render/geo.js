// Small geometry kit for the stylized scene: smooth lathe shapes, world-UV boxes, rings, and
// merging of many static parts into one mesh per material (one draw call each).
// Geometry is a plain object { p: positions[], n: normals[], uv: uvs[], i: indices[] }.
import * as pc from 'playcanvas';

const TAU = Math.PI * 2;
export const empty = () => ({ p: [], n: [], uv: [], i: [] });

export function fromPc(g) {
  return { p: [...g.positions], n: [...g.normals], uv: g.uvs ? [...g.uvs] : new Array((g.positions.length / 3) * 2).fill(0), i: [...g.indices] };
}
export const sphere = (r = 0.5, seg = 24) => fromPc(new pc.SphereGeometry({ radius: r, latitudeBands: Math.max(8, seg >> 1), longitudeBands: seg }));
export const torus = (R, tube, { arc = 360, seg = 32, sides = 10 } = {}) => fromPc(new pc.TorusGeometry({ ringRadius: R, tubeRadius: tube, sectorAngle: arc, segments: seg, sides }));
export const capsule = (r, h, seg = 16) => fromPc(new pc.CapsuleGeometry({ radius: r, height: h, sides: seg, heightSegments: 1 }));

/**
 * Surface of revolution around +y. profile: [[radius, y], ...] from bottom to top. Repeat a point
 * to get a hard edge. arc / start in radians (an open arc makes capes and hoods).
 */
export function lathe(profile, { seg = 24, arc = TAU, start = 0, uvScale = 1, cap = false } = {}) {
  const g = empty();
  const m = profile.length;
  // 2D normals of the profile (outward), averaged between neighbouring segments unless repeated
  const nrm = profile.map((q, k) => {
    const a = profile[Math.max(0, k - 1)], b = profile[Math.min(m - 1, k + 1)];
    let dr = b[0] - a[0], dy = b[1] - a[1];
    if (k > 0 && k < m - 1 && (q[0] === profile[k - 1][0] && q[1] === profile[k - 1][1])) { dr = b[0] - q[0]; dy = b[1] - q[1]; }
    if (k > 0 && k < m - 1 && (q[0] === profile[k + 1][0] && q[1] === profile[k + 1][1])) { dr = q[0] - a[0]; dy = q[1] - a[1]; }
    const l = Math.hypot(dr, dy) || 1;
    return [dy / l, -dr / l];
  });
  let acc = 0; const vs = [0];
  for (let k = 1; k < m; k++) { acc += Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]); vs.push(acc); }
  const full = Math.abs(arc - TAU) < 1e-6;
  const cols = seg + 1;
  for (let s = 0; s < cols; s++) {
    const a = start + (s / seg) * arc, c = Math.cos(a), sn = Math.sin(a);
    for (let k = 0; k < m; k++) {
      const [r, y] = profile[k];
      g.p.push(r * c, y, -r * sn);
      g.n.push(nrm[k][0] * c, nrm[k][1], -nrm[k][0] * sn);
      g.uv.push((s / seg) * (full ? 1 : arc / TAU) * uvScale * 4, vs[k] * uvScale);
    }
  }
  for (let s = 0; s < seg; s++) for (let k = 0; k < m - 1; k++) {
    const a = s * m + k, b = (s + 1) * m + k;
    g.i.push(a, b, a + 1, b, b + 1, a + 1);
  }
  if (cap) { // flat top cap at the last profile point
    const [r, y] = profile[m - 1], c0 = g.p.length / 3;
    g.p.push(0, y, 0); g.n.push(0, 1, 0); g.uv.push(0.5, 0.5);
    for (let s = 0; s <= seg; s++) { const a = start + (s / seg) * arc; g.p.push(r * Math.cos(a), y, -r * Math.sin(a)); g.n.push(0, 1, 0); g.uv.push(0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2); }
    for (let s = 0; s < seg; s++) g.i.push(c0, c0 + 1 + s, c0 + 2 + s);
  }
  return g;
}

/** Box centred on the origin with UVs in world units / uvScale (textures keep their size). */
export function box(w, h, d, uvScale = 1) {
  const g = empty();
  const x = w / 2, y = h / 2, z = d / 2;
  const faces = [
    [[1, 0, 0], [[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]], d, h],
    [[-1, 0, 0], [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]], d, h],
    [[0, 1, 0], [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]], w, d],
    [[0, -1, 0], [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]], w, d],
    [[0, 0, 1], [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], w, h],
    [[0, 0, -1], [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]], w, h],
  ];
  for (const [nv, vs, U, V] of faces) {
    const b = g.p.length / 3;
    vs.forEach((v, k) => { g.p.push(...v); g.n.push(...nv); g.uv.push(((k === 1 || k === 2) ? U : 0) / uvScale, (k >= 2 ? V : 0) / uvScale); });
    g.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return g;
}

/** Flat ring (annulus) on the XZ plane, facing up. */
export function ring(r0, r1, { seg = 64, arc = TAU, start = 0 } = {}) {
  const g = empty();
  for (let s = 0; s <= seg; s++) {
    const a = start + (s / seg) * arc, c = Math.cos(a), sn = Math.sin(a);
    g.p.push(r0 * c, 0, -r0 * sn, r1 * c, 0, -r1 * sn);
    g.n.push(0, 1, 0, 0, 1, 0);
    g.uv.push(s / seg, 0, s / seg, 1);
  }
  for (let s = 0; s < seg; s++) { const a = s * 2; g.i.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  return g;
}

/** Convex polygon on XZ (sim points {x,y}), facing up, with world-space UVs. */
export function poly(pts, uvScale = 1, y = 0) {
  const g = empty();
  for (const q of pts) { g.p.push(q.x, y, q.y); g.n.push(0, 1, 0); g.uv.push(q.x / uvScale, q.y / uvScale); }
  let area = 0;
  for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; area += a.x * b.y - b.x * a.y; }
  for (let k = 1; k < pts.length - 1; k++) area > 0 ? g.i.push(0, k + 1, k) : g.i.push(0, k, k + 1);
  return g;
}

/** Vertical quad in the XY plane (facing +z), centred at the origin. */
export function quad(w, h) {
  return { p: [-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0], n: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 1, 1, 0, 1], i: [0, 1, 2, 0, 2, 3] };
}

/** Faceted copy (one normal per triangle) for crystals and cut stone. */
export function faceted(g) {
  const o = empty();
  const P = (k) => [g.p[k * 3], g.p[k * 3 + 1], g.p[k * 3 + 2]];
  for (let t = 0; t < g.i.length; t += 3) {
    const a = P(g.i[t]), b = P(g.i[t + 1]), c = P(g.i[t + 2]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
    const b0 = o.p.length / 3;
    for (const [q, k] of [[a, g.i[t]], [b, g.i[t + 1]], [c, g.i[t + 2]]]) { o.p.push(...q); o.n.push(...n); o.uv.push(g.uv[k * 2], g.uv[k * 2 + 1]); }
    o.i.push(b0, b0 + 1, b0 + 2);
  }
  return o;
}

const _m = new pc.Mat4(), _q = new pc.Quat(), _v = new pc.Vec3(), _s = new pc.Vec3(), _n = new pc.Mat3();
/** Copy of g moved by position / euler degrees / scale (number or [x,y,z]). */
export function xf(g, pos = [0, 0, 0], rot = [0, 0, 0], scl = 1) {
  const s = Array.isArray(scl) ? scl : [scl, scl, scl];
  _q.setFromEulerAngles(rot[0], rot[1], rot[2]);
  _m.setTRS(_v.set(pos[0], pos[1], pos[2]), _q, _s.set(s[0], s[1], s[2]));
  return xfm(g, _m);
}
export function xfm(g, mat) {
  const o = { p: new Array(g.p.length), n: new Array(g.n.length), uv: g.uv.slice(), i: g.i.slice() };
  const inv = new pc.Mat4().copy(mat).invert().transpose();
  const d = mat.data, e = inv.data;
  for (let k = 0; k < g.p.length; k += 3) {
    const x = g.p[k], y = g.p[k + 1], z = g.p[k + 2];
    o.p[k] = d[0] * x + d[4] * y + d[8] * z + d[12];
    o.p[k + 1] = d[1] * x + d[5] * y + d[9] * z + d[13];
    o.p[k + 2] = d[2] * x + d[6] * y + d[10] * z + d[14];
    const a = g.n[k], b = g.n[k + 1], c = g.n[k + 2];
    let nx = e[0] * a + e[4] * b + e[8] * c, ny = e[1] * a + e[5] * b + e[9] * c, nz = e[2] * a + e[6] * b + e[10] * c;
    const l = Math.hypot(nx, ny, nz) || 1;
    o.n[k] = nx / l; o.n[k + 1] = ny / l; o.n[k + 2] = nz / l;
  }
  void _n;
  return o;
}

export function merge(list) {
  const o = empty();
  for (const g of list) {
    if (!g) continue;
    const b = o.p.length / 3;
    for (const x of g.p) o.p.push(x);
    for (const x of g.n) o.n.push(x);
    for (const x of g.uv) o.uv.push(x);
    for (const x of g.i) o.i.push(x + b);
  }
  return o;
}

export function toMesh(device, g) {
  const mesh = new pc.Mesh(device);
  mesh.setPositions(g.p);
  mesh.setNormals(g.n);
  mesh.setUvs(0, g.uv);
  mesh.setIndices(g.p.length / 3 > 65535 ? new Uint32Array(g.i) : new Uint16Array(g.i));
  mesh.update();
  return mesh;
}

/**
 * Collects static parts by material and builds one render entity per material under parent.
 * add(geometry, material, castShadows=true).
 */
export function batcher(device, parent, name = 'Batch') {
  const buckets = new Map();
  return {
    add(g, mat, shadows = true) {
      const key = mat;
      if (!buckets.has(key)) buckets.set(key, { list: [], shadows });
      const b = buckets.get(key); b.list.push(g); b.shadows = b.shadows && shadows;
    },
    build() {
      const out = [];
      for (const [mat, b] of buckets) {
        const e = new pc.Entity(name);
        e.addComponent('render', { meshInstances: [new pc.MeshInstance(toMesh(device, merge(b.list)), mat)], castShadows: b.shadows, receiveShadows: true });
        parent.addChild(e);
        out.push(e);
      }
      buckets.clear();
      return out;
    },
  };
}

/** Render entity from a single geometry. */
export function meshEntity(device, parent, g, mat, name = 'Mesh', { shadows = true, receive = true } = {}) {
  const e = new pc.Entity(name);
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(toMesh(device, g), mat)], castShadows: shadows, receiveShadows: receive });
  parent.addChild(e);
  return e;
}
