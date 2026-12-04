// Procedural, tileable textures: olive bark (colour + normal), leaf, blossom, soil.
// Everything is generated in the browser, so the site ships no image assets.
// Built by Eng. Jad Ghantous
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace, LinearMipmapLinearFilter } from 'three';
import { makeRng } from './rng.js';

// Periodic value noise: lattice wraps at (px, py) so the texture tiles.
export function makeNoise(seed) {
  const rng = makeRng(seed);
  const N = 256;
  const perm = new Uint16Array(N * 2);
  const vals = new Float32Array(N);
  for (let i = 0; i < N; i++) { perm[i] = i; vals[i] = rng(); }
  for (let i = N - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < N; i++) perm[N + i] = perm[i];
  const lat = (x, y) => vals[perm[(perm[x & 255] + y) & 511]];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return function noise(x, y, px, py) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py;
    const x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
    const u = fade(xf), v = fade(yf);
    const a = lat(x0, y0), b = lat(x1, y0), c = lat(x0, y1), d = lat(x1, y1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
}

export function fbm(noise, x, y, px, py, oct, gain = 0.5) {
  let s = 0, amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * noise(x, y, px, py);
    norm += amp; amp *= gain; x *= 2; y *= 2; px *= 2; py *= 2;
  }
  return s / norm;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

const mix = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export function makeBarkTextures(size = 512) {
  const noise = makeNoise('bark');
  const lichenN = makeNoise('lichen');
  const h = new Float32Array(size * size);
  const lich = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      // Domain warp so fissures wander and twist like olive bark.
      const wx = fbm(noise, u * 4, v * 4, 4, 4, 3) - 0.5;
      const uu = u + wx * 0.18;
      // Vertical ridged plates.
      const r1 = 1 - Math.abs(fbm(noise, uu * 10, v * 3, 10, 3, 4) * 2 - 1);
      const r2 = 1 - Math.abs(fbm(noise, uu * 22, v * 7, 22, 7, 3) * 2 - 1);
      const fine = fbm(noise, u * 64, v * 32, 64, 32, 3);
      const plates = Math.pow(r1, 0.7) * 0.6 + Math.pow(r2, 1.2) * 0.25 + fine * 0.15;
      h[y * size + x] = plates;
      lich[y * size + x] = fbm(lichenN, u * 6, v * 6, 6, 6, 4);
    }
  }
  const col = canvas(size, size);
  const nrm = canvas(size, size);
  const cctx = col.getContext('2d');
  const nctx = nrm.getContext('2d');
  const cimg = cctx.createImageData(size, size);
  const nimg = nctx.createImageData(size, size);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const k = i * 4;
      const hv = h[i];
      // Colour: grey-brown plates, dark fissures, pale weathered tops, sparse lichen.
      const crev = sstep(0.42, 0.2, hv);
      const top = sstep(0.55, 0.85, hv);
      let r = mix(104, 78, crev), g = mix(97, 66, crev), b = mix(86, 54, crev);
      r = mix(r, 38, crev * 0.75); g = mix(g, 30, crev * 0.75); b = mix(b, 24, crev * 0.75);
      r = mix(r, 150, top * 0.45); g = mix(g, 144, top * 0.45); b = mix(b, 132, top * 0.45);
      const l = sstep(0.7, 0.78, lich[i]) * (1 - crev) * sstep(0.45, 0.7, hv);
      r = mix(r, 150, l * 0.35); g = mix(g, 156, l * 0.35); b = mix(b, 130, l * 0.35);
      const grain = (fbm(noise, x / 4, y / 4, size / 4, size / 4, 1) - 0.5) * 18;
      cimg.data[k] = r + grain; cimg.data[k + 1] = g + grain; cimg.data[k + 2] = b + grain; cimg.data[k + 3] = 255;
      // Normal from height (Sobel).
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      const s = 3.2;
      let nx = -dx * s, ny = -dy * s, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      nimg.data[k] = (nx * 0.5 + 0.5) * 255;
      nimg.data[k + 1] = (ny * 0.5 + 0.5) * 255;
      nimg.data[k + 2] = (nz * 0.5 + 0.5) * 255;
      nimg.data[k + 3] = 255;
    }
  }
  cctx.putImageData(cimg, 0, 0);
  nctx.putImageData(nimg, 0, 0);
  const map = new CanvasTexture(col);
  map.colorSpace = SRGBColorSpace;
  const normalMap = new CanvasTexture(nrm);
  normalMap.colorSpace = NoColorSpace;
  for (const t of [map, normalMap]) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = 8;
  }
  return { map, normalMap };
}

