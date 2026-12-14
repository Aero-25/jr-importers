import { expect, test, type Page } from '@playwright/test';

/**
 * Laybys are at the normal price.
 *
 * A sale price is for buying outright (the owner's rule, December 2026). At
 * the till a sale paid by Layby rings the goods up at their normal price, and
 * at the web checkout choosing Layby re-prices the order. The database checks
 * the web order too; these tests cover what the cashier and the customer see
 * and what is sent.
 */

test.use({ serviceWorkers: 'block' });

// Running whatever today's date is, so the tests never age out.
const christmas = {
  id: 4, name: 'Christmas', theme: 'christmas', starts_on: '2026-01-01', ends_on: '2099-12-31',
  active: true, created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z',
};
const phone = {
  id: 112, name: 'Samsung A37 128GB 5G', sku: 'SAM-A37-128', barcode: null, brand: 'Samsung',
  category: 'Accessories', price: 8570, sale_price: 7299, cost_price: 5700, stock: 2, color: 'Black',
  active: true, show_online: true, image: null, description: null, reorder_level: 1,
  in_promotion: false, deal_note: null, allow_backorder: false,
};

async function mockBackend(page: Page, opts: { staff: boolean }) {
  const orders: Record<string, unknown>[] = [];
  if (opts.staff) {
    await page.addInitScript(() => {
      localStorage.setItem('jr-importers-auth', JSON.stringify({
        access_token: 'test-token', refresh_token: 'test-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'test-staff', email: 'staff@example.com', aud: 'authenticated' },
      }));
    });
  }
  await page.route('**/config.js', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.JR_CONFIG = { SUPABASE_URL: "https://layby-price.supabase.co", SUPABASE_ANON_KEY: "test-anon-key" };',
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
    if (table === 'users' && opts.staff) return reply([{ id: 'test-staff', role: 'admin', active: true, full_name: 'Test Cashier' }]);
    if (table === 'till_shifts') return reply([{
      id: 41, till_id: 1, cashier_name: 'Test Cashier', status: 'Open', opening_float: 500,
      opening_time: '2026-12-14T08:00:00Z', closing_time: null, opening_denominations: { '100': 5 },
    }]);
    if (table === 'promotions') return reply([christmas]);
    if (table === 'products_staff') {
      // The till adds an exact barcode or SKU match by itself, like a scan.
      const q = decodeURIComponent(url.search);
      return reply(q.includes('sku.eq.') ? (q.includes(phone.sku) ? [phone] : []) : [phone]);
    }
    if (table === 'products' || table === 'products_public') return reply([phone]);
    if (table === 'customers') return reply([{ id: 'cust-1', name: 'S Jansen', email: null, phone: null, account_code: '0813822538' }]);
    if (table === 'laybys') return reply([]);
    if (table === 'orders' && request.method() === 'POST') {
      const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
      orders.push(body);
      const row = { id: 'order-1', ...body };
      return route.fulfill({ status: 201, json: singular ? row : [row] });
    }
    return reply([]);
  });
  return { orders };
}

async function payForAccount(page: Page) {
  await page.goto('/admin/#/pos');
  await page.getByPlaceholder('Barcode, SKU, or product name…').fill('Samsung');
  await page.getByRole('button', { name: /Samsung A37 128GB 5G/ }).first().click();
  // Rung up at the Christmas price.
  await expect(page.getByRole('button', { name: /^Pay / })).toContainText(/7.299[.,]00/);
  await page.getByRole('button', { name: /^Pay / }).click();
  const dialog = page.getByRole('dialog', { name: 'Take payment' });
  await dialog.getByLabel('Account number (cellphone)').fill('0813822538');
  await expect(dialog.getByText('S Jansen')).toBeVisible();
  return dialog;
}

test('a layby sale at the till is charged the normal price, not the sale price', async ({ page }) => {
  const { orders } = await mockBackend(page, { staff: true });
  const dialog = await payForAccount(page);

  await dialog.getByRole('button', { name: 'Cash', exact: true }).click();
  await expect(dialog.getByText('Laybys are at the normal price')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Layby', exact: true }).click();
  await expect(dialog.getByText('Laybys are at the normal price')).toBeVisible();
  await expect(dialog.getByText(/This sale is N?\$?\s?8.570[.,]00 at normal prices/)).toBeVisible();

  await dialog.getByRole('button', { name: 'Complete sale' }).click();
  await expect.poll(() => orders.length).toBe(1);
  expect(orders[0]).toMatchObject({ payment_method: 'Layby', total_amount: 8570 });
  const items = orders[0].items as Array<Record<string, unknown>>;
  expect(items[0]).toMatchObject({ product_id: 112, price: 8570 });
});

test('a cash sale at the till keeps the sale price', async ({ page }) => {
  const { orders } = await mockBackend(page, { staff: true });
  const dialog = await payForAccount(page);

  await dialog.getByRole('button', { name: 'Card', exact: true }).click();
  await dialog.getByRole('button', { name: 'Complete sale' }).click();
  await expect.poll(() => orders.length).toBe(1);
  expect(orders[0]).toMatchObject({ payment_method: 'Card', total_amount: 7299 });
  const items = orders[0].items as Array<Record<string, unknown>>;
  expect(items[0]).toMatchObject({ price: 7299, was_price: 8570 });
});

test('choosing Layby at the web checkout re-prices the order at the normal price', async ({ page }) => {
  await mockBackend(page, { staff: false });
  await page.addInitScript(() => localStorage.setItem('jr-cart-v2', JSON.stringify([{
    product_id: 112, name: 'Samsung A37 128GB 5G', sku: 'SAM-A37-128', price: 7299, was_price: 8570,
    quantity: 1, color: null, image: null, available_stock: 2,
  }])));
  await page.goto('/checkout');

  const summary = page.locator('aside');
  await expect(summary).toContainText(/7.299[.,]00/);
  await expect(page.getByText('Laybys are at the normal price')).toHaveCount(0);

  await page.getByLabel('Preferred method').selectOption('Layby');
  await expect(page.getByText('Laybys are at the normal price').first()).toBeVisible();
  await expect(page.getByText(/On layby this order is N?\$?\s?8.570[.,]00\s+instead of N?\$?\s?7.299[.,]00/)).toBeVisible();
  await expect(summary).toContainText(/8.570[.,]00/);

  await page.getByLabel('Preferred method').selectOption('EFT');
  await expect(summary).not.toContainText(/8.570[.,]00/);
});
