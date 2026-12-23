// Bridge between the job inbox and Claude Code.
//   node scripts/inbox.mjs pull    -> writes desk/inbox/<task>-<id>.json for every job that needs thinking
//   node scripts/inbox.mjs push    -> sends desk/outbox/<id>.json back to the app, archives both files
//   node scripts/inbox.mjs status  -> counts per status
//   node scripts/inbox.mjs work <id> -> work/<id>/BRIEF.md for a won job (the coding starts there)
// Reads INBOX_URL and INBOX_PASSWORD from .inbox.env (or the environment).
import { readFileSync, writeFileSync, readdirSync, mkdirSync, renameSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, ".inbox.env");
if (existsSync(envFile)) for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const BASE = (process.env.INBOX_URL || "http://127.0.0.1:8140").replace(/\/$/, "");
const PASSWORD = process.env.INBOX_PASSWORD;
if (!PASSWORD) { console.error("Set INBOX_PASSWORD in .inbox.env"); process.exit(1); }

const dirs = Object.fromEntries(["inbox", "outbox", "archive"].map((d) => [d, join(root, "desk", d)]));
for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });

async function call(path, init = {}) {
  const res = await fetch(BASE + path, { ...init, headers: { authorization: `Bearer ${PASSWORD}`, "content-type": "application/json", ...init.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${init.method || "GET"} ${path}: ${res.status} ${body.error || ""} ${body.fields ? JSON.stringify(body.fields) : ""}`);
  return body;
}

const STATUS_AFTER = { triage: "triaged", proposal: "drafted", brief: null };

async function pull() {
  const q = await call("/api/queue");
  let n = 0;
  for (const task of ["triage", "proposal", "brief"]) for (const job of q[task]) {
    writeFileSync(join(dirs.inbox, `${task}-${job.id}.json`), JSON.stringify({ task, job }, null, 2));
    n++;
  }
  console.log(`Pulled ${n} task(s): ${q.triage.length} triage, ${q.proposal.length} proposal, ${q.brief.length} brief -> desk/inbox`);
}

async function push() {
  const files = readdirSync(dirs.outbox).filter((f) => f.endsWith(".json"));
  for (const f of files) {
    const out = JSON.parse(readFileSync(join(dirs.outbox, f), "utf8"));
    const { id, task, ...patch } = out;
    if (!id || !STATUS_AFTER.hasOwnProperty(task)) { console.error(`skip ${f}: needs "id" and "task" (triage|proposal|brief)`); continue; }
    if (STATUS_AFTER[task] && !patch.status) patch.status = STATUS_AFTER[task];
    const job = await call(`/api/jobs/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
    renameSync(join(dirs.outbox, f), join(dirs.archive, `${task}-out-${f}`));
    const inbox = join(dirs.inbox, `${task}-${id}.json`);
    if (existsSync(inbox)) renameSync(inbox, join(dirs.archive, `${task}-${id}.json`));
    console.log(`${task.padEnd(8)} ${id}  -> ${job.status}${job.score != null ? `  score ${job.score}` : ""}  ${job.title}`);
  }
  if (!files.length) console.log("Nothing in desk/outbox");
}

async function status() {
  const s = await call("/api/stats");
  console.log(Object.entries(s.byStatus).map(([k, v]) => `${k} ${v}`).join(" | "));
  console.log(`earned ${s.earned} over ${s.hours} h (${s.perHour}/h), win rate ${Math.round(s.winRate * 100)} %`);
}

async function work(id) {
  const job = await call(`/api/jobs/${id}`);
  const dir = join(root, "work", id);
  mkdirSync(dir, { recursive: true });
  const repo = job.meta?.repo ? `\nRepository: https://github.com/${job.meta.repo} (issue #${job.meta.number})\n` : "";
  writeFileSync(join(dir, "BRIEF.md"), `# ${job.title}\n\nSource: ${job.source} · ${job.url || ""} · budget ${job.budget || "?"}${repo}\n\n## Brief\n\n${job.brief || "(no brief yet: run the brief task first)"}\n\n## Original job text\n\n${job.description || ""}\n`);
  console.log(`Wrote work/${id}/BRIEF.md`);
}

const [cmd, arg] = process.argv.slice(2);
const run = { pull, push, status, work: () => work(arg) }[cmd];
if (!run) { console.error("usage: inbox.mjs pull | push | status | work <job id>"); process.exit(1); }
run().catch((e) => { console.error(e.message); process.exit(1); });