// Narrow lanceolate olive leaf. Length runs along +x, petiole at the left.
export function makeLeafTexture() {
  const W = 256, Hh = 64;
  const c = canvas(W, Hh);
  const ctx = c.getContext('2d');
  const prof = (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.78)), 0.85);
  ctx.beginPath();
  ctx.moveTo(2, Hh / 2);
  for (let i = 0; i <= 60; i++) { const t = i / 60; ctx.lineTo(2 + t * (W - 6), Hh / 2 - prof(t) * (Hh / 2 - 3)); }
  for (let i = 60; i >= 0; i--) { const t = i / 60; ctx.lineTo(2 + t * (W - 6), Hh / 2 + prof(t) * (Hh / 2 - 3)); }
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#d9dccd');
  grad.addColorStop(0.5, '#f4f5ec');
  grad.addColorStop(1, '#e6e8da');
  ctx.fillStyle = grad;
  ctx.fill();
  // Edge darkening and midrib.
  ctx.save();
  ctx.clip();
  const eg = ctx.createLinearGradient(0, 0, 0, Hh);
  eg.addColorStop(0, 'rgba(60,70,40,0.35)');
  eg.addColorStop(0.3, 'rgba(60,70,40,0)');
  eg.addColorStop(0.7, 'rgba(60,70,40,0)');
  eg.addColorStop(1, 'rgba(60,70,40,0.35)');
  ctx.fillStyle = eg;
  ctx.fillRect(0, 0, W, Hh);
  ctx.strokeStyle = 'rgba(255,255,240,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(2, Hh / 2); ctx.lineTo(W - 4, Hh / 2); ctx.stroke();
  ctx.restore();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Four-petal creamy olive flower.
export function makeBlossomTexture() {
  const S = 64;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  ctx.translate(S / 2, S / 2);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2 + 0.3);
    ctx.beginPath();
    ctx.ellipse(0, -S * 0.22, S * 0.13, S * 0.22, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fbf8ec';
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, S * 0.08, 0, Math.PI * 2);
  ctx.fillStyle = '#d8c56a';
  ctx.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// Dry Mediterranean soil with a soft circular fade.
export function makeSoilTextures(size = 512) {
  const noise = makeNoise('soil');
  const rng = makeRng('pebbles');
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const n = fbm(noise, u * 16, v * 16, 16, 16, 5);
      const k = (y * size + x) * 4;
      img.data[k] = mix(150, 196, n);
      img.data[k + 1] = mix(128, 176, n);
      img.data[k + 2] = mix(100, 142, n);
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 900; i++) {
    const r = rng.range(0.6, 2.6);
    ctx.beginPath();
    ctx.ellipse(rng() * size, rng() * size, r, r * rng.range(0.6, 1), rng() * 3, 0, Math.PI * 2);
    const l = rng.range(140, 190);
    ctx.fillStyle = `rgba(${l},${l - 8},${l - 22},0.85)`;
    ctx.fill();
  }
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;

  const a = canvas(256, 256);
  const actx = a.getContext('2d');
  const g = actx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, '#ffffff');
  g.addColorStop(0.6, '#8a8a8a');
  g.addColorStop(1, '#000000');
  actx.fillStyle = g;
  actx.fillRect(0, 0, 256, 256);
  const alphaMap = new CanvasTexture(a);
  alphaMap.colorSpace = NoColorSpace;
  return { map, alphaMap };
}
