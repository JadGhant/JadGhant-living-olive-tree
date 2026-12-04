// Mediterranean soil for the olive: red-brown terra rossa with ochre patches,
// fine cracks, pebbles and a detail normal map so it catches the low sun,
// plus a few real limestone stones half buried in it.
// Built by Eng. Jad Ghantous
import {
  CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace, InstancedMesh, IcosahedronGeometry,
  BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, Matrix4, Vector3, Quaternion, Euler, Color, Group,
} from 'three';
import { makeRng } from './rng.js';
import { makeNoise, fbm } from './textures.js';

const mix = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/**
 * Tileable colour + normal maps. `tone` shifts the colour: 0 dry field, 1 the
 * darker, worked earth under the canopy.
 */
export function makeEarthTextures(size = 512, tone = 0) {
  const N = size;
  const noise = makeNoise('earth');
  const noise2 = makeNoise('earth-ochre');
  const rng = makeRng('earth-pebbles');
  const h = new Float32Array(N * N);
  const col = new Float32Array(N * N * 3);

  // Tileable cellular noise for the crack network (F2 - F1 of jittered points).
  const cells = 9;
  const pts = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([(i + rng()) / cells, (j + rng()) / cells]);
  const crack = (u, v) => {
    let f1 = 9, f2 = 9;
    const ci = Math.floor(u * cells), cj = Math.floor(v * cells);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const [px, py] = pts[(((cj + dj) % cells + cells) % cells) * cells + (((ci + di) % cells + cells) % cells)];
      let dx = Math.abs(u - px); dx = Math.min(dx, 1 - dx);
      let dy = Math.abs(v - py); dy = Math.min(dy, 1 - dy);
      const d = Math.hypot(dx, dy);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return f2 - f1;
  };

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      const n = fbm(noise, u * 8, v * 8, 8, 8, 5);
      const fine = fbm(noise, u * 64, v * 64, 64, 64, 2);
      const ochre = sstep(0.45, 0.7, fbm(noise2, u * 4, v * 4, 4, 4, 3));
      const c = crack(u, v);
      const groove = (1 - sstep(0.0, 0.006, c)) * sstep(0.5, 0.75, fbm(noise2, u * 16, v * 16, 16, 16, 2)) * 0.6;
      const k = y * N + x;
      h[k] = n * 0.6 + fine * 0.35 - groove * 0.3;
      // Terra rossa, lighter and more ochre where dry, darker in the grooves.
      let r = mix(118, 160, n), g = mix(72, 104, n), b = mix(48, 70, n);
      r = mix(r, 176, ochre * 0.55); g = mix(g, 142, ochre * 0.55); b = mix(b, 96, ochre * 0.55);
      const shade = (0.85 + 0.3 * fine) * (1 - groove * 0.45);
      const t = 1 - tone * 0.28;
      col[k * 3] = r * shade * t; col[k * 3 + 1] = g * shade * t; col[k * 3 + 2] = b * shade * t * (1 - tone * 0.05);
    }
  }

  // Pebbles: small rounded limestone and flint, drawn with wrap-around so the tile is seamless.
  const pebbles = 1100;
  for (let i = 0; i < pebbles; i++) {
    const cx = rng() * N, cy = rng() * N;
    const rad = rng.range(1.2, i < 60 ? 7 : 3.8);
    const ell = rng.range(0.6, 1);
    const rot = rng() * Math.PI;
    const lum = rng.range(150, 215);
    const tint = rng() < 0.2 ? [-25, -18, -12] : [0, -6, -18];
    const R = Math.ceil(rad) + 1;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const ax = dx * Math.cos(rot) + dy * Math.sin(rot), ay = (-dx * Math.sin(rot) + dy * Math.cos(rot)) / ell;
      const d = Math.hypot(ax, ay) / rad;
      if (d > 1) continue;
      const x = (((Math.round(cx) + dx) % N) + N) % N, y = (((Math.round(cy) + dy) % N) + N) % N;
      const k = y * N + x;
      const dome = Math.sqrt(1 - d * d);
      h[k] = Math.max(h[k], 0.55 + dome * 0.6);
      const lit = 0.75 + 0.35 * dome;
      col[k * 3] = (lum + tint[0]) * lit; col[k * 3 + 1] = (lum + tint[1]) * lit; col[k * 3 + 2] = (lum + tint[2]) * lit;
    }
  }

  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  for (let k = 0; k < N * N; k++) {
    img.data[k * 4] = Math.min(255, col[k * 3]);
    img.data[k * 4 + 1] = Math.min(255, col[k * 3 + 1]);
    img.data[k * 4 + 2] = Math.min(255, col[k * 3 + 2]);
    img.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // A few dry grass blades and twigs on top.
  for (let i = 0; i < 260; i++) {
    const x = rng() * N, y = rng() * N, len = rng.range(4, 14), a = rng() * Math.PI;
    ctx.strokeStyle = `rgba(${rng.range(170, 210)},${rng.range(150, 180)},${rng.range(95, 120)},${rng.range(0.35, 0.7)})`;
    ctx.lineWidth = rng.range(0.6, 1.3);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
  }
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;

  // Normal map from the height field (central differences, wrapping).
  const nc = document.createElement('canvas');
  nc.width = nc.height = N;
  const nctx = nc.getContext('2d');
  const nimg = nctx.createImageData(N, N);
  const s = 3.2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x - 1 + N) % N)];
    const dy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x];
    const nx = -dx * s, ny = dy * s, l = Math.hypot(nx, ny, 1);
    const k = (y * N + x) * 4;
    nimg.data[k] = (nx / l * 0.5 + 0.5) * 255;
    nimg.data[k + 1] = (ny / l * 0.5 + 0.5) * 255;
    nimg.data[k + 2] = (1 / l * 0.5 + 0.5) * 255;
    nimg.data[k + 3] = 255;
  }
  nctx.putImageData(nimg, 0, 0);
  const normalMap = new CanvasTexture(nc);
  normalMap.colorSpace = NoColorSpace;
  normalMap.wrapS = normalMap.wrapT = RepeatWrapping;
  normalMap.anisotropy = 8;
  return { map, normalMap };
}

