// Login, inbox, an open job and the paste form fit the most used screens (see formats.ts).
import { test, expect } from '@playwright/test';
import { FORMATS, expectFits, watchErrors } from './formats';
import { PASSWORD } from '../../playwright.config';

const h = { authorization: `Bearer ${PASSWORD}` };
for (const f of FORMATS) {
  test.describe(f.name, () => {
    test.use({ ...f.use, reducedMotion: 'reduce' });
    test('login, inbox, job and paste form fit the screen', async ({ page, request }) => {
      const errors = watchErrors(page);
      await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
      const job = await (await request.post('/api/jobs', { headers: h, data: { title: `Playwright tests for an online shop with a rather long title ${Date.now()}`, description: 'About 20 flows.\n'.repeat(10), budget: '€400 fixed' } })).json();
      await request.patch(`/api/jobs/${job.id}`, { headers: h, data: { status: 'drafted', score: 72, verdict: 'Good fit', proposal: 'Your shop needs tests. Which flows matter most?' } });
      try {
        await page.goto('/inbox/');
        await expect(page.getByLabel('Password')).toBeVisible();
        await expectFits(page, f.touch, 'login');
        await page.getByLabel('Password').fill(PASSWORD);
        await page.getByRole('button', { name: 'Log in' }).click();
        await expect(page.getByRole('button', { name: new RegExp(job.title) })).toBeVisible();
        await expectFits(page, f.touch, 'inbox');
        await page.getByRole('button', { name: new RegExp(job.title) }).click();
        await expect(page.locator('#proposal')).toBeVisible();
        await expectFits(page, f.touch, 'job');
        await page.getByRole('button', { name: 'Paste a job' }).click();
        await expect(page.locator('#add-dialog')).toBeVisible();
        await expectFits(page, f.touch, 'paste form');
        expect(errors).toEqual([]);
      } finally { await request.delete(`/api/jobs/${job.id}`, { headers: h }); }
    });
  });
}
