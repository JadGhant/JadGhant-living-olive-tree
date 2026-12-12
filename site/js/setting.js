// The setting around the Ancestor: a small, close vignette in a Lebanese
// olive grove at dusk. The tree stands in a ring of stones on a level knoll;
// behind it one dry-stone wall holds back the next terrace, and the village
// climbs the terraced slope beyond, joined by stone paths: a cobbled lane
// rounds the end of the grove's wall into the olive's square, and a straight
// flight of rough stone steps stands against each village terrace wall. A small
// stone shop
// keeps the oil, and the elder sits on his stool between it and the old tree.
// The camera moves only in an arc in front of the wall.
//
// The oil store reads stats.json and shows no words or numbers:
//   - each past month of this year is a glass bottle on the stone bench,
//     filled by that month's work (an empty bottle for a quiet month);
//   - each past year is a large clay jar: sealed and oil-stained when the
//     year was worked, open and clean when it was not;
//   - the current month is the demijohn at the elder's side, filling as work accrues;
//   - fresh oil is green and turns golden with age;
//   - the citations of the owner's research soak into a sealed clay jar at the
//     elder's left, rising up the clay like oil in porous terracotta;
//   - a small clay lamp at the bench's end burns while a streak is alive;
//   - a tap on any vessel lights the oil from within (oil-glow.js).
//
// Built by Eng. Jad Ghantous
import {
  Group, Mesh, BufferGeometry, Float32BufferAttribute, LatheGeometry, SphereGeometry, ConeGeometry,
  MeshStandardMaterial, MeshBasicMaterial, Color, Vector2, Vector3, PointLight, AdditiveBlending,
  CatmullRomCurve3, CylinderGeometry,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { makeGroundMaterial, makeNoise } from './ground.js';
import { makeRng } from './rng.js';

// Phones and small screens: the same rule as main.js.
const LIGHT = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
import { buildRetainingWall, buildStones, buildStoneBench, buildPath, buildFrontSteps } from './wall.js';
import { makeOilClickable } from './oil-glow.js';
import { ageHex, LOSS_OLD } from './diffview.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Oil colour by age: pressed green, mellowing to gold, then old amber.
const OIL_FRESH = new Color(0x6f8a12), OIL_GOLD = new Color(0xd4a017), OIL_OLD = new Color(0xb9781c);
function oilColour(ageMonths) {
  const t = clamp01(ageMonths / 12);
  return t < 0.75 ? OIL_FRESH.clone().lerp(OIL_GOLD, t / 0.75) : OIL_GOLD.clone().lerp(OIL_OLD, (t - 0.75) / 0.25 * 0.6);
}

// ------------------------------------------------------------------ models

// Loads one reduced Tripo model as a plain float geometry, centred on x/z,
// standing on y = 0 and one unit tall. Returns { geo, mat, size }.
async function loadPart(name) {
  const gltf = await loader.loadAsync(`models/setting/${name}.glb`);
  gltf.scene.updateMatrixWorld(true);
  let mesh = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  const src = mesh.geometry, geo = new BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) {
    const a = src.getAttribute(k);
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) arr[i * a.itemSize + j] = a.getComponent(i, j);
    geo.setAttribute(k, new Float32BufferAttribute(arr, a.itemSize));
  }
  geo.setIndex(src.index.clone());
  geo.applyMatrix4(mesh.matrixWorld);
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  const s = 1 / (b.max.y - b.min.y);
  geo.scale(s, s, s);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const size = geo.boundingBox.getSize(new Vector3());
  const mat = mesh.material;
  // Tripo ships a metalness map at metalness 1; stone, wood and cloth are not metal.
  mat.metalness = 0;
  mat.metalnessMap = null;
  return { geo, mat, size };
}

function place(mesh, { x = 0, y = 0, z = 0, rotY = 0, scale = 1, shadow = true }) {
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  if (typeof scale === 'number') mesh.scale.setScalar(scale); else mesh.scale.copy(scale);
  mesh.castShadow = mesh.receiveShadow = shadow;
  return mesh;
}

// Inner profile of a turned vessel: per height band, the median radius of its
// surface, pulled in for the wall thickness. Handles and the basket's loops
// are a few outliers and do not move the median.
function innerProfile(geo, bands = 48, pct = 0.5) {
  const p = geo.getAttribute('position');
  const bins = Array.from({ length: bands }, () => []);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const k = Math.min(bands - 1, Math.max(0, Math.floor(y * bands)));
    bins[k].push(Math.hypot(p.getX(i), p.getZ(i)));
  }
  return bins.map((r) => { if (!r.length) return 0; r.sort((a, b) => a - b); return r[Math.floor(r.length * pct)]; });
}

// A body of oil inside a vessel, from the floor up to level (0..1 of height).
function oilBody(profile, level, floor, colour) {
  const bands = profile.length;
  const pts = [new Vector2(0, floor)];
  for (let k = 0; k < bands; k++) {
    const y = (k + 0.5) / bands;
    if (y < floor) continue;
    if (y > level) break;
    pts.push(new Vector2(Math.max(0.002, profile[k] * 0.86), y));
  }
  const kTop = Math.min(bands - 1, Math.floor(level * bands));
  pts.push(new Vector2(Math.max(0.002, profile[kTop] * 0.86), level), new Vector2(0, level));
  const mat = new MeshStandardMaterial({
    color: colour, emissive: colour, emissiveIntensity: 0.35, roughness: 0.12, metalness: 0,
    transparent: true, opacity: 0.92,
  });
  const m = new Mesh(new LatheGeometry(pts, 32), mat);
  m.renderOrder = 1;
  return m;
}

// A flat-capped slice of a vessel's oil volume between two levels: the band the
// difference view shows between yesterday's level and today's. Slightly wider
// than the oil so it never z-fights with it. Hidden until the view opens.
function oilBand(profile, lo, hi, colour) {
  const bands = profile.length;
  const rAt = (y) => Math.max(0.002, profile[Math.min(bands - 1, Math.max(0, Math.floor(y * bands)))] * 0.9);
  const top = hi + 0.003;
  const pts = [new Vector2(0, lo), new Vector2(rAt(lo), lo)];
  for (let k = 0; k < bands; k++) {
    const y = (k + 0.5) / bands;
    if (y <= lo) continue;
    if (y >= top) break;
    pts.push(new Vector2(rAt(y), y));
  }
  pts.push(new Vector2(rAt(hi), top), new Vector2(0, top));
  const m = new Mesh(new LatheGeometry(pts, 32), new MeshBasicMaterial({
    color: colour, transparent: true, opacity: 0, toneMapped: false, fog: false,
  }));
  m.renderOrder = 1;
  m.visible = false;
  m.userData.diffBand = true;
  m.material.userData.diffKeep = true; // stays green or red: diffview.js leaves it out of the grey look
  return m;
}

