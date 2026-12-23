import { scan } from "../scanner.js";
const STATUSES = ["new", "triaged", "shortlist", "drafted", "sent", "won", "done", "lost", "skipped"];
const LABELS = { new: "New", triaged: "Scored", shortlist: "Shortlist", drafted: "Draft ready", sent: "Sent", won: "Won", done: "Done", lost: "Lost", skipped: "Skipped" };
const SOURCE = { paste: "Pasted", freelancer: "Freelancer.com", bounty: "GitHub bounty" };
const $ = (s) => document.querySelector(s);
const state = { filter: "", q: "", jobs: [], current: null, config: {} };

async function api(path, init = {}) {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init.headers } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/login") { showLogin(); throw new Error("Log in first"); }
  if (!res.ok) { const e = new Error(body.error || `Error ${res.status}`); e.fields = body.fields; e.status = res.status; e.id = body.id; throw e; }
  return body;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n || 0);
const scoreClass = (s) => (s == null ? "ring--none" : s >= 70 ? "ring--high" : s >= 45 ? "ring--mid" : "ring--low");
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// score ring: the arc length is the score; it starts empty and sweeps once it is on the page
function ring(score, big = false) {
  const r = big ? 40 : 18, c = 2 * Math.PI * r, v = big ? 88 : 41.6;
  return `<span class="ring ${scoreClass(score)}${big ? " ring--big" : ""}" role="img" aria-label="${score == null ? "not scored yet" : `score ${score} of 100`}">
    <svg viewBox="0 0 ${v} ${v}"><circle class="track" cx="${v / 2}" cy="${v / 2}" r="${r}"/>${score == null ? "" : `<circle class="arc" cx="${v / 2}" cy="${v / 2}" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-to="${c * (1 - score / 100)}"/>`}</svg>
    <b${big && score != null ? ` data-count="${score}"` : ""}>${score ?? "–"}</b></span>`;
}
function sweep(root) {
  const arcs = root.querySelectorAll(".arc[data-to]");
  const go = () => arcs.forEach((a) => a.setAttribute("stroke-dashoffset", a.dataset.to));
  if (calm()) return go();
  requestAnimationFrame(() => requestAnimationFrame(go));
  root.querySelectorAll("[data-count]").forEach((el) => {
    const to = Number(el.dataset.count), t0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - t0) / 700); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); };
    el.textContent = "0"; requestAnimationFrame(step);
  });
}
const ICON = {
  warn: `<svg class="ico" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 3 20 19H2z"/><path d="M11 9v4.5M11 16.2v.1"/></svg>`,
  info: `<svg class="ico" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="8.5"/><path d="M11 10v5M11 7v.1"/></svg>`,
  ok: `<svg class="ico" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5 9 15.5 17 7"/></svg>`,
  tick: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.3 5 8.6 9.5 3.6"/></svg>`,
};
const callout = (kind, html) => `<div class="callout callout--${kind}">${ICON[kind === "info" ? "info" : "warn"]}<p>${html}</p></div>`;
// the pipeline a job walks through; skipped and lost jobs leave it
const PIPE = ["new", "triaged", "shortlist", "drafted", "sent", "won", "done"];
function pipeline(status) {
  const i = PIPE.indexOf(status);
  if (i < 0) return `<p class="pipe-off">${LABELS[status]}: off the pipeline</p>`;
  return `<ol class="pipe" style="--p:0" data-p="${i / (PIPE.length - 1)}" aria-label="Progress: ${LABELS[status]}">${PIPE.map((s, k) =>
    `<li class="${k < i ? "is-done" : k === i ? "is-now" : ""}"${k === i ? ' aria-current="step"' : ""}><span class="dot">${k < i ? ICON.tick : ""}</span><span>${LABELS[s]}</span></li>`).join("")}</ol>`;
}
const FOLLOW_UP_DAYS = 5;
const needsFollowUp = (j) => j.status === "sent" && Date.now() - Date.parse(j.updatedAt) > FOLLOW_UP_DAYS * 864e5;
// quick checks on a proposal draft; each returns a warning or nothing
function proposalChecks(text) {
  const t = text.trim(), words = t.split(/\s+/).filter(Boolean).length, out = [];
  if (words && words < 120) out.push(`Short (${words} words): aim for 120–220`);
  if (words > 220) out.push(`Long (${words} words): clients skim, aim for 120–220`);
  if (t && !t.includes("?")) out.push("No question for the client");
  if (/dear (sir|madam|hiring)|to whom it may concern|i am writing to/i.test(t)) out.push("Stock opening: start with their problem");
  if (/\b(rockstar|ninja|guru|synergy|passionate)\b/i.test(t)) out.push("Buzzword");
  return out;
}
function flash(msg) {
  const f = $("#flash"); f.querySelector(".flash-text").textContent = msg; f.hidden = false;
  f.classList.remove("is-on"); void f.offsetWidth; f.classList.add("is-on");
  clearTimeout(flash.t); flash.t = setTimeout(() => (f.hidden = true), 6000);
}

