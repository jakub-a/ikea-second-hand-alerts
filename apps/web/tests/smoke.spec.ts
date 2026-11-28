import { expect, test } from '@playwright/test';

function mockItemsResponse(storeIds: string) {
  const dataset: Record<string, any[]> = {
    '294': [{ id: 'offer-294', title: 'BILLY Wroclaw', description: 'single store', storeId: '294' }],
    '203': [{ id: 'offer-203', title: 'BILLY Gdansk', description: 'single store', storeId: '203' }]
  };
  if (storeIds === '294,203' || storeIds === '203,294') {
    return { content: [...dataset['294'], ...dataset['203']] };
  }
  return { content: dataset[storeIds] || [] };
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/items?**', async (route) => {
    const url = new URL(route.request().url());
    const payload = mockItemsResponse(url.searchParams.get('storeIds') || '');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(payload)
    });
  });

  await page.route('**/api/meta', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ versionId: 'test' })
    });
  });
});

test('@search single-city and multi-city searches are consistent', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Search IKEA products').fill('billy');
  await page.locator('.search-button').click();
  await expect(page.getByText('Found 1 item', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('button', { name: /Wrocław/i }).click();
  await page.getByRole('button', { name: /Gdańsk/i }).click();
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab', { name: 'Search' }).click();
  await page.locator('.search-button').click();
  await expect(page.getByText('Found 1 item', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('button', { name: /Wrocław/i }).click();
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab', { name: 'Search' }).click();
  await page.locator('.search-button').click();
  await expect(page.getByText('Found 2 items', { exact: true })).toBeVisible();
});

test('@notification deep-link opens alerts and keeps unread increment idempotent', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem(
      'ikea-alerts',
      JSON.stringify([
        { id: 'a1', name: 'Test Alert', keywords: ['billy'], storeIds: ['294'], active: true, unreadCount: 0 }
      ])
    );
  });

  await page.goto('/?tab=alerts&alertId=a1&newCount=2&notificationId=notif-1');
  await expect(page.getByRole('heading', { name: 'Alerts' })).toBeVisible();
  // Count lives on the card. The nav dot only says some alert is unread.
  const newBadge = page.locator('.alert-new-badge');
  const navDot = page.getByRole('tab', { name: 'Settings' }).locator('.tab-badge-dot');
  await expect(newBadge).toHaveText('New items (2)');
  await expect(navDot).toBeVisible();

  await page.reload();
  await expect(newBadge).toHaveText('New items (2)');
  await expect(navDot).toBeVisible();

  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('heading', { name: 'Test Alert' }).click();
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab', { name: 'Settings' }).click();
  await expect(newBadge).toHaveCount(0);
  await expect(navDot).toHaveCount(0);
});

test('@notification multiple alert notifications keep per-alert unread isolation', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem(
      'ikea-alerts',
      JSON.stringify([
        { id: 'a1', name: 'Alert One', keywords: ['billy'], storeIds: ['294'], active: true, unreadCount: 0 },
        { id: 'a2', name: 'Alert Two', keywords: ['tradfri'], storeIds: ['203'], active: true, unreadCount: 0 }
      ])
    );
  });

  const cards = page.locator('.alert-card');
  const navDot = page.getByRole('tab', { name: 'Settings' }).locator('.tab-badge-dot');

  await page.goto('/?tab=alerts&alertId=a1&newCount=2&notificationId=n1');
  // The next navigation reads localStorage. Wait until this increment is on screen.
  await expect(cards.nth(0).locator('.alert-new-badge')).toHaveText('New items (2)');

  await page.goto('/?tab=alerts&alertId=a2&newCount=1&notificationId=n2');
  await expect(cards.nth(0).locator('.alert-new-badge')).toHaveText('New items (2)');
  await expect(cards.nth(1).locator('.alert-new-badge')).toHaveText('New items (1)');
  await expect(navDot).toBeVisible();

  await cards.nth(0).click();
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab', { name: 'Settings' }).click();
  await expect(cards.nth(0).locator('.alert-new-badge')).toHaveCount(0);
  await expect(cards.nth(1).locator('.alert-new-badge')).toHaveText('New items (1)');
  // The second alert is still unread, so the shared nav dot stays.
  await expect(navDot).toBeVisible();
});