// Turns the Tripo bottle's baked opaque glass into clear glass while keeping
// its cork, wire and basket: glass is told apart from them by colour (white
// or green in the texture; cork and wicker are brown).
function glassMaterial(src, tint = 0xdfe8dc, alpha = 0.16) {
  const m = src.clone();
  m.transparent = true;
  m.depthWrite = false;
  m.envMapIntensity = 1.6;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTint = { value: new Color(tint) };
    sh.uniforms.uAlpha = { value: alpha };
    sh.fragmentShader = 'uniform vec3 uTint;\nuniform float uAlpha;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gMin = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float glassK = max(smoothstep(0.015, 0.06, diffuseColor.g - diffuseColor.r), smoothstep(0.42, 0.65, gMin));
        diffuseColor.rgb = mix(diffuseColor.rgb, uTint, glassK);
        diffuseColor.a = mix(1.0, uAlpha, glassK);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.04, glassK);`);
  };
  m.customProgramCacheKey = () => `glass-${tint}-${alpha}`;
  return m;
}

// A small Levantine clay oil lamp (siraj) with a wick spout, and its flame.
function makeLamp(lit) {
  const lamp = new Group();
  const clay = new MeshStandardMaterial({ color: 0x9c5e3c, roughness: 0.9, metalness: 0 });
  const body = new Mesh(new LatheGeometry([
    new Vector2(0, 0), new Vector2(0.035, 0), new Vector2(0.05, 0.012), new Vector2(0.052, 0.022),
    new Vector2(0.04, 0.032), new Vector2(0.018, 0.034), new Vector2(0.014, 0.028), new Vector2(0, 0.028),
  ], 24), clay);
  const spout = new Mesh(new SphereGeometry(0.016, 12, 8), clay);
  spout.scale.set(1.9, 0.75, 1);
  spout.position.set(0.05, 0.024, 0);
  body.castShadow = spout.castShadow = true;
  lamp.add(body, spout);
  if (lit) {
    const flameMat = new MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false });
    const flame = new Mesh(new ConeGeometry(0.008, 0.035, 10), flameMat);
    flame.position.set(0.068, 0.048, 0);
    const halo = new Mesh(new SphereGeometry(0.03, 12, 8), new MeshBasicMaterial({
      color: 0xff8a2a, transparent: true, opacity: 0.18, blending: AdditiveBlending, depthWrite: false,
    }));
    halo.position.copy(flame.position);
    const light = new PointLight(0xff9a40, 0.9, 3.5, 2);
    light.position.set(0.068, 0.07, 0);
    // A gentle flicker, driven by the render loop.
    flame.onBeforeRender = () => {
      const t = performance.now() / 1000;
      const f = 0.85 + 0.1 * Math.sin(t * 11.3) + 0.05 * Math.sin(t * 23.7 + 1.3);
      light.intensity = 0.9 * f;
      flame.scale.set(1, f, 1);
      halo.material.opacity = 0.16 * f;
    };
    lamp.add(flame, halo, light);
  }
  return lamp;
}

// ------------------------------------------------------------------ data

function readStats(stats) {
  const monthly = (stats && stats.monthly) || [];
  const last = monthly[monthly.length - 1];
  const [cy, cm] = last ? last.month.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
  const past = monthly.slice(0, -1);
  const ref = Math.max(1, ...past.map((m) => m.contributions || 0));
  const bottles = past
    .filter((m) => Number(m.month.slice(0, 4)) === cy)
    .map((m) => ({ month: m.month, age: cm - Number(m.month.slice(5, 7)), c: m.contributions || 0 }));
  const years = new Map();
  for (const m of past) {
    const y = Number(m.month.slice(0, 4));
    if (y < cy) years.set(y, (years.get(y) || 0) + (m.contributions || 0));
  }
  const yref = Math.max(1, ...years.values());
  const jars = [...years.entries()].sort((a, b) => a[0] - b[0]).map(([y, c]) => ({ age: cy - y, c, k: c / yref }));
  const current = last ? last.contributions || 0 : 0;
  const streak = (stats && stats.streak && stats.streak.current) || 0;
  const research = (stats && stats.research) || {};
  const nz = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { bottles, jars, ref, current, streak, citations: nz(research.citations), publications: nz(research.publications) };
}

// Bottle level from a month's work: none leaves it dry, the best month fills it.
const bottleLevel = (c, ref) => (c <= 0 ? 0 : 0.16 + 0.48 * Math.pow(Math.log1p(c) / Math.log1p(ref), 1.2));

// ------------------------------------------------------------------ the setting

// No pines or cypresses: the old olive is the only tree in the scene.
// The Lebanese village on the hillside behind the wall (Tripo models in
// models/village/). Each entry: file; out: metres beyond the wall, straight
// back from the tree; across: metres sideways (negative = left in the default
// view); height (m); turn (rad) after facing the tree.
const VILLAGE = [
  // First terrace
  { file: 'house-b', out: 36, across: -30, height: 8, turn: 0.9 },
  { file: 'house-a', out: 38, across: 34, height: 8.5, turn: -0.5 },
  // Second terrace
  { file: 'house-a', out: 68, across: -48, height: 9, turn: 0.3 },
  { file: 'chapel', out: 72, across: -14, height: 9.5, turn: 0.35 },
  { file: 'house-b', out: 69, across: 22, height: 8.5, turn: -0.2 },
  { file: 'house-a', out: 75, across: 52, height: 8.5, turn: 0.6 },
  // Third terrace and above (the highest, farthest houses are left out: a lighter village)
  { file: 'house-b', out: 103, across: -36, height: 8.5, turn: 1.2 },
  { file: 'house-a', out: 105, across: 10, height: 9, turn: -0.3 },
  // Doors on both faces and a figure at its front: kept far away and
  // turned so only its plain back door faces the grove.
  { file: 'cottage', out: 112, across: 60, height: 8, turn: Math.PI },
];
// The village's terraces: metres beyond the grove's wall, each held by a dry-stone wall.
const TERRACES = [28, 60, 95];
// Where stone steps climb each wall (metres sideways): the grove's own wall
// first (none), then each village terrace. Paths run along every terrace and join
// the flights, so one can walk from the olive's square to the top of the village.
// (None in the grove's own wall: the lane rounds its end instead.)
const STAIRS_AT = [[], [-12, 30], [18, -40], [-24, 45]];

/**
 * stats: stats.json; span, H: the tree's size (main.js); dist: the default
 * camera distance; controls: OrbitControls, held to an arc in front of the
 * wall. Returns a Group to add to the scene.
 */
export async function buildSetting({ stats, prev = null, span, H, dist, controls, replaces = [] }) {
  const rng = makeRng('JadGhant/setting');
  const group = new Group();
  group.name = 'setting';
  const data = readStats(stats);

  // The flat soil, its contact shadow, stones and field from main.js lie at
  // y = 0; this ground slopes below that, so it takes their place.
  for (const o of replaces) o.removeFromParent();
  const [hutP, rockP0, rockFarP, bottleP, demiP, stoolP, elderP, jarP] = await Promise.all(
    ['shop', LIGHT ? 'outcrop-far' : 'outcrop', 'outcrop-far', 'bottle', 'demijohn', 'stool', 'elder', 'khabiyeh'].map(loadPart),
  );
  // Weathered limestone: a little darker and warmer than the bright scans.
  const rockP = rockP0;
  for (const m of [rockP.mat, rockFarP.mat]) m.color.setRGB(0.62, 0.58, 0.53);

  // Layout. The default camera looks from azimuth ~0.89 rad (x/z plane);
  // BACK is straight behind the tree from there.
  const VIEW = Math.atan2(0.76, 0.62);
  const BACK = VIEW + Math.PI;
  const bx = Math.cos(BACK), bz = Math.sin(BACK);
  const Rw = 1.35 * span;          // the retaining wall, straight behind the tree
  const C = 1.0 * Rw;              // the wall bends on an arc of radius Rw + C centred in front of the tree,
  const R2 = Rw + C;               // a gentle curve across the slope, not a ring around the tree
  const STEP = 1.1;                // the terrace it holds back
  const HILL = Math.max(3, 0.12 * H + 0.08 * dist); // a modest first rise, not a mountain
  const Rhill = Rw + 36;
  const PAD0 = 0.3 * span, PAD1 = 0.8 * span; // the tree's own level ground, well beyond its root flare
  const PSI_WALL = 0.6;            // the wall's half extent on its arc; beyond it the terrace edge is a bare bank
  const ph = Array.from({ length: 6 }, () => rng() * Math.PI * 2);
  const hn = makeNoise(11);

  // along: from the tree toward the wall; across: sideways. rho/psi: polar
  // about the centre of the wall's arc.
  const frame = (x, z) => {
    const along = x * bx + z * bz, across = -x * bz + z * bx;
    return { along, across, rho: Math.hypot(along + C, across), psi: Math.atan2(across, along + C) };
  };
  const toWorld = (along, across) => [along * bx - across * bz, along * bz + across * bx];
  const wallRho = (psi) => R2 + 0.3 * Math.sin(4 * psi + ph[0]) + 0.12 * Math.sin(11 * psi + ph[1]);
  const wallness = (psi) => 1 - smooth(PSI_WALL - 0.1, PSI_WALL + 0.08, Math.abs(psi));
  const sideFade = (psi) => 1 - smooth(1.25, 1.65, Math.abs(psi));

  const terrAt = (k, across) => Rw + TERRACES[k] + 2.5 * Math.sin(across * 0.05 + ph[2] + k) + 1.2 * Math.sin(across * 0.13 + ph[3] * (k + 1));
  const TSTEP = 1.6;

  // Ground height. The tree stands on a level knoll; the terrace rises gently
  // toward the wall and falls away toward the open side; the wall holds the
  // next terrace; beyond it one hillside rises toward the village.
  const baseHeight = (x, z) => {
    const { along, across, rho, psi } = frame(x, z);
    const r = Math.hypot(x, z);
    const fall = along > 0 ? along * 0.04 : -1.1 * (1 - Math.exp(along * 0.055));
    const bumps = (hn(x * 0.22 + 5, z * 0.22 - 1, 3) - 0.5) * 0.3;
    let y = 0.01 + smooth(PAD0, PAD1, r) * (fall + bumps);
    const b = sideFade(psi);
    const d = rho - wallRho(psi);
    const w = 0.45 + 4.5 * (1 - wallness(psi)); // behind the wall the earth steps up at once; past its ends, a slope
    y += b * STEP * smooth(-0.05, w, d);
    const k = smooth(Rw * 0.4, Rhill, along + 0.25 * Math.abs(across));
    const undulate = (hn(x * 0.045 + 3, z * 0.045 - 8, 3) - 0.5) * 2.4 + (hn(x * 0.15, z * 0.15, 2) - 0.5) * 0.7;
    // Past the first rise the land keeps climbing gently toward the village.
    const beyond = Math.max(0, along - Rhill) * 0.075;
    y += b * smooth(w + 0.1, w + 3.5, d) * (HILL * Math.pow(k, 1.3) + beyond + undulate * smooth(w + 0.5, w + 7.5, d));
    // The village terraces: a sharp step where a wall holds it, a slope past its ends.
    const ends = smooth(70, 95, Math.abs(across));
    for (let t = 0; t < TERRACES.length; t++) {
      y += b * TSTEP * smooth(-0.05, 0.5 + 8 * ends, along - terrAt(t, across)) * (1 - 0.6 * ends);
    }
    return y;
  };
  // Level pads where the store, the elder and the jars stand.
  const pads = [];
  const height = (x, z) => {
    let y = baseHeight(x, z);
    for (const p of pads) {
      const k = 1 - smooth(p.r0, p.r1, Math.hypot(x - p.x, z - p.z));
      if (k > 0) y += (p.y - y) * k;
    }
    return y;
  };

  // ---- placements: the store (a small stone shop, its open front -z in the
  // model) stands on its own left of the tree, toward the open side; a stone
  // bench before it holds the year's bottles; the elder sits between it and
  // the trunk; the jars stand along the store's far side.
  const hutH = 2.8;
  const hutW = hutP.size.x * hutH, hutD = hutP.size.z * hutH;
  const hutAng = BACK - 1.75, hutR = span * 1.05;
  const hutPos = new Vector3(Math.cos(hutAng) * hutR, 0, Math.sin(hutAng) * hutR);
  // Level its pad at the lowest ground under its footprint, so no edge hangs.
  hutPos.y = Math.min(...[[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) =>
    baseHeight(hutPos.x + a * hutW * 0.55, hutPos.z + b * hutD * 0.55)));
  const viewDir = new Vector3(Math.cos(VIEW), 0, Math.sin(VIEW));
  const toTree = new Vector3(-hutPos.x, 0, -hutPos.z).normalize();
  const out = viewDir.clone().multiplyScalar(0.55).addScaledVector(toTree, 0.45).normalize(); // its open front
  let away = new Vector3(-out.z, 0, out.x);
  if (away.dot(toTree) > 0) away.negate();                                                  // its side away from the tree
  const hutRad = Math.hypot(hutW, hutD) * 0.5;
  pads.push({ x: hutPos.x, z: hutPos.z, r0: hutRad + 0.1, r1: hutRad + 1.8, y: hutPos.y });

  const front = hutPos.clone().addScaledVector(out, hutD * 0.5);
  const benchAt = front.clone().addScaledVector(out, 0.75).addScaledVector(away, -0.2);
  const elderAt = front.clone().addScaledVector(out, 1.5).addScaledVector(away, -(hutW * 0.5 + 0.7));
  elderAt.y = height(elderAt.x, elderAt.z);
  pads.push({ x: elderAt.x, z: elderAt.z, r0: 0.9, r1: 1.9, y: elderAt.y });

  const jarAt = [];
  {
    const n = data.jars.length;
    for (let i = 0; i < n; i++) {
      const col = Math.floor(i / 3), row = i % 3; // the newest nearest the store's front
      jarAt.push(hutPos.clone()
        .addScaledVector(away, hutW * 0.5 + 0.45 + col * 0.62 + (row % 2) * 0.12)
        .addScaledVector(out, hutD * 0.35 - row * 0.62));
    }
    if (n) {
      const mid = jarAt.reduce((a, p) => a.add(p), new Vector3()).multiplyScalar(1 / n);
      const ext = Math.max(...jarAt.map((p) => p.distanceTo(mid))) + 0.5;
      pads.push({ x: mid.x, z: mid.z, r0: ext, r1: ext + 1.4, y: height(mid.x, mid.z) });
    }
  }

  // The elder's own house, just behind the store, facing the tree.
  const homeH = 7;
  const homeAt = new Vector3(...(() => { const [x, z] = toWorld(2.8, -15); return [x, 0, z]; })());
  homeAt.y = baseHeight(homeAt.x, homeAt.z);
  pads.push({ x: homeAt.x, z: homeAt.z, r0: homeH * 0.55, r1: homeH * 0.55 + 1.6, y: homeAt.y });

  // More houses, scattered along each terrace behind its lane, clear of the
  // steps and of each other (seeded, so the village is the same every visit).
  const shelfHouses = [];
  {
    const taken = VILLAGE.map((v) => ({ a: v.across, o: v.out }));
    for (let k = 0; k < TERRACES.length; k++) { // no row above the top terrace: a lighter village
      const oMin = k < TERRACES.length ? TERRACES[k] + 8 : TERRACES[TERRACES.length - 1] + 34;
      const oMax = oMin + (k < TERRACES.length ? 5 : 12);
      const avoid = [...(STAIRS_AT[k + 1] || []), ...(STAIRS_AT[k + 2] || [])];
      for (let tries = 0, placed = 0; placed < 4 && tries < 80; tries++) {
        const a = (rng() - 0.5) * 160, o = oMin + rng() * (oMax - oMin);
        if (avoid.some((g) => Math.abs(a - g) < 7)) continue;
        if (k === 0 && Math.abs(a) < 16) continue; // keep the view over the tree's crown open
        if (taken.some((t) => Math.abs(t.a - a) < 15 && Math.abs(t.o - o) < 12)) continue;
        taken.push({ a, o });
        shelfHouses.push({ file: rng() < 0.5 ? 'house-a' : 'house-b', out: o, across: a, height: 7.5 + rng() * 1.5, turn: (rng() - 0.5) * 1.0 });
        placed++;
      }
    }
  }

  // The village: a level platform cut into the slope for each building.
  // Houses far up the slope use lighter copies of the same models.
  const villageAt = [...VILLAGE, ...shelfHouses].filter((v) => !LIGHT || v.out < 80 || v.file === 'chapel').map((v) => {
    const along = wallRho(Math.atan2(v.across, Rw + C)) - C + v.out;
    if ((v.out > 85 || LIGHT) && /^house-[ab]$/.test(v.file)) v = { ...v, file: `${v.file}-far` };
    const [x, z] = toWorld(along, v.across);
    const y = baseHeight(x, z);
    pads.push({ x, z, r0: v.height * 0.45, r1: v.height * 0.7, y });
    return { ...v, x, y, z };
  });
  villageAt.push({ file: 'house-a', height: homeH, x: homeAt.x, y: homeAt.y, z: homeAt.z, turn: 0, home: true });

  // ---- ground mesh: a polar grid, dense where the wall meets the bank
  const Rext = Math.max(Rw + 200, 1.7 * dist);
  const rWallMax = Math.hypot(R2 * Math.cos(PSI_WALL + 0.2) - C, R2 * Math.sin(PSI_WALL + 0.2)) + 2;
  {
    const radii = [];
    // Phones and small screens get a ground of about a quarter of the triangles.
    const q = LIGHT ? 2 : 1;
    for (let r = 0.05; r < Rw - 1.2; r += 0.3 * q) radii.push(r);
    for (let r = Rw - 1.2; r < rWallMax; r += 0.12 * q) radii.push(r);
    for (let r = rWallMax; r <= Rext; r += (r < 140 ? 0.6 : 3) * q) radii.push(r);
    const seg = LIGHT ? 240 : 480, pos = [], uv = [], idx = [];
    for (const r of radii) {
      for (let s = 0; s <= seg; s++) {
        const t = (s / seg) * Math.PI * 2, x = Math.cos(t) * r, z = Math.sin(t) * r;
        pos.push(x, height(x, z), z);
        uv.push(x, z);
      }
    }
    const row = seg + 1;
    for (let i = 0; i < radii.length - 1; i++) {
      for (let s = 0; s < seg; s++) { const a = i * row + s, b = a + row; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const { material } = await makeGroundMaterial({
      extent: Rext,
      trunkR: 0.11 * span,
      weights: (x, z, n) => {
        const r = Math.hypot(x, z), { psi, rho } = frame(x, z), b = sideFade(psi);
        const d = rho - wallRho(psi);
        const foot = Math.exp(-Math.abs(d + 0.6) / 0.9) * b * wallness(psi);          // stones at the wall's foot
        const hill = b * smooth(0.3, 3, d);                                            // the slope above it
        const patch = smooth(0.68, 0.82, n(x * 0.18, z * 0.18)); // rare pale patches
        const roots = smooth(span * 0.75, span * 0.2, r) * smooth(0.35, 0.65, n(x * 0.6 + 2, z * 0.6 - 4)); // stony ground about the roots
        const rocks = Math.max(foot * 0.85, hill * (0.6 + 0.4 * n(x * 0.07 + 9, z * 0.07)), patch * 0.35, roots * 0.45);
        const tuft = smooth(0.5, 0.72, n(x * 0.35 + 40, z * 0.35 - 3));
        const grass = Math.max(
          tuft * 0.75 * smooth(span * 0.7, span * 1.1, r) * (1 - 0.7 * foot),
          hill * 0.35 * smooth(0.45, 0.7, n(x * 0.12 - 5, z * 0.12 + 2)), // sparse, so the hill stays brown
        );
        const leaves = smooth(span * 0.95, span * 0.35, r) * (0.55 + 0.45 * n(x * 0.5, z * 0.5)) * 0.7;
        return [rocks, grass, leaves];
      },
    });
    const ground = new Mesh(geo, material);
    ground.receiveShadow = true;
    group.add(ground);
  }

  const flights = []; // every flight of steps, for the paths to join
  // A straight flight of rough stone steps against a wall, standing in front
  // of its face and climbing toward it; the wall stays whole. cols: the wall's
  // columns; pick chooses the column where the flight meets it.
  // Lanes join on the ground just in front of the lowest step and on the
  // terrace LANE_BACK metres behind the top one.
  const LANE_BACK = 2.2;
  const stairRng = makeRng('JadGhant/setting/steps');
  const frontFlight = async (cols, pick) => {
    const i = cols.reduce((b, c, k) => (pick(c) < pick(cols[b]) ? k : b), 0);
    const c = cols[i];
    const st = await buildFrontSteps({
      x: c.x, z: c.z, nx: c.nx, nz: c.nz, yb: c.yb, yt: c.yt, rng: stairRng, width: 1.3, height, topBack: LANE_BACK,
    });
    group.add(st.mesh);
    return { foot: st.foot, top: st.top };
  };

  // ---- the retaining wall: one continuous dry-stone wall across the slope,
  // dying into the bank at both ends where there is nothing left to hold.
  const wallEnds = [];
  {
    const cols = [];
    for (let psi = -PSI_WALL - 0.06; psi <= PSI_WALL + 0.06; psi += 0.06 / R2) {
      const rw = wallRho(psi);
      const foot = (rr) => toWorld(rr * Math.cos(psi) - C, rr * Math.sin(psi));
      const [x, z] = foot(rw), [fx, fz] = foot(rw - 0.4), [tx, tz] = foot(rw + 0.8);
      // Face normal: toward the arc's centre (the viewer's side), corrected for the wobble.
      const [ax, az] = foot(rw - 1), nl = Math.hypot(ax - x, az - z);
      cols.push({ x, z, nx: (ax - x) / nl, nz: (az - z) / nl, yb: height(fx, fz), yt: height(tx, tz), psi });
    }
    // The wall runs as far as the earth behind it steps up; past that the
    // bank widens into a slope and the wall, following its top, sinks into it.
    const run = cols.filter((c) => Math.abs(c.psi) <= PSI_WALL + 0.06);
    if (run.length > 2) {
      group.add(await buildRetainingWall(run));
      wallEnds.push(run[0], run[run.length - 1]);
    }
  }

  // ---- limestone: where the wall dies into the bank, and a few on the hill
  {
    // The right end's rock lies well to the right of the road that rounds
    // that end of the wall (the road passes about psi + 0.28), never on it.
    const rocks = wallEnds.map((c, i) => {
      const w = 2.4 + rng() * 0.6;
      if (i < wallEnds.length - 1) return [c.x - c.nx * 0.5, c.z - c.nz * 0.5, w, true];
      const psi = frame(c.x, c.z).psi + 0.6, rho = wallRho(psi) + 1.5;
      const [x, z] = toWorld(rho * Math.cos(psi) - C, rho * Math.sin(psi));
      return [x, z, w, true];
    });
    for (let i = 0; i < (LIGHT ? 0 : 7); i++) { // phones: no scattered hill rocks
      const psi = (rng() - 0.5) * 2.4, rr = wallRho(psi) + 5 + rng() * (Rhill - Rw - 10);
      const [x, z] = toWorld(rr * Math.cos(psi) - C, rr * Math.sin(psi));
      rocks.push([x, z, 2.5 + rng() * 3.5, false]);
    }
    rocks.forEach(([x, z, w, near]) => {
      if (Math.hypot(x - homeAt.x, z - homeAt.z) < homeH) return;
      const P = near ? rockP : rockFarP;
      const s = w / Math.max(P.size.x, P.size.z);
      const sy = s * (0.8 + rng() * 0.6);
      // Seat the rock on the lowest ground under its footprint so its
      // downhill side does not hang in the air.
      let low = height(x, z);
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4;
        low = Math.min(low, height(x + Math.cos(a) * w * 0.5, z + Math.sin(a) * w * 0.5));
      }
      const rock = place(new Mesh(P.geo, P.mat), {
        x, y: low - P.size.y * sy * (0.25 + rng() * 0.15), z,
        rotY: rng() * Math.PI * 2, scale: new Vector3(s, sy, s),
      });
      rock.castShadow = near && !LIGHT;
      group.add(rock);
    });
  }

  // ---- stones about the tree: thick near the roots, thinning outward, a few
  // flat ones; none where the store, the elder or the jars stand.
  {
    const spots = [];
    const clear = (x, z) => pads.every((p) => Math.hypot(x - p.x, z - p.z) > p.r0 + 0.2);
    for (let i = 0; spots.length < 280 && i < 2000; i++) {
      const a = rng() * Math.PI * 2, r = span * (0.17 + 0.95 * Math.pow(rng(), 1.7));
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!clear(x, z) || Math.abs(r - 0.36 * span) < 0.3) continue;
      const big = rng() < 0.03;
      const s = big ? 0.2 + rng() * 0.18 : 0.035 + 0.17 * Math.pow(rng(), 2.2) * (1.4 - r / (span * 1.2));
      spots.push({ x, z, s, flat: big || rng() < 0.25 });
    }
    // A ring of larger stones around the old tree, set by hand long ago:
    // the heart of the village.
    const ringR = 0.36 * span;
    const nRing = Math.round((2 * Math.PI * ringR) / 0.34);
    for (let k = 0; k < nRing; k++) {
      const a = (k / nRing) * Math.PI * 2 + (rng() - 0.5) * 0.04;
      const r = ringR + (rng() - 0.5) * 0.12;
      spots.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.2 + rng() * 0.08, flat: false });
    }
    group.add(await buildStones(spots, height));
  }

  // ---- the village on the hillside (from the VILLAGE list). Its models load
  // all at once and in the background, so the tree and the piazza show first
  // and the houses appear a moment later. Snapshots wait for all of it.
  const village = (async () => {
    const files = [...new Set(villageAt.map((v) => v.file))];
    const loaded = await Promise.all(files.map((f) => loadPart(`../village/${f}`).catch(() => null)));
    const parts = new Map(files.map((f, i) => [f, loaded[i]]));
    const houses = new Group();
    for (const v of villageAt) {
      const p = parts.get(v.file);
      if (!p) continue;
      // The models face +z; turn each toward the tree, then by its own turn.
      const rotY = Math.atan2(-v.x, -v.z) + (v.turn || 0);
      let low = v.y;
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, rr = v.height * 0.5;
        low = Math.min(low, height(v.x + Math.cos(a) * rr, v.z + Math.sin(a) * rr));
      }
      const m = place(new Mesh(p.geo, p.mat), { x: v.x, y: low - (v.home ? 0.1 : 0.25), z: v.z, rotY, scale: v.height });
      m.castShadow = !!v.home;
      houses.add(m);
    }
    group.add(houses);
  })().finally(() => document.body.classList.add('village'));
  if (new URLSearchParams(location.search).has('snapshot')) await village;

  // ---- the village terraces' walls, each with a flight of steps
  for (let t = 0; t < TERRACES.length; t++) {
    const cols = [];
    for (let a = -84; a <= 84; a += 0.4) {
      const along = terrAt(t, a), slope = (terrAt(t, a + 0.2) - terrAt(t, a - 0.2)) / 0.4;
      const nl = Math.hypot(1, slope);
      const [nx, nz] = toWorld(-1 / nl, slope / nl);
      const [x, z] = toWorld(along, a), [fx, fz] = toWorld(along - 0.4, a), [tx, tz] = toWorld(along + 0.8, a);
      cols.push({ x, z, nx, nz, yb: height(fx, fz), yt: height(tx, tz), a });
    }
    const gs = STAIRS_AT[t + 1];
    const w = await buildRetainingWall(cols, { amp: 0.12 });
    w.castShadow = false;
    group.add(w);
    flights[t + 1] = [];
    for (const g of gs) flights[t + 1].push({ ...(await frontFlight(cols, (c) => Math.abs(c.a - g))), g });
  }

  // ---- village lanes (none across the olive's square, which stays bare earth):
  // a road from the square's edge round the grove wall's right end and up the
  // first rise to the terrace's flights, then along every terrace and up to
  // each flight of the next.
  const laneXZ = []; // sampled centre lines, so nothing else is set on a lane
  {
    const lane = async (pts, w = 1.6) => {
      group.add(await buildPath(pts, height, w));
      const cv = new CatmullRomCurve3(pts.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');
      for (const p of cv.getSpacedPoints(Math.max(8, Math.round(cv.getLength() / 1.5)))) laneXZ.push([p.x, p.z]);
    };
    const mid = (a, b, k = 0.5) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    const at = (o, a) => toWorld(o, a);
    const pol = (rho, psi) => toWorld(rho * Math.cos(psi) - C, rho * Math.sin(psi));
    // Where the grove wall dies into the bank (its right end as seen from the
    // front), the road goes round on the ground: from just outside the stones
    // of the square, past the wall's end, then up the rise to the first
    // terrace's flights.
    const e = wallEnds[wallEnds.length - 1];
    if (e && (flights[1] || []).length) {
      const pe = frame(e.x, e.z).psi;
      const P0 = pol(R2 - 4, pe - 0.04);
      const k0 = Math.min(1, (1.3 * span) / Math.hypot(P0[0], P0[1]));
      const A = [P0[0] * k0, P0[1] * k0];
      const M1 = pol(R2 - 0.6, pe + 0.28);
      const byNear = (p) => [...flights[1]].sort((u, v) =>
        Math.abs(frame(...u.foot).across - frame(...p).across) - Math.abs(frame(...v.foot).across - frame(...p).across));
      const [nf, ...others] = byNear(M1);
      const fa = frame(...nf.foot), ma = frame(...M1);
      const M2 = at((fa.along + ma.along) / 2, (fa.across + ma.across) / 2);
      await lane([A, M1, M2, nf.foot], 2.0);
      // And on to the other flights of that wall, along the rise.
      for (const fo of others) {
        const oa = frame(...fo.foot), m2 = frame(...M2);
        await lane([M2, at((oa.along + m2.along) / 2 - 3, (oa.across + m2.across) / 2), fo.foot], 1.8);
      }
    }
    // Each terrace: one lane along it that passes over the top of every flight
    // coming up from below, and a branch from it to the foot of every flight
    // going up the next wall.
    const laneAt = (t, a) => at(terrAt(t, a) + LANE_BACK + 0.5 * Math.sin(a * 0.11 + t), a);
    for (let t = 0; t < TERRACES.length; t++) {
      const fixed = [];
      for (const f of flights[t + 1] || []) fixed.push({ a: frame(...f.top).across, p: f.top });
      const ups = (flights[t + 2] || []).map((nf) => {
        const a = frame(...nf.foot).across;
        const p = laneAt(t, a);
        fixed.push({ a, p });
        return { p, nf, a };
      });
      const pts = [];
      for (let a = -76; a <= 80; a += 6) if (!fixed.some((q) => Math.abs(q.a - a) < 3.5)) pts.push({ a, p: laneAt(t, a) });
      pts.push(...fixed);
      pts.sort((u, v) => u.a - v.a);
      await lane(pts.map((q) => q.p), 2.0);
      for (const { p, nf, a } of ups) {
        const fa = frame(...nf.foot).along, pa = frame(...p).along;
        await lane([p, at(pa + (fa - pa) * 0.5, a + 1.5), nf.foot], 1.8);
      }
    }
  }

  // ---- the oil store, standing on its own
  // The vine-covered pergola side (+z in the model) faces the grove and the
  // elder; the wine shelves face away.
  const hutRot = Math.atan2(out.x, out.z);
  const hut = place(new Mesh(hutP.geo, hutP.mat), { x: hutPos.x, y: hutPos.y - 0.06, z: hutPos.z, rotY: hutRot, scale: hutH });
  group.add(hut);

  // The bench and the year's bottles on it, January on the left as seen from the front.
  const vessels = [], oils = [];
  const oilBands = []; // difference view: oil added (green) or lost (red) since the earlier stats
  const prevMonth = new Map(((prev && prev.monthly) || []).map((m) => [m.month, m.contributions || 0]));
  const strataAt = []; // { g, prof, levelOf(stats), now } per vessel, for the week and month strata
  const BENCH_H = 0.46, benchLen = Math.max(1.6, 0.2 * data.bottles.length + 0.5);
  const right = new Vector3(out.z, 0, -out.x); // the viewer's right when facing the store
  {
    const bench = await buildStoneBench(benchLen, BENCH_H, 0.42);
    bench.position.set(benchAt.x, height(benchAt.x, benchAt.z) - 0.04, benchAt.z);
    bench.rotation.y = Math.atan2(-out.x, -out.z);
    group.add(bench);
  }
  const benchTop = height(benchAt.x, benchAt.z) - 0.04 + BENCH_H;
  const bottleH = 0.28;
  const bottleGlass = glassMaterial(bottleP.mat, 0xdde6da, 0.14);
  const bottleProf = innerProfile(bottleP.geo);
  const nB = data.bottles.length;
  data.bottles.forEach((b, i) => {
    const g = new Group();
    const along = (i - (nB - 1) / 2) * 0.2 - 0.15;
    g.position.copy(benchAt).addScaledVector(right, -along).addScaledVector(out, (i % 2) * 0.06 - 0.03).setY(benchTop);
    g.rotation.y = rng() * 6.28;
    g.scale.setScalar(bottleH);
    const glass = new Mesh(bottleP.geo, bottleGlass);
    glass.renderOrder = 2;
    glass.castShadow = true;
    g.add(glass);
    const level = bottleLevel(b.c, data.ref);
    if (level > 0) { const o = oilBody(bottleProf, level, 0.03, oilColour(b.age)); g.add(o); oils.push(o); }
    if (prev) {
      const before = bottleLevel(prevMonth.get(b.month) || 0, data.ref);
      if (Math.abs(level - before) > 1e-4) {
        const band = oilBand(bottleProf, Math.max(0.03, Math.min(level, before)), Math.max(level, before), level > before ? '#4dff6e' : '#ff4545');
        g.add(band);
        band.userData.age = 1;
        oilBands.push(band);
      }
    }
    strataAt.push({ g, prof: bottleProf, lo: 0.03, now: level, levelOf: (s) => bottleLevel(((s.monthly || []).find((m) => m.month === b.month) || {}).contributions || 0, data.ref) });
    group.add(g);
    vessels.push(g);
  });

  // The lamp at the bench's end, lit while a streak is alive.
  {
    const lamp = makeLamp(data.streak >= 3);
    lamp.position.copy(benchAt).addScaledVector(right, -(benchLen / 2 - 0.12)).setY(benchTop);
    lamp.rotation.y = hutRot;
    lamp.scale.setScalar(1.15);
    group.add(lamp);
  }

  // Yearly jars along the store's far side, the newest nearest its front.
  // A worked year's jar is a full-sized one; a quiet year's is smaller and paler.
  [...data.jars].reverse().forEach((j, i) => {
    const p = jarAt[i];
    const mat = jarP.mat.clone();
    const tone = j.c > 0 ? 0.9 - 0.04 * Math.min(5, j.age) : 1.05;
    mat.color.setRGB(tone, tone * 0.97, tone * 0.95);
    const jar = place(new Mesh(jarP.geo, mat), {
      x: p.x, y: height(p.x, p.z) - 0.03, z: p.z, rotY: rng() * 6.28, scale: (j.c > 0 ? 0.58 + 0.14 * Math.sqrt(j.k) : 0.5) + rng() * 0.04,
    });
    jar.rotation.z = (rng() - 0.5) * 0.03;
    group.add(jar);
    vessels.push(jar);
  });

  // The elder on a low straw stool between the store and the old tree, the
  // demijohn of this month at his side.
  const face = VIEW - 0.25; // toward the viewer, turned a little toward the tree
  let scholar = null; // { at, fwd } of the scholar's jar, for ?look=scholar
  {
    const fwd = new Vector3(Math.cos(face), 0, Math.sin(face));
    group.add(place(new Mesh(stoolP.geo, stoolP.mat), {
      x: elderAt.x, y: elderAt.y, z: elderAt.z, rotY: Math.PI / 2 - face + 0.2, scale: new Vector3(0.36, 0.46, 0.36),
    }));
    group.add(place(new Mesh(elderP.geo, elderP.mat), {
      x: elderAt.x + fwd.x * 0.14, y: elderAt.y - 0.03, z: elderAt.z + fwd.z * 0.14, rotY: Math.PI / 2 - face, scale: 1.25,
    }));
    const right = new Vector3(-fwd.z, 0, fwd.x).negate(); // his right hand
    const p = elderAt.clone().addScaledVector(right, 0.68).addScaledVector(fwd, 0.25);
    const g = new Group();
    g.position.set(p.x, height(p.x, p.z), p.z);
    g.rotation.y = rng() * 6.28;
    g.scale.setScalar(0.58);
    const shell = new Mesh(demiP.geo, glassMaterial(demiP.mat, 0xd9e6d2, 0.2));
    shell.renderOrder = 2;
    shell.castShadow = true;
    g.add(shell);
    // The basket hides the lower body, so the level shows on the glass
    // shoulder above it: any work this month already shows as a sliver.
    const demiLevel = (c) => 0.5 + 0.34 * Math.sqrt(clamp01(c / data.ref));
    const demiProf = innerProfile(demiP.geo, 48, 0.12);
    if (data.current > 0) {
      const o = oilBody(demiProf, demiLevel(data.current), 0.04, oilColour(0));
      g.add(o);
      oils.push(o);
    }
    // With earlier stats (prev): the band between yesterday's level and today's for
    // the difference view, and the demijohn that whatsnew.js fills from one to the other.
    if (prev) {
      const pl = prev.monthly && prev.monthly[prev.monthly.length - 1];
      const sl = stats.monthly && stats.monthly[stats.monthly.length - 1];
      const before = pl && sl && pl.month === sl.month ? Math.max(0, pl.contributions || 0) : 0;
      const from = before > 0 ? demiLevel(before) : 0.04, to = data.current > 0 ? demiLevel(data.current) : 0.04;
      if (Math.abs(to - from) > 1e-4) {
        const band = oilBand(demiProf, Math.min(from, to), Math.max(from, to), to > from ? '#4dff6e' : '#ff4545');
        g.add(band);
        band.userData.age = 1;
        oilBands.push(band);
      }
      if (data.current > 0 && to > from) {
        const o = oils[oils.length - 1];
        group.userData.demijohn = {
          oil: o, anchor: g, from, to,
          setLevel(f) {
            const tmp = oilBody(demiProf, from + (to - from) * f, 0.04, oilColour(0));
            o.geometry.dispose();
            o.geometry = tmp.geometry;
            tmp.material.dispose();
          },
        };
      }
    }
    {
      const sl = stats.monthly && stats.monthly[stats.monthly.length - 1];
      strataAt.push({
        g, prof: demiProf, lo: 0.04, now: data.current > 0 ? demiLevel(data.current) : 0.04,
        levelOf: (s) => {
          const pl = s.monthly && s.monthly[s.monthly.length - 1];
          const c = pl && sl && pl.month === sl.month ? Math.max(0, pl.contributions || 0) : 0;
          return c > 0 ? demiLevel(c) : 0.04;
        },
      });
    }
    group.add(g);
    vessels.push(g);

    // The scholar's jar at his left hand, mirrored from the demijohn: the
    // citations of the owner's research soak into the clay of a sealed jar.
    if (data.publications > 0) {
      const sp = elderAt.clone().addScaledVector(right, -0.7).addScaledVector(fwd, 0.2);
      const gy = height(sp.x, sp.z);
      scholar = { at: new Vector3(sp.x, gy, sp.z), fwd };
      const S = 0.5;
      const sg = new Group();
      sg.position.set(sp.x, gy - 0.02, sp.z);
      sg.rotation.y = rng() * 6.28;
      sg.scale.setScalar(S);
      const clay = jarP.mat.clone();
      clay.color.setRGB(0.94, 0.8, 0.72); // a little warmer than the yearly jars
      const jar = new Mesh(jarP.geo, clay);
      jar.castShadow = jar.receiveShadow = true;
      sg.add(jar);

      // Seal: a flat disc of darker clay on the rim with a small olive on top (an emblem, no text).
      const pos = jarP.geo.getAttribute('position');
      const rim = [];
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.94) rim.push(Math.hypot(pos.getX(i), pos.getZ(i)));
      rim.sort((a, b) => a - b);
      const rimR = rim.length ? rim[Math.floor(rim.length * 0.9)] : 0.12;
      const sealMat = new MeshStandardMaterial({ color: 0x6b3a22, roughness: 0.9, metalness: 0 });
      const seal = new Mesh(new CylinderGeometry(rimR * 1.08, rimR * 1.12, 0.045, 28), sealMat);
      seal.position.y = 1.0 + 0.0225;
      seal.castShadow = true;
      sg.add(seal);
      const olive = new Mesh(new SphereGeometry(1, 16, 12),
        new MeshStandardMaterial({ color: 0x2f3a14, roughness: 0.45, metalness: 0 }));
      olive.scale.set(rimR * 0.13, rimR * 0.2, rimR * 0.13);
      olive.position.y = 1.045 + rimR * 0.16;
      olive.castShadow = true;
      sg.add(olive);
      group.add(sg);
      vessels.push(sg);

      // Oil in the clay: a shell a hair larger than the jar, darkest at the
      // foot and fading out at a ragged tide line, the way oil wicks up
      // porous terracotta. The jar geometry spans y 0..1, so the level is in
      // the shell's own space and survives any later move of the setting.
      if (data.citations > 0) {
        const frac = 0.12 + 0.78 * Math.min(1, Math.log1p(data.citations) / Math.log1p(150));
        const col = new Color(0x3b2a12); // oil-darkened clay, a deep olive brown
        const stainMat = new MeshStandardMaterial({
          color: col, emissive: oilColour(14), emissiveIntensity: 0, roughness: 0.32, metalness: 0,
          transparent: true, opacity: 0.7, depthWrite: false,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        });
        stainMat.onBeforeCompile = (sh) => {
          sh.uniforms.uLevel = { value: frac };
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vJarP;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJarP = position;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vJarP;\nuniform float uLevel;')
            .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
              float ang = atan(vJarP.z, vJarP.x);
              float edge = uLevel + 0.03 * sin(ang * 3.0 + 1.3) + 0.018 * sin(ang * 7.0 + 0.4) + 0.008 * sin(ang * 17.0);
              float soak = 1.0 - smoothstep(edge - 0.09, edge + 0.01, vJarP.y);
              soak *= 0.75 + 0.25 * (1.0 - smoothstep(0.0, uLevel, vJarP.y));
              if (soak < 0.01) discard;
              diffuseColor.a *= soak;`);
        };
        const stain = new Mesh(jarP.geo, stainMat);
        stain.scale.setScalar(1.004);
        stain.position.y = 0.5 * (1 - 1.004); // grow around the jar's centre
        stain.renderOrder = 1;
        sg.add(stain);
        oils.push(stain);
      }
    }
  }

  // ---- a tap on any vessel lights the oil from within (see oil-glow.js).
  // Registered here, before main.js adds its tree tap, so a tap on the oil
  // does not also open the sap view.
  if (controls) {
    group.updateMatrixWorld(true);
    const glow = makeOilClickable({
      targets: vessels, oils, camera: controls.object, dom: controls.domElement,
      lightAt: benchAt.clone().setY(benchTop + 0.6).addScaledVector(out, 0.5),
    });
    group.add(glow.object);
    group.userData.oilGlow = glow; // main.js closes it when the difference view opens
    if (new URLSearchParams(location.search).has('glow')) glow.set(true);
  }

  // ---- the camera: an arc of about 120 degrees in front of the wall, never
  // behind it or straight down; auto-rotate sways back and forth inside it.
  if (controls) {
    const az0 = Math.atan2(0.62, 0.76); // OrbitControls' azimuth of the default view
    const half = Math.PI / 3;
    controls.minAzimuthAngle = az0 - half;
    controls.maxAzimuthAngle = az0 + half;
    controls.minPolarAngle = Math.max(controls.minPolarAngle, Math.PI * 0.3);
    controls.maxDistance = Math.min(controls.maxDistance, 1.3 * dist);
    controls.addEventListener('change', () => {
      const a = controls.getAzimuthalAngle(), s = Math.abs(controls.autoRotateSpeed);
      if (a >= controls.maxAzimuthAngle - 0.01) controls.autoRotateSpeed = a > az0 ? -s : s;
      else if (a <= controls.minAzimuthAngle + 0.01) controls.autoRotateSpeed = a < az0 ? s : -s;
    });
  }

  // Inspection views for local checks: ?look=store, jars, elder, scholar, wall, steps or low
  // (a grazing view of the tree's foot from the downhill side).
  const look = new URLSearchParams(location.search).get('look');
  if (controls && look) {
    controls.minDistance = 0.3;
    controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity;
    controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI;
    const view = (tgt, from) => { controls.target.copy(tgt); controls.object.position.copy(from); };
    const up = (v, y) => v.clone().setY(v.y + y);
    if (look === 'store') view(up(front, 1.0), up(front, 1.2).addScaledVector(out, 3.4));
    else if (look === 'jars' && jarAt.length) {
      const mid = jarAt.reduce((a, p) => a.add(p), new Vector3()).multiplyScalar(1 / jarAt.length);
      mid.y = height(mid.x, mid.z);
      view(up(mid, 0.5), up(mid, 1.6).addScaledVector(out, 3.2));
    } else if (look === 'elder') {
      view(up(elderAt, 0.7), up(elderAt, 1.0).add(new Vector3(Math.cos(face) * 3.2, 0, Math.sin(face) * 3.2)));
    } else if (look === 'scholar' && scholar) {
      view(up(scholar.at, 0.28), up(scholar.at, 0.55).addScaledVector(scholar.fwd, 1.5));
    } else if (look === 'wall') {
      const [x, z] = toWorld(Rw - 0.5, 0);
      view(new Vector3(x, 0.9, z), new Vector3(x - bx * 5, 1.4, z - bz * 5));
    } else if ((look === 'end0' || look === 'end1') && wallEnds.length) {
      const c = wallEnds[look === 'end0' ? 0 : 1];
      view(new Vector3(c.x, c.yb + 0.6, c.z), new Vector3(c.x + c.nx * 5 - c.nz * 2, c.yb + 2.2, c.z + c.nz * 5 + c.nx * 2));
    } else if (look === 'steps' && flights[1]?.length) {
      // The first flight of steps up the first village terrace's wall.
      const f = flights[1][0];
      const [fx, fz] = f.foot, [tx, tz] = f.top;
      const mx = (fx + tx) / 2, mz = (fz + tz) / 2, dx = fx - tx, dz = fz - tz, l = Math.hypot(dx, dz) || 1;
      const hy = height(fx, fz);
      view(new Vector3(mx, hy + 0.9, mz), new Vector3(mx + (dx / l) * 7, hy + 2.6, mz + (dz / l) * 7));
    } else if (look === 'low') {
      view(new Vector3(0, 0.3, 0), new Vector3(-bx * 4.5, 0.25, -bz * 4.5));
    }
    controls.update();
  }

  // Week and month tiers: stacked slices of oil, one per earlier day, each in
  // the colour of its age. snaps: [{ age, stats }] newest first, the first
  // being yesterday (whose slice the day view already has). Returns the bands,
  // hidden, each with userData.age.
  const oilStrata = (snaps) => {
    const out = [];
    for (const v of strataAt) {
      let upper = v.now;
      snaps.forEach((sn, k) => {
        const lower = v.levelOf(sn.stats);
        if (k > 0 && Math.abs(upper - lower) > 1e-4) {
          const band = oilBand(v.prof, Math.max(v.lo, Math.min(upper, lower)), Math.max(upper, lower), upper > lower ? ageHex(sn.age) : LOSS_OLD);
          band.userData.age = sn.age;
          v.g.add(band);
          out.push(band);
        }
        upper = lower;
      });
    }
    return out;
  };
  group.userData = { ...group.userData, wall: Rw, hill: Rhill, H, oilBands, oilStrata };
  return group;
}