function showLogin() { $("#app").hidden = true; $("#login").hidden = false; $("#password").focus(); }
async function start() {
  try { state.config = await api("/api/config"); } catch { return; }
  $("#login").hidden = true; $("#app").hidden = false;
  await refresh();
}

async function refresh(keepId = state.current?.id) {
  const [stats, list] = await Promise.all([
    api("/api/stats"),
    api(`/api/jobs?${new URLSearchParams({ ...(state.filter && { status: state.filter }), ...(state.q && { q: state.q }) })}`),
  ]);
  state.jobs = list.items;
  renderStats(stats); renderTabs(stats.byStatus); renderList();
  if (keepId) { try { state.current = await api(`/api/jobs/${keepId}`); renderDetail(); } catch { state.current = null; renderDetail(); } }
}

function renderStats(s) {
  const open = s.byStatus.new + s.byStatus.triaged + s.byStatus.shortlist + s.byStatus.drafted;
  const st = (v, l, c = "") => `<span class="stat${c}"><b>${v}</b><span>${l}</span></span>`;
  $("#stats").innerHTML = st(open, "open") + st(s.byStatus.sent, "sent") + st(s.byStatus.won + s.byStatus.done, "won", " stat--win") + st(`${Math.round(s.winRate * 100)} %`, "win rate", " stat--win") + st(money(s.earned), "earned", " stat--money") + st(money(s.perHour), "per hour", " stat--money");
}

function renderTabs(by) {
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  $("#tabs").innerHTML = [["", "All", total], ...STATUSES.map((s) => [s, LABELS[s], by[s]])]
    .map(([v, l, n]) => `<button class="tab" type="button" data-status="${v}" aria-pressed="${state.filter === v}">${l}<span>${n}</span></button>`).join("");
}

function renderList(fresh) {
  const ul = $("#jobs");
  if (!state.jobs.length) { ul.innerHTML = `<li class="empty-list">${state.q ? "Nothing matches that search." : "No jobs here yet."}</li>`; return; }
  ul.innerHTML = state.jobs.map((j) => `<li><button class="job${fresh === j.id ? " is-new" : ""}" type="button" data-id="${j.id}" aria-current="${state.current?.id === j.id}">
    ${ring(j.score)}
    <span><span class="job-title">${esc(j.title)}</span><span class="job-meta">${SOURCE[j.source]}${j.budget ? ` · ${esc(j.budget)}` : ""} · ${LABELS[j.status]}${j.status === "skipped" && j.skipReason ? `: ${esc(j.skipReason.replace(/^Skipped (in bulk|at triage|by you):?\s*/i, "").slice(0, 60)) || "by you"}` : ""}${needsFollowUp(j) ? ` · <span class="warn">follow up</span>` : ""}${j.meta?.flags?.length ? ` · <span class="warn">⚠ ${j.meta.flags.length}</span>` : ""}</span></span>
  </button></li>`).join("");
  sweep(ul);
}

