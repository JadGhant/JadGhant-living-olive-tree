// Sap flow: glowing particles travel from the root tips up the trunk and the
// branch chain into the leafy shoots (xylem), and from shoots into the olives
// (phloem). Routes and the particle animation are ported from the Olive
// Digital Twin (tree.js buildFlowRoutes, app.js flowStep). Here the number of
// particles follows the last 30 days of contributions and their speed follows
// the tree's health.
// Built by Eng. Jad Ghantous
import {
  BufferGeometry, BufferAttribute, DynamicDrawUsage, Points, PointsMaterial, CanvasTexture, SRGBColorSpace,
  Color, AdditiveBlending, Group,
} from 'three';
import { makeRng } from './rng.js';

const FN = 1400; // xylem particles
const PHN = 360; // phloem particles
const M = 72; // samples per route

// Resample a polyline to M points of even arc-length spacing.
function resample(line, n) {
  const cum0 = [0];
  for (let i = 1; i < line.length; i++) cum0.push(cum0[i - 1] + line[i].distanceTo(line[i - 1]));
  const len = cum0[cum0.length - 1];
  const pts = new Float32Array(n * 3);
  let k = 0;
  for (let m = 0; m < n; m++) {
    const s = (m / (n - 1)) * len;
    while (k < line.length - 2 && cum0[k + 1] < s) k++;
    const seg = cum0[k + 1] - cum0[k];
    const u = seg > 1e-9 ? (s - cum0[k]) / seg : 0;
    pts[m * 3] = line[k].x + (line[k + 1].x - line[k].x) * u;
    pts[m * 3 + 1] = line[k].y + (line[k + 1].y - line[k].y) * u;
    pts[m * 3 + 2] = line[k].z + (line[k + 1].z - line[k].z) * u;
  }
  return { pts, len: Math.max(len, 1e-3), M: n };
}

function nearestIndex(pts, p) {
  let best = Infinity, bi = 0;
  for (let i = 0; i < pts.length; i++) {
    const d = pts[i].distanceToSquared(p);
    if (d < best) { best = d; bi = i; }
  }
  return bi;
}

function buildRoutes(skel, roots, rng) {
  const B = skel.branches;
  const parent = new Map();
  for (const b of B) for (const c of b.children) parent.set(c, b);
  const tips = B.filter((b) => b.kind !== 'trunk' && b.children.length === 0);
  const trunk = B.find((b) => b.kind === 'trunk');
  // A whole-tree model adds its own twigs as tips, each with a path inside the wood.
  for (const t of skel.sapTips || []) { parent.set(t, trunk); tips.push(t); }

  const rp = roots.paths, rm = roots.meta;
  const rl = rp.map((p) => { let l = 0; for (let i = 1; i < p.length; i++) l += p[i].distanceTo(p[i - 1]); return l; });
  const rsum = rl.reduce((a, b) => a + b, 0);
  const pickRoot = () => { let u = rng() * rsum; for (let i = 0; i < rl.length; i++) { u -= rl[i]; if (u <= 0) return i; } return rl.length - 1; };

  const xylem = [];
  const nRoutes = 420;
  for (let n = 0; n < nRoutes; n++) {
    const line = [];
    // Root part: tip to crown, through the parent root for side roots.
    if (rp.length) {
      const r = pickRoot();
      for (const p of [...rp[r]].reverse()) line.push(p);
      if (rm[r].parent >= 0) {
        const par = rp[rm[r].parent];
        const kAt = Math.round(rm[r].tAttach * (par.length - 1));
        for (let i = kAt; i >= 0; i--) line.push(par[i]);
      }
    }
    // Shoot chain: trunk ... tip, each branch up to where the next one leaves it.
    const tip = tips.length ? tips[Math.floor(rng() * tips.length)] : trunk;
    const chain = [];
    for (let b = tip; b; b = parent.get(b)) chain.push(b);
    chain.reverse();
    for (let c = 0; c < chain.length; c++) {
      const b = chain[c];
      // On the Ancestor the sap rises in the living bark to the stub that feeds the next limb.
      if (b.kind === 'trunk' && chain[c + 1] && chain[c + 1].sapPath) { for (const p of chain[c + 1].sapPath) line.push(p); continue; }
      const end = c + 1 < chain.length ? nearestIndex(b.pts, chain[c + 1].pts[0]) : b.pts.length - 1;
      for (let i = 0; i <= Math.max(1, end); i++) line.push(b.pts[i]);
    }
    if (line.length >= 2) xylem.push(resample(line, M));
  }

  const phloem = [];
  for (const o of skel.olives.slice(0, 450)) {
    if (!o.from) continue;
    phloem.push(resample([o.from, o.from.clone().lerp(o.pos, 0.5).setY(o.from.y + 0.004), o.pos], 12));
  }
  return { xylem, phloem };
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 1, 16, 16, 15);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.85)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * activity: 0..1 share of particles shown (from recent contributions),
 * pace: 0..1 speed (from health), span: tree size for particle scale.
 */
