import { expect, test, type Page } from '@playwright/test';

/**
 * A layby handed over at the till.
 *
 * Paid by "Layby" means the customer is collecting what they paid off. The
 * database takes the sale off their layby when it lands; the till has to say
 * which layby that will be, and speak up before the goods leave when the money
 * held does not cover them. The tender used to be a label and nothing more: a
 * phone went out on INV12275 and the layby went on holding the money for it.
 */

const shift = {
  id: 41, till_id: 1, cashier_name: 'Test Cashier', status: 'Open', opening_float: 500,
  opening_time: '2026-12-11T08:00:00Z', closing_time: null, opening_denominations: { '100': 5 },
};
const phone = {
  id: 11, name: 'Ulefone RugKing 3 Pro 128GB', sku: 'ULE-RUGKING3PRO-128', barcode: null, brand: 'Ulefone',
  category: 'Accessories', price: 3990, cost_price: 3300, stock: 2, color: 'Black', active: true,
  show_online: true, image: null, description: null, reorder_level: 1,
};
const customer = {
  id: 'cust-1', name: 'S Jansen', email: null, phone: null, account_code: '0813822538',
};
const layby = {
  id: 3, layby_number: 'LB-1004', status: 'active', created_at: '2026-05-08T10:00:00Z',
  customer_id: 'cust-1', customer_name: 'S Jansen', customer_phone: '0813822538',
  total_amount: 9700, deposit_amount: 1000, paid_amount: 5000, balance_amount: 4700,
  collected_amount: 0, held_amount: 5000, payments: [], collections: [],
  items: [
    { product_id: 11, name: 'Ulefone RugKing 3 Pro 128GB', price: 3900, quantity: 1 },
    { product_id: 121, name: 'Ulefone Armor 22 Pro 256GB', price: 5800, quantity: 1 },
  ],
};

async function mockTill(page: Page, laybys: Record<string, unknown>[]) {
  const orders: Record<string, unknown>[] = [];
  await page.addInitScript(() => {
    localStorage.setItem('jr-importers-auth', JSON.stringify({
      access_token: 'test-token', refresh_token: 'test-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'test-staff', email: 'staff@example.com', aud: 'authenticated' },
    }));
  });
  await page.route('**/config.js', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.JR_CONFIG = { SUPABASE_URL: "https://layby-test.supabase.co", SUPABASE_ANON_KEY: "test-anon-key" };',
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
    if (table === 'users') return reply([{ id: 'test-staff', role: 'admin', active: true, full_name: 'Test Cashier' }]);
    if (table === 'till_shifts') return reply([shift]);
    if (table === 'products_staff') {
      const q = decodeURIComponent(url.search);
      const exact = q.includes('sku.eq.');
      return reply(exact ? (q.includes(phone.sku) ? [phone] : []) : [phone]);
    }
    if (table === 'customers') return reply([customer]);
    if (table === 'laybys') return reply(laybys);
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

async function ringUpForAccount(page: Page) {
  await page.goto('/admin/#/pos');
  await page.getByPlaceholder('Barcode, SKU, or product name…').fill('RugKing');
  await page.getByRole('button', { name: /Ulefone RugKing 3 Pro/ }).first().click();
  await page.getByRole('button', { name: /^Pay / }).click();
  const dialog = page.getByRole('dialog', { name: 'Take payment' });
  await dialog.getByLabel('Account number (cellphone)').fill('0813822538');
  await expect(dialog.getByText('S Jansen')).toBeVisible();
  return dialog;
}

test('paying by Layby shows the layby the sale comes off and what is left on it', async ({ page }) => {
  const { orders } = await mockTill(page, [layby]);
  const dialog = await ringUpForAccount(page);

  await dialog.getByRole('button', { name: 'Layby', exact: true }).click();
  await expect(dialog.getByText('Comes off LB-1004')).toBeVisible();
  await expect(dialog.getByText(/5.000[.,]00 held · N?\$?\s?1.010[.,]00 left after this sale/)).toBeVisible();

  await dialog.getByRole('button', { name: 'Complete sale' }).click();
  await expect.poll(() => orders.length).toBe(1);
  // Booked on the customer's account under Layby: that pair is what the
  // database draws the layby from.
  expect(orders[0]).toMatchObject({ payment_method: 'Layby', user_id: 'cust-1', total_amount: 3990 });
});

test('the till says so when the layby does not hold enough for the goods', async ({ page }) => {
  await mockTill(page, [{ ...layby, collected_amount: 3990, held_amount: 1010 }]);
  const dialog = await ringUpForAccount(page);

  await dialog.getByRole('button', { name: 'Layby', exact: true }).click();
  await expect(dialog.getByText(/LB-1004 holds only N?\$?\s?1.010[.,]00/)).toBeVisible();
  await expect(dialog.getByText(/2.980[.,]00 is not paid yet/)).toBeVisible();
});

test('an account with no layby is called out, and other tenders stay quiet', async ({ page }) => {
  await mockTill(page, []);
  const dialog = await ringUpForAccount(page);

  await dialog.getByRole('button', { name: 'Cash', exact: true }).click();
  await expect(dialog.getByText('No layby on this account')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Layby', exact: true }).click();
  await expect(dialog.getByText('No layby on this account')).toBeVisible();
});

test('a walk-in cannot be rung up as a layby', async ({ page }) => {
  await mockTill(page, [layby]);
  await page.goto('/admin/#/pos');
  await page.getByPlaceholder('Barcode, SKU, or product name…').fill('RugKing');
  await page.getByRole('button', { name: /Ulefone RugKing 3 Pro/ }).first().click();
  await page.getByRole('button', { name: /^Pay / }).click();
  const dialog = page.getByRole('dialog', { name: 'Take payment' });

  await dialog.getByRole('button', { name: /Walk-in/ }).click();
  await dialog.getByRole('button', { name: 'Layby', exact: true }).click();
  await expect(dialog.getByText("A layby sale needs the customer's account")).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Complete sale' })).toBeDisabled();
});

test('the layby list shows what was collected and what is still held', async ({ page }) => {
  await mockTill(page, [{
    ...layby,
    collected_amount: 3990,
    held_amount: 1010,
    collections: [{
      order_id: 'order-1', invoice_number: 'INV12275', amount: 3990,
      date: '2026-12-11T08:15:43Z', items: 'Ulefone RugKing 3 Pro 128GB',
    }],
  }]);
  await page.goto('/admin/#/laybys');

  const row = page.getByRole('row').filter({ hasText: 'LB-1004' });
  await expect(page.getByRole('columnheader', { name: 'Collected' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Held' })).toBeVisible();
  await expect(row).toContainText(/3.990[.,]00/);
  await expect(row).toContainText(/1.010[.,]00/);

  await row.click();
  const record = page.getByRole('dialog');
  await expect(record.getByText(/3.990[.,]00 handed over/)).toBeVisible();
  await expect(record.getByText(/INV12275/)).toBeVisible();
});
