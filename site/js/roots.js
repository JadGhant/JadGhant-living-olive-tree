// Root system: main lateral roots with sinkers and side laterals, ported from
// the Olive Digital Twin (tree.js) and scaled to this tree. The roots spread
// further with every year the account has been active. A fixed set is always
// grown from the same seed and only the first ones are shown, so a new year
// adds roots without moving the old ones.
// Built by Eng. Jad Ghantous
import {
  BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute, Mesh, Vector3, MeshStandardMaterial,
} from 'three';
import { makeRng } from './rng.js';

const MAX_MAIN = 12;

function growPath(rng, start, dir, length, opt) {
  const step = opt.step;
  const n = Math.max(3, Math.ceil(length / step));
  const pts = [start.clone()];
  const d = dir.clone().normalize();
  const p = start.clone();
  for (let i = 1; i <= n; i++) {
    d.add(new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(opt.wobble));
    d.y += opt.grav;
    d.normalize();
    p.addScaledVector(d, step);
    pts.push(p.clone());
  }
  return pts;
}

function pointAt(pts, t) {
  const f = Math.min(pts.length - 1 - 1e-6, Math.max(0, t * (pts.length - 1)));
  const i = Math.floor(f);
  return pts[i].clone().lerp(pts[i + 1], f - i);
}

function tangentAt(pts, t) {
  const i = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
  return pts[i + 1].clone().sub(pts[i]).normalize();
}

function perpendicular(v, rng) {
  const a = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5);
  return a.addScaledVector(v, -a.dot(v)).normalize();
}

// Tube with a radius per point, parallel-transported frames (no twisting).
function addTube(acc, pts, radii, seg) {
  const base = acc.pos.length / 3;
  let n = new Vector3(0, 1, 0);
  const tan = new Vector3(), b = new Vector3(), dir = new Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
    tan.subVectors(c, a).normalize();
    n.addScaledVector(tan, -n.dot(tan));
    if (n.lengthSq() < 1e-8) n = new Vector3(1, 0, 0).addScaledVector(tan, -tan.x);
    n.normalize();
    b.crossVectors(tan, n);
    for (let k = 0; k <= seg; k++) {
      const th = (k / seg) * Math.PI * 2;
      dir.copy(n).multiplyScalar(Math.cos(th)).addScaledVector(b, Math.sin(th));
      const p = pts[i];
      acc.pos.push(p.x + dir.x * radii[i], p.y + dir.y * radii[i], p.z + dir.z * radii[i]);
      acc.nrm.push(dir.x, dir.y, dir.z);
      acc.uv.push(k / seg, i * 0.25);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < seg; k++) {
      const a = base + i * (seg + 1) + k, c = a + seg + 1;
      acc.idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
}

/**
 * g: growth numbers; years: how long the account has been active.
 * Returns { mesh, paths, meta } where paths run from the root crown outward and
 * meta holds the parent root index and attach parameter (for sap-flow routes).
 */
export function buildRoots(g, years, barkMap) {
  const H = g.height;
  const k = H / 5; // the twin's tree is about 5 m tall
  const R = g.trunkRadius;
  const depth = 1.45 * k;
  const reach = 0.45 + 0.55 * Math.min(1, years / 8);
  const nMain = Math.min(MAX_MAIN, 4 + Math.round(years * 1.6));
  const rng = makeRng('JadGhant/roots');
  const paths = [], meta = [];
  const acc = { pos: [], nrm: [], uv: [], idx: [] };

  for (let m = 0; m < MAX_MAIN; m++) {
    // Draw every random number even for hidden roots, so the shown ones never move.
    // Golden-angle spacing: any first few roots are spread all around the trunk.
    const az = m * 2.39996 + rng() * 0.5;
    const dip = (12 + rng() * 25) * Math.PI / 180;
    const dir = new Vector3(Math.cos(az) * Math.cos(dip), -Math.sin(dip), Math.sin(az) * Math.cos(dip));
    const len = (2.2 + rng() * 1.4) * k * reach;
    const start = new Vector3(0, -0.15 * k, 0);
    const pts = growPath(rng, start, dir, len, { step: 0.12 * k, wobble: 0.35, grav: -0.01 });
    for (const p of pts) p.y = Math.max(-depth, Math.min(-0.06 * k, p.y));
    const subs = [];
    for (let s = 0; s < 6; s++) {
      const t = 0.15 + 0.8 * rng();
      const sinker = rng() < 0.45;
      const st = pointAt(pts, t);
      const d2 = sinker
        ? new Vector3((rng() - 0.5) * 0.3, -1, (rng() - 0.5) * 0.3)
        : perpendicular(tangentAt(pts, t), rng).add(new Vector3(0, -0.4, 0));
      const l2 = (sinker ? 0.5 + rng() * 0.9 : 0.5 + rng() * 0.8) * k * reach;
      const p2 = growPath(rng, st, d2, l2, { step: 0.08 * k, wobble: 0.45, grav: sinker ? -0.05 : -0.01 });
      for (const p of p2) p.y = Math.max(-depth * 1.02, Math.min(-0.05 * k, p.y));
      subs.push({ t, pts: p2 });
    }
    if (m >= nMain) continue;
    const r0 = Math.max(0.012 * k, R * 0.55);
    addTube(acc, pts, pts.map((_, i) => r0 * Math.pow(1 - i / pts.length, 1.6) + 0.006 * k), 8);
    const mainIdx = paths.length;
    paths.push(pts); meta.push({ parent: -1, tAttach: 0 });
    for (const s of subs) {
      addTube(acc, s.pts, s.pts.map((_, i) => 0.02 * k * (1 - i / s.pts.length) + 0.003 * k), 5);
      paths.push(s.pts); meta.push({ parent: mainIdx, tAttach: s.t });
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(acc.pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(acc.nrm, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(acc.uv, 2));
  geo.setIndex(new Uint32BufferAttribute(acc.idx, 1));
  const mat = new MeshStandardMaterial({ color: 0x9a8268, map: barkMap || null, roughness: 0.95, metalness: 0 });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, paths, meta };
}