export function buildFlow(skel, roots, { activity, pace, span }) {
  const rng = makeRng('JadGhant/flow');
  const routes = buildRoutes(skel, roots, rng);
  const tex = glowTexture();
  const mk = (n, size) => {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new PointsMaterial({
      size, map: tex, vertexColors: true, sizeAttenuation: true, transparent: true,
      depthTest: false, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    });
    const pts = new Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 50;
    return pts;
  };
  const xyl = mk(FN, span * 0.034);
  const phl = mk(PHN, span * 0.024);
  const group = new Group();
  group.add(xyl, phl);
  group.visible = false;

  // Sap colours: warm gold rising, lime where it reaches the leaves, pink to the fruit.
  const gold = new Color('#ffc65a'), lime = new Color('#b8f06a'), pink = new Color('#ff6fae');
  const fU = new Float32Array(FN), fRoute = new Int32Array(FN), fRank = new Float32Array(FN);
  for (let i = 0; i < FN; i++) { fRoute[i] = i % Math.max(1, routes.xylem.length); fU[i] = rng(); fRank[i] = rng(); }
  const pU = new Float32Array(PHN), pRoute = new Int32Array(PHN), pRank = new Float32Array(PHN);
  for (let i = 0; i < PHN; i++) { pRoute[i] = i % Math.max(1, routes.phloem.length); pU[i] = rng(); pRank[i] = rng(); }

  const share = 0.12 + 0.88 * activity;
  const v = span * (0.06 + 0.14 * pace); // metres per second along a route
  const c = new Color();

  function step(dt) {
    if (!group.visible) return;
    let n = 0;
    const P = xyl.geometry.attributes.position.array, C = xyl.geometry.attributes.color.array;
    if (routes.xylem.length) {
      for (let i = 0; i < FN; i++) {
        const R = routes.xylem[fRoute[i]];
        let u = fU[i] + (v * dt) / R.len;
        if (u >= 1) u -= 1;
        fU[i] = u;
        if (fRank[i] >= share) continue;
        const fi = u * (M - 1), a = Math.min(M - 2, fi | 0), t = fi - a, o = a * 3, q = n * 3;
        P[q] = R.pts[o] + (R.pts[o + 3] - R.pts[o]) * t;
        P[q + 1] = R.pts[o + 1] + (R.pts[o + 4] - R.pts[o + 1]) * t;
        P[q + 2] = R.pts[o + 2] + (R.pts[o + 5] - R.pts[o + 2]) * t;
        c.copy(gold).lerp(lime, Math.max(0, (u - 0.55) / 0.45));
        C[q] = c.r; C[q + 1] = c.g; C[q + 2] = c.b;
        n++;
      }
    }
    xyl.geometry.setDrawRange(0, n);
    xyl.geometry.attributes.position.needsUpdate = true;
    xyl.geometry.attributes.color.needsUpdate = true;

    let m = 0;
    const PP = phl.geometry.attributes.position.array, PC = phl.geometry.attributes.color.array;
    if (routes.phloem.length) {
      for (let i = 0; i < PHN; i++) {
        const R = routes.phloem[pRoute[i]];
        let u = pU[i] + (v * 0.25 * dt) / Math.max(R.len, span * 0.01);
        if (u >= 1) u -= 1;
        pU[i] = u;
        if (pRank[i] >= share) continue;
        const fi = u * (R.M - 1), a = Math.min(R.M - 2, fi | 0), t = fi - a, o = a * 3, q = m * 3;
        PP[q] = R.pts[o] + (R.pts[o + 3] - R.pts[o]) * t;
        PP[q + 1] = R.pts[o + 1] + (R.pts[o + 4] - R.pts[o + 1]) * t;
        PP[q + 2] = R.pts[o + 2] + (R.pts[o + 5] - R.pts[o + 2]) * t;
        PC[q] = pink.r; PC[q + 1] = pink.g; PC[q + 2] = pink.b;
        m++;
      }
    }
    phl.geometry.setDrawRange(0, m);
    phl.geometry.attributes.position.needsUpdate = true;
    phl.geometry.attributes.color.needsUpdate = true;
  }

  return { group, step };
}
