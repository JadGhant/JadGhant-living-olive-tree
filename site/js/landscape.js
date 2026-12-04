// The world around the tree at dusk: a physically based sky (Preetham model,
// three.js Sky addon) with soft clouds, a dry orchard floor that runs to the
// horizon, and low hills fading into the evening haze.
// Built by Eng. Jad Ghantous
import {
  Scene, Mesh, MeshStandardMaterial, MeshLambertMaterial, CircleGeometry, BufferGeometry, Float32BufferAttribute,
  PMREMGenerator, Fog, CanvasTexture, RepeatWrapping, SRGBColorSpace,
} from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { makeRng } from './rng.js';

function skyMaterialSetup(sky, sunPos) {
  const u = sky.material.uniforms;
  u.turbidity.value = 10;
  u.rayleigh.value = 1.8;
  u.mieCoefficient.value = 0.008;
  u.mieDirectionalG.value = 0.86;
  u.cloudCoverage.value = 0.32;
  u.cloudDensity.value = 0.45;
  u.cloudElevation.value = 0.55;
  u.sunPosition.value.copy(sunPos);
}

// Dry, grassy earth, tiled far out under the haze.
function fieldTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#6e5a45';
  g.fillRect(0, 0, 256, 256);
  const rng = makeRng('JadGhant/field');
  for (let i = 0; i < 5000; i++) {
    const t = rng();
    g.fillStyle = t < 0.45 ? `rgba(60,48,36,${rng() * 0.35})` : t < 0.8 ? `rgba(150,128,90,${rng() * 0.3})` : `rgba(96,98,60,${rng() * 0.35})`;
    const s = 1 + rng() * 3;
    g.fillRect(rng() * 256, rng() * 256, s, s * (1 + rng() * 2));
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// A ring of low rolling hills on the horizon.
function hills(span, rng) {
  const seg = 360, rows = 6;
  const R0 = span * 45, R1 = span * 110;
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const height = (a) => span * (2.2
    + 1.6 * Math.sin(a * 2 + ph[0])
    + 1.1 * Math.sin(a * 5 + ph[1])
    + 0.6 * Math.sin(a * 11 + ph[2])
    + 0.25 * Math.sin(a * 23 + ph[3]));
  const pos = [], idx = [];
  for (let r = 0; r <= rows; r++) {
    const f = r / rows;
    const rad = R0 + (R1 - R0) * f;
    const prof = Math.sin(Math.PI * Math.min(1, f * 1.25)) ** 0.7; // rises then falls away behind the crest
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      pos.push(Math.cos(a) * rad, Math.max(0, height(a)) * prof - span * 0.05, Math.sin(a) * rad);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let s = 0; s < seg; s++) {
      const a = r * (seg + 1) + s, b = a + seg + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new Mesh(geo, new MeshLambertMaterial({ color: 0x2c2830 }));
}

/**
 * span: tree size; H: tree height; sunDir: direction toward the sun (sky);
 * returns { objects, environment, fog }.
 */
export function buildLandscape(renderer, { span, H, sunDir }) {
  const rng = makeRng('JadGhant/landscape');
  const sky = new Sky();
  sky.scale.setScalar(span * 400);
  skyMaterialSetup(sky, sunDir);

  // Image-based light from the same sky, without the sun disc.
  const envScene = new Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(100);
  skyMaterialSetup(envSky, sunDir);
  envSky.material.uniforms.showSunDisc.value = 0;
  envScene.add(envSky);
  const pm = new PMREMGenerator(renderer);
  const environment = pm.fromScene(envScene, 0.04).texture;
  pm.dispose();

  const field = fieldTexture();
  const farR = span * 150;
  field.repeat.set(farR / (span * 0.9), farR / (span * 0.9));
  const ground = new Mesh(new CircleGeometry(farR, 128), new MeshStandardMaterial({ map: field, roughness: 1, color: 0x8a8378 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.004 * span;
  ground.receiveShadow = true;

  const objects = [sky, ground, hills(span, rng)];
  // Evening haze: warm violet, thick enough to melt the far rows into the hills.
  const fog = new Fog(0x6c5a66, span * 4, span * 70);
  return { objects, environment, fog, sky };
}
