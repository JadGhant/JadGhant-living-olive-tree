// The living olive tree, at dusk. Built by Eng. Jad Ghantous
import {
  WebGLRenderer, Scene, PerspectiveCamera, DirectionalLight, HemisphereLight, Mesh, ACESFilmicToneMapping,
  SRGBColorSpace, PCFShadowMap, CircleGeometry, MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, Vector3,
  Vector2, Box3, Sphere, Timer, Raycaster, MOUSE, TOUCH,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { deriveGrowth, SEEDLING } from './growth.js';
import { buildSkeleton } from './skeleton.js';
import { buildTree, uniforms } from './tree-mesh.js';
import { makeSoilTextures } from './textures.js';
import { seasonFor } from './season.js';
import { buildRoots } from './roots.js';
import { buildFlow } from './flow.js';
import { buildLandscape } from './landscape.js';
import { makeEarthTextures, buildSoilDressing } from './soil.js';

const params = new URLSearchParams(location.search);
const SNAPSHOT = params.has('snapshot');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LIGHT = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;

// The sun has just set behind the hills to the west; the light keeps a little more height.
const SUN_AZ = 3.3; // behind the tree from the default view, so the glow sits behind the crown
const fromAngles = (az, el) => new Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
const SKY_SUN = fromAngles(SUN_AZ, (5 * Math.PI) / 180);
const LIGHT_DIR = fromAngles(SUN_AZ, (13 * Math.PI) / 180);

async function loadStats() {
  // Optional ?data=fake/c2000.json for local testing; only plain relative paths.
  const alt = params.get('data');
  const path = alt && /^[\w\-/]+\.json$/.test(alt) && !alt.includes('..') ? `data/${alt}` : 'data/stats.json';
  try {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    return SEEDLING;
  }
}

function setBar(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  el.style.setProperty('--v', String(Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10));
  el.setAttribute('aria-valuenow', String(Math.round(value * 100)));
}

// Fade a material in or out of a see-through "ghost" state.
function ghost(mat, on, opacity) {
  if (!mat || mat.userData.ghost === on) return;
  mat.userData.ghost = on;
  mat.transparent = on || !!mat.userData.baseTransparent;
  mat.opacity = on ? opacity : 1;
  // Leaves are cut out with alphaTest; scale the cut-off with the fade so the
  // same leaves stay visible, just see-through, instead of vanishing.
  if (mat.userData.baseAlphaTest === undefined) mat.userData.baseAlphaTest = mat.alphaTest;
  mat.alphaTest = mat.userData.baseAlphaTest * (on ? opacity : 1);
  mat.depthWrite = !on;
  mat.needsUpdate = true;
}

async function main() {
  const stats = await loadStats();
  const g = deriveGrowth(stats);
  const season = seasonFor(params.has('month') ? new Date(2026, Number(params.get('month')) - 1, 15) : new Date());
  g.ripen = season.ripen;
  // Spring bloom: seasonal flower clusters on top of the ones releases earn.
  g.blossomClusters += Math.round(season.bloom * (12 + 14 * g.size));

  setBar('growth', g.stageProgress);
  setBar('health', g.health);
  // Words, not numbers: the HUD says how the tree is, not how much.
  const STAGES = ['Seedling', 'Sprout', 'Sapling', 'Young tree', 'Growing tree', 'Mature tree', 'Old tree', 'Ancient tree', 'Venerable tree'];
  document.getElementById('stage').textContent = STAGES[Math.min(STAGES.length - 1, g.stage)];
  const VIGOUR = [[0.2, 'Resting'], [0.45, 'Quiet'], [0.7, 'Steady'], [0.88, 'Thriving'], [Infinity, 'Flourishing']];
  const vig = document.getElementById('vigour');
  if (vig) vig.textContent = VIGOUR.find(([t]) => g.health < t)[1];
  document.documentElement.style.setProperty('--health', String(g.health));
  const seasonEl = document.getElementById('season');
  if (seasonEl) seasonEl.textContent = season.name;

  const canvas = document.getElementById('tree');
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: SNAPSHOT });
  renderer.setPixelRatio(Math.min(devicePixelRatio, LIGHT ? 1.5 : 2));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.78;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const skel = buildSkeleton(g);
  const only = params.get('only');
  if (only) { skel.branches = skel.branches.filter((b) => only.split(',').includes(b.kind)); skel.leaves = []; skel.olives = []; skel.blossoms = []; }
  const tree = buildTree(skel, g);
  scene.add(tree);
  const parts = tree.userData.parts;

  const box = new Box3().setFromObject(tree);
  const sphere = box.getBoundingSphere(new Sphere());
  const H = Math.max(box.max.y, 1);
  const span = Math.max(sphere.radius, H * 0.55);

  // One soil texture, generated once and shared by the field and the basin under the tree.
  const earth = makeEarthTextures(512);
  const land = buildLandscape(renderer, { span, H, sunDir: SKY_SUN, earth });
  scene.add(...land.objects);
  scene.environment = land.environment;
  scene.environmentIntensity = 1.25;
  scene.fog = land.fog;

  // Low warm sun with long soft shadows; cool light from the darkening sky.
  const sun = new DirectionalLight(0xffb27a, 5.2);
  sun.position.copy(LIGHT_DIR).multiplyScalar(span * 4);
  sun.target.position.set(sphere.center.x, 0, sphere.center.z);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(LIGHT ? 2048 : 4096);
  const sc = sun.shadow.camera;
  sc.left = -span * 2.4; sc.right = span * 2.4; sc.top = span * 2.4; sc.bottom = -span * 2.4;
  sc.near = span * 0.5; sc.far = span * 9;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.004 * span;
  sun.shadow.radius = 6;
  scene.add(sun, sun.target);
  scene.add(new HemisphereLight(0xa9b2dc, 0x4a3a30, 1.7));

  // Bare, worked soil under the tree, blending into the orchard floor.
  // Worked, slightly darker earth in the basin under the canopy, fading into the field.
  const soil = makeSoilTextures(64);
  const groundR = span * 1.5;
  for (const t of [earth.map, earth.normalMap]) t.repeat.set((groundR * 2) / 2.2, (groundR * 2) / 2.2);
  const groundMat = new MeshStandardMaterial({
    map: earth.map, normalMap: earth.normalMap, alphaMap: soil.alphaMap, transparent: true, depthWrite: true, roughness: 1, color: 0xa29080,
  });
  groundMat.userData.baseTransparent = true;
  const ground = new Mesh(new CircleGeometry(groundR, 96), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.renderOrder = -1;
  scene.add(ground);

  // Contact occlusion where the trunk meets the soil.
  const ao = document.createElement('canvas');
  ao.width = ao.height = 128;
  const actx = ao.getContext('2d');
  const grd = actx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(20,14,12,0.6)');
  grd.addColorStop(0.35, 'rgba(20,14,12,0.32)');
  grd.addColorStop(1, 'rgba(20,14,12,0)');
  actx.fillStyle = grd;
  actx.fillRect(0, 0, 128, 128);
  const aoTex = new CanvasTexture(ao);
  aoTex.colorSpace = SRGBColorSpace;
  const contact = new Mesh(
    new CircleGeometry(g.trunkRadius * 5, 48),
    new MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, toneMapped: false }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.002;
  scene.add(contact);

  // A few stones half buried in the soil.
  const dressing = buildSoilDressing({ span, trunkR: g.trunkRadius });
  scene.add(dressing);

  // Roots spread with every active year; seen when the sap is shown.
  const now = stats.generatedAt ? Date.parse(stats.generatedAt) : Date.now();
  const born = stats.accountCreatedAt ? Date.parse(stats.accountCreatedAt) : now;
  const years = Math.max(0, (now - born) / (365.25 * 864e5));
  const roots = buildRoots(g, years, parts.barkMap);
  roots.mesh.visible = false;
  scene.add(roots.mesh);

  // Sap flow: as many particles as the last 30 days earned, as fast as the tree is healthy.
  const r = stats.recent || {};
  const activity = Math.min(1, Math.log1p(r.contributions30d || 0) / Math.log1p(150));
  const flow = buildFlow(skel, roots, { activity, pace: g.health, span });
  scene.add(flow.group);

  // Camera framing.
  const camera = new PerspectiveCamera(32, innerWidth / innerHeight, 0.05, span * 600);
  const target = new Vector3(sphere.center.x, H * 0.45, sphere.center.z);
  const fit = () => {
    const aspect = innerWidth / innerHeight;
    const vfov = (camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const need = Math.max(span / Math.sin(vfov / 2), span / Math.sin(hfov / 2)) * 1.08;
    return need * 0.86;
  };
  const dist = fit();
  // Debug view parameters for local inspection: ?zoom=0.4&az=1.2&ty=0.2
  const zoom = Number(params.get('zoom')) || 1;
  const az = Number(params.get('az')) || 0;
  if (params.has('ty')) target.y = H * Number(params.get('ty'));
  const view = new Vector3(0.62, 0.12, 0.76).normalize().applyAxisAngle(new Vector3(0, 1, 0), az);
  camera.position.copy(target).add(view.multiplyScalar(dist * zoom));
  camera.lookAt(target);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  // Left drag orbits, right drag pans in screen space (up and down as well
  // as sideways), the wheel zooms. Two fingers pan and pinch on touch screens.
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
  controls.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
  controls.minDistance = dist * 0.3;
  controls.maxDistance = dist * 1.8;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minPolarAngle = Math.PI * 0.12;
  controls.autoRotate = !SNAPSHOT && !REDUCED;
  controls.autoRotateSpeed = 0.35;
  let idle;
  controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(idle); });
  controls.addEventListener('end', () => {
    clearTimeout(idle);
    idle = setTimeout(() => { controls.autoRotate = !REDUCED; }, 9000);
  });
  controls.update();

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
  });

  // ------------------------------------------------------------- sap flow on click
  const note = document.getElementById('viewnote');
  let sapOn = false;
  let aimY = target.y;
  let aiming = false; // only while the sap view opens or closes, so panning stays free
  let noteTimer;
  const say = (text, ms) => {
    clearTimeout(noteTimer);
    note.textContent = text;
    note.classList.remove('dim');
    if (ms) noteTimer = setTimeout(() => note.classList.add('dim'), ms);
  };
  function setSap(on) {
    sapOn = on;
    contact.visible = !on;
    dressing.visible = !on;
    roots.mesh.visible = on;
    flow.group.visible = on;
    ghost(parts.leaves.material, on, 0.45); // the same crown stays recognisable while the sap shows through
    ghost(parts.bark.material, on, 0.6);
    ghost(parts.olives?.material, on, 0.7);
    ghost(parts.blossoms?.material, on, 0.5);
    ghost(groundMat, on, 0.14);
    ghost(land.objects[1].material, on, 0.35);
    for (const p of [parts.bark, parts.leaves, parts.olives]) if (p) p.castShadow = !on;
    aimY = on ? H * 0.25 : H * 0.45;
    aiming = true;
    if (on) say(`Sap rising with this month's work. Tap again to close.`);
    else say('', 0);
  }

  // A tap (not a drag) on the tree opens the sap flow; another tap closes it.
  const ray = new Raycaster();
  const ndc = new Vector2();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 450;
    down = null;
    if (moved > 6 || !quick) return;
    if (sapOn) { setSap(false); return; }
    const rect = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.intersectObjects([parts.bark, parts.leaves], false).length) setSap(true);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && sapOn) setSap(false); });
  if (params.get('view') === 'sap') setTimeout(() => setSap(true), 0);
  else if (!SNAPSHOT) setTimeout(() => { if (!sapOn) say('Tap the tree to see its sap rise', 6000); }, 5600);

  // Wind grows with health: a lively tree moves more.
  const windBase = 0.012 * Math.sqrt(H) * (0.6 + 0.6 * g.health);
  uniforms.uWind.value = SNAPSHOT ? 0 : windBase * (REDUCED ? 0.3 : 1);

  const introMs = SNAPSHOT || REDUCED ? 0 : 5200;
  uniforms.uGrow.value = introMs ? 0 : 1.2;
  const timer = new Timer();
  const t0 = performance.now();
  let frames = 0;

  document.body.classList.add('ready');
  if (SNAPSHOT) document.body.classList.add('snapshot');

  renderer.setAnimationLoop(() => {
    timer.update();
    const tnow = performance.now();
    if (introMs) {
      const k = Math.min(1, (tnow - t0) / introMs);
      uniforms.uGrow.value = (1 - Math.pow(1 - k, 3)) * 1.2;
    }
    const dt = Math.min(0.05, timer.getDelta());
    uniforms.uTime.value = timer.getElapsed();
    land.sky.material.uniforms.time.value = SNAPSHOT ? 0 : timer.getElapsed();
    flow.step(REDUCED ? dt * 0.3 : dt);
    if (aiming) {
      const dy = (aimY - controls.target.y) * Math.min(1, dt * 3);
      controls.target.y += dy; camera.position.y += dy;
      if (Math.abs(aimY - controls.target.y) < H * 0.002) aiming = false;
    }
    controls.update();
    // Keep the pan around the tree: from the roots to just above the crown.
    const t = controls.target, before = t.clone();
    const lim = span * 1.2;
    t.x = Math.min(sphere.center.x + lim, Math.max(sphere.center.x - lim, t.x));
    t.z = Math.min(sphere.center.z + lim, Math.max(sphere.center.z - lim, t.z));
    t.y = Math.min(H * 1.3, Math.max(-H * 0.15, t.y));
    camera.position.add(t.clone().sub(before));
    renderer.render(scene, camera);
    if (++frames === 3) window.__treeReady = true;
    if (SNAPSHOT && frames > 3) renderer.setAnimationLoop(null);
  });

  document.getElementById('replay')?.addEventListener('click', () => {
    const start = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / 5200);
      uniforms.uGrow.value = (1 - Math.pow(1 - k, 3)) * 1.2;
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  });
}

main().catch((e) => {
  console.error(e);
  document.body.classList.add('failed');
});
