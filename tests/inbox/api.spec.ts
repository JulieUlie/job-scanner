import { test, expect } from '@playwright/test';
import { PASSWORD } from '../../playwright.config';

const auth = { authorization: `Bearer ${PASSWORD}` };

test.describe('auth', () => {
  test('health is public', async ({ request }) => {
    const r = await request.get('/api/health');
    expect(r.ok()).toBeTruthy();
    expect((await r.json()).ok).toBe(true);
  });
  test('jobs need a login', async ({ request }) => {
    expect((await request.get('/api/jobs')).status()).toBe(401);
    expect((await request.get('/api/jobs', { headers: { authorization: 'Bearer wrong' } })).status()).toBe(401);
  });
  test('wrong password is refused, right one sets an HttpOnly cookie', async ({ request }) => {
    expect((await request.post('/api/login', { data: { password: 'nope' } })).status()).toBe(401);
    const ok = await request.post('/api/login', { data: { password: PASSWORD } });
    expect(ok.status()).toBe(200);
    expect(ok.headers()['set-cookie']).toMatch(/js_session=.+HttpOnly/);
  });
  test('cross-origin writes are refused', async ({ request }) => {
    const r = await request.post('/api/jobs', { headers: { ...auth, origin: 'https://evil.example' }, data: { title: 'x' } });
    expect(r.status()).toBe(403);
  });
});

test.describe('jobs', () => {
  test('paste, triage via PATCH, queue and stats', async ({ request }) => {
    const created = await request.post('/api/jobs', { headers: auth, data: { description: 'Need Playwright tests for my Next.js shop\nAbout 20 flows.', budget: '€400' } });
    expect(created.status()).toBe(201);
    const job = await created.json();
    expect(job).toMatchObject({ source: 'paste', status: 'new', title: 'Need Playwright tests for my Next.js shop', budget: '€400' });

    const queue = await (await request.get('/api/queue', { headers: auth })).json();
    expect(queue.triage.map((j: any) => j.id)).toContain(job.id);

    const scored = await (await request.patch(`/api/jobs/${job.id}`, { headers: auth, data: { status: 'triaged', score: 85, verdict: 'Strong fit', analysis: '6 h' } })).json();
    expect(scored).toMatchObject({ status: 'triaged', score: 85 });

    await request.patch(`/api/jobs/${job.id}`, { headers: auth, data: { status: 'won', hours: 4, earned: 200 } });
    const stats = await (await request.get('/api/stats', { headers: auth })).json();
    expect(stats.earned).toBeGreaterThanOrEqual(200);

    expect((await request.delete(`/api/jobs/${job.id}`, { headers: auth })).ok()).toBeTruthy();
    expect((await request.get(`/api/jobs/${job.id}`, { headers: auth })).status()).toBe(404);
  });

  test('validation names the bad fields', async ({ request }) => {
    const empty = await request.post('/api/jobs', { headers: auth, data: {} });
    expect(empty.status()).toBe(422);
    expect((await empty.json()).fields).toHaveProperty('title');
    const bad = await request.post('/api/jobs', { headers: auth, data: { title: 'x', score: 101, url: 'ftp://x', hack: 1 } });
    expect((await bad.json()).fields).toMatchObject({ score: expect.any(String), url: expect.any(String), hack: 'Unknown field' });
  });

  test('bids only for Freelancer.com jobs', async ({ request }) => {
    const job = await (await request.post('/api/jobs', { headers: auth, data: { title: 'Pasted job' } })).json();
    const r = await request.post(`/api/jobs/${job.id}/bid`, { headers: auth, data: { amount: 100, period: 3, description: 'x'.repeat(120), confirm: true } });
    expect(r.status()).toBe(409);
    await request.delete(`/api/jobs/${job.id}`, { headers: auth });
  });

  test('paste reads the budget from the text and refuses duplicates', async ({ request }) => {
    const url = `https://example.com/job/${Date.now()}`;
    const hourly = await (await request.post('/api/jobs', { headers: auth, data: { url, description: 'QA engineer\nHourly: $25 - $40\nPlaywright' } })).json();
    expect(hourly.budget).toBe('$25-$40/h');
    const dup = await request.post('/api/jobs', { headers: auth, data: { url, title: 'again' } });
    expect(dup.status()).toBe(409);
    expect((await dup.json()).id).toBe(hourly.id);
    const fixed = await (await request.post('/api/jobs', { headers: auth, data: { description: 'API tests\nFixed-price · Budget: €300' } })).json();
    expect(fixed.budget).toBe('€300 fixed');
    for (const id of [hourly.id, fixed.id]) await request.delete(`/api/jobs/${id}`, { headers: auth });
  });

  test('bulk skip only moves scored jobs under the limit', async ({ request }) => {
    const mk = async (score: number) => {
      const j = await (await request.post('/api/jobs', { headers: auth, data: { title: `bulk ${score}` } })).json();
      await request.patch(`/api/jobs/${j.id}`, { headers: auth, data: { status: 'triaged', score } });
      return j.id;
    };
    const low = await mk(10), high = await mk(90);
    expect((await request.post('/api/bulk/skip', { headers: auth, data: { belowScore: 0 } })).status()).toBe(422);
    const r = await (await request.post('/api/bulk/skip', { headers: auth, data: { belowScore: 50, ids: [low, high] } })).json();
    expect(r.skipped).toBe(1); // ids keep the test away from real jobs
    const skipped = await (await request.get(`/api/jobs/${low}`, { headers: auth })).json();
    expect(skipped.status).toBe('skipped');
    expect(skipped.skipReason).toBe('Skipped in bulk: score 10, under 50');
    expect((await (await request.get(`/api/jobs/${high}`, { headers: auth })).json()).status).toBe('triaged');
    for (const id of [low, high]) await request.delete(`/api/jobs/${id}`, { headers: auth });
  });

  test('every skip says why', async ({ request }) => {
    const j = await (await request.post('/api/jobs', { headers: auth, data: { title: 'skip me' } })).json();
    const manual = await (await request.patch(`/api/jobs/${j.id}`, { headers: auth, data: { status: 'skipped' } })).json();
    expect(manual.skipReason).toBe('Skipped by you');
    const back = await (await request.patch(`/api/jobs/${j.id}`, { headers: auth, data: { status: 'triaged' } })).json();
    expect(back.skipReason).toBeNull();
    const triage = await (await request.patch(`/api/jobs/${j.id}`, { headers: auth, data: { status: 'skipped', score: 5, verdict: '$5 bounty' } })).json();
    expect(triage.skipReason).toBe('Skipped at triage: $5 bounty');
    await request.delete(`/api/jobs/${j.id}`, { headers: auth });
  });

  test('sync without a Freelancer token says so', async ({ request }) => {
    const r = await (await request.post('/api/sync?source=freelancer', { headers: auth })).json();
    expect(r.freelancer.skipped).toMatch(/FREELANCER_TOKEN/);
  });
});
