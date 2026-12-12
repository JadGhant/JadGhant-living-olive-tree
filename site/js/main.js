// The living olive tree, at dusk. Built by Eng. Jad Ghantous
import {
  WebGLRenderer, Scene, PerspectiveCamera, DirectionalLight, HemisphereLight, Mesh, ACESFilmicToneMapping,
  SRGBColorSpace, PCFShadowMap, CircleGeometry, MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, Vector3,
  Vector2, Box3, Sphere, Timer, Raycaster, MOUSE, TOUCH,
  Color, BufferGeometry, Float32BufferAttribute, PointsMaterial, Points,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadAncestor } from './ancestor.js';
import { deriveGrowth, SEEDLING } from './growth.js';
import { buildSkeleton } from './skeleton.js';
import { buildTree, uniforms } from './tree-mesh.js';
import { makeSoilTextures } from './textures.js';
import { seasonFor } from './season.js';
import { buildFlow } from './flow.js';
import { buildLandscape } from './landscape.js';
import { makeEarthTextures, buildSoilDressing } from './soil.js';
import { buildSetting } from './setting.js';
import { ageHex, diffU, patchGrey, stepGrey } from './diffview.js';

const params = new URLSearchParams(location.search);
const SNAPSHOT = params.has('snapshot');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LIGHT = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;

// The sun has just set behind the hills to the west; the light keeps a little more height.
const SUN_AZ = 3.3; // behind the tree from the default view, so the glow sits behind the crown
const fromAngles = (az, el) => new Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
const SKY_SUN = fromAngles(SUN_AZ, (5 * Math.PI) / 180);
const LIGHT_DIR = fromAngles(SUN_AZ, (13 * Math.PI) / 180);

