// Job scanner rules: pure functions, no network. Works in the browser and in Node (tests).
// scan(text) -> { kind, lang, words, score, verdict, checks: [...] }
// Every check ends as ok | info | warn | flag | skipped; a skipped check always says why.

const t = (en, nl) => ({ en, nl });
const BASE = 80;              // an ordinary, complete ad lands around 70-85
const MIN_WORDS = 25;

const rx = {
  // pay counts only with a number: "a good salary package" is not pay information
  money: /[€$£]\s?\d|\d[\d.,]*\s?(?:€|eur\b|euro|usd|k\b)|\b(salary|salaris|loon|wage|per hour|per uur|bruto|gross|hourly rate|uurtarief|day rate|dagtarief)\b[^\n\d]{0,25}\d/i,
  range: /([€$£]\s?\d[\d.,]*k?\s*(?:-|–|to|tot)\s*[€$£]?\s?\d)|(\d[\d.,]*k?\s*(?:-|–|to|tot)\s*\d[\d.,]*k?\s*(?:€|eur|euro|usd))/i,
  tooGood: /\b(earn up to|unlimited (earning|income)|passive income|be your own boss|get rich|financial freedom|no experience (needed|required)[^.]{0,60}(\$|€)|work (from|at) home[^.]{0,40}(\$|€)\s?\d{3,}\s*(a|per|\/)\s*(day|week)|(\$|€)\s?\d{3,}\s*(a|per|\/)\s*day[^.]{0,40}(easy|simple|no experience))/i,
  upfront: /\b(registration fee|starter kit|training fee|pay for (your )?(own )?(training|equipment|kit|background check)|send (us )?(money|payment)|gift ?cards?|western union|moneygram|(cheque|check) to (buy|purchase)|deposit (is )?required|inschrijvingsgeld|inschrijvingskosten|startpakket|waarborg betalen)\b/i,
  messaging: /\b(telegram|whatsapp|wechat|signal app|text me|contact me on (telegram|whatsapp)|stuur een sms)\b/i,
  offPlatform: /\b(pay(ment)? outside|outside (of )?(upwork|fiverr|freelancer|the platform)|off[- ]platform|avoid (the )?(platform )?fees?)\b/i,
  personalMail: /[\w.+-]+@(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|aol|proton(mail)?|telenet|skynet)\.[a-z.]{2,6}\b/i,
  sensitive: /\b(send|provide|share|upload|give us|stuur|bezorg|bezorgen|doorsturen)\b[^.\n]{0,50}\b(passport|id[- ]card|identity card|identiteitskaart|rijksregisternummer|social security|ssn|bank (account|details)|bankgegevens|rekeningnummer|credit card|kredietkaart)\b/i,
  testTask: /\b(test task|trial task|sample (work|task)|proefopdracht|testopdracht|free (sample|test|trial)|unpaid (test|trial|task|sample)|gratis (test|proef)|onbetaalde (test|proef))/i,
  testUnpaid: /\b(unpaid|free sample|free test|free trial|gratis|onbetaald|onbetaalde|without pay|not paid)\b/i,
  testPaid: /\b(paid (test|trial|task)|betaalde (test|proef)|we (will )?pay for the (test|trial))/i,
  urgency: /\b(urgent(ly)?|asap|immediately|right away|act now|limited (spots|positions|places)|only today|apply today|dringend|onmiddellijk|zo snel mogelijk|direct starten)\b/gi,
  contract: /\b(full[- ]time|part[- ]time|permanent|fixed[- ]term|temporary|internship|interim|contract|freelance|voltijds|deeltijds|vast contract|contract van (on)?bepaalde duur|bepaalde duur|onbepaalde duur|stage|cdi|cdd)\b/i,
  recruiter: /\b(our client|onze klant|on behalf of (a|our) client|confidential (client|company)|anonymous client|voor (een|onze) klant)\b/i,
  buzz: /\b(rock ?star|ninja|guru|wizard|unicorn|work hard,? play hard|(we are|we're) (like )?(a )?family|hustle|fast[- ]paced|wear many hats|self[- ]starter|thrive under pressure|dynamic team|dynamisch team|jong en dynamisch|stressbestendig|crush it|10x)\b/gi,
  junior: /\b(junior|entry[- ]level|starter|graduate|recent graduates?|afgestudeerd|schoolverlater|pas afgestudeerd|beginner)\b/i,
  years: /(\d{1,2})\s*\+?\s*(?:years?|yrs?|jaar|jaren)\b/gi,
  benefits: /\b(meal vouchers?|maaltijdcheques?|eco ?cheques?|company car|bedrijfswagen|mobiliteitsbudget|mobility budget|hospitali[sz]ation insurance|hospitalisatieverzekering|health insurance|pension|groepsverzekering|holidays?|vacation days|verlofdagen|extra verlof|bonus|training budget|opleidingsbudget|hybrid|thuiswerk|home ?working|remote days|fietsvergoeding|bike allowance|laptop|gsm|phone subscription)\b/i,
  freelance: /\b(fixed[- ]price|hourly( rate)?|budget|proposals?|bids?|freelanc\w*|gig|milestones?|per project|upwork|fiverr|deliverables?|opdracht)\b/gi,
  bigScope: /\b(full (app|website|platform|stack app)|complete (app|website|platform|system)|marketplace|e-?commerce|webshop|mobile app|saas|clone of|like (uber|airbnb|amazon|facebook|instagram|tiktok)|social network|crm|erp)\b/i,
  dutch: /\b(de|het|een|en|van|voor|met|je|jij|wij|ons|onze|bent|zijn|naar|ook|als|bij|zoeken)\b/gi,
  english: /\b(the|and|for|with|you|we|our|are|is|to|of|in|as|at|looking)\b/gi,
};

const count = (re, s) => (s.match(re) || []).length;
const firstMatch = (re, s) => { const m = s.match(new RegExp(re.source, re.flags.replace("g", ""))); return m ? m[0].trim() : null; };

export function detectKind(text) {
  return count(rx.freelance, text) >= 2 ? "freelance" : "job";
}

// largest fixed amount in the text, for budget checks
export function fixedBudget(text) {
  const ctx = text.match(/(fixed[- ]price|budget|vaste prijs)[^\n]{0,40}/i)?.[0] || "";
  const m = ctx.match(/[€$£]\s?(\d[\d.,]*)(k?)|(\d[\d.,]*)(k?)\s?(?:€|eur|usd|\$)/i);
  if (!m) return null;
  const n = parseFloat((m[1] || m[3]).replace(/[.,](?=\d{3}\b)/g, "").replace(",", "."));
  return Number.isFinite(n) ? n * ((m[2] || m[4]) ? 1000 : 1) : null;
}

export function scan(raw) {
  const text = String(raw || "").replace(/\r/g, "").trim();
  const words = text ? text.split(/\s+/).length : 0;
  const lang = count(rx.dutch, text) > count(rx.english, text) ? "nl" : "en";
  const kind = detectKind(text);
  if (words < MIN_WORDS) {
    return { kind, lang, words, score: null, band: "short", checks: [],
      verdict: t(`Not enough text to judge (${words} words). Paste the whole ad, at least ${MIN_WORDS} words.`, `Te weinig tekst om te beoordelen (${words} woorden). Plak de hele advertentie, minstens ${MIN_WORDS} woorden.`) };
  }
  const checks = [];
  const add = (id, status, points, title, detail, evidence = null) => checks.push({ id, status, points, title, detail, evidence });
  const skip = (id, title, why) => add(id, "skipped", 0, title, why);
  const hasPay = rx.money.test(text);

  // --- scam signals ---
  const up = firstMatch(rx.upfront, text);
  if (up) add("upfront", "flag", -40, t("Asks you to pay", "Vraagt jou om te betalen"), t("Real employers and clients never ask you to pay fees, buy kits or handle money for them.", "Echte werkgevers en klanten vragen nooit dat je kosten betaalt, een pakket koopt of geld voor hen doorstuurt."), up);
  else add("upfront", "ok", 0, t("No request to pay", "Geen vraag om te betalen"), t("No fees, starter kits, gift cards or money transfers mentioned.", "Geen kosten, startpakketten, cadeaubonnen of geldtransfers vermeld."));

  const sens = firstMatch(rx.sensitive, text);
  if (sens) add("sensitive", "flag", -30, t("Wants personal or bank data up front", "Wil vooraf persoonlijke of bankgegevens"), t("ID, passport or bank details belong in a signed contract, not in an application.", "Identiteitskaart, paspoort of bankgegevens horen bij een getekend contract, niet bij een sollicitatie."), sens);
  else add("sensitive", "ok", 0, t("No request for ID or bank details", "Geen vraag naar identiteits- of bankgegevens"), t("Nothing asks you to send ID, passport or bank details.", "Niets vraagt je om identiteits-, paspoort- of bankgegevens te sturen."));

  const msg = firstMatch(rx.messaging, text);
  if (msg) add("messaging", "flag", -20, t("Contact through a chat app", "Contact via een chatapp"), t("Scams move you to Telegram or WhatsApp early, away from any record.", "Oplichters lokken je vroeg naar Telegram of WhatsApp, weg van elk spoor."), msg);
  else add("messaging", "ok", 0, t("No chat-app contact", "Geen contact via chatapp"), t("No Telegram, WhatsApp or similar.", "Geen Telegram, WhatsApp of iets dergelijks."));

  if (kind === "freelance") {
    const off = firstMatch(rx.offPlatform, text);
    if (off) add("offplatform", "flag", -30, t("Wants to pay outside the platform", "Wil buiten het platform betalen"), t("Off-platform payment removes your payment protection and breaks platform rules.", "Betalen buiten het platform haalt je betalingsbescherming weg en is tegen de regels van het platform."), off);
    else add("offplatform", "ok", 0, t("Payment stays on the platform", "Betaling blijft op het platform"), t("No talk of paying outside the platform.", "Geen sprake van betalen buiten het platform."));
  } else skip("offplatform", t("Payment outside the platform", "Betalen buiten het platform"), t("Skipped: only for freelance posts, and this reads as a job ad.", "Overgeslagen: enkel voor freelance-opdrachten, en dit leest als een vacature."));

  const good = firstMatch(rx.tooGood, text);
  if (good) add("toogood", "flag", -25, t("Too good to be true", "Te mooi om waar te zijn"), t("Promises of easy, unlimited or passive income are a classic lure.", "Beloftes van makkelijk, onbeperkt of passief inkomen zijn een klassiek lokmiddel."), good);
  else add("toogood", "ok", 0, t("No get-rich promises", "Geen snel-rijk-beloftes"), t("No unlimited, passive or easy-money claims.", "Geen beloftes van onbeperkt, passief of makkelijk geld."));

  // --- fairness and clarity ---
  if (hasPay) {
    const range = rx.range.test(text);
    add("pay", "ok", range ? 3 : 1, t("Pay is mentioned", "Verloning vermeld"), range ? t("Gives a pay range: you know where you stand.", "Geeft een looninterval: je weet waar je aan toe bent.") : t("Pay is mentioned, but no clear range.", "Verloning vermeld, maar zonder duidelijk interval."), firstMatch(rx.range, text) || firstMatch(rx.money, text));
  } else add("pay", "warn", kind === "freelance" ? -10 : -6, t("No pay information", "Geen info over verloning"),
    kind === "freelance" ? t("No budget or rate: ask before you put time into a proposal.", "Geen budget of tarief: vraag het voor je tijd in een voorstel steekt.")
      : t("Common in Belgium and the Netherlands, so only a small deduction. Ask for the range in the first call.", "Komt vaak voor in België en Nederland, dus maar een kleine aftrek. Vraag het interval in het eerste gesprek."));

  const test = firstMatch(rx.testTask, text);
  if (!test) add("testtask", "ok", 0, t("No unpaid test work", "Geen onbetaald testwerk"), t("No test or sample task mentioned.", "Geen test- of proefopdracht vermeld."));
  else if (rx.testPaid.test(text)) add("testtask", "ok", 1, t("Test task is paid", "Testopdracht wordt betaald"), t("A paid test is fair.", "Een betaalde test is eerlijk."), test);
  else if (rx.testUnpaid.test(text)) add("testtask", "warn", -18, t("Unpaid test work", "Onbetaald testwerk"), t("Free 'tests' are sometimes real work taken for free. Ask for a paid or very small test.", "Gratis 'tests' zijn soms echt werk dat gratis wordt binnengehaald. Vraag een betaalde of heel kleine test."), test);
  else add("testtask", "info", -3, t("Test task, pay unclear", "Testopdracht, betaling onduidelijk"), t("Ask whether the test is paid and how big it is.", "Vraag of de test betaald wordt en hoe groot hij is."), test);

  const mail = firstMatch(rx.personalMail, text);
  if (mail) add("mail", "warn", -10, t("Personal email address", "Persoonlijk e-mailadres"), t("Companies hire from a company domain. Check the sender is who they say.", "Bedrijven werven via hun eigen domein. Controleer of de afzender is wie hij zegt."), mail);
  else add("mail", "ok", 0, t("No personal email address", "Geen persoonlijk e-mailadres"), t("No Gmail, Hotmail or similar contact address.", "Geen Gmail-, Hotmail- of vergelijkbaar contactadres."));

  const shortAt = kind === "freelance" ? 40 : 60; // freelance posts are short by nature
  if (words < shortAt) add("detail", "warn", -8, t("Very little detail", "Erg weinig details"), t(`Only ${words} words: tasks, requirements or conditions are probably missing.`, `Maar ${words} woorden: taken, vereisten of voorwaarden ontbreken waarschijnlijk.`));
  else add("detail", "ok", 0, t("Enough detail", "Genoeg details"), t(`${words} words.`, `${words} woorden.`));

  if (kind === "job") {
    const c = firstMatch(rx.contract, text);
    if (c) add("contract", "ok", 2, t("Contract type is clear", "Contracttype is duidelijk"), t("States the type of contract.", "Vermeldt het soort contract."), c);
    else add("contract", "warn", -4, t("Contract type missing", "Contracttype ontbreekt"), t("Full-time, part-time, permanent or temporary? Ask.", "Voltijds, deeltijds, vast of tijdelijk? Vraag het."));
    const b = firstMatch(rx.benefits, text);
    if (b) add("benefits", "ok", 3, t("Lists benefits", "Vermeldt extralegale voordelen"), t("Mentions benefits or working conditions.", "Vermeldt voordelen of arbeidsvoorwaarden."), b);
    else add("benefits", "info", 0, t("No benefits listed", "Geen voordelen vermeld"), t("Not a red flag, just something to ask.", "Geen alarmsignaal, wel iets om te vragen."));
    skip("lowball", t("Budget versus scope", "Budget tegenover omvang"), t("Skipped: only for freelance posts.", "Overgeslagen: enkel voor freelance-opdrachten."));
  } else {
    skip("contract", t("Contract type", "Contracttype"), t("Skipped: a freelance post has no employment contract.", "Overgeslagen: een freelance-opdracht heeft geen arbeidscontract."));
    skip("benefits", t("Benefits", "Extralegale voordelen"), t("Skipped: freelancers get no employee benefits.", "Overgeslagen: freelancers krijgen geen werknemersvoordelen."));
    const budget = fixedBudget(text);
    const scope = firstMatch(rx.bigScope, text);
    if (budget === null) skip("lowball", t("Budget versus scope", "Budget tegenover omvang"), t("Skipped: no fixed budget found to compare with the work.", "Overgeslagen: geen vast budget gevonden om met het werk te vergelijken."));
    else if (scope && budget < 300) add("lowball", "warn", budget <= 150 ? -20 : -12, t("Budget too low for the scope", "Budget te laag voor de omvang"), t(`About ${budget} for "${scope}": that is weeks of work for days of pay.`, `Ongeveer ${budget} voor "${scope}": weken werk voor enkele dagen loon.`), scope);
    else if (budget < 30) add("lowball", "warn", -8, t("Very small budget", "Heel klein budget"), t(`About ${budget}: check the hours it really takes.`, `Ongeveer ${budget}: kijk hoeveel uur het echt kost.`));
    else add("lowball", "ok", 0, t("Budget fits the scope", "Budget past bij de omvang"), t(`About ${budget}, no oversized scope found.`, `Ongeveer ${budget}, geen te grote omvang gevonden.`));
  }

  const junior = firstMatch(rx.junior, text);
  const yrs = [...text.matchAll(rx.years)].map((m) => +m[1]).filter((n) => n > 0 && n < 40);
  if (!junior && !yrs.length) skip("experience", t("Experience asked", "Gevraagde ervaring"), t("Skipped: no seniority level or years of experience mentioned.", "Overgeslagen: geen niveau of aantal jaren ervaring vermeld."));
  else if (junior && Math.max(0, ...yrs) >= 3) add("experience", "warn", -8, t("Junior role, senior demands", "Juniorfunctie, seniorvereisten"), t(`Says "${junior}" but asks ${Math.max(...yrs)}+ years: expect senior work for junior pay.`, `Zegt "${junior}" maar vraagt ${Math.max(...yrs)}+ jaar: reken op seniorwerk voor een juniorloon.`), junior);
  else add("experience", "ok", 0, t("Experience asked makes sense", "Gevraagde ervaring klopt"), t("Level and years asked do not contradict each other.", "Niveau en gevraagde jaren spreken elkaar niet tegen."));

  const buzz = [...new Set((text.match(rx.buzz) || []).map((s) => s.toLowerCase()))];
  if (buzz.length >= 3) add("buzz", "warn", -6, t("Buzzword overload", "Veel holle woorden"), t("Lots of slogans, little substance: often means long hours or vague roles.", "Veel slogans, weinig inhoud: betekent vaak lange dagen of een vage rol."), buzz.join(", "));
  else if (buzz.length) add("buzz", "info", -1, t("Some buzzwords", "Enkele holle woorden"), t("A few slogans; normal in ads.", "Enkele slogans; normaal in advertenties."), buzz.join(", "));
  else add("buzz", "ok", 0, t("Plain language", "Duidelijke taal"), t("No slogan words found.", "Geen slogans gevonden."));

  const urg = [...new Set((text.match(rx.urgency) || []).map((s) => s.toLowerCase()))];
  if (urg.length >= 2) add("urgency", "warn", -5, t("Pressure to hurry", "Druk om snel te zijn"), t("Pressure to act fast leaves you no time to check.", "Druk om snel te beslissen laat je geen tijd om te controleren."), urg.join(", "));
  else if (urg.length) add("urgency", "info", 0, t("Mentions urgency", "Vermeldt haast"), t("One mention of urgency; common for real vacancies too.", "Eén vermelding van haast; komt ook bij echte vacatures voor."), urg[0]);
  else add("urgency", "ok", 0, t("No pressure tactics", "Geen druk"), t("No rush or limited-time wording.", "Geen haast of tijdsdruk."));

  const rec = firstMatch(rx.recruiter, text);
  if (rec) add("recruiter", "info", 0, t("Unnamed client", "Klant zonder naam"), t("Posted for an unnamed company, usually by a recruiter. Ask who the employer is before sharing your CV widely.", "Geplaatst voor een bedrijf zonder naam, meestal door een recruiter. Vraag wie de werkgever is voor je je cv breed deelt."), rec);
  else add("recruiter", "ok", 0, t("No hidden employer", "Geen verborgen werkgever"), t("No sign of an anonymous client.", "Geen teken van een anonieme klant."));

  // --- score ---
  const flags = checks.filter((c) => c.status === "flag").length;
  let score = BASE + checks.reduce((s, c) => s + c.points, 0);
  if (flags >= 2) score = Math.min(score, 22);
  else if (flags === 1) score = Math.min(score, 42);
  score = Math.max(3, Math.min(96, Math.round(score))); // no ad is perfectly safe or hopeless from text alone

  const band = score >= 80 ? "solid" : score >= 62 ? "normal" : score >= 45 ? "mixed" : score >= 25 ? "risky" : "scam";
  const verdict = {
    solid: t("Looks solid. Still check the company yourself.", "Ziet er degelijk uit. Controleer het bedrijf wel zelf."),
    normal: t("A normal ad. Ask about the points below.", "Een gewone advertentie. Vraag naar de punten hieronder."),
    mixed: t("Mixed. Get answers before you put time in.", "Gemengd. Vraag eerst duidelijkheid voor je er tijd in steekt."),
    risky: t("Risky. Several warning signs.", "Riskant. Meerdere waarschuwingssignalen."),
    scam: t("Likely a scam or a bad deal. Don't send money or personal data.", "Waarschijnlijk oplichting of een slechte deal. Stuur geen geld of persoonsgegevens."),
  }[band];
  return { kind, lang, words, score, band, verdict, checks };
}
