# Job scanner

Paste a job ad or freelance post and see the red flags before you apply: scams, unpaid test work, lowball budgets, missing pay and unclear terms.

**Live:** https://job-scanner.julietous.workers.dev · part of [Julie's web apps](https://apps.julietous.workers.dev)

![Job scanner](site/og-20261218.png)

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

No AI, no server, no storage. The rules run in your browser (`site/scanner.js`); the page only loads its own files and web fonts. A test watches every request to keep it that way.

## Performance (22 Dec 2026)

The JavaScript modules are preloaded side by side instead of being discovered one after the other, and the connection to the font server is opened early.

## Tests

33 Playwright tests:

- **Rules** (`tests/rules.spec.ts`): the score ranges for normal ads, fair and lowball freelance posts and scams; one red flag capping the score; "a good salary package" without a number not counting as pay; every skipped check giving a reason in both languages.
- **Screen formats** (`tests/formats/`): 13 common phones, tablets and desktop screens; the empty page, a scanned ad and the Dutch result never scroll sideways, cut off headings or buttons, or have tap targets under 24 px.
- **UI** (`tests/ui.spec.ts`, Chromium and a Pixel 7): scanning the examples, skipped checks shown with their reason, the Dutch switch, no network requests while scanning, reduced motion showing the result at once, no sideways scrolling on a phone.

## Run locally

```bash
npm install
npm run serve      # http://127.0.0.1:8140
npm test
```

## Structure

```
site/index.html     page
site/scanner.js     the rules and the score (pure functions, also used by the tests)
site/examples.js    made-up example ads (no real companies)
site/app.js         UI: gauge, checks, EN/NL switch
site/style.css
tests/              Playwright tests
scripts/serve.mjs   tiny static server for local runs and tests
wrangler.jsonc      Cloudflare Workers static assets
```

## Deployment

Static assets on Cloudflare Workers: `npx wrangler deploy`.

## Changelog

- **v1** (18 Dec 2026): first release, with 13 screen-format tests added the same day. 16 checks, realistic scoring, EN/NL, animated score gauge and check icons (off with reduced motion).
