// A dry-stone retaining wall as ONE continuous mesh: it follows a path across
// the slope, leans back into the earth it holds (batter), and its face and
// capstones are pushed in and out by the height map of a photo-scanned
// limestone wall (Poly Haven "stone_wall", CC0; see textures/wall/CREDITS.txt),
// so the stones have real relief and a ragged top line. The 2 m scan is
// sampled at two offsets blended by slow noise, on the GPU and in the
// geometry alike, so its repeat does not show along the wall.
// Also: small limestone stones, instanced, for the ground around the tree.
// Built by Eng. Jad Ghantous
import {
  Mesh, InstancedMesh, BufferGeometry, BoxGeometry, Float32BufferAttribute, IcosahedronGeometry, MeshStandardMaterial,
  TextureLoader, RepeatWrapping, SRGBColorSpace, NoColorSpace, Vector2, Vector3, Matrix4, Quaternion, Euler,
  Color, DoubleSide, CatmullRomCurve3,
} from 'three';
import { makeNoise } from './ground.js';

// Phones and small screens: the same rule as main.js. 512 px textures, no shadows cast.
const LIGHT = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
const MS = LIGHT ? '-m' : '';

const TILE = 2.0; // metres covered by one tile of the scan
const OFF = [0.43, 0.61]; // second sampling of the scan, offset only (keeps the tangent frame)

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Every wall, flight and lane asks for the same few images: load each once.
const texCache = new Map(), heightCache = new Map();
function loadTex(url, srgb) {
  if (!texCache.has(url)) texCache.set(url, loadTexOnce(url, srgb));
  return texCache.get(url);
}
function loadHeight(url) {
  if (!heightCache.has(url)) heightCache.set(url, loadHeightOnce(url));
  return heightCache.get(url);
}

async function loadTexOnce(url, srgb) {
  const t = await new TextureLoader().loadAsync(url);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = 8;
  return t;
}

async function loadHeightOnce(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const { data, width: w, height: h } = g.getImageData(0, 0, c.width, c.height);
  // Bilinear, wrapped, in texture uv (v up, as three.js flips images).
  return (u, v) => {
    const fx = (((u % 1) + 1) % 1) * w - 0.5, fy = (((1 - v) % 1 + 1) % 1) * h - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const px = (x, y) => data[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;
    const a = px(x0, y0), b = px(x0 + 1, y0), c2 = px(x0, y0 + 1), d = px(x0 + 1, y0 + 1);
    return (a + (b - a) * tx) * (1 - ty) + (c2 + (d - c2) * tx) * ty;
  };
}

async function wallMaterial() {
  const [col, nrm] = await Promise.all([
    loadTex(`textures/wall/stone_wall_col${MS}.webp`, true), loadTex(`textures/wall/stone_wall_nrm${MS}.webp`, false),
  ]);
  const mat = new MeshStandardMaterial({
    map: col, normalMap: nrm, normalScale: new Vector2(0.5, 0.5), roughness: 1, metalness: 0,
    color: new Color(0.86, 0.82, 0.76), side: DoubleSide,
  });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec2 aUvB;\nattribute float aMix;\nvarying vec2 vUvB;\nvarying float vMix;\n'
      + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vUvB = aUvB;\n  vMix = aMix;');
    sh.fragmentShader = 'varying vec2 vUvB;\nvarying float vMix;\nvec4 wN;\nvec4 wC;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
  wC = mix(texture2D(map, vMapUv), texture2D(map, vUvB), vMix);
  wN = mix(texture2D(normalMap, vNormalMapUv), texture2D(normalMap, vUvB), vMix);
  diffuseColor.rgb *= wC.rgb * mix(1.0, wN.a, 0.75);
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix(0.8, 1.0, wC.a);')
      .replace('#include <normal_fragment_maps>', `
  vec3 mapN = wN.xyz * 2.0 - 1.0;
  mapN.xy *= normalScale;
  normal = normalize( tbn * mapN );
`);
  };
  mat.customProgramCacheKey = () => 'olive-wall';
  return mat;
}

/**
 * columns: points along the wall, in order, each
 *   { x, z, nx, nz, yb, yt }: foot position on the face line, the unit normal
 *   of the face (toward the viewer), the ground level in front (yb) and the
 *   level of the earth it holds back (yt).
 * Returns a Mesh.
 */
