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
// 3. Week and month tiers: addHistory() takes the dated earlier days
//    (history.js) and gives every change its age in days in aDiff (1 = since
//    yesterday). setWindow(1 | 7 | 30) picks how far back the view colours;
//    only since-yesterday is fluorescent, older days fade to olive.
// 4. The replay (startReplay): the scene fades to a soft grey, then every
//    change of the period grows back in its own colours, oldest day first:
//    shoots grow, olives and blossoms appear with a small ripple, the oil
//    rises in each vessel. On reaching today the whole scene warms back to
//    colour.
//
// ?wnat=<seconds> freezes the animation at that time (negative = the "before"
// state) and ?loop repeats it; both are for local checks only.
// Built by Eng. Jad Ghantous
import {
  CanvasTexture, Color, Float32BufferAttribute, Group, InstancedBufferAttribute, Sprite, SpriteMaterial, Vector3,
} from 'three';
import { deriveGrowth } from './growth.js';
import { diffU, GAIN, ageHex } from './diffview.js';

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
    // A defined point of light: a bright core and a short edge, not a wide glow.
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.3, 'rgba(255,255,255,1)');
    gr.addColorStop(0.42, 'rgba(255,255,255,0.35)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0)');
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
  // The untouched values, before any animation moves them (shoots dated later read these).
  const aDist0 = aDist.array.slice(), leafY0 = Float32Array.from({ length: aPart.count }, (_, i) => aPart.getY(i));
  const makeShoot = (idx) => {
    const b = repoBranches[idx];
    if (!b || !barkOk) return null;
    const subs = subtree(b);
    const pts = subs.flatMap((x) => x.pts);
    const verts = subs.map((x) => ranges.get(x)).filter(Boolean);
    let dmin = 9, dmax = 0;
    for (const [s0, n] of verts) for (let i = s0; i < s0 + n; i++) { const d = aDist0[i]; dmin = Math.min(dmin, d); dmax = Math.max(dmax, d); }
    const orig = verts.map(([s0, n]) => aDist0.slice(s0, s0 + n));
    // Leaves near the shoot (its own sprigs) regrow with it.
    const leaves = [];
    const reach = 0.3 * S, r2 = reach * reach;
    const lmin = b.startDist / (skel.maxDist || 1) - 0.01;
    let ldMin = 9, ldMax = 0;
    skel.leaves.forEach((l, i) => {
      if (l.dist < lmin) return;
      for (const p of pts) if (p.distanceToSquared(l.pos) < r2) { leaves.push(i); ldMin = Math.min(ldMin, l.dist); ldMax = Math.max(ldMax, l.dist); return; }
    });
    const lorig = leaves.map((i) => leafY0[i]);
    return { b, dmin, dmax, verts, orig, leaves, lorig, ldMin, ldMax, size: Math.max(0.2 * S, b.length * 1.6) };
  };
  for (const idx of newRepoIdx) { const sh = makeShoot(idx); if (sh) shoots.push(sh); }

  const changed = !!(shoots.length || oliveIdx.length || blossomIdx.length || bands.length);

  // ---- flag what changed for the difference view (aDiff: the age in days,
  // 1 = since yesterday, 0 = unchanged). Every part gets the attribute, even
  // with nothing flagged yet, so the week and month ages need no new shader.
  const barkDiff = new Float32Array(aDist.count);
  for (const sh of shoots) for (const [s0, n] of sh.verts) barkDiff.fill(1, s0, s0 + n);
  bark.setAttribute('aDiff', new Float32BufferAttribute(barkDiff, 1));
  const leafDiff = new Float32Array(skel.leaves.length);
  for (const sh of shoots) for (const i of sh.leaves) leafDiff[i] = 1;
  parts.leaves.geometry.setAttribute('aDiff', new InstancedBufferAttribute(leafDiff, 1));
  const flag = (mesh, idx) => {
    if (!mesh) return null;
    const a = new Float32Array(mesh.count);
    for (const i of idx) a[i] = 1;
    mesh.geometry.setAttribute('aDiff', new InstancedBufferAttribute(a, 1));
    return a;
  };
  const oliveDiff = flag(parts.olives, oliveIdx);
  const blossomDiff = flag(parts.blossoms, blossomIdx);

  // ---- soft red halos, shown only in the difference view
  const halos = [];
  const haloGroup = new Group();
  haloGroup.visible = false;
  group.add(haloGroup);
  // Since yesterday: full strength. Older: smaller and fainter, in its age's colour.
  const addHalo = (pos, size, opacity, age = 1) => {
    const old = age > 1;
    const s = sprite('halo', new Color(old ? ageHex(age) : GAIN));
    s.position.copy(pos);
    s.scale.setScalar(size * 0.6 * (old ? 0.75 : 1));
    s.visible = age <= diffU.uWindow.value;
    haloGroup.add(s);
    halos.push({ s, opacity: opacity * (old ? 0.6 : 1), age });
  };
  const shootHalos = (sh, age) => {
    const p = sh.b.pts;
    for (const f of [0.4, 0.75, 1]) addHalo(p[Math.round(f * (p.length - 1))], sh.size * (1.0 + 0.6 * f), 0.62, age);
  };
  for (const sh of shoots) shootHalos(sh, 1);
  for (const i of oliveIdx) addHalo(skel.olives[i].pos, S * 0.32, 0.55);
  for (const i of blossomIdx) addHalo(skel.blossoms[i].pos, S * 0.26, 0.42);
  const beacons = new Map(); // vessel group -> fixed-size beacon, laid out once the matrices are settled
  let ages = { week: false, month: false }; // whether the longer tiers add anything

  // ---- ripple and shimmer sprites of the opening animation
  const ripples = oliveIdx.map((i, k) => {
    const ring = sprite('ring', new Color(0xf0c27a));
    group.add(ring);
    return { pos: skel.olives[i].pos, ring, k };
  });

  const baseEmissive = demi ? demi.oil.material.emissiveIntensity : 0;
  let lastLevel = -1;

  // A shoot at growth k (0 = absent, 1 = as today): the bark grows out to its
  // tip, then its leaves come in from the base outward.
  function growShoot(sh, k) {
    if (sh.k === k) return;
    sh.k = k;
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

  function apply(t) {
    // 1. shoots grow in from yesterday's absence
    for (const sh of shoots) growShoot(sh, ease(t / 1.9));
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
  let lastT = null;

  // One small beacon of fixed screen size per vessel, so a jar's change is found
  // from the default view. It sits on the vessel's newest slice and takes that
  // slice's colour, small enough to leave the older slices in view.
  function layoutBeacons() {
    for (const band of bands) {
      const v = band.parent;
      if (!v || beacons.has(v)) continue;
      band.updateWorldMatrix(true, false);
      band.geometry.computeBoundingSphere();
      const c = band.geometry.boundingSphere.center.clone().applyMatrix4(band.matrixWorld);
      const s = sprite('halo', new Color(GAIN));
      s.material.sizeAttenuation = false;
      s.position.copy(c);
      s.scale.setScalar(0.045);
      haloGroup.add(s);
      beacons.set(v, s);
    }
  }

  // The dated earlier days (history.js snapshotsFrom: newest first, the first
  // being yesterday). Dates every change older than yesterday, once.
  let historyDone = false;
  let snapAges = [1], replaySnaps = prev ? [{ age: 1, stats: prev }] : [];
  const olderShoots = [];
  function addHistory(snaps) {
    if (historyDone || !snaps || snaps.length < 2) return ages;
    historyDone = true;
    const older = snaps.slice(1);
    snapAges = snaps.map((sn) => sn.age);
    replaySnaps = snaps;
    const seen = (age) => { if (age <= 7) ages.week = true; else ages.month = true; };
    // An item's age: that of the newest earlier day it was missing from.

    // Shoots: repositories missing from an earlier day.
    const today = new Set(newRepoIdx);
    const idSets = older.map((sn) => new Set((sn.stats.repos || []).map((r) => String(r.id))));
    g.repos.forEach((r, idx) => {
      if (today.has(idx)) return;
      const k = idSets.findIndex((set) => !set.has(r.id));
      if (k < 0) return;
      const sh = makeShoot(idx);
      if (!sh) return;
      const age = older[k].age;
      for (const [s0, n] of sh.verts) barkDiff.fill(age, s0, s0 + n);
      for (const i of sh.leaves) if (!leafDiff[i] || leafDiff[i] > age) leafDiff[i] = age;
      shootHalos(sh, age);
      olderShoots.push({ sh, age });
      seen(age);
    });

    // Olives and blossoms: the newest indices, by how many came since each day.
    const date = (arr, count, nowNew, newSince, cap) => {
      if (!arr) return [];
      let n = nowNew;
      const marks = older.map((sn) => (n = Math.max(n, Math.min(cap, newSince(sn.stats)))));
      const out = [];
      for (let i = count - 1; i >= 0; i--) {
        if (arr[i]) continue;
        const k = marks.findIndex((m) => i >= count - m);
        if (k < 0) break;
        arr[i] = older[k].age;
        out.push(i);
        seen(older[k].age);
      }
      return out;
    };
    const totals = (s) => s.totals || {};
    const oliveOld = date(oliveDiff, oliveCount, oliveIdx.length, (s) => Math.max(g.olives - deriveGrowth(s).olives, (totals(stats).mergedPullRequests || 0) - (totals(s).mergedPullRequests || 0), 0), 40);
    for (const i of oliveOld) addHalo(skel.olives[i].pos, S * 0.32, 0.55, oliveDiff[i]);
    if (blossomDiff && skel.blossoms.length) {
      const end = Math.min(skel.blossoms.length, Math.min(g.blossomClusters, totals(stats).releases || 0) * 7);
      const sub = blossomDiff.subarray(0, end);
      const bOld = date(sub, end, blossomIdx.length, (s) => Math.min(Math.max(0, (totals(stats).releases || 0) - (totals(s).releases || 0)), 6) * 7, 42);
      for (const i of bOld) addHalo(skel.blossoms[i].pos, S * 0.26, 0.42, blossomDiff[i]);
    }

    bark.getAttribute('aDiff').needsUpdate = true;
    parts.leaves.geometry.getAttribute('aDiff').needsUpdate = true;
    if (parts.olives) parts.olives.geometry.getAttribute('aDiff').needsUpdate = true;
    if (parts.blossoms) parts.blossoms.geometry.getAttribute('aDiff').needsUpdate = true;

    // Oil: a slice per earlier day in each vessel.
    if (setting.userData.oilStrata) {
      for (const band of setting.userData.oilStrata(snaps)) { bands.push(band); seen(band.userData.age); }
    }
    return ages;
  }

  // ---- the replay: the period's changes grow back in, oldest day first
  const LEAD = 0.9; // seconds while the scene greys with the period's changes taken away
  const REPLAY_GREY = 0.85; // a little softer than the difference view, so the village keeps its depth
  const partY = (mesh) => {
    const a = mesh && mesh.geometry.getAttribute('aPart');
    return a ? { a, y0: Float32Array.from({ length: a.count }, (_, i) => a.getY(i)) } : null;
  };
  const oliveP = partY(parts.olives), blossomP = partY(parts.blossoms);
  let replay = null;

  function startReplay(win, onEnd) {
    stopReplay();
    if (!done) { apply(END + 1); done = true; diffU.uWarm.value = 0; }
    const S = [...new Set(snapAges.filter((a) => a <= win))].sort((a, b) => b - a);
    if (!S.length) return false;
    S.push(0);
    const slot = Math.min(1.1, Math.max(0.45, 5 / (S.length - 1)));
    const grow = Math.max(slot, 1.2);
    const at = (age) => LEAD + Math.max(0, S.indexOf(age)) * slot; // when an item of this age starts to grow
    const dated = (arr) => (arr ? [...arr.keys()].filter((i) => arr[i] >= 1 && arr[i] <= win).map((i) => ({ i, t: at(arr[i]) })) : []);
    const olives = dated(oliveDiff), blossoms = dated(blossomDiff);
    const rings = olives.slice(0, 40).map((o) => {
      const ring = sprite('ring', new Color(0xf0c27a));
      group.add(ring);
      return { ...o, ring };
    });
    const grown = Math.max(LEAD + (S.length - 1) * slot, LEAD + Math.max(0, S.length - 2) * slot + grow);
    replay = {
      t0: null, S, slot, grow, onEnd, rings, olives, blossoms, g0: diffU.uGrey.value, colourAt: grown + 0.25,
      shoots: [...shoots.map((sh) => ({ sh, age: 1 })), ...olderShoots].filter((x) => x.age <= win).map((x) => ({ sh: x.sh, t: at(x.age) })),
      oil: setting.userData.oilTimeline ? setting.userData.oilTimeline(replaySnaps.filter((sn) => sn.age <= win)) : null,
      end: grown + 1.6,
    };
    // Everything of the period is coloured as it grows; the rest stays grey.
    diffU.uWindow.value = win;
    diffU.uNatural.value = 1;
    if (replay.oil) replay.oil.natural(true);
    stepReplay(0);
    return true;
  }

  // t: seconds since the replay began; Infinity puts everything back as today.
  function stepReplay(t) {
    const r = replay;
    // The grey: in over the lead, held while the days grow, out once today is in.
    diffU.uGrey.value = t < LEAD ? r.g0 + (REPLAY_GREY - r.g0) * smooth(t / LEAD)
      : t < r.colourAt ? REPLAY_GREY : REPLAY_GREY * (1 - smooth((t - r.colourAt) / 1.1));
    const p = (start) => clamp01((t - start) / r.grow);
    for (const x of r.shoots) growShoot(x.sh, ease(p(x.t)));
    const appear = (P, list) => {
      if (!P || !list.length) return;
      for (const x of list) P.a.setY(x.i, P.y0[x.i] + (1 - smooth(p(x.t))) * 1.3);
      P.a.needsUpdate = true;
    };
    appear(oliveP, r.olives);
    appear(blossomP, r.blossoms);
    for (const x of r.rings) {
      const u = (t - x.t - r.grow * 0.55) / 1.2;
      x.ring.visible = u > 0 && u < 1;
      if (!x.ring.visible) continue;
      x.ring.position.copy(skel.olives[x.i].pos);
      x.ring.scale.setScalar(S * (0.05 + 0.2 * ease(u)));
      x.ring.material.opacity = 0.55 * (1 - u) * Math.min(1, u * 8);
    }
    if (r.oil) {
      const u = (t - LEAD) / r.slot, k = Math.floor(u);
      r.oil(u < 0 ? r.S[0] : k >= r.S.length - 1 ? 0 : r.S[k] + (r.S[k + 1] - r.S[k]) * (u - k));
    }
  }

  function stopReplay() {
    if (!replay) return;
    const g = diffU.uGrey.value;
    stepReplay(Infinity);
    diffU.uGrey.value = g; // stopped early: the grey eases out from where it is
    diffU.uNatural.value = 0;
    diffU.uWindow.value = 0; // nothing flagged while it fades
    if (replay.oil) replay.oil.natural(false);
    for (const x of replay.rings) { group.remove(x.ring); x.ring.material.dispose(); }
    replay = null;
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
    // Whether the week and month tiers show more than the shorter one.
    get ages() { return ages; },
    addHistory,
    // 1, 7 or 30: how many days back the view colours.
    setWindow(n) { diffU.uWindow.value = n; },
    // The grey view's own pieces follow uGrey every frame.
    updateView() {
      const k = diffU.uGrey.value, win = diffU.uWindow.value;
      const show = k > 0.01 && !replay;
      haloGroup.visible = show;
      for (const band of bands) {
        band.visible = show && (band.userData.age || 1) <= win;
        band.material.opacity = k;
      }
      if (!show) return;
      layoutBeacons();
      for (const h of halos) { h.s.visible = h.age <= win; h.s.material.opacity = h.opacity * k; }
      for (const [v, s] of beacons) {
        let best = null;
        for (const b of v.children) if (b.userData.diffBand && b.visible && (!best || b.userData.age < best.userData.age)) best = b;
        s.visible = !!best;
        if (!best) continue;
        s.material.color.copy(best.material.color);
        s.material.opacity = (best.userData.age > 1 ? 0.6 : 0.85) * k;
      }
    },
    // now: seconds (performance.now() / 1000); ready: the scene is on screen.
    startReplay,
    stopReplay,
    get replaying() { return !!replay; },
    update(now, ready) {
      if (replay) {
        if (replay.t0 == null) replay.t0 = now;
        const t = now - replay.t0;
        if (t >= replay.end) { const cb = replay.onEnd; stopReplay(); if (cb) cb(); } else stepReplay(t);
      }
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
