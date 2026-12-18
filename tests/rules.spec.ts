import { test, expect } from '@playwright/test';
import { scan } from '../site/scanner.js';
import { EXAMPLES } from '../site/examples.js';

const ids = (r: any, status: string) => r.checks.filter((c: any) => c.status === status).map((c: any) => c.id);

test.describe('realistic scores', () => {
  test('an ordinary vacancy without salary lands in the normal band, not top marks', () => {
    const r = scan(EXAMPLES.normal.text);
    expect(r.kind).toBe('job');
    expect(r.score).toBeGreaterThanOrEqual(65);
    expect(r.score).toBeLessThan(85);
    expect(ids(r, 'flag')).toEqual([]);
    expect(ids(r, 'warn')).toEqual(['pay']);
  });

  test('a fair freelance job scores well but never 100', () => {
    const r = scan(EXAMPLES.freelanceOk.text);
    expect(r.kind).toBe('freelance');
    expect(r.score).toBeGreaterThanOrEqual(75);
    expect(r.score).toBeLessThanOrEqual(96);
  });

  test('a lowball freelance job with an unpaid sample is risky, not a scam', () => {
    const r = scan(EXAMPLES.lowball.text);
    expect(r.band).toBe('risky');
    expect(ids(r, 'warn')).toEqual(expect.arrayContaining(['lowball', 'testtask']));
    expect(ids(r, 'flag')).toEqual([]);
  });

  test('a scam scores at the bottom with its red flags named', () => {
    const r = scan(EXAMPLES.scam.text);
    expect(r.band).toBe('scam');
    expect(r.score).toBeLessThan(25);
    expect(ids(r, 'flag')).toEqual(expect.arrayContaining(['upfront', 'sensitive', 'messaging', 'toogood']));
  });

  test('one red flag caps an otherwise fine ad at 42', () => {
    const r = scan(EXAMPLES.normal.text + '\nStuur ons je identiteitskaart en rekeningnummer bij je sollicitatie.');
    expect(ids(r, 'flag')).toEqual(['sensitive']);
    expect(r.score).toBeLessThanOrEqual(42);
  });

  test('"a good salary package" without a number is not pay information', () => {
    const r = scan('We are hiring a Java developer for our team in Antwerp. You will build backend services in Java and Spring, work with Kafka and PostgreSQL and review code with your colleagues. We offer a permanent contract and a good salary package.');
    expect(ids(r, 'warn')).toContain('pay');
  });

  test('junior title with 5+ years asked is called out', () => {
    const r = scan('We are looking for a junior developer with 5+ years of experience in React, Node and AWS. You will own our whole frontend, lead releases and mentor others. Full-time contract in Brussels, salary €2.500 - €2.900 gross per month, hybrid work.');
    expect(ids(r, 'warn')).toContain('experience');
  });
});

test.describe('skipped checks say why', () => {
  test('every skipped check has a reason that starts with "Skipped"', () => {
    for (const ex of Object.values(EXAMPLES)) {
      for (const c of scan(ex.text).checks.filter((c: any) => c.status === 'skipped')) {
        expect(c.detail.en).toMatch(/^Skipped: .{10,}/);
        expect(c.detail.nl).toMatch(/^Overgeslagen: .{10,}/);
      }
    }
  });
  test('freelance posts skip contract and benefits, job ads skip the budget check', () => {
    expect(ids(scan(EXAMPLES.freelanceOk.text), 'skipped')).toEqual(expect.arrayContaining(['contract', 'benefits']));
    expect(ids(scan(EXAMPLES.normal.text), 'skipped')).toEqual(expect.arrayContaining(['lowball', 'offplatform']));
  });
  test('too little text gives no score at all', () => {
    const r = scan('Developer wanted, send CV.');
    expect(r.score).toBeNull();
    expect(r.verdict.en).toMatch(/Not enough text/);
  });
});
