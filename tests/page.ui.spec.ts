// The page around the scanner: the headline and example on the first screen, share and icon tags,
// the 404 page, response headers, the link to the other apps and axe's best-practice rules.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { scan } from '../site/scanner.js';

const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze())
  .violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`);

for (const [lang, headline] of [['en', 'Spot the red flags before you apply'], ['nl', 'Herken de alarmsignalen voor je solliciteert']]) {
  test(`the example shows what the scanner really finds in that ad (${lang}) @mobile`, async ({ page }) => {
    await page.goto(`/?lang=${lang}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(headline);
    const example = page.locator('#example');
    await expect(example.getByRole('heading')).toContainText(lang === 'nl' ? 'Voorbeeld' : 'Example');

    const r: any = scan(await page.locator('#example-ad').innerText());
    const marks = await example.locator('mark').allInnerTexts();
    const flags = r.checks.filter((c: any) => c.status === 'flag');
    expect(flags.length).toBe(marks.length);
    for (const f of flags) expect(marks.some(m => m.includes(f.evidence)), `"${f.evidence}" is marked`).toBe(true);
    await expect(example.locator('.ex-score b')).toHaveText(String(r.score));
    await expect(example.locator('.ex-verdict')).toHaveText(r.verdict[lang]);
  });
}

test('the example makes way for a result and comes back after Clear', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Normal vacancy' }).click();
  await expect(page.locator('.gauge')).toBeVisible();
  await expect(page.locator('#example')).toBeHidden();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('#example')).toBeVisible();
  await expect(page.locator('#result')).toBeEmpty();
});

test('the page has its share, icon and theme tags, and the icon exists', async ({ page, request }) => {
  await page.goto('/?lang=en');
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://job-scanner.julietous.workers.dev/');
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content', /^.{70,200}$/);
  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', /.{20,}/);
  await expect(page.locator('meta[name=theme-color]')).toHaveCount(2);
  const icon = await request.get('/apple-touch-icon.png');
  expect(icon.status()).toBe(200);
  expect(icon.headers()['content-type']).toContain('image/png');
});

test('an unknown address gives the own 404 page @mobile', async ({ page }) => {
  const res = await page.goto('/no-such/page');
  expect(res!.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
  expect(await axe(page)).toEqual([]);
  await page.getByRole('link', { name: 'Go to the scanner' }).click();
  await expect(page.locator('#ad')).toBeVisible();
});

test('responses carry the security headers, and the inbox asks not to be indexed', async ({ request }) => {
  for (const path of ['/', '/style.css', '/inbox/']) {
    const h = (await request.get(path)).headers();
    expect(h['x-content-type-options'], path).toBe('nosniff');
    expect(h['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(h['x-robots-tag'], path).toBe(path === '/inbox/' ? 'noindex, nofollow' : undefined);
  }
});

test('a link leads to the other apps, in both languages @mobile', async ({ page }) => {
  await page.goto('/?lang=en');
  const link = page.getByRole('contentinfo').getByRole('link', { name: 'More apps' });
  await expect(link).toHaveAttribute('href', 'https://apps.julietous.workers.dev/');
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  await page.getByRole('button', { name: 'NL' }).click();
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Meer apps' })).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no axe problems, best practice included: example, message and result (${colorScheme}) @mobile`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto('/?lang=en');
    expect(await axe(page), 'first screen').toEqual([]);
    await page.getByRole('button', { name: 'Scan', exact: true }).click();
    await expect(page.getByText('Paste an ad first.')).toBeVisible();
    expect(await axe(page), 'message').toEqual([]);
    await page.getByRole('button', { name: 'Scam' }).click();
    await expect(page.locator('.gauge')).toBeVisible();
    expect(await axe(page), 'result').toEqual([]);
  });
}

test('without JavaScript the page says that it needs it', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.noscript')).toBeVisible(); // Playwright's text search skips <noscript>
  await expect(page.locator('.noscript')).toContainText('needs JavaScript');
  await context.close();
});