// Test data (lab page, rewind slider) and the earlier stats for "what changed".
// The dev parts run only when the matching URL parameter is present.
function readLab(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && v.totals ? v : null;
  } catch { return null; }
}
async function fetchStats(spec) {
  if (spec === 'lab-today') return readLab('olive-lab-today');
  if (spec === 'lab-prev') return readLab('olive-lab-prev');
  if (!/^[\w\-/]+\.json$/.test(spec) || spec.includes('..')) return null;
  try {
    const res = await fetch(`data/${spec}`, { cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

async function loadStats() {
  // Optional ?data=fake/c2000.json for local testing; only plain relative paths.
  // ?data=lab reads the lab page's "today" set; ?history=fake&day=N or
  // ?history=lab&day=1|2 pick a day of the rewind slider.
  let alt = params.get('data');
  const hist = params.get('history');
  if (hist) {
    const day = Number(params.get('day')) || (hist === 'fake' ? 7 : 2);
    if (hist === 'fake') alt = `fake/day-${Math.min(7, Math.max(1, day))}.json`;
    else alt = day === 1 ? 'lab-prev' : 'lab-today';
  } else if (alt === 'lab') alt = 'lab-today';
  if (alt) {
    const s = await fetchStats(alt);
    if (s) return s;
    if (alt.startsWith('lab')) return fetchStatsDefault();
  }
  return fetchStatsDefault();
}

async function fetchStatsDefault() {
  try {
    const res = await fetch('data/stats.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    return SEEDLING;
  }
}

// The new limbs carry on the Ancestor's stubs, so their bark must read as the
// same wood: tint the procedural bark until its average colour matches the
// scanned trunk's (after the trunk's own warm grade).
function matchBark(limbMat, trunkMat) {
  const mean = (img) => {
    if (!img || !img.width) return null;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, 64, 64);
    const d = x.getImageData(0, 0, 64, 64).data;
    const lin = (v) => Math.pow(v / 255, 2.2);
    const m = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += lin(d[i + k]);
    return m.map((v) => v / (d.length / 4));
  };
  const a = mean(trunkMat.map?.image);
  const b = mean(limbMat.map?.image);
  if (!a || !b) return;
  const warm = [1.05, 0.98, 0.9];
  // The trunk's texture has ambient occlusion baked in; the limbs get theirs
  // from vertex colours, so aim a little lighter than the raw mean.
  limbMat.color.setRGB(...[0, 1, 2].map((k) => Math.min(2.5, (a[k] * warm[k] * 1.1) / b[k])));
}

// Soft glowing points at each olive, green to purple by ripeness.
function buildOliveGlow(olives, S) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  const green = new Color('#3fcf4a'), purple = new Color('#a43fe0');
  const pos = [], col = [];
  const k = new Color();
  for (const o of olives) {
    pos.push(o.pos.x, o.pos.y, o.pos.z);
    k.copy(green).lerp(purple, Math.min(1, Math.max(0, (o.ripe - 0.3) / 0.4)));
    col.push(k.r, k.g, k.b);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  const mat = new PointsMaterial({
    size: 0.38 * S, map: new CanvasTexture(c), vertexColors: true, transparent: true,
    depthWrite: false, depthTest: false, sizeAttenuation: true, toneMapped: false,
  });
  const pts = new Points(geo, mat);
  pts.renderOrder = 5;
  return pts;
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

// The earlier stats must look like stats.json, or the page ignores them.
function validPrev(p, stats) {
  const num = (v) => Number.isFinite(v) && v >= 0;
  try {
    if (!p || typeof p !== 'object' || !Array.isArray(p.repos) || !Array.isArray(p.monthly)) return false;
    if (!['contributions', 'commits', 'mergedPullRequests', 'releases'].every((k) => num(p.totals[k]))) return false;
    if (!num(p.recent.contributions30d) || !num(p.recent.activeDays30d) || !num(p.streak.current)) return false;
    if (!p.monthly.every((m) => typeof m.month === 'string' && num(m.contributions))) return false;
    if (!p.repos.every((r) => r && typeof r.id === 'string' && num(r.commits))) return false;
    // It must be older than today's data.
    return !(Date.parse(p.generatedAt) >= Date.parse(stats.generatedAt));
  } catch { return false; }
}

// The earlier stats: ?prev=lab or ?prev=fake/day-1.json for local tests, otherwise
// data/prev.json (written by the daily build). Missing or invalid: no "what changed".
async function loadPrev(stats) {
  const spec = params.get('prev');
  if (spec) return fetchStats(spec === 'lab' ? 'lab-prev' : spec);
  if (SNAPSHOT || params.has('data') || params.has('history')) return null;
  try {
    const res = await fetch('data/prev.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const p = await res.json();
    return validPrev(p, stats) ? p : null;
  } catch { return null; }
}

async function main() {
  const stats = await loadStats();
  const prevStats = await loadPrev(stats);
  const g = deriveGrowth(stats);
  const season = seasonFor(params.has('month') ? new Date(2026, Number(params.get('month')) - 1, 15) : new Date());
  // Olives hang all year, a natural mix from green to black; only the
  // blossom follows the season.
  g.ripen = null;
  // Spring bloom: seasonal flower clusters on top of the ones releases earn.
  g.blossomClusters += Math.round(season.bloom * (12 + 14 * g.size));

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
  // The Ancestor: an ancient trunk; the procedural limbs and crown grow out of
  // its pruned stubs. It loads first so the skeleton knows them. ?classic
  // shows the old fully procedural trunk.
  const ANCESTOR = !params.has('classic');
  // ?model=ancestor shows the earlier trunk-only model with grown limbs.
  const MODEL = params.get('model') || 'mythical';
  const anc = ANCESTOR
    ? await loadAncestor({
      model: MODEL,
      height: (MODEL === 'mythical' ? 1.3 : 0.75) * g.height,
      rotation: Number(params.get('arot')) || 0,
      life: g.health,
    })
    : null;
  if (anc) { g.sockets = anc.sockets; g.twigs = anc.twigs; }
  const skel = buildSkeleton(g);
  if (anc) {
    // Sap reaches every limb of the old trunk through its living bark.
    const trunk = skel.branches.find((b) => b.kind === 'trunk');
    for (const b of trunk.children) b.sapPath = anc.sapPath(b.pts[0]);
    // On the whole-tree model, sap also reaches the model's own twigs all over the crown.
    if (anc.twigs) {
      const step = Math.max(1, Math.floor(anc.twigs.length / 90));
      skel.sapTips = anc.twigs.filter((_, i) => i % step === 0)
        .map((a) => ({ kind: 'twig', pts: [a.pos, a.pos.clone()], children: [], sapPath: anc.sapPath(a.pos) }));
    }
  }
  const only = params.get('only');
  if (only) { skel.branches = skel.branches.filter((b) => only.split(',').includes(b.kind)); skel.leaves = []; skel.olives = []; skel.blossoms = []; }
  const tree = buildTree(ANCESTOR ? { ...skel, branches: skel.branches.filter((b) => b.kind !== 'trunk') } : skel, g);
  scene.add(tree);
  const parts = tree.userData.parts;
  if (anc) {
    scene.add(anc.object);
    matchBark(parts.bark.material, anc.material);
  }

  const box = new Box3().setFromObject(tree);
  if (anc) box.union(new Box3().setFromObject(anc.object));
  const sphere = box.getBoundingSphere(new Sphere());
  const H = Math.max(box.max.y, 1);
  const span = Math.max(sphere.radius, H * 0.55);

  // One soil texture, generated once and shared by the field and the basin under the tree.
  const earth = makeEarthTextures(512);
  const land = buildLandscape(renderer, { span, H, sunDir: SKY_SUN, earth });
  scene.add(...land.objects);
  scene.environment = land.environment;
  scene.environmentIntensity = 1.25;
  // The sunset sky lit the pale old wood almost entirely, gilding the sunlit
  // side; the wood and leaves take less of it and more of the sun.
  const skyOn = (mat, k) => { if (mat) { mat.envMap = land.environment; mat.envMapIntensity = k; } };
  skyOn(anc?.material, 0.45);
  skyOn(parts.leaves.material, 0.55);
  scene.fog = land.fog;

  // Low warm sun with long soft shadows; cool light from the darkening sky.
  const sun = new DirectionalLight(0xffd3b0, 3.6); // soft enough that the sunlit side of the pale old wood keeps its detail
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
  scene.add(new HemisphereLight(0xa9b2dc, 0x4a3a30, 2.2));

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
  const dressing = buildSoilDressing({ span, trunkR: anc ? Math.max(g.trunkRadius, anc.footR) : g.trunkRadius });
  scene.add(dressing);

  // Sap flow: as many particles as the last 30 days earned, as fast as the tree is healthy.
  const r = stats.recent || {};
  const activity = Math.min(1, Math.log1p(r.contributions30d || 0) / Math.log1p(150));
  // Sap rises from the trunk's foot into the branches; no roots are drawn.
  const flow = buildFlow(skel, { paths: [], meta: [] }, { activity, pace: g.health, span });
  scene.add(flow.group);

  // In the sap view every olive glows where it hangs: green while young,
  // purple as it ripens.
  const oliveGlow = buildOliveGlow(skel.olives, g.leafScale);
  oliveGlow.visible = false;
  scene.add(oliveGlow);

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
  const setting = await buildSetting({ stats, prev: prevStats, span, H, dist, controls, replaces: [ground, contact, dressing, land.objects[1]] });
  scene.add(setting);

  // "What changed": a soft animation on open and the difference view, when
  // earlier stats exist. Any failure here leaves the page as it was.
  let wn = null, diffOn = false, diffTier = 0, diffBtn = null;
  if (prevStats) {
    try {
      const { buildWhatsNew } = await import('./whatsnew.js');
      wn = buildWhatsNew({
        stats, prev: prevStats, g, skel, parts, setting, barkBranches: ANCESTOR ? skel.branches.filter((b) => b.kind !== 'trunk') : skel.branches,
        animate: !SNAPSHOT && !REDUCED, loop: params.has('loop'), at: params.has('wnat') ? Number(params.get('wnat')) : null,
      });
    } catch (e) { console.warn('what changed: skipped', e); wn = null; }
  }
  if (wn) {
    scene.add(wn.group);
    if (params.has('prev')) window.__wn = wn; // dev checks only
    // Every material learns the grey look once, so the view never recompiles a shader.
    patchGrey(scene);
    if (!document.body.classList.contains('village')) {
      new MutationObserver((_, ob) => {
        if (document.body.classList.contains('village')) { patchGrey(scene); ob.disconnect(); }
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    const lk = params.get('look'); // ?look=shoot or ?look=oil: close view of what is new
    if ((lk === 'shoot' || lk === 'oil') && wn.focus[lk]) {
      const c = wn.focus[lk], dir = camera.position.clone().sub(controls.target).normalize();
      controls.target.copy(c);
      camera.position.copy(c).addScaledVector(dir, lk === 'oil' ? 1.3 : dist * (Number(params.get('lz')) || 0.14));
      controls.update();
    }
    if (!SNAPSHOT) {
      const { mountDiffButton } = await import('./diffbutton.js');
      const ramp = (days) => [days, ...[0.8, 0.6, 0.4, 0.2].map((f) => Math.max(2, Math.round(days * f))), 1].map(ageHex);
      diffBtn = mountDiffButton({ changed: wn.changed, ramp, onToggle: () => setDiff(nextTier(diffTier)) });
      // Week and month: the last month of the dated history (data/recent.json), read once the scene is up. ?hist=fake/history.json for local tests.
      const histSpec = params.get('hist');
      const histUrl = histSpec && /^[\w\-/]+\.json$/.test(histSpec) && !histSpec.includes('..') ? `data/${histSpec}`
        : params.has('prev') || params.has('data') ? null : 'data/recent.json';
      if (histUrl) {
        setTimeout(async () => {
          try {
            const { fetchHistory, snapshotsFrom } = await import('./history.js');
            const a = wn.addHistory(snapshotsFrom(await fetchHistory(histUrl), stats));
            if (a.week || a.month) diffBtn.setLive(true);
            if (params.has('prev')) window.__snaps = a; // dev checks only
          } catch (e) { console.warn('what changed: history skipped', e); }
        }, 1500);
      }
    }
  }
  // Concept 2: the rewind slider (dev only); keeps the camera across reloads.
  let restored = false;
  if (params.has('history')) {
    const rw = await import('./rewind.js');
    restored = rw.restoreCamera(camera, controls);
    rw.mountRewind({ params, camera, controls });
  }

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
  });

  // ------------------------------------------------------------- sap flow on click
  let sapOn = false;
  let aimY = target.y;
  let aiming = false; // only while the sap view opens or closes, so panning stays free
  function setSap(on) {
    if (on && (diffOn || diffTier)) setDiff(false); // one view at a time
    sapOn = on;
    contact.visible = !on;
    dressing.visible = !on;
    oliveGlow.visible = on;
    flow.group.visible = on;
    ghost(parts.leaves.material, on, 0.45); // the same crown stays recognisable while the sap shows through
    ghost(parts.bark.material, on, 0.6);
    ghost(anc?.material, on, 0.35);
    ghost(parts.olives?.material, on, 0.7);
    ghost(parts.blossoms?.material, on, 0.5);
    ghost(groundMat, on, 0.14);
    ghost(land.objects[1].material, on, 0.35);
    for (const p of [parts.bark, parts.leaves, parts.olives]) if (p) p.castShadow = !on;
    aimY = H * 0.45;
    aiming = true;
  }

  // The difference view: everything greys, only what changed turns green. It
  // never overlaps the sap view or the oil glow: opening either closes it, and
  // opening it closes them.
  // Tiers: 0 off, 1 since yesterday, 2 the last week, 3 the last month, 4 the
  // replay (in colour, the period's changes grow back in). A tier that would
  // show nothing more than the shorter one is skipped; with reduced motion
  // there is no replay.
  function nextTier(t) {
    const a = wn.ages;
    if (t === 0) return wn.changed || !(a.week || a.month) ? 1 : a.week ? 2 : 3; // open on the first tier with something to show
    if (t === 1 && a.week) return 2;
    if (t <= 2 && a.month) return 3;
    if (t <= 3 && !REDUCED && (wn.changed || a.week || a.month)) return 4;
    return 0;
  }
  function setDiff(t) {
    const tier = t === true ? 1 : t ? t : 0;
    if (!wn) return;
    if (diffTier === 4 && tier !== 4) { wn.stopReplay(); diffTier = 0; if (diffBtn) diffBtn.set(0); }
    if (tier === 4) {
      const a = wn.ages;
      diffOn = false; // the grey eases out while the replay starts
      diffTier = 4;
      wn.startReplay(a.month ? 30 : a.week ? 7 : 1, () => { diffTier = 0; if (diffBtn) diffBtn.set(0); });
      if (diffBtn) diffBtn.set(4);
      return;
    }
    if (tier && diffTier) { // from one tier to another: the grey stays, only the window moves
      diffTier = tier;
      wn.setWindow([0, 1, 7, 30][tier]);
      if (diffBtn) diffBtn.set(tier);
      return;
    }
    const on = tier > 0;
    if (on === diffOn) return;
    diffTier = tier;
    if (tier) wn.setWindow([0, 1, 7, 30][tier]); // closing keeps the window, so older changes fade with the grey
    if (on) {
      if (sapOn) setSap(false);
      const glow = setting.userData.oilGlow;
      if (glow && glow.on) glow.set(false);
      wn.finish(); // show today's final state, then grey it
    }
    diffOn = on;
    if (diffBtn) diffBtn.set(tier);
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
    if (e.defaultPrevented && diffOn) setDiff(false); // the tap lit the oil
    if (moved > 6 || !quick || e.defaultPrevented) return; // defaultPrevented: the tap was on the oil
    if (sapOn) { setSap(false); return; }
    const rect = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.intersectObjects([parts.bark, parts.leaves, ...(anc ? [anc.object] : [])], true).length) setSap(true);
  });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (sapOn) setSap(false);
    if (diffOn || diffTier) setDiff(false);
  });
  if (params.get('view') === 'sap') setTimeout(() => setSap(true), 0);
  if (wn && params.has('diff')) { setDiff(Math.min(3, Math.max(1, Number(params.get('diff')) || 1))); stepGrey(0, true, true); } // dev: open with the difference view on (?diff=2 week, 3 month)

  // Wind grows with health: a lively tree moves more.
  const windBase = 0.012 * Math.sqrt(H) * (0.6 + 0.6 * g.health);
  uniforms.uWind.value = SNAPSHOT ? 0 : windBase * (REDUCED ? 0.3 : 1);

  const introMs = SNAPSHOT || REDUCED || restored ? 0 : 5200;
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
    if (wn) {
      const b = document.body.classList;
      wn.update(tnow / 1000, (b.contains('ready') && b.contains('village')) || b.contains('loader-timeout'));
      if (wn.replaying) wn.updateView(); // the replay drives the grey itself
      else if (diffOn || diffU.uGrey.value > 0) { stepGrey(dt, diffOn, REDUCED); wn.updateView(); }
    }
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

}

main().catch((e) => {
  console.error(e);
  document.body.classList.add('failed');
});
