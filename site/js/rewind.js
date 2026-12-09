// Concept 2, "rewind slider" (dev prototype, loaded only with ?history=fake|lab).
// A thin bottom slider drawn as a slim olive branch with a leaf-shaped thumb:
// no numbers, no labels. Letting go of the thumb on another day reloads the
// page with that day's data (?day=N); the camera is carried across the reload
// in sessionStorage. ?history=fake has 7 days (data/fake/day-1..7.json);
// ?history=lab has two (the lab's "yesterday" and "today").
// Built by Eng. Jad Ghantous
const KEY = 'olive-rewind-camera';
const NS = 'http://www.w3.org/2000/svg';

export function restoreCamera(camera, controls) {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    if (!v || Date.now() - v.at > 30000) return false; // only a reload we just made
    camera.position.set(...v.p);
    controls.target.set(...v.t);
    controls.update();
    return true;
  } catch { return false; }
}

function saveCamera(camera, controls) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), p: camera.position.toArray(), t: controls.target.toArray() }));
  } catch { /* storage may be blocked */ }
}

const el = (name, attrs, parent) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

export function mountRewind({ params, camera, controls }) {
  const hist = params.get('history');
  const steps = hist === 'fake' ? 7 : 2;
  let day = Math.min(steps, Math.max(1, Number(params.get('day')) || (hist === 'fake' ? 7 : 2)));

  const W = 600, H = 44, PAD = 26, Y = 24;
  const box = document.createElement('div');
  box.setAttribute('role', 'slider');
  box.setAttribute('aria-valuemin', '1');
  box.setAttribute('aria-valuemax', String(steps));
  box.setAttribute('aria-valuenow', String(day));
  box.setAttribute('aria-label', 'Rewind');
  box.tabIndex = 0;
  box.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);width:min(560px,78vw);height:44px;'
    + 'touch-action:none;cursor:pointer;z-index:20;outline:none;user-select:none;-webkit-user-select:none;';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: '100%', 'aria-hidden': 'true' });
  svg.style.cssText = 'display:block;overflow:visible;';
  box.appendChild(svg);

  // The branch: a thin brown line with a slight sway and a few tiny side twigs.
  const x = (d) => PAD + ((W - 2 * PAD) * (d - 1)) / Math.max(1, steps - 1);
  const line = `M${PAD - 14} ${Y + 1} C${W * 0.22} ${Y - 3} ${W * 0.38} ${Y + 4} ${W * 0.52} ${Y} S${W * 0.84} ${Y - 3} ${W - PAD + 14} ${Y + 1}`;
  el('path', { d: line, fill: 'none', stroke: 'rgba(235,222,190,0.55)', 'stroke-width': '7', 'stroke-linecap': 'round', transform: 'translate(0 1.2)' }, svg);
  el('path', { d: line, fill: 'none', stroke: '#5a3d22', 'stroke-width': '4', 'stroke-linecap': 'round' }, svg);
  el('path', { d: line, fill: 'none', stroke: '#9a7448', 'stroke-width': '1', 'stroke-linecap': 'round', transform: 'translate(0 -0.7)' }, svg);
  // One small leaf at each day (no numbers).
  for (let d = 1; d <= steps; d++) {
    const up = d % 2 ? -1 : 1;
    el('path', {
      d: 'M0 0 Q7 -4.5 15 0 Q7 4.5 0 0Z', fill: '#556b2a', stroke: 'rgba(235,222,190,0.6)', 'stroke-width': '0.6',
      transform: `translate(${x(d)} ${Y}) rotate(${up * 38}) `,
    }, svg);
  }
  // The thumb: a bigger, brighter olive leaf.
  const thumb = el('g', {}, svg);
  el('path', { d: 'M-19 0 Q0 -13 19 0 Q0 13 -19 0Z', fill: '#c4d27f', stroke: '#33401a', 'stroke-width': '1.4' }, thumb);
  el('path', { d: 'M-16 0 L16 0', stroke: '#4f5f26', 'stroke-width': '0.9', 'stroke-linecap': 'round' }, thumb);
  const place = (d) => thumb.setAttribute('transform', `translate(${d} ${Y - 7}) rotate(-24)`);
  place(x(day));
  document.body.appendChild(box);

  const dayAt = (clientX) => {
    const r = box.getBoundingClientRect();
    const u = ((clientX - r.left) / r.width) * W;
    return Math.min(steps, Math.max(1, 1 + Math.round(((u - PAD) / (W - 2 * PAD)) * (steps - 1))));
  };
  const go = (d) => {
    if (d === Number(new URLSearchParams(location.search).get('day') || (hist === 'fake' ? 7 : 2))) return;
    saveCamera(camera, controls);
    const q = new URLSearchParams(location.search);
    q.set('day', String(d));
    location.search = q.toString();
  };

  let drag = false;
  box.addEventListener('pointerdown', (e) => {
    drag = true;
    box.setPointerCapture(e.pointerId);
    day = dayAt(e.clientX);
    place(x(day));
    e.stopPropagation();
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const raw = ((e.clientX - box.getBoundingClientRect().left) / box.getBoundingClientRect().width) * W;
    place(Math.min(x(steps), Math.max(x(1), raw)));
    day = dayAt(e.clientX);
  });
  const end = () => {
    if (!drag) return;
    drag = false;
    place(x(day));
    go(day);
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') go(Math.max(1, day - 1));
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') go(Math.min(steps, day + 1));
    else return;
    e.preventDefault();
  });
}
