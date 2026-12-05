// Turns the skeleton into renderable meshes, with one shared wind and grow-in shader.
// Built by Eng. Jad Ghantous
import {
  BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute, Mesh, Group, Vector3, Matrix4, Color,
  MeshStandardMaterial, MeshPhysicalMaterial, MeshDepthMaterial, RGBADepthPacking, DoubleSide,
  InstancedMesh, InstancedBufferAttribute, PlaneGeometry, SphereGeometry, Quaternion,
} from 'three';
import { makeBarkTextures, makeLeafTexture, makeBlossomTexture } from './textures.js';

export const uniforms = {
  uTime: { value: 0 },
  uWind: { value: 0.04 },
  uGrow: { value: 1 },
};

const WIND_GLSL = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform float uGrow;
vec3 windOffset(vec3 p, float flex) {
  float ph = dot(p, vec3(0.31, 0.17, 0.23));
  float gust = 0.65 + 0.35 * sin(uTime * 0.21 + p.x * 0.05);
  float sx = sin(uTime * 1.05 + ph) * 0.7 + sin(uTime * 2.3 + ph * 1.7) * 0.3;
  float sz = sin(uTime * 0.83 + ph * 1.3 + 1.2) * 0.55;
  return vec3(sx, -abs(sx) * 0.12, sz) * uWind * gust * flex * flex;
}
`;

function shareUniforms(shader) {
  shader.uniforms.uTime = uniforms.uTime;
  shader.uniforms.uWind = uniforms.uWind;
  shader.uniforms.uGrow = uniforms.uGrow;
}

// Bark: vertices collapse onto their ring centre ahead of the growth front.
function patchBark(material) {
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aCenter;\nattribute float aDist;\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `float gf = clamp((uGrow - aDist) / 0.035, 0.0, 1.0);
         vec3 transformed = mix(aCenter, position, gf) + windOffset(aCenter, aDist);`,
      );
  };
  material.customProgramCacheKey = () => 'bark';
}

// Instanced parts: sway after the instance transform, scale in by birth time.
// aPart = (flex, birth, phase)
function patchInstanced(material, key, flutter) {
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader);
    const sway = `
      vec3 swayAnchor = instanceMatrix[3].xyz;
      vec3 swayOff = windOffset(swayAnchor, aPart.x);`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aPart;\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position);
         float born = smoothstep(aPart.y, aPart.y + 0.06, uGrow);
         transformed *= born;
         ${flutter ? 'transformed.z += sin(uTime * 4.7 + aPart.z) * 0.09 * position.x * (0.4 + uWind * 12.0);' : ''}`,
      )
      .replace(
        '#include <project_vertex>',
        `${sway}
         vec4 mvPosition = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
         mvPosition = instanceMatrix * mvPosition;
         #endif
         mvPosition.xyz += swayOff;
         mvPosition = modelViewMatrix * mvPosition;
         gl_Position = projectionMatrix * mvPosition;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
         vec4 worldPosition = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
         worldPosition = instanceMatrix * worldPosition;
         #endif
         worldPosition.xyz += swayOff;
         worldPosition = modelMatrix * worldPosition;
         #endif`,
      );
    if (key === 'leaf') {
      // Silver underside, a little translucency where the sun shines through.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.61, 0.5), 0.45);`,
      ).replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         if (!gl_FrontFacing) roughnessFactor = 0.85;`,
      );
    }
  };
  material.customProgramCacheKey = () => key;
}

function depthMaterialFor(patch, opts = {}) {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, ...opts });
  patch(m);
  return m;
}

// ---------------------------------------------------------------- bark
export function buildBarkGeometry(skel, gnarl) {
  const pos = [], nrmIdx = [], uv = [], center = [], dist = [], col = [], index = [];
  const tile = 0.32; // metres of bark per texture repeat around the trunk
  const maxD = skel.maxDist;
  const crownY = skel.trunkLen;
  for (const b of skel.branches) {
    const rings = b.pts.length;
    const r0 = b.rad[0];
    const radial = Math.max(5, Math.min(44, Math.round(6 + r0 * 110)));
    const uRep = Math.max(1, Math.round((2 * Math.PI * r0) / tile));
    const texW = (2 * Math.PI * r0) / uRep;
    const frames = b.curve.computeFrenetFrames(rings - 1, false);
    // Use our own spaced samples for positions; frames give orientation.
    const base = pos.length / 3;
    let along = 0;
    for (let i = 0; i < rings; i++) {
      if (i > 0) along += b.pts[i].distanceTo(b.pts[i - 1]);
      const t = i / (rings - 1);
      const N = frames.normals[i], B = frames.binormals[i];
      const c = b.pts[i];
      const dNorm = (b.startDist + along) / maxD;
      const vNorm = b.kind === 'trunk' ? t : 0;
      for (let k = 0; k <= radial; k++) {
        const th = (k / radial) * Math.PI * 2;
        let r = b.rad[i];
        let groove = 0;
        if (b.flute > 0) {
          const tw = (2.4 + 3.4 * gnarl) * (b.kind === 'trunk' ? t : 0.4 + t); // twisted, corded trunk
          const ph = along * 2.1;
          const w = 0.5 * Math.sin(5 * th + tw + 0.3) + 0.45 * Math.sin(3 * th - tw * 0.7 + 1.7)
            + 0.3 * Math.sin(2 * th + 0.9 + Math.sin(ph) * 0.8) + 0.18 * Math.sin(9 * th + tw * 1.6 + Math.sin(ph * 1.7));
          const burl = 0.35 * Math.sin(ph * 1.3 + 3 * th) * Math.sin(ph * 0.7 + 1.1);
          const ss = (e0, e1, x) => { const q = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return q * q * (3 - 2 * q); };
          const fade = b.kind === 'trunk'
            ? (1 - 0.3 * t) * (0.55 + 0.45 * Math.min(1, t / 0.15)) * (1 - ss(0.8, 1, t))
            : Math.max(0, 1 - t * 2.5) * (b.fluteIn ? ss(0, 0.12, t) : 1);
          groove = ((w + burl) / 1.5) * fade;
          r *= 1 + b.flute * groove;
        }
        if (b.kind === 'trunk') {
          const flare = Math.exp(-vNorm * 4.5);
          const lobe = (x) => Math.pow(0.5 + 0.5 * Math.sin(x), 1.5);
          const roots = lobe(4 * th + 0.8) + 0.4 * lobe(7 * th + 2.1);
          r *= 1 + flare * (0.34 + 0.42 * roots);
        }
        const cx = Math.cos(th), sy = Math.sin(th);
        const dir = new Vector3().addScaledVector(N, cx).addScaledVector(B, sy);
        pos.push(c.x + dir.x * r, c.y + dir.y * r, c.z + dir.z * r);
        uv.push((k / radial) * uRep, along / texW);
        center.push(c.x, c.y, c.z);
        dist.push(dNorm);
        // Baked occlusion: deep grooves, wood inside the crown, ground contact.
        let ao = 1 - Math.max(0, -groove) * 0.55 + Math.max(0, groove) * 0.08;
        if (b.kind !== 'trunk') ao *= 0.72 + 0.28 * Math.min(1, Math.max(0, (c.y - crownY) / (skel.height - crownY)));
        ao *= 0.7 + 0.3 * Math.min(1, Math.max(0, c.y / (skel.height * 0.06) + 0.3));
        col.push(ao, ao, ao);
      }
    }
    for (let i = 0; i < rings - 1; i++) {
      for (let k = 0; k < radial; k++) {
        const a = base + i * (radial + 1) + k;
        const bq = a + radial + 1;
        index.push(a, bq, a + 1, a + 1, bq, bq + 1);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('aCenter', new Float32BufferAttribute(center, 3));
  geo.setAttribute('aDist', new Float32BufferAttribute(dist, 1));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(new Uint32BufferAttribute(index, 1));
  geo.computeVertexNormals();
  geo.computeTangents?.();
  return geo;
}

// ---------------------------------------------------------------- leaves
function leafGeometry() {
  const g = new PlaneGeometry(1, 0.21, 4, 1);
  g.translate(0.5, 0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    // Arch along the length, fold along the midrib.
    p.setZ(i, -0.14 * x * x + 0.3 * Math.abs(y));
  }
  g.computeVertexNormals();
  return g;
}

function basisFrom(dir, up, roll, out) {
  const x = dir.clone().normalize();
  let z = up.clone().addScaledVector(x, -up.dot(x));
  if (z.lengthSq() < 1e-6) z.set(0, 0, 1).addScaledVector(x, -x.z);
  z.normalize();
  z.applyQuaternion(new Quaternion().setFromAxisAngle(x, roll));
  const y = new Vector3().crossVectors(z, x).normalize();
  return out.makeBasis(x, y, z);
}

const C = (hex) => new Color(hex);
// Olive leaves are a grey, silvery green, never a yellow green.
const DULL = C('#69765a');
const RICH = C('#42573a');
const FRESH = C('#7a9462');
const DORMANT = C('#80826f');

function buildLeaves(skel, g) {
  const n = skel.leaves.length;
  const tex = makeLeafTexture();
  const mat = new MeshStandardMaterial({
    map: tex, alphaTest: 0.5, side: DoubleSide, roughness: 0.72, metalness: 0, // matte enough that low sun does not glint white
  });
  patchInstanced(mat, 'leaf', true);
  const mesh = new InstancedMesh(leafGeometry(), mat, n);
  mesh.customDepthMaterial = depthMaterialFor((m) => patchInstanced(m, 'leafDepth', true), { map: tex, alphaTest: 0.5 });
  const part = new Float32Array(n * 3);
  const m4 = new Matrix4();
  const UPV = new Vector3(0, 1, 0);
  // Crown centre for baked occlusion.
  const cc = new Vector3();
  for (const l of skel.leaves) cc.add(l.pos);
  cc.divideScalar(Math.max(1, n));
  let rH = 1e-3, rV = 1e-3;
  for (const l of skel.leaves) {
    rH = Math.max(rH, Math.hypot(l.pos.x - cc.x, l.pos.z - cc.z));
    rV = Math.max(rV, Math.abs(l.pos.y - cc.y));
  }
  const color = new Color();
  let i = 0;
  for (const l of skel.leaves) {
    basisFrom(l.dir, UPV, l.roll, m4);
    m4.scale(new Vector3(l.size, l.size, l.size));
    m4.setPosition(l.pos);
    mesh.setMatrixAt(i, m4);
    // Every commit makes it greener; recent work keeps it vivid.
    const green = Math.min(1, 0.5 + 0.3 * Math.min(1, l.vigor) + 0.2 * g.greenness);
    color.copy(DULL).lerp(RICH, green);
    color.lerp(DORMANT, (1 - g.health) * 0.3);
    color.lerp(FRESH, l.fresh * (0.25 + 0.55 * g.health) * (0.4 + 0.6 * l.recency));
    const e = Math.hypot((l.pos.x - cc.x) / rH, (l.pos.y - cc.y) / rV, (l.pos.z - cc.z) / rH) / 1.2;
    const ao = 0.45 + 0.55 * Math.min(1, Math.max(0, (e - 0.1) / 0.75));
    const jitter = 0.88 + ((i * 2654435761) % 1000) / 1000 * 0.24;
    color.multiplyScalar(ao * jitter);
    mesh.setColorAt(i, color);
    part[i * 3] = l.dist;
    part[i * 3 + 1] = Math.min(0.94, l.dist * 0.9 + 0.05);
    part[i * 3 + 2] = (i * 0.618) % 6.283;
    i++;
  }
  mesh.geometry.setAttribute('aPart', new InstancedBufferAttribute(part, 3));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

function buildOlives(skel) {
  const n = skel.olives.length;
  if (!n) return null;
  const geo = new SphereGeometry(1, 14, 10);
  geo.scale(0.78, 1, 0.78);
  const mat = new MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  patchInstanced(mat, 'olive', false);
  const mesh = new InstancedMesh(geo, mat, n);
  mesh.customDepthMaterial = depthMaterialFor((m) => patchInstanced(m, 'oliveDepth', false));
  const part = new Float32Array(n * 3);
  const stops = [C('#7d8a2c'), C('#8f7a3a'), C('#5a2a3c'), C('#24161c')];
  const m4 = new Matrix4();
  const color = new Color();
  const size = 0.016 * Math.pow(skel.height / 4, 0.5);
  skel.olives.forEach((o, i) => {
    m4.makeRotationY(o.rot).scale(new Vector3(size, size * 1.25, size)).setPosition(o.pos);
    mesh.setMatrixAt(i, m4);
    const f = o.ripe * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(f));
    color.copy(stops[k]).lerp(stops[k + 1], f - k);
    mesh.setColorAt(i, color);
    part[i * 3] = o.dist; part[i * 3 + 1] = Math.min(0.97, 0.5 + o.dist * 0.5); part[i * 3 + 2] = i;
  });
  geo.setAttribute('aPart', new InstancedBufferAttribute(part, 3));
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

function buildBlossoms(skel) {
  const n = skel.blossoms.length;
  if (!n) return null;
  const tex = makeBlossomTexture();
  const geo = new PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: DoubleSide, roughness: 0.7, emissive: C('#3a3a30') });
  patchInstanced(mat, 'blossom', false);
  const mesh = new InstancedMesh(geo, mat, n);
  const part = new Float32Array(n * 3);
  const m4 = new Matrix4();
  const q = new Quaternion();
  const size = 0.03 * Math.pow(skel.height / 4, 0.5);
  skel.blossoms.forEach((b, i) => {
    q.setFromUnitVectors(new Vector3(0, 1, 0), b.normal);
    m4.compose(b.pos, q, new Vector3(size, size, size));
    mesh.setMatrixAt(i, m4);
    part[i * 3] = b.dist; part[i * 3 + 1] = Math.min(0.98, 0.6 + b.dist * 0.4); part[i * 3 + 2] = i;
  });
  geo.setAttribute('aPart', new InstancedBufferAttribute(part, 3));
  mesh.frustumCulled = false;
  return mesh;
}

export function buildTree(skel, g) {
  const group = new Group();
  const { map, normalMap } = makeBarkTextures();
  const barkMat = new MeshStandardMaterial({
    map, normalMap, vertexColors: true, roughness: 0.94, metalness: 0, color: 0xb4b2ab, // grey, weathered bark
  });
  barkMat.normalScale.set(2.2, 2.2);
  patchBark(barkMat);
  const bark = new Mesh(buildBarkGeometry(skel, g.gnarl), barkMat);
  bark.customDepthMaterial = depthMaterialFor(patchBark);
  bark.castShadow = true;
  bark.receiveShadow = true;
  bark.frustumCulled = false;
  group.add(bark);
  const leaves = buildLeaves(skel, g);
  group.add(leaves);
  const olives = buildOlives(skel);
  if (olives) group.add(olives);
  const blossoms = buildBlossoms(skel);
  if (blossoms) group.add(blossoms);
  group.userData.parts = { bark, leaves, olives, blossoms, barkMap: map };
  return group;
}
