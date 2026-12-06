#!/usr/bin/env node
// Built by Eng. Jad Ghantous
//
// Fetches the public GitHub profile data of one user and writes
// site/data/stats.json (schema version 1, see docs/DATA.md). Runs inside a
// GitHub Action with the built-in GITHUB_TOKEN; no secrets, no dependencies
// (Node 22 fetch, node:crypto, node:fs only).
//
// Notes on semantics:
// - Research: ORCID_ID (public iD) -> ORCID public API lists works and DOIs,
//   Crossref gives is-referenced-by-count per DOI. Both public, no keys.
// - `user(login:)` is used, never `viewer` (an Actions token has no viewer).
// - totals.commits = sum(totalCommitContributions) + sum(restrictedContributionsCount).
//   Private activity is mostly commits, so counting every restricted
//   contribution as a commit is an APPROXIMATION (it can include private
//   PRs, issues and reviews).
// - Private work cannot be listed per repository. Each calendar month with
//   restricted contributions becomes one synthetic repo entry
//   (id = sha256("priv:YYYY-MM")); with more than 48 such months they are
//   merged per quarter (id = sha256("priv:YYYY-Qn")).
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.resolve(HERE, '..', 'site', 'data', 'stats.json');
const API = 'https://api.github.com/graphql';
const DAY = 86400000;
const MAX_PRIVATE_ENTRIES = 48;

// ---------------------------------------------------------------- validator

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID_RE = /^[0-9a-f]{12}$/;

function exactKeys(obj, keys, where) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error(`validation: ${where} must be an object`);
  }
  if (Object.keys(obj).sort().join(',') !== [...keys].sort().join(',')) {
    throw new Error(`validation: unexpected or missing keys in ${where}`);
  }
}
function count(v, where) {
  if (!Number.isInteger(v) || v < 0) throw new Error(`validation: ${where} must be a non-negative integer`);
}
function iso(v, where) {
  if (typeof v !== 'string' || !ISO_RE.test(v) || Number.isNaN(Date.parse(v))) {
    throw new Error(`validation: ${where} must be an ISO 8601 UTC timestamp`);
  }
}

export function validateStats(s) {
  exactKeys(s, ['version', 'generatedAt', 'accountCreatedAt', 'totals', 'recent', 'streak', 'monthly', 'repos', 'research'], 'root');
  if (s.version !== 1) throw new Error('validation: version must be 1');
  iso(s.generatedAt, 'generatedAt');
  iso(s.accountCreatedAt, 'accountCreatedAt');
  exactKeys(s.totals, ['contributions', 'commits', 'mergedPullRequests', 'releases', 'repositories'], 'totals');
  for (const k of Object.keys(s.totals)) count(s.totals[k], `totals.${k}`);
  exactKeys(s.recent, ['contributions30d', 'activeDays30d'], 'recent');
  count(s.recent.contributions30d, 'recent.contributions30d');
  count(s.recent.activeDays30d, 'recent.activeDays30d');
  if (s.recent.activeDays30d > 30) throw new Error('validation: activeDays30d exceeds 30');
  exactKeys(s.streak, ['current', 'longest'], 'streak');
  count(s.streak.current, 'streak.current');
  count(s.streak.longest, 'streak.longest');
  if (!Array.isArray(s.monthly)) throw new Error('validation: monthly must be an array');
  s.monthly.forEach((m, i) => {
    exactKeys(m, ['month', 'contributions'], `monthly[${i}]`);
    if (typeof m.month !== 'string' || !MONTH_RE.test(m.month)) throw new Error(`validation: monthly[${i}].month format`);
    count(m.contributions, `monthly[${i}].contributions`);
  });
  if (!Array.isArray(s.repos)) throw new Error('validation: repos must be an array');
  s.repos.forEach((r, i) => {
    exactKeys(r, ['id', 'createdAt', 'commits', 'lastCommitAt'], `repos[${i}]`);
    if (typeof r.id !== 'string' || !ID_RE.test(r.id)) throw new Error(`validation: repos[${i}].id format`);
    iso(r.createdAt, `repos[${i}].createdAt`);
    count(r.commits, `repos[${i}].commits`);
    if (r.lastCommitAt !== null) iso(r.lastCommitAt, `repos[${i}].lastCommitAt`);
  });
  exactKeys(s.research, ['publications', 'citations'], 'research');
  count(s.research.publications, 'research.publications');
  count(s.research.citations, 'research.citations');
  if (s.totals.repositories !== s.repos.length) throw new Error('validation: totals.repositories must equal repos.length');
  return s;
}