// Large-scale colour variation baked into a subdivided disc, so the tiling never shows.
export function earthDisc(radius, rings, seg) {
  const noise = makeNoise('earth-macro');
  const pos = [], uv = [], col = [], idx = [];
  for (let r = 0; r <= rings; r++) {
    const rr = radius * Math.pow(r / rings, 1.6);
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      pos.push(x, 0, z);
      uv.push(x, z);
      const n = fbm(noise, x * 0.05 + 50, z * 0.05 + 50, 256, 256, 4);
      const n2 = fbm(noise, x * 0.23 + 9, z * 0.23 + 9, 256, 256, 3);
      const m = 0.66 + 0.42 * n + 0.22 * n2;
      // Drier, paler ground in patches; darker, redder earth in others.
      col.push(m * (1.0 + 0.06 * n2), m * (0.97 + 0.06 * n), m * (0.9 + 0.16 * n));
    }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = r * (seg + 1) + s, b = a + seg + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b); // counter-clockwise seen from above
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Stones half buried in the soil around the tree, kept clear of the trunk.
 * span: tree size; trunkR: trunk radius at the base.
 */
export function buildSoilDressing({ span, trunkR }) {
  const rng = makeRng('JadGhant/soil-dressing');
  const group = new Group();
  const m = new Matrix4(), q = new Quaternion(), e = new Euler();
  const place = (rMin, rMax) => {
    const a = rng() * Math.PI * 2;
    const r = rMin + (rMax - rMin) * Math.sqrt(rng());
    return [Math.cos(a) * r, Math.sin(a) * r];
  };

  // Limestone stones: lumpy, half buried, mostly small with a few larger ones.
  const stoneGeo = new IcosahedronGeometry(1, 1);
  const p = stoneGeo.attributes.position;
  const sr = makeRng('stone-shape');
  const bumps = Array.from({ length: 6 }, () => [sr.range(-1, 1), sr.range(-1, 1), sr.range(-1, 1), sr.range(2, 5)]);
  for (let i = 0; i < p.count; i++) {
    const v = new Vector3().fromBufferAttribute(p, i);
    let k = 1;
    for (const [bx, by, bz, f] of bumps) k += 0.08 * Math.sin(v.x * f * bx + v.y * f * by + v.z * f * bz);
    p.setXYZ(i, v.x * k, v.y * k * 0.62, v.z * k);
  }
  stoneGeo.computeVertexNormals();
  const nStones = 46;
  const stones = new InstancedMesh(stoneGeo, new MeshStandardMaterial({ roughness: 0.92, flatShading: true }), nStones);
  const c = new Color();
  for (let i = 0; i < nStones; i++) {
    // Loose clusters, as stones turned up by working the soil.
    const cl = i % 7;
    const ca = cl * 2.4 + 0.7, cr = span * (0.9 + (cl % 3) * 0.55);
    let x = Math.cos(ca) * cr + rng.range(-1, 1) * span * 0.35;
    let z = Math.sin(ca) * cr + rng.range(-1, 1) * span * 0.35;
    const d = Math.hypot(x, z), dMin = trunkR * 2.2;
    if (d < dMin) { const k = dMin / Math.max(d, 1e-3); x *= k; z *= k; } // keep clear of the trunk
    const big = rng() < 0.12;
    const s = span * (big ? rng.range(0.035, 0.06) : rng.range(0.008, 0.022));
    q.setFromEuler(e.set(rng.range(-0.3, 0.3), rng() * 6.28, rng.range(-0.3, 0.3)));
    m.compose(new Vector3(x, -s * 0.3, z), q, new Vector3(s * rng.range(0.9, 1.5), s * 0.7, s * rng.range(0.8, 1.3)));
    stones.setMatrixAt(i, m);
    c.setHSL(0.07 + rng() * 0.03, 0.12 + rng() * 0.08, 0.3 + rng() * 0.12);
    stones.setColorAt(i, c);
  }
  stones.castShadow = true;
  stones.receiveShadow = true;
  group.add(stones);

  return group;
}