// the public scanner's rules on this job's text: score, red flags and warnings
function scannerBlock(j) {
  const r = scan([j.title, j.budget && `Budget: ${j.budget}`, j.description].filter(Boolean).join("\n"));
  if (r.score === null) return `<div class="block" id="scanner"><h3>Scanner check</h3><p class="hint">Too little text to check.</p></div>`;
  const bad = r.checks.filter((c) => c.status === "flag" || c.status === "warn");
  return `<div class="block" id="scanner"><h3>Scanner check ${r.score} / 100</h3><p class="prose">${esc(tx(r.verdict))}</p>${bad.length ? `<ul class="flags" aria-label="Scanner findings">${bad.map((c) => `<li>${callout("warn", `<strong>${esc(tx(c.title))}.</strong> ${esc(tx(c.detail))}`)}</li>`).join("")}</ul>` : ""}</div>`;
}
const tx = (v) => v?.en ?? v ?? "";

function renderDetail() {
  const j = state.current, d = $("#detail");
  if (!j) { d.innerHTML = `<div class="empty"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 17h6l2 3h6l2-3h6"/><path d="M5 17l3-9h16l3 9v8H5z"/></svg><h2>No job selected</h2><p>Pick a job from the list, paste a new one, or fetch jobs.</p></div>`; return; }
  const canBid = j.source === "freelancer" && state.config.freelancer && j.proposal && !["sent", "won", "done", "lost"].includes(j.status);
  const next = {
    new: callout("info", `Waiting for Claude Code to score it: say "run the job inbox".`),
    triaged: `<div class="row"><button class="btn" data-set="shortlist">Shortlist: draft a proposal</button><button class="btn btn--line" data-set="skipped">Skip</button></div>`,
    shortlist: callout("info", `On the shortlist: the next "run the job inbox" writes the proposal.`),
    drafted: `<div class="row">${canBid ? `<button class="btn" id="bid">Place bid on Freelancer.com…</button>` : ""}<button class="btn ${canBid ? "btn--line" : ""}" id="copy-open">Copy proposal and open job</button><button class="btn btn--line" data-set="sent">I sent it</button></div>`,
    sent: `<div class="row"><button class="btn" data-set="won">Won</button><button class="btn btn--line" data-set="lost">Lost</button></div>`,
    won: `<p class="hint">${j.brief ? `Brief ready. In Claude Code: <code>node scripts/inbox.mjs work ${j.id}</code>` : `The next "run the job inbox" writes the job brief.`}</p><div class="row"><button class="btn btn--line" data-set="done">Delivered and paid</button></div>`,
  }[j.status] || "";

  d.innerHTML = `
    <div class="d-head"><h2>${esc(j.title)}</h2>
      <label class="status-pick">Status <select id="status">${STATUSES.map((s) => `<option value="${s}" ${s === j.status ? "selected" : ""}>${LABELS[s]}</option>`).join("")}</select></label></div>
    <div class="pills"><span class="pill">${SOURCE[j.source]}</span>${j.budget ? `<span class="pill">${esc(j.budget)}</span>` : ""}${j.meta?.repo ? `<span class="pill">${esc(j.meta.repo)}</span>` : ""}${(j.meta?.skills || []).slice(0, 6).map((s) => `<span class="pill">${esc(s)}</span>`).join("")}${j.url ? `<a class="pill" href="${esc(j.url)}" target="_blank" rel="noopener noreferrer">Open job ↗</a>` : ""}</div>
    ${pipeline(j.status)}
    ${(j.meta?.flags || []).length ? `<ul class="flags" aria-label="Warnings">${j.meta.flags.map((f) => `<li>${callout("warn", esc(f))}</li>`).join("")}</ul>` : ""}
    ${needsFollowUp(j) ? callout("warn", `Sent more than ${FOLLOW_UP_DAYS} days ago without news: a short follow-up message is worth it, or mark it lost.`) : ""}
    ${j.status === "skipped" ? callout("info", `<strong>Why skipped:</strong> ${esc(j.skipReason || "no reason recorded (skipped before reasons were kept)")}`) : ""}
    ${next}
    ${j.score != null ? `<div class="block"><h3>Score ${j.score} / 100</h3><div class="score-block">${ring(j.score, true)}<p class="verdict">${esc(j.verdict)}</p></div><p class="prose">${esc(j.analysis)}</p></div>` : ""}
    ${j.proposal || ["drafted", "sent"].includes(j.status) ? `<div class="block"><h3>Proposal${j.bidAmount ? ` · bid ${j.bidAmount} in ${j.bidDays ?? "?"} days` : ""}</h3>
      <textarea id="proposal" aria-label="Proposal" rows="10">${esc(j.proposal)}</textarea>
      <div class="row"><button class="btn btn--line btn--small" id="save-proposal">Save edits</button><button class="btn btn--line btn--small" id="copy">Copy</button><span class="words" id="words"></span></div><div class="checks" id="checks" aria-live="polite"></div></div>` : ""}
    ${j.brief ? `<div class="block"><h3>Job brief</h3><p class="prose">${esc(j.brief)}</p></div>` : ""}
    ${scannerBlock(j)}
    <div class="block"><h3>Tracking</h3>
      <div class="grid3"><label>Hours <input id="hours" type="number" min="0" step="0.25" value="${j.hours ?? ""}"></label>
      <label>Earned (€) <input id="earned" type="number" min="0" step="1" value="${j.earned ?? ""}"></label>
      <label>Bid (€) <input id="bidAmount" type="number" min="0" step="1" value="${j.bidAmount ?? ""}"></label></div>
      <label style="margin-top:.6rem">Notes <textarea id="notes" rows="3">${esc(j.notes)}</textarea></label>
      <div class="row"><button class="btn btn--line btn--small" id="save-tracking">Save</button><button class="link" id="delete">Delete job</button></div></div>
    <div class="block"><h3>Job text</h3><div class="jobtext">${esc(j.description)}</div></div>`;
  const p = $("#proposal");
  if (p) {
    const prev = {};
    const w = () => {
      const n = p.value.trim().split(/\s+/).filter(Boolean).length, warn = proposalChecks(p.value);
      $("#words").textContent = `${n} words`;
      const rules = [
        ["Length 120–220", warn.find((x) => /^(Short|Long)/.test(x))],
        ["Asks a question", warn.find((x) => x.startsWith("No question"))],
        ["Own opening", warn.find((x) => x.startsWith("Stock"))],
        ["No buzzwords", warn.find((x) => x === "Buzzword")],
      ];
      $("#checks").innerHTML = rules.map(([ok, bad]) => {
        const flip = prev[ok] !== undefined && prev[ok] !== !bad; prev[ok] = !bad;
        return `<span class="chk chk--${bad ? "warn" : "ok"}${flip ? " flip" : ""}">${bad ? ICON.warn : ICON.ok}${esc(bad || ok)}</span>`;
      }).join("");
    };
    w(); p.addEventListener("input", w);
  }
  // the pipeline line draws to the current step, the score ring sweeps, warnings draw in
  const pipe = d.querySelector(".pipe");
  if (pipe) calm() ? (pipe.style.setProperty("--p", pipe.dataset.p)) : requestAnimationFrame(() => requestAnimationFrame(() => pipe.style.setProperty("--p", pipe.dataset.p)));
  d.classList.remove("draw"); void d.offsetWidth; d.classList.add("draw");
  sweep(d);
}

