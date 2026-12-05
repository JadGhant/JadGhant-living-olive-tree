// oil-glow.js - tap the oil store and the oil lights up from within.
// A tap on any vessel toggles a warm, breathing glow (emissive boost, soft
// halo sprites and one point light); Escape switches it off. No text is shown.
// The caller must call makeOilClickable() BEFORE main.js registers its tree tap
// handler: a vessel tap calls preventDefault(), which main.js reads to skip the
// tree. It must not stop propagation: OrbitControls hears the finger lift on the
// document, and a lift it never hears leaves a ghost touch that freezes panning.
// Built by Eng. Jad Ghantous
import {
  AdditiveBlending, CanvasTexture, Color, Group, PointLight, Raycaster, Sprite, SpriteMaterial, Vector2, Vector3,
} from 'three';

const FADE = 0.8;        // seconds to fade in or out
const PERIOD = 3;        // seconds per breath
const LIGHT_MAX = 18;    // point light intensity (candela) at full glow
const HALO_MAX = 0.9;    // halo opacity at full glow

let haloTexture = null;  // one radial gradient, shared by every halo
function getHaloTexture() {
  if (haloTexture) return haloTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  haloTexture = new CanvasTexture(c);
  return haloTexture;
}

export function makeOilClickable({ targets, oils, camera, dom, lightAt }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const object = new Group();
  const light = new PointLight(0xffc56a, 0, 6, 2);
  light.castShadow = false;
  light.position.copy(lightAt);
  object.add(light);

  // Each oil keeps its own phase so the vessels do not pulse in unison.
  const items = oils.map((mesh, i) => {
    mesh.material.userData.baseEmissive = mesh.material.emissiveIntensity;
    return { mesh, phase: i * 1.7, halo: null };
  });

  let on = false;
  let level = 0;          // 0 = off, 1 = fully lit
  let raf = 0;
  let last = 0;

  // Halos are built on first use, once the scene's world matrices are settled.
  function buildHalos() {
    for (const it of items) {
      if (it.halo) continue;
      const { mesh } = it;
      mesh.updateWorldMatrix(true, false);
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const bs = mesh.geometry.boundingSphere;
      const centre = bs.center.clone().applyMatrix4(mesh.matrixWorld);
      const s = mesh.getWorldScale(new Vector3());
      const radius = bs.radius * Math.max(s.x, s.y, s.z);
      const mat = new SpriteMaterial({
        map: getHaloTexture(), color: new Color(mesh.material.color).lerp(new Color(0xffffff), 0.3), blending: AdditiveBlending,
        transparent: true, depthWrite: false, opacity: 0,
      });
      it.halo = new Sprite(mat);
      it.halo.position.copy(centre);
      // Well beyond the glass, so the light seems to spill out of the vessel.
      it.halo.scale.setScalar(Math.max(0.35, radius * 7));
      it.halo.renderOrder = 3;
      object.add(it.halo);
    }
  }

  function apply(time) {
    for (const it of items) {
      const base = it.mesh.material.userData.baseEmissive;
      const glow = reduced ? 3 : 3 + 0.6 * Math.sin((time / PERIOD) * Math.PI * 2 + it.phase);
      it.mesh.material.emissiveIntensity = base + (glow - base) * level;
      if (it.halo) it.halo.material.opacity = level * HALO_MAX;
    }
    light.intensity = level * LIGHT_MAX;
  }

  // Runs only while fading or lit; stops itself once fully off.
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const target = on ? 1 : 0;
    level = reduced ? target : level + Math.sign(target - level) * Math.min(Math.abs(target - level), dt / FADE);
    apply(now / 1000);
    raf = on || level > 0 ? requestAnimationFrame(frame) : 0;
  }

  function set(value) {
    on = !!value;
    if (on) buildHalos();
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  // Picking: one shared raycaster, as in main.js.
  const ray = new Raycaster();
  const ndc = new Vector2();
  function hits(e) {
    const rect = dom.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(targets, true).length > 0;
  }

  // A tap (not a drag) on a vessel toggles the glow; same rule as the tree tap.
  let down = null;
  dom.addEventListener('pointerdown', (e) => {
    down = e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
  });
  dom.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 450;
    down = null;
    if (moved > 6 || !quick) return;
    if (hits(e)) {
      e.preventDefault(); // marks the tap as taken, so the tree's tap handler skips it
      set(!on);
    }
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && on) set(false); });

  // Hover: a pointer cursor over the vessels, at most one raycast per frame.
  let pending = null;
  dom.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const first = !pending;
    pending = e;
    if (!first) return;
    requestAnimationFrame(() => {
      const ev = pending;
      pending = null;
      dom.style.cursor = hits(ev) ? 'pointer' : '';
    });
  });
  dom.addEventListener('pointerleave', () => { dom.style.cursor = ''; });

  return { object, set, get on() { return on; } };
}
