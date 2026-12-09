// The Ancestor: an ancient olive trunk (generated with Tripo, cut at the soil
// line and reduced for the web). It never changes shape; what lives is the new
// wood that grows from its pruned stubs, and the ribbons of living bark that
// feed it, vivid when recent work keeps the tree healthy.
// Built by Eng. Jad Ghantous
import { Box3, BufferAttribute, Group, Vector3, Raycaster } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * height: metres from the soil to the top stubs; life: 0..1 (health) for the
 * living bark. Returns the object, its material, sockets in world space,
 * the footprint radius and a function tracing sap paths up the bark.
 */
export async function loadAncestor({ model = 'mythical', height, rotation = 0, life = 1 }) {
  const [gltf, meta] = await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`models/${model}.glb`),
    fetch(`models/${model}.json`).then((r) => r.json()),
  ]);
  const inner = gltf.scene;
  const box = new Box3().setFromObject(inner);
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const s = height / (box.max.y - box.min.y);
  const sink = (meta.sink ?? 0.03) * (box.max.y - box.min.y); // the cut edge sits just under the soil
  inner.position.set(-cx, -box.min.y - sink, -cz);
  const group = new Group();
  group.add(inner);
  group.scale.setScalar(s);
  group.rotation.y = rotation;
  group.updateMatrixWorld(true);

  let mesh = null;
  inner.traverse((o) => { if (o.isMesh) { mesh = o; o.castShadow = o.receiveShadow = true; } });
  // A limb whose thick end hung loose in the crown is left out here, not in the
  // file: mythical.json lists its triangles as runs [first, count].
  if (meta.prune) {
    const src = mesh.geometry.index.array, keep = new Uint8Array(src.length / 3).fill(1);
    for (const [t, c] of meta.prune) keep.fill(0, t, t + c);
    let n = 0;
    for (let t = 0; t < keep.length; t++) n += keep[t];
    const dst = new src.constructor(n * 3);
    for (let t = 0, j = 0; t < keep.length; t++) if (keep[t]) { dst[j++] = src[t * 3]; dst[j++] = src[t * 3 + 1]; dst[j++] = src[t * 3 + 2]; }
    mesh.geometry.setIndex(new BufferAttribute(dst, 1));
  }
  const material = mesh.material;
  // Tripo exports a metalness map with metalness 1; wood is not metal, and the
  // map made the sunlit bark mirror the warm sky like brass.
  material.metalness = 0;
  material.metalnessMap = null;
  barkShader(material, life, meta.tone || [1, 1, 1]);

  const toWorld = (p) => inner.localToWorld(new Vector3().fromArray(p));
  const dirWorld = (d) => new Vector3().fromArray(d).applyQuaternion(group.quaternion).normalize();
  const sock = (role) => (meta.sockets || []).filter((k) => k.role === role)
    .map((k) => ({ pos: toWorld(k.pos), dir: dirWorld(k.dir), r: k.r * s }));
  const sockets = meta.sockets ? { scaffolds: sock('scaffold'), sprouts: sock('sprout'), crotch: sock('crotch')[0] } : null;
  // Twig anchors (a whole-tree model): where leaves, fruit and new shoots grow.
  const twigs = meta.anchors ? meta.anchors.map((a) => ({
    pos: toWorld(a.slice(0, 3)), tan: dirWorld(a.slice(3, 6)), r: a[6] * s * 0.5, dist: a[7] * s,
  })) : null;
  const footR = meta.footR ? meta.footR * s : Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * s * 0.5;
  const ray = new Raycaster();
  // Measure each stub where a limb continues it: its true centre and width
  // just below the cut, so the limb can carry on at full width with no seam.
  if (sockets) for (const k of [...sockets.scaffolds, ...sockets.sprouts]) measureStub(k);
  function measureStub(k) {
    const ring = (c, axis) => {
      const u = new Vector3(1, 0, 0);
      if (Math.abs(axis.x) > 0.9) u.set(0, 0, 1);
      u.cross(axis).normalize();
      const v = new Vector3().crossVectors(axis, u);
      const R0 = k.r * 6;
      const hits = [];
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const out = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
        ray.set(c.clone().addScaledVector(out, R0), out.clone().negate());
        ray.far = R0;
        // The last surface the ray enters before the axis is the stub's own bark.
        const h = ray.intersectObject(mesh, false).filter((x) => x.face && x.face.normal.clone().transformDirection(mesh.matrixWorld).dot(out) > 0).pop();
        if (h) hits.push(h.point);
      }
      if (hits.length < 14) return null;
      const centre = hits.reduce((m, p) => m.add(p), new Vector3()).divideScalar(hits.length);
      const d = hits.map((p) => p.distanceTo(centre)).sort((x, y) => x - y);
      return { centre, width: d[Math.floor(d.length * 0.85)] };
    };
    // Two slices below the cut give the stub's real axis; then re-slice square to it.
    let axis = k.dir.clone();
    const a = ring(k.pos.clone().addScaledVector(axis, -k.r * 1.2), axis);
    const b = ring(k.pos.clone().addScaledVector(axis, -k.r * 3.2), axis);
    if (a && b) {
      const ax = a.centre.clone().sub(b.centre).normalize();
      if (ax.dot(axis) > 0.6) axis = ax;
    }
    const m = ring(k.pos.clone().addScaledVector(axis, -k.r * 1.5), axis) || a;
    if (!m) return;
    k.dir = axis;
    k.centre = m.centre;
    k.width = m.width;
  }


  // Sap climbs in the living bark just under the surface: from the root
  // collar, round the trunk in a gentle spiral, up to the stub it feeds.
  const cache = new Map();
  // A whole-tree model carries its wood centreline: sap runs inside the
  // limbs from the root collar out to the twig.
  const wood = meta.wood ? meta.wood.map((w) => ({ pos: toWorld(w.slice(0, 3)), parent: w[3] })) : null;
  function woodPath(to) {
    let best = -1, bd = Infinity;
    wood.forEach((w, i) => { const d = w.pos.distanceToSquared(to); if (d < bd && (w.parent >= 0 || i === 0)) { bd = d; best = i; } });
    const pts = [to.clone()];
    for (let k = best, guard = 0; k >= 0 && guard < 4000; k = wood[k].parent, guard++) pts.push(wood[k].pos);
    pts.reverse();
    // Thin the nodes a little and ease the line.
    const out = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);
    for (let i = 1; i < out.length - 1; i++) out[i] = out[i - 1].clone().add(out[i + 1]).multiplyScalar(0.25).addScaledVector(out[i], 0.5);
    return out;
  }
  function sapPath(to) {
    const key = to.toArray().map((v) => v.toFixed(3)).join();
    if (cache.has(key)) return cache.get(key);
    if (wood) { const p = woodPath(to); cache.set(key, p); return p; }
    const pts = [new Vector3(0, -0.05 * height, 0)];
    const az0 = Math.atan2(to.z, to.x);
    const N = 12;
    for (let i = 1; i < N; i++) {
      const t = i / N;
      const y = 0.04 * height + (to.y - 0.04 * height) * t;
      const az = az0 + 0.7 * (1 - t) * (1 - t); // the ribbon winds as it rises
      const reach = Math.hypot(to.x, to.z) * (0.45 + 0.55 * t);
      const target = new Vector3(Math.cos(az) * reach, y, Math.sin(az) * reach);
      const out = new Vector3(Math.cos(az), 0, Math.sin(az));
      ray.set(target.clone().addScaledVector(out, footR * 2), out.clone().negate());
      ray.far = footR * 2 + reach;
      // Keep only a bark hit close to the planned line; a ray that strikes
      // another column of the split trunk would make the sap jump across.
      const hit = ray.intersectObjects([mesh], false).find((h) => h.point.distanceTo(target) < footR * 0.35);
      pts.push(hit ? hit.point.addScaledVector(out, -0.012 * height) : target);
    }
    pts.push(to.clone());
    // Ease the line so it reads as a ribbon, not a zigzag.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < pts.length - 1; i++) pts[i] = pts[i - 1].clone().add(pts[i + 1]).multiplyScalar(0.25).addScaledVector(pts[i], 0.5);
    }
    cache.set(key, pts);
    return pts;
  }

  return { object: group, material, sockets, twigs, footR, sapPath };
}

// Bark: a touch warmer than the scan (it was lit grey), and the reddish
// ribbons of living bark that run up the old wood grow richer with health.
function barkShader(mat, life, tone) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLife = { value: life };
    shader.uniforms.uTone = { value: tone };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLife;\nuniform vec3 uTone;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float red = c.r - 0.5 * (c.g + c.b);
          float ribbon = smoothstep(0.015, 0.07, red);
          c *= vec3(1.05, 0.98, 0.9) * uTone; // the model's own grade toward olive grey-brown
          c = mix(c, c * vec3(1.3, 0.92, 0.7), ribbon * uLife);
          diffuseColor.rgb = c;
        }`);
  };
  mat.customProgramCacheKey = () => 'ancestor-bark';
  mat.needsUpdate = true;
}