async function patch(fields, msg) {
  state.current = await api(`/api/jobs/${state.current.id}`, { method: "PATCH", body: JSON.stringify(fields) });
  if (msg) flash(msg);
  await refresh();
}
const num = (id) => { const v = $(id).value; return v === "" ? null : Number(v); };

// ---------- events ----------
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#login-error").textContent = "";
  try { await api("/api/login", { method: "POST", body: JSON.stringify({ password: $("#password").value }) }); $("#password").value = ""; start(); }
  catch (err) { $("#login-error").textContent = err.message; }
});
$("#logout").addEventListener("click", async () => { await api("/api/logout", { method: "POST" }); showLogin(); });
$("#tabs").addEventListener("click", (e) => { const t = e.target.closest(".tab"); if (t) { state.filter = t.dataset.status; refresh(); } });
let searchT; $("#search").addEventListener("input", (e) => { clearTimeout(searchT); searchT = setTimeout(() => { state.q = e.target.value.trim(); refresh(); }, 250); });
$("#jobs").addEventListener("click", async (e) => {
  const b = e.target.closest(".job"); if (!b) return;
  state.current = await api(`/api/jobs/${b.dataset.id}`); renderList(); renderDetail();
  if (matchMedia("(max-width: 860px)").matches) $("#detail").scrollIntoView();
});

