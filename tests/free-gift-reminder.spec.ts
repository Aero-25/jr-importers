import { expect, test, type Page } from '@playwright/test';

/**
 * A deal that comes with something free.
 *
 * "Free earphones with every tablet" is a note on the product, not a line on
 * the sale, so nothing on the cart would tell the cashier to hand the gift
 * over. The till stops and says so when the item is rung up, and keeps the
 * note under the line. Outside a sale the note means nothing and the till
 * stays quiet.
 */

const shift = {
  id: 41, till_id: 1, cashier_name: 'Test Cashier', status: 'Open', opening_float: 500,
  opening_time: '2026-12-10T08:00:00Z', closing_time: null, opening_denominations: { '100': 5 },
};
const tablet = {
  id: 22, name: 'Ulefone Tab A9 Pro Kids 128GB', sku: 'ULE-A9K-128', barcode: null, brand: 'Ulefone',
  category: 'Accessories', price: 3150, sale_price: 2999, cost_price: 2500, stock: 7, color: 'Blue',
  active: true, show_online: true, image: null, description: null, reorder_level: 1,
  in_promotion: true, deal_note: 'Free Yesido wired earphones with every tablet',
};
const christmas = {
  id: 4, name: 'Christmas', theme: 'christmas', starts_on: '2020-01-01', ends_on: '2099-12-31',
  active: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
};

async function mockTill(page: Page, { sale }: { sale: boolean }) {
  await page.addInitScript(() => {
    localStorage.setItem('jr-importers-auth', JSON.stringify({
      access_token: 'test-token', refresh_token: 'test-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'test-staff', email: 'staff@example.com', aud: 'authenticated' },
    }));
  });
  await page.route('**/config.js', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.JR_CONFIG = { SUPABASE_URL: "https://gift-test.supabase.co", SUPABASE_ANON_KEY: "test-anon-key" };',
  }));
  await page.route('**/*.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split('/').at(-1)!;
    const singular = (request.headers().accept ?? '').includes('vnd.pgrst.object');
    const reply = (rows: Record<string, unknown>[]) => route.fulfill({
      json: singular ? rows[0] ?? null : rows,
      headers: { 'content-range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` },
    });
    if (url.pathname.includes('/rpc/')) return route.fulfill({ json: { ok: true } });
    if (table === 'users') return reply([{ id: 'test-staff', role: 'sales', active: true, full_name: 'Test Cashier' }]);
    if (table === 'till_shifts') return reply([shift]);
    if (table === 'promotions') return reply(sale ? [christmas] : []);
    if (table === 'products_staff') {
      const q = decodeURIComponent(url.search);
      const exact = q.includes('sku.eq.');
      return reply(exact ? (q.includes('ULE-A9K-128') ? [tablet] : []) : [tablet]);
    }
    return reply([]);
  });
}

test('ringing up an item with a free gift stops the till to say so', async ({ page }) => {
  await mockTill(page, { sale: true });
  await page.goto('/admin/#/pos');
  const search = page.getByPlaceholder('Barcode, SKU, or product name…');
  await search.fill('Kids');
  await page.getByRole('button', { name: /Ulefone Tab A9 Pro Kids/ }).first().click();

  const reminder = page.getByRole('dialog', { name: 'Free gift with this item' });
  await expect(reminder).toBeVisible();
  await expect(reminder).toContainText('Ulefone Tab A9 Pro Kids 128GB');
  await expect(reminder).toContainText('Free Yesido wired earphones with every tablet');

  await reminder.getByRole('button', { name: 'Got it' }).click();
  await expect(reminder).toBeHidden();

  // The note stays on the line, and the till is ready for the next scan.
  await expect(page.getByRole('listitem').filter({ hasText: 'Ulefone Tab A9 Pro Kids' }))
    .toContainText('Free Yesido wired earphones with every tablet');
  await expect(search).toBeFocused();
  await expect(page.getByRole('button', { name: /^Pay / })).toContainText(/2.999/);
});

test('a scanned item gets the reminder, and the next scan cannot dismiss it', async ({ page }) => {
  await mockTill(page, { sale: true });
  await page.goto('/admin/#/pos');
  await page.getByPlaceholder('Barcode, SKU, or product name…').fill('ULE-A9K-128');

  const reminder = page.getByRole('dialog', { name: 'Free gift with this item' });
  const gotIt = reminder.getByRole('button', { name: 'Got it' });
  await expect(reminder).toBeVisible();
  await expect(gotIt).toBeFocused();

  // A scanner types the next code and ends it with Enter. That Enter lands
  // on the reminder's button; it must not close a reminder nobody has read.
  await page.keyboard.type('6001234567890');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await expect(reminder).toBeVisible();

  // Enter on its own is the cashier acknowledging it.
  await page.keyboard.press('Enter');
  await expect(reminder).toBeHidden();
});

test('outside a sale the gift note is not offered', async ({ page }) => {
  await mockTill(page, { sale: false });
  await page.goto('/admin/#/pos');
  await page.getByPlaceholder('Barcode, SKU, or product name…').fill('Kids');
  await page.getByRole('button', { name: /Ulefone Tab A9 Pro Kids/ }).first().click();

  await expect(page.getByRole('button', { name: /^Pay / })).toContainText(/3.150/);
  await expect(page.getByRole('dialog', { name: 'Free gift with this item' })).toHaveCount(0);
  await expect(page.getByText('Free Yesido wired earphones')).toHaveCount(0);
});