export async function buildRetainingWall(columns, { batter = 0.12, amp = 0.15, capDepth = 0.7, seed = 23 } = {}) {
  const [mat, hmap] = await Promise.all([wallMaterial(), loadHeight('textures/wall/stone_wall_disp.png')]);
  const n2 = makeNoise(seed);
  const FACE = 30, CAP = 7, rows = FACE + CAP + 1;
  const pos = [], uvA = [], uvB = [], mixA = [], idx = [];
  let s = 0;
  columns.forEach((c, i) => {
    if (i > 0) s += Math.hypot(c.x - columns[i - 1].x, c.z - columns[i - 1].z);
    const base = c.yb - 0.25, top = c.yt + 0.07, hgt = Math.max(0.05, top - c.yb);
    const u = s / TILE;
    for (let j = 0; j < rows; j++) {
      // Face rows from the buried foot to the top edge, then the cap back into the bank.
      let y, back, dir; // back: set back from the foot line; dir: 0 = out of the face, 1 = up
      if (j <= FACE) {
        y = base + (top - base) * (j / FACE);
        back = batter * Math.max(0, y - c.yb);
        dir = j === FACE ? 0.5 : 0;
      } else {
        const k = (j - FACE) / CAP;
        y = top - 0.12 * k * k;
        back = batter * hgt + capDepth * k;
        dir = 1;
      }
      const v = (y + (back - batter * Math.max(0, y - c.yb))) / TILE; // the cap continues the face's v over the edge
      const m = smooth(0.42, 0.58, n2(s * 0.22 + 7, y * 0.3 - 2, 2));
      const d = (1 - m) * hmap(u, v) + m * hmap(u + OFF[0], v + OFF[1]);
      const push = amp * (d - 0.35);
      const out = push * (1 - dir), up = push * dir * 0.8;
      pos.push(c.x - c.nx * back + c.nx * out, y + up, c.z - c.nz * back + c.nz * out);
      uvA.push(u, v); uvB.push(u + OFF[0], v + OFF[1]); mixA.push(m);
    }
  });
  for (let i = 0; i < columns.length - 1; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j, b = a + rows;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvA, 2));
  geo.setAttribute('aUvB', new Float32BufferAttribute(uvB, 2));
  geo.setAttribute('aMix', new Float32BufferAttribute(mixA, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Make sure the face's normals point toward the viewer, whatever the path's direction.
  const nrm = geo.getAttribute('normal');
  const c0 = columns[Math.floor(columns.length / 2)], k0 = Math.floor(columns.length / 2) * rows + 10;
  if (nrm.getX(k0) * c0.nx + nrm.getZ(k0) * c0.nz < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = !LIGHT; mesh.receiveShadow = true;
  return mesh;
}

/**
 * Small limestone stones lying on the ground, half sunk.
 * spots: [{ x, z, s, flat }] (s: size in metres); height(x, z): ground level.
 */
export async function buildStones(spots, height, seed = 5) {
  // Own copies (same image): the repeat below must not change the shared wall textures.
  const [col, nrm] = (await Promise.all([
    loadTex(`textures/wall/stone_wall_col${MS}.webp`, true), loadTex(`textures/wall/stone_wall_nrm${MS}.webp`, false),
  ])).map((t) => t.clone());
  // A small patch of one scanned stone's face covers each stone.
  for (const t of [col, nrm]) t.repeat.set(0.16, 0.16);
  // One angular stone, shared by every instance: few facets, broken by noise.
  const geo = new IcosahedronGeometry(1, 1);
  const n3 = makeNoise(seed);
  const p = geo.getAttribute('position'), v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.7 + 0.55 * n3(v.x * 1.7 + 4, v.z * 1.7 + v.y * 0.9, 2);
    v.multiplyScalar(k);
    if (v.y < 0) v.y *= 0.55; // flatter underneath, as stones settle
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({
    color: 0xffffff, map: col, roughness: 0.95, metalness: 0, normalMap: nrm, normalScale: new Vector2(0.7, 0.7),
    flatShading: true,
  });
  const mesh = new InstancedMesh(geo, mat, spots.length);
  const m4 = new Matrix4(), q = new Quaternion(), e = new Euler(), c = new Color();
  spots.forEach((sp, i) => {
    const h = sp.s * (sp.flat ? 0.3 : 0.5 + 0.25 * n3(i * 3.1, 1.7, 1));
    e.set((n3(i, 2, 1) - 0.5) * 0.4, n3(i, 5, 1) * 12.6, (n3(i, 8, 1) - 0.5) * 0.4);
    q.setFromEuler(e);
    m4.compose(new Vector3(sp.x, height(sp.x, sp.z) - h * 0.45, sp.z), q, new Vector3(sp.s, h, sp.s * (0.7 + 0.5 * n3(i, 11, 1))));
    mesh.setMatrixAt(i, m4);
    const tone = 0.42 + 0.26 * n3(i * 1.7, 3, 1);
    mesh.setColorAt(i, c.setRGB(tone, tone * 0.93, tone * 0.85));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = !LIGHT; mesh.receiveShadow = true;
  return mesh;
}

/**
 * A low dry-stone bench (len x h x depth metres), its base at y = 0, centred
 * on x/z, long side along x. The same scanned limestone, projected in metres
 * on each face so the stones keep their size.
 */
export async function buildStoneBench(len, h, depth) {
  const [col, nrm] = await Promise.all([
    loadTex(`textures/wall/stone_wall_col${MS}.webp`, true), loadTex(`textures/wall/stone_wall_nrm${MS}.webp`, false),
  ]);
  const geo = new BoxGeometry(len, h, depth, 1, 1, 1);
  geo.translate(0, h / 2, 0);
  const p = geo.getAttribute('position'), n = geo.getAttribute('normal'), uv = geo.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const [u, v] = ax > 0.5 ? [p.getZ(i), p.getY(i)] : ay > 0.5 ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
    uv.setXY(i, u / TILE + 0.21, v / TILE + 0.33);
  }
  const mat = new MeshStandardMaterial({
    map: col, normalMap: nrm, normalScale: new Vector2(0.9, 0.9), roughness: 0.95, metalness: 0, color: new Color(0.86, 0.82, 0.76),
  });
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = !LIGHT; mesh.receiveShadow = true;
  return mesh;
}

/**
 * A paved stone path draped over the ground: points are [x, z] control
 * points (a smooth curve is run through them), height(x, z) the ground.
 */
export async function buildPath(points, height, width = 2.4) {
  // A packed earth track, worn smooth by feet and mules (Poly Haven
  // "dirt_floor", CC0; 3 m a tile), fading into the ground at both edges
  // instead of ending in a hard line. Plain earth, so it never reads as the
  // stone of the walls.
  const ROAD = 3;
  const [col, nrm] = await Promise.all([
    loadTex(`textures/road/dirt_floor_col${MS}.webp`, true), loadTex(`textures/road/dirt_floor_nrm${MS}.webp`, false),
  ]);
  const curve = new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');
  const n = Math.max(8, Math.round(curve.getLength() / 0.6)), ACROSS = 4;
  const pos = [], uv = [], edge = [], idx = [];
  let s = 0, prev = null;
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n);
    if (prev) s += p.distanceTo(prev);
    prev = p;
    const sx = -t.z, sz = t.x, l = Math.hypot(sx, sz) || 1;
    for (let j = 0; j <= ACROSS; j++) {
      const o = (j / ACROSS - 0.5) * width;
      const x = p.x + (sx / l) * o, z = p.z + (sz / l) * o;
      pos.push(x, height(x, z) + 0.04, z);
      uv.push(s / ROAD, o / ROAD + 0.5);
      edge.push(j / ACROSS);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < ACROSS; j++) {
      const a = i * (ACROSS + 1) + j, b = a + ACROSS + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('aEdge', new Float32BufferAttribute(edge, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({
    map: col, normalMap: nrm, normalScale: new Vector2(1, 1), roughness: 0.95, metalness: 0,
    color: new Color(0.88, 0.84, 0.8), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aEdge;\nvarying float vEdge;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vEdge = aEdge;');
    sh.fragmentShader = 'varying float vEdge;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  // Ragged edges: the cobbles give out unevenly into the soil.
  float e = min(vEdge, 1.0 - vEdge) * 2.0;
  diffuseColor.a *= smoothstep(0.08, 0.5, e + (sampledDiffuseColor.r - 0.45) * 0.5);`);
  };
  mat.customProgramCacheKey = () => 'olive-road';
  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * A straight flight of rough stone steps standing in front of a wall,
 * perpendicular to it and climbing toward it, the top step level with the
 * wall's top; the wall stays whole behind it. Each tread is a slab of
 * irregular stone resting on a solid mass of rough dry-stone, with a low
 * cheek wall on either side, so the flight is built, not floating.
 * x, z: the wall's foot line where the flight meets it; nx, nz: the unit
 * normal of the wall's face (toward the viewer); yb: ground level in front of
 * the wall; yt: the level of the earth it holds; height(x, z): the ground
 * (optional; yb is used when absent); topBack: how far behind the wall the
 * lane joins the top.
 * Returns { mesh, foot: [x, z], top: [x, z] } (foot: on the ground just in
 * front of the lowest step).
 */
export async function buildFrontSteps({
  x, z, nx, nz, yb, yt, rng = Math.random, width = 1.3, height = null,
  batter = 0.12, rise = 0.22, tread = 0.35, topBack = 2.2,
}) {
  const [col, nrm] = await Promise.all([
    loadTex(`textures/wall/stone_wall_col${MS}.webp`, true), loadTex(`textures/wall/stone_wall_nrm${MS}.webp`, false),
  ]);
  const gy = (px, pz) => (height ? height(px, pz) : yb);
  const tx = nz, tz = -nx; // across the flight (right-handed with up and n)
  // The wall's face at the flight's top: it leans back into the bank.
  const face = batter * Math.max(0, yt - yb);
  const fx = x - nx * face, fz = z - nz * face;
  const P = (d, l) => [fx + nx * d + tx * l, fz + nz * d + tz * l]; // d out of the face, l sideways
  const top = yt + 0.03;
  let n = Math.max(3, Math.round((top - yb) / rise)), yg = yb;
  for (let pass = 0; pass < 3; pass++) {
    yg = Math.min(yb, gy(...P(n * tread, 0)));
    n = Math.min(16, Math.max(3, Math.round((top - yg) / rise)));
  }
  const rs = (top - yg) / n;

  const pos = [], uv = [], idx = [];
  // One rough block: centre (d, l, y), size (D deep, W wide, Hh tall); every
  // corner position is jittered once, so the block's faces stay closed.
  const block = (d, l, y, D, W, Hh, jh, jv, uo, vo) => {
    const box = new BoxGeometry(W, Hh, D, 2, 1, 2);
    const bp = box.getAttribute('position'), bn = box.getAttribute('normal');
    const jit = new Map(), k0 = pos.length / 3;
    for (let q = 0; q < bp.count; q++) {
      const lx = bp.getX(q), ly = bp.getY(q), lz = bp.getZ(q);
      const key = `${lx.toFixed(3)},${ly.toFixed(3)},${lz.toFixed(3)}`;
      if (!jit.has(key)) jit.set(key, [(rng() - 0.5) * jh, (rng() - 0.5) * jv, (rng() - 0.5) * jh]);
      const [jx, jy, jz] = jit.get(key);
      const [wx, wz] = P(d + lz + jz, l + lx + jx);
      pos.push(wx, y + ly + jy, wz);
      const ax = Math.abs(bn.getX(q)), ay = Math.abs(bn.getY(q));
      const [a, b] = ay > 0.5 ? [lx, lz] : ax > 0.5 ? [lz, ly] : [lx, ly];
      uv.push(uo + a / TILE, vo + b / TILE);
    }
    const bi = box.getIndex();
    for (let q = 0; q < bi.count; q++) idx.push(k0 + bi.getX(q));
    box.dispose();
  };

  for (let k = n; k >= 1; k--) {
    const yk = yg + k * rs + (rng() - 0.5) * 0.02;
    const back = (n - k) * tread - (k === n ? 0.45 : 0.02);  // the top step is bedded into the wall
    const front = (n - k + 1) * tread - 0.04;                 // the mass's riser
    // The lowest ground under this step, so no side hangs in the air.
    let low = yk;
    for (const dd of [back + 0.05, front]) for (const ll of [-width / 2 - 0.3, 0, width / 2 + 0.3]) low = Math.min(low, gy(...P(dd, ll)));
    const yLow = low - 0.3, T = 0.11 + rng() * 0.04;
    const uo = rng() * 4, vo = rng() * 4;
    // The solid dry-stone mass under the tread.
    block((back + front) / 2, 0, (yLow + yk - T) / 2, front - back, width - 0.04, yk - T - yLow + 0.02, 0.07, 0.04, uo, vo);
    // The tread: a rough slab, its nosing a little proud of the riser.
    const Ls = width + 0.06 + rng() * 0.1, Ds = front - back + 0.1 + rng() * 0.04;
    block((back + front) / 2 + 0.03, (rng() - 0.5) * 0.05, yk - T / 2, Ds, Ls, T, 0.05, 0.03, uo + 1.3, vo + 0.7);
    // A low cheek wall each side, a stone or two high above the tread.
    for (const sgn of [-1, 1]) {
      const hh = yk + 0.1 + rng() * 0.08 - yLow, cw = 0.26 + rng() * 0.08;
      block((back + front) / 2 + 0.02, sgn * (width / 2 + cw / 2 - 0.02), yLow + hh / 2, front - back + 0.14, cw, hh, 0.07, 0.04, uo + 2.1 * sgn, vo + 1.9);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({
    map: col, normalMap: nrm, normalScale: new Vector2(1, 1), roughness: 0.95, metalness: 0,
    color: new Color(0.76, 0.72, 0.66),
  });
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = !LIGHT; mesh.receiveShadow = true;
  return { mesh, foot: P(n * tread + 0.7, 0), top: [x - nx * topBack, z - nz * topBack] };
}