// ------------------------------------------------------------------ helpers

const pad = (n) => String(n).padStart(2, '0');
export const isoNoMs = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (key) => Date.parse(`${key}T00:00:00Z`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha12 = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
export const pubId = (nodeId) => sha12(`pub:${nodeId}`);
export const privId = (key) => sha12(`priv:${key}`);

/** Year windows aligned to the creation day (UTC); never overlap. */
export function yearWindows(createdAt, now) {
  const start = new Date(createdAt);
  const y = start.getUTCFullYear(), mo = start.getUTCMonth(), d = start.getUTCDate();
  const windows = [];
  for (let i = 0; ; i++) {
    const from = new Date(Date.UTC(y + i, mo, d));
    if (from > now) break;
    const next = new Date(Date.UTC(y + i + 1, mo, d));
    let to = new Date(next.getTime() - 1000);
    if (to > now) to = new Date(now);
    windows.push({ from, to });
  }
  return windows;
}

export function computeStreaks(daily, todayKey) {
  const today = dayMs(todayKey);
  const has = (ms) => (daily.get(dayKey(ms)) || 0) > 0;
  let cur = 0;
  let cursor = has(today) ? today : today - DAY;
  while (has(cursor)) { cur++; cursor -= DAY; }
  let longest = 0, run = 0;
  const keys = [...daily.keys()].sort();
  if (keys.length) {
    for (let t = dayMs(keys[0]); t <= today; t += DAY) {
      if (has(t)) { run++; if (run > longest) longest = run; } else run = 0;
    }
  }
  return { current: cur, longest };
}

export function computeMonthly(daily, createdAt, now) {
  const sums = new Map();
  for (const [k, v] of daily) sums.set(k.slice(0, 7), (sums.get(k.slice(0, 7)) || 0) + v);
  const c = new Date(createdAt);
  let y = c.getUTCFullYear(), m = c.getUTCMonth();
  const ey = now.getUTCFullYear(), em = now.getUTCMonth();
  const out = [];
  while (y < ey || (y === ey && m <= em)) {
    const key = `${y}-${pad(m + 1)}`;
    out.push({ month: key, contributions: sums.get(key) || 0 });
    if (++m > 11) { m = 0; y++; }
  }
  return out;
}

/** Calendar months from creation month to now: {key, from, to} (UTC, to = last second). */
export function monthWindows(createdAt, now) {
  const c = new Date(createdAt);
  let y = c.getUTCFullYear(), m = c.getUTCMonth();
  const out = [];
  while (Date.UTC(y, m, 1) <= now.getTime()) {
    const start = new Date(Date.UTC(y, m, 1));
    const end = new Date(Date.UTC(y, m + 1, 1) - 1000);
    out.push({
      key: `${y}-${pad(m + 1)}`,
      from: start < c ? new Date(c) : start,
      to: end > now ? new Date(now) : end,
      monthEnd: end,
    });
    if (++m > 11) { m = 0; y++; }
  }
  return out;
}

/**
 * Turns per-month restricted counts into synthetic private repo entries.
 * `privMonths`: [{key:'YYYY-MM', count, monthEnd:Date}] (any order).
 * `daily`: Map(dayKey -> contributions) used for lastCommitAt.
 */
export function synthesizePrivate(privMonths, daily, now, maxEntries = MAX_PRIVATE_ENTRIES) {
  const active = privMonths.filter((m) => m.count > 0).sort((a, b) => (a.key < b.key ? -1 : 1));
  const lastDay = (prefix) => {
    let best = null;
    for (const [k, v] of daily) if (v > 0 && k.startsWith(prefix) && (best === null || k > best)) best = k;
    return best;
  };
  const cap = (d) => isoNoMs(d > now ? now : d);
  let groups;
  if (active.length > maxEntries) {
    const byQ = new Map();
    for (const m of active) {
      const y = m.key.slice(0, 4), q = Math.floor((Number(m.key.slice(5, 7)) - 1) / 3);
      const key = `${y}-Q${q + 1}`;
      const g = byQ.get(key) || { id: key, start: Date.UTC(Number(y), q * 3, 1), end: 0, count: 0, prefixes: [] };
      g.count += m.count;
      g.end = Math.max(g.end, m.monthEnd.getTime());
      g.prefixes.push(m.key);
      byQ.set(key, g);
    }
    groups = [...byQ.values()];
  } else {
    groups = active.map((m) => ({
      id: m.key, start: Date.UTC(Number(m.key.slice(0, 4)), Number(m.key.slice(5, 7)) - 1, 1),
      end: m.monthEnd.getTime(), count: m.count, prefixes: [m.key],
    }));
  }
  return groups.map((g) => {
    let last = null;
    for (const p of g.prefixes) { const d = lastDay(p); if (d && (last === null || d > last)) last = d; }
    return {
      id: privId(g.id),
      createdAt: isoNoMs(g.start),
      commits: g.count,
      lastCommitAt: last ? cap(new Date(dayMs(last))) : cap(new Date(g.end)),
    };
  });
}

// ---------------------------------------------------------------- transport

/**
 * Creates `graphql(label, query, variables)` with retry. `fetchFn` is
 * injectable for tests. The token is only ever placed in the request header.
 */
export function createClient({ token, fetchFn = globalThis.fetch, delays = [2000, 5000, 15000], sleepFn = sleep }) {
  if (!token) throw new Error('GITHUB_TOKEN (or GH_TOKEN) is not set');
  return async function graphql(label, query, variables = {}) {
    let lastErr;
    for (let i = 0; i <= delays.length; i++) {
      let retryable = false;
      try {
        const res = await fetchFn(API, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            'user-agent': 'live-tree-stats',
          },
          body: JSON.stringify({ query, variables }),
        });
        const text = await res.text();
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          retryable = true;
          throw new Error(`HTTP ${res.status}`);
        }
        let body = null;
        try { body = JSON.parse(text); } catch { /* handled below */ }
        const msg = String((body && (body.message || (body.errors && body.errors[0] && body.errors[0].message))) || '');
        if (res.status === 429 || (res.status === 403 && /rate limit|abuse|secondary/i.test(msg))) {
          retryable = true;
          throw new Error(`rate limited (HTTP ${res.status})`);
        }
        if (res.status === 401) throw new Error('HTTP 401: token rejected');
        if (!res.ok) throw new Error(`HTTP ${res.status}${msg ? `: ${msg.slice(0, 120)}` : ''}`);
        if (!body) throw new Error('response is not JSON');
        if (Array.isArray(body.errors) && body.errors.length) {
          if (/rate limit|abuse|secondary/i.test(msg)) { retryable = true; }
          throw new Error(`GraphQL error: ${msg.slice(0, 160)}`);
        }
        if (!body.data || typeof body.data !== 'object') throw new Error('response has no data');
        return body.data;
      } catch (e) {
        lastErr = e;
        if (!retryable || i === delays.length) break;
        await sleepFn(delays[i]);
      }
    }
    throw new Error(`request "${label}" failed: ${lastErr.message}`);
  };
}

