// The ground of the vignette: four photo-scanned CC0 layers from Poly Haven
// (see site/textures/ground/CREDITS.txt) blended by a painted weight map:
// red terra rossa everywhere, brown stony ground at the foot of the wall and on
// the hillside, sparse winter grass, and leaf litter under the olive's crown.
// The base layer is sampled twice at different scales and angles, mixed by a
// slow noise, so its tiling does not show.
// Built by Eng. Jad Ghantous
import {
  MeshStandardMaterial, TextureLoader, CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace,
  LinearFilter, Color, Vector2, Vector4,
} from 'three';

// Phones and small screens: the same rule as main.js.
const LIGHT = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;

const LAYERS = ['red_laterite_soil_stones', 'rocks_ground_02', 'grass_ground', 'dry_decay_leaves'];

// Smooth value noise and fBm, deterministic.
export function makeNoise(seed = 1) {
  const h = (x, y) => {
    let n = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const s = (t) => t * t * (3 - 2 * t);
  const n2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = s(x - xi), yf = s(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  return (x, y, oct = 3) => {
    let v = 0, amp = 0.5, f = 1, sum = 0;
    for (let i = 0; i < oct; i++) { v += amp * n2(x * f, y * f); sum += amp; amp *= 0.5; f *= 2.03; }
    return v / sum;
  };
}

/**
 * extent: half-size in metres of the square the weight map covers (centred
 * on the tree). weights(x, z, noise) returns [rocks, grass, leaves], each 0..1.
 * tiles: real-world size in metres of one tile of each layer.
 * trunkR: radius of the trunk's foot, darkened for contact.
 */
export async function makeGroundMaterial({ extent, weights, trunkR = 1, tiles = [2.6, 2.6, 2.4, 1.6], size = LIGHT ? 256 : 512 }) {
  const loader = new TextureLoader();
  const load = (url, srgb) => loader.loadAsync(url).then((t) => {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.anisotropy = 8;
    return t;
  });
  const maps = await Promise.all(LAYERS.flatMap((n) => [
    load(`textures/ground/${n}_col${LIGHT ? '-m' : ''}.webp`, true), load(`textures/ground/${n}_nrm${LIGHT ? '-m' : ''}.webp`, false),
  ]));

  // Weight map: r = stony ground, g = grass, b = leaf litter, a = slow noise.
  const noise = makeNoise(7);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size * 2 - 1) * extent, z = ((j + 0.5) / size * 2 - 1) * extent;
      const [r, gr, l] = weights(x, z, noise);
      const k = (j * size + i) * 4;
      img.data[k] = Math.round(255 * Math.min(1, Math.max(0, r)));
      img.data[k + 1] = Math.round(255 * Math.min(1, Math.max(0, gr)));
      img.data[k + 2] = Math.round(255 * Math.min(1, Math.max(0, l)));
      img.data[k + 3] = Math.round(255 * noise(x * 0.09 + 31, z * 0.09 - 7, 2));
    }
  }
  g.putImageData(img, 0, 0);
  const splat = new CanvasTexture(c);
  splat.colorSpace = NoColorSpace;
  splat.flipY = false;
  splat.minFilter = splat.magFilter = LinearFilter;
  splat.generateMipmaps = false;

  const mat = new MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 0, normalMap: maps[1], normalScale: new Vector2(1, 1),
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tC0 = { value: maps[0] }; sh.uniforms.tN0 = { value: maps[1] };
    sh.uniforms.tC1 = { value: maps[2] }; sh.uniforms.tN1 = { value: maps[3] };
    sh.uniforms.tC2 = { value: maps[4] }; sh.uniforms.tN2 = { value: maps[5] };
    sh.uniforms.tC3 = { value: maps[6] }; sh.uniforms.tN3 = { value: maps[7] };
    sh.uniforms.tSplat = { value: splat };
    sh.uniforms.uExtent = { value: extent };
    sh.uniforms.uTile = { value: new Vector4(...tiles) };
    sh.uniforms.uTrunk = { value: trunkR };
    sh.uniforms.uGrass = { value: new Color(0.78, 0.8, 0.62) }; // winter grass, a little dry
    sh.vertexShader = 'varying vec3 vGPos;\n' + sh.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n  vGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `varying vec3 vGPos;
uniform sampler2D tC0, tN0, tC1, tN1, tC2, tN2, tC3, tN3, tSplat;
uniform float uExtent, uTrunk;
uniform vec4 uTile;
uniform vec3 uGrass;
vec4 gCol; vec4 gNrm;
` + sh.fragmentShader
      .replace('#include <map_fragment>', `
  {
    vec2 wp = vGPos.xz;
    vec4 sp = texture2D(tSplat, wp / (2.0 * uExtent) + 0.5);
    vec2 ua = wp / uTile.x;
    vec2 ub = mat2(0.8, -0.6, 0.6, 0.8) * wp / (uTile.x * 1.43) + 0.37;
    float m = smoothstep(0.3, 0.7, sp.a);
    vec4 c0 = mix(texture2D(tC0, ua), texture2D(tC0, ub), m);
    vec4 n0 = mix(texture2D(tN0, ua), texture2D(tN0, ub), m);
    // The stony brown layer covers the whole hillside, so it too is sampled twice
    // (other scale and angle) to hide its repeat, its bright pebbles are calmed
    // toward its mean colour, and it is warmed toward a brown earth.
    vec2 va = wp / uTile.y, vb = mat2(0.6, 0.8, -0.8, 0.6) * wp / (uTile.y * 1.61) + 0.21;
    vec4 c1 = mix(texture2D(tC1, va), texture2D(tC1, vb), 1.0 - m), n1 = mix(texture2D(tN1, va), texture2D(tN1, vb), 1.0 - m);
    c1.rgb = mix(c1.rgb, vec3(0.427, 0.368, 0.275), 0.55) * vec3(0.47, 0.35, 0.25);
    c1.a = mix(c1.a, 1.0, 0.75); // dry earth is matte: no sheen under the low sun
    vec4 c2 = texture2D(tC2, wp / uTile.z), n2 = texture2D(tN2, wp / uTile.z);
    vec4 c3 = texture2D(tC3, wp / uTile.w), n3 = texture2D(tN3, wp / uTile.w);
    c2.rgb *= uGrass;
    c3.rgb *= vec3(0.62, 0.55, 0.5); // litter in the crown's shade, darker and duller
    // Height-aware blend: a layer shows first in the hollows of the one below.
    float w1 = smoothstep(0.0, 1.0, sp.r * 1.4 - (1.0 - n0.a) * 0.4);
    float w2 = smoothstep(0.0, 1.0, sp.g * 1.3 - c0.a * 0.25);
    float w3 = smoothstep(0.0, 1.0, sp.b * 1.3 - (1.0 - n0.a) * 0.2);
    gCol = c0; gNrm = n0;
    gCol = mix(gCol, c1, w1); gNrm = mix(gNrm, n1, w1);
    gCol = mix(gCol, c2, w2); gNrm = mix(gNrm, n2, w2);
    gCol = mix(gCol, c3, w3); gNrm = mix(gNrm, n3, w3);
    // Large slow variation in tone so no two metres look alike.
    gCol.rgb *= 0.86 + 0.28 * sp.a;
    // Contact shade where the trunk meets the soil.
    float rt = length(wp);
    gCol.rgb *= mix(0.5, 1.0, smoothstep(uTrunk * 0.8, uTrunk * 2.6, rt));
    diffuseColor.rgb *= gCol.rgb * mix(1.0, gNrm.a, 0.8);
  }
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix(0.75, 1.0, gCol.a);')
      .replace('#include <normal_fragment_maps>', `
  vec3 mapN = gNrm.xyz * 2.0 - 1.0;
  mapN.xy *= normalScale;
  normal = normalize( tbn * mapN );
`);
  };
  mat.customProgramCacheKey = () => 'olive-ground';
  return { material: mat, noise };
}
