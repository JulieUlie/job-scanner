import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('scan a pasted scam and see the red flags @mobile', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Scam' }).click();
  const label = await page.locator('.gauge').getAttribute('aria-label');
  expect(Number(label!.match(/(\d+) \/ 100/)![1])).toBeLessThan(25);
  // the number counts up to the same score
  await expect(page.locator('.score-num')).toHaveText(label!.match(/(\d+) \/ 100/)![1]);
  await expect(page.getByRole('heading', { name: /Red flags/ })).toBeVisible();
  await expect(page.locator('[data-check="upfront"]')).toContainText('Asks you to pay');
});

test('skipped checks are listed with their reason', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Normal vacancy' }).click();
  await expect(page.getByRole('heading', { name: /Skipped checks/ })).toBeVisible();
  await expect(page.locator('[data-check="lowball"]')).toContainText('Skipped: only for freelance posts.');
});

test('switching to Dutch translates the result', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Normal vacancy' }).click();
  await page.getByRole('button', { name: 'NL' }).click();
  await expect(page.getByRole('heading', { name: /Waarschuwingen/ })).toBeVisible();
  await expect(page.locator('[data-check="pay"]')).toContainText('Geen info over verloning');
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
});

test('nothing is sent: scanning makes no requests except web fonts', async ({ page }) => {
  await page.goto('/?lang=en');
  const requests: string[] = [];
  page.on('request', (r) => { if (!/^https:\/\/fonts\.(gstatic|googleapis)\.com\//.test(r.url()) || r.postData()) requests.push(`${r.method()} ${r.url()}`); });
  await page.locator('#ad').fill('We need a tester for our web shop. You will write Playwright tests for checkout and search. Fixed-price budget: $600 for the first milestone, payment through the platform. Please send one similar project with your proposal.');
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  await expect(page.locator('.gauge')).toBeVisible();
  expect(requests).toEqual([]);
});

test('empty input asks for an ad', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  await expect(page.getByText('Paste an ad first.')).toBeVisible();
});

test('no sideways scroll on a phone @mobile', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Freelance lowball' }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('reduced motion shows the final result at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Normal vacancy' }).click();
  const score = (await page.locator('.gauge').getAttribute('aria-label'))!.match(/(\d+) \/ 100/)![1];
  expect(await page.locator('.score-num').textContent()).toBe(score);
  expect(await page.locator('.check:not(.is-done)').count()).toBe(0);
});

test('every check ends up drawn after the animation', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: 'Fair freelance job' }).click();
  await expect(page.locator('.check:not(.is-done)')).toHaveCount(0);
});

test('HTML in a pasted ad is shown as text, never run', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('#ad').fill('<img src=x onerror="window.hacked=1"> Work from home! Pay a registration fee of <b>$50</b><script>window.hacked=1</script> before you start. You will process orders for our customers every day from your own computer, no experience needed, and earn a lot. Contact us on WhatsApp or Telegram today.');
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  await expect(page.locator('.gauge')).toBeVisible();
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no WCAG A/AA problems, empty and with a result (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const problems = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze())
      .violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(' | ')}`);
    await page.goto('/?lang=en');
    expect(await problems(), 'empty page').toEqual([]);
    await page.getByRole('button', { name: 'Scam' }).click();
    await expect(page.locator('.gauge')).toBeVisible();
    expect(await problems(), 'result').toEqual([]);
  });
}