// ------------------------------------------------------------------ queries

const Q_USER = 'query($login: String!) { user(login: $login) { id login createdAt } }';
const Q_CONTRIB = `query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) {
  contributionsCollection(from: $from, to: $to) {
    totalCommitContributions restrictedContributionsCount
    contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`;
const Q_MERGED = 'query($q: String!) { search(query: $q, type: ISSUE, first: 1) { issueCount } }';
const Q_REPOS = `query($login: String!, $userId: ID!, $cursor: String) { user(login: $login) {
  repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, first: 100, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes { id createdAt releases { totalCount }
      defaultBranchRef { target { ... on Commit { history(author: {id: $userId}, first: 1) { totalCount nodes { committedDate } } } } } } } } }`;

/** One query for the months of one calendar year; aliases m0..m11. Dates are generated, not user input. */
export function monthsQuery(months) {
  const parts = months.map((m, i) =>
    `m${i}: contributionsCollection(from: "${isoNoMs(m.from)}", to: "${isoNoMs(m.to)}") { restrictedContributionsCount }`);
  return `query($login: String!) { user(login: $login) { ${parts.join(' ')} } }`;
}

// ----------------------------------------------------------------- research

const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const ORCID_API = 'https://pub.orcid.org/v3.0';
const CROSSREF_API = 'https://api.crossref.org/works';
const CROSSREF_UA = 'JadGhant-living-olive-tree (https://github.com/JadGhant/JadGhant-living-olive-tree)';

