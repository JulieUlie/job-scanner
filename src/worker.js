// Job scanner, server part: the private inbox for freelance coding jobs (/inbox/ and /api/*).
// The public scanner page never calls it.
// Jobs come in by paste, the Freelancer.com API and GitHub bounty search.
// Claude Code does the thinking (score, proposal, brief) through /api/queue + PATCH;
// Julie reviews and does every send herself, or approves a Freelancer bid with one click.
import { DurableObject } from "cloudflare:workers";

const VERSION = "2.0.0";
export const STATUSES = ["new", "triaged", "shortlist", "drafted", "sent", "won", "done", "lost", "skipped"];
const SOURCES = ["paste", "freelancer", "bounty"];
const ID_RE = /^job_[a-f0-9]{12}$/;
const SESSION_DAYS = 30;

const FIELDS = {
  title: { max: 200 },
  url: { url: true, max: 500 },
  description: { max: 20000 },
  budget: { max: 80 },
  status: { enum: STATUSES },
  score: { int: [0, 100] },
  verdict: { max: 200 },
  analysis: { max: 6000 },
  proposal: { max: 8000 },
  bidAmount: { num: [0, 1e6] },
  bidDays: { int: [1, 365] },
  brief: { max: 20000 },
  hours: { num: [0, 10000] },
  earned: { num: [0, 1e7] },
  notes: { max: 4000 },
  skipReason: { max: 300 },
};

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data, null, 2), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function validate(input, { create = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(422, "Validation failed", { fields: { body: "Body must be a JSON object" } });
  const fields = {}, out = {};
  for (const k of Object.keys(input)) if (!(k in FIELDS)) fields[k] = "Unknown field";
  for (const [k, rule] of Object.entries(FIELDS)) {
    if (!(k in input)) continue;
    let v = input[k];
    if (v === null || v === "") { out[k] = null; continue; }
    if (rule.int || rule.num) {
      const n = Number(v);
      const [lo, hi] = rule.int || rule.num;
      if (!Number.isFinite(n) || (rule.int && !Number.isInteger(n)) || n < lo || n > hi) { fields[k] = `Must be a number from ${lo} to ${hi}`; continue; }
      out[k] = n; continue;
    }
    if (typeof v !== "string") { fields[k] = "Must be a string"; continue; }
    v = v.trim();
    if (v.length > rule.max) { fields[k] = `Must be at most ${rule.max} characters`; continue; }
    if (rule.enum && !rule.enum.includes(v)) { fields[k] = `Must be one of: ${rule.enum.join(", ")}`; continue; }
    if (rule.url) { let ok = false; try { ok = ["http:", "https:"].includes(new URL(v).protocol); } catch {} if (!ok) { fields[k] = "Must be an http(s) URL"; continue; } }
    out[k] = v;
  }
  if (create && !out.title && !out.description) fields.title = "Give a title or paste the job text";
  if (Object.keys(fields).length) throw new HttpError(422, "Validation failed", { fields });
  return out;
}

// ---------- auth: one owner, password in the APP_PASSWORD secret ----------
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function sessionValue(env, expires) { return `${expires}.${await hmac(env.APP_PASSWORD, `session:${expires}`)}`; }
async function authorised(request, env) {
  if (!env.APP_PASSWORD) throw new HttpError(503, "APP_PASSWORD is not set (wrangler secret put APP_PASSWORD)");
  const bearer = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (bearer && safeEqual(await hmac(env.APP_PASSWORD, bearer), await hmac(env.APP_PASSWORD, env.APP_PASSWORD))) return true;
  const cookie = (request.headers.get("cookie") || "").match(/(?:^|;\s*)js_session=([^;]+)/)?.[1];
  if (!cookie) return false;
  const [exp] = cookie.split(".");
  if (!(Number(exp) > Date.now())) return false;
  return safeEqual(cookie, await sessionValue(env, exp));
}

// ---------- job sources ----------
async function fetchFreelancer(env) {
  if (!env.FREELANCER_TOKEN) return { skipped: "FREELANCER_TOKEN not set" };
  const q = new URLSearchParams({ query: env.FREELANCER_QUERY || "playwright testing automation", limit: "30", full_description: "true", job_details: "true", compact: "true" });
  for (const lang of ["en", "nl"]) q.append("languages[]", lang);
  const res = await fetch(`https://www.freelancer.com/api/projects/0.1/projects/active/?${q}`, { headers: { "freelancer-oauth-v1": env.FREELANCER_TOKEN } });
  if (!res.ok) throw new HttpError(502, `Freelancer.com answered ${res.status}`);
  const body = await res.json();
  return {
    jobs: (body.result?.projects || []).map((p) => ({
      source: "freelancer",
      externalId: `fl:${p.id}`,
      title: p.title,
      url: `https://www.freelancer.com/projects/${p.seo_url || p.id}`,
      description: p.description || p.preview_description || "",
      budget: p.budget ? `${p.currency?.code || ""} ${p.budget.minimum ?? "?"}–${p.budget.maximum ?? "?"}${p.type === "hourly" ? "/h" : ""}`.trim() : "",
      postedAt: p.time_submitted ? new Date(p.time_submitted * 1000).toISOString() : null,
      meta: { projectId: p.id, skills: (p.jobs || []).map((j) => j.name) },
    })),
  };
}

export function bountyAmount(issue) {
  const text = [issue.title, ...(issue.labels || []).map((l) => l.name)].join(" ");
  return text.match(/\$\s?\d[\d,]*(?:\.\d+)?k?/i)?.[0].replace(/\s/g, "") || "";
}

async function fetchBounties(env) {
  let q = env.BOUNTY_QUERY || 'commenter:app/algora-pbc is:issue is:open no:assignee';
  // old unclaimed bounties are mostly abandoned or bounty farms: only look at the last 60 days
  if (!/created:/.test(q)) q += ` created:>=${new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10)}`;
  const headers = { "user-agent": "job-scanner", accept: "application/vnd.github+json" };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/search/issues?${new URLSearchParams({ q, sort: "created", order: "desc", per_page: "30" })}`, { headers });
  if (!res.ok) throw new HttpError(502, `GitHub answered ${res.status}`);
  const body = await res.json();
  const items = body.items || [];
  const perRepo = {};
  for (const i of items) { const r = repoOf(i); perRepo[r] = (perRepo[r] || 0) + 1; }
  return {
    jobs: items.map((i) => {
      const budget = bountyAmount(i);
      return {
        source: "bounty",
        externalId: `gh:${i.id}`,
        title: i.title,
        url: i.html_url,
        description: (i.body || "").slice(0, 20000),
        budget,
        postedAt: i.created_at,
        meta: { repo: repoOf(i), number: i.number, labels: (i.labels || []).map((l) => l.name), flags: bountyFlags(i, budget, perRepo[repoOf(i)]) },
      };
    }),
  };
}

const repoOf = (i) => i.repository_url?.replace("https://api.github.com/repos/", "") || "";
const dollars = (s) => { const m = String(s).match(/\$?([\d,.]+)(k?)/i); return m ? parseFloat(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1) : null; };

// warning signs, shown as pills and read by Claude Code during triage
export function bountyFlags(issue, budget, sameRepoCount) {
  const flags = [];
  if (sameRepoCount >= 5) flags.push(`${sameRepoCount} open bounties in this repo: possible bounty farm`);
  if (/\b(poem|poetry|pixel art|drawing|logo|tweet|star (this|the) repo|follow)\b/i.test(issue.title)) flags.push("Not a coding task");
  const amount = dollars(budget);
  if (amount !== null && amount < 20) flags.push("Bounty under $20");
  if ((issue.comments || 0) >= 15) flags.push(`${issue.comments} comments: many people competing`);
  return flags;
}

// pulls budget and pay type out of text pasted from a job page
export function parsePasted(text) {
  const t = String(text || "");
  const hourly = t.match(/hourly[^\n$€£]{0,20}([$€£]\s?\d[\d,.]*\s*(?:[-–]\s*[$€£]?\s?\d[\d,.]*)?)/i);
  if (hourly) return `${hourly[1].replace(/\s+/g, "")}/h`;
  const fixed = t.match(/(?:fixed[- ]price|budget)[^\n$€£]{0,20}([$€£]\s?\d[\d,.]*k?\s*(?:[-–]\s*[$€£]?\s?\d[\d,.]*k?)?)/i);
  if (fixed) return `${fixed[1].replace(/\s+/g, "")} fixed`;
  return "";
}

async function syncAll(env, which = ["freelancer", "bounty"]) {
  const store = env.STORE.get(env.STORE.idFromName("main"));
  const report = {};
  for (const src of which) {
    try {
      const got = src === "freelancer" ? await fetchFreelancer(env) : await fetchBounties(env);
      report[src] = got.skipped ? { skipped: got.skipped } : await store.upsertMany(got.jobs);
    } catch (e) { report[src] = { error: e.message }; }
  }
  return report;
}

async function placeFreelancerBid(env, job, { amount, period, description }) {
  if (!env.FREELANCER_TOKEN) throw new HttpError(409, "FREELANCER_TOKEN is not set");
  const h = { "freelancer-oauth-v1": env.FREELANCER_TOKEN, "content-type": "application/json" };
  const self = await fetch("https://www.freelancer.com/api/users/0.1/self/", { headers: h });
  if (!self.ok) throw new HttpError(502, `Freelancer.com /self answered ${self.status}`);
  const bidderId = (await self.json()).result?.id;
  const res = await fetch("https://www.freelancer.com/api/projects/0.1/bids/", {
    method: "POST", headers: h,
    body: JSON.stringify({ project_id: job.meta.projectId, bidder_id: bidderId, amount, period, milestone_percentage: 100, description }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, body.message || `Freelancer.com bid answered ${res.status}`);
  return body.result;
}

// ---------- worker ----------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      console.error(e);
      return json({ error: "Internal error" }, 500);
    }
  },
  async scheduled(_event, env, ctx) { ctx.waitUntil(syncAll(env)); },
};

async function body(request) {
  try { return await request.json(); } catch { throw new HttpError(400, "Body must be valid JSON"); }
}

async function api(request, env, url) {
  const { pathname: p } = url;
  const m = request.method;
  if (p === "/api/health") return json({ ok: true, version: VERSION });

  if (p === "/api/login" && m === "POST") {
    if (!env.APP_PASSWORD) throw new HttpError(503, "APP_PASSWORD is not set");
    const { password } = await body(request);
    if (!safeEqual(await hmac(env.APP_PASSWORD, String(password || "")), await hmac(env.APP_PASSWORD, env.APP_PASSWORD))) throw new HttpError(401, "Wrong password");
    const exp = Date.now() + SESSION_DAYS * 864e5;
    const secure = url.protocol === "https:" ? "; Secure" : "";
    return json({ ok: true }, 200, { "set-cookie": `js_session=${await sessionValue(env, exp)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure}` });
  }
  if (p === "/api/logout" && m === "POST") return json({ ok: true }, 200, { "set-cookie": "js_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" });

  if (!(await authorised(request, env))) throw new HttpError(401, "Log in first");
  // cookie sessions only accept same-origin writes
  if (m !== "GET" && request.headers.get("origin") && request.headers.get("origin") !== url.origin) throw new HttpError(403, "Cross-origin request refused");

  const store = env.STORE.get(env.STORE.idFromName("main"));
  const done = (r, status = 200) => (r?.error ? json({ error: r.error }, r.status || 400) : json(r, status));

  if (p === "/api/config" && m === "GET") return json({ version: VERSION, freelancer: !!env.FREELANCER_TOKEN, github: !!env.GITHUB_TOKEN, freelancerQuery: env.FREELANCER_QUERY || "playwright testing automation" });
  if (p === "/api/stats" && m === "GET") return json(await store.stats());
  if (p === "/api/sync" && m === "POST") {
    const which = url.searchParams.get("source");
    return json(await syncAll(env, which ? [which].filter((s) => SOURCES.includes(s)) : undefined));
  }
  if (p === "/api/queue" && m === "GET") return json(await store.queue());
  if (p === "/api/jobs" && m === "GET") {
    const status = url.searchParams.get("status");
    if (status && !STATUSES.includes(status)) throw new HttpError(422, `status must be one of: ${STATUSES.join(", ")}`);
    return json(await store.list(status, url.searchParams.get("q") || ""));
  }
  if (p === "/api/jobs" && m === "POST") {
    const data = validate(await body(request), { create: true });
    if (data.url) {
      const dup = await store.findByUrl(data.url);
      if (dup) throw new HttpError(409, "This job is already in your inbox", { id: dup.id, title: dup.title });
    }
    if (!data.budget) data.budget = parsePasted(data.description);
    return done(await store.create({ ...data, source: "paste" }), 201);
  }
  if (p === "/api/bulk/skip" && m === "POST") {
    const b = await body(request);
    const below = Number(b.belowScore);
    if (!Number.isInteger(below) || below < 1 || below > 100) throw new HttpError(422, "belowScore must be a whole number from 1 to 100");
    const ids = Array.isArray(b.ids) ? b.ids.filter((i) => ID_RE.test(i)) : null; // optional: limit to these jobs
    return json(await store.skipBelow(below, ids));
  }

  const jm = p.match(/^\/api\/jobs\/([^/]+)(\/bid)?$/);
  if (jm) {
    if (!ID_RE.test(jm[1])) throw new HttpError(404, "Job not found");
    if (jm[2] && m === "POST") {
      const job = await store.get(jm[1]);
      if (job.error) return done(job);
      if (job.source !== "freelancer" || !job.meta?.projectId) throw new HttpError(409, "Only Freelancer.com jobs can be bid on from here");
      const b = await body(request);
      const amount = Number(b.amount), period = Number(b.period), description = String(b.description || "").trim();
      if (!(amount > 0) || !(Number.isInteger(period) && period > 0) || description.length < 100) throw new HttpError(422, "Need amount > 0, whole days > 0 and a proposal of at least 100 characters");
      if (b.confirm !== true) throw new HttpError(428, "Bids need confirm: true (set by the Place bid dialog)");
      const result = await placeFreelancerBid(env, job, { amount, period, description });
      return done(await store.update(jm[1], { status: "sent", bidAmount: amount, bidDays: period, proposal: description, notes: [job.notes, `Bid placed via API ${new Date().toISOString().slice(0, 10)} (bid ${result?.id ?? "?"})`].filter(Boolean).join("\n") }));
    }
    if (m === "GET") return done(await store.get(jm[1]));
    if (m === "PATCH") return done(await store.update(jm[1], validate(await body(request))));
    if (m === "DELETE") return done(await store.remove(jm[1]));
  }
  throw new HttpError(404, "No such endpoint");
}

// ---------- storage ----------
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, source TEXT NOT NULL, external_id TEXT UNIQUE, title TEXT, url TEXT, description TEXT, budget TEXT,
      posted_at TEXT, meta TEXT, status TEXT NOT NULL DEFAULT 'new', score INTEGER, verdict TEXT, analysis TEXT, proposal TEXT,
      bid_amount REAL, bid_days INTEGER, brief TEXT, hours REAL, earned REAL, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    try { this.sql.exec(`ALTER TABLE jobs ADD COLUMN skip_reason TEXT`); } catch {} // added in 1.2
  }

  static row(r) {
    return {
      id: r.id, source: r.source, title: r.title, url: r.url, description: r.description, budget: r.budget, postedAt: r.posted_at,
      meta: r.meta ? JSON.parse(r.meta) : {}, status: r.status, score: r.score, verdict: r.verdict, analysis: r.analysis, proposal: r.proposal,
      bidAmount: r.bid_amount, bidDays: r.bid_days, brief: r.brief, hours: r.hours, earned: r.earned, notes: r.notes, skipReason: r.skip_reason, createdAt: r.created_at, updatedAt: r.updated_at,
    };
  }

  insert(j) {
    const id = `job_${hex(6)}`, now = new Date().toISOString();
    this.sql.exec(`INSERT INTO jobs (id, source, external_id, title, url, description, budget, posted_at, meta, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, j.source, j.externalId ?? null, j.title || (j.description || "").split("\n")[0].slice(0, 120), j.url ?? null, j.description ?? null, j.budget ?? null,
      j.postedAt ?? null, JSON.stringify(j.meta || {}), "new", now, now);
    return id;
  }

  create(j) { return this.get(this.insert(j)); }

  upsertMany(jobs) {
    let added = 0;
    for (const j of jobs) {
      if (this.sql.exec(`SELECT 1 FROM jobs WHERE external_id = ?`, j.externalId).toArray().length) continue;
      this.insert(j); added++;
    }
    return { fetched: jobs.length, added };
  }

  findByUrl(url) {
    const r = this.sql.exec(`SELECT * FROM jobs WHERE url = ? LIMIT 1`, url).toArray()[0];
    return r ? Store.row(r) : null;
  }

  skipBelow(score, ids) {
    const now = new Date().toISOString();
    const only = ids ? ` AND id IN (${ids.map(() => "?").join(",") || "''"})` : "";
    const n = this.sql.exec(`UPDATE jobs SET status = 'skipped', skip_reason = 'Skipped in bulk: score ' || score || ', under ' || ?, updated_at = ? WHERE status = 'triaged' AND score < ?${only}`, String(score), now, score, ...(ids || [])).rowsWritten;
    return { skipped: n };
  }

  get(id) {
    const r = this.sql.exec(`SELECT * FROM jobs WHERE id = ?`, id).toArray()[0];
    return r ? Store.row(r) : { status: 404, error: "Job not found" };
  }

  list(status, q) {
    const where = [], args = [];
    if (status) { where.push("status = ?"); args.push(status); }
    if (q) { where.push("(title LIKE ? OR description LIKE ?)"); args.push(`%${q}%`, `%${q}%`); }
    const sql = `SELECT * FROM jobs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY COALESCE(score, -1) DESC, created_at DESC LIMIT 300`;
    const items = this.sql.exec(sql, ...args).toArray().map(Store.row);
    return { items, count: items.length };
  }

  // what Claude Code should do next: score new jobs, write proposals for shortlisted ones, briefs for won ones
  queue() {
    const pick = (where) => this.sql.exec(`SELECT * FROM jobs WHERE ${where} ORDER BY created_at ASC LIMIT 25`).toArray().map(Store.row);
    return {
      triage: pick(`status = 'new'`),
      proposal: pick(`status = 'shortlist' AND (proposal IS NULL OR proposal = '')`),
      brief: pick(`status = 'won' AND (brief IS NULL OR brief = '')`),
    };
  }

  update(id, patch) {
    const cur = this.get(id);
    if (cur.error) return cur;
    const n = { ...cur, ...patch };
    // every skip says why: the caller's reason, else the triage verdict, else a manual skip
    if (n.status === "skipped" && cur.status !== "skipped" && !patch.skipReason) n.skipReason = patch.verdict ? `Skipped at triage: ${patch.verdict}` : "Skipped by you";
    if (n.status !== "skipped") n.skipReason = null;
    this.sql.exec(`UPDATE jobs SET title=?, url=?, description=?, budget=?, status=?, score=?, verdict=?, analysis=?, proposal=?, bid_amount=?, bid_days=?, brief=?, hours=?, earned=?, notes=?, skip_reason=?, updated_at=? WHERE id=?`,
      n.title, n.url, n.description, n.budget, n.status, n.score, n.verdict, n.analysis, n.proposal, n.bidAmount, n.bidDays, n.brief, n.hours, n.earned, n.notes, n.skipReason, new Date().toISOString(), id);
    return this.get(id);
  }

  remove(id) {
    const cur = this.get(id);
    if (cur.error) return cur;
    this.sql.exec(`DELETE FROM jobs WHERE id = ?`, id);
    return { ok: true };
  }

  stats() {
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const r of this.sql.exec(`SELECT status, COUNT(*) AS n FROM jobs GROUP BY status`)) byStatus[r.status] = r.n;
    const t = this.sql.exec(`SELECT COALESCE(SUM(earned),0) AS earned, COALESCE(SUM(hours),0) AS hours FROM jobs WHERE status IN ('won','done')`).one();
    const sent = byStatus.sent + byStatus.won + byStatus.done + byStatus.lost;
    return {
      byStatus, earned: t.earned, hours: t.hours,
      perHour: t.hours ? Math.round((t.earned / t.hours) * 100) / 100 : 0,
      winRate: sent ? Math.round(((byStatus.won + byStatus.done) / sent) * 100) / 100 : 0,
    };
  }
}
