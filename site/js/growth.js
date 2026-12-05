// Turns public activity stats into the numbers that shape the tree.
// Pure and deterministic: no DOM, no three.js.
// Built by Eng. Jad Ghantous

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const nz = (x) => (Number.isFinite(x) && x > 0 ? x : 0);
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const SEEDLING = {
  version: 1,
  generatedAt: null,
  accountCreatedAt: null,
  totals: { contributions: 0, commits: 0, mergedPullRequests: 0, releases: 0, repositories: 0 },
  recent: { contributions30d: 0, activeDays30d: 0 },
  streak: { current: 0, longest: 0 },
  monthly: [],
  repos: [],
};

export function deriveGrowth(stats) {
  const s = stats || SEEDLING;
  const t = s.totals || {};
  const C = nz(t.contributions);
  const commits = nz(t.commits);

  // Quantity: size keeps growing forever, but on a log scale.
  const size = Math.log2(1 + C / 40); // 0 at nothing, ~9 at 20k
  // Olives stay short and grow stout: height levels off while the trunk keeps thickening.
  const height = 1.4 + 0.8 * size; // metres
  const trunkRadius = 0.09 + 0.11 * size;
  const leafScale = Math.pow(height / 4, 0.5);

  // Growth bar: stages double in size, the bar fills toward the next stage.
  const stageF = Math.log2(1 + C / 25);
  const stage = Math.floor(stageF);
  const stageProgress = stageF - stage;

  // Frequency: health from the last 30 days, never fully dead.
  const r = s.recent || {};
  const active = clamp(nz(r.activeDays30d) / 30, 0, 1);
  const recentC = nz(r.contributions30d);
  const health = clamp(
    0.12 + 0.55 * smooth(0, 0.55, active) + 0.33 * clamp(Math.log1p(recentC) / Math.log1p(120), 0, 1),
    0,
    1,
  );

  // Every commit makes it greener.
  const greenness = clamp(Math.log1p(commits) / Math.log1p(3000), 0, 1);

  // Streaks give the trunk character.
  const st = s.streak || {};
  const gnarl = clamp(0.25 + 0.45 * smooth(0, 60, nz(st.longest)) + 0.3 * smooth(0, 9, size), 0, 1);

  const now = s.generatedAt ? Date.parse(s.generatedAt) : Date.now();
  const born = s.accountCreatedAt ? Date.parse(s.accountCreatedAt) : now - 365 * 864e5;
  const span = Math.max(864e5, now - born);

  const repos = (s.repos || []).map((rp) => {
    const c = nz(rp.commits);
    const last = rp.lastCommitAt ? Date.parse(rp.lastCommitAt) : null;
    const days = last ? Math.max(0, (now - last) / 864e5) : 9999;
    const created = rp.createdAt ? Date.parse(rp.createdAt) : born;
    return {
      id: String(rp.id),
      commits: c,
      vigor: clamp(Math.log1p(c) / Math.log1p(400), 0, 1.3),
      recency: Math.exp(-days / 120),
      age: clamp((created - born) / span, 0, 1), // 0 = oldest
    };
  });

  return {
    contributions: C,
    size,
    height,
    trunkRadius,
    leafScale,
    stage,
    stageProgress,
    health,
    greenness,
    gnarl,
    // Olives come from all activity (commits, pull requests, issues, reviews,
    // private work), on a gentle curve: a busy year loads the crown with fruit.
    olives: Math.round(Math.min(900, 80 + 260 * Math.log10(1 + nz(t.contributions) / 10))),
    blossomClusters: Math.min(nz(t.releases), 150),
    repos,
  };
}
