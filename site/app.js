import { scan } from "./scanner.js";
import { EXAMPLES } from "./examples.js";

const UI = {
  en: { title: "Job scanner", docTitle: "Job scanner: spot the red flags in a job ad", headline: "Spot the red flags before you apply", placeholder: "Paste the whole ad here, at least 25 words.", more: "More apps", lead: "Paste a job ad or freelance post. The scanner checks it for scams, unpaid test work and unclear terms, and says what to ask.", adLabel: "Job ad", scan: "Scan", clear: "Clear", try: "Try an example:", privacy: "Runs in your browser. Nothing you paste is sent or stored.", foot: "Rules-based check, not legal advice. It can't verify the company: look it up yourself.",
    flag: "Red flags", warn: "Warnings", info: "Worth asking", ok: "Good signs", skipped: "Skipped checks", score: "Score", job: "Job ad", freelance: "Freelance post", words: "words", checks: "checks",
    band: { solid: "Solid", normal: "Normal", mixed: "Mixed", risky: "Risky", scam: "Scam risk" },
    how: "How the score works", howText: "Every ad starts at 80. Good signs add a little, warnings take points off, and one red flag caps the score at 42 (two or more at 22). The score never goes above 96: text alone can't prove a company is real.", pts: "pts", empty: "Paste an ad first.", idle: "Paste an ad and press Scan. The result appears here.",
    exTitle: "Example: a scam ad after the scan", exHead: "HOME JOB!!", exPay: "$900 A WEEK", exIntro: "No experience needed, start today.", exFeeA: "Pay a $45", exFee: "registration fee.", exChatA: "Message us", exChat: "on Telegram.", exBank: "Send your bank details", exBankB: "and we get you started. Only 5 spots left!", exBand: "Scam risk", exVerdict: "Likely a scam or a bad deal. Don't send money or personal data." },
  nl: { title: "Vacaturescanner", docTitle: "Vacaturescanner: herken alarmsignalen in een vacature", headline: "Herken de alarmsignalen voor je solliciteert", placeholder: "Plak hier de hele advertentie, minstens 25 woorden.", more: "Meer apps", lead: "Plak een vacature of freelance-opdracht. De scanner zoekt naar oplichting, onbetaald testwerk en onduidelijke voorwaarden, en zegt wat je moet vragen.", adLabel: "Vacature", scan: "Scannen", clear: "Wissen", try: "Probeer een voorbeeld:", privacy: "Draait in je browser. Niets wat je plakt wordt verstuurd of bewaard.", foot: "Controle op basis van regels, geen juridisch advies. Het bedrijf zelf controleert de scanner niet: zoek het zelf op.",
    flag: "Alarmsignalen", warn: "Waarschuwingen", info: "Goed om te vragen", ok: "Goede punten", skipped: "Overgeslagen controles", score: "Score", job: "Vacature", freelance: "Freelance-opdracht", words: "woorden", checks: "controles",
    band: { solid: "Degelijk", normal: "Gewoon", mixed: "Gemengd", risky: "Riskant", scam: "Oplichtingsrisico" },
    how: "Hoe de score werkt", howText: "Elke advertentie start op 80. Goede punten tellen een beetje bij, waarschuwingen trekken punten af, en één alarmsignaal begrenst de score op 42 (twee of meer op 22). De score gaat nooit boven 96: tekst alleen bewijst niet dat een bedrijf echt bestaat.", pts: "ptn", empty: "Plak eerst een advertentie.", idle: "Plak een advertentie en druk op Scannen. Het resultaat verschijnt hier.",
    exTitle: "Voorbeeld: een nepvacature na de scan", exHead: "THUISWERK!!", exPay: "€900 PER WEEK", exIntro: "Geen ervaring nodig, start vandaag.", exFeeA: "Betaal €45", exFee: "inschrijvingsgeld.", exChatA: "Contacteer ons", exChat: "via Telegram.", exBank: "Stuur je bankgegevens", exBankB: "en we helpen je op weg. Nog maar 5 plaatsen!", exBand: "Oplichtingsrisico", exVerdict: "Waarschijnlijk oplichting of een slechte deal. Stuur geen geld of persoonsgegevens." },
};
const ORDER = ["flag", "warn", "info", "ok", "skipped"];
// one small drawn icon per status; the paths are stroked so they can draw themselves in
const ICON = {
  flag: '<path d="M7 7l10 10M17 7L7 17"/>',
  warn: '<path d="M12 6v8"/><path d="M12 17.5v.5"/>',
  info: '<path d="M12 11v6"/><path d="M12 7.5v.5"/>',
  ok: '<path d="M6.5 12.5l3.5 3.5 7.5-8"/>',
  skipped: '<path d="M7 12h10"/>',
};
const R = 52, CIRC = 2 * Math.PI * R;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let lang = new URLSearchParams(location.search).get("lang") === "nl" || (!location.search.includes("lang=") && navigator.language?.startsWith("nl")) ? "nl" : "en";
let last = null, timers = [];

