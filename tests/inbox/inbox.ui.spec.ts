import { test, expect } from '@playwright/test';
import { PASSWORD } from '../../playwright.config';

test('log in, paste a job, shortlist it after scoring @mobile', async ({ page, request }) => {
  await page.goto('/inbox/');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Job inbox' })).toBeVisible();

  const title = `UI test job ${Date.now()}`;
  await page.getByRole('button', { name: 'Paste a job' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Job text').fill('Write API tests with Postman for a small REST service.');
  await page.getByRole('button', { name: 'Add to inbox' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText('Waiting for Claude Code to score it')).toBeVisible();

  // Claude Code's part, through the API
  const id = (await (await request.get(`/api/jobs?q=${encodeURIComponent(title)}`, { headers: { authorization: `Bearer ${PASSWORD}` } })).json()).items[0].id;
  await request.patch(`/api/jobs/${id}`, { headers: { authorization: `Bearer ${PASSWORD}` }, data: { status: 'triaged', score: 78, verdict: 'Good fit: Postman is a core skill' } });

  await page.reload();
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByText('Good fit: Postman is a core skill')).toBeVisible();
  // the pipeline marks where the job stands, the ring carries the score
  await expect(page.locator('.pipe [aria-current="step"]')).toHaveText('Scored');
  await expect(page.locator('#detail').getByRole('img', { name: 'score 78 of 100' })).toBeVisible();
  await expect(page.locator('#detail .ring--big b')).toHaveText('78');
  await page.getByRole('button', { name: 'Shortlist: draft a proposal' }).click();
  await expect(page.getByText('On the shortlist')).toBeVisible();

  // proposal checks warn on a stock opening and a missing question
  await request.patch(`/api/jobs/${id}`, { headers: { authorization: `Bearer ${PASSWORD}` }, data: { status: 'drafted', proposal: 'Dear Sir, I can do this.' } });
  await page.reload();
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByText('Stock opening: start with their problem')).toBeVisible();
  await expect(page.getByText('No question for the client')).toBeVisible();
  await expect(page.locator('.chk--ok')).toHaveText(['No buzzwords']);
  // fixing the draft flips the chips to green
  await page.locator('#proposal').fill('Your API needs tests that catch breaking changes before release. ' + 'I would map the endpoints, write Postman collections and run them in CI. '.repeat(10) + 'Which endpoints matter most to you?');
  await expect(page.locator('.chk--warn')).toHaveCount(0);

  await request.delete(`/api/jobs/${id}`, { headers: { authorization: `Bearer ${PASSWORD}` } });
});

test('reduced motion shows final scores and the pipeline at once', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const h = { authorization: `Bearer ${PASSWORD}` };
  const job = await (await request.post('/api/jobs', { headers: h, data: { title: `Motion test ${Date.now()}`, description: 'Playwright tests for a small shop.' } })).json();
  await request.patch(`/api/jobs/${job.id}`, { headers: h, data: { status: 'shortlist', score: 64, verdict: 'Decent fit' } });
  await page.goto('/inbox/');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('button', { name: new RegExp(job.title) }).click();
  await expect(page.locator('#detail .ring--big b')).toHaveText('64');
  const fill = await page.locator('.pipe').evaluate((el) => getComputedStyle(el).getPropertyValue('--p').trim());
  expect(Number(fill)).toBeCloseTo(2 / 6, 2);
  await request.delete(`/api/jobs/${job.id}`, { headers: h });
});
