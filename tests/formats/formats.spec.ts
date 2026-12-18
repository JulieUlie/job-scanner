// The scanner fits the most used phones, tablets and desktop screens (see formats.ts): the empty page,
// a scanned ad with every check listed, and the Dutch version.
import { test, expect } from '@playwright/test';
import { FORMATS, expectFits, watchErrors } from './formats';

for (const f of FORMATS) {
  test.describe(f.name, () => {
    test.use({ ...f.use, reducedMotion: 'reduce' });

    test('empty page, scanned ad and Dutch version fit the screen', async ({ page }) => {
      const errors = watchErrors(page);
      await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
      await page.goto('/?lang=en');
      await expectFits(page, f.touch, 'empty page');

      await page.getByRole('button', { name: 'Scam' }).click();
      await expect(page.locator('.gauge')).toBeVisible();
      await expectFits(page, f.touch, 'scanned scam');

      await page.getByRole('button', { name: 'NL' }).click();
      await expect(page.getByRole('heading', { name: /Alarmsignalen/ })).toBeVisible();
      await expectFits(page, f.touch, 'Dutch result');
      expect(errors).toEqual([]);
    });
  });
}
