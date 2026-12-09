// The small round "what changed" button, bottom right. No text: the icon is two
// overlapping circles, one outlined (yesterday) and one filled (today). It
// pulses softly when something changed and stays dull on a quiet day.
// Built by Eng. Jad Ghantous
const NS = 'http://www.w3.org/2000/svg';

export function mountDiffButton({ changed, onToggle }) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `diffbtn ${changed ? 'live' : 'quiet'}`;
  el.setAttribute('aria-label', changed ? 'Show what changed since yesterday' : 'Show what changed since yesterday (nothing changed)');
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
  // A click is a tap on a button above the canvas: it never reaches the scene.
  el.addEventListener('click', () => onToggle());
  document.body.append(el);
  return {
    el,
    set(on) {
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    },
  };
}