/**
 * GET with retry on network errors, 5xx and 429. Returns the Response
 * (any other status is returned as is for the caller to judge).
 */
async function getWithRetry(label, url, headers, { fetchFn, delays, sleepFn }) {
  let lastErr;
  for (let i = 0; i <= delays.length; i++) {
    try {
      const res = await fetchFn(url, { method: 'GET', headers });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      lastErr = e;
      if (i === delays.length) break;
      await sleepFn(delays[i]);
    }
  }
  throw new Error(`request "${label}" failed: ${lastErr.message}`);
}

/** Lowercased, de-duplicated DOIs from an ORCID /works response, plus the group count. */
export function extractDois(works) {
  const groups = works && Array.isArray(works.group) ? works.group : [];
  const dois = new Set();
  for (const g of groups) {
    const ids = g && g['external-ids'] && Array.isArray(g['external-ids']['external-id'])
      ? g['external-ids']['external-id'] : [];
    for (const id of ids) {
      if (id && id['external-id-type'] === 'doi' && typeof id['external-id-value'] === 'string') {
        const v = id['external-id-value'].trim().toLowerCase();
        if (v) dois.add(v);
      }
    }
  }
  return { publications: groups.length, dois: [...dois] };
}

/**
 * Public research numbers: publications from the ORCID record, citations
 * summed from Crossref's is-referenced-by-count. No keys, no email address.
 * Unset ORCID_ID gives zeros without any network call.
 */
export async function fetchResearch({
  orcid, fetchFn = globalThis.fetch, delays = [2000, 5000, 15000], sleepFn = sleep,
} = {}) {
  if (!orcid) return { publications: 0, citations: 0 };
  if (!ORCID_RE.test(orcid)) throw new Error('ORCID_ID has an invalid format');
  const opts = { fetchFn, delays, sleepFn };
  const res = await getWithRetry('orcid', `${ORCID_API}/${orcid}/works`, { accept: 'application/json' }, opts);
  if (!res.ok) throw new Error(`request "orcid" failed: HTTP ${res.status}`);
  let works;
  try { works = JSON.parse(await res.text()); } catch { throw new Error('request "orcid" failed: response is not JSON'); }
  const { publications, dois } = extractDois(works);
  let citations = 0;
  for (const doi of dois) {
    const r = await getWithRetry(`crossref ${doi}`, `${CROSSREF_API}/${encodeURIComponent(doi)}`,
      { accept: 'application/json', 'user-agent': CROSSREF_UA }, opts);
    if (r.status === 404) continue; // unknown to Crossref: counts 0
    if (!r.ok) throw new Error(`request "crossref" failed: HTTP ${r.status}`);
    let body;
    try { body = JSON.parse(await r.text()); } catch { throw new Error('request "crossref" failed: response is not JSON'); }
    const n = body && body.message && body.message['is-referenced-by-count'];
    if (Number.isInteger(n) && n > 0) citations += n;
  }
  return { publications, citations };
}

// -------------------------------------------------------------- the pipeline