$("#sync").addEventListener("click", async () => {
  const b = $("#sync"), label = b.querySelector("span"); b.disabled = true; b.classList.add("is-busy"); label.textContent = "Fetching…";
  try {
    const r = await api("/api/sync", { method: "POST" });
    flash(Object.entries(r).map(([k, v]) => `${SOURCE[k]}: ${v.skipped ? "not set up" : v.error ? `error (${v.error})` : `${v.added} new of ${v.fetched}`}`).join(" · "));
    await refresh();
  } catch (err) { flash(err.message); } finally { b.disabled = false; b.classList.remove("is-busy"); label.textContent = "Fetch jobs"; }
});

const addDialog = $("#add-dialog");
$("#add").addEventListener("click", () => { $("#add-form").reset(); $("#add-error").textContent = ""; addDialog.showModal(); });
$("#add-form").addEventListener("submit", async (e) => {
  if (e.submitter?.value !== "save") return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  for (const k of Object.keys(data)) if (!data[k].trim()) delete data[k];
  try {
    state.current = await api("/api/jobs", { method: "POST", body: JSON.stringify(data) });
    addDialog.close(); state.filter = ""; flash("Added. Say \"run the job inbox\" in Claude Code to score it.");
    await refresh(); renderList(state.current.id);
  } catch (err) {
    if (err.status === 409 && err.id) { addDialog.close(); state.current = await api(`/api/jobs/${err.id}`); flash("Already in your inbox: opened it."); return refresh(); }
    $("#add-error").textContent = err.fields ? Object.entries(err.fields).map(([k, v]) => `${k}: ${v}`).join(" · ") : err.message; }
});

$("#detail").addEventListener("change", (e) => { if (e.target.id === "status") patch({ status: e.target.value }, `Moved to ${LABELS[e.target.value]}`); });
$("#detail").addEventListener("click", async (e) => {
  const t = e.target, j = state.current;
  if (t.dataset.set) return patch({ status: t.dataset.set }, `Moved to ${LABELS[t.dataset.set]}`);
  if (t.id === "save-proposal") return patch({ proposal: $("#proposal").value }, "Proposal saved");
  if (t.id === "copy") { await navigator.clipboard.writeText($("#proposal").value); return flash("Proposal copied"); }
  if (t.id === "copy-open") { await navigator.clipboard.writeText($("#proposal").value); if (j.url) window.open(j.url, "_blank", "noopener"); return flash("Copied. Paste it on the job page, then press \"I sent it\"."); }
  if (t.id === "save-tracking") return patch({ hours: num("#hours"), earned: num("#earned"), bidAmount: num("#bidAmount"), notes: $("#notes").value }, "Saved");
  if (t.id === "delete") { if (confirm(`Delete "${j.title}"?`)) { await api(`/api/jobs/${j.id}`, { method: "DELETE" }); state.current = null; flash("Deleted"); renderDetail(); refresh(null); } return; }
  if (t.id === "bid") {
    const f = $("#bid-form"); f.amount.value = j.bidAmount ?? ""; f.period.value = j.bidDays ?? ""; $("#bid-error").textContent = "";
    $("#bid-dialog").showModal();
  }
});
$("#bid-form").addEventListener("submit", async (e) => {
  if (e.submitter?.value !== "send") return;
  e.preventDefault();
  try {
    await api("/api/jobs/" + state.current.id, { method: "PATCH", body: JSON.stringify({ proposal: $("#proposal").value }) });
    state.current = await api(`/api/jobs/${state.current.id}/bid`, { method: "POST", body: JSON.stringify({ amount: Number(e.target.amount.value), period: Number(e.target.period.value), description: $("#proposal").value, confirm: true }) });
    $("#bid-dialog").close(); flash("Bid placed on Freelancer.com"); refresh();
  } catch (err) { $("#bid-error").textContent = err.message; }
});

start();

$("#bulk-skip").addEventListener("submit", async (e) => {
  e.preventDefault();
  const below = Number(e.target.below.value);
  if (!confirm(`Move every scored job under ${below} to Skipped?`)) return;
  const r = await api("/api/bulk/skip", { method: "POST", body: JSON.stringify({ belowScore: below }) });
  flash(`Skipped ${r.skipped} job(s) scoring under ${below}`); refresh();
});
