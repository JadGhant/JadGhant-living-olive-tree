// "What changed since yesterday": compares the earlier stats (data/prev.json)
// with today's and does two things with no on-screen text.
//
// 1. A short, soft animation once per page load (about 1.2 s after the scene is
//    shown): a new repository's shoot grows in and takes a thin warm rim for
//    about 1.5 s; new olives send one small ripple; this month's demijohn fills
//    from yesterday's level to today's. A quiet day plays nothing. With
//    prefers-reduced-motion nothing moves: the final state is simply shown.
// 2. The difference view (see diffview.js): what changed is flagged with an
//    aDiff attribute (bark and leaves of new shoots, new olives, new
//    blossoms) so it turns green while everything else greys, and the oil bands
//    built in setting.js show (green for gains, red for losses) between yesterday's level and today's.
//
// ?wnat=<seconds> freezes the animation at that time (negative = the "before"
// state) and ?loop repeats it; both are for local checks only.
// Built by Eng. Jad Ghantous
import {
  CanvasTexture, Color, Float32BufferAttribute, Group, InstancedBufferAttribute, Sprite, SpriteMaterial, Vector3,
} from 'three';
import { deriveGrowth } from './growth.js';
import { diffU, GAIN } from './diffview.js';

const PERIOD = 7;   // seconds between loops (?loop only)
const DELAY = 1.2;  // seconds after the scene is shown before the first move
const END = 3.4;    // the animation is over after this many seconds
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

let haloTex = null, ringTex = null;
function texture(kind) {
  if (kind === 'halo' && haloTex) return haloTex;
  if (kind === 'ring' && ringTex) return ringTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (kind === 'halo') {
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
  } else {
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.66, 'rgba(255,255,255,0)');
    gr.addColorStop(0.82, 'rgba(255,255,255,1)');
    gr.addColorStop(0.94, 'rgba(255,255,255,0.2)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
  }
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  if (kind === 'halo') haloTex = t; else ringTex = t;
  return t;
}

function sprite(kind, color) {
  const s = new Sprite(new SpriteMaterial({
    map: texture(kind), color, transparent: true, depthWrite: false, depthTest: false, opacity: 0, toneMapped: false, fog: false,
  }));
  s.renderOrder = 6;
  s.visible = false;
  return s;
}

// Bark vertices of each branch, in the order tree-mesh.js writes them.
function barkRanges(branches) {
  const map = new Map();
  let at = 0;
  for (const b of branches) {
    const radial = Math.max(5, Math.min(44, Math.round(6 + b.rad[0] * 110)));
    const n = b.pts.length * (radial + 1);
    map.set(b, [at, n]);
    at += n;
  }
  return { map, total: at };
}

const subtree = (b, out = []) => { out.push(b); for (const c of b.children) subtree(c, out); return out; };