export async function buildStats({ graphql, login, now = new Date(), research = { publications: 0, citations: 0 } }) {
  if (!login) throw new Error('GH_LOGIN is not set');
  const { user } = await graphql('user', Q_USER, { login });
  if (!user || !user.id || !user.createdAt) throw new Error(`user "${login}" not found or response incomplete`);
  const createdAt = new Date(user.createdAt);

  // Daily calendar (includes private counts) + commit totals per year window.
  const daily = new Map();
  let commits = 0;
  for (const { from, to } of yearWindows(createdAt, now)) {
    const data = await graphql(`contrib-${from.getUTCFullYear()}`, Q_CONTRIB,
      { login, from: isoNoMs(from), to: isoNoMs(to) });
    if (!data.user) throw new Error('contribution data missing');
    const cc = data.user.contributionsCollection;
    commits += (cc.totalCommitContributions || 0) + (cc.restrictedContributionsCount || 0);
    const lo = dayKey(from.getTime()), hi = dayKey(to.getTime());
    for (const week of cc.contributionCalendar.weeks) {
      for (const d of week.contributionDays) {
        if (d.date < lo || d.date > hi) continue;
        daily.set(d.date, Math.max(daily.get(d.date) || 0, d.contributionCount));
      }
    }
  }

  // Restricted (private) contributions per calendar month, one query per year.
  const privMonths = [];
  const byYear = new Map();
  for (const m of monthWindows(createdAt, now)) {
    const y = m.key.slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(m);
  }
  for (const [y, months] of byYear) {
    const data = await graphql(`private-${y}`, monthsQuery(months), { login });
    if (!data.user) throw new Error('private month data missing');
    months.forEach((m, i) => {
      const c = data.user[`m${i}`] && data.user[`m${i}`].restrictedContributionsCount;
      privMonths.push({ key: m.key, count: Number.isInteger(c) ? c : 0, monthEnd: m.monthEnd });
    });
  }

  const merged = await graphql('merged', Q_MERGED, { q: `author:${login} is:pr is:merged` });

  // Public repositories.
  const repos = [];
  let releases = 0, cursor = null;
  for (let page = 0; ; page++) {
    const vars = { login, userId: user.id };
    if (cursor) vars.cursor = cursor;
    const data = await graphql(`repos-${page}`, Q_REPOS, vars);
    const conn = data.user.repositories;
    for (const n of conn.nodes) {
      const hist = n.defaultBranchRef && n.defaultBranchRef.target && n.defaultBranchRef.target.history;
      releases += (n.releases && n.releases.totalCount) || 0;
      repos.push({
        id: pubId(n.id),
        createdAt: isoNoMs(n.createdAt),
        commits: hist ? hist.totalCount : 0,
        lastCommitAt: hist && hist.nodes && hist.nodes[0] ? isoNoMs(hist.nodes[0].committedDate) : null,
      });
    }
    if (!conn.pageInfo.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
    if (!cursor) throw new Error('pagination cursor missing');
  }

  const todayKey = dayKey(now.getTime());
  for (const k of [...daily.keys()]) if (k > todayKey) daily.delete(k);

  repos.push(...synthesizePrivate(privMonths, daily, now));
  repos.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));

  let total = 0;
  for (const v of daily.values()) total += v;
  let c30 = 0, a30 = 0;
  for (let i = 0; i < 30; i++) {
    const v = daily.get(dayKey(dayMs(todayKey) - i * DAY)) || 0;
    c30 += v;
    if (v > 0) a30++;
  }

  const stats = {
    version: 1,
    generatedAt: isoNoMs(now),
    accountCreatedAt: isoNoMs(createdAt),
    totals: {
      contributions: total,
      commits,
      mergedPullRequests: merged.search.issueCount,
      releases,
      repositories: repos.length,
    },
    recent: { contributions30d: c30, activeDays30d: a30 },
    streak: computeStreaks(daily, todayKey),
    monthly: computeMonthly(daily, createdAt, now),
    repos,
    research: { publications: research.publications, citations: research.citations },
  };
  return validateStats(stats);
}

// ---------------------------------------------------------------------- cli

export async function writeAtomic(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
}

function parseArgs(argv) {
  const o = { out: DEFAULT_OUT, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') { if (!argv[i + 1]) throw new Error('--out needs a path'); o.out = path.resolve(argv[++i]); }
    else if (a === '--dry-run') o.dryRun = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return o;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const opts = parseArgs(argv);
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const login = env.GH_LOGIN || env.GITHUB_REPOSITORY_OWNER;
  const graphql = createClient({ token });
  const research = await fetchResearch({ orcid: env.ORCID_ID });
  const stats = await buildStats({ graphql, login, research });
  const text = JSON.stringify(stats, null, 2) + '\n';
  if (opts.dryRun) { process.stdout.write(text); return stats; }
  await writeAtomic(opts.out, text);
  const pub = stats.repos.length;
  console.log(`ok contributions=${stats.totals.contributions} commits=${stats.totals.commits} ` +
    `prs=${stats.totals.mergedPullRequests} releases=${stats.totals.releases} repos=${pub} months=${stats.monthly.length} ` +
    `pubs=${stats.research.publications} citations=${stats.research.citations}`);
  return stats;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`fetch-stats failed: ${e.message}`); process.exit(1); });
}
