// The small round "what changed" button, bottom right. No text: the icon is two
// overlapping circles, one outlined (earlier) and one filled (today). It
// pulses softly when something changed and stays dull on a quiet day.
// Each tap steps through the tiers: off, since yesterday, the last week, the
// last month, the replay, off. Three small dots above the button show the tier
// (one, two, three lit; during the replay they light in turn), and in the week
// and month tiers a thin strip beside it runs from the oldest colour at the
// bottom to today's fluorescent green at the top.
// Built by Eng. Jad Ghantous
const NS = 'http://www.w3.org/2000/svg';
const LABELS = [
  'Show what changed since yesterday',
  'Showing what changed since yesterday',
  'Showing what changed in the last week',
  'Showing what changed in the last month',
  'Replaying the changes as they grew',
];

export function mountDiffButton({ changed, onToggle, ramp }) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `diffbtn ${changed ? 'live' : 'quiet'}`;
  el.setAttribute('aria-label', LABELS[0]);
  el.setAttribute('aria-pressed', 'false');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('aria-hidden', 'true');
  const back = document.createElementNS(NS, 'circle');
  back.setAttribute('cx', '9'); back.setAttribute('cy', '12'); back.setAttribute('r', '6.2');
  back.setAttribute('class', 'old');
  const front = document.createElementNS(NS, 'circle');
  front.setAttribute('cx', '15'); front.setAttribute('cy', '12'); front.setAttribute('r', '6.2');
  front.setAttribute('class', 'new');
  svg.append(back, front);
  el.append(svg);
  const dots = document.createElement('span');
  dots.className = 'diffdots';
  dots.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) dots.append(document.createElement('i'));
  el.append(dots);
  const strip = document.createElement('span');
  strip.className = 'diffstrip';
  strip.setAttribute('aria-hidden', 'true');
  el.append(strip);
  // A click is a tap on a button above the canvas: it never reaches the scene.
  el.addEventListener('click', () => onToggle());
  document.body.append(el);
  return {
    el,
    // tier: 0 off, 1 day, 2 week, 3 month, 4 replay
    set(tier) {
      el.classList.toggle('on', tier > 0);
      for (let i = 0; i < 4; i++) el.classList.toggle(`t${i + 1}`, tier === i + 1);
      el.setAttribute('aria-pressed', tier > 0 ? 'true' : 'false');
      el.setAttribute('aria-label', LABELS[tier] || LABELS[0]);
      if (tier >= 2 && ramp) strip.style.background = `linear-gradient(to top, ${ramp(tier === 2 ? 7 : 30).join(', ')})`;
    },
    // Something changed in one of the tiers: the soft pulse.
    setLive(on) {
      el.classList.toggle('live', on);
      el.classList.toggle('quiet', !on);
    },
  };
}