function applyLang() {
  document.documentElement.lang = lang;
  document.title = UI[lang].docTitle;
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = UI[lang][el.dataset.i18n];
  for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = UI[lang][el.dataset.i18nPlaceholder];
  for (const b of document.querySelectorAll("[data-lang]")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
  $("#example-buttons").innerHTML = Object.entries(EXAMPLES).map(([k, v]) => `<button type="button" class="chip" data-example="${k}">${esc(v.label[lang])}</button>`).join("");
  if (last) render(last, false); else idle();
}

// no result yet: the panel is empty and the example ad below it shows what a scan finds
function idle() {
  const el = $("#result");
  el.className = "result result--empty";
  el.innerHTML = "";
  $("#example").hidden = false;
}

function message(text) {
  const el = $("#result");
  el.className = "result result--message";
  el.innerHTML = `<p class="verdict verdict--short">${esc(text)}</p>`;
  $("#example").hidden = false;
}

function render(r, animate = true) {
  const L = UI[lang], el = $("#result");
  timers.forEach(clearTimeout); timers = [];
  if (r.score === null) return message(r.verdict[lang]);
  const motion = animate && !calm();
  const groups = ORDER.map((s) => [s, r.checks.filter((c) => c.status === s)]).filter(([, l]) => l.length);
  $("#example").hidden = true;
  el.className = `result band--${r.band}${motion ? " is-scanning" : ""}`;
  el.innerHTML = `
    <div class="summary">
      <div class="gauge" role="img" aria-label="${L.score} ${r.score} / 100">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle class="gauge-track" cx="60" cy="60" r="${R}"/>
          <circle class="gauge-ticks" cx="60" cy="60" r="${R}"/>
          <circle class="gauge-fill" cx="60" cy="60" r="${R}" style="stroke-dasharray:${CIRC};stroke-dashoffset:${motion ? CIRC : CIRC * (1 - r.score / 100)}"/>
        </svg>
        <div class="gauge-num"><b class="score-num">${motion ? 0 : r.score}</b><span>/ 100</span></div>
      </div>
      <div class="summary-text">
        <span class="band-pill">${L.band[r.band]}</span>
        <p class="verdict">${esc(r.verdict[lang])}</p>
        <p class="meta">${L[r.kind]} · ${r.words} ${L.words} · ${r.checks.length} ${L.checks}</p>
      </div>
    </div>
    <div class="tally" aria-hidden="true">${groups.map(([s, l]) => `<span class="tally-seg tally--${s}" style="flex:${l.length}"></span>`).join("")}</div>
    ${groups.map(([s, list]) => `
      <section class="group group--${s}">
        <h2>${L[s]} <span class="count">${list.length}</span></h2>
        <ul>${list.map((c) => `<li class="check check--${s}${motion ? "" : " is-done"}" data-check="${c.id}">
          <svg class="check-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/>${ICON[s]}</svg>
          <div class="check-body">
            <div class="check-head"><strong>${esc(c.title[lang])}</strong>${c.points ? `<span class="pts">${c.points > 0 ? "+" : ""}${c.points} ${L.pts}</span>` : ""}</div>
            <p>${esc(c.detail[lang])}</p>${c.evidence ? `<p class="evidence">“${esc(c.evidence)}”</p>` : ""}
          </div></li>`).join("")}</ul>
      </section>`).join("")}
    <details class="how"><summary>${L.how}</summary><p>${L.howText}</p></details>`;
  if (!motion) return;

  // 1. each check is "evaluated" in turn: its rail draws down and its icon draws itself
  const items = [...el.querySelectorAll(".check")];
  const step = Math.min(70, 900 / items.length);
  items.forEach((li, i) => timers.push(setTimeout(() => li.classList.add("is-done"), 120 + i * step)));
  // 2. then the gauge sweeps to the score while the number counts up with it
  const start = 120 + items.length * step;
  timers.push(setTimeout(() => {
    el.classList.remove("is-scanning");
    el.querySelector(".gauge-fill").style.strokeDashoffset = CIRC * (1 - r.score / 100);
    const num = el.querySelector(".score-num"), t0 = performance.now(), dur = 900;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur), eased = 1 - Math.pow(1 - p, 3);
      num.textContent = Math.round(r.score * eased);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, start));
}

function run() {
  const text = $("#ad").value;
  if (!text.trim()) { last = null; return message(UI[lang].empty); }
  last = scan(text);
  // the input gets a short read-through line, purely as feedback that it was scanned
  if (!calm()) { const f = $(".field"); f.style.setProperty("--h", `${f.offsetHeight}px`); f.classList.remove("is-reading"); void f.offsetWidth; f.classList.add("is-reading"); }
  render(last);
  if (matchMedia("(max-width: 860px)").matches) $("#result").scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" });
}

$("#scan").addEventListener("click", run);
$("#ad").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) run(); });
$("#ad").addEventListener("input", () => { $("#wordcount").textContent = `${($("#ad").value.trim().match(/\S+/g) || []).length} ${UI[lang].words}`; });
$("#clear").addEventListener("click", () => { $("#ad").value = ""; $("#ad").dispatchEvent(new Event("input")); last = null; timers.forEach(clearTimeout); idle(); $("#ad").focus(); });
$("#example-buttons").addEventListener("click", (e) => { const b = e.target.closest("[data-example]"); if (b) { $("#ad").value = EXAMPLES[b.dataset.example].text; $("#ad").dispatchEvent(new Event("input")); run(); } });
document.querySelector(".lang").addEventListener("click", (e) => { const b = e.target.closest("[data-lang]"); if (b) { lang = b.dataset.lang; applyLang(); $("#ad").dispatchEvent(new Event("input")); } });
applyLang();
$("#ad").dispatchEvent(new Event("input"));
