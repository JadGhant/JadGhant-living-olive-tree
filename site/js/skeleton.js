// Grows the tree's wooden skeleton and the places where leaves, olives and
// blossoms sit. Output is plain data; tree-mesh.js turns it into geometry.
// Built by Eng. Jad Ghantous
import { Vector3, Quaternion, CatmullRomCurve3 } from 'three';
import { makeRng } from './rng.js';

const UP = new Vector3(0, 1, 0);
const SCAFFOLDS = 5; // fixed so new activity never rearranges the crown; olives carry 4-6 main limbs

function randomUnit(rng, out = new Vector3()) {
  const z = rng.range(-1, 1);
  const a = rng.range(0, Math.PI * 2);
  const r = Math.sqrt(1 - z * z);
  return out.set(r * Math.cos(a), z, r * Math.sin(a));
}

function perpendicular(v, out = new Vector3()) {
  const a = Math.abs(v.y) < 0.9 ? UP : new Vector3(1, 0, 0);
  return out.crossVectors(v, a).normalize();
}

// Direction that leaves `axis` at angle `tilt`, rotated `spin` around it.
function deflect(axis, tilt, spin) {
  const p = perpendicular(axis);
  p.applyQuaternion(new Quaternion().setFromAxisAngle(axis, spin));
  return axis.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(p, Math.sin(tilt)).normalize();
}

