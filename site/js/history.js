// The dated history for the week and month tiers of the difference view.
// data/recent.json (written by the daily Action: the last 31 days of
// data/history.json) holds one compact record per day. Each record within the
// last month becomes a full stats-shaped object with an age in days, so every
// change can be dated to the day it appeared.
// No three.js here: the Action's tests import this file too.
// Built by Eng. Jad Ghantous

const DAY = 86400000;
export const MONTH_DAYS = 30;

/**
 * A stats-shaped object for the day of `rec`: today's stats overridden by the
 * record's fields. The same rule as buildPrev in action/fetch-stats.mjs.
 */
export function recordToStats(stats, rec) {
  let monthly = stats.monthly.map((m) => ({ ...m }));
  if (rec.month) {
    monthly = monthly.filter((m) => m.month <= rec.month.month);
    const at = monthly.findIndex((m) => m.month === rec.month.month);
    if (at >= 0) monthly[at].contributions = rec.month.contributions;
    else monthly.push({ month: rec.month.month, contributions: rec.month.contributions });
  }
  return {
    version: stats.version,
    generatedAt: rec.at,
    accountCreatedAt: stats.accountCreatedAt,
    totals: { ...rec.totals, repositories: rec.repos.length },
    recent: { ...rec.recent },
    streak: { ...rec.streak },
    monthly,
    repos: rec.repos.map(([id, createdAt, commits, lastCommitAt]) => ({ id, createdAt, commits, lastCommitAt })),
    research: { ...rec.research },
  };
}

const okRecord = (r) => r && typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && typeof r.at === 'string'
  && r.totals && r.recent && r.streak && r.research && Array.isArray(r.repos)
  && r.repos.every((x) => Array.isArray(x) && x.length === 4 && typeof x[0] === 'string');

/**
 * The earlier days as [{ age, date, stats }], newest first. The newest record
 * before today is always age 1 (the day tier compares with it, even after a
 * missed run); older ones are their distance in days, at least 2. Only days
 * within MONTH_DAYS are kept.
 */
export function snapshotsFrom(history, stats) {
  if (!Array.isArray(history)) return [];
  const today = stats.generatedAt.slice(0, 10);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const byDate = new Map();
  for (const r of history) if (okRecord(r) && r.date < today) byDate.set(r.date, r);
  const recs = [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  const out = [];
  recs.forEach((r, i) => {
    const days = Math.round((todayMs - Date.parse(`${r.date}T00:00:00Z`)) / DAY);
    if (days > MONTH_DAYS) return;
    try { out.push({ age: i === 0 ? 1 : Math.max(2, days), date: r.date, stats: recordToStats(stats, r) }); } catch { /* skip a bad day */ }
  });
  return out;
}

/** Fetches history.json; any failure gives []. */
export async function fetchHistory(url) {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return [];
    const body = await res.json();
    return Array.isArray(body) ? body : [];
  } catch { return []; }
}
