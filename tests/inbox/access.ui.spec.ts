import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PASSWORD } from '../../playwright.config';

const h = { authorization: `Bearer ${PASSWORD}` };
const login = async (page: Page, password = PASSWORD) => {
  await page.goto('/inbox/');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
};
const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze())
  .violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(' | ')}`);

test('a wrong password shows an error and no jobs', async ({ page }) => {
  await login(page, 'wrong');
  await expect(page.getByRole('alert').first()).not.toBeEmpty();
  await expect(page.locator('#app')).toBeHidden();
});

test('logging out closes the inbox, also after a reload', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.reload();
  await expect(page.locator('#app')).toBeHidden();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no WCAG A/AA problems: login, inbox, job and paste form (${scheme})`, async ({ page, request }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const job = await (await request.post('/api/jobs', { headers: h, data: { title: `Axe ${scheme} ${Date.now()}`, description: 'Playwright tests for a small shop.' } })).json();
    await request.patch(`/api/jobs/${job.id}`, { headers: h, data: { status: 'drafted', score: 72, verdict: 'Good fit', proposal: 'Your shop needs tests. Which flows matter most?' } });
    try {
      await page.goto('/inbox/');
      await expect(page.getByLabel('Password')).toBeVisible();
      expect(await axe(page), 'login').toEqual([]);
      await login(page);
      await page.getByRole('button', { name: new RegExp(job.title) }).click();
      await expect(page.locator('#proposal')).toBeVisible();
      expect(await axe(page), 'job').toEqual([]);
      await page.getByRole('button', { name: 'Paste a job' }).click();
      expect(await axe(page), 'paste form').toEqual([]);
    } finally { await request.delete(`/api/jobs/${job.id}`, { headers: h }); }
  });
}

test('the inbox runs the scanner on a job and lists its red flags', async ({ page, request }) => {
  const job = await (await request.post('/api/jobs', { headers: h, data: { title: `Data entry ${Date.now()}`, description: 'Work from home and earn a lot. No experience needed. You process orders for our customers every day from your own computer. Pay a registration fee of $50 before you start. Contact us on Telegram today to begin.' } })).json();
  try {
    await login(page);
    await page.getByRole('button', { name: new RegExp(job.title) }).click();
    await expect(page.getByRole('heading', { name: /Scanner check \d+ \/ 100/ })).toBeVisible();
    await expect(page.getByLabel('Scanner findings')).toContainText('Asks you to pay');
  } finally { await request.delete(`/api/jobs/${job.id}`, { headers: h }); }
});

test('the inbox asks search engines to stay away', async ({ page }) => {
  await page.goto('/inbox/');
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`login and inbox pass axe's best-practice rules (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const scan = async () => (await new AxeBuilder({ page }).withTags(['best-practice']).analyze())
      .violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`);
    await page.goto('/inbox/');
    await expect(page.getByLabel('Password')).toBeVisible();
    expect(await scan(), 'login').toEqual([]);
    await login(page);
    await expect(page.locator('#app')).toBeVisible();
    expect(await scan(), 'inbox').toEqual([]);
  });
}