export function buildSkeleton(g) {
  const H = g.height;
  const R = g.trunkRadius;
  const S = g.leafScale;
  const branches = [];
  const twigR = 0.0035 * S;

  function grow(o) {
    const rng = o.rng;
    const segs = o.segs;
    const segLen = o.length / segs;
    const d = o.dir.clone().normalize();
    const p = o.start.clone();
    const raw = [p.clone()];
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const settle = o.steer ? Math.min(1, (i - 1) / 2) : 1;
      if (o.steer && i > 1) d.lerp(o.steer, 0.35).normalize();
      d.addScaledVector(randomUnit(rng), o.wander * settle);
      d.addScaledVector(UP, o.upBias * settle);
      if (o.outward) d.addScaledVector(o.outward, (o.outBias || 0) * settle);
      d.y -= o.droop * t * t * settle;
      d.normalize();
      p.addScaledVector(d, segLen);
      raw.push(p.clone());
    }
    // Resample on a smooth curve.
    const curve = new CatmullRomCurve3(raw, false, 'centripetal');
    const rings = Math.max(4, Math.round(o.rings || segs * 2));
    const pts = curve.getSpacedPoints(rings);
    const rad = pts.map((_, i) => {
      const t = i / rings;
      const r = o.r0 + (o.r1 - o.r0) * Math.pow(t, o.taper || 0.85);
      // Child limbs start narrower, buried in the parent, then swell out.
      return o.parent && !o.continuous ? r * (0.55 + 0.45 * Math.min(1, t / 0.12)) : r;
    });
    const b = {
      kind: o.kind,
      curve,
      pts,
      rad,
      length: o.length,
      startDist: o.startDist || 0,
      vigor: o.vigor,
      recency: o.recency,
      flute: o.flute || 0,
      fluteIn: !!o.continuous,
      children: [],
    };
    branches.push(b);
    if (o.parent) o.parent.children.push(b);
    return b;
  }

  function sampleAt(b, t) {
    const n = b.pts.length - 1;
    const f = Math.min(n - 1e-6, Math.max(0, t * n));
    const i = Math.floor(f);
    const k = f - i;
    const pos = b.pts[i].clone().lerp(b.pts[i + 1], k);
    const tan = b.pts[i + 1].clone().sub(b.pts[i]).normalize();
    const r = b.rad[i] + (b.rad[i + 1] - b.rad[i]) * k;
    return { pos, tan, r, dist: b.startDist + t * b.length };
  }

  // Recursive side shoots. depth 0 = a leafy shoot only.
  function shoots(parent, depth, rng, vigor, recency, opts = {}) {
    if (depth <= 0) return;
    const count = opts.count || 2 + Math.floor(rng() * 2 + vigor * 1.5);
    const [t0, t1] = opts.range || [0.3, 0.92];
    for (let i = 0; i < count; i++) {
      // Spread evenly with jitter so shoots do not clump.
      const t = t0 + (t1 - t0) * ((i + rng.range(0.15, 0.85)) / count);
      const at = sampleAt(parent, t);
      const radial = new Vector3(at.pos.x, 0, at.pos.z);
      if (radial.lengthSq() < 1e-6) radial.set(Math.cos(i * 2.4), 0, Math.sin(i * 2.4));
      radial.normalize();
      // Laterals leave at 35-80 degrees and lean away from the trunk, so the crown spreads.
      const dir = deflect(at.tan, rng.range(0.6, 1.4), rng.range(0, Math.PI * 2));
      dir.addScaledVector(radial, 0.55).addScaledVector(UP, 0.18).normalize();
      const len = parent.length * rng.range(0.42, 0.62) * (1 - 0.35 * t);
      const child = grow({
        kind: 'shoot',
        rng,
        parent,
        start: at.pos,
        dir,
        length: len,
        r0: Math.max(twigR * 1.3, at.r * 0.62),
        r1: twigR,
        segs: 5,
        rings: 8,
        wander: 0.16,
        upBias: 0.02,
        droop: 0.15, // outer shoots hang a little, as on an old olive
        outward: radial,
        outBias: 0.05,
        startDist: at.dist,
        vigor,
        recency,
      });
      shoots(child, depth - 1, rng, vigor * 0.8, recency);
    }
  }

  // Trunk.
  const trng = makeRng('JadGhant/trunk');
  const lean = new Vector3(trng.range(-0.18, 0.18), 1, trng.range(-0.18, 0.18));
  const trunkLen = H * 0.34; // a stout trunk about 1-1.5 m before the main limbs fork
  const trunk = grow({
    kind: 'trunk',
    rng: trng,
    start: new Vector3(0, -R * 0.9, 0),
    dir: lean,
    length: trunkLen,
    r0: R,
    r1: R * 0.62,
    segs: 4,
    rings: 40,
    wander: 0.04 + 0.06 * g.gnarl,
    upBias: 0.02,
    droop: 0,
    taper: 1.2,
    flute: 0.16 + 0.2 * g.gnarl,
  });

  if (!g.twigs) {
    // Scaffold limbs.
    const scaffolds = [];
    for (let j = 0; j < SCAFFOLDS; j++) {
      const rng = makeRng('JadGhant/scaffold/' + j);
      // Open centre: no central leader, every limb leaves the crotch and spreads outward.
      const lead = false;
      const at = sampleAt(trunk, lead ? 1 : rng.range(0.88, 0.99));
      at.pos.addScaledVector(at.tan, -at.r * (lead ? 0.25 : 0.9));
      const az = (j / SCAFFOLDS) * Math.PI * 2 + rng.range(-0.35, 0.35) + 0.6;
      const el = lead ? rng.range(0.4, 0.6) : rng.range(0.62, 0.95); // 35-55 degrees above horizontal, an open vase
      const dir = new Vector3(Math.sin(el) * Math.cos(az), Math.cos(el), Math.sin(el) * Math.sin(az));
      const out = new Vector3(Math.cos(az), 0, Math.sin(az));
      // On the Ancestor, each main limb grows out of one of its pruned stubs,
      // a little thinner than the old cut, as real regrowth does.
      // On the Ancestor each main limb is the old stub carrying on: it starts
      // deep inside the stub at the stub's full width, leaves through the cut
      // in the stub's own direction, then bends out into the vase.
      const sock = g.sockets && g.sockets.scaffolds[j];
      let stub = null;
      if (sock) {
        out.set(sock.pos.x, 0, sock.pos.z).normalize();
        dir.set(Math.sin(el) * out.x, Math.cos(el), Math.sin(el) * out.z).normalize();
        const w = sock.width || sock.r;
        const c = sock.centre || sock.pos.clone().addScaledVector(sock.dir, -w * 1.5);
        stub = { start: c.addScaledVector(sock.dir, -w * 2), dir: sock.dir.clone(), r: w * 1.12 };
      }
      scaffolds.push(
        grow({
          kind: 'scaffold',
          rng,
          start: stub ? stub.start : at.pos,
          dir: stub ? stub.dir : lead ? at.tan.clone() : dir,
          steer: stub || lead ? dir : null,
          length: H * (lead ? rng.range(0.55, 0.65) : rng.range(0.62, 0.74)),
          r0: stub ? stub.r : lead ? at.r * 1.03 : at.r * rng.range(0.74, 0.86),
          taper: stub ? 1.4 : undefined,
          continuous: lead || !!stub,
          r1: twigR * 2,
          segs: 8,
          rings: 28,
          wander: 0.11 + 0.07 * g.gnarl,
          upBias: 0.045,
          outward: out,
          outBias: 0.04,
          droop: 0.15,
          startDist: at.dist,
          vigor: g.greenness,
          recency: g.health,
          flute: (0.16 + 0.2 * g.gnarl) * 0.5,
          parent: trunk,
        }),
      );
    }

    // On the Ancestor the side stubs carry on too, as shorter limbs that bend up
    // from their cuts, so no stub has a thin stick beside it.
    const sideLimbs = [];
    if (g.sockets) g.sockets.sprouts.forEach((sock, j) => {
      const rng = makeRng('JadGhant/side-limb/' + j);
      const out = new Vector3(sock.pos.x, 0, sock.pos.z).normalize();
      const el = rng.range(0.55, 0.8);
      const steer = new Vector3(Math.sin(el) * out.x, Math.cos(el), Math.sin(el) * out.z).normalize();
      const w = sock.width || sock.r;
      const c = sock.centre || sock.pos.clone().addScaledVector(sock.dir, -w * 1.5);
      sideLimbs.push(grow({
        kind: 'scaffold', rng, parent: trunk,
        start: c.addScaledVector(sock.dir, -w * 2), dir: sock.dir.clone(), steer,
        length: H * rng.range(0.42, 0.52), r0: w * 1.12, r1: twigR * 2, taper: 1.4, continuous: true,
        segs: 7, rings: 24, wander: 0.11 + 0.07 * g.gnarl, upBias: 0.045, outward: out, outBias: 0.04, droop: 0.15,
        startDist: trunkLen, vigor: g.greenness, recency: g.health, flute: (0.16 + 0.2 * g.gnarl) * 0.5,
      }));
    });

    // Big trees: each side scaffold forks once into a secondary limb.
    const frame = [...scaffolds, ...sideLimbs];
    if (g.size > 2.5) {
      scaffolds.forEach((sc, j) => {
        if (j === 0) return;
        const rng = makeRng('JadGhant/limb/' + j);
        const at = sampleAt(sc, rng.range(0.35, 0.5));
        at.pos.addScaledVector(at.tan, -at.r * 0.8);
        const dir = deflect(at.tan, rng.range(0.45, 0.7), rng.range(0, Math.PI * 2)).addScaledVector(UP, 0.15).normalize();
        frame.push(grow({
          kind: 'scaffold', rng, parent: sc, start: at.pos, dir,
          length: sc.length * rng.range(0.5, 0.62), r0: at.r * 0.72, r1: twigR * 2,
          segs: 6, rings: 18, wander: 0.12, upBias: 0.04, droop: 0.14,
          startDist: at.dist, vigor: g.greenness, recency: g.health,
        }));
      });
    }

    // Structural shoots along the whole framework so the dome is full.
    frame.forEach((sc, j) => {
      const rng = makeRng('JadGhant/frame/' + j);
      shoots(sc, g.size > 3 ? 2 : 1, rng, 0.5 + 0.5 * g.greenness, g.health, {
        count: 4 + Math.round(g.size * 0.9),
        range: [0.38, 0.96], // keep the trunk and the fork visible below the crown
      });
    });

    // Inner growth: an unpruned olive fills the vase with shoots that rise from
    // the inner face of each limb and from the crotch, so the crown reads as one
    // dense dome instead of a hollow ring.
    const top = sampleAt(trunk, 0.97);
    scaffolds.forEach((sc, j) => {
      const rng = makeRng('JadGhant/inner/' + j);
      const n = 3 + Math.round(g.size * 0.8);
      for (let i = 0; i < n; i++) {
        const at = sampleAt(sc, 0.06 + 0.5 * ((i + rng.range(0.2, 0.8)) / n));
        const out = new Vector3(at.pos.x - top.pos.x, 0, at.pos.z - top.pos.z);
        if (out.lengthSq() < 1e-6) out.set(1, 0, 0);
        out.normalize();
        // Upright shoots from the top of each limb: they fill the middle from
        // below and fan outward, they never cross toward the centre.
        const dir = new Vector3(rng.range(-0.2, 0.2), 1, rng.range(-0.2, 0.2))
          .addScaledVector(out, rng.range(0.25, 0.5)).normalize();
        const child = grow({
          kind: 'shoot', rng, parent: sc, start: at.pos, dir,
          length: H * rng.range(0.26, 0.38),
          r0: Math.max(twigR * 2, at.r * 0.45), r1: twigR,
          segs: 6, rings: 10, wander: 0.14, upBias: 0.03, droop: 0.1, outward: out, outBias: 0.04,
          startDist: at.dist, vigor: g.greenness, recency: g.health,
        });
        shoots(child, 2, rng, 0.5 + 0.5 * g.greenness, g.health, { range: [0.1, 0.95] });
      }
    });
    {
      const rng = makeRng('JadGhant/centre');
      const n = 3 + Math.round(g.size * 0.5);
      for (let i = 0; i < n; i++) {
        const az = (i / n) * Math.PI * 2 + rng.range(-0.4, 0.4) + 0.3;
        const out = new Vector3(Math.cos(az), 0, Math.sin(az));
        const dir = new Vector3(0, 1, 0).addScaledVector(out, rng.range(0.3, 0.55)).normalize();
        // On the Ancestor these rise from the hollow crotch.
        const spots = g.sockets ? [g.sockets.crotch] : null;
        const from = spots ? spots[i % spots.length] : top;
        if (spots && i % spots.length) dir.add(from.dir).normalize();
        const child = grow({
          kind: 'shoot', rng, parent: trunk, start: from.pos.clone(), dir,
          length: H * rng.range(0.32, 0.44),
          r0: Math.max(twigR * 2.2, top.r * 0.32), r1: twigR,
          segs: 6, rings: 10, wander: 0.15, upBias: 0.03, droop: 0.08, outward: out, outBias: 0.05,
          startDist: top.dist, vigor: g.greenness, recency: g.health,
        });
        shoots(child, 2, rng, 0.5 + 0.5 * g.greenness, g.health, { range: [0.12, 0.95] });
      }
    }

    // One visible limb per repository, placed by creation date (older = lower).
    // Repos arrive sorted oldest first and are dealt round-robin to the main
    // limbs, each spun a golden angle from the last, so a new repository adds a
    // limb without moving any existing one.
    g.repos.forEach((rp, idx) => {
      const rng = makeRng('JadGhant/repo/' + rp.id);
      const sc = scaffolds[idx % SCAFFOLDS];
      const k = Math.floor(idx / SCAFFOLDS);
      const t = 0.18 + 0.72 * rp.age + rng.range(-0.04, 0.04);
      const at = sampleAt(sc, Math.min(0.96, Math.max(0.1, t)));
      const outward = new Vector3(at.pos.x, 0, at.pos.z);
      if (outward.lengthSq() < 1e-6) outward.set(1, 0, 0);
      outward.normalize();
      const dir = deflect(at.tan, rng.range(0.55, 0.9), k * 2.39996 + idx * 0.9 + rng.range(-0.2, 0.2))
        .addScaledVector(outward, 0.45)
        .addScaledVector(UP, 0.35)
        .normalize();
      const v = rp.vigor;
      // Every repository is a real limb; commits make it longer and thicker.
      const crowd = Math.min(1, 14 / Math.max(14, g.repos.length)) ** 0.35;
      const branch = grow({
        kind: 'repo',
        rng,
        parent: sc,
        start: at.pos,
        dir,
        length: H * (0.2 + 0.24 * Math.min(1, v)) * (1 - 0.25 * t) * crowd,
        r0: Math.max(twigR * 3, at.r * (0.42 + 0.3 * Math.min(1, v))),
        r1: twigR,
        segs: 7,
        rings: 14,
        wander: 0.12,
        upBias: 0.035,
        outward,
        outBias: 0.03,
        droop: 0.07,
        startDist: at.dist,
        vigor: v,
        recency: rp.recency,
      });
      shoots(branch, Math.max(1, Math.min(3, Math.floor(v * 2.4))), rng, Math.max(0.35, v), rp.recency);
    });
  } else {
    // The mythical tree: its whole wooden crown is the model. What lives on
    // it grows here: one young leafy shoot per repository out of a twig, at
    // the twig's own thickness, and the foliage (below) along every twig.
    const byDist = [...g.twigs].sort((a, b) => a.dist - b.dist);
    const N = byDist.length;
    g.repos.forEach((rp, idx) => {
      const rng = makeRng('JadGhant/repo/' + rp.id);
      // Older repositories sit lower and nearer the trunk, newer ones out at the rim;
      // each is spun a golden angle from the last so new ones never move old ones.
      const rank = Math.min(0.97, Math.max(0.05, 0.25 + 0.7 * rp.age + rng.range(-0.05, 0.05)));
      const az = idx * 2.39996 + rng.range(-0.25, 0.25);
      const lo = Math.max(0, Math.floor((rank - 0.06) * N)), hi = Math.min(N, Math.ceil((rank + 0.06) * N));
      let a = byDist[lo], best = Infinity;
      for (let q = lo; q < hi; q++) {
        const c = byDist[q];
        const dAz = Math.abs(Math.atan2(Math.sin(Math.atan2(c.pos.z, c.pos.x) - az), Math.cos(Math.atan2(c.pos.z, c.pos.x) - az)));
        if (dAz < best) { best = dAz; a = c; }
      }
      const outward = new Vector3(a.pos.x, 0, a.pos.z);
      if (outward.lengthSq() < 1e-6) outward.set(1, 0, 0);
      outward.normalize();
      const v = rp.vigor;
      const crowd = Math.min(1, 14 / Math.max(14, g.repos.length)) ** 0.35;
      const branch = grow({
        kind: 'repo', rng, parent: trunk, start: a.pos.clone(),
        dir: a.tan.clone().addScaledVector(UP, 0.6).addScaledVector(outward, 0.3).normalize(),
        length: H * (0.08 + 0.12 * Math.min(1, v)) * crowd,
        r0: Math.max(twigR * 2, a.r * 0.95), r1: twigR,
        segs: 5, rings: 10, wander: 0.14, upBias: 0.04, outward, outBias: 0.03, droop: 0.06,
        startDist: a.dist, vigor: v, recency: rp.recency,
      });
      shoots(branch, Math.max(1, Math.min(2, Math.floor(v * 2))), rng, Math.max(0.35, v), rp.recency);
    });
  }

  // Normalise path distance (drives wind flex and the grow-in animation).
  let maxDist = 0;
  for (const b of branches) maxDist = Math.max(maxDist, b.startDist + b.length);
  if (g.twigs) for (const t of g.twigs) maxDist = Math.max(maxDist, t.dist + 0.3 * S);

  // Foliage: every fine branch carries short leafy sprigs. Sprigs are too thin
  // to model as wood; their leaves are placed along a virtual stem.
  const leafLen = 0.085 * S;
  const sprigMaxR = 0.042 * S;
  const leaves = [];
  const leafy = [];
  const lrng = makeRng('JadGhant/leaves');
  const MAX_LEAVES = 130000;
  // Estimate total sprig length to stay under the leaf budget.
  let fine = 0;
  for (const b of branches) {
    const n = b.pts.length - 1;
    for (let i = 0; i < n; i++) if (b.rad[i] <= sprigMaxR) fine += b.length / n;
  }
  const sprigGap = 0.032 * S; // dense, bushy foliage
  const TWIG_SPRIGS = 2;
  if (g.twigs) fine += g.twigs.length * TWIG_SPRIGS * sprigGap;
  const perSprig = 9;
  const budget = Math.min(1, MAX_LEAVES / Math.max(1, (fine / sprigGap) * perSprig * 1.15));
  const keep = (0.6 + 0.4 * g.health) * budget;

  function addLeaf(pos, tan, spin, tilt, size, dist, b, fresh) {
    const dir = deflect(tan, tilt, spin);
    dir.addScaledVector(UP, 0.18).normalize();
    leaves.push({ pos, dir, size, dist: dist / maxDist, vigor: b.vigor, recency: b.recency, fresh, roll: lrng.range(-0.6, 0.6) });
  }

  function sprig(start, dir, len, dist, b, fresh) {
    const n = Math.max(3, Math.round(len / (leafLen * 0.32)));
    const p = start.clone();
    const d = dir.clone();
    const step = len / n;
    for (let i = 0; i < n; i++) {
      d.addScaledVector(randomUnit(lrng), 0.12).addScaledVector(UP, -0.03).normalize();
      p.addScaledVector(d, step);
      const t = (i + 1) / n;
      const spin = i * Math.PI * 0.5 + lrng.range(-0.3, 0.3);
      for (let side = 0; side < 2; side++) {
        if (lrng() > keep) continue;
        addLeaf(p.clone(), d, spin + side * Math.PI, lrng.range(0.5, 0.95) * (1 - 0.4 * t),
          leafLen * lrng.range(0.75, 1.15) * (1 - 0.35 * t * t), dist + t * len, b, fresh * t);
      }
    }
    leafy.push({ pos: p.clone(), tan: d.clone(), dist: dist + len, b });
  }

  for (const b of branches) {
    const n = b.pts.length - 1;
    const segLen = b.length / n;
    let carry = lrng() * sprigGap;
    for (let i = 0; i < n; i++) {
      if (b.rad[i] > sprigMaxR) continue;
      carry += segLen;
      while (carry >= sprigGap) {
        carry -= sprigGap;
        const t = (i + 1 - carry / segLen) / n;
        const at = sampleAt(b, Math.max(0, Math.min(1, t)));
        const outish = 0.35 + 0.65 * t;
        const d = deflect(at.tan, lrng.range(0.5, 1.2) * outish + 0.25, lrng.range(0, Math.PI * 2));
        sprig(at.pos, d, 0.2 * S * lrng.range(0.6, 1.3), at.dist, b, t > 0.8 ? 1 : 0.3);
      }
    }
    // Terminal shoot continues the branch.
    const end = sampleAt(b, 1);
    if (b.rad[n] <= sprigMaxR) sprig(end.pos, end.tan, 0.22 * S, end.dist, b, 1);
  }

  // On the mythical tree every twig of the model carries leafy sprigs.
  if (g.twigs) {
    const own = { vigor: g.greenness, recency: g.health };
    for (const a of g.twigs) {
      for (let k = 0; k < TWIG_SPRIGS; k++) {
        const d = deflect(a.tan, lrng.range(0.35, 1.1), lrng.range(0, Math.PI * 2));
        sprig(a.pos, d, 0.2 * S * lrng.range(0.6, 1.3), a.dist, own, k ? 0.3 : 1);
      }
    }
  }

  // Hard cap on leaves for performance: keep an even, deterministic subset.
  if (leaves.length > MAX_LEAVES) {
    const step = leaves.length / MAX_LEAVES;
    const kept = [];
    for (let f = 0; f < leaves.length && kept.length < MAX_LEAVES; f += step) kept.push(leaves[Math.floor(f)]);
    leaves.length = kept.length;
    for (let i = 0; i < kept.length; i++) leaves[i] = kept[i];
  }

  // Olives hang from random leafy points; blossoms gather in small clusters.
  const orng = makeRng('JadGhant/olives');
  const olives = [];
  for (let i = 0; i < g.olives && leafy.length; i++) {
    const a = leafy[orng.int(0, leafy.length - 1)];
    const pos = a.pos.clone().addScaledVector(randomUnit(orng), 0.012 * S);
    pos.y -= 0.022 * S;
    const spread = g.olives > 1 ? i / (g.olives - 1) : 0.2;
    // With a season, the crop ripens together around that month's mean, with some spread.
    const ripe = g.ripen == null ? spread : Math.min(1, Math.max(0, g.ripen + (spread - 0.5) * 0.35));
    olives.push({ pos, from: a.pos.clone(), ripe, dist: a.dist / maxDist, rot: orng.range(0, 6.28) });
  }
  const brng = makeRng('JadGhant/blossoms');
  const blossoms = [];
  for (let i = 0; i < g.blossomClusters && leafy.length; i++) {
    const a = leafy[brng.int(0, leafy.length - 1)];
    for (let k = 0; k < 7; k++) {
      blossoms.push({
        pos: a.pos.clone().addScaledVector(randomUnit(brng), 0.03 * S),
        normal: randomUnit(brng).addScaledVector(UP, 0.8).normalize(),
        dist: a.dist / maxDist,
      });
    }
  }

  return { branches, leaves, olives, blossoms, maxDist, height: H, trunkLen };
}
