// The olive year, read from the visitor's calendar (northern hemisphere).
// Spring brings bloom; autumn ripens the olives from green to black.
// Built by Eng. Jad Ghantous

// Mean ripeness of the crop by month (0 green, 1 black), Jan..Dec.
const RIPE = [0.92, 0.95, 0.97, 0.08, 0.05, 0.05, 0.08, 0.14, 0.25, 0.45, 0.7, 0.85];
// Bloom intensity by month: buds in April, full bloom in May, petals fall in June.
const BLOOM = [0, 0, 0, 0.35, 1, 0.55, 0, 0, 0, 0, 0, 0];
const NAMES = ['Winter', 'Winter', 'Early spring', 'Spring', 'Bloom', 'Fruit set', 'Summer', 'Summer', 'Veraison', 'Ripening', 'Harvest', 'Winter'];

export function seasonFor(date = new Date()) {
  const m = date.getMonth();
  const d = (date.getDate() - 1) / 30;
  const n = (m + 1) % 12;
  const lerp = (a, b) => a[m] + (a[n] - a[m]) * d;
  return { month: m, name: NAMES[m], ripen: lerp(RIPE), bloom: lerp(BLOOM) };
}
