# Job scanner

Paste a job ad or freelance post and see the red flags before you apply: scams, unpaid test work, lowball budgets, missing pay and unclear terms.

**Live:** https://job-scanner.julietous.workers.dev · part of [Julie's web apps](https://apps.julietous.workers.dev)

![Job scanner](site/og-20261226b.jpg)

## What it checks

16 rule checks, in English and Dutch (the ad itself can be in either language):

| Kind | Checks |
|---|---|
| Red flags | asks you to pay (fees, starter kits, gift cards), wants ID or bank details up front, contact through Telegram/WhatsApp, payment outside the freelance platform, get-rich promises |
| Warnings | unpaid test work, personal email address, missing pay information, missing contract type, very little detail, junior title with senior demands, budget far too low for the scope, buzzword overload, pressure to hurry |
| Worth asking | unnamed client (recruiter), test task with unclear pay, no benefits listed |

Checks that don't apply are not hidden: each skipped check says why ("Skipped: only for freelance posts").

## How the score works

Every ad starts at 80. Good signs add a little, warnings take points off, one red flag caps the score at 42 and two or more at 22. The score never goes above 96, because text alone can't prove a company is real. An ordinary vacancy without a salary lands around 70 to 80; a typical scam lands under 10.

## Privacy

The scanner uses no AI, no server and no storage. The rules run in your browser (`site/scanner.js`); the page only loads its own files and web fonts. A test watches every request to keep it that way.

## The private inbox

`/inbox/` is my own inbox for freelance jobs, behind a password. Jobs come in by paste, from the Freelancer.com API or from a GitHub bounty search; each one goes through scoring, shortlist, proposal and delivery, and shows what the scanner rules find in its text. It is the only part with a server: a Worker (`src/worker.js`) with a SQLite Durable Object. The public scanner never calls it, and without a password set on the server it stays closed.

## Performance (22 Dec 2026)

The JavaScript modules are preloaded side by side instead of being discovered one after the other, and the connection to the font server is opened early.

## What changed in v3 (29 Dec 2026)

The first screen has a headline and shows an example: a scam ad on paper with its three red flags marked and the score it gets. It makes way for the result as soon as you scan, and it comes back when you clear. Unknown addresses get their own page, and the footer links to my other apps. The rules and the score did not change.

## Tests

86 Playwright tests, run on every push by GitHub Actions:

- **Rules** (`tests/rules.spec.ts`): the score ranges for normal ads, fair and lowball freelance posts and scams; one red flag capping the score; "a good salary package" without a number not counting as pay; every skipped check giving a reason in both languages.
- **Screen formats** (`tests/formats/`): 13 common phones, tablets and desktop screens; the empty page, a scanned ad, the Dutch result and the inbox never scroll sideways, cut off headings or buttons, or have tap targets under 24 px.
- **UI** (`tests/ui.spec.ts`, Chromium and a Pixel 7): scanning the examples, skipped checks shown with their reason, the Dutch switch, no network requests while scanning, reduced motion showing the result at once, no sideways scrolling on a phone, HTML in a pasted ad shown as text and never run, and axe accessibility scans in light and dark.
- **Page** (`tests/page.ui.spec.ts`): the example on the first screen marks exactly what the scanner finds in that ad and shows its real score, in both languages; share and icon tags, the 404 page, security headers, the link to the other apps, and axe with its best-practice rules.
- **Inbox** (`tests/inbox/`): login and logout, refused passwords and cross-origin writes, validation, duplicates, bulk skip with reasons, the path from pasted job to shortlist and proposal checks, the scanner findings on a job, and axe scans in light and dark. The tests use a store of their own, never the real one.

## Run locally

```bash
npm install
npm run dev        # http://127.0.0.1:8140 (for the inbox: copy .dev.vars.example to .dev.vars)
npm test
```

## Structure

```
site/index.html     page
site/scanner.js     the rules and the score (pure functions, also used by the tests)
site/examples.js    made-up example ads (no real companies)
site/app.js         UI: gauge, checks, EN/NL switch
site/style.css
site/404.html       page for unknown addresses
site/_headers       security headers
tests/              Playwright tests
site/inbox/         the private inbox page
src/worker.js       the inbox API (login, jobs, job sources) and its storage
scripts/inbox.mjs   moves inbox tasks to and from the command line
wrangler.jsonc      Cloudflare Worker config
```

## Deployment

`npx wrangler deploy`. The inbox needs a password once: `npx wrangler secret put APP_PASSWORD`.

## Changelog

- **v3** (29 Dec 2026): a headline and a marked example ad on the first screen, an own 404 page, and page tests. 86 tests.
- **v2** (23 Dec 2026): the private freelance inbox moved into this app at `/inbox/`, and runs the scanner rules on every job. Accessibility tests for the scanner. 69 tests.
- **v1** (18 Dec 2026): first release, with 13 screen-format tests added the same day. 16 checks, realistic scoring, EN/NL, animated score gauge and check icons (off with reduced motion).