export function buildWhatsNew({ stats, prev, g, skel, parts, setting, barkBranches, animate = true, loop = false, at = null }) {
  const S = g.leafScale;
  const gPrev = deriveGrowth(prev);
  const group = new Group();
  group.name = 'whatsnew';

  // ---- what changed
  const prevIds = new Set((prev.repos || []).map((r) => String(r.id)));
  const repoBranches = skel.branches.filter((b) => b.kind === 'repo');
  const newRepoIdx = g.repos.map((r, i) => (prevIds.has(r.id) ? -1 : i)).filter((i) => i >= 0);

  const prs = Math.max(0, ((stats.totals || {}).mergedPullRequests || 0) - ((prev.totals || {}).mergedPullRequests || 0));
  const oliveCount = skel.olives.length;
  const oliveNew = Math.max(g.olives - gPrev.olives, prs, 0);
  const oliveIdx = [];
  for (let i = Math.max(0, oliveCount - Math.min(oliveNew, 14)); i < oliveCount; i++) oliveIdx.push(i);

  const rel = Math.max(0, ((stats.totals || {}).releases || 0) - ((prev.totals || {}).releases || 0));
  const blossomIdx = [];
  if (rel > 0 && skel.blossoms.length) {
    // Each release is one cluster of 7 blossoms.
    const end = Math.min(skel.blossoms.length, Math.min(g.blossomClusters, (stats.totals || {}).releases || 0) * 7);
    for (let i = Math.max(0, end - Math.min(rel, 3) * 7); i < end; i++) blossomIdx.push(i);
  }

  const demi = setting.userData.demijohn || null;
  const bands = setting.userData.oilBands || [];

  // ---- new repository shoots
  const shoots = [];
  const bark = parts.bark.geometry;
  const aDist = bark.getAttribute('aDist');
  const { map: ranges, total } = barkRanges(barkBranches);
  const barkOk = total === aDist.count;
  if (!barkOk) console.warn('whatsnew: bark layout differs from the replica; shoots will not be flagged');
  const aPart = parts.leaves.geometry.getAttribute('aPart');
  for (const idx of newRepoIdx) {
    const b = repoBranches[idx];
    if (!b || !barkOk) continue;
    const subs = subtree(b);
    const pts = subs.flatMap((x) => x.pts);
    const verts = subs.map((x) => ranges.get(x)).filter(Boolean);
    let dmin = 9, dmax = 0;
    for (const [s0, n] of verts) for (let i = s0; i < s0 + n; i++) { const d = aDist.getX(i); dmin = Math.min(dmin, d); dmax = Math.max(dmax, d); }
    const orig = verts.map(([s0, n]) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = aDist.getX(s0 + i); return a; });
    // Leaves near the shoot (its own sprigs) regrow with it.
    const leaves = [];
    const reach = 0.3 * S, r2 = reach * reach;
    const lmin = b.startDist / (skel.maxDist || 1) - 0.01;
    let ldMin = 9, ldMax = 0;
    skel.leaves.forEach((l, i) => {
      if (l.dist < lmin) return;
      for (const p of pts) if (p.distanceToSquared(l.pos) < r2) { leaves.push(i); ldMin = Math.min(ldMin, l.dist); ldMax = Math.max(ldMax, l.dist); return; }
    });
    const lorig = leaves.map((i) => aPart.getY(i));
    shoots.push({ b, dmin, dmax, verts, orig, leaves, lorig, ldMin, ldMax, size: Math.max(0.2 * S, b.length * 1.6) });
  }

  const changed = !!(shoots.length || oliveIdx.length || blossomIdx.length || bands.length);

  // ---- flag what changed for the difference view (aDiff: 1 = turns red)
  if (shoots.length) {
    const a = new Float32Array(aDist.count);
    for (const sh of shoots) for (const [s0, n] of sh.verts) a.fill(1, s0, s0 + n);
    bark.setAttribute('aDiff', new Float32BufferAttribute(a, 1));
    const l = new Float32Array(skel.leaves.length);
    for (const sh of shoots) for (const i of sh.leaves) l[i] = 1;
    parts.leaves.geometry.setAttribute('aDiff', new InstancedBufferAttribute(l, 1));
  }
  const flag = (mesh, idx) => {
    if (!mesh || !idx.length) return;
    const a = new Float32Array(mesh.count);
    for (const i of idx) a[i] = 1;
    mesh.geometry.setAttribute('aDiff', new InstancedBufferAttribute(a, 1));
  };
  flag(parts.olives, oliveIdx);
  flag(parts.blossoms, blossomIdx);

  // ---- soft red halos, shown only in the difference view
  const halos = [];
  const haloGroup = new Group();
  haloGroup.visible = false;
  group.add(haloGroup);
  const addHalo = (pos, size, opacity, color = GAIN) => {
    const s = sprite('halo', new Color(color));
    s.position.copy(pos);
    s.scale.setScalar(size);
    s.visible = true;
    haloGroup.add(s);
    halos.push({ s, opacity });
  };
  for (const sh of shoots) {
    const p = sh.b.pts;
    for (const f of [0.4, 0.75, 1]) addHalo(p[Math.round(f * (p.length - 1))], sh.size * (1.0 + 0.6 * f), 0.62);
  }
  for (const i of oliveIdx) addHalo(skel.olives[i].pos, S * 0.32, 0.55);
  for (const i of blossomIdx) addHalo(skel.blossoms[i].pos, S * 0.26, 0.42);
  let bandHalosAt = null; // world positions of the oil bands, found once the matrices are settled
  const bandHalos = [];

  // ---- ripple and shimmer sprites of the opening animation
  const ripples = oliveIdx.map((i, k) => {
    const ring = sprite('ring', new Color(0xf0c27a));
    group.add(ring);
    return { pos: skel.olives[i].pos, ring, k };
  });

  const baseEmissive = demi ? demi.oil.material.emissiveIntensity : 0;
  let lastLevel = -1;

  function apply(t) {
    // 1. shoots grow in from yesterday's absence
    for (const sh of shoots) {
      const k = ease(t / 1.9);
      const off0 = 1.2 - sh.dmin + 0.06, off1 = Math.max(0, 1.2 - sh.dmax - 0.05);
      const off = k >= 1 ? 0 : off0 + (off1 - off0) * k;
      sh.verts.forEach(([s0, n], j) => {
        const o = sh.orig[j];
        for (let i = 0; i < n; i++) aDist.setX(s0 + i, o[i] + off);
        aDist.addUpdateRange(s0, n);
      });
      if (sh.verts.length) aDist.needsUpdate = true;
      sh.leaves.forEach((li, j) => {
        const kLeaf = 0.35 + 0.6 * ((skel.leaves[li].dist - sh.ldMin) / Math.max(1e-6, sh.ldMax - sh.ldMin));
        const ramp = k >= 1 ? 0 : clamp01((kLeaf - k) * 8);
        aPart.setY(li, sh.lorig[j] + ramp * 1.3);
      });
      if (sh.leaves.length) aPart.needsUpdate = true;
    }
    // A thin warm rim on everything new, about 1.5 s, once the shoot is in.
    diffU.uWarm.value = t > 1.3 && t < 2.9 ? 0.85 * Math.pow(Math.sin(Math.PI * (t - 1.3) / 1.6), 2) : 0;

    // 2. new olives: one small ripple each
    for (const o of ripples) {
      const u = (t - (0.5 + 0.12 * o.k)) / 1.5;
      const on = u > 0 && u < 1;
      o.ring.visible = on;
      if (!on) continue;
      o.ring.position.copy(o.pos);
      o.ring.scale.setScalar(S * (0.05 + 0.2 * ease(u)));
      o.ring.material.opacity = 0.55 * (1 - u) * Math.min(1, u * 8);
    }

    // 3. the oil rises smoothly from yesterday's level to today's
    if (demi) {
      const p = smooth((t - 0.2) / 2.6);
      if (Math.abs(p - lastLevel) > 1e-4) { demi.setLevel(p); lastLevel = p; }
      demi.oil.material.emissiveIntensity = baseEmissive + 0.45 * Math.sin(Math.PI * clamp01((t - 0.2) / 3.2));
    }
  }

  const play = animate && changed;
  const FIXED = at != null;
  let started = null, done = !play && !FIXED;
  if (play || FIXED) apply(-1); // start in yesterday's state
  const tmpV = new Vector3();
  let lastT = null;

  function layoutBandHalos() {
    bandHalosAt = true;
    for (const band of bands) {
      band.updateWorldMatrix(true, false);
      band.geometry.computeBoundingSphere();
      const bs = band.geometry.boundingSphere;
      const c = bs.center.clone().applyMatrix4(band.matrixWorld);
      const sc = band.getWorldScale(tmpV);
      const r = bs.radius * Math.max(sc.x, sc.y, sc.z);
      const s = sprite('halo', new Color(band.material.color));
      s.position.copy(c);
      s.scale.setScalar(Math.max(0.5, r * 4.5)); // large enough to find the jar from the default view
      s.visible = true;
      haloGroup.add(s);
      bandHalos.push({ s, opacity: 0.75 });
      // A beacon of fixed screen size, so a jar's change is found from the default view.
      const beacon = sprite('halo', new Color(band.material.color));
      beacon.material.sizeAttenuation = false;
      beacon.position.copy(c);
      beacon.scale.setScalar(0.07);
      beacon.visible = true;
      haloGroup.add(beacon);
      bandHalos.push({ s: beacon, opacity: 0.85 });
    }
  }

  // The newest shoot's tip and the demijohn, for ?look=shoot and ?look=oil.
  const focus = {
    shoot: shoots.length ? shoots[0].b.pts[shoots[0].b.pts.length - 1].clone() : null,
    oil: demi ? demi.anchor.getWorldPosition(new Vector3()).add(new Vector3(0, 0.25, 0)) : null,
  };

  return {
    group,
    changed,
    focus,
    // What was found, for the dev checks (window.__wn with ?prev=).
    info: { shoots: shoots.length, shootLeaves: shoots.reduce((a, x) => a + x.leaves.length, 0), olives: oliveIdx.length, blossoms: blossomIdx.length, bands: bands.length },
    // The grey view's own pieces follow uGrey every frame.
    updateView() {
      const k = diffU.uGrey.value;
      const show = k > 0.01 && changed;
      haloGroup.visible = show;
      for (const band of bands) {
        band.visible = show;
        band.material.opacity = k;
      }
      if (!show) return;
      if (!bandHalosAt) layoutBandHalos();
      for (const h of halos) h.s.material.opacity = h.opacity * k;
      for (const h of bandHalos) h.s.material.opacity = h.opacity * k;
    },
    // now: seconds (performance.now() / 1000); ready: the scene is on screen.
    update(now, ready) {
      if (done && !FIXED) return;
      let t;
      if (window.__wnat != null) t = window.__wnat;
      else if (FIXED) t = at;
      else {
        if (!ready) return;
        if (started == null) started = now;
        t = now - started - DELAY;
        if (loop && t > END + 1) { started = now - DELAY; t = -DELAY; }
      }
      if (t >= END && !loop) {
        lastT = null;
        apply(END + 1);
        if (!FIXED && window.__wnat == null) { done = true; diffU.uWarm.value = 0; }
        return;
      }
      const q = t < 0 ? -1 : t;
      if (q === lastT) return; // before the start nothing moves: skip the work
      lastT = q;
      apply(q);
    },
    // Shows the final state at once (reduced motion, or the view opened early).
    finish() {
      if (!done) { apply(END + 1); done = true; diffU.uWarm.value = 0; }
    },
  };
}
